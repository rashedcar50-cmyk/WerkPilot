-- WerkPilot | vehicle-factory-data
begin;

alter table public.vehicles add column if not exists factory_data jsonb;

commit;
