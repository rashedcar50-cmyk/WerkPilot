-- WerkPilot: receipts (photos/PDF of purchase invoices and expenses) of each workshop (owner 03.12.2026).
-- Private bucket, one folder per workshop: <company id>/einkauf/... and <company id>/ausgaben/...
-- Only active members of that workshop can read or add; nobody can overwrite or delete through the app
-- (receipts are kept, GoBD). Safe to run again.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workshop-receipts', 'workshop-receipts', false, 10485760,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "workshop members read receipts" on storage.objects;
create policy "workshop members read receipts" on storage.objects for select to authenticated
  using (bucket_id = 'workshop-receipts' and exists (select 1 from public.company_memberships cm
    where cm.company_id = (storage.foldername(name))[1] and cm.user_id = auth.uid() and cm.active = true));

drop policy if exists "workshop members add receipts" on storage.objects;
create policy "workshop members add receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'workshop-receipts' and (storage.foldername(name))[2] in ('einkauf','ausgaben')
    and exists (select 1 from public.company_memberships cm
    where cm.company_id = (storage.foldername(name))[1] and cm.user_id = auth.uid() and cm.active = true));

-- The old public bucket accepted uploads from anyone, also without login. The app no longer uses it.
drop policy if exists "Allow purchase receipt uploads 1d9d4ef_0" on storage.objects;
