-- Profilbild und Bild-Uploads für Creator.
-- 1) profile_details bekommt ein Profilbild.
-- 2) Der öffentliche Speicher "domina-site-media" bekam nie Upload-Regeln. Deshalb scheiterten
--    Uploads aus Profil und Homepage-Baukasten. Jede Person darf nur in ihren eigenen Ordner
--    (erster Pfadteil = eigene User-ID) schreiben, ändern und löschen. Lesen ist öffentlich (Bucket ist public).

alter table public.profile_details add column if not exists avatar_url text;
alter table public.profile_details drop constraint if exists profile_details_avatar_url_check;
alter table public.profile_details add constraint profile_details_avatar_url_check
  check (avatar_url is null or (char_length(avatar_url) <= 1000 and avatar_url ~* '^https://'));

drop policy if exists "site media upload own folder" on storage.objects;
create policy "site media upload own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'domina-site-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "site media update own folder" on storage.objects;
create policy "site media update own folder" on storage.objects
  for update to authenticated
  using (bucket_id = 'domina-site-media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'domina-site-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "site media delete own folder" on storage.objects;
create policy "site media delete own folder" on storage.objects
  for delete to authenticated
  using (bucket_id = 'domina-site-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "site media owner reads own folder" on storage.objects;
create policy "site media owner reads own folder" on storage.objects
  for select to authenticated
  using (bucket_id = 'domina-site-media' and (storage.foldername(name))[1] = auth.uid()::text);

notify pgrst, 'reload schema';
