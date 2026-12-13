import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { PlannerPanel } from '@/components/change-meal-panel';
import { Button, Muted } from '@/components/ui';
import type { DishFlag, LimitGroup } from '@/lib/food-limits';
import { HEALTH_TARGETS, type HealthReport, type HealthTarget } from '@/lib/healthy-week';
import { fmt, useI18n } from '@/lib/i18n';
import type { UsualInfo } from '@/lib/plan-habits';
import { fonts, fontSize, useTheme } from '@/lib/theme';

/** Warm orange for food-limit flags (text and fill pass 4.5:1 on each other). */
export const LIMIT_FG = '#8A3A16';
export const LIMIT_BG = '#FBEDE3';
const OK_FG = '#3F5A2A';

type TasteDict = ReturnType<typeof useI18n>['d']['taste'];

export function groupName(t: TasteDict, group: LimitGroup, lower = false): string {
  const label = {
    lactose: t.groupLactose,
    gluten: t.groupGluten,
    nuts: t.groupNuts,
    shellfish: t.groupShellfish,
    egg: t.groupEgg,
    pork: t.groupPork,
  }[group];
  return lower ? label.toLowerCase() : label;
}

export function targetLabel(t: TasteDict, target: HealthTarget): string {
  return { pulses: t.pulses, fish: t.fish, meat: t.meat, processed: t.processed, veg: t.veg }[target];
}

/** "Pulses 3 of 4", "Fish 3 ✓", "Meat 4, max 3", "Veg every meal ✓". */
export function healthChipLabel(t: TasteDict, line: HealthReport['lines'][number]): string {
  if (line.target === 'veg') return line.ok ? t.vegOk : fmt(t.vegMiss, { count: line.count, of: line.of });
  const label = targetLabel(t, line.target);
  if (line.ok) return fmt(t.chipOk, { label, count: line.count });
  return fmt(line.target === 'meat' || line.target === 'processed' ? t.chipMax : t.chipMin, { label, count: line.count, of: line.of });
}

const DOT: Record<HealthTarget, (c: ReturnType<typeof useTheme>['colors']) => string> = {
  pulses: (c) => c.spineLegume,
  fish: (c) => c.spineFish,
  meat: (c) => c.spineMeat,
  processed: (c) => c.textMuted,
  veg: (c) => c.spineVeg,
};

/** The summary chips used on the proposal card. */
export function HealthChips({ report }: { report: HealthReport }) {
  const { colors } = useTheme();
  const { d } = useI18n();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {report.lines.map((line) => (
        <View
          key={line.target}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 14,
            backgroundColor: line.ok ? colors.bgGrouped : LIMIT_BG,
          }}
        >
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: DOT[line.target](colors) }} />
          <Text style={{ color: line.ok ? colors.text : LIMIT_FG, fontFamily: line.ok ? fonts.uiMedium : fonts.uiSemi, fontSize: fontSize.meta }}>
            {healthChipLabel(d.taste, line)}
          </Text>
        </View>
      ))}
    </View>
  );
}

export interface HealthSwapView {
  key: string;
  target: HealthTarget;
  meal: string;
  fromTitle: string;
  toTitle: string;
}

