-- Altersverifikation über Persona (KJM-anerkannt).
-- Eigene Tabelle statt Spalte in profiles: Nutzer:innen dürfen ihr Profil selbst bearbeiten,
-- den Prüfstatus aber nur der Server (Service Role) über den Persona-Webhook setzen.

create table if not exists public.age_verifications (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'persona',
  inquiry_id text not null,
  status text not null check (status in ('approved','declined','failed','pending')),
  verified_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.age_verifications enable row level security;

drop policy if exists "Eigenen Altersstatus lesen" on public.age_verifications;
create policy "Eigenen Altersstatus lesen" on public.age_verifications
  for select to authenticated using ((select auth.uid()) = user_id);

-- Keine insert/update/delete-Policies: nur die Service Role schreibt.

create or replace function public.is_age_verified(p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.age_verifications
    where user_id = p_user and status = 'approved' and verified_at is not null
  );
$$;

grant execute on function public.is_age_verified(uuid) to authenticated;
