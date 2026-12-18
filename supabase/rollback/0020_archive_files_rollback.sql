-- Rollback of 0020_archive_files.sql: the policies as in 0007 (files already in archiv/ stay readable for members).
begin;

drop policy if exists "workshop members add receipts" on storage.objects;
create policy "workshop members add receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'workshop-receipts' and (storage.foldername(name))[2] in ('einkauf','ausgaben')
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

update storage.buckets
   set allowed_mime_types = array(select t from unnest(allowed_mime_types) t
                                   where t not in ('text/csv','application/json','text/html','text/plain'))
 where id = 'workshop-receipts' and allowed_mime_types is not null;

commit;
