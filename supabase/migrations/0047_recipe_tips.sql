-- 0047: recipe tips ("Consejos"). A list of short tips per recipe, shown in
-- their own section after the steps. Imports copy only tips that the source
-- itself gives, word for word. Translations carry them too; a translation row
-- whose tips don't line up with the recipe's falls back to the original tips.
-- Existing RLS on recipes / recipe_translations already covers these columns.
alter table recipes
  add column if not exists tips jsonb not null default '[]';
alter table recipe_translations
  add column if not exists tips jsonb not null default '[]';
