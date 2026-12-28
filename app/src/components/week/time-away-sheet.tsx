import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button, Field } from '@/components/ui';
import { WeekSheet } from '@/components/week/sheet';
import { confirmDestructive, notify } from '@/lib/confirm';
import { markTimeAwayChanged } from '@/lib/household-data';
import { fmt, useI18n } from '@/lib/i18n';
import { invalidateLists } from '@/lib/list-refresh';
import { weekStart, type MealSlot } from '@/lib/plan';
import { supabase } from '@/lib/supabase';
import { fonts, fontSize, radius, useTheme } from '@/lib/theme';
import {
  entriesInPeriod,
  isValidPeriod,
  isoDate,
  overlapsPeriod,
  periodMeals,
  periodWeeks,
  type TimeAway,
} from '@/lib/time-away';

interface PlannedRow {
  id: string;
  day: number;
  slot: MealSlot;
  week_start: string;
}

const pad = (n: number) => `${n}`.padStart(2, '0');
const monthIso = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;

/**
 * Add or change a stretch of time the whole household is away (design A+B,
 * 2026-12-28): a name, a range picked on a month calendar, the first meal
 * away and the first meal back home. Meals already planned inside the range
 * can be removed in the same step. Opened from the Meal plans home and from
 * the week page's ··· menu (with that week's days picked).
 */
