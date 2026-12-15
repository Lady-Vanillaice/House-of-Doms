-- House of Doms: Telefon- und Video-Hotline (ähnlich Yootalk), pro Domina einstellbar.
--
-- Ablauf:
--   * Kund:innen haben ein Guthaben (wallets). Aufladen läuft vorerst manuell über die
--     Plattform-Admins (admin_credit_wallet), bis ein Zahlungsanbieter angebunden ist.
--   * Jede Domina stellt in /telefon ein: Telefon ja/nein, Video ja/nein, Minutenpreise,
--     Trinkgeld ja/nein und optional ihre eigene 0900-Nummer (wird nur angezeigt).
--   * Abrechnung pro angefangener Minute. Während des Gesprächs ruft der Browser alle
--     paar Sekunden call_tick() auf; dort wird die nächste Minute abgebucht. Reicht das
--     Guthaben nicht mehr, wird das Gespräch beendet.
--   * Provision der Plattform: 30 % auf Minuten, 10 % auf Trinkgeld (platform_call_fees).
--   * Der Rest landet als Verdienst bei der Domina (creator_call_earnings) und kann
--     als Auszahlung angefordert werden (creator_payout_requests).
--   * Ton und Bild laufen direkt zwischen den Browsern (WebRTC). Die Plattform vermittelt
--     nur den Verbindungsaufbau über Supabase Realtime.

-- Hilfsfunktionen (identisch mit 041/042, Datei war vorher 043_call_hotline.sql), damit die Migration einzeln läuft.
create or replace function public.is_platform_admin(p_user uuid default auth.uid())
returns boolean language sql security definer set search_path=public stable as $$
  select exists(select 1 from public.platform_admins where user_id=p_user);
$$;
grant execute on function public.is_platform_admin(uuid) to authenticated;

create or replace function public.is_creator_user(p_user uuid default auth.uid())
returns boolean language sql security definer set search_path=public stable as $$
  select exists(select 1 from public.profiles where id=p_user and role::text in ('dom','domina','switch'));
$$;
grant execute on function public.is_creator_user(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Provision der Plattform (eine Zeile)
-- ---------------------------------------------------------------------------
create table if not exists public.platform_call_fees (
  id boolean primary key default true check (id),
  call_fee_percent numeric(5,2) not null default 30 check (call_fee_percent between 0 and 100),
  tip_fee_percent numeric(5,2) not null default 10 check (tip_fee_percent between 0 and 100),
  updated_at timestamptz not null default now()
);
insert into public.platform_call_fees(id) values (true) on conflict (id) do nothing;
alter table public.platform_call_fees enable row level security;
drop policy if exists "everyone reads call fees" on public.platform_call_fees;
create policy "everyone reads call fees" on public.platform_call_fees for select using (true);
drop policy if exists "admins change call fees" on public.platform_call_fees;
create policy "admins change call fees" on public.platform_call_fees for update to authenticated
  using (public.is_platform_admin(auth.uid())) with check (public.is_platform_admin(auth.uid()));
grant select on public.platform_call_fees to anon, authenticated;
grant update on public.platform_call_fees to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Einstellungen pro Domina
-- ---------------------------------------------------------------------------
create table if not exists public.domina_call_settings (
  creator_id uuid primary key references public.profiles(id) on delete cascade,
  phone_enabled boolean not null default false,
  video_enabled boolean not null default false,
  phone_price_cents integer not null default 199 check (phone_price_cents between 50 and 2000),
  video_price_cents integer not null default 299 check (video_price_cents between 50 and 2000),
  -- So viele Minuten muss das Guthaben mindestens decken, damit ein Anruf startet.
  min_balance_minutes integer not null default 3 check (min_balance_minutes between 1 and 60),
  tips_enabled boolean not null default true,
  -- „Jetzt erreichbar“-Schalter. Zusätzlich muss /telefon offen sein (last_seen_at).
  is_available boolean not null default false,
  last_seen_at timestamptz,
  availability_note text not null default '',
  -- Eigene 0900-Nummer der Domina (läuft nicht über die Plattform, wird nur angezeigt).
  premium_number text,
  premium_number_price text not null default '',
  updated_at timestamptz not null default now(),
  constraint premium_number_format check (premium_number is null or premium_number ~ '^[0-9 +/()-]{6,25}$'),
  constraint premium_number_needs_price check (premium_number is null or length(trim(premium_number_price)) > 0)
);
alter table public.domina_call_settings enable row level security;
drop policy if exists "owner manages call settings" on public.domina_call_settings;
create policy "owner manages call settings" on public.domina_call_settings for all to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid() and public.is_creator_user(auth.uid()));
grant select, insert, update on public.domina_call_settings to authenticated;

