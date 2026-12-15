-- House of Doms: Buchung verwalten wie bei Lady Vanillaice, pro Domina.
-- Ablauf mit genauen Zeiten (Session, Liegezeit, Kollegin übernimmt, Duo-Session), Umplanen,
-- externe Termine (Gäste ohne Konto), Latex-Aufpreis, privater Terminort,
-- Session abschließen mit Dokumentation und Kunden-Verlauf. Setzt 042 und 043 voraus.

-- ---------------------------------------------------------------------------
-- 1. Neue Spalten
-- ---------------------------------------------------------------------------
alter table public.slot_bookings alter column requester_id drop not null;
alter table public.slot_bookings add column if not exists event_date date;
alter table public.slot_bookings add column if not exists source text not null default 'platform';
alter table public.slot_bookings add column if not exists guest_name text;
alter table public.slot_bookings add column if not exists guest_email text;
alter table public.slot_bookings add column if not exists guest_contact text;
-- Ablauf: [{"kind":"session|liegezeit|kollegin|duo","start":840,"end":900,"supervised":false,"colleague":"…"}]
-- start/end = Minuten ab Mitternacht des Termintags (über Mitternacht > 1440).
alter table public.slot_bookings add column if not exists session_plan jsonb;
alter table public.slot_bookings add column if not exists latex_cents integer not null default 0;
-- Privater Terminort statt Studio: {"name":"…","address":"…","notes":"…"}
alter table public.slot_bookings add column if not exists private_location jsonb;
-- Dokumentation nach der Session (nur Domina): Raum, Kollegin, Ablauf, Was kam gut an, Grenzen, Nächstes Mal, Geschenke, Notizen
alter table public.slot_bookings add column if not exists session_report jsonb;
alter table public.slot_bookings add column if not exists completed_at timestamptz;

