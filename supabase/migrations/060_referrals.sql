-- „Dominas werben Dominas“ (übernommen von agentur-herzblutmadls.com, Wunsch 15.12.)
-- Jede Domina hat einen Empfehlungslink (?ref=CODE). Wer sich darüber neu anmeldet, wird ihr zugeordnet.
create table if not exists public.dom_referral_codes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
  created_at timestamptz not null default now()
);
create table if not exists public.dom_referrals (
  referred_id uuid primary key references public.profiles(id) on delete cascade,
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  bonus_paid_at timestamptz,
  constraint dom_referrals_nicht_selbst check (referred_id <> referrer_id)
);
create index if not exists dom_referrals_referrer on public.dom_referrals(referrer_id);
alter table public.dom_referral_codes enable row level security;
alter table public.dom_referrals enable row level security;
drop policy if exists "own referral code" on public.dom_referral_codes;
create policy "own referral code" on public.dom_referral_codes for select to authenticated using (user_id = auth.uid());
drop policy if exists "own referrals" on public.dom_referrals;
create policy "own referrals" on public.dom_referrals for select to authenticated using (referrer_id = auth.uid() or referred_id = auth.uid());

-- Eigenen Code holen (wird beim ersten Mal angelegt), nur für Dominas
create or replace function public.my_referral_code()
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.cashbook_is_dom() then return null; end if;
  insert into public.dom_referral_codes (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  select code into c from public.dom_referral_codes where user_id = auth.uid();
  return c;
end $$;
grant execute on function public.my_referral_code() to authenticated;

-- Neu angemeldetes Konto einem Code zuordnen (nur in den ersten 30 Tagen, nur einmal, nicht sich selbst)
create or replace function public.claim_referral(p_code text)
returns boolean language plpgsql security definer set search_path = public as $$
declare r uuid; neu timestamptz;
begin
  if auth.uid() is null or coalesce(p_code, '') = '' then return false; end if;
  select user_id into r from public.dom_referral_codes where code = lower(trim(p_code));
  if r is null or r = auth.uid() then return false; end if;
  select created_at into neu from auth.users where id = auth.uid();
  if neu is null or neu < now() - interval '30 days' then return false; end if;
  if not exists (select 1 from public.profiles where id = auth.uid()) then return false; end if;
  insert into public.dom_referrals (referred_id, referrer_id) values (auth.uid(), r) on conflict do nothing;
  return found;
end $$;
grant execute on function public.claim_referral(text) to authenticated;

-- Liste der Geworbenen für die werbende Domina
create or replace function public.my_referrals()
returns table (display_name text, role text, created_at timestamptz, bonus_paid_at timestamptz)
language sql security definer set search_path = public stable as $$
  select p.display_name, p.role::text, r.created_at, r.bonus_paid_at
    from public.dom_referrals r join public.profiles p on p.id = r.referred_id
   where r.referrer_id = auth.uid() order by r.created_at desc;
$$;
grant execute on function public.my_referrals() to authenticated;

-- Für Plattform-Admins: alle Empfehlungen, Bonus als ausgezahlt markieren
create or replace function public.admin_referrals()
returns table (referred_id uuid, referred_name text, referred_role text, referrer_name text, created_at timestamptz, bonus_paid_at timestamptz)
language sql security definer set search_path = public stable as $$
  select r.referred_id, a.display_name, a.role::text, b.display_name, r.created_at, r.bonus_paid_at
    from public.dom_referrals r join public.profiles a on a.id = r.referred_id join public.profiles b on b.id = r.referrer_id
   where exists (select 1 from public.platform_admins x where x.user_id = auth.uid())
   order by r.created_at desc limit 300;
$$;
grant execute on function public.admin_referrals() to authenticated;
create or replace function public.admin_mark_referral_bonus(p_referred uuid)
returns void language sql security definer set search_path = public as $$
  update public.dom_referrals set bonus_paid_at = now()
   where referred_id = p_referred and exists (select 1 from public.platform_admins x where x.user_id = auth.uid());
$$;
grant execute on function public.admin_mark_referral_bonus(uuid) to authenticated;
