-- Partner-Shops für Fetisch-Kleidung: gegenseitige Werbung mit Rabattcode und/oder Provisions-Link.
-- Nur Plattform-Admins pflegen die Einträge. Besucher sehen über get_partner_shops() nur die öffentlichen Felder.
-- Klicks auf "Zum Shop" laufen über track_partner_shop_click() und werden pro Shop gezählt.

create table if not exists public.partner_shops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  name text not null check (char_length(name) between 1 and 120),
  tagline text not null default '' check (char_length(tagline) <= 200),
  description text not null default '' check (char_length(description) <= 3000),
  categories text[] not null default '{}',
  image_urls text[] not null default '{}' check (cardinality(image_urls) <= 8),
  shop_url text not null check (shop_url ~* '^https://'),
  affiliate_url text check (affiliate_url is null or affiliate_url ~* '^https://'),
  discount_code text check (discount_code is null or char_length(discount_code) <= 60),
  discount_text text not null default '' check (char_length(discount_text) <= 200),
  instagram_url text check (instagram_url is null or instagram_url ~* '^https://'),
  commission_note text not null default '' check (char_length(commission_note) <= 500),
  contact_note text not null default '' check (char_length(contact_note) <= 1000),
  backlink_status text not null default 'offen' check (backlink_status in ('offen','angefragt','eingebaut','instagram','beides')),
  is_active boolean not null default true,
  sort_order int not null default 100,
  click_count bigint not null default 0,
  last_click_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.partner_shops enable row level security;

drop policy if exists "partner shops admin all" on public.partner_shops;
create policy "partner shops admin all" on public.partner_shops for all to authenticated
  using (public.is_platform_admin(auth.uid()))
  with check (public.is_platform_admin(auth.uid()));

grant select, insert, update, delete on public.partner_shops to authenticated;

create or replace function public.get_partner_shops()
returns table(id uuid, slug text, name text, tagline text, description text, categories text[], image_urls text[],
              instagram_url text, discount_code text, discount_text text)
language sql security definer set search_path=public stable as $$
  select s.id, s.slug, s.name, s.tagline, s.description, s.categories, s.image_urls,
         s.instagram_url, s.discount_code, s.discount_text
  from public.partner_shops s
  where s.is_active
  order by s.sort_order, s.name;
$$;
grant execute on function public.get_partner_shops() to anon, authenticated;

-- Zählt einen Klick und gibt das Ziel zurück (Provisions-Link hat Vorrang vor normalem Shop-Link).
create or replace function public.track_partner_shop_click(p_slug text)
returns text
language plpgsql security definer set search_path=public as $$
declare v_url text;
begin
  update public.partner_shops
     set click_count = click_count + 1, last_click_at = now()
   where slug = lower(p_slug) and is_active
  returning coalesce(nullif(affiliate_url,''), shop_url) into v_url;
  return v_url;
end $$;
grant execute on function public.track_partner_shop_click(text) to anon, authenticated;

notify pgrst, 'reload schema';
