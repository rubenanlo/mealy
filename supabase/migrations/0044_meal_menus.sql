-- Menus (Paprika-style week plan ideas, board 3): a saved set of meals that
-- can be laid onto any week from its Monday. A menu is saved from a week
-- ("Save this week as a menu") and used from the Add sheet ("Menus").
-- Items mirror plan_entries, with `day` counted from the menu's Monday.

create table meal_menus (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  name text not null check (length(trim(name)) > 0),
  created_by uuid references auth.users on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index meal_menus_household on meal_menus (household_id);

create table meal_menu_items (
  id uuid primary key default gen_random_uuid(),
  menu_id uuid not null references meal_menus on delete cascade,
  day smallint not null check (day between 0 and 6),
  slot meal_slot not null,
  recipe_id uuid references recipes on delete cascade,
  custom_title text,
  person_ids uuid[] not null default '{}',
  guest_count int not null default 0 check (guest_count >= 0),
  assigned_cook cook_type not null default 'family',
  cook_part boolean not null default false,
  instructions text,
  position int not null default 0,
  -- A leftovers meal eaten from another item of the same menu.
  leftover_of uuid references meal_menu_items(id) on delete set null,
  constraint meal_menu_items_meal_present
    check (recipe_id is not null or (custom_title is not null and length(trim(custom_title)) > 0))
);

create index meal_menu_items_menu on meal_menu_items (menu_id);

alter table meal_menus enable row level security;
create policy meal_menus_all on meal_menus for all
  using (household_id in (select my_household_ids()))
  with check (household_id in (select my_household_ids()));

alter table meal_menu_items enable row level security;
create policy meal_menu_items_all on meal_menu_items for all
  using (menu_id in (select id from meal_menus where household_id in (select my_household_ids())))
  with check (menu_id in (select id from meal_menus where household_id in (select my_household_ids())));
