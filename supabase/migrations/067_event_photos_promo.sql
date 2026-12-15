-- Eventfotos und Werbematerial für Members of the House.
-- Eventfotos: Members laden Bilder von Auftritten/Events hoch; nach Freigabe durch die Plattform erscheinen sie
--   in der öffentlichen Galerie /eventfotos und auf der Homepage des Members. Mit Agentur-Haken optional auch bei der Agentur.
-- Werbematerial: Members geben Fotos/Videos, die House of Doms für Werbung (Instagram usw.) nutzen darf.

create table if not exists public.event_photos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  image_url text not null check (image_url ~* '^https://'),
  caption text not null default '' check (char_length(caption) <= 200),
  event_name text not null default '' check (char_length(event_name) <= 120),
  event_date date,
  auch_agentur boolean not null default false,
  agentur_synced boolean not null default false,
  status text not null default 'pruefung' check (status in ('pruefung','frei','abgelehnt')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists event_photos_public_idx on public.event_photos(reviewed_at desc) where status = 'frei';
create index if not exists event_photos_owner_idx on public.event_photos(owner_id, created_at desc);
alter table public.event_photos enable row level security;
drop policy if exists event_photos_own on public.event_photos;
create policy event_photos_own on public.event_photos for select to authenticated using (owner_id = auth.uid() or public.is_platform_admin(auth.uid()));
drop policy if exists event_photos_own_insert on public.event_photos;
create policy event_photos_own_insert on public.event_photos for insert to authenticated
  with check (owner_id = auth.uid() and public.cashbook_is_dom() and status = 'pruefung');
drop policy if exists event_photos_own_delete on public.event_photos;
create policy event_photos_own_delete on public.event_photos for delete to authenticated using (owner_id = auth.uid() or public.is_platform_admin(auth.uid()));
grant select, insert, delete on public.event_photos to authenticated;

-- Öffentliche Galerie (optional nur für eine Homepage)
create or replace function public.get_event_photos(p_slug text default null, p_limit integer default 60)
returns table(id uuid, image_url text, caption text, event_name text, event_date date, member_name text, member_slug text)
language sql stable security definer set search_path=public as $$
  select e.id, e.image_url, e.caption, e.event_name, e.event_date, s.display_name, s.slug
  from public.event_photos e
  left join public.domina_sites s on s.owner_id = e.owner_id and s.is_published
  where e.status = 'frei' and (p_slug is null or s.slug = lower(p_slug))
  order by e.reviewed_at desc nulls last
  limit least(greatest(coalesce(p_limit, 60), 1), 200);
$$;
grant execute on function public.get_event_photos(text, integer) to anon, authenticated;

create or replace function public.admin_review_event_photo(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path=public as $$
declare v_owner uuid;
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Kein Plattform-Admin-Zugriff.'; end if;
  if p_status not in ('frei','abgelehnt','pruefung') then raise exception 'Ungültiger Status'; end if;
  update public.event_photos set status = p_status, reviewed_at = now() where id = p_id returning owner_id into v_owner;
  if v_owner is not null and p_status in ('frei','abgelehnt') then
    insert into public.notifications(recipient_id, kind, title, body, target_path)
    values (v_owner, 'system', case when p_status = 'frei' then 'Eventfoto freigegeben' else 'Eventfoto nicht freigegeben' end,
            case when p_status = 'frei' then 'Dein Foto ist jetzt in der Galerie zu sehen.' else 'Dein Foto wurde nicht in die Galerie übernommen.' end, '/eventfotos/meine');
  end if;
end $$;
grant execute on function public.admin_review_event_photo(uuid, text) to authenticated;

create table if not exists public.promo_material (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  file_url text not null check (file_url ~* '^https://'),
  kind text not null default 'bild' check (kind in ('bild','video')),
  note text not null default '' check (char_length(note) <= 500),
  credit text not null default '' check (char_length(credit) <= 120),
  consent boolean not null check (consent),
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists promo_material_owner_idx on public.promo_material(owner_id, created_at desc);
alter table public.promo_material enable row level security;
drop policy if exists promo_material_read on public.promo_material;
create policy promo_material_read on public.promo_material for select to authenticated using (owner_id = auth.uid() or public.is_platform_admin(auth.uid()));
drop policy if exists promo_material_insert on public.promo_material;
create policy promo_material_insert on public.promo_material for insert to authenticated with check (owner_id = auth.uid() and public.cashbook_is_dom() and consent);
drop policy if exists promo_material_delete on public.promo_material;
create policy promo_material_delete on public.promo_material for delete to authenticated using (owner_id = auth.uid() or public.is_platform_admin(auth.uid()));
drop policy if exists promo_material_admin_update on public.promo_material;
create policy promo_material_admin_update on public.promo_material for update to authenticated using (public.is_platform_admin(auth.uid())) with check (public.is_platform_admin(auth.uid()));
grant select, insert, delete, update on public.promo_material to authenticated;

-- Für die Admin-Ansicht: Name des Members zu jedem Werbematerial
create or replace function public.admin_promo_material()
returns table(id uuid, owner_id uuid, member_name text, file_url text, kind text, note text, credit text, used_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path=public as $$
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Kein Plattform-Admin-Zugriff.'; end if;
  return query select m.id, m.owner_id, coalesce(nullif(p.display_name,''), 'Member'), m.file_url, m.kind, m.note, m.credit, m.used_at, m.created_at
    from public.promo_material m left join public.profiles p on p.id = m.owner_id order by m.created_at desc limit 500;
end $$;
grant execute on function public.admin_promo_material() to authenticated;

create or replace function public.admin_event_photos()
returns table(id uuid, owner_id uuid, member_name text, image_url text, caption text, event_name text, event_date date, auch_agentur boolean, agentur_synced boolean, status text, created_at timestamptz)
language plpgsql stable security definer set search_path=public as $$
begin
  if not public.is_platform_admin(auth.uid()) then raise exception 'Kein Plattform-Admin-Zugriff.'; end if;
  return query select e.id, e.owner_id, coalesce(nullif(p.display_name,''), 'Member'), e.image_url, e.caption, e.event_name, e.event_date, e.auch_agentur, e.agentur_synced, e.status, e.created_at
    from public.event_photos e left join public.profiles p on p.id = e.owner_id
    order by (e.status = 'pruefung') desc, e.created_at desc limit 500;
end $$;
grant execute on function public.admin_event_photos() to authenticated;

notify pgrst, 'reload schema';