/** Healthy week sheet: the five targets and one suggested swap per miss. */
export function HealthSheet({
  report,
  range,
  swaps,
  noVegMeals,
  onSwap,
  onOtherOptions,
  onClose,
}: {
  report: HealthReport;
  range: string;
  swaps: HealthSwapView[];
  noVegMeals: string[];
  onSwap: (key: string) => void;
  onOtherOptions: (key: string) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const t = d.taste;
  const rule: Record<HealthTarget, string> = {
    pulses: t.pulsesRule,
    fish: t.fishRule,
    meat: t.meatRule,
    processed: t.processedRule,
    veg: t.vegRule,
  };
  return (
    <PlannerPanel title={t.healthSheetTitle} subtitle={fmt(t.healthSheetSub, { range })} onClose={onClose} footer={<Button label={t.keepWeek} kind="secondary" onPress={onClose} />}>
      <View>
        {HEALTH_TARGETS.map((target, i) => {
          const line = report.lines.find((l) => l.target === target);
          if (!line) return null;
          return (
            <View
              key={target}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: i < HEALTH_TARGETS.length - 1 ? 1 : 0, borderBottomColor: colors.border }}
            >
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: DOT[target](colors) }} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>{targetLabel(t, target)}</Text>
                <Muted>{rule[target]}</Muted>
              </View>
              <Text style={{ color: line.ok ? OK_FG : LIMIT_FG, fontFamily: fonts.uiSemi, fontSize: fontSize.meta }}>
                {line.ok ? `${line.count} ✓` : `${line.count} / ${line.of}`}
              </Text>
            </View>
          );
        })}
      </View>
      {noVegMeals.length > 0 ? <Muted>{fmt(t.noVegLine, { meals: noVegMeals.join(', ') })}</Muted> : null}
      {swaps.map((swap) => (
        <View key={swap.key} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, gap: 10 }}>
          <Text style={{ color: colors.textMuted, fontFamily: fonts.uiSemi, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' }}>
            {t.suggestedSwap}
          </Text>
          <View style={{ gap: 2 }}>
            <Muted>{swap.meal}</Muted>
            <Text style={{ color: colors.textMuted, fontFamily: fonts.uiMedium, fontSize: fontSize.small, textDecorationLine: 'line-through' }}>{swap.fromTitle}</Text>
            <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.base }}>{swap.toTitle}</Text>
            <Muted>{fmt(t.swapReason, { label: targetLabel(t, swap.target) })}</Muted>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label={t.swapIt} onPress={() => onSwap(swap.key)} style={{ flex: 1 }} />
            <Button label={t.otherOptions} kind="secondary" onPress={() => onOtherOptions(swap.key)} style={{ flex: 1 }} />
          </View>
        </View>
      ))}
      {swaps.length === 0 && report.met === report.lines.length ? <Muted>{t.allMet}</Muted> : null}
    </PlannerPanel>
  );
}

export type LimitChoice = 'all' | 'plate' | 'keep';

/** One meal that breaks someone's food limit: swap for everyone, own dish, or keep. */
export function LimitFixSheet({
  meal,
  title,
  flags,
  plateTitle,
  initial,
  busy,
  onDone,
  onClose,
}: {
  meal: string;
  title: string;
  flags: DishFlag[];
  /** Best dish for the person instead, or null when none fits. */
  plateTitle: string | null;
  initial: LimitChoice;
  busy: boolean;
  onDone: (choice: LimitChoice) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const t = d.taste;
  const fixable = flags.every((f) => f.fixable);
  const [choice, setChoice] = useState<LimitChoice>(initial === 'all' && !fixable ? (plateTitle ? 'plate' : 'keep') : initial);
  const who = [...new Set(flags.map((f) => f.name))].join(', ');
  const group = flags[0] ? groupName(t, flags[0].group, true) : '';
  const options: { value: LimitChoice; label: string; hint: string; disabled: boolean }[] = [
    { value: 'all', label: t.fixAll, hint: fixable ? t.fixAllSub : t.fixAllBlocked, disabled: !fixable },
    {
      value: 'plate',
      label: fmt(t.fixPlate, { who }),
      hint: plateTitle ? fmt(t.fixPlateSub, { dish: plateTitle, who }) : fmt(t.fixPlateNone, { group }),
      disabled: !plateTitle,
    },
    { value: 'keep', label: t.fixKeep, hint: t.fixKeepSub, disabled: false },
  ];
  return (
    <PlannerPanel title={title} subtitle={meal} onClose={onClose} footer={<Button label={t.done} loading={busy} onPress={() => onDone(choice)} />}>
      {flags.map((flag) => (
        <View key={`${flag.personId}-${flag.group}`} style={{ gap: 6 }}>
          <Text style={{ color: LIMIT_FG, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}>
            {fmt(flag.hits.length === 1 ? t.fixAvoidsOne : t.fixAvoids, { who: flag.name, group: groupName(t, flag.group, true), n: flag.hits.length })}
          </Text>
          {flag.hits.map((hit, i) => (
            <View
              key={`${hit.line}-${i}`}
              style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 7, borderBottomWidth: i < flag.hits.length - 1 ? 1 : 0, borderBottomColor: colors.border }}
            >
              <Text style={{ flex: 1, color: colors.text, fontFamily: fonts.ui, fontSize: fontSize.meta }}>{hit.line}</Text>
              <Text style={{ flex: 1, textAlign: 'right', color: LIMIT_FG, fontFamily: fonts.uiSemi, fontSize: fontSize.meta }}>
                {hit.swap ? `→ ${hit.swap}` : t.noSwap}
              </Text>
            </View>
          ))}
        </View>
      ))}
      <Text style={{ color: colors.textMuted, fontFamily: fonts.uiSemi, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' }}>{t.fixHow}</Text>
      {options.map((opt) => {
        const selected = choice === opt.value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: opt.disabled }}
            disabled={opt.disabled}
            onPress={() => setChoice(opt.value)}
            style={{
              flexDirection: 'row',
              gap: 10,
              alignItems: 'flex-start',
              padding: 12,
              borderRadius: 14,
              borderWidth: selected ? 2 : 1,
              borderColor: selected ? colors.accent : colors.border,
              opacity: opt.disabled ? 0.5 : 1,
            }}
          >
            <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? colors.accent : colors.textMuted} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>{opt.label}</Text>
              <Muted>{opt.hint}</Muted>
            </View>
          </Pressable>
        );
      })}
    </PlannerPanel>
  );
}

