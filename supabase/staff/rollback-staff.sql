-- Rückgängig machen von migration-staff.sql. Daten (created_by/updated_by, display_name) bleiben erhalten.
do $$
declare t text;
begin
  for t in select distinct tablename from pg_policies where schemaname='public' and policyname like 'wp staff role%' loop
    execute format('drop policy if exists %I on public.%I', 'wp staff role', t);
    execute format('drop policy if exists %I on public.%I', 'wp staff role read', t);
    execute format('drop policy if exists %I on public.%I', 'wp staff role insert', t);
    execute format('drop policy if exists %I on public.%I', 'wp staff role update', t);
  end loop;
  foreach t in array array['customers','vehicles','repairs','appointments','invoices','purchases','inventory','expenses'] loop
    execute format('drop trigger if exists wp_stamp_actor on public.%I', t);
  end loop;
end $$;
drop policy if exists "wp staff role files" on storage.objects;
do $$
declare f text; src text;
begin
  foreach f in array array['public.next_document_number(text,text,integer,uuid,integer)',
                           'public.cancel_invoice(text,bigint,uuid,integer,text,jsonb)'] loop
    src := pg_get_functiondef(f::regprocedure);
    execute replace(src, 'public.wp_staff_can(p_company, ''billing'')', 'public.wp_is_member(p_company)');
  end loop;
end $$;
-- Die Hilfsfunktionen bleiben (harmlos); wp_companies_all wird bewusst NICHT wiederhergestellt.
