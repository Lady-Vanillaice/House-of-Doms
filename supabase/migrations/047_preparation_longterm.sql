-- House of Doms: Zusatz-Pakete wie bei Lady Vanillaice, pro Domina einstellbar.
--  * Vorbereitung: bis zur Session Bilder/Sprachnachrichten (Basis 1×, Plus 2×, Intensiv 3× pro Woche).
--    Preis = Wochenpreis anteilig nach Tagen bis zum Termin, mindestens eine Woche, auf volle 5 € gerundet.
--  * Langzeiterziehung: Pakete (Basis 1, Intensiv 3, Premium 5 Aufgaben pro Woche), Zahlungen mit eigenem Datum
--    (auch Upgrade/Nachzahlung), Aufgaben-Tage und Ideen pro Tag.
-- Setzt 042–046 voraus.

-- ---------------------------------------------------------------------------
-- 1. Einstellungen pro Domina
-- ---------------------------------------------------------------------------
create table if not exists public.domina_extras_settings (
  creator_id uuid primary key references public.profiles(id) on delete cascade,
  prep_enabled boolean not null default false,
  prep_prices jsonb not null default '{"Basis":5000,"Plus":8500,"Intensiv":11000}'::jsonb,
  longterm_enabled boolean not null default false,
  longterm_prices jsonb not null default '{"Basis":30000,"Intensiv":50000,"Premium":75000}'::jsonb,
  longterm_note text not null default '' check (char_length(longterm_note) <= 2000),
  updated_at timestamptz not null default now()
);
alter table public.domina_extras_settings enable row level security;
drop policy if exists "owner manages extras settings" on public.domina_extras_settings;
create policy "owner manages extras settings" on public.domina_extras_settings for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid() and public.is_creator_user(auth.uid()));
grant select, insert, update on public.domina_extras_settings to authenticated;

-- Öffentlich: was die Domina anbietet und zu welchem Preis.
create or replace function public.get_creator_extras(p_creator_id uuid)
returns table(prep_enabled boolean, prep_prices jsonb, longterm_enabled boolean, longterm_prices jsonb, longterm_note text)
language sql security definer set search_path=public stable as $$
  select coalesce(s.prep_enabled,false), coalesce(s.prep_prices,'{"Basis":5000,"Plus":8500,"Intensiv":11000}'::jsonb),
    coalesce(s.longterm_enabled,false), coalesce(s.longterm_prices,'{"Basis":30000,"Intensiv":50000,"Premium":75000}'::jsonb),
    coalesce(s.longterm_note,'')
  from (select p_creator_id as id) x
  left join public.domina_extras_settings s on s.creator_id = x.id
  where public.is_creator_user(p_creator_id);
$$;
grant execute on function public.get_creator_extras(uuid) to anon, authenticated;

-- Preis der Vorbereitung in Cent (null = nicht buchbar).
create or replace function public.prep_price_cents(p_creator uuid, p_package text, p_from date, p_session date)
returns integer language plpgsql security definer set search_path=public stable as $$
declare s public.domina_extras_settings; v_weekly integer; v_days integer;
begin
  select * into s from public.domina_extras_settings where creator_id = p_creator;
  if not found or not s.prep_enabled then return null; end if;
  if p_package not in ('Basis','Plus','Intensiv') then return null; end if;
  v_weekly := nullif((s.prep_prices->>p_package)::int, 0);
  if v_weekly is null then return null; end if;
  v_days := p_session - p_from;
  if v_days < 3 then return null; end if;
  return greatest(round(v_weekly / 500.0) * 500, round((v_weekly * greatest(v_days,7) / 7.0) / 500.0) * 500)::int;
end $$;
revoke all on function public.prep_price_cents(uuid,text,date,date) from public, anon;
grant execute on function public.prep_price_cents(uuid,text,date,date) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Vorbereitung an der Buchung
-- ---------------------------------------------------------------------------
alter table public.slot_bookings add column if not exists prep_package text;
alter table public.slot_bookings add column if not exists prep_from date;
alter table public.slot_bookings add column if not exists prep_cents integer not null default 0;
alter table public.slot_bookings add column if not exists prep_status text;
alter table public.slot_bookings add column if not exists prep_started_at timestamptz;
alter table public.slot_bookings drop constraint if exists slot_bookings_prep_check;
alter table public.slot_bookings add constraint slot_bookings_prep_check check (
  (prep_package is null and prep_status is null)
  or (prep_package in ('Basis','Plus','Intensiv') and prep_status in ('requested','active','done') and prep_cents >= 0));
