-- House of Doms: Kassenbuch wie bei Lady Vanillaice, pro Domina.
-- Buchungen landen automatisch mit Anzahlung und Restzahlung (Betrag, Datum, Zahlungsart) im Kassenbuch,
-- dazu Geschenke und ein Fahrtenbuch. Setzt 042–044 voraus.

-- ---------------------------------------------------------------------------
-- 1. Kassenbuch: Zahlungsdetails aus der Buchung
-- ---------------------------------------------------------------------------
alter table public.dom_cashbook_entries add column if not exists deposit_cents integer not null default 0;
alter table public.dom_cashbook_entries add column if not exists deposit_paid_at date;
alter table public.dom_cashbook_entries add column if not exists deposit_method text;
alter table public.dom_cashbook_entries add column if not exists deposit_exemption_reason text;
alter table public.dom_cashbook_entries add column if not exists rest_cents integer not null default 0;
alter table public.dom_cashbook_entries add column if not exists rest_paid_at date;
alter table public.dom_cashbook_entries add column if not exists rest_method text;
alter table public.dom_cashbook_entries add column if not exists latex_cents integer not null default 0;
alter table public.dom_cashbook_entries add column if not exists booking_status text;
alter table public.dom_cashbook_entries add column if not exists session_type text;
alter table public.dom_cashbook_entries add column if not exists duration_minutes integer;

alter table public.dom_cashbook_entries drop constraint if exists dom_cashbook_entries_source_check;
alter table public.dom_cashbook_entries add constraint dom_cashbook_entries_source_check
  check (source in ('manual','booking','money_slave','studio_rent','tribute','store','gift','gift_purchase'));

