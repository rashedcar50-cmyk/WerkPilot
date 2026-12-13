-- Keep the scan and the immutable source document as separate references.
begin;

alter table public.purchases add column original_invoice jsonb;
alter table public.expenses add column original_invoice jsonb;

-- Preserve existing image/PDF types and the private bucket's size and access rules.
update storage.buckets
   set allowed_mime_types = array_append(allowed_mime_types, 'application/xml')
 where id = 'workshop-receipts' and allowed_mime_types is not null
   and not ('application/xml' = any(allowed_mime_types));

commit;
