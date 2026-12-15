-- House of Doms: Kalender-Details wie bei Lady Vanillaice
--   * „Vorläufig“ pro Tag: öffentlicher Hinweis „noch nicht fix, Anfragen erwünscht“.
--   * „Studio im Kalender anzeigen“ pro Zeitfenster (Standard: aus, Ort bleibt privat).
--   * Specials mit Anzahl: nach X Buchungen an dem Tag verschwindet das Special, Stornos geben wieder frei.

alter table public.studio_days add column if not exists show_studio boolean not null default false;
alter table public.calendar_specials add column if not exists max_count integer
  check (max_count is null or (max_count between 1 and 99));

create table if not exists public.calendar_tentative_days (
  creator_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  primary key (creator_id, day)
);
alter table public.calendar_tentative_days enable row level security;
revoke all on public.calendar_tentative_days from anon, authenticated;
grant select on public.calendar_tentative_days to anon, authenticated;
grant insert, delete on public.calendar_tentative_days to authenticated;
drop policy if exists "tentative days are public" on public.calendar_tentative_days;
create policy "tentative days are public" on public.calendar_tentative_days for select to anon, authenticated using (true);
drop policy if exists "owner manages tentative days" on public.calendar_tentative_days;
create policy "owner manages tentative days" on public.calendar_tentative_days for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid() and public.is_creator_user(auth.uid()));

-- Zeitfenster: Studio-Anzeige ein/aus
create or replace function public.set_my_studio_window_show_studio(p_id uuid, p_show boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.studio_days set show_studio = coalesce(p_show, false), updated_at = now() where id = p_id and creator_id = auth.uid();
  if not found then raise exception 'Zeitfenster nicht gefunden.'; end if;
end $$;
revoke all on function public.set_my_studio_window_show_studio(uuid,boolean) from public, anon;
grant execute on function public.set_my_studio_window_show_studio(uuid,boolean) to authenticated;

-- Öffentliche Zeitfenster (wie 044) + Studio nur wenn freigegeben + Vorläufig-Hinweis
drop function if exists public.get_bookable_windows(uuid);
create function public.get_bookable_windows(p_creator_id uuid default null)
returns table(
  id uuid, house_id uuid, creator_id uuid, creator_name text, event_date date, starts_at time, ends_at time,
  studio_name text, room text, session_mode text, duo_partner text, is_content_shoot boolean,
  buffer_minutes integer, fully_booked boolean, min_minutes integer, tentative boolean
)
language sql security definer set search_path=public stable as $$
  select s.id, s.house_id, s.creator_id, coalesce(nullif(p.display_name,''),'Domina'), s.event_date, s.starts_at, s.ends_at,
    case when s.show_studio then s.studio_name end, case when s.show_studio then s.room end,
    s.session_mode, case when s.hide_duo_partner then null else s.duo_partner end,
    s.is_content_shoot, s.buffer_minutes,
    s.marked_full or not exists (
      select 1 from generate_series(0, greatest(0, (extract(epoch from (s.ends_at - s.starts_at))/60)::int - coalesce(s.min_minutes,30)), 15) g(m)
      where not public.booking_conflicts(s.creator_id, s.event_date,
        (extract(epoch from s.starts_at)/60)::int + g.m,
        (extract(epoch from s.starts_at)/60)::int + g.m + coalesce(s.min_minutes,30), s.buffer_minutes)
    ),
    s.min_minutes,
    exists (select 1 from public.calendar_tentative_days t where t.creator_id = s.creator_id and t.day = s.event_date)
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

-- Specials mit Buchungszähler (nur zukünftige). hidden = ausgebucht laut Anzahl.
create or replace function public.get_calendar_specials(p_creator_ids uuid[])
returns table(id uuid, creator_id uuid, special_date date, title text, description text, outfit text, min_hours numeric,
              max_count integer, booked_count integer, sold_out boolean)
language sql stable security definer set search_path=public as $$
  select c.id, c.creator_id, c.special_date, c.title, c.description, c.outfit, c.min_hours, c.max_count,
         b.n, c.max_count is not null and b.n >= c.max_count
  from public.calendar_specials c
  cross join lateral (
    select count(*)::int n from public.slot_bookings x
    where x.creator_id = c.creator_id and x.event_date = c.special_date
      and x.status in ('requested','waiting_deposit','confirmed','booked','completed')
  ) b
  where c.creator_id = any(coalesce(p_creator_ids, '{}'))
    and c.special_date >= (now() at time zone 'Europe/Berlin')::date
  order by c.special_date
$$;
revoke all on function public.get_calendar_specials(uuid[]) from public;
grant execute on function public.get_calendar_specials(uuid[]) to anon, authenticated;

notify pgrst, 'reload schema';
