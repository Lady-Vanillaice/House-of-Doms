-- House of Doms: Buchung wie bei Lady Vanillaice, aber pro Domina einstellbar.
-- Enthält: Preise pro Domina, Single/Duo/Flex-Zeitfenster, Liegezeit, Anzahlung,
-- Restzahlung, Reservieren mit Haltefrist, Specials und Warteliste.
-- Zahlungen laufen vorerst manuell (Domina markiert den Eingang). Die Spalten
-- payment_provider/payment_reference sind für einen späteren Zahlungsanbieter vorbereitet.

-- Hilfsfunktion (identisch mit 041), damit diese Migration auch ohne 040/041 läuft.
create or replace function public.is_creator_user(p_user uuid default auth.uid())
returns boolean language sql security definer set search_path=public stable as $$
  select exists(select 1 from public.profiles where id=p_user and role::text in ('dom','domina','switch'));
$$;
grant execute on function public.is_creator_user(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Buchungseinstellungen pro Domina
-- ---------------------------------------------------------------------------
create table if not exists public.domina_booking_settings (
  creator_id uuid primary key references public.profiles(id) on delete cascade,
  -- Festpreise pro Dauer (Single). Format: [{"minutes":60,"price_cents":30000}, …]
  session_prices jsonb not null default '[{"minutes":30,"price_cents":20000},{"minutes":60,"price_cents":30000},{"minutes":90,"price_cents":50000},{"minutes":120,"price_cents":60000}]'::jsonb,
  -- Für Dauern ohne Festpreis (z. B. 3 Std.): Stundenpreis anteilig.
  hourly_price_cents integer not null default 30000 check (hourly_price_cents >= 0),
  -- Duo: je angefangener Stunde und pro Domina.
  duo_hourly_price_cents integer not null default 30000 check (duo_hourly_price_cents >= 0),
  -- Buchbare Dauern im Formular (Minuten). Ganztags/Individuell kommen immer dazu.
  offered_durations integer[] not null default '{30,60,90,120,180,240,300,360,420}',
  rest_time_enabled boolean not null default true,
  rest_time_unsupervised_cents integer not null default 15000 check (rest_time_unsupervised_cents >= 0),
  rest_time_supervised_cents integer not null default 25000 check (rest_time_supervised_cents >= 0),
  -- Anzahlung: manual = Domina trägt den Betrag bei der Bestätigung ein (wie bei Lady Vanillaice),
  -- fixed = fester Betrag in Cent, percent = Prozent vom Gesamtpreis, none = keine Anzahlung.
  deposit_mode text not null default 'manual' check (deposit_mode in ('none','manual','fixed','percent')),
  deposit_value integer not null default 0 check (deposit_value >= 0),
  -- Zahlungshinweise für die Anzahlung (z. B. PayPal, Überweisung). Nur Buchende mit offener Anzahlung sehen das.
  deposit_instructions text not null default '',
  -- „Reservieren“: so lange blockiert eine Reservierung ohne Anzahlung den Kalender.
  reservation_hold_hours integer not null default 24 check (reservation_hold_hours between 1 and 336),
  waitlist_enabled boolean not null default true,
  -- Wer darf buchen: all = alle angemeldeten Nutzer:innen, members = nur Mitglieder des Houses.
  booking_audience text not null default 'all' check (booking_audience in ('all','members')),
  updated_at timestamptz not null default now()
);
alter table public.domina_booking_settings enable row level security;
drop policy if exists "owner manages booking settings" on public.domina_booking_settings;
create policy "owner manages booking settings" on public.domina_booking_settings for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid());

-- Liefert immer eine Zeile (Standardwerte, wenn die Domina noch nichts gespeichert hat).
create or replace function public.booking_settings_for(p_creator uuid)
returns public.domina_booking_settings
language plpgsql security definer set search_path=public stable as $$
declare v public.domina_booking_settings;
begin
  select * into v from public.domina_booking_settings where creator_id = p_creator;
  if not found then
    v := null;
    v.creator_id := p_creator;
    v.session_prices := '[{"minutes":30,"price_cents":20000},{"minutes":60,"price_cents":30000},{"minutes":90,"price_cents":50000},{"minutes":120,"price_cents":60000}]'::jsonb;
    v.hourly_price_cents := 30000; v.duo_hourly_price_cents := 30000;
    v.offered_durations := '{30,60,90,120,180,240,300,360,420}';
    v.rest_time_enabled := true; v.rest_time_unsupervised_cents := 15000; v.rest_time_supervised_cents := 25000;
    v.deposit_mode := 'manual'; v.deposit_value := 0; v.deposit_instructions := '';
    v.reservation_hold_hours := 24; v.waitlist_enabled := true; v.booking_audience := 'all';
    v.updated_at := now();
  end if;
  return v;