-- Domina meldet sich alle ~60 s von /telefon aus (für „online“).
create or replace function public.call_presence_ping()
returns void language sql security definer set search_path=public as $$
  update public.domina_call_settings set last_seen_at = now() where creator_id = auth.uid();
$$;
grant execute on function public.call_presence_ping() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Guthaben
-- ---------------------------------------------------------------------------
create table if not exists public.wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance_cents integer not null default 0 check (balance_cents >= 0),
  updated_at timestamptz not null default now()
);
alter table public.wallets enable row level security;
drop policy if exists "owner reads wallet" on public.wallets;
create policy "owner reads wallet" on public.wallets for select to authenticated using (user_id = auth.uid());
grant select on public.wallets to authenticated;

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_cents integer not null,
  kind text not null check (kind in ('topup','call','tip','refund','adjustment')),
  call_id uuid,
  creator_id uuid references public.profiles(id) on delete set null,
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists wallet_transactions_user_idx on public.wallet_transactions(user_id, created_at desc);
alter table public.wallet_transactions enable row level security;
drop policy if exists "owner reads wallet transactions" on public.wallet_transactions;
create policy "owner reads wallet transactions" on public.wallet_transactions for select to authenticated using (user_id = auth.uid());
grant select on public.wallet_transactions to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Gespräche
-- ---------------------------------------------------------------------------
create table if not exists public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid not null references public.profiles(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('phone','video')),
  status text not null default 'ringing' check (status in ('ringing','active','ended','declined','missed','cancelled')),
  price_per_minute_cents integer not null,
  fee_percent numeric(5,2) not null,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  last_heartbeat_at timestamptz,
  caller_heartbeat_at timestamptz,
  creator_heartbeat_at timestamptz,
  ended_at timestamptz,
  end_reason text,
  billed_minutes integer not null default 0,
  billed_cents integer not null default 0,
  tip_cents integer not null default 0
);
create index if not exists call_sessions_creator_idx on public.call_sessions(creator_id, created_at desc);
create index if not exists call_sessions_caller_idx on public.call_sessions(caller_id, created_at desc);
-- Falls die Tabelle aus einem früheren Stand schon existiert.
alter table public.call_sessions add column if not exists caller_heartbeat_at timestamptz;
alter table public.call_sessions add column if not exists creator_heartbeat_at timestamptz;
-- Pro Domina und pro anrufender Person höchstens ein offenes Gespräch (schützt vor parallelen Starts).
create unique index if not exists call_sessions_one_open_per_creator on public.call_sessions(creator_id) where status in ('ringing','active');
create unique index if not exists call_sessions_one_open_per_caller on public.call_sessions(caller_id) where status in ('ringing','active');
alter table public.call_sessions enable row level security;
drop policy if exists "participants read calls" on public.call_sessions;
create policy "participants read calls" on public.call_sessions for select to authenticated
  using (caller_id = auth.uid() or creator_id = auth.uid());
grant select on public.call_sessions to authenticated;

