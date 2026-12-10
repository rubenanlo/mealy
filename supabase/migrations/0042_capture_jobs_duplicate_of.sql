-- Duplicate safeguard: a finished background import that looks like a recipe
-- the household already has points here at that existing recipe, so the
-- library can ask "Keep both / keep mine". Cleared once the person decides.
alter table capture_jobs
  add column duplicate_of uuid references recipes(id) on delete set null;
