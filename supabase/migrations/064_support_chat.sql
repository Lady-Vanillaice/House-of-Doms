-- Chat „Frage an House of Doms“: Gäste und angemeldete Personen stellen dem Plattform-Team Fragen.
-- Neue Chats beginnen mit einer automatischen Begrüßung (vom Plattform-Admin einstellbar).
-- Gäste ohne Konto erkennen ihren Chat am geheimen Token (im Browser gespeichert).

create table if not exists public.support_chat_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  greeting text not null default 'Willkommen im House of Doms! Schön, dass du da bist. Stell uns hier einfach deine Frage, egal ob zur Anmeldung, zu Buchungen oder als Member of the House. Wir antworten so schnell wie möglich, meist am selben Tag.' check (char_length(greeting) between 1 and 1000),
  updated_at timestamptz not null default now()
);
insert into public.support_chat_settings(id) values (true) on conflict (id) do nothing;
alter table public.support_chat_settings enable row level security;

create table if not exists public.support_chats (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (token ~ '^[a-f0-9]{32}$'),
  user_id uuid references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  email text check (email is null or (char_length(email) <= 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  status text not null default 'offen' check (status in ('offen','erledigt')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  team_seen_at timestamptz,
  last_notified_at timestamptz,
  last_reply_mail_at timestamptz
);
create index if not exists support_chats_user_idx on public.support_chats(user_id, updated_at desc);
alter table public.support_chats enable row level security;

create table if not exists public.support_chat_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.support_chats(id) on delete cascade,
  sender text not null check (sender in ('gast','team','begruessung')),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists support_chat_messages_chat_idx on public.support_chat_messages(chat_id, created_at);
alter table public.support_chat_messages enable row level security;

create or replace function public._support_chat_view(p_chat public.support_chats)
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('token', p_chat.token, 'name', p_chat.name, 'has_email', p_chat.email is not null, 'status', p_chat.status,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from', m.sender, 'text', m.body, 'at', m.created_at) order by m.created_at)
                          from public.support_chat_messages m where m.chat_id = p_chat.id), '[]'::jsonb));
$$;
revoke all on function public._support_chat_view(public.support_chats) from public, anon, authenticated;

create or replace function public.get_support_greeting()
returns table(enabled boolean, greeting text)
language sql stable security definer set search_path=public as $$
  select enabled, greeting from public.support_chat_settings where id;
$$;
grant execute on function public.get_support_greeting() to anon, authenticated;

-- Eigenen Chat laden: per Token, oder angemeldet den neuesten eigenen.
create or replace function public.get_support_chat(p_token text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c public.support_chats;
begin
  if p_token ~ '^[a-f0-9]{32}$' then
    select * into c from public.support_chats where token = p_token;
    if c.id is null then perform public._rate_limit('support-chat-miss', 30, 60); return null; end if;
  elsif auth.uid() is not null then
    select * into c from public.support_chats where user_id = auth.uid() order by updated_at desc limit 1;
  end if;
  if c.id is null then return null; end if;
  return public._support_chat_view(c);
end $$;
grant execute on function public.get_support_chat(text) to anon, authenticated;

create or replace function public.send_support_message(p_token text, p_name text, p_email text, p_text text, p_website text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c public.support_chats; st public.support_chat_settings; v_text text; v_email text; v_name text; v_recent int;
begin
  select * into st from public.support_chat_settings where id;
  if not coalesce(st.enabled, true) then raise exception 'Der Chat ist gerade nicht verfügbar.'; end if;
  v_text := left(trim(coalesce(p_text,'')), 2000);
  if v_text = '' then raise exception 'Bitte schreib eine Nachricht.'; end if;
  perform public._rate_limit('support-chat-message', 40, 10);
  -- Honigtopf-Feld gegen Bots
  if nullif(trim(coalesce(p_website,'')),'') is not null then
    return jsonb_build_object('token', replace(gen_random_uuid()::text,'-',''), 'name', coalesce(p_name,''), 'has_email', false, 'status', 'offen', 'messages', '[]'::jsonb);
  end if;
  if p_token ~ '^[a-f0-9]{32}$' then select * into c from public.support_chats where token = p_token; end if;
  if c.id is null and auth.uid() is not null then
    select * into c from public.support_chats where user_id = auth.uid() order by updated_at desc limit 1;
  end if;
  if c.id is null then
    v_name := left(trim(coalesce(p_name,'')), 60);
    if char_length(v_name) < 2 and auth.uid() is not null then
      select left(coalesce(nullif(display_name,''),'Member'), 60) into v_name from public.profiles where id = auth.uid();
    end if;
    if char_length(coalesce(v_name,'')) < 2 then raise exception 'Bitte gib deinen Namen an.'; end if;
    v_email := nullif(lower(trim(coalesce(p_email,''))), '');
    if v_email is not null and (char_length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
      raise exception 'Bitte gib eine gültige E-Mail-Adresse an (oder lass das Feld leer).';
    end if;
    perform public._rate_limit('support-chat-new', 5, 60);
    select count(*) into v_recent from public.support_chats where created_at > now() - interval '1 hour';
    if v_recent >= 60 then raise exception 'Der Chat ist gerade ausgelastet. Bitte versuch es später noch einmal.'; end if;
    insert into public.support_chats(token, user_id, name, email)
    values (replace(gen_random_uuid()::text,'-',''), auth.uid(), v_name, v_email) returning * into c;
    insert into public.support_chat_messages(chat_id, sender, body, created_at) values (c.id, 'begruessung', st.greeting, now() - interval '1 second');
  elsif c.email is null and nullif(trim(coalesce(p_email,'')),'') is not null then
    v_email := lower(trim(p_email));
    if char_length(v_email) <= 200 and v_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      update public.support_chats set email = v_email where id = c.id returning * into c;
    end if;
  end if;
  if (select count(*) from public.support_chat_messages where chat_id = c.id and sender = 'gast' and created_at > now() - interval '1 minute') >= 6 then
    raise exception 'Zu viele Nachrichten, bitte warte kurz.';
  end if;
  if (select count(*) from public.support_chat_messages where chat_id = c.id) >= 400 then
    raise exception 'Dieser Chat ist voll. Bitte starte einen neuen.';
  end if;
  insert into public.support_chat_messages(chat_id, sender, body) values (c.id, 'gast', v_text);
  -- Mitteilung (und Push) an alle Plattform-Admins, höchstens alle 5 Min. pro Chat
  if c.last_notified_at is null or c.last_notified_at < now() - interval '5 minutes'
     or (c.team_seen_at is not null and c.team_seen_at > c.last_notified_at) then
    insert into public.notifications(recipient_id, kind, title, body, target_path)
    select a.user_id, 'message', 'Frage an House of Doms: ' || c.name,
           case when char_length(v_text) > 120 then left(v_text, 117) || '…' else v_text end,
           '/plattform-admin/fragen?c=' || c.id
    from public.platform_admins a;
    update public.support_chats set updated_at = now(), status = 'offen', last_notified_at = now() where id = c.id returning * into c;
  else
    update public.support_chats set updated_at = now(), status = 'offen' where id = c.id returning * into c;
  end if;
  return public._support_chat_view(c);
end $$;
revoke all on function public.send_support_message(text,text,text,text,text) from public;
grant execute on function public.send_support_message(text,text,text,text,text) to anon, authenticated;

-- Plattform-Admin: Übersicht, Verlauf, Antworten, Erledigt, Begrüßung
create or replace function public.admin_support_chats()
returns table(id uuid, name text, email text, is_member boolean, status text, created_at timestamptz, updated_at timestamptz, unread integer, last_text text, last_from text)
language plpgsql stable security definer set search_path=public as $$
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Kein Plattform-Admin-Zugriff.'; end if;
  return query
  select c.id, c.name, c.email, c.user_id is not null, c.status, c.created_at, c.updated_at,
         (select count(*)::int from public.support_chat_messages m where m.chat_id = c.id and m.sender = 'gast' and (c.team_seen_at is null or m.created_at > c.team_seen_at)),
         l.body, l.sender
  from public.support_chats c
  left join lateral (select m.body, m.sender from public.support_chat_messages m where m.chat_id = c.id order by m.created_at desc limit 1) l on true
  order by (c.status = 'offen') desc, c.updated_at desc
  limit 300;
end $$;
grant execute on function public.admin_support_chats() to authenticated;

create or replace function public.admin_support_chat(p_chat_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c public.support_chats;
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Kein Plattform-Admin-Zugriff.'; end if;
  update public.support_chats set team_seen_at = now() where id = p_chat_id returning * into c;
  if c.id is null then return null; end if;
  return public._support_chat_view(c) || jsonb_build_object('id', c.id, 'email', c.email, 'is_member', c.user_id is not null);
end $$;
grant execute on function public.admin_support_chat(uuid) to authenticated;

create or replace function public.admin_reply_support_chat(p_chat_id uuid, p_text text)
returns boolean language plpgsql security definer set search_path=public as $$
declare c public.support_chats; v_text text; v_mailed boolean := false;
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Kein Plattform-Admin-Zugriff.'; end if;
  select * into c from public.support_chats where id = p_chat_id;
  if c.id is null then raise exception 'Chat nicht gefunden.'; end if;
  v_text := left(trim(coalesce(p_text,'')), 4000);
  if v_text = '' then raise exception 'Bitte schreib eine Nachricht.'; end if;
  insert into public.support_chat_messages(chat_id, sender, body) values (c.id, 'team', v_text);
  if c.user_id is not null then
    insert into public.notifications(recipient_id, kind, title, body, target_path)
    values (c.user_id, 'message', 'Antwort von House of Doms', case when char_length(v_text) > 120 then left(v_text, 117) || '…' else v_text end, '/frage');
  end if;
  if c.email is not null and (c.last_reply_mail_at is null or c.last_reply_mail_at < now() - interval '15 minutes') then
    insert into public.email_outbox(to_email, subject, body_text, link)
    values (c.email, 'Antwort von House of Doms',
            'Hallo ' || c.name || ',' || E'\n\n' || 'wir haben dir im Chat geantwortet:' || E'\n\n' || left(v_text, 1000) || E'\n\n' || 'Über diesen Link kommst du zurück in deinen Chat:',
            '/frage?chat=' || c.token);
    v_mailed := true;
  end if;
  update public.support_chats set updated_at = now(), team_seen_at = now(),
    last_reply_mail_at = case when v_mailed then now() else last_reply_mail_at end where id = c.id;
  return v_mailed;
end $$;
grant execute on function public.admin_reply_support_chat(uuid,text) to authenticated;

create or replace function public.admin_set_support_chat_status(p_chat_id uuid, p_status text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Kein Plattform-Admin-Zugriff.'; end if;
  if p_status not in ('offen','erledigt') then raise exception 'Ungültiger Status'; end if;
  update public.support_chats set status = p_status, team_seen_at = now() where id = p_chat_id;
end $$;
grant execute on function public.admin_set_support_chat_status(uuid,text) to authenticated;

create or replace function public.admin_set_support_greeting(p_greeting text, p_enabled boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Kein Plattform-Admin-Zugriff.'; end if;
  if char_length(trim(coalesce(p_greeting,''))) < 1 then raise exception 'Bitte eine Begrüßung eingeben.'; end if;
  update public.support_chat_settings set greeting = left(trim(p_greeting), 1000), enabled = coalesce(p_enabled, true), updated_at = now() where id;
end $$;
grant execute on function public.admin_set_support_greeting(text,boolean) to authenticated;

-- Datenschutz: Chats 6 Monate nach der letzten Nachricht löschen (täglich).
create or replace function public.cleanup_support_chats()
returns void language sql security definer set search_path=public as $$
  delete from public.support_chats where updated_at < now() - interval '180 days';
$$;
revoke all on function public.cleanup_support_chats() from public, anon, authenticated;
do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'support-chat-cleanup';
    perform cron.schedule('support-chat-cleanup', '25 3 * * *', 'select public.cleanup_support_chats()');
  end if;
exception when others then raise notice 'pg_cron nicht verfügbar: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