grant select (prep_package, prep_from, prep_cents, prep_status, prep_started_at) on public.slot_bookings to authenticated;

-- Wird die Vorbereitung gleich bei der Anfrage gewählt (intake.prep_package), rechnet die Datenbank den Preis.
create or replace function public.slot_bookings_prep_from_intake()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_pkg text := nullif(new.intake->>'prep_package',''); v_price integer;
begin
  if v_pkg is null or new.prep_package is not null or new.event_date is null then return new; end if;
  v_price := public.prep_price_cents(new.creator_id, v_pkg, current_date, new.event_date);
  if v_price is null then
    new.intake := new.intake - 'prep_package';
    return new;
  end if;
  new.prep_package := v_pkg; new.prep_from := current_date; new.prep_cents := v_price; new.prep_status := 'requested';
  new.price_cents := coalesce(new.price_cents,0) + v_price;
  new.intake := new.intake || jsonb_build_object('prep_package', v_pkg || ' (' || public.booking_fmt_eur(v_price) || ' €)');
  return new;
end $$;
drop trigger if exists slot_bookings_prep_intake on public.slot_bookings;
create trigger slot_bookings_prep_intake before insert on public.slot_bookings
  for each row execute function public.slot_bookings_prep_from_intake();

-- Ändert sich der Gesamtpreis (z. B. Vorbereitung dazu/weg), wird „voll bezahlt“ neu berechnet.
create or replace function public.slot_bookings_recalc_fully_paid()
returns trigger language plpgsql as $$
begin
  if new.price_cents is distinct from old.price_cents then
    new.fully_paid := new.deposit_status in ('paid','exempt','none')
      and coalesce(new.price_cents,0) <= case when new.deposit_status = 'paid' then new.deposit_cents else 0 end + coalesce(new.rest_paid_cents,0);
  end if;
  return new;
end $$;
drop trigger if exists slot_bookings_recalc_fully_paid on public.slot_bookings;
create trigger slot_bookings_recalc_fully_paid before update of price_cents on public.slot_bookings
  for each row execute function public.slot_bookings_recalc_fully_paid();

-- Gast bucht die Vorbereitung später dazu (eigene, noch nicht vergangene Buchung).
create or replace function public.request_booking_preparation(p_booking_id uuid, p_package text)
returns integer language plpgsql security definer set search_path=public as $$
declare b public.slot_bookings; v_price integer;
begin
  select * into b from public.slot_bookings where id = p_booking_id and requester_id = auth.uid() for update;
  if not found then raise exception 'Buchung nicht gefunden.'; end if;
  if b.status not in ('requested','waiting_deposit','confirmed') then raise exception 'Für diese Buchung ist keine Vorbereitung mehr möglich.'; end if;
  if b.prep_package is not null then raise exception 'Vorbereitung ist schon angefragt.'; end if;
  v_price := public.prep_price_cents(b.creator_id, p_package, current_date, b.event_date);
  if v_price is null then raise exception 'Vorbereitung ist für diesen Termin nicht buchbar (mindestens 3 Tage vorher).'; end if;
  update public.slot_bookings set prep_package = p_package, prep_from = current_date, prep_cents = v_price,
    prep_status = 'requested', price_cents = coalesce(price_cents,0) + v_price, updated_at = now()
  where id = b.id;
  insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
  values (b.creator_id, b.house_id, 'session', 'Vorbereitung angefragt',
    'Paket ' || p_package || ' für den Termin am ' || to_char(b.event_date,'DD.MM.YYYY') || ' (' || public.booking_fmt_eur(v_price) || ' €).',
    '/kalender/buchungen?id=' || b.id);
  return v_price;
end $$;
grant execute on function public.request_booking_preparation(uuid,text) to authenticated;

