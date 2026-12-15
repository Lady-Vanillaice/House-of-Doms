-- House of Doms: Homepage-Chat pro Domina (wie bei Lady Vanillaice)
--   * Besucher schreiben auf /d/<slug> ohne Konto. Der Chat hat einen langen Zufallscode; nur wer ihn kennt, sieht ihn.
--   * Die Domina liest und antwortet unter /chat. Neue Nachricht -> Mitteilung (und Push), höchstens alle 5 Min.
--   * Hat der Gast eine E-Mail angegeben, bekommt er bei Antworten einen Hinweis (höchstens alle 15 Min., über email_outbox).
--   * Spam-Schutz: Grenzen pro Internet-Adresse, pro Chat und pro Domina. Chats werden 3 Monate nach der letzten Nachricht gelöscht.
--   * Jede Domina kann den Chat auf ihrer Seite ausschalten.

alter table public.domina_sites add column if not exists chat_enabled boolean not null default true;

create table if not exists public.site_chats (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (token ~ '^[a-f0-9]{32}$'),
  site_id uuid not null references public.domina_sites(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  visitor_name text not null check (char_length(visitor_name) between 2 and 60),
  visitor_email text check (visitor_email is null or (char_length(visitor_email) <= 200 and visitor_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  creator_seen_at timestamptz,
  last_notified_at timestamptz,
  last_reply_mail_at timestamptz
);
create index if not exists site_chats_creator_idx on public.site_chats(creator_id, updated_at desc);

create table if not exists public.site_chat_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.site_chats(id) on delete cascade,
  sender text not null check (sender in ('visitor','creator')),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists site_chat_messages_chat_idx on public.site_chat_messages(chat_id, created_at);

alter table public.site_chats enable row level security;
alter table public.site_chat_messages enable row level security;
revoke all on public.site_chats, public.site_chat_messages from anon, authenticated;
grant select, delete on public.site_chats to authenticated;
grant select on public.site_chat_messages to authenticated;
drop policy if exists "creator reads own site chats" on public.site_chats;
create policy "creator reads own site chats" on public.site_chats for select to authenticated using (creator_id = auth.uid());
drop policy if exists "creator deletes own site chats" on public.site_chats;
create policy "creator deletes own site chats" on public.site_chats for delete to authenticated using (creator_id = auth.uid());
drop policy if exists "creator reads own site chat messages" on public.site_chat_messages;
create policy "creator reads own site chat messages" on public.site_chat_messages for select to authenticated
  using (exists (select 1 from public.site_chats c where c.id = chat_id and c.creator_id = auth.uid()));

-- Was der Besucher sehen darf
create or replace function public._site_chat_view(p_chat public.site_chats)
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'token', p_chat.token,
    'name', p_chat.visitor_name,
    'has_email', p_chat.visitor_email is not null,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from', m.sender, 'text', m.body, 'at', m.created_at) order by m.created_at)
                          from public.site_chat_messages m where m.chat_id = p_chat.id), '[]'::jsonb))
$$;
revoke all on function public._site_chat_view(public.site_chats) from public, anon, authenticated;

