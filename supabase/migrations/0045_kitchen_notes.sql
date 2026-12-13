-- Kitchen Notes: AI-written cooking articles (technique guides and articles
-- written from reels the household shares), and which recipe steps use each
-- technique. Additive only: two new tables, one nullable column on recipes
-- and one on capture_jobs. Nothing existing changes behaviour.

create table articles (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  -- 'technique' = a basics guide; 'reel' = written from a shared reel.
  kind text not null check (kind in ('technique', 'reel')),
  -- Stable technique key ("searing", "pasta-water"); unique per household so
  -- tagging and new-article checks can match on it.
  slug text not null check (length(trim(slug)) > 0),
  -- The technique this article teaches (same as slug for a technique guide;
  -- for a reel article, the guide it relates to, if any). Links an article
  -- to the recipes whose steps use that technique.
  technique text,
  -- Written in all app languages at once: {"en": {title, lede, why, steps[],
  -- mistakes[], moments[]}, "es": {...}, "fr": {...}, "it": {...}}.
  content jsonb not null,
  read_minutes smallint not null default 3,
  -- Reel articles only: where it came from, who made it, and the verbatim
  -- capture (caption / transcript / on-screen text), kept word for word.
  source_url text,
  source_author text,
  source_verbatim jsonb,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (household_id, slug)
);

create index articles_household on articles (household_id, created_at desc);

create table recipe_techniques (
  recipe_id uuid not null references recipes on delete cascade,
  article_id uuid not null references articles on delete cascade,
  -- 0-based index into recipes.steps.
  step_index smallint not null check (step_index >= 0),
  household_id uuid not null references households on delete cascade,
  primary key (recipe_id, article_id, step_index)
);

create index recipe_techniques_article on recipe_techniques (article_id);
create index recipe_techniques_household on recipe_techniques (household_id);

-- When the worker last read this recipe's steps for techniques (null = never).
alter table recipes add column techniques_tagged_at timestamptz;

-- A shared reel that teaches a technique becomes an article, not a recipe.
alter table capture_jobs add column article_id uuid references articles on delete set null;

alter table articles enable row level security;
create policy articles_all on articles for all
  using (household_id in (select my_household_ids()))
  with check (household_id in (select my_household_ids()));

alter table recipe_techniques enable row level security;
create policy recipe_techniques_all on recipe_techniques for all
  using (household_id in (select my_household_ids()))
  with check (household_id in (select my_household_ids()));
