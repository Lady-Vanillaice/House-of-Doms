-- Rechnungen mit GiroCode (QR-Code für die Banking-App) für Members of the House.
-- Jedes Member pflegt eigene Absenderdaten + Bankverbindung, schreibt Rechnungen an Gäste,
-- teilt einen Link (/rechnung/<token>) und markiert sie als bezahlt (dann Eintrag im Kassenbuch).

create table if not exists public.dom_invoice_settings (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  sender_name text not null default '' check (char_length(sender_name) <= 120),
  sender_address text not null default '' check (char_length(sender_address) <= 400),
  sender_email text not null default '' check (char_length(sender_email) <= 200),
  tax_number text not null default '' check (char_length(tax_number) <= 60),
  vat_mode text not null default 'kleinunternehmer' check (vat_mode in ('kleinunternehmer','ust19','ust7')),
  account_holder text not null default '' check (char_length(account_holder) <= 70),
  iban text not null default '' check (char_length(iban) <= 40),
  bic text not null default '' check (char_length(bic) <= 15),
  prefix text not null default 'R' check (prefix ~ '^[A-Za-z0-9-]{0,12}$'),
  next_no integer not null default 1 check (next_no > 0),
  payment_days integer not null default 7 check (payment_days between 0 and 90),
  footer text not null default '' check (char_length(footer) <= 500),
  updated_at timestamptz not null default now()
);
alter table public.dom_invoice_settings enable row level security;
drop policy if exists dom_invoice_settings_own on public.dom_invoice_settings;
create policy dom_invoice_settings_own on public.dom_invoice_settings for all to authenticated
  using (owner_id = auth.uid() and public.cashbook_is_dom())
  with check (owner_id = auth.uid() and public.cashbook_is_dom());
grant select, insert, update on public.dom_invoice_settings to authenticated;

create table if not exists public.dom_invoices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  invoice_no text not null,
  recipient_name text not null check (char_length(recipient_name) between 1 and 120),
  recipient_address text not null default '' check (char_length(recipient_address) <= 400),
  recipient_email text not null default '' check (char_length(recipient_email) <= 200),
  issue_date date not null default current_date,
  service_date date,
  due_date date,
  items jsonb not null default '[]'::jsonb,
  vat_rate numeric(4,1) not null default 0,
  net_cents integer not null default 0 check (net_cents >= 0),
  vat_cents integer not null default 0 check (vat_cents >= 0),
  total_cents integer not null default 0 check (total_cents >= 0),
  note text not null default '' check (char_length(note) <= 1000),
  status text not null default 'offen' check (status in ('offen','bezahlt','storniert')),
  paid_at timestamptz,
  cashbook_entry_id uuid,
  created_at timestamptz not null default now(),
  unique (owner_id, invoice_no)
);
create index if not exists dom_invoices_owner_idx on public.dom_invoices(owner_id, created_at desc);
alter table public.dom_invoices enable row level security;
drop policy if exists dom_invoices_own_read on public.dom_invoices;
create policy dom_invoices_own_read on public.dom_invoices for select to authenticated
  using (owner_id = auth.uid());
grant select on public.dom_invoices to authenticated;

-- Legt eine Rechnung an. p_items: [{"text":"…","qty":1,"price_cents":15000}] (Preise brutto bei USt, sonst Endbetrag).
create or replace function public.create_dom_invoice(
  p_recipient_name text, p_recipient_address text, p_recipient_email text,
  p_service_date date, p_items jsonb, p_note text default '')
