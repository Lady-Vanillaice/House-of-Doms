-- Neuigkeiten-Feed für Members of the House.
-- Plattform-Admins schreiben Beiträge, Members (Rolle dom/domina/switch) lesen sie unter /neuigkeiten.
-- Gelesen-Markierung pro Person. auch_agentur = Beitrag wird zusätzlich bei der Agentur gezeigt
-- (nur für Members mit Agentur-Haken, Abgleich über /api/neuigkeiten/agentur).

create table if not exists public.platform_news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 150),
  body text not null default '' check (char_length(body) <= 5000),
  image_urls text[] not null default '{}' check (cardinality(image_urls) <= 6),
  link_url text check (link_url is null or link_url ~* '^(https://|/)'),
  link_label text not null default '' check (char_length(link_label) <= 60),
  is_published boolean not null default false,
  publish_at timestamptz not null default now(),
  pinned boolean not null default false,
  auch_agentur boolean not null default false,
  agentur_titel text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.platform_news enable row level security;
drop policy if exists "platform news admin all" on public.platform_news;
create policy "platform news admin all" on public.platform_news for all to authenticated
  using (public.is_platform_admin(auth.uid()))
  with check (public.is_platform_admin(auth.uid()));
grant select, insert, update, delete on public.platform_news to authenticated;

create table if not exists public.platform_news_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  news_id uuid not null references public.platform_news(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, news_id)
);
alter table public.platform_news_reads enable row level security;
drop policy if exists "platform news reads own" on public.platform_news_reads;
create policy "platform news reads own" on public.platform_news_reads for select to authenticated
  using (user_id = auth.uid());

create or replace function public.get_platform_news()
returns table(id uuid, title text, body text, image_urls text[], link_url text, link_label text,
              publish_at timestamptz, pinned boolean, is_read boolean)
language sql security definer set search_path=public stable as $$
  select n.id, n.title, n.body, n.image_urls, n.link_url, n.link_label, n.publish_at, n.pinned,
         exists(select 1 from public.platform_news_reads r where r.news_id = n.id and r.user_id = auth.uid())
  from public.platform_news n
  where auth.uid() is not null and n.is_published and n.publish_at <= now()
  order by n.pinned desc, n.publish_at desc
  limit 100;
$$;
grant execute on function public.get_platform_news() to authenticated;

create or replace function public.platform_news_unread_count()
returns int
language sql security definer set search_path=public stable as $$
  select count(*)::int from public.platform_news n
  where auth.uid() is not null and n.is_published and n.publish_at <= now()
    and not exists(select 1 from public.platform_news_reads r where r.news_id = n.id and r.user_id = auth.uid());
$$;
grant execute on function public.platform_news_unread_count() to authenticated;

-- Markiert einen Beitrag (oder ohne Angabe alle sichtbaren) als gelesen.
create or replace function public.mark_platform_news_read(p_id uuid default null)
returns void
language sql security definer set search_path=public as $$
  insert into public.platform_news_reads(user_id, news_id)
  select auth.uid(), n.id from public.platform_news n
  where auth.uid() is not null and n.is_published and n.publish_at <= now()
    and (p_id is null or n.id = p_id)
  on conflict do nothing;
$$;
grant execute on function public.mark_platform_news_read(uuid) to authenticated;

notify pgrst, 'reload schema';
