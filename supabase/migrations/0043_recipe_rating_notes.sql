-- Phase 1 (Paprika gaps): household rating + shared note on each recipe.
-- Cook history is derived from plan_entries, so no table is needed for it.
-- Existing recipes RLS (household members) already covers these columns.
alter table recipes
  add column if not exists rating smallint check (rating between 1 and 5),
  add column if not exists household_note text,
  add column if not exists household_note_at timestamptz;
