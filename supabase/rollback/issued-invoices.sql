-- Revert 0010 only. This removes write protection without changing invoice data.
begin;
drop trigger if exists wp_guard_issued_invoice on public.invoices;
drop function if exists public.wp_guard_issued_invoice();
commit;