end $$;
revoke all on function public.booking_settings_for(uuid) from public;

-- Öffentliche (unkritische) Einstellungen für das Buchungsformular.
create or replace function public.get_creator_booking_profile(p_creator_id uuid)
returns table(
  creator_id uuid, display_name text, session_prices jsonb, hourly_price_cents integer,
  duo_hourly_price_cents integer, offered_durations integer[], rest_time_enabled boolean,
  rest_time_unsupervised_cents integer, rest_time_supervised_cents integer,
  deposit_mode text, deposit_value integer, reservation_hold_hours integer,
  waitlist_enabled boolean, booking_audience text
)
language plpgsql security definer set search_path=public stable as $$
declare v public.domina_booking_settings;
begin
  if not public.is_creator_user(p_creator_id) then return; end if;
  v := public.booking_settings_for(p_creator_id);
  return query select p_creator_id, coalesce(nullif(p.display_name,''),'Domina'), v.session_prices, v.hourly_price_cents,
    v.duo_hourly_price_cents, v.offered_durations, v.rest_time_enabled, v.rest_time_unsupervised_cents,
    v.rest_time_supervised_cents, v.deposit_mode, v.deposit_value, v.reservation_hold_hours,
    v.waitlist_enabled, v.booking_audience
  from public.profiles p where p.id = p_creator_id;
end $$;
grant execute on function public.get_creator_booking_profile(uuid) to anon, authenticated;

create or replace function public.get_my_booking_settings()
returns public.domina_booking_settings
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.is_creator_user(auth.uid()) then raise exception 'Nur Creator haben Buchungseinstellungen.'; end if;
  return public.booking_settings_for(auth.uid());
end $$;
grant execute on function public.get_my_booking_settings() to authenticated;

