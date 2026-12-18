-- Tabah Werkstatt | «معلومات مهمة» / Wichtige Informationen (owner 18.12.2026)
-- Files the workshop must keep, inside the program: folder <workshop>/archiv/<section>/ in the private
-- bucket workshop-receipts (first use: original PDFs and data of the former software Henry jr).
-- Members may read and add files there; employees only with the "books" area (owner, manager, accountant).
-- Nothing else changes: receipts in einkauf/ausgaben keep their rules; no file can be overwritten or deleted.
begin;

-- Data tables (CSV/JSON) and an overview page next to PDF and XML.
update storage.buckets
   set allowed_mime_types = (select array_agg(distinct t order by t)
                               from unnest(allowed_mime_types || array['text/csv','application/json','text/html','text/plain']) t)
 where id = 'workshop-receipts' and allowed_mime_types is not null;

drop policy if exists "workshop members add receipts" on storage.objects;
create policy "workshop members add receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'workshop-receipts' and (storage.foldername(name))[2] in ('einkauf','ausgaben','archiv')
    and exists (select 1 from public.company_memberships cm
    where cm.company_id = (storage.foldername(name))[1] and cm.user_id = auth.uid() and cm.active = true));

drop policy if exists "wp staff role files" on storage.objects;
create policy "wp staff role files" on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('workshop-receipts','workshop-backup-files')
         or public.wp_staff_can((storage.foldername(name))[1],
              case when bucket_id = 'workshop-backup-files' then 'admin'
                   when (storage.foldername(name))[2] in ('ausgaben','archiv') then 'books' else 'purchase' end))
  with check (bucket_id not in ('workshop-receipts','workshop-backup-files')
         or public.wp_staff_can((storage.foldername(name))[1],
              case when bucket_id = 'workshop-backup-files' then 'admin'
                   when (storage.foldername(name))[2] in ('ausgaben','archiv') then 'books' else 'purchase' end));

commit;
