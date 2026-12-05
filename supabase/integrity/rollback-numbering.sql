-- Rückgängig machen (Daten der Belege bleiben unberührt; Sicherung vorher: create table invoices_backup_20261205 as select * from public.invoices;)
drop index if exists public.invoices_company_number_uq;
drop function if exists public.cancel_invoice(text,bigint,uuid,integer,text,jsonb);
drop function if exists public.next_document_number(text,text,integer,uuid,integer);
-- Zähler und Anfragen bleiben als Nachweis stehen; zum Entfernen: drop table public.document_requests, public.document_counters;
-- Bucket der Dateikopien (nur wenn leer): delete from storage.buckets where id = 'workshop-backup-files';
