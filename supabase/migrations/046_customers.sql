-- House of Doms: Kundenliste wie bei Lady Vanillaice, pro Domina.
-- Kunden ergeben sich aus den Buchungen (Plattform-Konto, Gast-E-Mail oder Gast-Name).
-- Persönliche Hinweise (Safeword, Gesundheit, Tabus, Sonderregeln …) sieht nur die Domina selbst.
-- Setzt 042–044 voraus.

create table if not exists public.dom_customer_notes (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  customer_key text not null check (char_length(customer_key) between 3 and 320),
  pseudonym text check (pseudonym is null or char_length(pseudonym) <= 120),
  phone text check (phone is null or char_length(phone) <= 60),
  vorlieben text check (vorlieben is null or char_length(vorlieben) <= 4000),
  tabus text check (tabus is null or char_length(tabus) <= 4000),
  gesundheit text check (gesundheit is null or char_length(gesundheit) <= 4000),
  safeword text check (safeword is null or char_length(safeword) <= 200),
  admin_note text check (admin_note is null or char_length(admin_note) <= 8000),
  special_rules text check (special_rules is null or char_length(special_rules) <= 4000),
  updated_at timestamptz not null default now(),
  primary key (owner_id, customer_key)
);
alter table public.dom_customer_notes enable row level security;
drop policy if exists "owner manages customer notes" on public.dom_customer_notes;
create policy "owner manages customer notes" on public.dom_customer_notes for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and public.is_creator_user(auth.uid()));
grant select, insert, update, delete on public.dom_customer_notes to authenticated;

-- Wer ist der Kunde einer Buchung? Konto vor E-Mail vor Name.
create or replace function public.booking_customer_key(p_requester uuid, p_email text, p_name text)
returns text language sql immutable as $$
  select case
    when p_requester is not null then 'u:' || p_requester::text
    when nullif(trim(coalesce(p_email,'')),'') is not null then 'e:' || lower(trim(p_email))
    else 'n:' || lower(trim(coalesce(nullif(p_name,''),'Gast'))) end;
$$;

create or replace function public.get_my_customers()
returns table(
  customer_key text, user_id uuid, names text[], email text, phones text[],
  visits_count integer, bookings_count integer, last_visit date, next_booking date, last_booking_id uuid,
  booking_profile jsonb, note jsonb
) language plpgsql security definer set search_path=public stable as $$
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  if not public.is_creator_user(auth.uid()) then raise exception 'Kundenliste ist nur für Dom/Domina verfügbar.'; end if;
  return query
  with b as (
    select x.*, public.booking_customer_key(x.requester_id, x.guest_email, x.guest_name) as k,
      coalesce(nullif(p.display_name,''), x.guest_name) as shown_name
    from public.slot_bookings x
    join public.houses h on h.id = x.house_id and h.owner_id = auth.uid()
    left join public.profiles p on p.id = x.requester_id
    where x.status <> 'declined'
  ), agg as (
    select b.k,
      (array_agg(b.requester_id) filter (where b.requester_id is not null))[1] as uid,
      array_remove(array_agg(distinct b.shown_name), null) as names,
      (array_agg(lower(b.guest_email)) filter (where nullif(b.guest_email,'') is not null))[1] as mail,
      array_remove(array_agg(distinct nullif(trim(b.guest_contact),'')), null) as phones,
      count(*) filter (where b.status = 'completed' or (b.status = 'confirmed' and b.event_date < current_date))::int as visits,
      count(*) filter (where b.status <> 'cancelled')::int as bookings,
      max(b.event_date) filter (where b.status = 'completed' or (b.status = 'confirmed' and b.event_date < current_date)) as last_visit,
      min(b.event_date) filter (where b.status in ('requested','waiting_deposit','confirmed') and b.event_date >= current_date) as next_booking,
      (array_agg(b.id order by b.event_date desc nulls last))[1] as last_id
    from b group by b.k
  )
  select a.k, a.uid, a.names, a.mail, a.phones, a.visits, a.bookings, a.last_visit, a.next_booking, a.last_id,
    -- Letzte Angaben aus den Buchungsanfragen (Vorlieben, Tabus, Gesundheit, Safeword).
    (select jsonb_strip_nulls(jsonb_build_object(
        'vorlieben', (select bb.intake->>'preferences' from b bb where bb.k = a.k and nullif(bb.intake->>'preferences','') is not null order by bb.event_date desc nulls last limit 1),
        'tabus', (select bb.intake->>'taboos' from b bb where bb.k = a.k and nullif(bb.intake->>'taboos','') is not null order by bb.event_date desc nulls last limit 1),
        'gesundheit', (select bb.intake->>'health' from b bb where bb.k = a.k and nullif(bb.intake->>'health','') is not null order by bb.event_date desc nulls last limit 1),
        'safeword', (select bb.intake->>'safeword' from b bb where bb.k = a.k and nullif(bb.intake->>'safeword','') is not null order by bb.event_date desc nulls last limit 1)))),
    (select to_jsonb(n) - 'owner_id' - 'customer_key' from public.dom_customer_notes n where n.owner_id = auth.uid() and n.customer_key = a.k)
  from agg a
  order by a.last_visit desc nulls last, a.k;
end $$;
grant execute on function public.get_my_customers() to authenticated;

-- Alle Termine eines Kunden (für den Reiter „Termine“ und die Session-Historie).
create or replace function public.get_my_customer_bookings(p_customer_key text)
returns table(id uuid, event_date date, starts_at time, ends_at time, status text, session_type text,
  duration_minutes integer, price_cents integer, session_report jsonb, dom_note text)
language sql security definer set search_path=public stable as $$
  select x.id, x.event_date, x.starts_at, x.ends_at, x.status, x.session_type, x.duration_minutes, x.price_cents,
    x.session_report, x.dom_note
  from public.slot_bookings x
  join public.houses h on h.id = x.house_id and h.owner_id = auth.uid()
  where public.booking_customer_key(x.requester_id, x.guest_email, x.guest_name) = p_customer_key
  order by x.event_date desc nulls last, x.starts_at desc
  limit 200;
$$;
grant execute on function public.get_my_customer_bookings(text) to authenticated;

select pg_notify('pgrst','reload schema');
