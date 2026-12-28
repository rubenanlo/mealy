// Time away (migration 0046): dates when the whole household is away, so no
// meals are planned for them. A period runs from its first meal away up to,
// but not including, the first meal back home.
//
// Everything that plans or counts meals already skips a meal everyone is
// "eating out" for (plan_absences), so the app turns time away into those
// same absences for the week on screen (`withTimeAway`). They are never
// written to plan_absences: deleting the trip brings the meals back.

import { addWeeks, dayDate, type MealSlot, type PlanAbsence } from '@/lib/plan';

export interface TimeAway {
  id: string;
  label: string | null;
  /** First meal away (YYYY-MM-DD + slot). */
  start_date: string;
  start_slot: MealSlot;
  /** First meal back home: not away. */
  back_date: string;
  back_slot: MealSlot;
}

export interface AwayCell {
  day: number;
  slot: MealSlot;
  period: TimeAway;
}

const SLOTS: MealSlot[] = ['lunch', 'dinner'];

/** Days since 1970-01-01 for a YYYY-MM-DD date (UTC, so no DST drift). */
function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** One number per meal: two per day, lunch first. */
export function mealIndex(iso: string, slot: MealSlot): number {
  return dayNumber(iso) * 2 + (slot === 'dinner' ? 1 : 0);
}

/** Local date as YYYY-MM-DD. */
export function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** The date of `day` in the week starting `weekIso`, as YYYY-MM-DD. */
export function weekDayIso(weekIso: string, day: number): string {
  return isoDate(dayDate(weekIso, day));
}

/** Is this period's range valid (back comes after the first meal away)? */
export function isValidPeriod(p: Pick<TimeAway, 'start_date' | 'start_slot' | 'back_date' | 'back_slot'>): boolean {
  return mealIndex(p.back_date, p.back_slot) > mealIndex(p.start_date, p.start_slot);
}

/** How many meals the period covers. */
export function periodMeals(p: Pick<TimeAway, 'start_date' | 'start_slot' | 'back_date' | 'back_slot'>): number {
  return Math.max(0, mealIndex(p.back_date, p.back_slot) - mealIndex(p.start_date, p.start_slot));
}

/** The period (if any) that covers one meal. */
export function periodAt(periods: readonly TimeAway[], iso: string, slot: MealSlot): TimeAway | null {
  const i = mealIndex(iso, slot);
  return (
    periods.find((p) => mealIndex(p.start_date, p.start_slot) <= i && i < mealIndex(p.back_date, p.back_slot)) ?? null
  );
}

/** The away meals of one week, in week order. */
export function awayCellsForWeek(periods: readonly TimeAway[], weekIso: string): AwayCell[] {
  if (periods.length === 0) return [];
  const cells: AwayCell[] = [];
  for (let day = 0; day < 7; day += 1) {
    const iso = weekDayIso(weekIso, day);
    for (const slot of SLOTS) {
      const period = periodAt(periods, iso, slot);
      if (period) cells.push({ day, slot, period });
    }
  }
  return cells;
}

/**
 * The week's absences with every eater added for each away meal. Absences
 * already saved are kept as they are; only the missing ones are added.
 */
export function withTimeAway(
  absences: readonly PlanAbsence[],
  cells: readonly Pick<AwayCell, 'day' | 'slot'>[],
  eaterIds: readonly string[]
): PlanAbsence[] {
  if (cells.length === 0 || eaterIds.length === 0) return absences as PlanAbsence[];
  const have = new Set(absences.map((a) => `${a.day}-${a.slot}-${a.person_id}`));
  const added: PlanAbsence[] = [];
  for (const c of cells) {
    for (const person_id of eaterIds) {
      const key = `${c.day}-${c.slot}-${person_id}`;
      if (have.has(key)) continue;
      have.add(key);
      added.push({ day: c.day, slot: c.slot, person_id });
    }
  }
  return added.length > 0 ? [...absences, ...added] : (absences as PlanAbsence[]);
}

/** Cell keys ("day-slot") of the away meals, for quick lookups. */
export function awayKeys(cells: readonly Pick<AwayCell, 'day' | 'slot'>[]): Set<string> {
  return new Set(cells.map((c) => `${c.day}-${c.slot}`));
}

