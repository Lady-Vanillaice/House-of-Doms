-- House of Doms: Push-Nachrichten aufs Handy (wie bei Lady Vanillaice, aber für jede Person einzeln)
--   * Jede Person kann auf jedem Gerät Push einschalten (Tabelle push_subscriptions).
--   * Jede neue Mitteilung (public.notifications) wird sofort als Push verschickt, wenn die Person
--     Push eingeschaltet hat, die Kategorie erlaubt ist und keine Ruhezeit läuft.
--   * Neue Nachrichten in der Kammer erzeugen jetzt auch eine Mitteilung (und damit einen Push).
--   * Zustellung: Datenbank ruft sofort /api/push/dispatch auf (pg_net); pg_cron holt jede Minute Liegengebliebenes nach.
--   * Schlüssel (VAPID) und Zugangs-Token liegen nur in private_settings (für niemanden außer service_role lesbar).

-- ---------------------------------------------------------------------------
-- 1. Geräte
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 2000),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 300),
  auth text not null check (char_length(auth) <= 100),
  user_agent text check (user_agent is null or char_length(user_agent) <= 400),
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
drop policy if exists "push own devices read" on public.push_subscriptions;
create policy "push own devices read" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
drop policy if exists "push own devices delete" on public.push_subscriptions;
create policy "push own devices delete" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());

-- Gerät anmelden: speichert das Gerät und schaltet Push in den Einstellungen ein.
create or replace function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  if p_endpoint is null or p_endpoint not like 'https://%' or char_length(p_endpoint) > 2000 then raise exception 'Ungültiges Gerät.'; end if;
  if nullif(p_p256dh,'') is null or nullif(p_auth,'') is null then raise exception 'Ungültiges Gerät.'; end if;
  insert into public.push_subscriptions(endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), left(p_p256dh, 300), left(p_auth, 100), left(p_user_agent, 400))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, created_at = now();
  insert into public.notification_preferences(user_id, push_enabled) values (auth.uid(), true)
  on conflict (user_id) do update set push_enabled = true, updated_at = now();
