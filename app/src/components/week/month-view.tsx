// Month view (week-plan ideas, board 1): every day of the month with two
// bars, lunch on top and dinner below, showing planned, open or everyone
// out. Tapping a day opens it in the Day view.

import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Muted } from '@/components/ui';
import { fmt, useI18n } from '@/lib/i18n';
import { addWeeks, dayDate, weekStart, type MealSlot, type PlanAbsence } from '@/lib/plan';
import { supabase } from '@/lib/supabase';
import { fonts, fontSize, radius, useTheme } from '@/lib/theme';
import { WEEK_SLOTS, everyoneAway } from '@/lib/week-page';

type SlotState = 'planned' | 'open' | 'out';

interface WeekData {
  filled: Set<string>;
  absences: PlanAbsence[];
}

const isoOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The Mondays of every week that touches the month. */
export function monthWeeks(year: number, month: number): string[] {
  const first = weekStart(new Date(year, month, 1));
  const last = weekStart(new Date(year, month + 1, 0));
  const weeks: string[] = [];
  for (let w = first; w <= last; w = addWeeks(w, 1)) weeks.push(w);
  return weeks;
}

export function MonthView({
  householdId,
  year,
  month,
  eaterIds,
  selectedWeek,
  refreshKey,
  onOpenDay,
}: {
  householdId: string;
  year: number;
  month: number;
  eaterIds: readonly string[];
  /** The week the page shows, outlined. */
  selectedWeek: string;
  /** Bump to reload after edits. */
  refreshKey: number;
  onOpenDay: (weekIso: string, day: number) => void;
}) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const t = d.weekPage;
  const weeks = useMemo(() => monthWeeks(year, month), [year, month]);
  const [data, setData] = useState<Map<string, WeekData> | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: plans } = await supabase
        .from('meal_plans')
        .select('id, week_start')
        .eq('household_id', householdId)
        .gte('week_start', weeks[0]!)
        .lte('week_start', weeks[weeks.length - 1]!);
      const rows = (plans ?? []) as { id: string; week_start: string }[];
      const ids = rows.map((p) => p.id);
      const [{ data: entryRows }, { data: absenceRows }] = ids.length
        ? await Promise.all([
            supabase.from('plan_entries').select('meal_plan_id, day, slot').in('meal_plan_id', ids),
            supabase.from('plan_absences').select('meal_plan_id, day, slot, person_id').in('meal_plan_id', ids),
          ])
        : [{ data: [] }, { data: [] }];
      if (cancelled) return;
      const byPlan = new Map(rows.map((p) => [p.id, p.week_start]));
      const next = new Map<string, WeekData>();
      for (const w of weeks) next.set(w, { filled: new Set(), absences: [] });
      for (const e of (entryRows ?? []) as { meal_plan_id: string; day: number; slot: MealSlot }[]) {
        next.get(byPlan.get(e.meal_plan_id)!)?.filled.add(`${e.day}-${e.slot}`);
      }
      for (const a of (absenceRows ?? []) as (PlanAbsence & { meal_plan_id: string })[]) {
        next.get(byPlan.get(a.meal_plan_id)!)?.absences.push(a);
      }
      setData(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [householdId, weeks, refreshKey]);

  const today = isoOf(new Date());
  const stateOf = (week: string, day: number, slot: MealSlot): SlotState => {
    const w = data?.get(week);
    if (!w) return 'open';
    if (w.filled.has(`${day}-${slot}`)) return 'planned';
    return everyoneAway(w.absences, day, slot, eaterIds) ? 'out' : 'open';
  };
  const bar = (state: SlotState) => ({
    height: 6,
    borderRadius: 3,
    backgroundColor: state === 'planned' ? colors.text : 'transparent',
    borderWidth: state === 'planned' ? 0 : 1,
    borderColor: colors.border,
    borderStyle: state === 'out' ? ('dashed' as const) : ('solid' as const),
  });

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const cells: (Date | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(year, month, i + 1)),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weekdayLabels = Array.from({ length: 7 }, (_, i) =>
    dayDate('2026-01-05', i).toLocaleDateString(locale, { weekday: 'narrow' })
  );

  return (
    <View style={{ gap: 10, opacity: data ? 1 : 0.5 }}>
      <View style={{ flexDirection: 'row' }}>
        {weekdayLabels.map((label, i) => (
          <Text
            key={i}
            style={{ flex: 1, textAlign: 'center', color: colors.textMuted, fontFamily: fonts.uiSemi, fontSize: 11 }}
          >
            {label}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, row) => (
        <View key={row} style={{ flexDirection: 'row', gap: 4 }}>
          {cells.slice(row * 7, row * 7 + 7).map((date, col) => {
            if (!date) return <View key={col} style={{ flex: 1 }} />;
            const week = weekStart(date);
            const day = (date.getDay() + 6) % 7;
            const iso = isoOf(date);
            const isToday = iso === today;
            const inWeek = week === selectedWeek;
            const states = WEEK_SLOTS.map((slot) => stateOf(week, day, slot));
            return (
              <Pressable
                key={col}
                accessibilityRole="button"
                accessibilityLabel={`${date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}: ${d.common.lunch} ${
                  t[`month${states[0] === 'planned' ? 'Planned' : states[0] === 'out' ? 'Out' : 'Open'}`]
                }, ${d.common.dinner} ${t[`month${states[1] === 'planned' ? 'Planned' : states[1] === 'out' ? 'Out' : 'Open'}`]}`}
                onPress={() => onOpenDay(week, day)}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 56,
                  padding: 4,
                  gap: 4,
                  borderRadius: radius.thumb,
                  borderWidth: inWeek ? 1 : 0,
                  borderColor: colors.border,
                  backgroundColor: isToday ? colors.text : pressed ? colors.cardPressed : colors.bgGrouped,
                })}
              >
                <Text
                  style={{
                    color: isToday ? colors.bg : colors.text,
                    fontFamily: isToday ? fonts.uiSemi : fonts.ui,
                    fontSize: fontSize.meta,
                  }}
                >
                  {date.getDate()}
                </Text>
                {states.map((state, i) => (
                  <View
                    key={i}
                    style={[bar(state), isToday && state === 'planned' ? { backgroundColor: colors.bg } : null]}
                  />
                ))}
              </Pressable>
            );
          })}
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap', paddingTop: 2 }}>
        {(['planned', 'open', 'out'] as const).map((state) => (
          <View key={state} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={[bar(state), { width: 18 }]} />
            <Muted style={{ fontSize: 12 }}>
              {state === 'planned' ? t.monthPlanned : state === 'open' ? t.monthOpen : t.monthOut}
            </Muted>
          </View>
        ))}
      </View>
      <Muted style={{ fontSize: 12 }}>{fmt(t.monthHint, {})}</Muted>
    </View>
  );
}
