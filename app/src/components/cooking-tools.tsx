/**
 * Phase 1 cooking tools on the recipe page: quick scale (display only),
 * the "You were cooking this" resume card, and the household rating,
 * notes and cook history. Mockups: Phase 1 canvas, boards 2–4.
 */
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomSheetModal } from '@/components/bottom-sheet-modal';
import { Button, Hairline, LinkButton, Muted, Title } from '@/components/ui';
import { entryDate, todayKey, type LibrarySort } from '@/lib/cook-history';
import { fmt, useI18n } from '@/lib/i18n';
import { formatFactor, SCALE_STEPS } from '@/lib/quick-scale';
import { supabase } from '@/lib/supabase';
import { fonts, fontSize, minTapTarget, radius, screenPadding, useTheme } from '@/lib/theme';

// ---------------------------------------------------------------------------
// Quick scale

/** ×½ / ×1 / ×2 / ×3 / Other, above the ingredients. `factor` null = as saved (or plan-scaled). */
export function ScaleSwitch({
  factor,
  onPick,
  onOther,
  planPeople = null,
  onPickPlan,
}: {
  /** null = default: the planned meal's people if there are any, else ×1. */
  factor: number | null;
  onPick: (factor: number) => void;
  onOther: () => void;
  /** People eating the planned meal this recipe was opened from. */
  planPeople?: number | null;
  onPickPlan?: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const isStep = factor !== null && SCALE_STEPS.includes(factor);
  const segment = (label: string, on: boolean, onPress: () => void, a11y?: string) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={a11y}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 38,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: on ? colors.bg : 'transparent',
        opacity: pressed ? 0.7 : 1,
        ...(on
          ? { shadowColor: '#000000', shadowOpacity: 0.08, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 }
          : {}),
      })}
    >
      <Text style={{ color: colors.text, fontSize: fontSize.small, fontFamily: on ? fonts.uiSemi : fonts.ui }}>{label}</Text>
    </Pressable>
  );
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={d.cooking.scaleA11y}
      style={{ flexDirection: 'row', backgroundColor: colors.bgGrouped, borderRadius: 10, padding: 3 }}
    >
      {planPeople != null && onPickPlan
        ? segment(fmt(d.cooking.scaleFor, { n: planPeople }), factor === null, onPickPlan, fmt(d.cooking.scalePlanA11y, { n: planPeople }))
        : null}
      {SCALE_STEPS.map((f) =>
        segment(`×${formatFactor(f)}`, factor === null ? planPeople == null && f === 1 : factor === f, () => onPick(f))
      )}
      {segment(isStep || factor === null ? d.cooking.scaleOther : `×${formatFactor(factor)}`, factor !== null && !isStep, onOther)}
    </View>
  );
}

