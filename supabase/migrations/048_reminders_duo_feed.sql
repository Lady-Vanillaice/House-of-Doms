-- House of Doms: Benachrichtigungen wie bei Lady Vanillaice, pro Domina.
--  1. Kalender-Abo: getrennte Abos für Single (rot) und Duo (orange), externe Termine inklusive.
--  2. Antwort-Link für die Duo-Kollegin (ohne Konto): „Passt“ / „Passt nicht“.
--  3. Aufgabe nach der Session (geht 60 Min. nach Ende an den Kunden).
--  4. Automatische Erinnerungen (in der App, zusätzlich als E-Mail, sobald ein E-Mail-Dienst eingerichtet ist):
--     Termin morgen, Anzahlung offen, Aufgabe nach der Session, Tagesliste der Domina, Langzeiterziehung läuft aus.
-- Setzt 042–047 voraus.

-- ---------------------------------------------------------------------------
-- 1. Kalender-Abo
-- ---------------------------------------------------------------------------
drop function if exists public.get_dom_calendar_feed(uuid);
create or replace function public.get_dom_calendar_feed(p_token uuid, p_variant text default 'all')
returns table(event_uid text, event_kind text, title text, description text, location text,
  event_date date, starts_at time, ends_at time, updated_at timestamptz)
language sql security definer set search_path=public stable as $$
  with target_house as (
    select h.id, h.owner_id from public.houses h where h.calendar_feed_token = p_token limit 1
  ),
  studio_events as (
    select 'studio-'||s.id::text, 'studio'::text,
      case when coalesce(s.is_hidden,false) then 'Studiozeit · intern' else 'Studiozeit · verfügbar' end,
      concat_ws(E'\n', case when s.is_duo then 'Duo-Session'||case when nullif(s.duo_partner,'') is not null then ' mit '||s.duo_partner else '' end end,
        case when s.is_content_shoot then 'Content-Dreh' end,
        case when nullif(s.internal_note,'') is not null then 'Interne Notiz: '||s.internal_note end,
        'Puffer: '||coalesce(s.buffer_minutes,45)::text||' Min.'),
      concat_ws(' · ', nullif(s.studio_name,''), nullif(s.room,'')), s.event_date, s.starts_at, s.ends_at,
      coalesce(s.updated_at, s.created_at, now())
    from public.studio_days s join target_house h on h.id = s.house_id
    where p_variant = 'all'
  ),
  booking_events as (
    select 'booking-'||b.id::text, 'booking'::text,
      coalesce(nullif(p.display_name,''), b.guest_name, 'Gast') || ' · ' ||
        case when b.session_type = 'duo' then 'Duo' || coalesce(' mit ' || nullif(s.duo_partner,''), '') else 'Single' end ||
        case when coalesce(s.is_content_shoot,false) then ' · Content' else '' end ||
        case when b.source = 'manual' then ' · extern' else '' end,
      concat_ws(E'\n',
        case when b.duration_minutes is not null then 'Dauer: ' || b.duration_minutes || ' Min.' end,
        case when coalesce(b.rest_time_minutes,0) > 0 then 'Liegezeit: ' || b.rest_time_minutes || ' Min. ' || coalesce(b.rest_time_kind,'') end,
        case when b.prep_package is not null then 'Vorbereitung: ' || b.prep_package end,
        case when coalesce(b.latex_cents,0) > 0 then 'Latex: ' || public.booking_fmt_eur(b.latex_cents) || ' €' end,
        'Preis: ' || public.booking_fmt_eur(b.price_cents) || ' € · Anzahlung ' ||
          case b.deposit_status when 'paid' then 'bezahlt' when 'exempt' then 'keine' else 'offen' end,
        case when nullif(b.intake->>'safeword','') is not null then 'Safeword: ' || (b.intake->>'safeword') end,
        case when nullif(b.intake->>'taboos','') is not null then 'Tabus: ' || (b.intake->>'taboos') end,
        case when nullif(b.intake->>'health','') is not null then 'Gesundheit: ' || (b.intake->>'health') end,
        case when nullif(b.note,'') is not null then 'Nachricht: ' || b.note end,
        case when nullif(b.dom_note,'') is not null then 'Notiz: ' || b.dom_note end),
      coalesce(case when b.private_location is not null then concat_ws(', ', nullif(b.private_location->>'name',''), nullif(b.private_location->>'address','')) end,
        concat_ws(' · ', nullif(s.studio_name,''), nullif(s.room,''))),
      b.event_date, b.starts_at, b.ends_at, coalesce(b.updated_at, b.confirmed_at, b.requested_at, now())
    from public.slot_bookings b
    join target_house h on h.id = b.house_id
    left join public.studio_days s on s.id = b.studio_day_id
    left join public.profiles p on p.id = b.requester_id
    where b.status in ('confirmed','completed') and b.event_date is not null and b.starts_at is not null and b.ends_at is not null
      and (p_variant = 'all' or (p_variant = 'duo') = (b.session_type = 'duo'))
  ),
  task_events as (
    select 'task-'||t.id::text, 'task'::text, 'Aufgabe · '||t.title,
      concat_ws(E'\n', nullif(t.description,''), 'Status: '||t.status::text),
      'House of Doms'::text,
      (t.due_at at time zone 'Europe/Berlin')::date, (t.due_at at time zone 'Europe/Berlin')::time,
      ((t.due_at + interval '30 minutes') at time zone 'Europe/Berlin')::time, coalesce(t.updated_at, t.created_at, now())
    from public.tasks t join target_house h on h.id = t.house_id
    where t.due_at is not null and p_variant = 'all'
  )
  select * from studio_events
  union all select * from booking_events
  union all select * from task_events
  order by 6, 7;