end $$;
revoke all on function public.register_push_subscription(text,text,text,text) from public, anon;
grant execute on function public.register_push_subscription(text,text,text,text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Welche Mitteilungen schon als Push raus sind
-- ---------------------------------------------------------------------------
alter table public.notifications add column if not exists push_sent_at timestamptz;
create index if not exists notifications_push_pending_idx on public.notifications(created_at) where push_sent_at is null;

-- Kategorie einer Mitteilung -> Schalter in den Einstellungen
create or replace function public._push_allowed(p_kind text, p_path text, n public.notification_preferences)
returns boolean language sql immutable as $$
  select case
    when p_kind = 'message' then n.messages_enabled
    when p_kind in ('task','evidence','application') then n.tasks_enabled
    when p_kind in ('chastity','keuschhaltung') or coalesce(p_path,'') like '/keuschhaltung%' then n.chastity_enabled
    when p_kind in ('tribute') or coalesce(p_path,'') like '/tribute%' then n.tribute_enabled
    when p_kind in ('session','duo','video','refund','booking','call') then n.bookings_enabled
    else true
  end
$$;

-- Ruhezeit nach deutscher Uhrzeit (von–bis, auch über Mitternacht)
create or replace function public._push_quiet(n public.notification_preferences)
returns boolean language sql stable as $$
  select case
    when n.quiet_hours_start is null or n.quiet_hours_end is null or n.quiet_hours_start = n.quiet_hours_end then false
    when n.quiet_hours_start < n.quiet_hours_end then
      (now() at time zone 'Europe/Berlin')::time >= n.quiet_hours_start and (now() at time zone 'Europe/Berlin')::time < n.quiet_hours_end
    else
      (now() at time zone 'Europe/Berlin')::time >= n.quiet_hours_start or (now() at time zone 'Europe/Berlin')::time < n.quiet_hours_end
  end
$$;

-- Holt offene Mitteilungen (höchstens 30 Min. alt), markiert sie als erledigt und gibt nur die zurück,
-- die wirklich als Push raus sollen. Nur für den Server (service_role).
create or replace function public.claim_push_notifications(p_id uuid default null, p_limit int default 100)
returns table(id uuid, recipient_id uuid, kind text, title text, body text, target_path text)
language plpgsql security definer set search_path=public as $$
begin
  return query
  with picked as (
    select x.id from public.notifications x
    where x.push_sent_at is null
      and x.created_at > now() - interval '30 minutes'
      and (p_id is null or x.id = p_id)
      and exists (select 1 from public.push_subscriptions s where s.user_id = x.recipient_id)
    order by x.created_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
    for update skip locked
  ), marked as (
    update public.notifications x set push_sent_at = now()
    from picked where x.id = picked.id
    returning x.id, x.recipient_id, x.kind, x.title, x.body, x.target_path
  )
  select m.id, m.recipient_id, m.kind, m.title, m.body, m.target_path
  from marked m
  left join public.notification_preferences n on n.user_id = m.recipient_id
  where coalesce(n.push_enabled, false)
    and public._push_allowed(m.kind, m.target_path, n)
    and not public._push_quiet(n);
end $$;
revoke all on function public.claim_push_notifications(uuid,int) from public, anon, authenticated;
grant execute on function public.claim_push_notifications(uuid,int) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Neue Kammer-Nachricht -> Mitteilung an die Empfängerin / den Empfänger
-- ---------------------------------------------------------------------------
create or replace function public._message_notify()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_name text;
begin
  if new.recipient_id is null or new.recipient_id = new.sender_id then return null; end if;
  select coalesce(nullif(trim(display_name),''), 'Jemand') into v_name from public.profiles where id = new.sender_id;
  insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
  values (new.recipient_id, new.house_id, 'message', 'Neue Nachricht von ' || coalesce(v_name, 'Jemand'),
          case when nullif(trim(coalesce(new.body,'')),'') is not null then left(new.body, 140)
               when new.attachment_type = 'video' then 'Hat dir ein Video geschickt.'
               when new.attachment_type = 'image' then 'Hat dir ein Bild geschickt.'
               else 'Neue Nachricht in der Kammer.' end,
          '/kammer');
  return null;
exception when others then
  raise notice '_message_notify: %', sqlerrm;
  return null;
end $$;
revoke all on function public._message_notify() from public, anon, authenticated;
drop trigger if exists messages_notify on public.messages;
create trigger messages_notify after insert on public.messages for each row execute function public._message_notify();

-- ---------------------------------------------------------------------------
-- 4. Sofort-Zustellung über pg_net + Nachholen über pg_cron
-- ---------------------------------------------------------------------------
do $$ begin
  create extension if not exists pg_net;
exception when others then raise notice 'pg_net nicht verfügbar: %', sqlerrm;
end $$;

insert into public.private_settings(key, value)
values ('push_dispatch_token', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;
insert into public.private_settings(key, value)
values ('push_dispatch_url', 'https://www.house-of-doms.com/api/push/dispatch')
on conflict (key) do nothing;

create or replace function public._push_call_dispatch(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_url text; v_token text;
begin
  if to_regnamespace('net') is null then return; end if;
  select value into v_url from public.private_settings where key = 'push_dispatch_url';
  select value into v_token from public.private_settings where key = 'push_dispatch_token';
  if v_url is null or v_token is null then return; end if;
  perform net.http_post(
    url := v_url,
    body := case when p_id is null then '{}'::jsonb else jsonb_build_object('id', p_id) end,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_token),
    timeout_milliseconds := 8000
  );
exception when others then
  raise notice '_push_call_dispatch: %', sqlerrm;
end $$;
revoke all on function public._push_call_dispatch(uuid) from public, anon, authenticated;

create or replace function public._notification_push()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if exists (select 1 from public.push_subscriptions s where s.user_id = new.recipient_id) then
    perform public._push_call_dispatch(new.id);
  end if;
  return null;
exception when others then
  return null;
end $$;
revoke all on function public._notification_push() from public, anon, authenticated;
drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications for each row execute function public._notification_push();

-- Jede Minute: falls etwas liegen geblieben ist (z. B. Server kurz nicht erreichbar), nochmal anstoßen.
create or replace function public.push_dispatch_tick()
returns void language plpgsql security definer set search_path=public as $$
begin
  if exists (select 1 from public.notifications x
             where x.push_sent_at is null and x.created_at > now() - interval '30 minutes'
               and x.created_at < now() - interval '20 seconds'
               and exists (select 1 from public.push_subscriptions s where s.user_id = x.recipient_id)) then
    perform public._push_call_dispatch(null);
  end if;
end $$;
revoke all on function public.push_dispatch_tick() from public, anon, authenticated;

do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'push-dispatch';
    perform cron.schedule('push-dispatch', '* * * * *', 'select public.push_dispatch_tick()');
  end if;
exception when others then raise notice 'pg_cron nicht verfügbar: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