returns table(id uuid, token uuid, invoice_no text)
language plpgsql security definer set search_path=public as $$
#variable_conflict use_column
declare s public.dom_invoice_settings; v_id uuid; v_token uuid; v_no text; v_total bigint := 0; v_rate numeric := 0; v_net bigint; v_items jsonb := '[]'::jsonb; it jsonb; q numeric; p bigint;
begin
  if not public.cashbook_is_dom() then raise exception 'Nur für Members of the House'; end if;
  insert into public.dom_invoice_settings(owner_id) values (auth.uid()) on conflict (owner_id) do nothing;
  select * into s from public.dom_invoice_settings where owner_id = auth.uid() for update;
  if coalesce(s.iban,'') = '' or coalesce(s.sender_name,'') = '' then raise exception 'Bitte zuerst Absender und IBAN eintragen'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 10 then raise exception 'Bitte 1 bis 10 Positionen angeben'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    q := greatest(coalesce((it->>'qty')::numeric, 1), 0.01);
    p := greatest(coalesce((it->>'price_cents')::bigint, 0), 0);
    if coalesce(trim(it->>'text'),'') = '' then raise exception 'Jede Position braucht eine Bezeichnung'; end if;
    v_items := v_items || jsonb_build_object('text', left(trim(it->>'text'), 200), 'qty', q, 'price_cents', p);
    v_total := v_total + round(q * p);
  end loop;
  if v_total <= 0 then raise exception 'Betrag muss größer als 0 sein'; end if;
  v_rate := case s.vat_mode when 'ust19' then 19 when 'ust7' then 7 else 0 end;
  v_net := round(v_total / (1 + v_rate / 100));
  v_no := s.prefix || case when s.prefix <> '' then '-' else '' end || to_char(current_date,'YYYY') || '-' || lpad(s.next_no::text, 4, '0');
  update public.dom_invoice_settings set next_no = next_no + 1, updated_at = now() where owner_id = auth.uid();
  insert into public.dom_invoices as i (owner_id, invoice_no, recipient_name, recipient_address, recipient_email, service_date, due_date, items, vat_rate, net_cents, vat_cents, total_cents, note)
  values (auth.uid(), v_no, trim(p_recipient_name), coalesce(trim(p_recipient_address),''), coalesce(trim(p_recipient_email),''), p_service_date,
          current_date + s.payment_days, v_items, v_rate, v_net, v_total - v_net, v_total, left(coalesce(p_note,''), 1000))
  returning i.id, i.token into v_id, v_token;
  return query select v_id, v_token, v_no;
end $$;
grant execute on function public.create_dom_invoice(text,text,text,date,jsonb,text) to authenticated;

-- Status ändern; "bezahlt" legt einen Kassenbuch-Eintrag an (einmalig).
create or replace function public.set_dom_invoice_status(p_id uuid, p_status text)
returns void
language plpgsql security definer set search_path=public as $$
declare v public.dom_invoices; v_entry uuid;
begin
  select * into v from public.dom_invoices where id = p_id and owner_id = auth.uid();
  if v.id is null then raise exception 'Rechnung nicht gefunden'; end if;
  if p_status not in ('offen','bezahlt','storniert') then raise exception 'Ungültiger Status'; end if;
  if p_status = 'bezahlt' and v.cashbook_entry_id is null then
    insert into public.dom_cashbook_entries(owner_id, entry_type, source, payment_date, appointment_date, customer, category, payment_method, planned_amount_cents, amount_cents, status, note)
    values (auth.uid(), 'income', 'manual', current_date, coalesce(v.service_date, v.issue_date), v.recipient_name, 'Rechnung', 'Überweisung', v.total_cents, v.total_cents, 'completed', 'Rechnung ' || v.invoice_no)
    returning id into v_entry;
  end if;
  if p_status <> 'bezahlt' and v.cashbook_entry_id is not null then
    delete from public.dom_cashbook_entries where id = v.cashbook_entry_id and owner_id = auth.uid();
  end if;
  update public.dom_invoices set status = p_status,
    paid_at = case when p_status = 'bezahlt' then coalesce(paid_at, now()) else null end,
    cashbook_entry_id = case when p_status = 'bezahlt' then coalesce(cashbook_entry_id, v_entry) else null end
  where id = p_id;
end $$;
grant execute on function public.set_dom_invoice_status(uuid,text) to authenticated;

-- Öffentliche Ansicht über den geheimen Link (Gast braucht kein Konto).
create or replace function public.get_public_invoice(p_token uuid)
returns table(invoice_no text, recipient_name text, recipient_address text, issue_date date, service_date date, due_date date,
              items jsonb, vat_rate numeric, net_cents integer, vat_cents integer, total_cents integer, note text, status text,
              sender_name text, sender_address text, sender_email text, tax_number text, vat_mode text,
              account_holder text, iban text, bic text, footer text)
language sql security definer set search_path=public stable as $$
  select i.invoice_no, i.recipient_name, i.recipient_address, i.issue_date, i.service_date, i.due_date,
         i.items, i.vat_rate, i.net_cents, i.vat_cents, i.total_cents, i.note, i.status,
         s.sender_name, s.sender_address, s.sender_email, s.tax_number, s.vat_mode,
         coalesce(nullif(s.account_holder,''), s.sender_name), s.iban, s.bic, s.footer
  from public.dom_invoices i join public.dom_invoice_settings s on s.owner_id = i.owner_id
  where i.token = p_token;
$$;
grant execute on function public.get_public_invoice(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
