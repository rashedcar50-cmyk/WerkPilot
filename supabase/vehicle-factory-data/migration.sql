-- WerkPilot 1.76.0: Werksdaten aus partslink24 (Produktionsdatum, Version, Motor, Getriebe, Ausstattungsliste).
-- Sicher wiederholbar. Rückgängig: alter table public.vehicles drop column if exists factory_data;
alter table public.vehicles add column if not exists factory_data jsonb;
