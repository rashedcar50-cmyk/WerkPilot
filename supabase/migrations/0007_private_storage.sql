-- WerkPilot | workshop-receipts, integrity backup files and accountant access
begin;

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


insert into storage.buckets (id, name, public, file_size_limit)
values ('workshop-backup-files', 'workshop-backup-files', false, 15728640)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "workshop members read backup files" on storage.objects;
create policy "workshop members read backup files" on storage.objects for select to authenticated
  using (bucket_id = 'workshop-backup-files' and exists (select 1 from public.company_memberships cm
    where cm.company_id = (storage.foldername(name))[1] and cm.user_id = auth.uid() and cm.active = true));

drop policy if exists "workshop members add backup files" on storage.objects;
create policy "workshop members add backup files" on storage.objects for insert to authenticated
  with check (bucket_id = 'workshop-backup-files' and (storage.foldername(name))[2] in ('inline','einkauf','ausgaben')
    and exists (select 1 from public.company_memberships cm
    where cm.company_id = (storage.foldername(name))[1] and cm.user_id = auth.uid() and cm.active = true));

drop policy if exists "wp staff role files" on storage.objects;
create policy "wp staff role files" on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('workshop-receipts','workshop-backup-files')
         or public.wp_staff_can((storage.foldername(name))[1],
              case when bucket_id = 'workshop-backup-files' then 'admin'
                   when (storage.foldername(name))[2] = 'ausgaben' then 'books' else 'purchase' end))
  with check (bucket_id not in ('workshop-receipts','workshop-backup-files')
         or public.wp_staff_can((storage.foldername(name))[1],
              case when bucket_id = 'workshop-backup-files' then 'admin'
                   when (storage.foldername(name))[2] = 'ausgaben' then 'books' else 'purchase' end));

commit;
