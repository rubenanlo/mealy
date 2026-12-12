/**
 * Cooking progress on one recipe (Phase 1 cross-off): which ingredients are
 * ticked and which steps are done. Shared by the recipe page and cook mode,
 * kept on this phone for the day (it clears itself after midnight), never
 * shared with the household.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

import { todayKey } from '@/lib/cook-history';

export interface CookProgress {
  /** Day the progress belongs to, 'YYYY-MM-DD'. */
  day: string;
  ingredients: number[];
  steps: number[];
  /** Line counts when saved: a recipe edited since then starts fresh. */
  ingredientCount: number;
  stepCount: number;
  updatedAt: number;
}

const keyFor = (recipeId: string) => `mealy:cook-progress:${recipeId}`;

/** Pure: the saved progress if it is still today's and the recipe still matches. */
export function usableProgress(
  saved: CookProgress | null,
  today: string,
  ingredientCount: number,
  stepCount: number
): CookProgress | null {
  if (!saved || saved.day !== today) return null;
  if (saved.ingredientCount !== ingredientCount || saved.stepCount !== stepCount) return null;
  return saved;
}

/** Pure: the first step not marked done (0-based), or the last step. */
export function currentStep(done: Set<number>, stepCount: number): number {
  for (let i = 0; i < stepCount; i++) if (!done.has(i)) return i;
  return Math.max(0, stepCount - 1);
}

export interface CookProgressApi {
  ticked: Set<number>;
  done: Set<number>;
  toggleIngredient: (i: number) => void;
  toggleStep: (i: number) => void;
  /** Mark every step before `i` done and `i` itself not done (cook mode Next). */
  reachStep: (i: number) => void;
  reset: () => void;
  /** True once anything was ticked today. */
  started: boolean;
  updatedAt: number | null;
}

export function useCookProgress(
  recipeId: string | null,
  ingredientCount: number,
  stepCount: number
): CookProgressApi {
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [done, setDone] = useState<Set<number>>(new Set());
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  useEffect(() => {
    setTicked(new Set());
    setDone(new Set());
    setUpdatedAt(null);
    if (!recipeId) return;
    let cancelled = false;
    void AsyncStorage.getItem(keyFor(recipeId))
      .then((raw) => {
        if (cancelled || !raw) return;
        const saved = usableProgress(JSON.parse(raw) as CookProgress, todayKey(), ingredientCount, stepCount);
        if (!saved) return;
        setTicked(new Set(saved.ingredients));
        setDone(new Set(saved.steps));
        setUpdatedAt(saved.updatedAt);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [recipeId, ingredientCount, stepCount]);

  const persist = useCallback(
    (nextTicked: Set<number>, nextDone: Set<number>) => {
      if (!recipeId) return;
      const now = Date.now();
      setUpdatedAt(now);
      const value: CookProgress = {
        day: todayKey(),
        ingredients: [...nextTicked],
        steps: [...nextDone],
        ingredientCount,
        stepCount,
        updatedAt: now,
      };
      void AsyncStorage.setItem(keyFor(recipeId), JSON.stringify(value)).catch(() => {});
    },
    [recipeId, ingredientCount, stepCount]
  );

  const toggle = (set: Set<number>, i: number) => {
    const next = new Set(set);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    return next;
  };

  return {
    ticked,
    done,
    started: ticked.size > 0 || done.size > 0,
    updatedAt,
    toggleIngredient: (i) => {
      const next = toggle(ticked, i);
      setTicked(next);
      persist(next, done);
    },
    toggleStep: (i) => {
      const next = toggle(done, i);
      setDone(next);
      persist(ticked, next);
    },
    reachStep: (i) => {
      const next = new Set(done);
      for (let s = 0; s < i; s++) next.add(s);
      next.delete(i);
      setDone(next);
      persist(ticked, next);
    },
    reset: () => {
      setTicked(new Set());
      setDone(new Set());
      setUpdatedAt(null);
      if (recipeId) void AsyncStorage.removeItem(keyFor(recipeId)).catch(() => {});
    },
  };
}