create or replace function public.save_my_booking_settings(p jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare v public.domina_booking_settings; item jsonb;
begin
  if not public.is_creator_user(auth.uid()) then raise exception 'Nur Creator haben Buchungseinstellungen.'; end if;
  v := public.booking_settings_for(auth.uid());
  if p ? 'session_prices' then
    if jsonb_typeof(p->'session_prices') <> 'array' then raise exception 'Preisliste ist ungültig.'; end if;
    for item in select * from jsonb_array_elements(p->'session_prices') loop
      if coalesce((item->>'minutes')::int,0) not between 15 and 1440 or coalesce((item->>'price_cents')::int,-1) < 0 then
        raise exception 'Jeder Preis braucht eine Dauer (15–1440 Min.) und einen Betrag.';
      end if;
    end loop;
    v.session_prices := p->'session_prices';
  end if;
  if p ? 'hourly_price_cents' then v.hourly_price_cents := (p->>'hourly_price_cents')::int; end if;
  if p ? 'duo_hourly_price_cents' then v.duo_hourly_price_cents := (p->>'duo_hourly_price_cents')::int; end if;
  if p ? 'offered_durations' then
    select coalesce(array_agg(distinct x::int order by x::int),'{}') into v.offered_durations
    from jsonb_array_elements_text(p->'offered_durations') x where x::int between 15 and 1440;
  end if;
  if p ? 'rest_time_enabled' then v.rest_time_enabled := (p->>'rest_time_enabled')::boolean; end if;
  if p ? 'rest_time_unsupervised_cents' then v.rest_time_unsupervised_cents := (p->>'rest_time_unsupervised_cents')::int; end if;
  if p ? 'rest_time_supervised_cents' then v.rest_time_supervised_cents := (p->>'rest_time_supervised_cents')::int; end if;
  if p ? 'deposit_mode' then v.deposit_mode := p->>'deposit_mode'; end if;
  if p ? 'deposit_value' then v.deposit_value := (p->>'deposit_value')::int; end if;
  if v.deposit_mode = 'percent' and v.deposit_value > 100 then raise exception 'Anzahlung in Prozent darf höchstens 100 sein.'; end if;
  if p ? 'deposit_instructions' then v.deposit_instructions := left(coalesce(p->>'deposit_instructions',''),2000); end if;
  if p ? 'reservation_hold_hours' then v.reservation_hold_hours := (p->>'reservation_hold_hours')::int; end if;
  if p ? 'waitlist_enabled' then v.waitlist_enabled := (p->>'waitlist_enabled')::boolean; end if;
  if p ? 'booking_audience' then v.booking_audience := p->>'booking_audience'; end if;

  insert into public.domina_booking_settings values (
    auth.uid(), v.session_prices, v.hourly_price_cents, v.duo_hourly_price_cents, v.offered_durations,
    v.rest_time_enabled, v.rest_time_unsupervised_cents, v.rest_time_supervised_cents, v.deposit_mode,
    v.deposit_value, v.deposit_instructions, v.reservation_hold_hours, v.waitlist_enabled, v.booking_audience, now()
  ) on conflict (creator_id) do update set
    session_prices = excluded.session_prices, hourly_price_cents = excluded.hourly_price_cents,
    duo_hourly_price_cents = excluded.duo_hourly_price_cents, offered_durations = excluded.offered_durations,
    rest_time_enabled = excluded.rest_time_enabled, rest_time_unsupervised_cents = excluded.rest_time_unsupervised_cents,
    rest_time_supervised_cents = excluded.rest_time_supervised_cents, deposit_mode = excluded.deposit_mode,
    deposit_value = excluded.deposit_value, deposit_instructions = excluded.deposit_instructions,
    reservation_hold_hours = excluded.reservation_hold_hours, waitlist_enabled = excluded.waitlist_enabled,
    booking_audience = excluded.booking_audience, updated_at = now();
end $$;
grant execute on function public.save_my_booking_settings(jsonb) to authenticated;

-- Preisberechnung (gleiche Regeln wie lib/booking/pricing.ts).
create or replace function public.booking_session_price_cents(s public.domina_booking_settings, p_minutes integer, p_session_type text)
returns integer language plpgsql immutable as $$
declare v_fixed integer;
begin
  if p_minutes is null or p_minutes <= 0 then return null; end if;
  if p_session_type = 'duo' then
    -- je angefangener Stunde und pro Domina (zwei Dominas)
    return ceil(p_minutes / 60.0)::int * s.duo_hourly_price_cents * 2;
  end if;
  select (e->>'price_cents')::int into v_fixed from jsonb_array_elements(s.session_prices) e
  where (e->>'minutes')::int = p_minutes limit 1;
  return coalesce(v_fixed, round(p_minutes / 60.0 * s.hourly_price_cents)::int);
end $$;

create or replace function public.booking_rest_time_price_cents(s public.domina_booking_settings, p_minutes integer, p_kind text)
returns integer language plpgsql immutable as $$
begin
  if p_minutes is null or p_minutes <= 0 then return 0; end if;
  return round(p_minutes / 60.0 * case when p_kind = 'beaufsichtigt' then s.rest_time_supervised_cents else s.rest_time_unsupervised_cents end)::int;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Zeitfenster: Single / Duo / Flex
-- ---------------------------------------------------------------------------
alter table public.studio_days add column if not exists session_mode text;
update public.studio_days set session_mode = case when is_duo then 'duo' else 'single' end where session_mode is null;
alter table public.studio_days alter column session_mode set default 'single';
alter table public.studio_days alter column session_mode set not null;
do $$ begin
  alter table public.studio_days add constraint studio_days_session_mode_check check (session_mode in ('single','duo','flex'));
exception when duplicate_object then null; end $$;

-- Hält is_duo und session_mode zusammen, damit ältere Funktionen weiter passen.
create or replace function public.studio_days_sync_mode()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.session_mode is distinct from old.session_mode then
    new.is_duo := new.session_mode <> 'single';
  elsif not coalesce(new.is_duo,false) then
    new.session_mode := 'single';
  elsif coalesce(new.session_mode,'single') = 'single' then
    new.session_mode := 'duo';
  end if;
  return new;
end $$;
drop trigger if exists studio_days_sync_mode on public.studio_days;
create trigger studio_days_sync_mode before insert or update on public.studio_days
  for each row execute function public.studio_days_sync_mode();

create or replace function public.set_my_studio_window_mode(p_id uuid, p_mode text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if p_mode not in ('single','duo','flex') then raise exception 'Ungültige Session-Art.'; end if;
  if not exists(select 1 from public.studio_days s join public.houses h on h.id=s.house_id where s.id=p_id and h.owner_id=auth.uid()) then
    raise exception 'Nicht erlaubt.';
  end if;
  update public.studio_days s set session_mode = p_mode, updated_at = now() where s.id = p_id;
end $$;
grant execute on function public.set_my_studio_window_mode(uuid,text) to authenticated;

create or replace function public.get_my_studio_windows_v2()
returns setof public.studio_days
language sql security definer set search_path=public stable as $$
  select s.* from public.studio_days s join public.houses h on h.id=s.house_id
  where h.owner_id = auth.uid() order by s.event_date, s.starts_at;
$$;
grant execute on function public.get_my_studio_windows_v2() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Buchungen: Dauer, Session-Art, Liegezeit, Anzahlung, Restzahlung
-- ---------------------------------------------------------------------------
alter table public.slot_bookings add column if not exists creator_id uuid references public.profiles(id) on delete set null;
alter table public.slot_bookings add column if not exists session_type text not null default 'single';
alter table public.slot_bookings add column if not exists duration_minutes integer;
alter table public.slot_bookings add column if not exists rest_time_minutes integer not null default 0;
alter table public.slot_bookings add column if not exists rest_time_kind text;
alter table public.slot_bookings add column if not exists session_price_cents integer;
alter table public.slot_bookings add column if not exists rest_time_price_cents integer not null default 0;
alter table public.slot_bookings add column if not exists deposit_cents integer not null default 0;
alter table public.slot_bookings add column if not exists deposit_status text not null default 'none';
alter table public.slot_bookings add column if not exists deposit_method text;
alter table public.slot_bookings add column if not exists deposit_paid_at date;
alter table public.slot_bookings add column if not exists deposit_exemption_reason text;
alter table public.slot_bookings add column if not exists hold_until timestamptz;
alter table public.slot_bookings add column if not exists rest_paid_cents integer not null default 0;
alter table public.slot_bookings add column if not exists rest_method text;
alter table public.slot_bookings add column if not exists rest_paid_at date;
alter table public.slot_bookings add column if not exists fully_paid boolean not null default false;
alter table public.slot_bookings add column if not exists payment_provider text not null default 'manual';
alter table public.slot_bookings add column if not exists payment_reference text;
alter table public.slot_bookings add column if not exists intake jsonb not null default '{}'::jsonb;
alter table public.slot_bookings add column if not exists age_confirmed boolean not null default false;
alter table public.slot_bookings add column if not exists updated_at timestamptz not null default now();

update public.slot_bookings b set creator_id = h.owner_id from public.houses h where h.id = b.house_id and b.creator_id is null;
update public.slot_bookings set duration_minutes = greatest(15, (extract(epoch from (ends_at - starts_at)) / 60)::int)
  where duration_minutes is null and starts_at is not null and ends_at is not null and ends_at > starts_at;

-- Neuer Status „waiting_deposit“ (Reserviert / Anzahlung fehlt noch).
alter table public.slot_bookings drop constraint if exists slot_bookings_status_check;
alter table public.slot_bookings add constraint slot_bookings_status_check
  check (status in ('requested','waiting_deposit','confirmed','booked','declined','cancelled','completed')) not valid;

do $$ begin
  alter table public.slot_bookings add constraint slot_bookings_session_type_check check (session_type in ('single','duo'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.slot_bookings add constraint slot_bookings_deposit_status_check check (deposit_status in ('none','open','paid','exempt'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.slot_bookings add constraint slot_bookings_exemption_check check (
    deposit_exemption_reason is null or deposit_exemption_reason in ('regular_customer','trust','exception','colleague_guarantees','spontaneous'));
exception when duplicate_object then null; end $$;

create index if not exists slot_bookings_creator_idx on public.slot_bookings(creator_id, status);
create index if not exists slot_bookings_day_idx on public.slot_bookings(studio_day_id, status);

-- Buchungen entstehen nur noch über request_studio_booking_v2 (Preis wird serverseitig berechnet).
drop policy if exists "members or public visitors request available slots" on public.slot_bookings;
drop policy if exists "members request available slots" on public.slot_bookings;

-- Blockiert eine Buchung gerade den Kalender?
-- requested/confirmed blockieren. waiting_deposit blockiert nur, solange die Reservierung läuft
-- (hold_until in der Zukunft). „Anzahlung fehlt noch“ = waiting_deposit ohne hold_until → blockiert nicht.
create or replace function public.booking_is_blocking(b public.slot_bookings)
returns boolean language sql stable as $$
  select case
    when b.status in ('requested','confirmed') then true
    when b.status = 'waiting_deposit' then b.hold_until is not null and b.hold_until > now()
    else false end;
$$;

-- Darf der/die aktuelle Nutzer:in dieses Zeitfenster sehen/buchen?
create or replace function public.can_book_window(s public.studio_days)
returns boolean language plpgsql security definer set search_path=public stable as $$
declare v_aud text;
begin
  if s.is_public is not true or s.booking_enabled is not true or coalesce(s.is_hidden,false) then return false; end if;
  v_aud := (public.booking_settings_for(s.creator_id)).booking_audience;
  if v_aud = 'all' then return true; end if;
  return auth.uid() is not null and exists(
    select 1 from public.memberships m where m.house_id = s.house_id and m.member_id = auth.uid() and m.ended_at is null);
end $$;

-- Buchbare Zeitfenster (für /kalender und die öffentliche Buchungsseite einer Domina).
create or replace function public.get_bookable_windows(p_creator_id uuid default null)
returns table(
  id uuid, house_id uuid, creator_id uuid, creator_name text, event_date date, starts_at time, ends_at time,
  studio_name text, room text, session_mode text, duo_partner text, is_content_shoot boolean,
  buffer_minutes integer, fully_booked boolean
)
language sql security definer set search_path=public stable as $$
  select s.id, s.house_id, s.creator_id, coalesce(nullif(p.display_name,''),'Domina'), s.event_date, s.starts_at, s.ends_at,
    s.studio_name, s.room, s.session_mode, s.duo_partner, s.is_content_shoot, s.buffer_minutes,
    not exists (
      -- noch mindestens 30 Minuten am Stück frei?
      select 1 from generate_series(0, greatest(0, (extract(epoch from (s.ends_at - s.starts_at))/60)::int - 30), 15) g(m)
      where not exists (
        select 1 from public.slot_bookings b
        where b.studio_day_id = s.id and public.booking_is_blocking(b) and b.starts_at is not null and b.ends_at is not null
          and (s.starts_at + make_interval(mins => g.m)) < (b.ends_at + make_interval(mins => s.buffer_minutes))
          and (s.starts_at + make_interval(mins => g.m + 30)) > (b.starts_at - make_interval(mins => s.buffer_minutes))
      )
    )
  from public.studio_days s
  left join public.profiles p on p.id = s.creator_id
  where s.event_date >= (now() at time zone 'Europe/Berlin')::date
    and (p_creator_id is null or s.creator_id = p_creator_id)
    and public.can_book_window(s)
    -- Ohne bestimmte Domina (Seite /kalender): nur Zeitfenster der eigenen Houses.
    and (p_creator_id is not null or exists(
      select 1 from public.memberships m where m.house_id = s.house_id and m.member_id = auth.uid() and m.ended_at is null))
  order by s.event_date, s.starts_at;
$$;
grant execute on function public.get_bookable_windows(uuid) to anon, authenticated;

-- Belegte Zeiten eines Zeitfensters, ohne persönliche Daten (für die Zeitleiste).
create or replace function public.get_window_busy(p_window_id uuid)
returns table(starts_at time, ends_at time, kind text, buffer_minutes integer)
language plpgsql security definer set search_path=public stable as $$
declare s public.studio_days;
begin
  select * into s from public.studio_days where id = p_window_id;
  if not found or not public.can_book_window(s) then return; end if;
  return query
    select b.starts_at, b.ends_at,
      case when b.status = 'confirmed' then case when b.session_type = 'single' then 'single_only' else 'booked' end
           when b.status = 'waiting_deposit' then 'reserved'
           else 'requested' end,
      s.buffer_minutes
    from public.slot_bookings b
    where b.studio_day_id = s.id and public.booking_is_blocking(b) and b.starts_at is not null and b.ends_at is not null
    order by b.starts_at;
end $$;
grant execute on function public.get_window_busy(uuid) to anon, authenticated;

-- Neue Buchungsanfrage (ersetzt request_studio_booking für die neue Oberfläche).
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
  v_now timestamp := now() at time zone 'Europe/Berlin';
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

  if exists (
    select 1 from public.slot_bookings b
    join public.studio_days d on d.id = b.studio_day_id
    where d.creator_id = s.creator_id and d.event_date = s.event_date and public.booking_is_blocking(b)
      and b.starts_at is not null and b.ends_at is not null
      and p_start < (b.ends_at + make_interval(mins => s.buffer_minutes))
      and v_end > (b.starts_at - make_interval(mins => s.buffer_minutes))
  ) then raise exception 'Diese Zeit ist leider schon belegt. Bitte wähle eine andere Startzeit.'; end if;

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
    studio_day_id, house_id, creator_id, requester_id, starts_at, ends_at, status, note, price_cents, currency,
    session_type, duration_minutes, rest_time_minutes, rest_time_kind, session_price_cents, rest_time_price_cents,
    deposit_cents, deposit_status, intake, age_confirmed, payment_provider
  ) values (
    s.id, s.house_id, s.creator_id, auth.uid(), p_start, v_end, 'requested', nullif(trim(coalesce(p_note,'')),''), v_total, 'EUR',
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

-- Domina: alle Buchungen ihrer Zeitfenster.
create or replace function public.get_my_creator_bookings()
returns table(
  id uuid, studio_day_id uuid, event_date date, starts_at time, ends_at time, studio_name text, session_mode text,
  duo_partner text, requester_id uuid, requester_name text, status text, note text, dom_note text,
  session_type text, duration_minutes integer, rest_time_minutes integer, rest_time_kind text,
  session_price_cents integer, rest_time_price_cents integer, price_cents integer,
  deposit_cents integer, deposit_status text, deposit_method text, deposit_paid_at date, deposit_exemption_reason text,
  hold_until timestamptz, rest_paid_cents integer, rest_method text, rest_paid_at date, fully_paid boolean,
  intake jsonb, requested_at timestamptz, updated_at timestamptz
)
language sql security definer set search_path=public stable as $$
  select b.id, b.studio_day_id, d.event_date, b.starts_at, b.ends_at, d.studio_name, d.session_mode, d.duo_partner,
    b.requester_id, coalesce(nullif(p.display_name,''),'Mitglied'), b.status, b.note, b.dom_note,
    b.session_type, b.duration_minutes, b.rest_time_minutes, b.rest_time_kind,
    b.session_price_cents, b.rest_time_price_cents, b.price_cents,
    b.deposit_cents, b.deposit_status, b.deposit_method, b.deposit_paid_at, b.deposit_exemption_reason,
    b.hold_until, b.rest_paid_cents, b.rest_method, b.rest_paid_at, b.fully_paid,
    b.intake, b.requested_at, b.updated_at
  from public.slot_bookings b
  join public.houses h on h.id = b.house_id and h.owner_id = auth.uid()
  left join public.studio_days d on d.id = b.studio_day_id
  left join public.profiles p on p.id = b.requester_id
  order by d.event_date desc nulls last, b.starts_at desc;
$$;
grant execute on function public.get_my_creator_bookings() to authenticated;

-- Buchende: eigene Buchungen inkl. Zahlungshinweis, solange die Anzahlung offen ist.
create or replace function public.get_my_studio_bookings()
returns table(
  id uuid, creator_name text, event_date date, starts_at time, ends_at time, studio_name text, status text,
  session_type text, duration_minutes integer, rest_time_minutes integer, rest_time_kind text, price_cents integer,
  deposit_cents integer, deposit_status text, hold_until timestamptz, rest_paid_cents integer, fully_paid boolean,
  deposit_instructions text, requested_at timestamptz
)
language sql security definer set search_path=public stable as $$
  select b.id, coalesce(nullif(p.display_name,''),'Domina'), d.event_date, b.starts_at, b.ends_at,
    case when b.status in ('confirmed','completed') then d.studio_name else 'Ort nach Bestätigung' end,
    b.status, b.session_type, b.duration_minutes, b.rest_time_minutes, b.rest_time_kind, b.price_cents,
    b.deposit_cents, b.deposit_status, b.hold_until, b.rest_paid_cents, b.fully_paid,
    case when b.deposit_status = 'open' and b.deposit_cents > 0 and b.status in ('waiting_deposit','confirmed')
      then (public.booking_settings_for(b.creator_id)).deposit_instructions else null end,
    b.requested_at
  from public.slot_bookings b
  left join public.studio_days d on d.id = b.studio_day_id
  left join public.profiles p on p.id = b.creator_id
  where b.requester_id = auth.uid()
  order by d.event_date desc nulls last, b.starts_at desc;
$$;
grant execute on function public.get_my_studio_bookings() to authenticated;

-- Betrag in deutscher Schreibweise, z. B. 397,50
create or replace function public.booking_fmt_eur(p_cents integer)
returns text language sql immutable as $$
  select replace(to_char(coalesce(p_cents,0)/100.0,'FM999999990.00'),'.',',');
$$;

-- Domina: Status und Zahlungen einer Buchung ändern.
-- p_action:
--   confirm        Bestätigen (Anzahlung bleibt offen, außer p_deposit_cents = 0 / Befreiung)
--   reserve        Reservieren: blockiert den Kalender für die Haltefrist, bis die Anzahlung da ist
--   await_deposit  „Anzahlung fehlt noch“: blockiert nicht, bis die Anzahlung eingetragen ist
--   decline / cancel / complete / reopen
--   set_deposit    Anzahlungsbetrag ändern
--   deposit_paid   Anzahlung erhalten (Datum, Zahlungsweg) → wartende Buchung wird bestätigt
--   deposit_exempt Keine Anzahlung (Grund: regular_customer, trust, exception, colleague_guarantees, spontaneous)
--   rest_paid      Restzahlung vor Ort erhalten (Betrag, Zahlungsweg, Datum)
--   note           Interne Notiz speichern
create or replace function public.creator_update_booking(
  p_booking_id uuid,
  p_action text,
  p_deposit_cents integer default null,
  p_method text default null,
  p_paid_at date default null,
  p_amount_cents integer default null,
  p_reason text default null,
  p_note text default null
) returns void language plpgsql security definer set search_path=public as $$
declare b public.slot_bookings; d public.studio_days; st public.domina_booking_settings; v_title text; v_body text := ''; v_was_blocking boolean;
begin
  select x.* into b from public.slot_bookings x join public.houses h on h.id = x.house_id
  where x.id = p_booking_id and h.owner_id = auth.uid() for update of x;
  if not found then raise exception 'Buchung nicht gefunden.'; end if;
  select * into d from public.studio_days where id = b.studio_day_id;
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
    b.status := 'completed';
  elsif p_action = 'reopen' then
    b.status := 'requested'; b.hold_until := null; b.cancelled_at := null;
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
  else
    raise exception 'Unbekannte Aktion.';
  end if;

  -- Wird eine bisher nicht blockierende Buchung wieder blockierend (z. B. abgelaufene Reservierung
  -- oder „Anzahlung fehlt noch“), darf die Zeit nicht inzwischen anders vergeben sein.
  if not v_was_blocking and public.booking_is_blocking(b) and b.starts_at is not null and b.ends_at is not null and exists (
    select 1 from public.slot_bookings o join public.studio_days od on od.id = o.studio_day_id
    where o.id <> b.id and od.creator_id = d.creator_id and od.event_date = d.event_date and public.booking_is_blocking(o)
      and o.starts_at is not null and o.ends_at is not null
      and b.starts_at < (o.ends_at + make_interval(mins => d.buffer_minutes))
      and b.ends_at > (o.starts_at - make_interval(mins => d.buffer_minutes))
  ) then raise exception 'Die Zeit ist inzwischen anderweitig belegt. Bitte erst die andere Buchung klären.'; end if;

  b.fully_paid := b.deposit_status in ('paid','exempt','none')
    and (coalesce(b.price_cents,0) <= case when b.deposit_status = 'paid' then b.deposit_cents else 0 end + b.rest_paid_cents);

  update public.slot_bookings set
    status = b.status, hold_until = b.hold_until, confirmed_at = b.confirmed_at, cancelled_at = b.cancelled_at,
    deposit_cents = b.deposit_cents, deposit_status = b.deposit_status, deposit_method = b.deposit_method,
    deposit_paid_at = b.deposit_paid_at, deposit_exemption_reason = b.deposit_exemption_reason,
    rest_paid_cents = b.rest_paid_cents, rest_method = b.rest_method, rest_paid_at = b.rest_paid_at,
    fully_paid = b.fully_paid, dom_note = b.dom_note, updated_at = now()
  where id = b.id;

  if v_title is not null then
    insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
    values (b.requester_id, b.house_id, 'session', v_title,
      trim(to_char(d.event_date,'DD.MM.YYYY') || ' · ' || to_char(b.starts_at,'HH24:MI') || ' Uhr. ' || v_body), '/kalender');
  end if;
end $$;
grant execute on function public.creator_update_booking(uuid,text,integer,text,date,integer,text,text) to authenticated;

-- Die alte Buchungsfunktion umgeht Preise, Zielgruppe und 18+-Bestätigung: nicht mehr aufrufbar.
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'request_studio_booking' loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

-- Zeitfenster mit aktiven Buchungen (auch reserviert / Anzahlung ausstehend) dürfen nicht gelöscht werden.
create or replace function public.delete_my_studio_window(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not exists(select 1 from public.studio_days s join public.houses h on h.id=s.house_id where s.id=p_id and h.owner_id=auth.uid()) then
    raise exception 'Forbidden';
  end if;
  if exists(select 1 from public.slot_bookings b where b.studio_day_id=p_id and b.status in ('requested','waiting_deposit','confirmed','booked')) then
    raise exception 'Zeitfenster hat aktive Buchungen.';
  end if;
  delete from public.studio_days s where s.id=p_id;
end $$;
grant execute on function public.delete_my_studio_window(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Specials (Thementage mit Mindestdauer / Outfit)
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_specials (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  special_date date not null,
  title text not null check (char_length(title) between 1 and 80),
  description text not null check (char_length(description) between 1 and 1200),
  outfit text check (outfit is null or char_length(outfit) <= 200),
  min_hours numeric(4,2) check (min_hours is null or (min_hours >= 0.5 and min_hours <= 24)),
  created_at timestamptz not null default now(),
  unique (creator_id, special_date)
);
alter table public.calendar_specials enable row level security;
drop policy if exists "specials are public" on public.calendar_specials;
create policy "specials are public" on public.calendar_specials for select to anon, authenticated using (true);
drop policy if exists "owner manages specials" on public.calendar_specials;
create policy "owner manages specials" on public.calendar_specials for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid() and public.is_creator_user(auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. Warteliste für ausgebuchte Tage
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_waitlist (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  waitlist_date date not null,
  requester_id uuid references public.profiles(id) on delete set null,
  name text not null check (char_length(name) between 2 and 100),
  email text not null check (char_length(email) between 3 and 200),
  available_from time not null,
  available_to time not null,
  status text not null default 'waiting' check (status in ('waiting','contacted')),
  created_at timestamptz not null default now(),
  check (available_from < available_to)
);
create unique index if not exists calendar_waitlist_unique_email on public.calendar_waitlist(creator_id, waitlist_date, lower(email));
alter table public.calendar_waitlist enable row level security;
drop policy if exists "owner reads waitlist" on public.calendar_waitlist;
create policy "owner reads waitlist" on public.calendar_waitlist for select to authenticated using (creator_id = auth.uid() or requester_id = auth.uid());
drop policy if exists "owner updates waitlist" on public.calendar_waitlist;
create policy "owner updates waitlist" on public.calendar_waitlist for update to authenticated using (creator_id = auth.uid()) with check (creator_id = auth.uid());
drop policy if exists "owner deletes waitlist" on public.calendar_waitlist;
create policy "owner deletes waitlist" on public.calendar_waitlist for delete to authenticated using (creator_id = auth.uid());

create or replace function public.join_calendar_waitlist(
  p_creator_id uuid, p_date date, p_name text, p_email text, p_from time, p_to time
) returns boolean -- true = war schon eingetragen
language plpgsql security definer set search_path=public as $$
begin
  if not (public.booking_settings_for(p_creator_id)).waitlist_enabled then raise exception 'Die Warteliste ist nicht aktiv.'; end if;
  if p_date < (now() at time zone 'Europe/Berlin')::date then raise exception 'Dieser Tag liegt in der Vergangenheit.'; end if;
  if p_from >= p_to then raise exception 'Die Endzeit muss nach der Startzeit liegen.'; end if;
  if coalesce(trim(p_email),'') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Bitte gib eine gültige E-Mail-Adresse an.'; end if;
  if exists(select 1 from public.calendar_waitlist w where w.creator_id = p_creator_id and w.waitlist_date = p_date and lower(w.email) = lower(trim(p_email))) then
    return true;
  end if;
  insert into public.calendar_waitlist(creator_id, waitlist_date, requester_id, name, email, available_from, available_to)
  values (p_creator_id, p_date, auth.uid(), trim(p_name), lower(trim(p_email)), p_from, p_to);
  insert into public.notifications(recipient_id, kind, title, body, target_path)
  values (p_creator_id, 'session', 'Neuer Eintrag auf der Warteliste',
    to_char(p_date,'DD.MM.YYYY') || ' · ' || to_char(p_from,'HH24:MI') || '–' || to_char(p_to,'HH24:MI') || ' · ' || trim(p_name),
    '/kalender/einstellungen#warteliste');
  return false;
end $$;
grant execute on function public.join_calendar_waitlist(uuid,date,text,text,time,time) to anon, authenticated;

select pg_notify('pgrst','reload schema');