-- Verdienst der Domina (netto nach Provision), pro Gespräch bzw. Trinkgeld eine Zeile.
create table if not exists public.creator_call_earnings (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  call_id uuid references public.call_sessions(id) on delete set null,
  kind text not null check (kind in ('call','tip')),
  gross_cents integer not null default 0,
  fee_cents integer not null default 0,
  net_cents integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists creator_call_earnings_call_once on public.creator_call_earnings(call_id) where kind = 'call';
create index if not exists creator_call_earnings_creator_idx on public.creator_call_earnings(creator_id, created_at desc);
alter table public.creator_call_earnings enable row level security;
drop policy if exists "creator reads own earnings" on public.creator_call_earnings;
create policy "creator reads own earnings" on public.creator_call_earnings for select to authenticated using (creator_id = auth.uid());
grant select on public.creator_call_earnings to authenticated;

create table if not exists public.creator_payout_requests (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  payout_details text not null default '',
  status text not null default 'requested' check (status in ('requested','paid','rejected')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
alter table public.creator_payout_requests enable row level security;
drop policy if exists "creator reads own payouts" on public.creator_payout_requests;
create policy "creator reads own payouts" on public.creator_payout_requests for select to authenticated using (creator_id = auth.uid());
grant select on public.creator_payout_requests to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Interne Abrechnung
-- ---------------------------------------------------------------------------

-- Bucht für ein laufendes Gespräch so viele Minuten ab, wie bis jetzt angefangen sind.
-- Gibt false zurück, wenn das Guthaben nicht mehr reicht (Gespräch wird dann beendet).
create or replace function public._bill_call(p_call uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare
  c public.call_sessions;
  v_due integer; v_missing integer; v_affordable integer; v_balance integer; v_charge integer;
  v_gross integer; v_fee integer;
begin
  select * into c from public.call_sessions where id = p_call for update;
  if not found or c.status <> 'active' or c.answered_at is null then return false; end if;

  v_due := greatest(1, ceil(extract(epoch from (now() - c.answered_at)) / 60.0)::integer);
  v_missing := v_due - c.billed_minutes;
  if v_missing <= 0 then return true; end if;

  select balance_cents into v_balance from public.wallets where user_id = c.caller_id for update;
  v_balance := coalesce(v_balance, 0);
  v_affordable := least(v_missing, v_balance / c.price_per_minute_cents);

  if v_affordable > 0 then
    v_charge := v_affordable * c.price_per_minute_cents;
    update public.wallets set balance_cents = balance_cents - v_charge, updated_at = now() where user_id = c.caller_id;
    insert into public.wallet_transactions(user_id, amount_cents, kind, call_id, creator_id, note)
      values (c.caller_id, -v_charge, 'call', c.id, c.creator_id,
              case c.mode when 'video' then 'Videoanruf' else 'Telefonat' end || ' · ' || v_affordable || ' Min.');
    update public.call_sessions set billed_minutes = billed_minutes + v_affordable, billed_cents = billed_cents + v_charge
      where id = c.id;

    v_gross := c.billed_cents + v_charge;
    v_fee := round(v_gross * c.fee_percent / 100.0);
    insert into public.creator_call_earnings(creator_id, call_id, kind, gross_cents, fee_cents, net_cents)
      values (c.creator_id, c.id, 'call', v_gross, v_fee, v_gross - v_fee)
    on conflict (call_id) where kind = 'call'
      do update set gross_cents = excluded.gross_cents, fee_cents = excluded.fee_cents,
                    net_cents = excluded.net_cents, updated_at = now();
  end if;

  return v_affordable = v_missing;
end $$;
revoke all on function public._bill_call(uuid) from public, anon, authenticated;

create or replace function public._finish_call(p_call uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.call_sessions
     set status = p_status, end_reason = p_reason, ended_at = coalesce(ended_at, now())
   where id = p_call and status in ('ringing','active');
end $$;
revoke all on function public._finish_call(uuid, text, text) from public, anon, authenticated;

-- Räumt hängende Gespräche auf (Browser zu, Netz weg): klingelt > 60 s = verpasst,
-- aktiv ohne Lebenszeichen > 90 s = beendet.
create or replace function public._cleanup_stale_calls()
returns void language plpgsql security definer set search_path=public as $$
declare r record;
begin
  update public.call_sessions set status='missed', end_reason='Nicht angenommen', ended_at=now()
   where status='ringing' and created_at < now() - interval '60 seconds';
  for r in select id from public.call_sessions
            where status='active'
              and (coalesce(caller_heartbeat_at, answered_at) < now() - interval '90 seconds'
                   or coalesce(creator_heartbeat_at, answered_at) < now() - interval '90 seconds') loop
    perform public._finish_call(r.id, 'ended', 'Verbindung abgebrochen');
  end loop;
end $$;
revoke all on function public._cleanup_stale_calls() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. RPCs für die Oberfläche
-- ---------------------------------------------------------------------------

create or replace function public.get_my_wallet()
returns table(balance_cents integer)
language sql security definer set search_path=public stable as $$
  select coalesce((select w.balance_cents from public.wallets w where w.user_id = auth.uid()), 0);
$$;
grant execute on function public.get_my_wallet() to authenticated;

-- Plattform-Admin bucht Guthaben auf (bis ein Zahlungsanbieter angebunden ist).
create or replace function public.admin_credit_wallet(p_email text, p_amount_cents integer, p_note text default '')
returns integer language plpgsql security definer set search_path=public, auth as $$
declare v_user uuid; v_balance integer;
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Nur Plattform-Admins dürfen Guthaben buchen.'; end if;
  if p_amount_cents is null or p_amount_cents = 0 then raise exception 'Betrag fehlt.'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'Kein Konto mit dieser E-Mail gefunden.'; end if;
  insert into public.wallets(user_id, balance_cents) values (v_user, 0) on conflict (user_id) do nothing;
  update public.wallets set balance_cents = balance_cents + p_amount_cents, updated_at = now()
   where user_id = v_user returning balance_cents into v_balance;
  insert into public.wallet_transactions(user_id, amount_cents, kind, note, created_by)
    values (v_user, p_amount_cents, case when p_amount_cents > 0 then 'topup' else 'adjustment' end,
            coalesce(nullif(trim(p_note),''), case when p_amount_cents > 0 then 'Aufladung' else 'Korrektur' end), auth.uid());
  return v_balance;
end $$;
grant execute on function public.admin_credit_wallet(text, integer, text) to authenticated;

create or replace function public.start_call(p_creator_id uuid, p_mode text)
returns uuid language plpgsql security definer set search_path=public as $$
declare s public.domina_call_settings; v_price integer; v_balance integer; v_fee numeric; v_id uuid; v_name text;
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  if p_creator_id = auth.uid() then raise exception 'Du kannst dich nicht selbst anrufen.'; end if;
  if p_mode not in ('phone','video') then raise exception 'Unbekannte Anrufart.'; end if;
  -- Parallele Starts für dieselbe Domina nacheinander abarbeiten.
  -- Immer in derselben Reihenfolge sperren, damit sich zwei Starts nicht gegenseitig blockieren.
  perform pg_advisory_xact_lock(hashtext('call_start:' || least(p_creator_id, auth.uid())::text));
  perform pg_advisory_xact_lock(hashtext('call_start:' || greatest(p_creator_id, auth.uid())::text));
  perform public._cleanup_stale_calls();

  select * into s from public.domina_call_settings where creator_id = p_creator_id;
  if not found then raise exception 'Diese Domina bietet keine Anrufe an.'; end if;
  if p_mode = 'phone' and not s.phone_enabled then raise exception 'Diese Domina bietet keine Telefonate an.'; end if;
  if p_mode = 'video' and not s.video_enabled then raise exception 'Diese Domina bietet keine Videoanrufe an.'; end if;
  if not (s.is_available and s.last_seen_at > now() - interval '3 minutes') then
    raise exception 'Die Domina ist gerade nicht erreichbar.';
  end if;
  if exists(select 1 from public.call_sessions where creator_id = p_creator_id and status in ('ringing','active')) then
    raise exception 'Die Domina ist gerade im Gespräch. Bitte versuche es gleich noch einmal.';
  end if;
  if exists(select 1 from public.call_sessions where caller_id = auth.uid() and status in ('ringing','active')) then
    raise exception 'Du hast schon ein laufendes Gespräch.';
  end if;

  v_price := case p_mode when 'video' then s.video_price_cents else s.phone_price_cents end;
  select coalesce((select balance_cents from public.wallets where user_id = auth.uid()), 0) into v_balance;
  if v_balance < v_price * s.min_balance_minutes then
    raise exception 'Dein Guthaben reicht nicht. Mindestens % Minuten (% €) werden benötigt.',
      s.min_balance_minutes, to_char(v_price * s.min_balance_minutes / 100.0, 'FM999990.00');
  end if;

  select call_fee_percent into v_fee from public.platform_call_fees where id;
  insert into public.call_sessions(caller_id, creator_id, mode, price_per_minute_cents, fee_percent)
    values (auth.uid(), p_creator_id, p_mode, v_price, coalesce(v_fee, 30))
  returning id into v_id;

  select coalesce(display_name, 'Jemand') into v_name from public.profiles where id = auth.uid();
  insert into public.notifications(recipient_id, kind, title, body, target_path)
    values (p_creator_id, 'session',
            case p_mode when 'video' then 'Eingehender Videoanruf' else 'Eingehender Anruf' end,
            coalesce(v_name, 'Jemand') || ' ruft dich an.', '/anruf/' || v_id);
  return v_id;
end $$;
grant execute on function public.start_call(uuid, text) to authenticated;

create or replace function public.answer_call(p_call_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare c public.call_sessions;
begin
  perform public._cleanup_stale_calls();
  select * into c from public.call_sessions where id = p_call_id for update;
  if auth.uid() is null or not found or c.creator_id is distinct from auth.uid() then raise exception 'Anruf nicht gefunden.'; end if;
  if c.status <> 'ringing' then raise exception 'Der Anruf ist nicht mehr verfügbar.'; end if;
  update public.call_sessions set status = 'active', answered_at = now(), last_heartbeat_at = now(),
         caller_heartbeat_at = now(), creator_heartbeat_at = now() where id = p_call_id;
  if not public._bill_call(p_call_id) then
    perform public._finish_call(p_call_id, 'ended', 'Guthaben aufgebraucht');
    raise exception 'Das Guthaben der anrufenden Person reicht nicht mehr.';
  end if;
end $$;
grant execute on function public.answer_call(uuid) to authenticated;

-- Beenden, Ablehnen oder Abbrechen – je nach Rolle und Status.
create or replace function public.end_call(p_call_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare c public.call_sessions;
begin
  select * into c from public.call_sessions where id = p_call_id;
  if auth.uid() is null or not found or auth.uid() not in (c.caller_id, c.creator_id) then raise exception 'Anruf nicht gefunden.'; end if;
  if c.status = 'ringing' then
    if auth.uid() = c.creator_id then perform public._finish_call(p_call_id, 'declined', 'Abgelehnt');
    else perform public._finish_call(p_call_id, 'cancelled', 'Abgebrochen'); end if;
  elsif c.status = 'active' then
    perform public._bill_call(p_call_id);
    perform public._finish_call(p_call_id, 'ended',
      case when auth.uid() = c.creator_id then 'Von der Domina beendet' else 'Aufgelegt' end);
  end if;
end $$;
grant execute on function public.end_call(uuid) to authenticated;

-- Lebenszeichen + Abrechnung während des Gesprächs.
create or replace function public.call_tick(p_call_id uuid)
returns table(status text, end_reason text, seconds integer, billed_minutes integer, billed_cents integer,
              tip_cents integer, balance_cents integer, minutes_left integer)
language plpgsql security definer set search_path=public as $$
declare c public.call_sessions; v_ok boolean;
begin
  select * into c from public.call_sessions where id = p_call_id;
  if auth.uid() is null or not found or auth.uid() not in (c.caller_id, c.creator_id) then raise exception 'Anruf nicht gefunden.'; end if;
  perform public._cleanup_stale_calls();
  select * into c from public.call_sessions where id = p_call_id;
  if c.status = 'active' then
    update public.call_sessions set last_heartbeat_at = now(),
           caller_heartbeat_at = case when auth.uid() = caller_id then now() else caller_heartbeat_at end,
           creator_heartbeat_at = case when auth.uid() = creator_id then now() else creator_heartbeat_at end
     where id = p_call_id;
    v_ok := public._bill_call(p_call_id);
    if not v_ok then perform public._finish_call(p_call_id, 'ended', 'Guthaben aufgebraucht'); end if;
  end if;
  select * into c from public.call_sessions where id = p_call_id;
  return query select c.status, c.end_reason,
    case when c.answered_at is null then 0
         else extract(epoch from (coalesce(c.ended_at, now()) - c.answered_at))::integer end,
    c.billed_minutes, c.billed_cents, c.tip_cents,
    case when auth.uid() = c.caller_id then coalesce((select w.balance_cents from public.wallets w where w.user_id = c.caller_id), 0) else null end,
    case when auth.uid() = c.caller_id then coalesce((select w.balance_cents from public.wallets w where w.user_id = c.caller_id), 0) / c.price_per_minute_cents else null end;
end $$;
grant execute on function public.call_tick(uuid) to authenticated;

-- Infos für die Gesprächsseite (beide Seiten).
create or replace function public.get_call(p_call_id uuid)
returns table(id uuid, mode text, status text, my_role text, other_name text, creator_id uuid,
              price_per_minute_cents integer, tips_enabled boolean, created_at timestamptz, answered_at timestamptz)
language sql security definer set search_path=public stable as $$
  select c.id, c.mode, c.status,
    case when c.creator_id = auth.uid() then 'creator' else 'caller' end,
    coalesce(case when c.creator_id = auth.uid() then pc.display_name else pd.display_name end, 'Unbekannt'),
    c.creator_id, c.price_per_minute_cents, coalesce(s.tips_enabled, false), c.created_at, c.answered_at
  from public.call_sessions c
  left join public.profiles pc on pc.id = c.caller_id
  left join public.profiles pd on pd.id = c.creator_id
  left join public.domina_call_settings s on s.creator_id = c.creator_id
  where c.id = p_call_id and auth.uid() in (c.caller_id, c.creator_id);
$$;
grant execute on function public.get_call(uuid) to authenticated;

-- Klingelnde Anrufe für die Domina.
create or replace function public.get_my_incoming_calls()
returns table(id uuid, mode text, caller_name text, price_per_minute_cents integer, created_at timestamptz)
language plpgsql security definer set search_path=public as $$
begin
  perform public._cleanup_stale_calls();
  return query select c.id, c.mode, coalesce(p.display_name, 'Unbekannt'), c.price_per_minute_cents, c.created_at
    from public.call_sessions c left join public.profiles p on p.id = c.caller_id
   where c.creator_id = auth.uid() and c.status = 'ringing'
   order by c.created_at;
end $$;
grant execute on function public.get_my_incoming_calls() to authenticated;

-- Trinkgeld (während oder nach einem Gespräch, oder einfach so an eine Domina).
create or replace function public.send_call_tip(p_creator_id uuid, p_amount_cents integer, p_call_id uuid default null)
returns integer language plpgsql security definer set search_path=public as $$
declare v_balance integer; v_fee_pct numeric; v_fee integer; v_name text;
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  if p_creator_id = auth.uid() then raise exception 'Kein Trinkgeld an dich selbst.'; end if;
  if p_amount_cents is null or p_amount_cents < 100 then raise exception 'Mindestens 1 € Trinkgeld.'; end if;
  if not exists(select 1 from public.domina_call_settings where creator_id = p_creator_id and tips_enabled) then
    raise exception 'Diese Domina nimmt kein Trinkgeld über die Plattform an.';
  end if;
  if p_call_id is not null and not exists(
    select 1 from public.call_sessions where id = p_call_id and caller_id = auth.uid() and creator_id = p_creator_id) then
    raise exception 'Gespräch nicht gefunden.';
  end if;

  select balance_cents into v_balance from public.wallets where user_id = auth.uid() for update;
  if coalesce(v_balance, 0) < p_amount_cents then raise exception 'Dein Guthaben reicht dafür nicht.'; end if;

  update public.wallets set balance_cents = balance_cents - p_amount_cents, updated_at = now()
   where user_id = auth.uid() returning balance_cents into v_balance;
  insert into public.wallet_transactions(user_id, amount_cents, kind, call_id, creator_id, note)
    values (auth.uid(), -p_amount_cents, 'tip', p_call_id, p_creator_id, 'Trinkgeld');

  select tip_fee_percent into v_fee_pct from public.platform_call_fees where id;
  v_fee := round(p_amount_cents * coalesce(v_fee_pct, 10) / 100.0);
  insert into public.creator_call_earnings(creator_id, call_id, kind, gross_cents, fee_cents, net_cents)
    values (p_creator_id, p_call_id, 'tip', p_amount_cents, v_fee, p_amount_cents - v_fee);
  if p_call_id is not null then
    update public.call_sessions set tip_cents = tip_cents + p_amount_cents where id = p_call_id;
  end if;

  select coalesce(display_name, 'Jemand') into v_name from public.profiles where id = auth.uid();
  insert into public.notifications(recipient_id, kind, title, body, target_path)
    values (p_creator_id, 'session', 'Trinkgeld erhalten',
            coalesce(v_name, 'Jemand') || ' hat dir ' || to_char(p_amount_cents / 100.0, 'FM999990.00') || ' € Trinkgeld geschickt.', '/telefon');
  return v_balance;
end $$;
grant execute on function public.send_call_tip(uuid, integer, uuid) to authenticated;

-- Verdienstübersicht der Domina.
create or replace function public.get_my_call_earnings()
returns table(total_net_cents integer, total_gross_cents integer, total_fee_cents integer,
              paid_out_cents integer, requested_cents integer, available_cents integer,
              calls_count integer, minutes_total integer, tips_net_cents integer)
language sql security definer set search_path=public stable as $$
  with e as (
    select coalesce(sum(net_cents),0)::integer net, coalesce(sum(gross_cents),0)::integer gross,
           coalesce(sum(fee_cents),0)::integer fee,
           coalesce(sum(net_cents) filter (where kind='tip'),0)::integer tips
      from public.creator_call_earnings where creator_id = auth.uid()),
  p as (
    select coalesce(sum(amount_cents) filter (where status='paid'),0)::integer paid,
           coalesce(sum(amount_cents) filter (where status='requested'),0)::integer req
      from public.creator_payout_requests where creator_id = auth.uid()),
  c as (
    select count(*)::integer n, coalesce(sum(billed_minutes),0)::integer m
      from public.call_sessions where creator_id = auth.uid() and answered_at is not null)
  select e.net, e.gross, e.fee, p.paid, p.req, e.net - p.paid - p.req, c.n, c.m, e.tips from e, p, c;
$$;
grant execute on function public.get_my_call_earnings() to authenticated;

create or replace function public.request_call_payout(p_amount_cents integer, p_details text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_available integer; v_id uuid;
begin
  if not public.is_creator_user(auth.uid()) then raise exception 'Nur für Dominas.'; end if;
  -- Parallele Anfragen derselben Domina nacheinander abarbeiten.
  perform pg_advisory_xact_lock(hashtext('call_payout:' || auth.uid()::text));
  select available_cents into v_available from public.get_my_call_earnings();
  if p_amount_cents is null or p_amount_cents < 1000 then raise exception 'Auszahlung ab 10 €.'; end if;
  if p_amount_cents > coalesce(v_available, 0) then raise exception 'So viel Verdienst ist noch nicht verfügbar.'; end if;
  if length(trim(coalesce(p_details,''))) < 5 then raise exception 'Bitte gib an, wohin ausgezahlt werden soll (z. B. IBAN oder PayPal).'; end if;
  insert into public.creator_payout_requests(creator_id, amount_cents, payout_details)
    values (auth.uid(), p_amount_cents, trim(p_details)) returning id into v_id;
  return v_id;
end $$;
grant execute on function public.request_call_payout(integer, text) to authenticated;

-- Admin: offene Auszahlungen sehen und erledigen.
create or replace function public.admin_list_call_payouts()
returns table(id uuid, creator_name text, amount_cents integer, payout_details text, status text, created_at timestamptz)
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Forbidden'; end if;
  return query select r.id, coalesce(p.display_name,'?'), r.amount_cents, r.payout_details, r.status, r.created_at
    from public.creator_payout_requests r left join public.profiles p on p.id = r.creator_id
   order by (r.status='requested') desc, r.created_at desc limit 200;
end $$;
grant execute on function public.admin_list_call_payouts() to authenticated;

create or replace function public.admin_set_call_payout_status(p_id uuid, p_status text, p_note text default '')
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Forbidden'; end if;
  if p_status not in ('paid','rejected') then raise exception 'Ungültiger Status.'; end if;
  update public.creator_payout_requests set status = p_status, admin_note = coalesce(p_note,''), processed_at = now()
   where id = p_id and status = 'requested';
end $$;
grant execute on function public.admin_set_call_payout_status(uuid, text, text) to authenticated;

-- Öffentliche Angaben für Profil / Homepage.
create or replace function public.get_creator_call_profile(p_creator_id uuid)
returns table(
  creator_id uuid, display_name text, phone_enabled boolean, video_enabled boolean,
  phone_price_cents integer, video_price_cents integer, min_balance_minutes integer,
  tips_enabled boolean, is_online boolean, is_busy boolean, availability_note text,
  premium_number text, premium_number_price text
)
language sql security definer set search_path=public stable as $$
  select s.creator_id, coalesce(p.display_name,'Domina'), s.phone_enabled, s.video_enabled,
    s.phone_price_cents, s.video_price_cents, s.min_balance_minutes, s.tips_enabled,
    (s.is_available and s.last_seen_at > now() - interval '3 minutes'),
    exists(select 1 from public.call_sessions c where c.creator_id=s.creator_id and c.status in ('ringing','active')
           and coalesce(c.last_heartbeat_at,c.created_at) > now() - interval '90 seconds'),
    s.availability_note, s.premium_number, s.premium_number_price
  from public.domina_call_settings s
  left join public.profiles p on p.id = s.creator_id
  where s.creator_id = p_creator_id
    and (s.phone_enabled or s.video_enabled or s.premium_number is not null);
$$;

grant execute on function public.get_creator_call_profile(uuid) to anon, authenticated;

-- Funktionen sind in Postgres standardmäßig für alle ausführbar: nur angemeldete Nutzer:innen zulassen.
do $$
declare f text;
begin
  foreach f in array array[
    'call_presence_ping()','get_my_wallet()','admin_credit_wallet(text, integer, text)','start_call(uuid, text)',
    'answer_call(uuid)','end_call(uuid)','call_tick(uuid)','get_call(uuid)','get_my_incoming_calls()',
    'send_call_tip(uuid, integer, uuid)','get_my_call_earnings()','request_call_payout(integer, text)',
    'admin_list_call_payouts()','admin_set_call_payout_status(uuid, text, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