-- Domina: starten (nach Zahlung), ändern, beenden oder entfernen.
create or replace function public.creator_set_preparation(p_booking_id uuid, p_action text, p_package text default null, p_cents integer default null)
returns void language plpgsql security definer set search_path=public as $$
declare b public.slot_bookings; v_new integer;
begin
  select x.* into b from public.slot_bookings x join public.houses h on h.id = x.house_id
  where x.id = p_booking_id and h.owner_id = auth.uid() for update;
  if not found then raise exception 'Buchung nicht gefunden.'; end if;
  if p_action = 'remove' then
    update public.slot_bookings set price_cents = greatest(0, coalesce(price_cents,0) - prep_cents),
      prep_package = null, prep_from = null, prep_cents = 0, prep_status = null, prep_started_at = null, updated_at = now()
    where id = b.id;
  elsif p_action = 'set' then
    if p_package not in ('Basis','Plus','Intensiv') then raise exception 'Bitte ein Paket wählen.'; end if;
    v_new := coalesce(p_cents, public.prep_price_cents(b.creator_id, p_package, coalesce(b.prep_from,current_date), b.event_date), 0);
    if v_new < 0 or v_new > 1000000 then raise exception 'Preis ist ungültig.'; end if;
    update public.slot_bookings set price_cents = greatest(0, coalesce(price_cents,0) - prep_cents + v_new),
      prep_package = p_package, prep_cents = v_new, prep_from = coalesce(prep_from, current_date),
      prep_status = coalesce(prep_status,'requested'), updated_at = now()
    where id = b.id;
  elsif p_action = 'start' then
    if b.prep_package is null then raise exception 'Keine Vorbereitung gebucht.'; end if;
    update public.slot_bookings set prep_status = 'active', prep_started_at = now(), prep_from = current_date, updated_at = now() where id = b.id;
    if b.requester_id is not null then
      insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
      values (b.requester_id, b.house_id, 'session', 'Deine Vorbereitung startet',
        'Paket ' || b.prep_package || ' bis zu deinem Termin am ' || to_char(b.event_date,'DD.MM.YYYY') || '.', '/kalender');
    end if;
  elsif p_action = 'done' then
    update public.slot_bookings set prep_status = 'done', updated_at = now() where id = b.id and prep_package is not null;
  else
    raise exception 'Unbekannte Aktion.';
  end if;
end $$;
grant execute on function public.creator_set_preparation(uuid,text,text,integer) to authenticated;

-- Alle Buchungen mit Vorbereitung der Domina (für Terminplan und Zusatz-Pakete).
create or replace function public.get_my_prep_clients()
returns table(booking_id uuid, customer text, customer_key text, contact text, event_date date, starts_at time,
  status text, prep_package text, prep_from date, prep_cents integer, prep_status text)
language sql security definer set search_path=public stable as $$
  select b.id, coalesce(nullif(p.display_name,''), b.guest_name, 'Gast'),
    public.booking_customer_key(b.requester_id, b.guest_email, b.guest_name), b.guest_contact,
    b.event_date, b.starts_at, b.status, b.prep_package, b.prep_from, b.prep_cents, b.prep_status
  from public.slot_bookings b
  join public.houses h on h.id = b.house_id and h.owner_id = auth.uid()
  left join public.profiles p on p.id = b.requester_id
  where b.prep_package is not null and b.status not in ('declined','cancelled')
  order by b.event_date, b.starts_at;
$$;
grant execute on function public.get_my_prep_clients() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Langzeiterziehung
-- ---------------------------------------------------------------------------
create table if not exists public.dom_longterm_programs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  customer_key text,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  contact text check (contact is null or char_length(contact) <= 200),
  package text not null default 'Basis' check (package in ('Basis','Intensiv','Premium','Individuell')),
  starts_on date not null,
  ends_on date not null,
  tasks_done integer not null default 0 check (tasks_done >= 0),
  tasks_done_as_of date,
  note text check (note is null or char_length(note) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on > starts_on)
);
create index if not exists dom_longterm_programs_owner_idx on public.dom_longterm_programs(owner_id, ends_on desc);
alter table public.dom_longterm_programs enable row level security;
drop policy if exists "owner manages longterm" on public.dom_longterm_programs;
create policy "owner manages longterm" on public.dom_longterm_programs for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and public.is_creator_user(auth.uid()));
grant select, insert, update, delete on public.dom_longterm_programs to authenticated;

create table if not exists public.dom_longterm_payments (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.dom_longterm_programs(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'Paket' check (kind in ('Paket','Upgrade','Verlängerung','Cam-Session','Sonstiges')),
  paid_at date not null,
  amount_cents integer not null check (amount_cents between 0 and 10000000),
  method text check (method is null or char_length(method) <= 40),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists dom_longterm_payments_program_idx on public.dom_longterm_payments(program_id, paid_at);
alter table public.dom_longterm_payments enable row level security;
drop policy if exists "owner manages longterm payments" on public.dom_longterm_payments;
create policy "owner manages longterm payments" on public.dom_longterm_payments for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.dom_longterm_programs p where p.id = program_id and p.owner_id = auth.uid()));
grant select, insert, update, delete on public.dom_longterm_payments to authenticated;

