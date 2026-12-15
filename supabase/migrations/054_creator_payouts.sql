-- 054: Auszahlungen an Dominas.
-- Jede Domina stellt selbst ein, wie oft (wöchentlich / alle zwei Wochen / monatlich) und wohin
-- sie ausgezahlt wird. Die Einnahmen kommen aus payment_checkouts (Migration 052).
-- Plattformabgabe laut Gebührenmodell: Abos 20 %, Medien 20 %, Studio-Anzahlungen 5 %.
-- Die Gebühr des Zahlungsanbieters trägt laut Gebührenmodell die Domina; sie wird bei der
-- Auszahlung abgezogen, sobald die CCBill-Konditionen feststehen.

create table if not exists public.creator_payout_settings (
  creator_id uuid primary key references public.profiles(id) on delete cascade,
  schedule text not null default 'weekly' check (schedule in ('weekly','biweekly','monthly')),
  method text not null default 'sepa' check (method in ('sepa','paypal','paxum')),
  account_holder text,
  iban text,
  bic text,
  paypal_email text,
  paxum_email text,
  min_payout_cents integer not null default 5000 check (min_payout_cents between 0 and 1000000),
  updated_at timestamptz not null default now()
);
alter table public.creator_payout_settings enable row level security;
drop policy if exists creator_payout_settings_own on public.creator_payout_settings;
create policy creator_payout_settings_own on public.creator_payout_settings for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid());
drop policy if exists creator_payout_settings_admin on public.creator_payout_settings;
create policy creator_payout_settings_admin on public.creator_payout_settings for select to authenticated
  using (public.is_platform_admin(auth.uid()));

-- Durchgeführte Auszahlungen (trägt die Plattform ein).
create table if not exists public.creator_payouts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  gross_cents integer not null default 0,
  platform_fee_cents integer not null default 0,
  provider_fee_cents integer not null default 0,
  payout_cents integer not null default 0,
  method text,
  status text not null default 'open' check (status in ('open','paid','held')),
  paid_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists creator_payouts_creator_idx on public.creator_payouts(creator_id, period_end desc);
alter table public.creator_payouts enable row level security;
drop policy if exists creator_payouts_read on public.creator_payouts;
create policy creator_payouts_read on public.creator_payouts for select to authenticated
  using (creator_id = auth.uid() or public.is_platform_admin(auth.uid()));
drop policy if exists creator_payouts_admin_write on public.creator_payouts;
create policy creator_payouts_admin_write on public.creator_payouts for all to authenticated
  using (public.is_platform_admin(auth.uid())) with check (public.is_platform_admin(auth.uid()));

create or replace function public.platform_fee_percent(p_kind text) returns numeric
language sql immutable as $$
  select case p_kind when 'subscription' then 20 when 'media' then 20 when 'booking_deposit' then 5 else 20 end::numeric
$$;

-- Online-Einnahmen der angemeldeten Domina als Buchungsliste aus den CCBill-Meldungen:
-- Verkauf und Abo-Verlängerung zählen positiv, Erstattung und Chargeback negativ.
create or replace function public.get_my_online_earnings(p_from date default null, p_to date default null)
returns table(event_id bigint, kind text, description text, occurred_at timestamptz, event_type text,
  gross_cents integer, platform_fee_cents integer, net_cents integer)
language sql stable security definer set search_path = public as $$
  with rows as (
    select e.id, c.kind, c.description, e.created_at, e.event_type,
      case when e.event_type in ('Refund','Void','Return','Chargeback') then -c.amount_cents else c.amount_cents end as gross
    from public.payment_events e
    join public.payment_checkouts c on c.id = e.checkout_id
    where c.creator_id = auth.uid()
      and e.result in ('received','applied')
      and e.event_type in ('NewSaleSuccess','RenewalSuccess','Refund','Void','Return','Chargeback')
      and (p_from is null or e.created_at >= p_from::timestamptz)
      and (p_to is null or e.created_at < (p_to + 1)::timestamptz)
  )
  select r.id, r.kind, r.description, r.created_at, r.event_type, r.gross,
    round(r.gross * public.platform_fee_percent(r.kind) / 100)::int,
    r.gross - round(r.gross * public.platform_fee_percent(r.kind) / 100)::int
  from rows r
  order by r.created_at desc
  limit 1000
$$;
grant execute on function public.get_my_online_earnings(date,date) to authenticated;
