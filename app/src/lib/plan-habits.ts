import type { MealSlot } from '@/lib/plan';

/**
 * "Usual" meals: what the household normally has on a given day and meal,
 * learned from past plans (plan_entries, no migration). The AI planner gives
 * usual dishes a strong bonus so its proposal looks like a week the family
 * would plan by hand. Pure and testable.
 */

export interface HabitRow {
  recipe_id: string;
  week_start: string;
  day?: number;
  slot?: MealSlot;
}

/** A dish pinned to (or muted on) a day and meal from the "Why Usual" sheet. */
export interface HabitPin {
  recipeId: string;
  day: number;
  slot: MealSlot;
}

export interface HabitIndex {
  /** Past weeks with any planned meal, oldest first, inside the window. */
  weeks: string[];
  /** `${recipeId}|${day}-${slot}` → weeks it was planned there. */
  at: Map<string, Set<string>>;
}

/** How many past planned weeks the habits look back on. */
export const HABIT_WINDOW = 16;
/** A dish is usual at a cell when it was there this often… */
export const USUAL_MIN_COUNT = 2;
/** …and in at least this share of the planned weeks. */
export const USUAL_MIN_SHARE = 0.25;

const key = (recipeId: string, day: number, slot: MealSlot) => `${recipeId}|${day}-${slot}`;

/** Index the plan history strictly before `beforeWeek` (ISO Monday). */
export function buildHabits(rows: readonly HabitRow[], beforeWeek: string, window = HABIT_WINDOW): HabitIndex {
  const past = rows.filter((r) => r.week_start < beforeWeek && r.day !== undefined && r.slot !== undefined);
  const weeks = [...new Set(past.map((r) => r.week_start))].sort().slice(-window);
  const inWindow = new Set(weeks);
  const at = new Map<string, Set<string>>();
  for (const r of past) {
    if (!inWindow.has(r.week_start)) continue;
    const k = key(r.recipe_id, r.day as number, r.slot as MealSlot);
    const set = at.get(k) ?? new Set<string>();
    set.add(r.week_start);
    at.set(k, set);
  }
  return { weeks, at };
}

export interface UsualInfo {
  count: number;
  weeks: number;
  share: number;
  usual: boolean;
  /** The last `n` planned weeks, oldest first: was the dish there? */
  recent: boolean[];
}

export function usualInfo(index: HabitIndex, recipeId: string, day: number, slot: MealSlot, recentN = 8): UsualInfo {
  const set = index.at.get(key(recipeId, day, slot)) ?? new Set<string>();
  const weeks = index.weeks.length;
  const count = set.size;
  const share = weeks > 0 ? count / weeks : 0;
  return {
    count,
    weeks,
    share,
    usual: count >= USUAL_MIN_COUNT && share >= USUAL_MIN_SHARE,
    recent: index.weeks.slice(-recentN).map((w) => set.has(w)),
  };
}

const samePin = (a: HabitPin, recipeId: string, day: number, slot: MealSlot) =>
  a.recipeId === recipeId && a.day === day && a.slot === slot;

/**
 * Planner bonus for a dish at a cell. A pinned dish (routine card) wins over
 * almost anything; a usual one beats freshness, quick-meal and spacing
 * nudges but not hard rules; a muted pair gets nothing.
 */
export function habitBonus(
  index: HabitIndex,
  pins: readonly HabitPin[],
  mutes: readonly HabitPin[],
  recipeId: string,
  day: number,
  slot: MealSlot
): number {
  if (pins.some((p) => samePin(p, recipeId, day, slot))) return 2500;
  if (mutes.some((p) => samePin(p, recipeId, day, slot))) return 0;
  const info = usualInfo(index, recipeId, day, slot);
  if (!info.usual) return info.count > 0 ? 40 * info.count : 0;
  return 300 + Math.round(600 * Math.min(1, info.share));
}

/** True when the dish counts as usual (or pinned) at this cell, for the tag. */
export function isUsualAt(
  index: HabitIndex,
  pins: readonly HabitPin[],
  mutes: readonly HabitPin[],
  recipeId: string,
  day: number,
  slot: MealSlot
): boolean {
  if (pins.some((p) => samePin(p, recipeId, day, slot))) return true;
  if (mutes.some((p) => samePin(p, recipeId, day, slot))) return false;
  return usualInfo(index, recipeId, day, slot).usual;
}

export function parsePins(raw: unknown): HabitPin[] {
  if (!Array.isArray(raw)) return [];
  const out: HabitPin[] = [];
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue;
    const { recipeId, day, slot } = x as Record<string, unknown>;
    if (typeof recipeId !== 'string' || !Number.isInteger(day) || (day as number) < 0 || (day as number) > 6) continue;
    if (slot !== 'lunch' && slot !== 'dinner') continue;
    if (out.some((p) => samePin(p, recipeId, day as number, slot))) continue;
    out.push({ recipeId, day: day as number, slot });
  }
  return out;
}

/** Add a pin (or mute), dropping it from the other list. */
export function withPin(list: readonly HabitPin[], pin: HabitPin): HabitPin[] {
  return [...list.filter((p) => !samePin(p, pin.recipeId, pin.day, pin.slot)), pin];
}

export function withoutPin(list: readonly HabitPin[], pin: HabitPin): HabitPin[] {
  return list.filter((p) => !samePin(p, pin.recipeId, pin.day, pin.slot));
}
