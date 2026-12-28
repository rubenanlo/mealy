-- Time away: dates when the whole household is away (a holiday, a trip), so
-- no meals are planned for them. Each row runs from its first meal away to
-- the first meal back home (that one is NOT away). Additive only: one new
-- table, nothing existing changes behaviour.

create table household_time_away (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  -- Optional name shown in the app ("Ski trip").
  label text,
  -- First meal away.
  start_date date not null,
  start_slot text not null check (start_slot in ('lunch', 'dinner')),
  -- First meal back home.
  back_date date not null,
  back_slot text not null check (back_slot in ('lunch', 'dinner')),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  -- Back must come after the first meal away.
  check (
    back_date > start_date
    or (back_date = start_date and start_slot = 'lunch' and back_slot = 'dinner')
  )
);

create index household_time_away_household on household_time_away (household_id, back_date);

alter table household_time_away enable row level security;
create policy household_time_away_all on household_time_away for all
  using (household_id in (select my_household_ids()))
  with check (household_id in (select my_household_ids()));