-- Besucher: Chat laden (z. B. beim Wiederkommen über den Chat-Link)
create or replace function public.get_site_chat(p_slug text, p_token text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c public.site_chats;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{32}$' then return null; end if;
  select x.* into c from public.site_chats x join public.domina_sites s on s.id = x.site_id
   where x.token = p_token and s.slug = lower(coalesce(p_slug,''));
  if c.id is null then
    -- Nur Fehlversuche zählen: wer Codes durchprobiert, wird gebremst.
    perform public._rate_limit('site-chat-miss', 30, 60);
    return null;
  end if;
  return public._site_chat_view(c);
end $$;
revoke all on function public.get_site_chat(text,text) from public;
grant execute on function public.get_site_chat(text,text) to anon, authenticated;

-- Besucher: Nachricht schicken (legt beim ersten Mal den Chat an)
create or replace function public.send_site_chat_message(p_slug text, p_token text, p_name text, p_email text, p_text text, p_website text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.domina_sites; c public.site_chats; v_text text; v_email text; v_recent int; v_total int;
begin
  v_text := left(trim(coalesce(p_text,'')), 2000);
  if v_text = '' then raise exception 'Bitte schreib eine Nachricht.'; end if;
  select * into s from public.domina_sites where slug = lower(coalesce(p_slug,'')) and is_published;
  if s.id is null or not s.chat_enabled then raise exception 'Der Chat ist auf dieser Seite nicht verfügbar.'; end if;
  perform public._rate_limit('site-chat-message', 40, 10);
  -- Honeypot gegen Spam-Bots: so tun, als hätte es geklappt.
  if nullif(trim(coalesce(p_website,'')),'') is not null then
    return jsonb_build_object('token', coalesce(p_token, replace(gen_random_uuid()::text,'-','')), 'name', coalesce(p_name,''), 'has_email', false, 'messages', '[]'::jsonb);
  end if;

  if p_token ~ '^[a-f0-9]{32}$' then
    select * into c from public.site_chats where token = p_token and site_id = s.id;
  end if;
  if c.id is null then
    if char_length(trim(coalesce(p_name,''))) < 2 then raise exception 'Bitte gib deinen Namen an.'; end if;
    v_email := nullif(lower(trim(coalesce(p_email,''))), '');
    if v_email is not null and (char_length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
      raise exception 'Bitte gib eine gültige E-Mail-Adresse an (oder lass das Feld leer).';
    end if;
    perform public._rate_limit('site-chat-new', 5, 60);
    select count(*) filter (where created_at > now() - interval '1 hour'), count(*) into v_recent, v_total
      from public.site_chats where creator_id = s.owner_id;
    if v_recent >= 25 or v_total >= 2000 then raise exception 'Der Chat ist gerade ausgelastet. Bitte versuch es später noch einmal.'; end if;
    insert into public.site_chats(token, site_id, creator_id, visitor_name, visitor_email)
    values (replace(gen_random_uuid()::text,'-',''), s.id, s.owner_id, left(trim(p_name), 60), v_email)
    returning * into c;
  elsif c.visitor_email is null and nullif(trim(coalesce(p_email,'')),'') is not null then
    v_email := lower(trim(p_email));
    if char_length(v_email) <= 200 and v_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      update public.site_chats set visitor_email = v_email where id = c.id returning * into c;
    end if;
  end if;

  if (select count(*) from public.site_chat_messages where chat_id = c.id and sender = 'visitor' and created_at > now() - interval '1 minute') >= 6 then
    raise exception 'Zu viele Nachrichten, bitte warte kurz.';
  end if;
  if (select count(*) from public.site_chat_messages where chat_id = c.id) >= 400 then
    raise exception 'Dieser Chat ist voll. Bitte starte einen neuen.';
  end if;

  insert into public.site_chat_messages(chat_id, sender, body) values (c.id, 'visitor', v_text);

  -- Mitteilung (und Push) an die Domina: höchstens alle 5 Min., außer sie hat seitdem reingeschaut.
  if c.last_notified_at is null or c.last_notified_at < now() - interval '5 minutes'
     or (c.creator_seen_at is not null and c.creator_seen_at > c.last_notified_at) then
    insert into public.notifications(recipient_id, kind, title, body, target_path)
    values (c.creator_id, 'message', 'Homepage-Chat: ' || c.visitor_name,
            case when char_length(v_text) > 120 then left(v_text, 117) || '…' else v_text end,
            '/chat?c=' || c.id);
    update public.site_chats set updated_at = now(), last_notified_at = now() where id = c.id returning * into c;
  else
    update public.site_chats set updated_at = now() where id = c.id returning * into c;
  end if;
  return public._site_chat_view(c);
end $$;
revoke all on function public.send_site_chat_message(text,text,text,text,text,text) from public;
grant execute on function public.send_site_chat_message(text,text,text,text,text,text) to anon, authenticated;

-- Domina: antworten. Gast mit E-Mail bekommt einen Hinweis (höchstens alle 15 Min.).
create or replace function public.reply_site_chat(p_chat_id uuid, p_text text)
returns boolean language plpgsql security definer set search_path=public as $$
declare c public.site_chats; v_text text; v_slug text; v_name text; v_mailed boolean := false;
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  select * into c from public.site_chats where id = p_chat_id and creator_id = auth.uid();
  if c.id is null then raise exception 'Chat nicht gefunden.'; end if;
  v_text := left(trim(coalesce(p_text,'')), 4000);
  if v_text = '' then raise exception 'Bitte schreib eine Nachricht.'; end if;
  insert into public.site_chat_messages(chat_id, sender, body) values (c.id, 'creator', v_text);
  if c.visitor_email is not null and (c.last_reply_mail_at is null or c.last_reply_mail_at < now() - interval '15 minutes') then
    select slug, display_name into v_slug, v_name from public.domina_sites where id = c.site_id;
    insert into public.email_outbox(to_email, subject, body_text, link)
    values (c.visitor_email, 'Neue Antwort von ' || coalesce(v_name, 'deiner Domina'),
            'Hallo ' || c.visitor_name || ',' || E'\n\n' || coalesce(v_name, 'Deine Domina') || ' hat dir im Chat geantwortet:' || E'\n\n'
            || left(v_text, 1000) || E'\n\n' || 'Über diesen Link kommst du zurück in deinen Chat:',
            '/d/' || v_slug || '?chat=' || c.token);
    v_mailed := true;
  end if;
  update public.site_chats set updated_at = now(), creator_seen_at = now(),
    last_reply_mail_at = case when v_mailed then now() else last_reply_mail_at end
   where id = c.id;
  return v_mailed;
end $$;
revoke all on function public.reply_site_chat(uuid,text) from public, anon;
grant execute on function public.reply_site_chat(uuid,text) to authenticated;

create or replace function public.mark_site_chat_read(p_chat_id uuid)
returns void language sql security definer set search_path=public as $$
  update public.site_chats set creator_seen_at = now() where id = p_chat_id and creator_id = auth.uid();
$$;
revoke all on function public.mark_site_chat_read(uuid) from public, anon;
grant execute on function public.mark_site_chat_read(uuid) to authenticated;

create or replace function public.set_my_site_chat_enabled(p_enabled boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  update public.domina_sites set chat_enabled = coalesce(p_enabled, true), updated_at = now() where owner_id = auth.uid();
  if not found then raise exception 'Lege zuerst deine Homepage an.'; end if;
end $$;
revoke all on function public.set_my_site_chat_enabled(boolean) from public, anon;
grant execute on function public.set_my_site_chat_enabled(boolean) to authenticated;

-- Übersicht für die Domina (neueste zuerst, mit ungelesenen Nachrichten)
create or replace function public.get_my_site_chats()
returns table(id uuid, visitor_name text, has_email boolean, created_at timestamptz, updated_at timestamptz, unread integer, last_text text, last_from text)
language sql stable security definer set search_path=public as $$
  select c.id, c.visitor_name, c.visitor_email is not null, c.created_at, c.updated_at,
         (select count(*)::int from public.site_chat_messages m where m.chat_id = c.id and m.sender = 'visitor' and (c.creator_seen_at is null or m.created_at > c.creator_seen_at)),
         l.body, l.sender
  from public.site_chats c
  left join lateral (select m.body, m.sender from public.site_chat_messages m where m.chat_id = c.id order by m.created_at desc limit 1) l on true
  where c.creator_id = auth.uid()
  order by c.updated_at desc
  limit 300
$$;
revoke all on function public.get_my_site_chats() from public, anon;
grant execute on function public.get_my_site_chats() to authenticated;

-- Datenschutz: Chats 3 Monate nach der letzten Nachricht löschen (täglich).
create or replace function public.cleanup_site_chats()
returns void language sql security definer set search_path=public as $$
  delete from public.site_chats where updated_at < now() - interval '90 days';
$$;
revoke all on function public.cleanup_site_chats() from public, anon, authenticated;
do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'site-chat-cleanup';
    perform cron.schedule('site-chat-cleanup', '15 3 * * *', 'select public.cleanup_site_chats()');
  end if;
exception when others then raise notice 'pg_cron nicht verfügbar: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
