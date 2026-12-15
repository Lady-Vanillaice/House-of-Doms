-- „Heute frei“ (übernommen von agentur-herzblutmadls.com, Wunsch 15.12.):
-- Dominas melden sich spontan frei (Studio, Online, Telefon, Hausbesuch). Gäste sehen das auf /heute-frei und in Discover.
-- Dominas mit Agentur-Haken werden zusätzlich bei der Agentur als „heute frei“ gemeldet (über /api/heute-frei).
create table if not exists public.dom_free_now (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  free_from timestamptz not null,
  free_until timestamptz not null,
  formats text[] not null default '{}',
  note text not null default '' check (char_length(note) <= 200),
  city text not null default '' check (char_length(city) <= 80),
  updated_at timestamptz not null default now(),
  constraint dom_free_now_zeit check (free_until > free_from and free_until <= free_from + interval '24 hours'),
  constraint dom_free_now_formats check (formats <@ array['studio','online','telefon','hausbesuch']::text[])
);

alter table public.dom_free_now enable row level security;

drop policy if exists "doms manage own free_now" on public.dom_free_now;
create policy "doms manage own free_now" on public.dom_free_now for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.cashbook_is_dom());

-- Öffentliche Liste: nur was jetzt oder in den nächsten 12 Stunden frei ist
create or replace function public.get_free_doms_now()
returns table (user_id uuid, display_name text, slug text, avatar_url text, free_from timestamptz, free_until timestamptz, formats text[], note text, city text)
language sql security definer set search_path = public stable as $$
  select f.user_id, coalesce(nullif(d.display_name, ''), p.display_name), case when s.is_published then s.slug end, d.avatar_url,
         f.free_from, f.free_until, f.formats, f.note, f.city
    from public.dom_free_now f
    join public.profiles p on p.id = f.user_id and p.role::text in ('dom','domina')
    left join public.profile_details d on d.user_id = f.user_id
    left join public.domina_sites s on s.owner_id = f.user_id
   where f.free_until > now() and f.free_from <= now() + interval '12 hours'
   order by f.free_from;
$$;
grant execute on function public.get_free_doms_now() to anon, authenticated;
