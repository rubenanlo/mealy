// Chips for the week page's top bar in Day and Month views: the same bar as
// the week chips (label on top, meal count under it), adapted to days and
// months. Pure helpers so they can be tested.

import { dayDate, weekStart } from '@/lib/plan';

export interface DayChip {
  week: string;
  day: number;
  date: Date;
}

export interface MonthRef {
  year: number;
  month: number;
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, n: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
const dayIndexOf = (date: Date) => (date.getDay() + 6) % 7;
const dayDiff = (a: Date, b: Date) => Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86_400_000);

const chipOf = (date: Date): DayChip => ({ week: weekStart(date), day: dayIndexOf(date), date });

/**
 * The days the Day bar offers: a week back to two weeks ahead of today. When
 * the shown day is outside that window (opened from Month), a week either
 * side of it instead.
 */
export function dayChips(today: Date, shownWeek: string, shownDay: number): DayChip[] {
  const shown = dayDate(shownWeek, shownDay);
  const offset = dayDiff(shown, today);
  const [from, to] = offset >= -7 && offset <= 13 ? [addDays(today, -7), 13 + 7] : [addDays(shown, -7), 14];
  return Array.from({ length: to + 1 }, (_, i) => chipOf(addDays(from, i)));
}

/** "yesterday" / "today" / "tomorrow" for a date near today, else null. */
export function relativeDay(date: Date, today: Date): 'yesterday' | 'today' | 'tomorrow' | null {
  const diff = dayDiff(date, today);
  return diff === -1 ? 'yesterday' : diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : null;
}

export const monthKey = ({ year, month }: MonthRef) => `${year}-${month}`;
const shiftMonth = ({ year, month }: MonthRef, delta: number): MonthRef => {
  const date = new Date(year, month + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() };
};
const monthIndex = ({ year, month }: MonthRef) => year * 12 + month;

/** The months the Month bar offers: last, this and next month, plus the shown one. */
export function monthChips(today: MonthRef, shown: MonthRef): MonthRef[] {
  const base = [shiftMonth(today, -1), today, shiftMonth(today, 1)];
  if (base.some((m) => monthKey(m) === monthKey(shown))) return base;
  return [...base, shown].sort((a, b) => monthIndex(a) - monthIndex(b));
}

/** Months before last month that hold a plan, newest first, for "Older". */
export function olderMonths(planWeeks: readonly string[], today: MonthRef): MonthRef[] {
  const cutoff = monthIndex(shiftMonth(today, -1));
  const seen = new Map<string, MonthRef>();
  for (const week of planWeeks) {
    for (const day of [0, 6]) {
      const date = dayDate(week, day);
      const ref = { year: date.getFullYear(), month: date.getMonth() };
      if (monthIndex(ref) < cutoff) seen.set(monthKey(ref), ref);
    }
  }
  return [...seen.values()].sort((a, b) => monthIndex(b) - monthIndex(a));
}

/** The Mondays of every week that touches any of the days or months given. */
export function weeksForDays(chips: readonly DayChip[]): string[] {
  return [...new Set(chips.map((c) => c.week))].sort();
}
export function weeksForMonths(months: readonly MonthRef[]): string[] {
  const weeks = new Set<string>();
  for (const { year, month } of months) {
    const last = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= last; d += 1) weeks.add(weekStart(new Date(year, month, d)));
  }
  return [...weeks].sort();
}

export interface EntryDay {
  week_start: string;
  day: number;
}

/** Planned entries per day ("week:day") and per month ("year-month"). */
export function countEntries(rows: readonly EntryDay[]): { byDay: Map<string, number>; byMonth: Map<string, number> } {
  const byDay = new Map<string, number>();
  const byMonth = new Map<string, number>();
  for (const row of rows) {
    const dayKey = `${row.week_start}:${row.day}`;
    byDay.set(dayKey, (byDay.get(dayKey) ?? 0) + 1);
    const date = dayDate(row.week_start, row.day);
    const key = monthKey({ year: date.getFullYear(), month: date.getMonth() });
    byMonth.set(key, (byMonth.get(key) ?? 0) + 1);
  }
  return { byDay, byMonth };
}
