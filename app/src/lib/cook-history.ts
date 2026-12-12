/**
 * "Cooked 6 times · last on 21 Nov" (Phase 1): derived from past week plans,
 * so the history fills itself in without anyone logging anything. A planned
 * meal counts as cooked once its day has arrived.
 */

export interface PlannedOn {
  recipe_id: string;
  /** Monday of the plan's week, 'YYYY-MM-DD'. */
  week_start: string;
  /** 0 = Monday … 6 = Sunday. */
  day?: number;
}

export interface CookStats {
  count: number;
  /** 'YYYY-MM-DD' of the most recent cooked day, or null. */
  last: string | null;
}

/** 'YYYY-MM-DD' of a plan entry's day (local calendar maths, no UTC drift). */
export function entryDate(weekStart: string, day = 0): string {
  const [y, m, dd] = weekStart.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, m - 1, dd + day);
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const ds = String(dt.getDate()).padStart(2, '0');
  return `${dt.getFullYear()}-${mm}-${ds}`;
}

/** Today as 'YYYY-MM-DD' in local time. */
export function todayKey(now = new Date()): string {
  return entryDate(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  );
}

/**
 * Per-recipe cook counts. Several slots on one day (lunch and dinner, or two
 * dishes in a split meal) count once: one cooking day, one cook.
 */
export function cookStats(rows: PlannedOn[], today: string): Map<string, CookStats> {
  const days = new Map<string, Set<string>>();
  for (const r of rows) {
    const date = entryDate(r.week_start, r.day ?? 0);
    if (date > today) continue;
    const set = days.get(r.recipe_id) ?? new Set<string>();
    set.add(date);
    days.set(r.recipe_id, set);
  }
  const out = new Map<string, CookStats>();
  for (const [id, set] of days) {
    const sorted = [...set].sort();
    out.set(id, { count: sorted.length, last: sorted[sorted.length - 1] ?? null });
  }
  return out;
}

export type LibrarySort = 'recent' | 'rated' | 'cooked' | 'stale' | 'quick';

export interface SortableRecipe {
  id: string;
  prep_minutes: number | null;
  cook_minutes: number | null;
}

/**
 * Library order. `items` arrive newest first ("recent" keeps them as they
 * are); every other sort is stable, so ties stay newest first.
 */
export function sortRecipes<T extends SortableRecipe>(
  items: T[],
  sort: LibrarySort,
  ratings: Map<string, number>,
  stats: Map<string, CookStats>
): T[] {
  if (sort === 'recent') return items;
  const indexed = items.map((item, order) => ({ item, order }));
  const key = (it: T): number => {
    switch (sort) {
      case 'rated':
        return -(ratings.get(it.id) ?? 0);
      case 'cooked':
        return -(stats.get(it.id)?.count ?? 0);
      case 'stale': {
        // Cooked before, longest ago first; never-cooked recipes go last.
        const last = stats.get(it.id)?.last;
        return last ? Date.parse(`${last}T00:00:00`) : Number.MAX_SAFE_INTEGER;
      }
      case 'quick': {
        const total = (it.prep_minutes ?? 0) + (it.cook_minutes ?? 0);
        return total > 0 ? total : Number.MAX_SAFE_INTEGER;
      }
    }
  };
  return indexed
    .map((x) => ({ ...x, k: key(x.item) }))
    .sort((a, b) => a.k - b.k || a.order - b.order)
    .map((x) => x.item);
}