$$;
grant execute on function public.get_dom_calendar_feed(uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Antwort-Link für die Duo-Kollegin
-- ---------------------------------------------------------------------------
alter table public.slot_bookings add column if not exists duo_reply_token uuid;
alter table public.slot_bookings add column if not exists duo_reply text check (duo_reply is null or duo_reply in ('yes','no'));
alter table public.slot_bookings add column if not exists duo_reply_note text check (duo_reply_note is null or char_length(duo_reply_note) <= 500);
alter table public.slot_bookings add column if not exists duo_replied_at timestamptz;
create unique index if not exists slot_bookings_duo_reply_token_uidx on public.slot_bookings(duo_reply_token) where duo_reply_token is not null;
grant select (duo_reply, duo_reply_note, duo_replied_at) on public.slot_bookings to authenticated;

create or replace function public.get_duo_reply_link(p_booking_id uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare v uuid;
begin
  select x.duo_reply_token into v from public.slot_bookings x join public.houses h on h.id = x.house_id
  where x.id = p_booking_id and h.owner_id = auth.uid();
  if not found then raise exception 'Buchung nicht gefunden.'; end if;
  if v is null then
    v := gen_random_uuid();
    update public.slot_bookings set duo_reply_token = v where id = p_booking_id;
  end if;
  return v;
end $$;
grant execute on function public.get_duo_reply_link(uuid) to authenticated;

-- Was die Kollegin sieht: nur Termin, Ort und Domina, keine Kundendaten.
create or replace function public.get_duo_request(p_token uuid)
returns table(domina text, event_date date, starts_at time, ends_at time, duration_minutes integer, studio text,
  status text, duo_reply text, duo_reply_note text)
language sql security definer set search_path=public stable as $$
  select coalesce(nullif(p.display_name,''),'Domina'), b.event_date, b.starts_at, b.ends_at, b.duration_minutes,
    coalesce(nullif(s.studio_name,''), 'Externer Termin'), b.status, b.duo_reply, b.duo_reply_note
  from public.slot_bookings b
  left join public.profiles p on p.id = b.creator_id
  left join public.studio_days s on s.id = b.studio_day_id
  where b.duo_reply_token = p_token;
$$;
grant execute on function public.get_duo_request(uuid) to anon, authenticated;

create or replace function public.answer_duo_request(p_token uuid, p_accept boolean, p_note text default null)
returns void language plpgsql security definer set search_path=public as $$
declare b public.slot_bookings;
begin
  select * into b from public.slot_bookings where duo_reply_token = p_token for update;
  if not found then raise exception 'Link ist ungültig.'; end if;
  if b.status in ('declined','cancelled','completed') then raise exception 'Diese Anfrage ist nicht mehr offen.'; end if;
  update public.slot_bookings set duo_reply = case when p_accept then 'yes' else 'no' end,
    duo_reply_note = nullif(left(trim(coalesce(p_note,'')),500),''), duo_replied_at = now()
  where id = b.id;
  insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
  select h.owner_id, b.house_id, 'session',
    case when p_accept then 'Duo-Kollegin: passt' else 'Duo-Kollegin: passt nicht' end,
    to_char(b.event_date,'DD.MM.YYYY') || ' · ' || to_char(b.starts_at,'HH24:MI') || ' Uhr' ||
      coalesce(' · ' || nullif(left(trim(coalesce(p_note,'')),200),''), ''),
    '/kalender/buchungen?id=' || b.id
  from public.houses h where h.id = b.house_id;
end $$;
grant execute on function public.answer_duo_request(uuid, boolean, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Aufgabe nach der Session
-- ---------------------------------------------------------------------------
alter table public.slot_bookings add column if not exists followup_task text check (followup_task is null or char_length(followup_task) <= 3000);
grant select (followup_task) on public.slot_bookings to authenticated;

create or replace function public.creator_set_followup(p_booking_id uuid, p_text text)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.slot_bookings x set followup_task = nullif(left(trim(coalesce(p_text,'')),3000),''), updated_at = now()
  from public.houses h where h.id = x.house_id and h.owner_id = auth.uid() and x.id = p_booking_id;
  if not found then raise exception 'Buchung nicht gefunden.'; end if;
end $$;
grant execute on function public.creator_set_followup(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Erinnerungen
-- ---------------------------------------------------------------------------
create table if not exists public.booking_reminder_log (
  kind text not null,
  ref_id uuid not null,
  sent_on date not null default (now() at time zone 'Europe/Berlin')::date,
  created_at timestamptz not null default now(),
  primary key (kind, ref_id, sent_on)
);
alter table public.booking_reminder_log enable row level security;

-- Ausgehende E-Mails. Verschickt werden sie vom Server (/api/cron/reminders), sobald ein E-Mail-Dienst eingerichtet ist.
create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references public.profiles(id) on delete cascade,
  to_email text,
  subject text not null,
  body_text text not null,
  link text,
  status text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  attempts integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  check (recipient_id is not null or to_email is not null)
);
create index if not exists email_outbox_pending_idx on public.email_outbox(status, created_at) where status = 'pending';
alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;
revoke all on public.booking_reminder_log from anon, authenticated;

-- In-App-Nachricht plus E-Mail (wenn die Person E-Mails nicht abgeschaltet hat).
create or replace function public.notify_with_email(p_recipient uuid, p_email text, p_house uuid, p_title text, p_body text, p_path text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if p_recipient is not null then
    insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
    values (p_recipient, p_house, 'session', p_title, p_body, p_path);
  end if;
  if p_recipient is not null and exists (select 1 from public.notification_preferences n
      where n.user_id = p_recipient and (not n.email_enabled or not n.bookings_enabled)) then
    return;
  end if;
  insert into public.email_outbox(recipient_id, to_email, subject, body_text, link)
  values (p_recipient, case when p_recipient is null then nullif(trim(p_email),'') end, p_title, p_body, p_path);
exception when others then
  raise notice 'notify_with_email: %', sqlerrm;
end $$;
revoke all on function public.notify_with_email(uuid,text,uuid,text,text,text) from public, anon, authenticated;

create or replace function public.run_booking_reminders()
returns jsonb language plpgsql security definer set search_path=public as $$
declare r record; v_today date := (now() at time zone 'Europe/Berlin')::date;
  v_now_min integer := extract(hour from now() at time zone 'Europe/Berlin')::int * 60 + extract(minute from now() at time zone 'Europe/Berlin')::int;
  n_tomorrow integer := 0; n_deposit integer := 0; n_followup integer := 0; n_daily integer := 0; n_longterm integer := 0;
  v_count integer;
begin
  -- Termin morgen (an Kunde mit Konto oder Gast-E-Mail).
  for r in select b.*, coalesce(nullif(p.display_name,''),'deine Domina') as domina
           from public.slot_bookings b left join public.profiles p on p.id = b.creator_id
           where b.status = 'confirmed' and b.event_date = v_today + 1
             and not exists (select 1 from public.booking_reminder_log l where l.kind = 'tomorrow' and l.ref_id = b.id) loop
    insert into public.booking_reminder_log(kind, ref_id) values ('tomorrow', r.id);
    if r.requester_id is not null or nullif(r.guest_email,'') is not null then
      perform public.notify_with_email(r.requester_id, r.guest_email, r.house_id, 'Erinnerung: dein Termin morgen',
        'Morgen, ' || to_char(r.event_date,'DD.MM.YYYY') || ', ' || to_char(r.starts_at,'HH24:MI') || ' Uhr bei ' || r.domina || '.' ||
        case when r.deposit_status = 'open' and r.deposit_cents > 0 then ' Die Anzahlung ist noch offen.' else '' end, '/kalender');
      n_tomorrow := n_tomorrow + 1;
    end if;
  end loop;

  -- Anzahlung offen: einmal, wenn die Reservierung in weniger als 12 Stunden abläuft.
  for r in select b.* from public.slot_bookings b
           where b.status = 'waiting_deposit' and b.deposit_status = 'open' and b.deposit_cents > 0
             and b.hold_until is not null and b.hold_until > now() and b.hold_until < now() + interval '12 hours'
             and not exists (select 1 from public.booking_reminder_log l where l.kind = 'deposit' and l.ref_id = b.id) loop
    insert into public.booking_reminder_log(kind, ref_id, sent_on) values ('deposit', r.id, '2000-01-01');
    perform public.notify_with_email(r.requester_id, r.guest_email, r.house_id, 'Erinnerung: Anzahlung noch offen',
      'Für deinen Termin am ' || to_char(r.event_date,'DD.MM.YYYY') || ' ist die Anzahlung von ' || public.booking_fmt_eur(r.deposit_cents) ||
      ' € noch offen. Die Reservierung läuft ' || to_char(r.hold_until at time zone 'Europe/Berlin','DD.MM. HH24:MI') || ' Uhr ab.', '/kalender');
    n_deposit := n_deposit + 1;
  end loop;

  -- Aufgabe nach der Session: 60 Minuten nach Ende.
  for r in select b.* from public.slot_bookings b
           where b.status in ('confirmed','completed') and nullif(b.followup_task,'') is not null
             -- echtes Ende (Sessions über Mitternacht enden am Folgetag) + 60 Minuten, in Berliner Zeit
             and b.starts_at is not null and b.ends_at is not null
             and (b.event_date + b.ends_at + case when b.ends_at <= b.starts_at then interval '1 day' else interval '0' end
                  + interval '60 minutes') <= (now() at time zone 'Europe/Berlin')
             and b.event_date >= v_today - 2
             and not exists (select 1 from public.booking_reminder_log l where l.kind = 'followup' and l.ref_id = b.id) loop
    insert into public.booking_reminder_log(kind, ref_id, sent_on) values ('followup', r.id, '2000-01-01');
    perform public.notify_with_email(r.requester_id, r.guest_email, r.house_id, 'Deine Aufgabe nach unserer Session', r.followup_task, '/kalender');
    n_followup := n_followup + 1;
  end loop;

  -- Tagesliste der Domina ab 8 Uhr: Termine, Vorbereitungs-Nachrichten und Langzeit-Aufgaben heute.
  if v_now_min >= 8 * 60 then
    for r in select h.id as house_id, h.owner_id from public.houses h
             where public.is_creator_user(h.owner_id)
               and not exists (select 1 from public.booking_reminder_log l where l.kind = 'daily' and l.ref_id = h.owner_id and l.sent_on = v_today) loop
      insert into public.booking_reminder_log(kind, ref_id) values ('daily', r.owner_id);
      select count(*) into v_count from public.slot_bookings b where b.house_id = r.house_id and b.status = 'confirmed' and b.event_date = v_today;
      declare v_prep integer; v_lz integer; v_dow integer := extract(dow from v_today)::int;
      begin
        select count(*) into v_prep from public.slot_bookings b
        where b.house_id = r.house_id and b.prep_status = 'active' and b.event_date > v_today and coalesce(b.prep_from, v_today) < v_today
          and (v_dow = any(case b.prep_package when 'Intensiv' then array[1,3,5] when 'Plus' then array[1,5] else array[1] end)
               or (b.event_date = v_today + 1 and not exists (
                 select 1 from generate_series(coalesce(b.prep_from, v_today) + 1, b.event_date - 1, interval '1 day') g
                 where extract(dow from g)::int = any(case b.prep_package when 'Intensiv' then array[1,3,5] when 'Plus' then array[1,5] else array[1] end))));
        select count(*) into v_lz from public.dom_longterm_programs p
        where p.owner_id = r.owner_id and p.starts_on < v_today and p.ends_on > v_today
          and v_dow = any(case p.package when 'Premium' then array[1,2,3,4,5] when 'Intensiv' then array[1,3,5] else array[1] end);
        if v_count + v_prep + v_lz > 0 then
          insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
          values (r.owner_id, r.house_id, 'session', 'Heute zu tun',
            concat_ws(' · ', case when v_count > 0 then v_count || ' Termin' || case when v_count = 1 then '' else 'e' end end,
              case when v_prep > 0 then v_prep || ' Vorbereitungs-Nachricht' || case when v_prep = 1 then '' else 'en' end end,
              case when v_lz > 0 then v_lz || ' Langzeit-Aufgabe' || case when v_lz = 1 then '' else 'n' end end),
            case when v_prep + v_lz > 0 then '/kalender/zusatzpakete' else '/kalender/terminplan' end);
          n_daily := n_daily + 1;
        end if;
      end;
    end loop;
  end if;

  -- Langzeiterziehung läuft in 3 Tagen aus → Domina erinnern.
  for r in select p.*, h.id as house_id from public.dom_longterm_programs p
           join public.houses h on h.owner_id = p.owner_id
           where p.ends_on = v_today + 3
             and not exists (select 1 from public.booking_reminder_log l where l.kind = 'longterm_end' and l.ref_id = p.id) loop
    insert into public.booking_reminder_log(kind, ref_id, sent_on) values ('longterm_end', r.id, '2000-01-01');
    insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
    values (r.owner_id, r.house_id, 'session', 'Langzeiterziehung läuft aus',
      r.customer_name || ' · Paket ' || r.package || ' endet am ' || to_char(r.ends_on,'DD.MM.YYYY') || '.', '/kalender/zusatzpakete');
    n_longterm := n_longterm + 1;
  end loop;

  return jsonb_build_object('tomorrow', n_tomorrow, 'deposit', n_deposit, 'followup', n_followup, 'daily', n_daily, 'longterm', n_longterm);
end $$;
revoke all on function public.run_booking_reminders() from public, anon, authenticated;
do $$ begin
  grant execute on function public.run_booking_reminders() to service_role;
  grant select, update on public.email_outbox to service_role;
exception when undefined_object then null; end $$;

-- Bestätigung, Absage und Reservierung zusätzlich per E-Mail (die In-App-Nachricht kommt schon aus creator_update_booking).
create or replace function public.slot_bookings_status_email()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_domina text; v_title text; v_body text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.requester_id is null and nullif(new.guest_email,'') is null then return new; end if;
  select coalesce(nullif(display_name,''),'deine Domina') into v_domina from public.profiles where id = new.creator_id;
  v_title := case new.status when 'confirmed' then 'Dein Termin ist bestätigt'
                             when 'waiting_deposit' then 'Dein Termin ist reserviert'
                             when 'declined' then 'Deine Anfrage wurde abgelehnt'
                             when 'cancelled' then 'Dein Termin wurde abgesagt' end;
  if v_title is null then return new; end if;
  v_body := to_char(new.event_date,'DD.MM.YYYY') || ', ' || to_char(new.starts_at,'HH24:MI') || '–' || to_char(new.ends_at,'HH24:MI') || ' Uhr bei ' || v_domina || '.' ||
    case when new.status in ('confirmed','waiting_deposit') and new.deposit_status = 'open' and new.deposit_cents > 0
      then ' Anzahlung: ' || public.booking_fmt_eur(new.deposit_cents) || ' €. Details im Kalender.' else '' end;
  -- Mit Konto gibt es die In-App-Nachricht schon; hier nur die E-Mail.
  if exists (select 1 from public.notification_preferences n where n.user_id = new.requester_id and (not n.email_enabled or not n.bookings_enabled)) then
    return new;
  end if;
  insert into public.email_outbox(recipient_id, to_email, subject, body_text, link)
  values (new.requester_id, case when new.requester_id is null then new.guest_email end, v_title, v_body, '/kalender');
  return new;
exception when others then
  raise notice 'slot_bookings_status_email: %', sqlerrm;
  return new;
end $$;
drop trigger if exists slot_bookings_status_email on public.slot_bookings;
create trigger slot_bookings_status_email after update of status on public.slot_bookings
  for each row execute function public.slot_bookings_status_email();

-- Alle 15 Minuten im Hintergrund (falls pg_cron verfügbar ist; sonst ruft /api/cron/reminders die Funktion auf).
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'hod-booking-reminders';
  perform cron.schedule('hod-booking-reminders', '*/15 * * * *', 'select public.run_booking_reminders()');
exception when others then
  raise notice 'pg_cron nicht verfügbar: %', sqlerrm;
end $$;

select pg_notify('pgrst','reload schema');