export function TimeAwaySheet({
  visible,
  householdId,
  editing,
  initialWeek,
  periods,
  employeeName,
  onClose,
  onSaved,
}: {
  visible: boolean;
  householdId: string;
  /** The period being changed, or null for a new one. */
  editing: TimeAway | null;
  /** New period from the week page: start with that week picked (Mon lunch → next Mon lunch). */
  initialWeek?: string | null;
  periods: readonly TimeAway[];
  employeeName: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const t = d.timeAway;
  const slotName = (slot: MealSlot) => (slot === 'lunch' ? d.common.lunch : d.common.dinner);

  const [label, setLabel] = useState('');
  const [start, setStart] = useState<string | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [startSlot, setStartSlot] = useState<MealSlot>('lunch');
  const [backSlot, setBackSlot] = useState<MealSlot>('lunch');
  const [cursor, setCursor] = useState(() => ({ year: new Date().getFullYear(), month: new Date().getMonth() }));
  const [planned, setPlanned] = useState<PlannedRow[]>([]);
  const [removePlanned, setRemovePlanned] = useState(true);
  const [busy, setBusy] = useState(false);

  // Fresh form every time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    if (editing) {
      setLabel(editing.label ?? '');
      setStart(editing.start_date);
      setStartSlot(editing.start_slot);
      setBack(editing.back_date);
      setBackSlot(editing.back_slot);
    } else if (initialWeek) {
      const [y, m, day] = initialWeek.split('-').map(Number);
      setLabel('');
      setStart(initialWeek);
      setStartSlot('lunch');
      setBack(isoDate(new Date(y, m - 1, day + 7)));
      setBackSlot('lunch');
    } else {
      setLabel('');
      setStart(null);
      setBack(null);
      setStartSlot('lunch');
      setBackSlot('lunch');
    }
    const first = editing?.start_date ?? initialWeek ?? null;
    if (first) {
      const [y, m] = first.split('-').map(Number);
      setCursor({ year: y, month: m - 1 });
    } else {
      setCursor({ year: new Date().getFullYear(), month: new Date().getMonth() });
    }
    setRemovePlanned(true);
    setBusy(false);
  }, [visible, editing, initialWeek]);

  const draft =
    start && back ? { start_date: start, start_slot: startSlot, back_date: back, back_slot: backSlot } : null;
  const valid = !!draft && isValidPeriod(draft);
  const clash = draft && valid ? overlapsPeriod(periods, draft, editing?.id) : null;
  const meals = draft && valid ? periodMeals(draft) : 0;

  // Meals already planned inside the range.
  useEffect(() => {
    if (!visible || !draft || !valid) {
      setPlanned([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const weeks = periodWeeks(draft, weekStart);
      const { data: plans } = await supabase
        .from('meal_plans')
        .select('id, week_start')
        .eq('household_id', householdId)
        .in('week_start', weeks);
      const rows = (plans ?? []) as { id: string; week_start: string }[];
      if (rows.length === 0) {
        if (!cancelled) setPlanned([]);
        return;
      }
      const weekOf = new Map(rows.map((p) => [p.id, p.week_start]));
      const { data: entryRows } = await supabase
        .from('plan_entries')
        .select('id, day, slot, meal_plan_id')
        .in(
          'meal_plan_id',
          rows.map((p) => p.id)
        );
      const all = ((entryRows ?? []) as { id: string; day: number; slot: MealSlot; meal_plan_id: string }[]).map(
        (e) => ({ id: e.id, day: e.day, slot: e.slot, week_start: weekOf.get(e.meal_plan_id) ?? '' })
      );
      if (!cancelled) setPlanned(entriesInPeriod(all, draft));
    })();
    return () => {
      cancelled = true;
    };
    // The draft's fields are the real inputs; the object is rebuilt each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, householdId, start, back, startSlot, backSlot, valid]);

  /** Meals (not dishes) already planned: one per day and slot. */
  const plannedMeals = useMemo(
    () => new Set(planned.map((p) => `${p.week_start}-${p.day}-${p.slot}`)).size,
    [planned]
  );

  const tapDay = (iso: string) => {
    if (!start || back) {
      setStart(iso);
      setBack(null);
      return;
    }
    if (iso < start) {
      setStart(iso);
      return;
    }
    setBack(iso);
    if (iso === start) {
      setStartSlot('lunch');
      setBackSlot('dinner');
    }
  };

  const dateLabel = (iso: string) => {
    const [y, m, day] = iso.split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
  };

  const save = async () => {
    if (!draft || !valid || clash) return;
    setBusy(true);
    const row = { ...draft, label: label.trim() || null };
    const { error } = editing
      ? await supabase.from('household_time_away').update(row).eq('id', editing.id)
      : await supabase.from('household_time_away').insert({ ...row, household_id: householdId });
    if (error) {
      setBusy(false);
      notify(d.common.genericError, '');
      return;
    }
    if (removePlanned && planned.length > 0) {
      await supabase
        .from('plan_entries')
        .delete()
        .in(
          'id',
          planned.map((p) => p.id)
        );
    }
    markTimeAwayChanged();
    invalidateLists('plan', 'groceries');
    setBusy(false);
    onSaved();
  };

  const remove = () => {
    if (!editing) return;
    confirmDestructive({
      title: fmt(t.deleteTitle, { name: editing.label || t.fallbackName }),
      message: t.deleteBody,
      confirmLabel: t.delete,
      cancelLabel: d.common.cancel,
      onConfirm: () => {
        void (async () => {
          setBusy(true);
          const { error } = await supabase.from('household_time_away').delete().eq('id', editing.id);
          setBusy(false);
          if (error) {
            notify(d.common.genericError, '');
            return;
          }
          markTimeAwayChanged();
          invalidateLists('plan', 'groceries');
          onSaved();
        })();
      },
    });
  };

  // ---- calendar ----
  const away = colors.spineFish;
  const first = new Date(cursor.year, cursor.month, 1);
  const lead = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => monthIso(cursor.year, cursor.month, i + 1)),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weekdayLetters = d.common.days.map((name: string) => name.slice(0, 1).toUpperCase());
  const shiftMonth = (delta: number) =>
    setCursor((c) => {
      const date = new Date(c.year, c.month + delta, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });

  const segmented = (value: MealSlot, onChange: (slot: MealSlot) => void, a11y: string) => (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={a11y}
      style={{ flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: radius.control, overflow: 'hidden' }}
    >
      {(['lunch', 'dinner'] as const).map((slot) => {
        const on = value === slot;
        return (
          <Pressable
            key={slot}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(slot)}
            style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.text : colors.bg }}
          >
            <Text style={{ color: on ? colors.bg : colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}>
              {slotName(slot)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  const muted = { color: colors.textMuted, fontFamily: fonts.ui, fontSize: fontSize.meta, lineHeight: 18 } as const;

  return (
    <WeekSheet
      visible={visible}
      onClose={onClose}
      title={t.sheetTitle}
      subtitle={t.sheetSub}
      tall
      footer={
        <>
          <Button label={t.save} loading={busy} disabled={!valid || !!clash} onPress={() => void save()} />
          {editing ? <Button label={t.delete} kind="danger" disabled={busy} onPress={remove} /> : null}
        </>
      }
    >
      <View style={{ gap: 16 }}>
        <View style={{ gap: 6 }}>
          <Text style={muted}>{t.name}</Text>
          <Field value={label} onChangeText={setLabel} placeholder={t.namePlaceholder} accessibilityLabel={t.name} maxLength={60} />
        </View>

        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable accessibilityRole="button" accessibilityLabel={t.prevMonth} onPress={() => shiftMonth(-1)} hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="chevron-back" size={20} color={colors.text} />
            </Pressable>
            <Text style={{ color: colors.text, fontFamily: fonts.displaySemi, fontSize: fontSize.cardTitle }}>
              {first.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t.nextMonth} onPress={() => shiftMonth(1)} hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="chevron-forward" size={20} color={colors.text} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {[1, 2, 3, 4, 5, 6, 0].map((i) => (
              <Text key={i} style={{ flex: 1, textAlign: 'center', color: colors.textMuted, fontFamily: fonts.uiSemi, fontSize: 12 }}>
                {weekdayLetters[(i + 6) % 7]}
              </Text>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 2 }}>
            {cells.map((iso, i) => {
              if (!iso) return <View key={`e${i}`} style={{ width: `${100 / 7}%`, height: 42 }} />;
              const isStart = iso === start;
              const isBack = iso === back;
              const inside = !!start && !!back && iso > start && iso < back;
              const edge = isStart || isBack;
              const dayNum = Number(iso.slice(8));
              return (
                <Pressable
                  key={iso}
                  accessibilityRole="button"
                  accessibilityLabel={dateLabel(iso)}
                  accessibilityState={{ selected: edge || inside }}
                  onPress={() => tapDay(iso)}
                  style={{
                    width: `${100 / 7}%`,
                    height: 42,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: edge ? away : inside ? `${away}33` : 'transparent',
                    borderTopLeftRadius: isStart ? 21 : 0,
                    borderBottomLeftRadius: isStart ? 21 : 0,
                    borderTopRightRadius: isBack || (isStart && !back) ? 21 : 0,
                    borderBottomRightRadius: isBack || (isStart && !back) ? 21 : 0,
                  }}
                >
                  <Text style={{ color: edge ? '#FFFFFF' : colors.text, fontFamily: edge || inside ? fonts.uiSemi : fonts.ui, fontSize: fontSize.small }}>
                    {dayNum}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={muted}>{start && !back ? t.pickBack : !start ? t.pickHint : ''}</Text>
        </View>

        {start && back ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={muted}>{fmt(t.leave, { date: dateLabel(start) })}</Text>
              {segmented(startSlot, setStartSlot, fmt(t.leave, { date: dateLabel(start) }))}
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={muted}>{fmt(t.back, { date: dateLabel(back) })}</Text>
              {segmented(backSlot, setBackSlot, fmt(t.back, { date: dateLabel(back) }))}
            </View>
          </View>
        ) : null}

        {draft && !valid ? <Text style={{ ...muted, color: colors.danger }}>{t.invalid}</Text> : null}
        {clash ? (
          <Text style={{ ...muted, color: colors.danger }}>{fmt(t.overlap, { name: clash.label || t.fallbackName })}</Text>
        ) : null}

        {valid && !clash && plannedMeals > 0 ? (
          <View style={{ backgroundColor: colors.bgGrouped, borderRadius: radius.card, padding: 12, gap: 8 }}>
            <Text style={{ color: colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.meta }}>
              {plannedMeals === 1 ? t.plannedOne : fmt(t.plannedMany, { n: plannedMeals })}
            </Text>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              {[true, false].map((value) => (
                <Pressable
                  key={String(value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: removePlanned === value }}
                  onPress={() => setRemovePlanned(value)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}
                >
                  <Ionicons
                    name={removePlanned === value ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={colors.text}
                  />
                  <Text style={{ color: colors.text, fontFamily: fonts.ui, fontSize: fontSize.small }}>
                    {value ? t.removeThem : t.keepThem}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {valid && !clash ? (
          <Text style={muted}>
            {employeeName ? fmt(t.summary, { n: meals, name: employeeName }) : fmt(t.summaryNoEmployee, { n: meals })}
          </Text>
        ) : null}
      </View>
    </WeekSheet>
  );
}
