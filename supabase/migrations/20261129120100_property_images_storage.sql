-- Public bucket for listing photos. Files are written under "<auth uid>/<file>", so each user can only
-- add, replace or remove photos in their own folder; admins can tidy any listing's photos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('property-images', 'property-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "property-images: public read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'property-images');

create policy "property-images: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'property-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "property-images: update own" on storage.objects for update to authenticated
  using (bucket_id = 'property-images' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'property-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "property-images: delete own or admin" on storage.objects for delete to authenticated
  using (
    bucket_id = 'property-images'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );
