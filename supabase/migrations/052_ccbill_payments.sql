-- 052: Online-Zahlungen über CCBill (Hochrisiko-Zahlungsanbieter für Erwachsenen-Inhalte).
--
-- Die Plattform ist Händlerin gegenüber CCBill. Jede Zahlung bekommt einen Eintrag in
-- payment_checkouts (wer zahlt, an welche Domina, wofür, wie viel). CCBill meldet das Ergebnis
-- per Webhook; nur der Server (service_role) wendet es über payment_apply() an.
-- Die Spalte creator_id ist die Grundlage für spätere Auszahlungen an die Dominas.

-- Bestehende Tabellen: Anbieter "ccbill" zulassen.
do $$
declare r record;
begin
  for r in
    select c.conname, t.relname from pg_constraint c join pg_class t on t.oid = c.conrelid
    where t.relnamespace = 'public'::regnamespace and t.relname in ('house_subscriptions','creator_media_purchases')
      and c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%provider%'
  loop
    execute format('alter table public.%I drop constraint %I', r.relname, r.conname);
  end loop;
end $$;
alter table public.house_subscriptions add constraint house_subscriptions_provider_check
  check (provider in ('manual','stripe','ccbill'));
alter table public.creator_media_purchases add constraint creator_media_purchases_provider_check
  check (provider in ('manual','stripe','ccbill'));

create table if not exists public.payment_checkouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  creator_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('subscription','media','booking_deposit')),
  reference_id uuid not null,
  description text not null default '',
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'EUR',
  recurring_days integer,
  provider text not null default 'ccbill' check (provider in ('ccbill')),
  status text not null default 'created'
    check (status in ('created','paid','failed','refunded','chargeback','cancelled','expired')),
  provider_subscription_id text,
  provider_transaction_id text,
  failure_reason text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  updated_at timestamptz not null default now()
);
create unique index if not exists payment_checkouts_provider_sub_uq
  on public.payment_checkouts(provider, provider_subscription_id) where provider_subscription_id is not null;
create index if not exists payment_checkouts_ref_idx on public.payment_checkouts(kind, reference_id);
create index if not exists payment_checkouts_user_idx on public.payment_checkouts(user_id, created_at desc);
create index if not exists payment_checkouts_creator_idx on public.payment_checkouts(creator_id, status, paid_at desc);

alter table public.payment_checkouts enable row level security;
drop policy if exists payment_checkouts_read on public.payment_checkouts;
create policy payment_checkouts_read on public.payment_checkouts for select to authenticated
  using (user_id = auth.uid() or creator_id = auth.uid() or public.is_platform_admin(auth.uid()));