/** "Showing ×2. The saved recipe is still for 4." + Reset. */
export function ScaleBanner({
  factor,
  baseServings,
  onReset,
  onSaveDefault,
}: {
  factor: number;
  baseServings: number;
  onReset: () => void;
  onSaveDefault: () => void;
}) {
  const { colors, dark } = useTheme();
  const { d } = useI18n();
  const target = Math.round(baseServings * factor * 10) / 10;
  return (
    <View style={{ gap: 2 }}>
      <View
        style={{
          backgroundColor: dark ? '#3A1F1A' : '#FBEDEA',
          borderRadius: 12,
          paddingVertical: 6,
          paddingLeft: 12,
          paddingRight: 4,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <Text style={{ flex: 1, color: colors.text, fontSize: fontSize.small, lineHeight: 20, fontFamily: fonts.ui }}>
          {fmt(d.cooking.scaleShowing, { factor: formatFactor(factor), n: baseServings })}
        </Text>
        <LinkButton label={d.cooking.scaleReset} onPress={onReset} style={{ minHeight: 40, paddingHorizontal: 8 }} />
      </View>
      {Number.isInteger(target) ? (
        <LinkButton
          label={fmt(d.cooking.scaleSaveDefault, { n: target })}
          onPress={onSaveDefault}
          style={{ alignSelf: 'flex-start', minHeight: 40 }}
          textStyle={{ fontSize: fontSize.small }}
        />
      ) : null}
    </View>
  );
}

/** "How many people?" stepper, plus quick counts for the household. */
export function ScaleSheet({
  visible,
  title,
  baseServings,
  initial,
  presets,
  onClose,
  onApply,
}: {
  visible: boolean;
  title: string;
  baseServings: number;
  initial: number;
  presets: number[];
  onClose: () => void;
  onApply: (servings: number) => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const [n, setN] = useState(initial);
  useEffect(() => {
    if (visible) setN(initial);
  }, [visible, initial]);
  const stepBtn = (icon: 'remove' | 'add', label: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 56,
        height: 56,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.bg,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <Ionicons name={icon} size={24} color={colors.text} />
    </Pressable>
  );
  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      closeLabel={d.common.close}
      scrimColor="rgba(0,0,0,0.4)"
      cardStyle={{ backgroundColor: colors.bg, borderTopLeftRadius: radius.card * 3, borderTopRightRadius: radius.card * 3 }}
    >
      <SafeAreaView edges={['bottom']}>
        <View style={{ padding: screenPadding, gap: 14 }}>
          <View style={{ gap: 2 }}>
            <Muted>{title}</Muted>
            <Title>{d.cooking.scaleSheetTitle}</Title>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: colors.bgGrouped,
              borderRadius: 16,
              padding: 10,
            }}
          >
            {stepBtn('remove', d.cooking.fewer, () => setN((v) => Math.max(1, v - 1)), n <= 1)}
            <View style={{ alignItems: 'center' }}>
              <Text style={{ color: colors.text, fontSize: 40, fontFamily: fonts.display }}>{n}</Text>
              <Muted>{fmt(d.cooking.scaleServings, { factor: formatFactor(n / baseServings) })}</Muted>
            </View>
            {stepBtn('add', d.cooking.more, () => setN((v) => Math.min(99, v + 1)))}
          </View>
          {presets.length > 0 ? (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {presets.map((p) => (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  accessibilityState={{ selected: p === n }}
                  onPress={() => setN(p)}
                  style={({ pressed }) => ({
                    minHeight: 40,
                    paddingHorizontal: 14,
                    borderRadius: 999,
                    justifyContent: 'center',
                    backgroundColor: p === n ? colors.text : colors.bgGrouped,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Text style={{ color: p === n ? colors.bg : colors.text, fontSize: fontSize.small, fontFamily: fonts.uiSemi }}>
                    {fmt(d.cooking.scaleFor, { n: p })}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Button label={fmt(d.cooking.scaleShow, { n })} onPress={() => onApply(n)} />
        </View>
      </SafeAreaView>
    </BottomSheetModal>
  );
}

// ---------------------------------------------------------------------------
// Cross off: resume card

export function ResumeCard({
  step,
  totalSteps,
  ready,
  ingredientCount,
  onContinue,
  onStartOver,
}: {
  step: number;
  totalSteps: number;
  ready: number;
  ingredientCount: number;
  onContinue: () => void;
  onStartOver: () => void;
}) {
  const { d } = useI18n();
  return (
    <View style={{ backgroundColor: '#121212', borderRadius: 16, padding: 14, gap: 10 }}>
      <View style={{ gap: 2 }}>
        <Text style={{ color: '#FFFFFF', fontSize: fontSize.base, fontFamily: fonts.uiSemi }}>{d.cooking.resumeTitle}</Text>
        <Text style={{ color: '#D9D7D2', fontSize: fontSize.meta, fontFamily: fonts.ui }}>
          {fmt(d.cooking.resumeMeta, { n: step + 1, total: totalSteps, ready, count: ingredientCount })}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          onPress={onContinue}
          style={({ pressed }) => ({
            flex: 2,
            minHeight: 44,
            borderRadius: 12,
            backgroundColor: '#FFFFFF',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Text style={{ color: '#121212', fontSize: fontSize.small, fontFamily: fonts.uiSemi }}>
            {fmt(d.cooking.resumeContinue, { n: step + 1 })}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={onStartOver}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 44,
            borderRadius: 12,
            backgroundColor: '#3A3936',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Text style={{ color: '#FFFFFF', fontSize: fontSize.small, fontFamily: fonts.uiSemi }}>{d.cooking.resumeStartOver}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Round tick used for ingredients and steps on the recipe page. */
export function Tick({ on, size = 24 }: { on: boolean; size?: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: on ? 0 : 1.5,
        borderColor: colors.textMuted,
        backgroundColor: on ? colors.text : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {on ? <Ionicons name="checkmark" size={size * 0.62} color={colors.bg} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Rating, notes and cook history

export interface CookedEntry {
  date: string;
  slot: 'lunch' | 'dinner';
  eaters: number;
  guests: number;
}

/** Past days this recipe was planned (newest first). Failure-tolerant. */
export function useRecipeCookHistory(recipeId: string | null): CookedEntry[] {
  const [entries, setEntries] = useState<CookedEntry[]>([]);
  useEffect(() => {
    if (!recipeId) return;
    let cancelled = false;
    void supabase
      .from('plan_entries')
      .select('day, slot, person_ids, guest_count, meal_plans!inner(week_start)')
      .eq('recipe_id', recipeId)
      .limit(1000)
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        const today = todayKey();
        const byDate = new Map<string, CookedEntry>();
        for (const row of data as unknown as {
          day: number;
          slot: 'lunch' | 'dinner';
          person_ids: string[] | null;
          guest_count: number | null;
          meal_plans: { week_start: string };
        }[]) {
          const date = entryDate(row.meal_plans.week_start, row.day);
          if (date > today) continue;
          const prev = byDate.get(date);
          const eaters = (row.person_ids ?? []).length;
          // One cooking day: keep the biggest meal of that day.
          if (!prev || eaters + (row.guest_count ?? 0) > prev.eaters + prev.guests) {
            byDate.set(date, { date, slot: row.slot, eaters, guests: row.guest_count ?? 0 });
          }
        }
        setEntries([...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : -1)));
      });
    return () => {
      cancelled = true;
    };
  }, [recipeId]);
  return entries;
}

export function shortDate(date: string, locale: string, withYear = false): string {
  const [y, m, dd] = date.split('-').map((n) => parseInt(n, 10));
  try {
    return new Date(y, m - 1, dd).toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
    });
  } catch {
    return date;
  }
}

export function Stars({ value, size = 16 }: { value: number | null; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 1 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[1, 2, 3, 4, 5].map((i) => (
        <Ionicons key={i} name="star" size={size} color={value !== null && i <= value ? colors.accent : colors.border} />
      ))}
    </View>
  );
}

export function cookedLine(d: ReturnType<typeof useI18n>['d'], count: number): string {
  if (count === 0) return d.cooking.neverCooked;
  if (count === 1) return d.cooking.cookedOnce;
  return fmt(d.cooking.cookedTimes, { n: count });
}

/** Under the title: stars (tap to rate) · "Cooked 6 times · last on 21 Nov". */
export function RatingRow({
  rating,
  history,
  onPress,
}: {
  rating: number | null;
  history: CookedEntry[];
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const last = history[0]?.date ?? null;
  const line = [cookedLine(d, history.length), last ? fmt(d.cooking.lastCooked, { date: shortDate(last, locale) }) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${d.cooking.rateA11y}. ${rating ? fmt(d.cooking.starsA11y, { n: rating }) : d.cooking.notRated}. ${line}`}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', minHeight: 36, opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ backgroundColor: colors.bgGrouped, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 }}>
        <Stars value={rating} />
      </View>
      <Muted>{line}</Muted>
    </Pressable>
  );
}

/** "Our notes" card above the ingredients. Hidden when there is no note. */
export function NotesCard({
  note,
  byName,
  at,
  onEdit,
}: {
  note: string;
  byName: string | null;
  at: string | null;
  onEdit: () => void;
}) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const meta = [byName, at ? shortDate(at.slice(0, 10), locale) : null].filter(Boolean).join(' · ');
  return (
    <View style={{ backgroundColor: colors.bgGrouped, borderRadius: 14, padding: 14, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.text, fontSize: fontSize.base, fontFamily: fonts.uiSemi }}>{d.cooking.ourNotes}</Text>
        <LinkButton label={d.cooking.editNote} onPress={onEdit} style={{ minHeight: 32 }} textStyle={{ fontSize: fontSize.small }} />
      </View>
      <Text style={{ color: colors.text, fontSize: fontSize.base, lineHeight: 23, fontFamily: fonts.ui }}>{note}</Text>
      {meta ? <Muted>{meta}</Muted> : null}
    </View>
  );
}

/** "How was it?": rating, note for next time, cooked list. */
export function RatingSheet({
  visible,
  title,
  rating,
  note,
  history,
  onClose,
  onSave,
}: {
  visible: boolean;
  title: string;
  rating: number | null;
  note: string;
  history: CookedEntry[];
  onClose: () => void;
  onSave: (rating: number | null, note: string) => Promise<boolean>;
}) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const [value, setValue] = useState<number | null>(rating);
  const [text, setText] = useState(note);
  const [showAll, setShowAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setValue(rating);
    setText(note);
    setShowAll(false);
    setFailed(false);
  }, [visible, rating, note]);
  const shown = showAll ? history : history.slice(0, 3);
  const save = async () => {
    setSaving(true);
    setFailed(false);
    const ok = await onSave(value, text.trim());
    setSaving(false);
    if (ok) onClose();
    else setFailed(true);
  };
  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      closeLabel={d.common.close}
      scrimColor="rgba(0,0,0,0.4)"
      cardStyle={{ backgroundColor: colors.bg, borderTopLeftRadius: radius.card * 3, borderTopRightRadius: radius.card * 3, maxHeight: '90%' }}
    >
      <SafeAreaView edges={['bottom']}>
        <View style={{ padding: screenPadding, gap: 12 }}>
          <View style={{ gap: 2 }}>
            <Muted>{title}</Muted>
            <Title>{d.cooking.howWasIt}</Title>
          </View>
          <View accessibilityRole="radiogroup" accessibilityLabel={d.cooking.rateA11y} style={{ flexDirection: 'row', gap: 6 }}>
            {[1, 2, 3, 4, 5].map((i) => (
              <Pressable
                key={i}
                accessibilityRole="radio"
                accessibilityState={{ checked: value === i }}
                accessibilityLabel={fmt(d.cooking.starsA11y, { n: i })}
                onPress={() => setValue(value === i ? null : i)}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 52,
                  borderRadius: 12,
                  backgroundColor: colors.bgGrouped,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Ionicons name="star" size={26} color={value !== null && i <= value ? colors.accent : colors.border} />
              </Pressable>
            ))}
          </View>
          <Muted>{d.cooking.ratingHint}</Muted>
          <Text nativeID="rating-note-label" style={{ color: colors.text, fontSize: fontSize.small, fontFamily: fonts.uiSemi }}>
            {d.cooking.noteLabel}
          </Text>
          <TextInput
            accessibilityLabel={d.cooking.noteLabel}
            accessibilityLabelledBy="rating-note-label"
            value={text}
            onChangeText={setText}
            multiline
            placeholder={d.cooking.notePlaceholder}
            placeholderTextColor={colors.textMuted}
            style={{
              minHeight: 96,
              maxHeight: 180,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 14,
              padding: 12,
              color: colors.text,
              fontSize: 16,
              fontFamily: fonts.ui,
              textAlignVertical: 'top',
            }}
          />
          {history.length > 0 ? (
            <View style={{ gap: 4 }}>
              <Text style={{ color: colors.textMuted, fontSize: fontSize.eyebrow, letterSpacing: 1.2, textTransform: 'uppercase', fontFamily: fonts.uiSemi }}>
                {cookedLine(d, history.length)}
              </Text>
              <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 14 }}>
                {shown.map((e, i) => (
                  <View key={e.date}>
                    {i > 0 ? <Hairline /> : null}
                    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
                      <Text style={{ flex: 1, color: colors.text, fontSize: fontSize.small, fontFamily: fonts.ui }}>
                        {`${shortDate(e.date, locale, true)} · ${e.slot === 'lunch' ? d.common.lunch : d.common.dinner}`}
                      </Text>
                      <Muted>{e.guests > 0 ? `${e.eaters} + ${e.guests}` : String(e.eaters || '')}</Muted>
                    </View>
                  </View>
                ))}
                {history.length > 3 && !showAll ? (
                  <>
                    <Hairline />
                    <LinkButton label={fmt(d.cooking.seeAll, { n: history.length })} onPress={() => setShowAll(true)} style={{ minHeight: minTapTarget - 4 }} />
                  </>
                ) : null}
              </View>
            </View>
          ) : null}
          {failed ? <Text style={{ color: colors.danger, fontSize: fontSize.small, fontFamily: fonts.uiSemi }}>{d.cooking.saveFailed}</Text> : null}
          <Button label={d.cooking.save} onPress={() => void save()} loading={saving} />
        </View>
      </SafeAreaView>
    </BottomSheetModal>
  );
}

// ---------------------------------------------------------------------------
// Library: stars + "6× · 21 Nov" under each row, and the sort sheet

export function LibraryStatsLine({
  rating,
  count,
  last,
}: {
  rating: number | null;
  count: number;
  last: string | null;
}) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  if (!rating && count === 0) return null;
  const bits: string[] = [];
  if (count > 0) bits.push(fmt(d.cooking.timesShort, { n: count }));
  if (last) bits.push(shortDate(last, locale));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {rating ? <Stars value={rating} size={12} /> : null}
      {bits.length ? (
        <Text style={{ color: colors.textMuted, fontSize: 12, fontFamily: fonts.ui }}>{bits.join(' · ')}</Text>
      ) : null}
    </View>
  );
}

const SORTS: LibrarySort[] = ['recent', 'rated', 'cooked', 'stale', 'quick'];

export function sortName(d: ReturnType<typeof useI18n>['d'], sort: LibrarySort): string {
  return {
    recent: d.cooking.sortRecent,
    rated: d.cooking.sortRated,
    cooked: d.cooking.sortCooked,
    stale: d.cooking.sortStale,
    quick: d.cooking.sortQuick,
  }[sort];
}

export function SortSheet({
  visible,
  value,
  onPick,
  onClose,
}: {
  visible: boolean;
  value: LibrarySort;
  onPick: (sort: LibrarySort) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      closeLabel={d.common.close}
      scrimColor="rgba(0,0,0,0.4)"
      cardStyle={{ backgroundColor: colors.bg, borderTopLeftRadius: radius.card * 3, borderTopRightRadius: radius.card * 3 }}
    >
      <SafeAreaView edges={['bottom']}>
        <View style={{ padding: screenPadding, gap: 4 }}>
          <Title>{d.cooking.sortTitle}</Title>
          {SORTS.map((s) => (
            <Pressable
              key={s}
              accessibilityRole="radio"
              accessibilityState={{ selected: s === value }}
              onPress={() => {
                onPick(s);
                onClose();
              }}
              style={({ pressed }) => ({
                minHeight: minTapTarget,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Text style={{ color: colors.text, fontSize: fontSize.base, fontFamily: s === value ? fonts.uiSemi : fonts.ui }}>
                {sortName(d, s)}
              </Text>
              {s === value ? <Ionicons name="checkmark" size={20} color={colors.accent} /> : null}
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </BottomSheetModal>
  );
}