-- Eine Buchung → ein Kassenbuch-Eintrag der Domina, immer mit dem aktuellen Zahlungsstand.
create or replace function public.cashbook_sync_booking(p_booking_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare b public.slot_bookings; v_owner uuid; v_studio text; v_customer text; v_paid_deposit integer; v_keep boolean;
begin
  select * into b from public.slot_bookings where id = p_booking_id;
  if not found then return; end if;
  select h.owner_id into v_owner from public.houses h where h.id = b.house_id;
  if v_owner is null then return; end if;
  select coalesce(nullif(d.studio_name,''), 'Studio') into v_studio from public.studio_days d where d.id = b.studio_day_id;
  v_studio := coalesce(
    case when b.private_location is not null then concat_ws(', ', nullif(b.private_location->>'name',''), nullif(b.private_location->>'address','')) end,
    v_studio, 'Externer Termin');
  select coalesce(nullif(p.display_name,''), b.guest_name, 'Gast') into v_customer from public.profiles p where p.id = b.requester_id;
  v_customer := coalesce(v_customer, b.guest_name, 'Gast');
  v_paid_deposit := case when b.deposit_status = 'paid' then b.deposit_cents else 0 end;
  -- Ältere Einträge: Wurde das Geld bisher nur im Kassenbuch eingetragen (bei der Buchung steht nichts),
  -- bleiben diese Beträge erhalten statt mit 0 überschrieben zu werden.
  v_keep := v_paid_deposit + coalesce(b.rest_paid_cents,0) = 0 and exists(
    select 1 from public.dom_cashbook_entries e where e.owner_id = v_owner and e.booking_id = b.id and coalesce(e.amount_cents,0) > 0);

  insert into public.dom_cashbook_entries(
    owner_id, entry_type, source, booking_id, payment_date, appointment_date, starts_at, ends_at, customer, studio,
    category, payment_method, planned_amount_cents, amount_cents, status, note,
    deposit_cents, deposit_paid_at, deposit_method, deposit_exemption_reason, rest_cents, rest_paid_at, rest_method,
    latex_cents, booking_status, session_type, duration_minutes
  ) values (
    v_owner, 'income', 'booking', b.id,
    case when b.rest_paid_cents > 0 then b.rest_paid_at else b.deposit_paid_at end,
    b.event_date, b.starts_at, b.ends_at, v_customer, v_studio,
    case when b.session_type = 'duo' then 'Duo-Session' else 'Session' end,
    case when b.rest_paid_cents > 0 then b.rest_method else b.deposit_method end,
    coalesce(b.price_cents,0), v_paid_deposit + b.rest_paid_cents,
    case when b.status in ('cancelled','declined') then 'cancelled'
         when b.status = 'completed' or b.fully_paid then 'completed'
         else 'open' end,
    null,
    b.deposit_cents, b.deposit_paid_at, b.deposit_method, b.deposit_exemption_reason, b.rest_paid_cents, b.rest_paid_at, b.rest_method,
    b.latex_cents, b.status, b.session_type, b.duration_minutes
  )
  on conflict (owner_id, booking_id) where booking_id is not null do update set
    payment_date = case when v_keep then dom_cashbook_entries.payment_date else excluded.payment_date end,
    appointment_date = excluded.appointment_date,
    starts_at = excluded.starts_at, ends_at = excluded.ends_at, customer = excluded.customer, studio = excluded.studio,
    category = excluded.category,
    payment_method = case when v_keep then dom_cashbook_entries.payment_method else excluded.payment_method end,
    planned_amount_cents = excluded.planned_amount_cents,
    amount_cents = case when v_keep then dom_cashbook_entries.amount_cents else excluded.amount_cents end,
    status = case when v_keep and excluded.status <> 'cancelled' then
               case when dom_cashbook_entries.amount_cents >= excluded.planned_amount_cents then 'completed' else excluded.status end
             else excluded.status end,
    deposit_cents = case when v_keep then coalesce(dom_cashbook_entries.deposit_cents, excluded.deposit_cents) else excluded.deposit_cents end,
    deposit_paid_at = case when v_keep then dom_cashbook_entries.deposit_paid_at else excluded.deposit_paid_at end,
    deposit_method = case when v_keep then dom_cashbook_entries.deposit_method else excluded.deposit_method end,
    deposit_exemption_reason = excluded.deposit_exemption_reason,
    rest_cents = case when v_keep then dom_cashbook_entries.rest_cents else excluded.rest_cents end,
    rest_paid_at = case when v_keep then dom_cashbook_entries.rest_paid_at else excluded.rest_paid_at end,
    rest_method = case when v_keep then dom_cashbook_entries.rest_method else excluded.rest_method end,
    latex_cents = excluded.latex_cents,
    booking_status = excluded.booking_status, session_type = excluded.session_type, duration_minutes = excluded.duration_minutes,
    updated_at = now();
end $$;
revoke all on function public.cashbook_sync_booking(uuid) from public, anon, authenticated;

create or replace function public.slot_bookings_cashbook_trigger()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  -- Anfragen kommen erst ins Kassenbuch, wenn die Domina sie bestätigt, reserviert oder Geld einträgt.
  if new.status = 'requested' and new.deposit_status <> 'paid' and new.rest_paid_cents = 0 then
    if tg_op = 'UPDATE' then
      delete from public.dom_cashbook_entries e where e.booking_id = new.id and e.source = 'booking';
    end if;
    return new;
  end if;
  perform public.cashbook_sync_booking(new.id);
  return new;
end $$;
drop trigger if exists slot_bookings_cashbook on public.slot_bookings;
create trigger slot_bookings_cashbook after insert or update on public.slot_bookings
  for each row execute function public.slot_bookings_cashbook_trigger();

-- Bestehende Funktion bleibt (die Seite ruft sie beim Laden auf) und gleicht alle eigenen Buchungen ab.
create or replace function public.sync_my_cashbook_bookings()
returns integer language plpgsql security definer set search_path=public as $$
declare r record; v_count integer := 0;
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  if not public.is_creator_user(auth.uid()) then raise exception 'Kassenbuch ist nur für Dom/Domina verfügbar.'; end if;
  for r in select b.id from public.slot_bookings b join public.houses h on h.id = b.house_id and h.owner_id = auth.uid()
           where not (b.status = 'requested' and b.deposit_status <> 'paid' and b.rest_paid_cents = 0) loop
    perform public.cashbook_sync_booking(r.id);
    v_count := v_count + 1;
  end loop;
  -- Offene Anfragen gehören (noch) nicht ins Kassenbuch.
  delete from public.dom_cashbook_entries e using public.slot_bookings b
  where e.owner_id = auth.uid() and e.booking_id = b.id and e.source = 'booking'
    and b.status = 'requested' and b.deposit_status <> 'paid' and b.rest_paid_cents = 0;
  return v_count;
end $$;
grant execute on function public.sync_my_cashbook_bookings() to authenticated;

create or replace function public.cashbook_is_dom()
returns boolean language sql security definer set search_path=public stable as $$
  select public.is_creator_user(auth.uid());
$$;
grant execute on function public.cashbook_is_dom() to authenticated;

-- Switch-Konten dürfen ihr Kassenbuch ebenfalls führen (wie überall sonst bei Creatorn).
drop policy if exists "doms read own cashbook" on public.dom_cashbook_entries;
create policy "doms read own cashbook" on public.dom_cashbook_entries for select to authenticated
  using (owner_id = auth.uid() and public.is_creator_user(auth.uid()));
drop policy if exists "doms insert own cashbook" on public.dom_cashbook_entries;
create policy "doms insert own cashbook" on public.dom_cashbook_entries for insert to authenticated
  with check (owner_id = auth.uid() and public.is_creator_user(auth.uid()) and source <> 'booking');
drop policy if exists "doms update own cashbook" on public.dom_cashbook_entries;
create policy "doms update own cashbook" on public.dom_cashbook_entries for update to authenticated
  using (owner_id = auth.uid() and public.is_creator_user(auth.uid()) and source <> 'booking')
  with check (owner_id = auth.uid() and source <> 'booking');
drop policy if exists "doms delete own cashbook" on public.dom_cashbook_entries;
create policy "doms delete own cashbook" on public.dom_cashbook_entries for delete to authenticated
  using (owner_id = auth.uid() and public.is_creator_user(auth.uid()) and source <> 'booking');

-- ---------------------------------------------------------------------------
-- 2. Fahrtenbuch
-- ---------------------------------------------------------------------------
create table if not exists public.dom_travel_log (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  travel_date date not null,
  start_time time,
  end_time time,
  from_address text not null check (char_length(from_address) between 1 and 300),
  to_address text not null check (char_length(to_address) between 1 and 300),
  category text not null default 'Studio' check (category in ('Studio','Hotel/Airbnb','Content-Wohnung','Heimfahrt','Sonstiges')),
  kilometres numeric(7,1) not null check (kilometres >= 0 and kilometres <= 5000),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists dom_travel_log_owner_idx on public.dom_travel_log(owner_id, travel_date desc);
alter table public.dom_travel_log enable row level security;
drop policy if exists "owner manages travel log" on public.dom_travel_log;
create policy "owner manages travel log" on public.dom_travel_log for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and public.is_creator_user(auth.uid()));
grant select, insert, update, delete on public.dom_travel_log to authenticated;

select pg_notify('pgrst','reload schema');
