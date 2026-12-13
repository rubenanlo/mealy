// Top bar of the week page, shared by Day, Week and Month: a row of chips
// (label on top, meal count under it) that keeps the selected chip in view,
// the Day / Week / Month switch with a sliding thumb, and the motion used
// when the page changes view or period.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { type LayoutChangeEvent, Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { fmt, useI18n } from '@/lib/i18n';
import { useReducedMotion } from '@/lib/motion';
import { countEntries, type EntryDay } from '@/lib/period-chips';
import { supabase } from '@/lib/supabase';
import { fonts, fontSize, screenPadding, useTheme } from '@/lib/theme';

export interface PeriodChip {
  key: string;
  label: string;
  sub: string;
  selected: boolean;
  onPress: () => void;
}

/** Horizontal chip row; scrolls so the selected chip stays in view. */
export function PeriodBar({ chips, lead }: { chips: PeriodChip[]; lead?: ReactNode }) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const scroll = useRef<ScrollView>(null);
  const offsets = useRef(new Map<string, { x: number; width: number }>());
  const [barWidth, setBarWidth] = useState(0);
  const placed = useRef(false);
  const selectedKey = chips.find((c) => c.selected)?.key;

  const reveal = (animated: boolean) => {
    const spot = selectedKey ? offsets.current.get(selectedKey) : undefined;
    if (!spot || !barWidth) return;
    const x = Math.max(0, spot.x - (barWidth - spot.width) / 2);
    scroll.current?.scrollTo({ x, animated });
    placed.current = true;
  };
  useEffect(() => {
    reveal(placed.current);
    // Re-centre when the selection or the bar's size changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, barWidth]);

  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      onLayout={(e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width)}
      style={{ marginHorizontal: -screenPadding }}
      contentContainerStyle={{ gap: 8, paddingHorizontal: screenPadding }}
    >
      {lead}
      {chips.map((chip) => (
        <Pressable
          key={chip.key}
          accessibilityRole="button"
          accessibilityState={{ selected: chip.selected }}
          accessibilityLabel={fmt(d.components.weekChipA11y, { label: chip.label, sub: chip.sub })}
          onPress={chip.onPress}
          onLayout={(e) => {
            const { x, width } = e.nativeEvent.layout;
            offsets.current.set(chip.key, { x, width });
            if (chip.selected && !placed.current) reveal(false);
          }}
          style={({ pressed }) => ({
            minWidth: 92,
            minHeight: 50,
            paddingHorizontal: 12,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1,
            backgroundColor: chip.selected ? colors.text : pressed ? colors.cardPressed : 'transparent',
            borderWidth: chip.selected ? 0 : 1,
            borderColor: colors.border,
          })}
        >
          <Text style={{ color: chip.selected ? colors.bg : colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.meta }}>
            {chip.label}
          </Text>
          <Text
            style={{
              color: chip.selected ? colors.bg : colors.textMuted,
              opacity: chip.selected ? 0.8 : 1,
              fontFamily: fonts.ui,
              fontSize: fontSize.eyebrow,
            }}
          >
            {chip.sub}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/**
 * Planned entries per day and per month for the given weeks, for the Day
 * and Month chips. `ready` turns true once the first answer is in.
 */
export function usePeriodCounts(householdId: string | null | undefined, weeks: string[], enabled: boolean, refreshKey = 0) {
  const [state, setState] = useState<{ key: string; byDay: Map<string, number>; byMonth: Map<string, number> } | null>(
    null
  );
  const key = weeks.join(',');
  useEffect(() => {
    if (!enabled || !householdId || weeks.length === 0) return;
    let cancelled = false;
    void supabase
      .from('meal_plans')
      .select('week_start, plan_entries(day)')
      .eq('household_id', householdId)
      .in('week_start', weeks)
      .then(({ data }) => {
        if (cancelled) return;
        const rows: EntryDay[] = [];
        for (const plan of (data ?? []) as { week_start: string; plan_entries: { day: number }[] | null }[]) {
          for (const e of plan.plan_entries ?? []) rows.push({ week_start: plan.week_start, day: e.day });
        }
        setState({ key, ...countEntries(rows) });
      });
    return () => {
      cancelled = true;
    };
    // `key` stands in for the weeks array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId, key, enabled, refreshKey]);
  return {
    byDay: state?.byDay ?? new Map<string, number>(),
    byMonth: state?.byMonth ?? new Map<string, number>(),
    ready: state !== null,
  };
}

export type Motion = 'none' | 'fade' | 'zoomIn' | 'zoomOut' | 'next' | 'prev';

const MOTION_MS = 280;

/**
 * Plays `motion` when it mounts. Give it a `key` per view or period so a
 * change remounts it: Day zooms in from Week, Month zooms out, and stepping
 * to the next or previous period slides. Reduce Motion: fade only.
 */
export function MotionPane({ motion, children }: { motion: Motion; children: ReactNode }) {
  const reduced = useReducedMotion();
  const kind = reduced && motion !== 'none' ? 'fade' : motion;
  const progress = useSharedValue(kind === 'none' ? 1 : 0);
  useEffect(() => {
    if (kind === 'none') return;
    progress.value = withTiming(1, {
      duration: kind === 'fade' ? 220 : MOTION_MS,
      easing: Easing.out(Easing.cubic),
    });
    // Runs once per mount; the pane is keyed by its view or period.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const style = useAnimatedStyle(() => {
    const p = progress.value;
    const rest = 1 - p;
    if (kind === 'zoomIn') return { opacity: p, transform: [{ scale: 0.94 + 0.06 * p }] };
    if (kind === 'zoomOut') return { opacity: p, transform: [{ scale: 1.06 - 0.06 * p }] };
    if (kind === 'next') return { opacity: p, transform: [{ translateX: 32 * rest }] };
    if (kind === 'prev') return { opacity: p, transform: [{ translateX: -32 * rest }] };
    return { opacity: p };
  });
  return <Animated.View style={[{ gap: 14 }, style]}>{children}</Animated.View>;
}

/** Day / Week / Month switch whose white thumb slides to the chosen view. */
export function ViewSwitch<V extends string>({
  views,
  value,
  labels,
  a11y,
  onChange,
}: {
  views: readonly V[];
  value: V;
  labels: Record<V, string>;
  a11y: (label: string) => string;
  onChange: (view: V) => void;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, views.indexOf(value));
  const slot = width > 0 ? (width - 6) / views.length : 0;
  const left = useSharedValue(3 + index * slot);
  useEffect(() => {
    const target = 3 + index * slot;
    left.value = reduced || !slot ? target : withTiming(target, { duration: 240, easing: Easing.out(Easing.cubic) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, slot, reduced]);
  const thumbStyle = useAnimatedStyle(() => ({ left: left.value }));

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ flex: 1, flexDirection: 'row', padding: 3, borderRadius: 12, backgroundColor: colors.bgGrouped }}
    >
      {slot > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            { position: 'absolute', top: 3, bottom: 3, width: slot, borderRadius: 9, backgroundColor: colors.bg },
            thumbStyle,
          ]}
        />
      ) : null}
      {views.map((v) => {
        const on = v === value;
        return (
          <Pressable
            key={v}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={a11y(labels[v])}
            onPress={() => onChange(v)}
            style={{
              flex: 1,
              minHeight: 38,
              borderRadius: 9,
              alignItems: 'center',
              justifyContent: 'center',
              // Until the switch is measured, paint the selected one directly.
              backgroundColor: on && slot === 0 ? colors.bg : 'transparent',
            }}
          >
            <Text style={{ color: colors.text, fontFamily: on ? fonts.uiSemi : fonts.ui, fontSize: fontSize.small }}>
              {labels[v]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
