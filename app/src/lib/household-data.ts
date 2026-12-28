import { QueryClient, useQuery } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';

import type { RecipeListItem } from '@/components/recipe-cards';
import { supabase } from '@/lib/supabase';
import type { MealSlot } from '@/lib/plan';
import type { TimeAway } from '@/lib/time-away';

/**
 * Household data several tabs need (the recipe library, people, plan
 * history), fetched once and shared through React Query instead of each
 * screen re-downloading it on every focus. Screens render the cached rows
 * straight away and revalidate in the background when the data is stale.
 *
 * Writes elsewhere call `markRecipesChanged` / `markPlansChanged` /
 * `markPersonsChanged` so the next screen that shows the data refetches.
 */

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A focus within this window reuses the cache; older data revalidates.
      staleTime: 30_000,
      gcTime: 30 * 60_000,
      retry: 1,
      // RN has no window focus; screens opt in with useRefetchOnFocus.
      refetchOnWindowFocus: false,
    },
  },
});

export const householdKeys = {
  recipes: (householdId: string) => ['household', householdId, 'recipes'] as const,
  persons: (householdId: string) => ['household', householdId, 'persons'] as const,
  planHistory: (householdId: string) => ['household', householdId, 'plan-history'] as const,
  ratings: (householdId: string) => ['household', householdId, 'ratings'] as const,
  timeAway: (householdId: string) => ['household', householdId, 'time-away'] as const,
};

type Translation = {
  locale: string;
  title: string;
  ingredients?: { name?: string }[] | null;
};

/** Every column the library, search and week page read from a recipe row. */
export type HouseholdRecipeRow = RecipeListItem & {
  dish_type: string | null;
  variant_of: string | null;
  variant_kind: 'low_fodmap' | 'custom' | null;
  recipe_translations: Translation[] | null;
};

const RECIPE_COLUMNS =
  'id, title, tags, needs_review, cover_image_path, servings, prep_minutes, cook_minutes, created_at, created_by, ingredients, fodmap_override, meal_type, dish_type, variant_of, variant_kind, recipe_translations(locale, title, ingredients)';

async function fetchRecipes(householdId: string): Promise<HouseholdRecipeRow[]> {
  const rows: HouseholdRecipeRow[] = [];
  // Page past PostgREST's default 1000-row cap so a big library isn't cut short.
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('recipes')
      .select(RECIPE_COLUMNS)
      .eq('household_id', householdId)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as HouseholdRecipeRow[]));
    if (!data || data.length < PAGE) return rows;
  }
}

const PAGE = 1000;

export interface HouseholdPerson {
  id: string;
  name: string;
  is_employee: boolean;
  diet_profile: unknown;
  avatar_color: string | null;
  share_token: string | null;
}

async function fetchPersons(householdId: string): Promise<HouseholdPerson[]> {
  const { data, error } = await supabase
    .from('persons')
    .select('id, name, is_employee, diet_profile, avatar_color, share_token')
    .eq('household_id', householdId)
    .order('created_at');
  if (error) throw error;
  return (data ?? []) as HouseholdPerson[];
}

/** One row per planned recipe, with the week it was planned for. */
export interface PlanHistoryRow {
  recipe_id: string;
  week_start: string;
  /** 0 = Monday … 6 = Sunday, within week_start's week. */
  day?: number;
  slot?: MealSlot;
}

async function fetchPlanHistory(householdId: string): Promise<PlanHistoryRow[]> {
  const rows: PlanHistoryRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('plan_entries')
      .select('id, recipe_id, day, slot, meal_plans!inner(household_id, week_start)')
      .eq('meal_plans.household_id', householdId)
      .not('recipe_id', 'is', null)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    // supabase-js types the to-one join as an array; runtime is an object.
    for (const row of (data ?? []) as unknown as {
      recipe_id: string;
      day: number;
      slot: MealSlot;
      meal_plans: { week_start: string };
    }[]) {
      rows.push({ recipe_id: row.recipe_id, week_start: row.meal_plans.week_start, day: row.day, slot: row.slot });
    }
    if (!data || data.length < PAGE) return rows;
  }
}

