-- Neuigkeiten nur für Members of the House (Creator-Rollen) und Plattform-Admins.
-- Vorher prüften die Lese-Funktionen aus 062 nur die Anmeldung, auch Gäste-Konten (Rolle sub) konnten lesen.

create or replace function public.platform_news_reader()
returns boolean
language sql security definer set search_path=public stable as $$
  select auth.uid() is not null
     and (public.is_creator_user(auth.uid()) or public.is_platform_admin(auth.uid()));
$$;
grant execute on function public.platform_news_reader() to authenticated;

create or replace function public.get_platform_news()
returns table(id uuid, title text, body text, image_urls text[], link_url text, link_label text,
              publish_at timestamptz, pinned boolean, is_read boolean)
language sql security definer set search_path=public stable as $$
  select n.id, n.title, n.body, n.image_urls, n.link_url, n.link_label, n.publish_at, n.pinned,
         exists(select 1 from public.platform_news_reads r where r.news_id = n.id and r.user_id = auth.uid())
  from public.platform_news n
  where public.platform_news_reader() and n.is_published and n.publish_at <= now()
  order by n.pinned desc, n.publish_at desc
  limit 100;
$$;
grant execute on function public.get_platform_news() to authenticated;

create or replace function public.platform_news_unread_count()
returns int
language sql security definer set search_path=public stable as $$
  select count(*)::int from public.platform_news n
  where public.platform_news_reader() and n.is_published and n.publish_at <= now()
    and not exists(select 1 from public.platform_news_reads r where r.news_id = n.id and r.user_id = auth.uid());
$$;
grant execute on function public.platform_news_unread_count() to authenticated;

create or replace function public.mark_platform_news_read(p_id uuid default null)
returns void
language sql security definer set search_path=public as $$
  insert into public.platform_news_reads(user_id, news_id)
  select auth.uid(), n.id from public.platform_news n
  where public.platform_news_reader() and n.is_published and n.publish_at <= now()
    and (p_id is null or n.id = p_id)
  on conflict do nothing;
$$;
grant execute on function public.mark_platform_news_read(uuid) to authenticated;

notify pgrst, 'reload schema';
