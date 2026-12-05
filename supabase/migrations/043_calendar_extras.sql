-- House of Doms: Kalender-Extras wie bei Lady Vanillaice, pro Domina.
-- Extra-Zeit / Mindestbuchung pro Zeitfenster, Knopf „Belegt“, Duo-Namen verstecken,
-- Urlaub und Cam-Zeiten. Setzt Migration 042 voraus.

-- ---------------------------------------------------------------------------
-- 1. Zeitfenster: Mindestbuchung, „Belegt“, Duo-Name verstecken
-- ---------------------------------------------------------------------------
alter table public.studio_days add column if not exists min_minutes integer;
alter table public.studio_days add column if not exists marked_full boolean not null default false;
alter table public.studio_days add column if not exists hide_duo_partner boolean not null default false;
do $$ begin
  alter table public.studio_days add constraint studio_days_min_minutes_check check (min_minutes is null or min_minutes between 30 and 1440);
exception when duplicate_object then null; end $$;

create or replace function public.set_my_studio_window_options(
  p_id uuid, p_min_minutes integer default null, p_marked_full boolean default null, p_hide_duo_partner boolean default null,
  p_clear_min boolean default false
) returns void language plpgsql security definer set search_path=public as $$
begin
  if not exists(select 1 from public.studio_days s join public.houses h on h.id=s.house_id where s.id=p_id and h.owner_id=auth.uid()) then
    raise exception 'Nicht erlaubt.';
  end if;
  if p_min_minutes is not null and p_min_minutes not between 30 and 1440 then raise exception 'Mindestbuchung: 30 Minuten bis 24 Stunden.'; end if;
  update public.studio_days s set
    min_minutes = case when p_clear_min then null when p_min_minutes is not null then p_min_minutes else s.min_minutes end,
    marked_full = coalesce(p_marked_full, s.marked_full),
    hide_duo_partner = coalesce(p_hide_duo_partner, s.hide_duo_partner),
    updated_at = now()
  where s.id = p_id;
end $$;
grant execute on function public.set_my_studio_window_options(uuid,integer,boolean,boolean,boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Urlaub (ganze Tage, öffentlich orange „Urlaub“)
-- ---------------------------------------------------------------------------
create table if not exists public.domina_vacations (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index if not exists domina_vacations_creator_idx on public.domina_vacations(creator_id, ends_on);
alter table public.domina_vacations enable row level security;
drop policy if exists "vacations are public" on public.domina_vacations;
create policy "vacations are public" on public.domina_vacations for select to anon, authenticated using (true);
drop policy if exists "owner manages vacations" on public.domina_vacations;
create policy "owner manages vacations" on public.domina_vacations for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid() and public.is_creator_user(auth.uid()));

create or replace function public.is_domina_on_vacation(p_creator uuid, p_date date)
returns boolean language sql security definer set search_path=public stable as $$
  select exists(select 1 from public.domina_vacations v where v.creator_id = p_creator and p_date between v.starts_on and v.ends_on);
$$;

-- ---------------------------------------------------------------------------
-- 3. Cam-Zeiten (öffentlich lila im Kalender)
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_cam_times (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  cam_date date not null,
  starts_at time not null,
  ends_at time not null,
  note text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now(),
  check (starts_at < ends_at)
);
create index if not exists calendar_cam_times_creator_idx on public.calendar_cam_times(creator_id, cam_date);
alter table public.calendar_cam_times enable row level security;
drop policy if exists "cam times are public" on public.calendar_cam_times;
create policy "cam times are public" on public.calendar_cam_times for select to anon, authenticated using (true);
drop policy if exists "owner manages cam times" on public.calendar_cam_times;
create policy "owner manages cam times" on public.calendar_cam_times for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid() and public.is_creator_user(auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Buchbare Zeitfenster: Mindestbuchung, „Belegt“, versteckter Duo-Name, Urlaub
-- ---------------------------------------------------------------------------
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
      -- noch genug Zeit am Stück frei (Mindestbuchung, sonst 30 Minuten)?
      select 1 from generate_series(0, greatest(0, (extract(epoch from (s.ends_at - s.starts_at))/60)::int - coalesce(s.min_minutes,30)), 15) g(m)
      where not exists (
        select 1 from public.slot_bookings b
        where b.studio_day_id = s.id and public.booking_is_blocking(b) and b.starts_at is not null and b.ends_at is not null
          and (s.starts_at + make_interval(mins => g.m)) < (b.ends_at + make_interval(mins => s.buffer_minutes))
          and (s.starts_at + make_interval(mins => g.m + coalesce(s.min_minutes,30))) > (b.starts_at - make_interval(mins => s.buffer_minutes))
      )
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

-- Anfrage: zusätzlich Mindestbuchung, „Belegt“ und Urlaub prüfen. Danach die bestehende Prüfung aus 042.
create or replace function public.request_studio_booking_v2_guard()
returns trigger language plpgsql security definer set search_path=public as $$
declare s public.studio_days;
begin
  if new.studio_day_id is null or new.status <> 'requested' then return new; end if;
  select * into s from public.studio_days where id = new.studio_day_id;
  if not found then return new; end if;
  if s.marked_full then raise exception 'Dieser Termin ist leider schon belegt.'; end if;
  if public.is_domina_on_vacation(s.creator_id, s.event_date) then raise exception 'An diesem Tag ist die Domina im Urlaub.'; end if;
  if s.min_minutes is not null and coalesce(new.duration_minutes,0) < s.min_minutes then
    raise exception 'An diesem Tag gilt eine Mindestbuchung von % Stunden.', trim(to_char(s.min_minutes/60.0,'FM990D##'));
  end if;
  return new;
end $$;
drop trigger if exists slot_bookings_request_guard on public.slot_bookings;
create trigger slot_bookings_request_guard before insert on public.slot_bookings
  for each row execute function public.request_studio_booking_v2_guard();

-- Admin-Liste liefert die neuen Spalten über get_my_studio_windows_v2 (setof studio_days) automatisch mit.

select pg_notify('pgrst','reload schema');