/** Why a dish carries the "Usual" tag, with pin / mute actions. */
export function UsualSheet({
  dish,
  meal,
  info,
  pinned,
  onPin,
  onUnpin,
  onMute,
  onClose,
}: {
  dish: string;
  meal: string;
  info: UsualInfo;
  pinned: boolean;
  onPin: () => void;
  onUnpin: () => void;
  onMute: () => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const t = d.taste;
  return (
    <PlannerPanel
      title={fmt(t.usualTitle, { dish })}
      subtitle={meal}
      onClose={onClose}
      footer={
        pinned ? (
          <Button label={t.unpin} kind="secondary" onPress={onUnpin} />
        ) : (
          <>
            <Button label={t.addRoutine} onPress={onPin} />
            <Button label={t.notHabit} kind="secondary" onPress={onMute} />
          </>
        )
      }
    >
      {info.count > 0 ? (
        <Text style={{ color: colors.text, fontFamily: fonts.ui, fontSize: fontSize.small, lineHeight: 20 }}>
          {fmt(t.usualBody, { meal: meal.toLowerCase(), count: info.count, weeks: info.weeks })}
        </Text>
      ) : null}
      {info.recent.length > 0 ? (
        <View style={{ gap: 6, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12 }}>
          <View
            accessible
            accessibilityLabel={fmt(t.usualBody, { meal: meal.toLowerCase(), count: info.recent.filter(Boolean).length, weeks: info.recent.length })}
            style={{ flexDirection: 'row', justifyContent: 'space-between' }}
          >
            {info.recent.map((had, i) => (
              <View
                key={i}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: had ? colors.text : 'transparent',
                  borderWidth: had ? 0 : 2,
                  borderColor: colors.border,
                }}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Muted>{fmt(t.legendOld, { n: info.recent.length })}</Muted>
            <Muted>{t.legendNew}</Muted>
          </View>
        </View>
      ) : null}
      <Muted>{fmt(t.legendFilled, { dish })}</Muted>
      {pinned ? (
        <Text style={{ color: colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}>{t.usualPinned}</Text>
      ) : (
        <View style={{ gap: 4 }}>
          <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>{t.makeRule}</Text>
          <Muted>{fmt(t.makeRuleBody, { meal, dish })}</Muted>
        </View>
      )}
    </PlannerPanel>
  );
}