-- Ideen / Notizen pro Aufgaben- oder Nachrichten-Tag. ref = 'lz:<programm>' oder 'prep:<buchung>'.
create table if not exists public.dom_task_ideas (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  ref text not null check (char_length(ref) between 3 and 80),
  task_date date not null,
  idea text not null default '' check (char_length(idea) <= 2000),
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (owner_id, ref, task_date)
);
alter table public.dom_task_ideas enable row level security;
drop policy if exists "owner manages task ideas" on public.dom_task_ideas;
create policy "owner manages task ideas" on public.dom_task_ideas for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and public.is_creator_user(auth.uid()));
grant select, insert, update, delete on public.dom_task_ideas to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Kassenbuch: Langzeiterziehung-Zahlungen automatisch eintragen
-- ---------------------------------------------------------------------------
alter table public.dom_cashbook_entries add column if not exists ref_id uuid;
create unique index if not exists dom_cashbook_entries_ref_uidx on public.dom_cashbook_entries(owner_id, source, ref_id) where ref_id is not null;
alter table public.dom_cashbook_entries drop constraint if exists dom_cashbook_entries_source_check;
alter table public.dom_cashbook_entries add constraint dom_cashbook_entries_source_check
  check (source in ('manual','booking','money_slave','studio_rent','tribute','store','gift','gift_purchase','longterm'));

create or replace function public.longterm_payment_cashbook()
returns trigger language plpgsql security definer set search_path=public as $$
declare p public.dom_longterm_programs;
begin
  if tg_op = 'DELETE' then
    delete from public.dom_cashbook_entries where owner_id = old.owner_id and source = 'longterm' and ref_id = old.id;
    return old;
  end if;
  select * into p from public.dom_longterm_programs where id = new.program_id;
  insert into public.dom_cashbook_entries(owner_id, entry_type, source, ref_id, payment_date, customer, studio, category,
    payment_method, planned_amount_cents, amount_cents, status, note)
  values (new.owner_id, 'income', 'longterm', new.id, new.paid_at, p.customer_name, 'Langzeiterziehung',
    'Langzeiterziehung · ' || new.kind, new.method, new.amount_cents, new.amount_cents, 'completed',
    concat_ws(' · ', 'Paket ' || p.package, 'Laufzeit bis ' || to_char(p.ends_on,'DD.MM.YYYY'), nullif(new.note,'')))
  on conflict (owner_id, source, ref_id) where ref_id is not null do update set
    payment_date = excluded.payment_date, customer = excluded.customer, category = excluded.category,
    payment_method = excluded.payment_method, planned_amount_cents = excluded.planned_amount_cents,
    amount_cents = excluded.amount_cents, note = excluded.note, updated_at = now();
  return new;
end $$;
drop trigger if exists dom_longterm_payments_cashbook on public.dom_longterm_payments;
create trigger dom_longterm_payments_cashbook after insert or update or delete on public.dom_longterm_payments
  for each row execute function public.longterm_payment_cashbook();

-- Name/Paket/Laufzeit geändert → Kassenbuch-Zeilen nachziehen.
create or replace function public.longterm_program_cashbook()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  update public.dom_longterm_payments set paid_at = paid_at where program_id = new.id;
  return new;
end $$;
drop trigger if exists dom_longterm_programs_cashbook on public.dom_longterm_programs;
create trigger dom_longterm_programs_cashbook after update of customer_name, package, ends_on on public.dom_longterm_programs
  for each row execute function public.longterm_program_cashbook();

-- Programm gelöscht → Zahlungen (cascade) → Kassenbuch-Zeilen über den Zahlungs-Trigger.
-- Automatische Zeilen (Buchung, Langzeiterziehung) sind im Kassenbuch nicht direkt änderbar.
drop policy if exists "doms insert own cashbook" on public.dom_cashbook_entries;
create policy "doms insert own cashbook" on public.dom_cashbook_entries for insert to authenticated
  with check (owner_id = auth.uid() and public.is_creator_user(auth.uid()) and source not in ('booking','longterm'));
drop policy if exists "doms update own cashbook" on public.dom_cashbook_entries;
create policy "doms update own cashbook" on public.dom_cashbook_entries for update to authenticated
  using (owner_id = auth.uid() and public.is_creator_user(auth.uid()) and source not in ('booking','longterm'))
  with check (owner_id = auth.uid() and source not in ('booking','longterm'));
drop policy if exists "doms delete own cashbook" on public.dom_cashbook_entries;
create policy "doms delete own cashbook" on public.dom_cashbook_entries for delete to authenticated
  using (owner_id = auth.uid() and public.is_creator_user(auth.uid()) and source not in ('booking','longterm'));

select pg_notify('pgrst','reload schema');