/** Drop changes to away meals: those are set by the trip, not tile by tile. */
export function withoutAwayChanges<T extends { day: number; slot: MealSlot }>(
  changes: readonly T[],
  cells: readonly Pick<AwayCell, 'day' | 'slot'>[]
): T[] {
  if (cells.length === 0) return changes as T[];
  const keys = awayKeys(cells);
  return changes.filter((c) => !keys.has(`${c.day}-${c.slot}`));
}

/** Days of the week with both meals away. */
export function fullAwayDays(cells: readonly Pick<AwayCell, 'day' | 'slot'>[]): number[] {
  const keys = awayKeys(cells);
  return [0, 1, 2, 3, 4, 5, 6].filter((day) => keys.has(`${day}-lunch`) && keys.has(`${day}-dinner`));
}

/** Runs of consecutive days, e.g. [0,1,2,5] → [[0,2],[5,5]]. */
export function dayRuns(days: readonly number[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const day of [...days].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && last[1] === day - 1) last[1] = day;
    else runs.push([day, day]);
  }
  return runs;
}

/** Periods not over yet (the first meal back is today or later), soonest first. */
export function upcomingPeriods(periods: readonly TimeAway[], now: Date = new Date()): TimeAway[] {
  const today = isoDate(now);
  return periods
    .filter((p) => p.back_date >= today)
    .sort((a, b) => mealIndex(a.start_date, a.start_slot) - mealIndex(b.start_date, b.start_slot));
}

/** Last meal away (the meal before the first meal back). */
export function lastAwayMeal(p: Pick<TimeAway, 'back_date' | 'back_slot'>): { date: string; slot: MealSlot } {
  if (p.back_slot === 'dinner') return { date: p.back_date, slot: 'lunch' };
  const [y, m, d] = p.back_date.split('-').map(Number);
  return { date: isoDate(new Date(y, m - 1, d - 1)), slot: 'dinner' };
}

/** Weeks (their Mondays) a period touches, in order. */
export function periodWeeks(p: Pick<TimeAway, 'start_date' | 'back_date' | 'back_slot'>, weekStartOf: (d: Date) => string): string[] {
  const last = lastAwayMeal(p);
  const [sy, sm, sd] = p.start_date.split('-').map(Number);
  const [ly, lm, ld] = last.date.split('-').map(Number);
  const first = weekStartOf(new Date(sy, sm - 1, sd));
  const end = weekStartOf(new Date(ly, lm - 1, ld));
  const weeks: string[] = [];
  for (let w = first; w <= end; w = addWeeks(w, 1)) weeks.push(w);
  return weeks;
}

/** Does a new period overlap one already saved (ignoring `exceptId`)? */
export function overlapsPeriod(
  periods: readonly TimeAway[],
  next: Pick<TimeAway, 'start_date' | 'start_slot' | 'back_date' | 'back_slot'>,
  exceptId?: string | null
): TimeAway | null {
  const a = mealIndex(next.start_date, next.start_slot);
  const b = mealIndex(next.back_date, next.back_slot);
  return (
    periods.find(
      (p) =>
        p.id !== exceptId &&
        mealIndex(p.start_date, p.start_slot) < b &&
        a < mealIndex(p.back_date, p.back_slot)
    ) ?? null
  );
}

/** Plan entries (with their week) that fall inside a period: meals already planned for those days. */
export function entriesInPeriod<T extends { day: number; slot: MealSlot }>(
  rows: readonly (T & { week_start: string })[],
  p: Pick<TimeAway, 'start_date' | 'start_slot' | 'back_date' | 'back_slot'>
): (T & { week_start: string })[] {
  const a = mealIndex(p.start_date, p.start_slot);
  const b = mealIndex(p.back_date, p.back_slot);
  return rows.filter((r) => {
    const i = mealIndex(weekDayIso(r.week_start, r.day), r.slot);
    return a <= i && i < b;
  });
}

/** What a week row says about time away: how many meals, which days, which trip. */
export function weekAwayInfo(
  periods: readonly TimeAway[],
  weekIso: string
): { meals: number; full: boolean; firstDay: number; lastDay: number; period: TimeAway } | null {
  const cells = awayCellsForWeek(periods, weekIso);
  if (cells.length === 0) return null;
  return {
    meals: cells.length,
    full: cells.length === 14,
    firstDay: cells[0].day,
    lastDay: cells[cells.length - 1].day,
    period: cells[0].period,
  };
}