do $$ begin
  alter table public.slot_bookings add constraint slot_bookings_source_check check (source in ('platform','manual'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.slot_bookings add constraint slot_bookings_latex_check check (latex_cents >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.slot_bookings add constraint slot_bookings_guest_check check (requester_id is not null or guest_name is not null);
exception when duplicate_object then null; end $$;

update public.slot_bookings b set event_date = d.event_date from public.studio_days d where d.id = b.studio_day_id and b.event_date is null;
create index if not exists slot_bookings_creator_day_idx on public.slot_bookings(creator_id, event_date);

-- Termintag und Domina immer mitführen (auch bei Buchungen über ein Zeitfenster).
create or replace function public.slot_bookings_fill_day()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.studio_day_id is not null and (new.event_date is null or new.creator_id is null) then
    select coalesce(new.event_date, d.event_date), coalesce(new.creator_id, d.creator_id)
      into new.event_date, new.creator_id from public.studio_days d where d.id = new.studio_day_id;
  end if;
  return new;
end $$;
drop trigger if exists slot_bookings_fill_day on public.slot_bookings;
create trigger slot_bookings_fill_day before insert or update of studio_day_id on public.slot_bookings
  for each row execute function public.slot_bookings_fill_day();

-- Gäste lesen ihre Buchungen nur noch ohne interne Felder; ändern geht nur über die Funktionen.
drop policy if exists "requester or house owner updates booking" on public.slot_bookings;
drop policy if exists "house owner updates booking" on public.slot_bookings;
create policy "house owner updates booking" on public.slot_bookings for update to authenticated
  using (exists(select 1 from public.houses h where h.id = slot_bookings.house_id and h.owner_id = auth.uid()))
  with check (exists(select 1 from public.houses h where h.id = slot_bookings.house_id and h.owner_id = auth.uid()));
revoke select on public.slot_bookings from anon, authenticated;
grant select (id, slot_id, house_id, requester_id, status, note, price_cents, currency, requested_at, confirmed_at,
  cancelled_at, studio_day_id, starts_at, ends_at, creator_id, session_type, duration_minutes, rest_time_minutes,
  rest_time_kind, session_price_cents, rest_time_price_cents, deposit_cents, deposit_status, hold_until,
  rest_paid_cents, fully_paid, updated_at, event_date, latex_cents) on public.slot_bookings to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Belegte Zeiten einer Buchung (Ablauf berücksichtigt)
-- Unbeaufsichtigte Liegezeit, „Kollegin übernimmt“ und Lücken im Ablauf bleiben frei buchbar.
-- ---------------------------------------------------------------------------
create or replace function public.booking_block_ranges(b public.slot_bookings)
returns table(s integer, e integer) language sql immutable as $$
  select (p->>'start')::int, (p->>'end')::int
  from jsonb_array_elements(case when jsonb_typeof(b.session_plan) = 'array' and jsonb_array_length(b.session_plan) > 0 then b.session_plan else '[]'::jsonb end) p
  where not ((p->>'kind') = 'kollegin' or ((p->>'kind') = 'liegezeit' and not coalesce((p->>'supervised')::boolean,false)))
  union all
  select x.s, x.s + case when b.duration_minutes is not null and b.duration_minutes > 0 then b.duration_minutes
                         else ((extract(epoch from (b.ends_at - b.starts_at))/60)::int + 1440) % 1440 end
  from (select (extract(epoch from b.starts_at)/60)::int as s) x
  where not coalesce(jsonb_typeof(b.session_plan) = 'array' and jsonb_array_length(b.session_plan) > 0, false) and b.starts_at is not null;
$$;

-- Selbst eingetragene Termine blockieren immer, auch wenn die Anzahlung noch fehlt
-- (bei Anfragen von Gästen gilt weiter die Reservierungsfrist hold_until).
create or replace function public.booking_is_blocking(b public.slot_bookings)
returns boolean language sql stable as $$
  select case
    when b.status in ('requested','confirmed') then true
    when b.status = 'waiting_deposit' then b.source = 'manual' or (b.hold_until is not null and b.hold_until > now())
    else false end;
$$;

-- Konflikte auch über Mitternacht: Termine vom Vortag/Folgetag werden um ±1440 Minuten verschoben mitgeprüft.
create or replace function public.booking_conflicts(
  p_creator uuid, p_date date, p_start integer, p_end integer, p_buffer integer, p_exclude uuid default null
) returns boolean language sql security definer set search_path=public stable as $$
  select exists(
    select 1 from public.slot_bookings b, lateral public.booking_block_ranges(b) r
    where b.creator_id = p_creator and b.event_date between p_date - 1 and p_date + 1 and b.id is distinct from p_exclude
      and public.booking_is_blocking(b)
      and p_start < r.e + (b.event_date - p_date) * 1440 + coalesce(p_buffer,0)
      and p_end > r.s + (b.event_date - p_date) * 1440 - coalesce(p_buffer,0)
  );
$$;

create or replace function public.booking_minutes_time(p integer)
returns time language sql immutable as $$
  select case when p >= 1440 then '24:00'::time when p <= 0 then '00:00'::time else make_interval(mins => p)::time end;
$$;

-- Zeitleiste: belegte Zeiten des ganzen Tages dieser Domina (auch externe Termine), ohne persönliche Daten.
drop function if exists public.get_window_busy(uuid);
create function public.get_window_busy(p_window_id uuid)
returns table(starts_at time, ends_at time, kind text, buffer_minutes integer)
language plpgsql security definer set search_path=public stable as $$
declare s public.studio_days;
begin
  select * into s from public.studio_days where id = p_window_id;
  if not found or not public.can_book_window(s) then return; end if;
  return query
    select public.booking_minutes_time(r.s), public.booking_minutes_time(r.e),
      case when b.status = 'confirmed' then case when b.session_type = 'single' then 'single_only' else 'booked' end
           when b.status = 'waiting_deposit' then 'reserved'
           else 'requested' end,
      s.buffer_minutes
    from public.slot_bookings b, lateral public.booking_block_ranges(b) r
    where b.creator_id = s.creator_id and b.event_date = s.event_date and public.booking_is_blocking(b)
    union all
    -- Termine vom Vortag, die über Mitternacht in diesen Tag reichen
    select public.booking_minutes_time(0), public.booking_minutes_time(r.e - 1440),
      case when b.status = 'confirmed' then case when b.session_type = 'single' then 'single_only' else 'booked' end
           when b.status = 'waiting_deposit' then 'reserved'
           else 'requested' end,
      s.buffer_minutes
    from public.slot_bookings b, lateral public.booking_block_ranges(b) r
    where b.creator_id = s.creator_id and b.event_date = s.event_date - 1 and public.booking_is_blocking(b) and r.e > 1440
    order by 1;
end $$;
grant execute on function public.get_window_busy(uuid) to anon, authenticated;

drop function if exists public.get_bookable_windows(uuid);
create function public.get_bookable_windows(p_creator_id uuid default null)
returns table(
  id uuid, house_id uuid, creator_id uuid, creator_name text, event_date date, starts_at time, ends_at time,
  studio_name text, room text, session_mode text, duo_partner text, is_content_shoot boolean,
  buffer_minutes integer, fully_booked boolean, min_minutes integer
)
language sql security definer set search_path=public stable as $$
  select s.id, s.house_id, s.creator_id, coalesce(nullif(p.display_name,''),'Domina'), s.event_date, s.starts_at, s.ends_at,
    s.studio_name, s.room, s.session_mode, case when s.hide_duo_partner then null else s.duo_partner end,
    s.is_content_shoot, s.buffer_minutes,
    s.marked_full or not exists (
      select 1 from generate_series(0, greatest(0, (extract(epoch from (s.ends_at - s.starts_at))/60)::int - coalesce(s.min_minutes,30)), 15) g(m)
      where not public.booking_conflicts(s.creator_id, s.event_date,
        (extract(epoch from s.starts_at)/60)::int + g.m,
        (extract(epoch from s.starts_at)/60)::int + g.m + coalesce(s.min_minutes,30), s.buffer_minutes)
    ),
    s.min_minutes
  from public.studio_days s
  left join public.profiles p on p.id = s.creator_id
  where s.event_date >= (now() at time zone 'Europe/Berlin')::date
    and (p_creator_id is null or s.creator_id = p_creator_id)
    and public.can_book_window(s)
    and not public.is_domina_on_vacation(s.creator_id, s.event_date)
    and (p_creator_id is not null or exists(
      select 1 from public.memberships m where m.house_id = s.house_id and m.member_id = auth.uid() and m.ended_at is null))
  order by s.event_date, s.starts_at;
$$;
grant execute on function public.get_bookable_windows(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Buchungsanfrage (wie 042, Überschneidung jetzt mit Ablauf und externen Terminen)
-- ---------------------------------------------------------------------------
create or replace function public.request_studio_booking_v2(
  p_studio_day_id uuid,
  p_start time,
  p_duration_minutes integer,
  p_session_type text default 'single',
  p_rest_time_minutes integer default 0,
  p_rest_time_kind text default null,
  p_intake jsonb default '{}'::jsonb,
  p_note text default null,
  p_age_confirmed boolean default false
) returns uuid
language plpgsql security definer set search_path=public as $$
declare
  s public.studio_days; st public.domina_booking_settings; v_end time; v_id uuid; v_special record;
  v_session integer; v_rest integer; v_total integer; v_deposit integer; v_deposit_status text; v_type text;
  v_now timestamp := now() at time zone 'Europe/Berlin'; v_start_min integer;
begin
  if auth.uid() is null then raise exception 'Bitte melde dich an, um eine Session anzufragen.'; end if;
  if not coalesce(p_age_confirmed,false) then raise exception 'Bitte bestätige, dass du volljährig bist.'; end if;
  select * into s from public.studio_days where id = p_studio_day_id for update;
  if not found or not public.can_book_window(s) then raise exception 'Dieser Termin ist nicht mehr verfügbar.'; end if;
  if s.creator_id = auth.uid() then raise exception 'Du kannst dein eigenes Zeitfenster nicht buchen.'; end if;
  if p_duration_minutes is null or p_duration_minutes < 15 or p_duration_minutes > 1440 then raise exception 'Bitte wähle eine gültige Dauer.'; end if;
  if p_start < s.starts_at then raise exception 'Die Session muss im freigegebenen Zeitfenster liegen.'; end if;
  if (extract(epoch from (s.ends_at - p_start)) / 60) < p_duration_minutes then
    raise exception 'Die gewünschte Dauer passt nicht mehr in das Zeitfenster.';
  end if;
  v_end := p_start + make_interval(mins => p_duration_minutes);
  if (s.event_date + p_start) < v_now then raise exception 'Diese Startzeit liegt in der Vergangenheit.'; end if;

  v_type := coalesce(p_session_type,'single');
  if s.session_mode = 'single' then v_type := 'single';
  elsif s.session_mode = 'duo' then v_type := 'duo';
  elsif v_type not in ('single','duo') then raise exception 'Bitte wähle Single oder Duo.'; end if;

  select * into v_special from public.calendar_specials c where c.creator_id = s.creator_id and c.special_date = s.event_date;
  if found and v_special.min_hours is not null and p_duration_minutes < v_special.min_hours * 60 then
    raise exception 'An diesem Tag gilt: mindestens % Stunden Session.', trim(to_char(v_special.min_hours,'FM990D##'));
  end if;

  v_start_min := (extract(epoch from p_start)/60)::int;
  if public.booking_conflicts(s.creator_id, s.event_date, v_start_min, v_start_min + p_duration_minutes, s.buffer_minutes) then
    raise exception 'Diese Zeit ist leider schon belegt. Bitte wähle eine andere Startzeit.';
  end if;

  st := public.booking_settings_for(s.creator_id);
  if not st.rest_time_enabled or coalesce(p_rest_time_minutes,0) <= 0 then
    p_rest_time_minutes := 0; p_rest_time_kind := null;
  else
    if p_rest_time_minutes > p_duration_minutes then raise exception 'Die Liegezeit liegt innerhalb der Sessiondauer und darf nicht länger sein.'; end if;
    p_rest_time_kind := case when p_rest_time_kind = 'beaufsichtigt' then 'beaufsichtigt' else 'unbeaufsichtigt' end;
  end if;

  v_session := public.booking_session_price_cents(st, p_duration_minutes, v_type);
  v_rest := public.booking_rest_time_price_cents(st, p_rest_time_minutes, p_rest_time_kind);
  v_total := coalesce(v_session,0) + v_rest;
  v_deposit := case st.deposit_mode when 'fixed' then least(st.deposit_value, v_total)
                                    when 'percent' then round(v_total * st.deposit_value / 100.0)::int
                                    else 0 end;
  v_deposit_status := case when st.deposit_mode = 'none' then 'none' else 'open' end;

  insert into public.slot_bookings(
    studio_day_id, house_id, creator_id, requester_id, event_date, starts_at, ends_at, status, note, price_cents, currency,
    session_type, duration_minutes, rest_time_minutes, rest_time_kind, session_price_cents, rest_time_price_cents,
    deposit_cents, deposit_status, intake, age_confirmed, payment_provider
  ) values (
    s.id, s.house_id, s.creator_id, auth.uid(), s.event_date, p_start, v_end, 'requested', nullif(trim(coalesce(p_note,'')),''), v_total, 'EUR',
    v_type, p_duration_minutes, p_rest_time_minutes, p_rest_time_kind, v_session, v_rest,
    v_deposit, v_deposit_status, coalesce(p_intake,'{}'::jsonb), true, 'manual'
  ) returning id into v_id;

  insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
  values (s.creator_id, s.house_id, 'session', 'Neue Buchungsanfrage',
    to_char(s.event_date,'DD.MM.YYYY') || ' · ' || to_char(p_start,'HH24:MI') || '–' || to_char(v_end,'HH24:MI') ||
    case when v_type = 'duo' then ' · Duo' else ' · Single' end, '/kalender/buchungen?id=' || v_id);
  return v_id;
end $$;
grant execute on function public.request_studio_booking_v2(uuid,time,integer,text,integer,text,jsonb,text,boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Domina: Buchungsliste mit allen neuen Feldern
-- ---------------------------------------------------------------------------
drop function if exists public.get_my_creator_bookings();
create function public.get_my_creator_bookings()
returns table(
  id uuid, studio_day_id uuid, event_date date, starts_at time, ends_at time, studio_name text, session_mode text,
  duo_partner text, requester_id uuid, requester_name text, status text, note text, dom_note text,
  session_type text, duration_minutes integer, rest_time_minutes integer, rest_time_kind text,
  session_price_cents integer, rest_time_price_cents integer, price_cents integer,
  deposit_cents integer, deposit_status text, deposit_method text, deposit_paid_at date, deposit_exemption_reason text,
  hold_until timestamptz, rest_paid_cents integer, rest_method text, rest_paid_at date, fully_paid boolean,
  intake jsonb, requested_at timestamptz, updated_at timestamptz,
  source text, guest_email text, guest_contact text, session_plan jsonb, latex_cents integer,
  private_location jsonb, session_report jsonb, completed_at timestamptz, buffer_minutes integer
)
language sql security definer set search_path=public stable as $$
  select b.id, b.studio_day_id, coalesce(b.event_date, d.event_date), b.starts_at, b.ends_at,
    coalesce(d.studio_name, case when b.private_location is not null then 'Privater Terminort' else 'Externer Termin' end),
    d.session_mode, d.duo_partner,
    b.requester_id, coalesce(nullif(p.display_name,''), b.guest_name, 'Gast'), b.status, b.note, b.dom_note,
    b.session_type, b.duration_minutes, b.rest_time_minutes, b.rest_time_kind,
    b.session_price_cents, b.rest_time_price_cents, b.price_cents,
    b.deposit_cents, b.deposit_status, b.deposit_method, b.deposit_paid_at, b.deposit_exemption_reason,
    b.hold_until, b.rest_paid_cents, b.rest_method, b.rest_paid_at, b.fully_paid,
    b.intake, b.requested_at, b.updated_at,
    b.source, b.guest_email, b.guest_contact, b.session_plan, b.latex_cents,
    b.private_location, b.session_report, b.completed_at, coalesce(d.buffer_minutes, 0)
  from public.slot_bookings b
  join public.houses h on h.id = b.house_id and h.owner_id = auth.uid()
  left join public.studio_days d on d.id = b.studio_day_id
  left join public.profiles p on p.id = b.requester_id
  order by coalesce(b.event_date, d.event_date) desc nulls last, b.starts_at desc;
$$;
grant execute on function public.get_my_creator_bookings() to authenticated;

-- Gast: privater Ort erscheint nach der Bestätigung statt des Studios.
drop function if exists public.get_my_studio_bookings();
create function public.get_my_studio_bookings()
returns table(
  id uuid, creator_name text, event_date date, starts_at time, ends_at time, studio_name text, status text,
  session_type text, duration_minutes integer, rest_time_minutes integer, rest_time_kind text, price_cents integer,
  deposit_cents integer, deposit_status text, hold_until timestamptz, rest_paid_cents integer, fully_paid boolean,
  deposit_instructions text, requested_at timestamptz, latex_cents integer
)
language sql security definer set search_path=public stable as $$
  select b.id, coalesce(nullif(p.display_name,''),'Domina'), coalesce(b.event_date, d.event_date), b.starts_at, b.ends_at,
    case when b.status not in ('confirmed','completed') then 'Ort nach Bestätigung'
         when b.private_location is not null then concat_ws(', ', nullif(b.private_location->>'name',''), nullif(b.private_location->>'address',''))
         else d.studio_name end,
    b.status, b.session_type, b.duration_minutes, b.rest_time_minutes, b.rest_time_kind, b.price_cents,
    b.deposit_cents, b.deposit_status, b.hold_until, b.rest_paid_cents, b.fully_paid,
    case when b.deposit_status = 'open' and b.deposit_cents > 0 and b.status in ('waiting_deposit','confirmed')
      then (public.booking_settings_for(b.creator_id)).deposit_instructions else null end,
    b.requested_at, b.latex_cents
  from public.slot_bookings b
  left join public.studio_days d on d.id = b.studio_day_id
  left join public.profiles p on p.id = b.creator_id
  where b.requester_id = auth.uid()
  order by coalesce(b.event_date, d.event_date) desc nulls last, b.starts_at desc;
$$;
grant execute on function public.get_my_studio_bookings() to authenticated;

-- Früher gebuchte Sessions desselben Gastes bei dieser Domina (Konto oder E-Mail).
create or replace function public.get_booking_customer_history(p_booking_id uuid)
returns table(id uuid, event_date date, starts_at time, ends_at time, status text, session_type text,
  duration_minutes integer, price_cents integer, session_report jsonb, dom_note text)
language plpgsql security definer set search_path=public stable as $$
declare b public.slot_bookings;
begin
  select x.* into b from public.slot_bookings x join public.houses h on h.id = x.house_id
  where x.id = p_booking_id and h.owner_id = auth.uid();
  if not found then raise exception 'Buchung nicht gefunden.'; end if;
  return query
    select o.id, o.event_date, o.starts_at, o.ends_at, o.status, o.session_type, o.duration_minutes, o.price_cents,
      o.session_report, o.dom_note
    from public.slot_bookings o join public.houses h on h.id = o.house_id and h.owner_id = auth.uid()
    where o.id <> b.id and (
      (b.requester_id is not null and o.requester_id = b.requester_id)
      or (b.guest_email is not null and lower(o.guest_email) = lower(b.guest_email)))
    order by o.event_date desc nulls last, o.starts_at desc
    limit 50;
end $$;
grant execute on function public.get_booking_customer_history(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Domina: Status, Zahlungen, Ablauf, Latex, Ort, Abschluss
-- ---------------------------------------------------------------------------
-- Prüft einen Ablauf und liefert ihn bereinigt zurück.
create or replace function public.booking_clean_plan(p jsonb)
returns jsonb language plpgsql immutable as $$
declare item jsonb; out jsonb := '[]'::jsonb; v_last integer := -1; v_s integer; v_e integer; v_kind text;
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then return null; end if;
  if jsonb_array_length(p) > 12 then raise exception 'Höchstens 12 Abschnitte im Ablauf.'; end if;
  for item in select * from jsonb_array_elements(p) loop
    v_kind := item->>'kind'; v_s := (item->>'start')::int; v_e := (item->>'end')::int;
    if v_kind not in ('session','liegezeit','kollegin','duo') then raise exception 'Unbekannter Abschnitt im Ablauf.'; end if;
    if v_s is null or v_e is null or v_s < 0 or v_e <= v_s or v_e > 2880 then raise exception 'Bitte gültige Zeiten im Ablauf angeben.'; end if;
    if v_s < v_last then raise exception 'Die Abschnitte im Ablauf dürfen sich nicht überschneiden.'; end if;
    v_last := v_e;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'kind', v_kind, 'start', v_s, 'end', v_e,
      'supervised', case when v_kind = 'liegezeit' then coalesce((item->>'supervised')::boolean,false) end,
      'colleague', case when v_kind in ('kollegin','duo') then nullif(left(trim(coalesce(item->>'colleague','')),80),'') end)));
  end loop;
  return out;
end $$;

create or replace function public.creator_update_booking(
  p_booking_id uuid,
  p_action text,
  p_deposit_cents integer default null,
  p_method text default null,
  p_paid_at date default null,
  p_amount_cents integer default null,
  p_reason text default null,
  p_note text default null,
  p_data jsonb default null
) returns void language plpgsql security definer set search_path=public as $$
declare b public.slot_bookings; st public.domina_booking_settings; v_title text; v_body text := ''; v_was_blocking boolean;
  v_buffer integer := 0; v_old public.slot_bookings; v_conflict boolean := false; r record;
begin
  select x.* into b from public.slot_bookings x join public.houses h on h.id = x.house_id
  where x.id = p_booking_id and h.owner_id = auth.uid() for update of x;
  if not found then raise exception 'Buchung nicht gefunden.'; end if;
  v_old := b;
  select coalesce(d.buffer_minutes,0) into v_buffer from public.studio_days d where d.id = b.studio_day_id;
  v_buffer := coalesce(v_buffer,0);
  st := public.booking_settings_for(auth.uid());
  v_was_blocking := public.booking_is_blocking(b);

  if p_deposit_cents is not null then
    if p_deposit_cents < 0 then raise exception 'Anzahlung darf nicht negativ sein.'; end if;
    b.deposit_cents := p_deposit_cents;
    if b.deposit_status in ('none','open') then b.deposit_status := case when p_deposit_cents > 0 then 'open' else 'none' end; end if;
  end if;

  if p_action = 'confirm' then
    b.status := 'confirmed'; b.hold_until := null; b.confirmed_at := now(); b.cancelled_at := null;
    v_title := 'Session bestätigt';
    v_body := case when b.deposit_status = 'open' and b.deposit_cents > 0
      then 'Bitte leiste die Anzahlung von ' || public.booking_fmt_eur(b.deposit_cents) || ' €. Details findest du im Kalender.' else '' end;
  elsif p_action = 'reserve' then
    b.status := 'waiting_deposit'; b.hold_until := now() + make_interval(hours => st.reservation_hold_hours); b.cancelled_at := null;
    if b.deposit_status = 'none' and b.deposit_cents > 0 then b.deposit_status := 'open'; end if;
    v_title := 'Termin reserviert';
    v_body := 'Dein Termin ist für ' || st.reservation_hold_hours || ' Stunden reserviert. Bitte leiste die Anzahlung von '
      || public.booking_fmt_eur(b.deposit_cents) || ' €.';
  elsif p_action = 'await_deposit' then
    b.status := 'waiting_deposit'; b.hold_until := null; b.cancelled_at := null;
    if b.deposit_status = 'none' and b.deposit_cents > 0 then b.deposit_status := 'open'; end if;
    v_title := 'Anzahlung ausstehend';
    v_body := 'Sobald deine Anzahlung von ' || public.booking_fmt_eur(b.deposit_cents) || ' € eingegangen ist, ist der Termin fest.';
  elsif p_action = 'decline' then
    b.status := 'declined'; b.hold_until := null; v_title := 'Anfrage abgelehnt';
  elsif p_action = 'cancel' then
    b.status := 'cancelled'; b.hold_until := null; b.cancelled_at := now(); v_title := 'Termin storniert';
  elsif p_action = 'complete' then
    b.status := 'completed'; b.completed_at := now();
  elsif p_action = 'reopen' then
    b.status := 'requested'; b.hold_until := null; b.cancelled_at := null; b.completed_at := null;
  elsif p_action = 'set_deposit' then
    null;
  elsif p_action = 'deposit_paid' then
    b.deposit_status := 'paid'; b.deposit_exemption_reason := null;
    b.deposit_paid_at := coalesce(p_paid_at, (now() at time zone 'Europe/Berlin')::date);
    b.deposit_method := nullif(trim(coalesce(p_method,'')),'');
    if b.status in ('waiting_deposit','requested') then
      b.status := 'confirmed'; b.hold_until := null; b.confirmed_at := now();
      v_title := 'Anzahlung erhalten – Termin bestätigt';
    else
      v_title := 'Anzahlung erhalten';
    end if;
  elsif p_action = 'deposit_exempt' then
    if p_reason not in ('regular_customer','trust','exception','colleague_guarantees','spontaneous') then raise exception 'Bitte einen Grund wählen.'; end if;
    b.deposit_status := 'exempt'; b.deposit_exemption_reason := p_reason; b.deposit_cents := 0;
    b.deposit_paid_at := null; b.deposit_method := null;
  elsif p_action = 'rest_paid' then
    if p_amount_cents is null or p_amount_cents < 0 then raise exception 'Bitte den erhaltenen Betrag angeben.'; end if;
    b.rest_paid_cents := p_amount_cents; b.rest_method := nullif(trim(coalesce(p_method,'')),'');
    b.rest_paid_at := coalesce(p_paid_at, (now() at time zone 'Europe/Berlin')::date);
  elsif p_action = 'note' then
    b.dom_note := nullif(trim(coalesce(p_note,'')),'');
  elsif p_action = 'set_latex' then
    -- Latex-Aufpreis zählt zum Gesamtpreis und wird vor Ort mit der Restzahlung bezahlt.
    if p_amount_cents is null or p_amount_cents < 0 then raise exception 'Bitte einen gültigen Latex-Aufpreis angeben.'; end if;
    b.price_cents := coalesce(b.price_cents,0) - b.latex_cents + p_amount_cents;
    b.latex_cents := p_amount_cents;
  elsif p_action = 'set_plan' then
    b.session_plan := public.booking_clean_plan(p_data);
  elsif p_action = 'set_location' then
    if p_data is null or coalesce(trim(p_data->>'name'),'') = '' and coalesce(trim(p_data->>'address'),'') = '' then
      b.private_location := null;
    else
      b.private_location := jsonb_strip_nulls(jsonb_build_object(
        'name', nullif(left(trim(coalesce(p_data->>'name','')),120),''),
        'address', nullif(left(trim(coalesce(p_data->>'address','')),300),''),
        'notes', nullif(left(trim(coalesce(p_data->>'notes','')),1000),'')));
    end if;
  elsif p_action = 'report' then
    -- Session abschließen: Dokumentation speichern und Termin abschließen.
    if p_data is null or coalesce(trim(p_data->>'activities'),'') = '' then raise exception 'Bitte den Ablauf der Session ausfüllen.'; end if;
    select jsonb_object_agg(k, left(trim(p_data->>k), 6000)) into b.session_report
    from unnest(array['room','colleague','activities','liked','disliked','next_time','gifts','notes']) k
    where coalesce(trim(p_data->>k),'') <> '';
    b.status := 'completed'; b.completed_at := now();
  else
    raise exception 'Unbekannte Aktion.';
  end if;

  -- Wird die Buchung (wieder) blockierend oder ändert sich ihr Ablauf, darf die Zeit nicht anders vergeben sein.
  if public.booking_is_blocking(b) and b.event_date is not null and (not v_was_blocking or p_action = 'set_plan') then
    for r in select * from public.booking_block_ranges(b) loop
      if public.booking_conflicts(b.creator_id, b.event_date, r.s, r.e, v_buffer, b.id) then v_conflict := true; end if;
    end loop;
    if v_conflict then raise exception 'Die Zeit ist inzwischen anderweitig belegt. Bitte erst die andere Buchung klären.'; end if;
  end if;

  b.fully_paid := b.deposit_status in ('paid','exempt','none')
    and (coalesce(b.price_cents,0) <= case when b.deposit_status = 'paid' then b.deposit_cents else 0 end + b.rest_paid_cents);

  update public.slot_bookings set
    status = b.status, hold_until = b.hold_until, confirmed_at = b.confirmed_at, cancelled_at = b.cancelled_at,
    deposit_cents = b.deposit_cents, deposit_status = b.deposit_status, deposit_method = b.deposit_method,
    deposit_paid_at = b.deposit_paid_at, deposit_exemption_reason = b.deposit_exemption_reason,
    rest_paid_cents = b.rest_paid_cents, rest_method = b.rest_method, rest_paid_at = b.rest_paid_at,
    fully_paid = b.fully_paid, dom_note = b.dom_note, price_cents = b.price_cents, latex_cents = b.latex_cents,
    session_plan = b.session_plan, private_location = b.private_location, session_report = b.session_report,
    completed_at = b.completed_at, updated_at = now()
  where id = b.id;

  if v_title is not null and b.requester_id is not null then
    insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
    values (b.requester_id, b.house_id, 'session', v_title,
      trim(to_char(b.event_date,'DD.MM.YYYY') || ' · ' || to_char(b.starts_at,'HH24:MI') || ' Uhr. ' || v_body), '/kalender');
  end if;
end $$;
-- Alte Fassung (ohne p_data) entfernen, damit es keine zwei Varianten gibt.
drop function if exists public.creator_update_booking(uuid,text,integer,text,date,integer,text,text);
grant execute on function public.creator_update_booking(uuid,text,integer,text,date,integer,text,text,jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Umplanen
-- ---------------------------------------------------------------------------
create or replace function public.creator_reschedule_booking(
  p_booking_id uuid, p_date date, p_start time, p_duration_minutes integer, p_studio_day_id uuid default null
) returns void language plpgsql security definer set search_path=public as $$
declare b public.slot_bookings; d public.studio_days; v_start integer; v_buffer integer := 0; v_old_date date; v_old_start time;
begin
  select x.* into b from public.slot_bookings x join public.houses h on h.id = x.house_id
  where x.id = p_booking_id and h.owner_id = auth.uid() for update of x;
  if not found then raise exception 'Buchung nicht gefunden.'; end if;
  if b.status in ('declined','cancelled','completed') then raise exception 'Abgeschlossene oder stornierte Termine können nicht umgeplant werden.'; end if;
  if p_duration_minutes is null or p_duration_minutes < 15 or p_duration_minutes > 1440 then raise exception 'Bitte eine gültige Dauer angeben.'; end if;
  if p_studio_day_id is not null then
    select s.* into d from public.studio_days s join public.houses h on h.id = s.house_id
    where s.id = p_studio_day_id and h.owner_id = auth.uid();
    if not found then raise exception 'Zeitfenster nicht gefunden.'; end if;
    p_date := d.event_date; v_buffer := d.buffer_minutes;
  end if;
  v_start := (extract(epoch from p_start)/60)::int;
  if public.booking_conflicts(b.creator_id, p_date, v_start, v_start + p_duration_minutes, v_buffer, b.id) then
    raise exception 'Zu dieser Zeit ist schon ein anderer Termin.';
  end if;
  v_old_date := b.event_date; v_old_start := b.starts_at;
  update public.slot_bookings set
    studio_day_id = p_studio_day_id, event_date = p_date, starts_at = p_start,
    ends_at = p_start + make_interval(mins => p_duration_minutes), duration_minutes = p_duration_minutes,
    -- Ein gespeicherter Ablauf gehört zur alten Uhrzeit und wird entfernt.
    session_plan = null, updated_at = now()
  where id = b.id;
  if b.requester_id is not null then
    insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
    values (b.requester_id, b.house_id, 'session', 'Termin verschoben',
      'Neu: ' || to_char(p_date,'DD.MM.YYYY') || ' · ' || to_char(p_start,'HH24:MI') || ' Uhr (vorher ' ||
      coalesce(to_char(v_old_date,'DD.MM.YYYY'),'?') || ' · ' || coalesce(to_char(v_old_start,'HH24:MI'),'?') || ' Uhr).', '/kalender');
  end if;
end $$;
grant execute on function public.creator_reschedule_booking(uuid,date,time,integer,uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Externe Termine (Gast ohne Konto oder Termin außerhalb der Plattform)
-- ---------------------------------------------------------------------------
create or replace function public.creator_create_manual_booking(p jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_house uuid; v_id uuid; v_date date; v_start time; v_dur integer; v_type text; v_total integer; v_deposit integer;
  v_deposit_status text; v_reason text; v_rest integer; v_latex integer; v_start_min integer; v_status text;
begin
  if not public.is_creator_user(auth.uid()) then raise exception 'Nur Dominas können Termine eintragen.'; end if;
  select id into v_house from public.houses where owner_id = auth.uid() order by created_at limit 1;
  if v_house is null then raise exception 'Kein eigenes House gefunden.'; end if;
  v_date := (p->>'date')::date; v_start := (p->>'start')::time; v_dur := (p->>'duration_minutes')::int;
  if v_date is null or v_start is null then raise exception 'Bitte Datum und Uhrzeit angeben.'; end if;
  if v_dur is null or v_dur < 15 or v_dur > 1440 then raise exception 'Bitte eine gültige Dauer angeben.'; end if;
  if coalesce(trim(p->>'guest_name'),'') = '' then raise exception 'Bitte den Namen des Gastes angeben.'; end if;
  v_type := case when p->>'session_type' = 'duo' then 'duo' else 'single' end;
  v_total := greatest(0, coalesce((p->>'total_cents')::int, 0));
  v_latex := greatest(0, coalesce((p->>'latex_cents')::int, 0));
  v_deposit := greatest(0, coalesce((p->>'deposit_cents')::int, 0));
  v_reason := nullif(p->>'deposit_exemption_reason','');
  v_deposit_status := case when v_reason is not null then 'exempt'
                           when v_deposit > 0 and (p->>'deposit_paid_at') is not null then 'paid'
                           when v_deposit > 0 then 'open' else 'none' end;
  v_status := case when v_deposit_status = 'open' then 'waiting_deposit' else 'confirmed' end;
  v_start_min := (extract(epoch from v_start)/60)::int;
  if public.booking_conflicts(auth.uid(), v_date, v_start_min, v_start_min + v_dur, 0) then
    raise exception 'Zu dieser Zeit ist schon ein anderer Termin.';
  end if;
  v_rest := greatest(0, coalesce((p->>'rest_paid_cents')::int, 0));

  insert into public.slot_bookings(
    house_id, creator_id, requester_id, source, guest_name, guest_email, guest_contact, event_date, starts_at, ends_at,
    status, confirmed_at, note, dom_note, price_cents, session_price_cents, latex_cents, currency, session_type, duration_minutes,
    rest_time_minutes, rest_time_kind,
    deposit_cents, deposit_status, deposit_method, deposit_paid_at, deposit_exemption_reason,
    rest_paid_cents, rest_method, rest_paid_at, private_location, intake, age_confirmed, payment_provider
  ) values (
    v_house, auth.uid(), null, 'manual', left(trim(p->>'guest_name'),120), nullif(lower(trim(coalesce(p->>'guest_email',''))),''),
    nullif(left(trim(coalesce(p->>'guest_contact','')),200),''), v_date, v_start, v_start + make_interval(mins => v_dur),
    v_status, case when v_status = 'confirmed' then now() end, null, nullif(trim(coalesce(p->>'note','')),''),
    v_total + v_latex, v_total, v_latex, 'EUR', v_type, v_dur,
    greatest(0, coalesce((p->>'rest_time_minutes')::int,0)), case when coalesce((p->>'rest_time_minutes')::int,0) > 0 then
      case when p->>'rest_time_kind' = 'beaufsichtigt' then 'beaufsichtigt' else 'unbeaufsichtigt' end end,
    case when v_reason is not null then 0 else v_deposit end, v_deposit_status, nullif(trim(coalesce(p->>'deposit_method','')),''),
    case when v_deposit_status = 'paid' then (p->>'deposit_paid_at')::date end,
    case when v_reason in ('regular_customer','trust','exception','colleague_guarantees','spontaneous') then v_reason end,
    v_rest, nullif(trim(coalesce(p->>'rest_method','')),''), case when v_rest > 0 then coalesce((p->>'rest_paid_at')::date, v_date) end,
    case when coalesce(trim(p->>'location_name'),'') <> '' or coalesce(trim(p->>'location_address'),'') <> '' then
      jsonb_strip_nulls(jsonb_build_object('name', nullif(trim(p->>'location_name'),''), 'address', nullif(trim(p->>'location_address'),'')))
    end,
    jsonb_strip_nulls(jsonb_build_object('preferences', nullif(trim(coalesce(p->>'preferences','')),''),
      'taboos', nullif(trim(coalesce(p->>'taboos','')),''), 'health', nullif(trim(coalesce(p->>'health','')),''),
      'outfit', nullif(trim(coalesce(p->>'outfit','')),''), 'source', nullif(trim(coalesce(p->>'source','')),''))),
    true, 'manual'
  ) returning id into v_id;
  update public.slot_bookings set fully_paid = deposit_status in ('paid','exempt','none')
    and coalesce(price_cents,0) <= case when deposit_status = 'paid' then deposit_cents else 0 end + rest_paid_cents
  where id = v_id;
  return v_id;
end $$;
grant execute on function public.creator_create_manual_booking(jsonb) to authenticated;

-- Löschen eines Zeitfensters: auch bei Buchungen, die nur über das Datum dazugehören, nichts verlieren.
-- (Buchungen hängen per studio_day_id am Fenster; externe Termine haben keins und bleiben unberührt.)

select pg_notify('pgrst','reload schema');
