-- Requires 0012 and 0014. Same protection for an expense that carries an original document
-- (a received invoice): no delete, no replacing or removing the original, a void needs a dated reason.
begin;

create function public.wp_guard_expense_original() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  if old.original_invoice is not null then
    if tg_op='DELETE' then
      raise exception 'Expense has an original invoice' using errcode='42501';
    end if;
    if new.company_id is distinct from old.company_id or new.id is distinct from old.id
       or (new.original_invoice - 'edits' - 'void') is distinct from (old.original_invoice - 'edits' - 'void')
       or (old.original_invoice ? 'void' and new.original_invoice->'void' is distinct from old.original_invoice->'void') then
      raise exception 'Expense original or void record cannot be removed or replaced' using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  if new.original_invoice ? 'void' and
     (coalesce(btrim(new.original_invoice #>> '{void,reason}'),'')='' or
      coalesce(btrim(new.original_invoice #>> '{void,at}'),'')='') then
    raise exception 'A dated void reason is required';
  end if;
  return new;
end $$;

create trigger wp_guard_expense_original before update or delete on public.expenses
  for each row execute function public.wp_guard_expense_original();

commit;