-- Protokoll aller Webhook-Meldungen (ohne Kartendaten). Schutz vor doppelter Verarbeitung.
create table if not exists public.payment_events (
  id bigserial primary key,
  provider text not null default 'ccbill',
  event_type text not null,
  provider_subscription_id text,
  provider_transaction_id text,
  checkout_id uuid references public.payment_checkouts(id) on delete set null,
  amount_cents integer,
  result text not null default 'received',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists payment_events_tx_uq
  on public.payment_events(provider, event_type, provider_transaction_id) where provider_transaction_id is not null;
create index if not exists payment_events_checkout_idx on public.payment_events(checkout_id, created_at desc);

alter table public.payment_events enable row level security;
drop policy if exists payment_events_admin_read on public.payment_events;
create policy payment_events_admin_read on public.payment_events for select to authenticated
  using (public.is_platform_admin(auth.uid()));

-- Wendet ein Zahlungsereignis an. Nur für den Server (service_role).
-- p_event: sale_success | sale_failure | renewal_success | renewal_failure | cancellation | expiration | refund | chargeback
create or replace function public.payment_apply(
  p_checkout_id uuid,
  p_event text,
  p_subscription_id text default null,
  p_transaction_id text default null,
  p_next_renewal timestamptz default null,
  p_reason text default null
) returns text language plpgsql security definer set search_path = public as $$
declare
  c public.payment_checkouts;
  b public.slot_bookings;
  v_house uuid;
  v_title text;
  v_when text;
begin
  select * into c from public.payment_checkouts where id = p_checkout_id for update;
  if not found then return 'unknown_checkout'; end if;

  if p_event = 'sale_success' then
    if c.status = 'paid' then return 'duplicate'; end if;
    update public.payment_checkouts set status = 'paid', paid_at = now(), updated_at = now(), failure_reason = null,
      provider_subscription_id = coalesce(p_subscription_id, provider_subscription_id),
      provider_transaction_id = coalesce(p_transaction_id, provider_transaction_id)
    where id = c.id;

    if c.kind = 'subscription' then
      update public.house_subscriptions set status = 'active', provider = 'ccbill',
        provider_subscription_id = p_subscription_id, provider_customer_id = null,
        current_period_start = now(),
        current_period_end = case when c.recurring_days is null then null
                                  else coalesce(p_next_renewal, now() + make_interval(days => c.recurring_days)) end,
        cancel_at_period_end = false, cancelled_at = null, updated_at = now()
      where id = c.reference_id
      returning house_id into v_house;
      insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
      values (c.user_id, v_house, 'system', 'Abo aktiv', 'Deine Zahlung ist eingegangen. ' || c.description, '/abonnements');
      if c.creator_id is not null then
        insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
        values (c.creator_id, v_house, 'system', 'Neues bezahltes Abo', c.description, '/abonnements/abonnenten');
      end if;

    elsif c.kind = 'media' then
      update public.creator_media_purchases set status = 'paid', provider = 'ccbill',
        provider_payment_id = coalesce(p_transaction_id, p_subscription_id), paid_at = now()
      where id = c.reference_id;
      insert into public.notifications(recipient_id, kind, title, body, target_path)
      values (c.user_id, 'system', 'Kauf freigeschaltet', c.description, '/store');
      if c.creator_id is not null then
        insert into public.notifications(recipient_id, kind, title, body, target_path)
        values (c.creator_id, 'system', 'Inhalt verkauft', c.description, '/store');
      end if;

    elsif c.kind = 'booking_deposit' then
      select * into b from public.slot_bookings where id = c.reference_id for update;
      if found then
        b.deposit_status := 'paid';
        b.deposit_exemption_reason := null;
        b.deposit_paid_at := (now() at time zone 'Europe/Berlin')::date;
        b.deposit_method := 'Online (CCBill)';
        if b.status in ('waiting_deposit','requested') then
          b.status := 'confirmed'; b.hold_until := null; b.confirmed_at := now();
          v_title := 'Anzahlung erhalten – Termin bestätigt';
        else
          v_title := 'Anzahlung erhalten';
        end if;
        b.fully_paid := coalesce(b.price_cents,0) <= b.deposit_cents + b.rest_paid_cents;
        update public.slot_bookings set deposit_status = b.deposit_status, deposit_exemption_reason = null,
          deposit_paid_at = b.deposit_paid_at, deposit_method = b.deposit_method, status = b.status,
          hold_until = b.hold_until, confirmed_at = b.confirmed_at, fully_paid = b.fully_paid,
          payment_provider = 'ccbill', payment_reference = coalesce(p_transaction_id, p_subscription_id), updated_at = now()
        where id = b.id;
        v_when := coalesce(to_char(b.event_date,'DD.MM.YYYY'),'') || coalesce(' · ' || to_char(b.starts_at,'HH24:MI') || ' Uhr','');
        insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
        values (c.user_id, b.house_id, 'session', v_title, v_when, '/kalender');
        if b.creator_id is not null then
          insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
          values (b.creator_id, b.house_id, 'session', 'Anzahlung online bezahlt',
            v_when || ' · ' || public.booking_fmt_eur(b.deposit_cents) || ' €', '/kalender/buchungen');
        end if;
      end if;
    end if;
    return 'applied';

  elsif p_event = 'sale_failure' then
    if c.status = 'created' then
      update public.payment_checkouts set status = 'failed', failure_reason = left(p_reason, 300), updated_at = now() where id = c.id;
    end if;
    return 'applied';

  elsif p_event = 'renewal_success' then
    if c.kind = 'subscription' then
      update public.house_subscriptions s set status = 'active',
        current_period_start = now(),
        current_period_end = coalesce(p_next_renewal,
          greatest(coalesce(s.current_period_end, now()), now()) + make_interval(days => coalesce(c.recurring_days, 30))),
        updated_at = now()
      where s.id = c.reference_id;
      update public.payment_checkouts set provider_transaction_id = coalesce(p_transaction_id, provider_transaction_id), updated_at = now()
      where id = c.id;
    end if;
    return 'applied';

  elsif p_event = 'renewal_failure' then
    if c.kind = 'subscription' then
      update public.house_subscriptions set status = 'past_due', updated_at = now()
      where id = c.reference_id and status in ('active','trialing');
      insert into public.notifications(recipient_id, kind, title, body, target_path)
      values (c.user_id, 'system', 'Abo-Verlängerung fehlgeschlagen', 'Bitte prüfe deine Zahlungsdaten. ' || c.description, '/abonnements');
    end if;
    return 'applied';

  elsif p_event = 'cancellation' then
    if c.kind = 'subscription' then
      update public.house_subscriptions set cancel_at_period_end = true, cancelled_at = coalesce(cancelled_at, now()), updated_at = now()
      where id = c.reference_id;
    end if;
    return 'applied';

  elsif p_event = 'expiration' then
    -- Einmalzahlungen laufen bei CCBill formal auch ab; das ändert am Kauf nichts.
    if c.kind = 'subscription' then
      update public.house_subscriptions set status = 'expired', updated_at = now()
      where id = c.reference_id and status in ('active','trialing','past_due','paused');
      update public.payment_checkouts set status = 'expired', updated_at = now() where id = c.id and status = 'paid';
    end if;
    return 'applied';

  elsif p_event in ('refund','chargeback') then
    update public.payment_checkouts set status = case when p_event = 'refund' then 'refunded' else 'chargeback' end,
      failure_reason = left(p_reason, 300), updated_at = now()
    where id = c.id;
    if c.kind = 'subscription' then
      update public.house_subscriptions set status = 'cancelled', cancelled_at = coalesce(cancelled_at, now()), updated_at = now()
      where id = c.reference_id;
    elsif c.kind = 'media' then
      update public.creator_media_purchases set status = 'refunded' where id = c.reference_id;
    elsif c.kind = 'booking_deposit' then
      update public.slot_bookings set deposit_status = 'open', deposit_paid_at = null, deposit_method = null,
        fully_paid = false, updated_at = now()
      where id = c.reference_id and deposit_status = 'paid';
    end if;
    if c.creator_id is not null then
      insert into public.notifications(recipient_id, kind, title, body, target_path)
      values (c.creator_id, 'system',
        case when p_event = 'refund' then 'Zahlung erstattet' else 'Rückbuchung (Chargeback)' end,
        c.description || ' · ' || to_char(c.amount_cents / 100.0, 'FM999990.00') || ' €', null);
    end if;
    return 'applied';
  end if;

  return 'ignored';
end $$;

revoke all on function public.payment_apply(uuid,text,text,text,timestamptz,text) from public, anon, authenticated;
grant execute on function public.payment_apply(uuid,text,text,text,timestamptz,text) to service_role;
