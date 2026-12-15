-- Preisrechner und Pakete auf der Homepage eines Member of the House.
-- Pakete: feste Angebote (z. B. „3 Sessions à 2 Std.“) mit Paketpreis und optional „statt“-Preis.
-- Preisrechner: Gäste rechnen auf /d/<slug> mit den Preisen aus den Buchungseinstellungen (ein/aus pro Seite).

alter table public.domina_sites add column if not exists price_calculator_enabled boolean not null default true;

create table if not exists public.dom_packages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  items text[] not null default '{}' check (cardinality(items) <= 10),
  price_cents integer not null check (price_cents between 100 and 10000000),
  compare_cents integer check (compare_cents is null or compare_cents between 100 and 10000000),
  validity_text text not null default '' check (char_length(validity_text) <= 80),
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dom_packages_owner_idx on public.dom_packages(owner_id, sort_order);
alter table public.dom_packages enable row level security;
drop policy if exists dom_packages_own on public.dom_packages;
create policy dom_packages_own on public.dom_packages for all to authenticated
  using (owner_id = auth.uid() and public.cashbook_is_dom())
  with check (owner_id = auth.uid() and public.cashbook_is_dom());
grant select, insert, update, delete on public.dom_packages to authenticated;

create or replace function public.get_site_packages(p_slug text)
returns table(id uuid, title text, description text, items text[], price_cents integer, compare_cents integer, validity_text text)
language sql stable security definer set search_path=public as $$
  select p.id, p.title, p.description, p.items, p.price_cents, p.compare_cents, p.validity_text
  from public.dom_packages p join public.domina_sites s on s.owner_id = p.owner_id
  where s.slug = lower(coalesce(p_slug,'')) and s.is_published and p.is_active
  order by p.sort_order, p.price_cents
  limit 20;
$$;
grant execute on function public.get_site_packages(text) to anon, authenticated;

notify pgrst, 'reload schema';
