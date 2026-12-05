-- WerkPilot: Dateikopien der Cloud-Sicherung (Entwurf 05.12.2026, NICHT angewendet).
-- Privater Bucket, ein Ordner je Werkstatt: <company id>/inline/... (Bilder aus Datensätzen) und <company id>/einkauf|ausgaben/... (Belegkopien).
-- Mitglieder dürfen lesen und NEU anlegen; nichts überschreiben, nichts löschen (kein UPDATE/DELETE). Sicher wiederholbar.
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