export function useHouseholdRecipes(householdId: string) {
  return useQuery({
    queryKey: householdKeys.recipes(householdId),
    queryFn: () => fetchRecipes(householdId),
  });
}

export function useHouseholdPersons(householdId: string) {
  return useQuery({
    queryKey: householdKeys.persons(householdId),
    queryFn: () => fetchPersons(householdId),
  });
}

/**
 * Household star ratings (migration 0043). Fetched apart from the library
 * rows and failure-tolerant, so the library keeps working on a database
 * where the column doesn't exist yet.
 */
async function fetchRatings(householdId: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('recipes')
      .select('id, rating')
      .eq('household_id', householdId)
      .not('rating', 'is', null)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) return out;
    for (const row of (data ?? []) as { id: string; rating: number | null }[]) {
      if (row.rating) out.set(row.id, row.rating);
    }
    if (!data || data.length < PAGE) return out;
  }
}

export function useRecipeRatings(householdId: string) {
  return useQuery({
    queryKey: householdKeys.ratings(householdId),
    queryFn: () => fetchRatings(householdId),
  });
}

/** Mark ratings dirty after a recipe is rated. */
export function markRatingsChanged(): void {
  void queryClient.invalidateQueries({ queryKey: ['household'], predicate: isKey('ratings') });
}

/**
 * The household's time away (migration 0046). Failure-tolerant like ratings:
 * on a database without the table, the app plans as if nobody is away.
 */
async function fetchTimeAway(householdId: string): Promise<TimeAway[]> {
  const { data, error } = await supabase
    .from('household_time_away')
    .select('id, label, start_date, start_slot, back_date, back_slot')
    .eq('household_id', householdId)
    .order('start_date');
  if (error) return [];
  return (data as TimeAway[]) ?? [];
}

export function useTimeAway(householdId: string) {
  return useQuery({
    queryKey: householdKeys.timeAway(householdId),
    queryFn: () => fetchTimeAway(householdId),
    enabled: !!householdId,
  });
}

/** Mark time away dirty after it is added, changed or removed. */
export function markTimeAwayChanged(): void {
  void queryClient.invalidateQueries({ queryKey: ['household'], predicate: isKey('time-away') });
}

export function usePlanHistory(householdId: string) {
  return useQuery({
    queryKey: householdKeys.planHistory(householdId),
    queryFn: () => fetchPlanHistory(householdId),
  });
}

/**
 * Revalidate stale queries when the screen regains focus (tab switch, back
 * navigation). Fresh data is left alone, so hopping between tabs is free.
 */
export function useRefetchOnFocus(...queries: { refetch: () => unknown; isStale: boolean }[]) {
  const first = useRef(true);
  const latest = useRef(queries);
  latest.current = queries;
  useFocusEffect(
    useCallback(() => {
      // The initial mount already fetches; only later focuses revalidate.
      if (first.current) {
        first.current = false;
        return;
      }
      for (const q of latest.current) if (q.isStale) void q.refetch();
    }, [])
  );
}

/** Mark the recipe library dirty after any recipe insert, update or delete. */
export function markRecipesChanged(): void {
  void queryClient.invalidateQueries({ queryKey: ['household'], predicate: isKey('recipes') });
}

/** Mark plan history dirty after plan entries change. */
export function markPlansChanged(): void {
  void queryClient.invalidateQueries({ queryKey: ['household'], predicate: isKey('plan-history') });
}

/** Mark the people list dirty after a person is added, edited or removed. */
export function markPersonsChanged(): void {
  void queryClient.invalidateQueries({ queryKey: ['household'], predicate: isKey('persons') });
}

function isKey(name: string) {
  return (query: { queryKey: readonly unknown[] }) => query.queryKey[2] === name;
}


/** Exposed for tests. */
export const _fetchers = { fetchRecipes, fetchPersons, fetchPlanHistory };
