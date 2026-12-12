// "Move 2 meals to" / "Copy 2 meals to" (week-plan ideas, board 2): the
// week as a grid of lunch and dinner slots; tap targets in order.

import { Pressable, Text, View } from 'react-native';

import { Button, LinkButton, Muted } from '@/components/ui';
import { WeekSheet } from '@/components/week/sheet';
import { fmt, useI18n } from '@/lib/i18n';
import type { MealSlot } from '@/lib/plan';
import { fonts, fontSize, radius, useTheme } from '@/lib/theme';
import { WEEK_SLOTS } from '@/lib/week-page';
import { cellKey, type Cell } from '@/lib/week-moves';

export interface PickerCell extends Cell {
  /** Main dish title, or null when empty. */
  title: string | null;
  /** Can't be picked (past, everyone out, or taken while copying). */
  disabled: boolean;
  /** Short reason shown in a disabled empty cell ("Going out"). */
  note?: string | null;
}

export function SlotPickerSheet({
  visible,
  mode,
  sources,
  cells,
  dayLabel,
  picks,
  onPick,
  onClear,
  onConfirm,
  busy,
  onClose,
}: {
  visible: boolean;
  mode: 'move' | 'copy';
  sources: Cell[];
  cells: PickerCell[];
  dayLabel: (day: number) => string;
  picks: Cell[];
  onPick: (cell: Cell) => void;
  onClear: () => void;
  onConfirm: () => void;
  busy: boolean;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const t = d.weekPage;
  const n = sources.length;
  const title =
    mode === 'move'
      ? n === 1
        ? t.moveTitleOne
        : fmt(t.moveTitleMany, { n })
      : n === 1
        ? t.copyTitleOne
        : fmt(t.copyTitleMany, { n });
  const slotLabel = (slot: MealSlot) => (slot === 'lunch' ? d.common.lunch : d.common.dinner);
  const pickIndex = (c: Cell) => picks.findIndex((p) => cellKey(p) === cellKey(c));
  const isSource = (c: Cell) => sources.some((s) => cellKey(s) === cellKey(c));
  const ready = picks.length === n;

  return (
    <WeekSheet
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={fmt(t.pickedCount, { picked: picks.length, n })}
      tall
      footer={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {picks.length > 0 ? <LinkButton label={t.clearPicks} onPress={onClear} /> : null}
          <View style={{ flex: 1 }}>
            <Button
              label={mode === 'move' ? t.selMove : t.selCopy}
              disabled={!ready}
              loading={busy}
              onPress={onConfirm}
            />
          </View>
        </View>
      }
    >
      <Muted>{fmt(mode === 'move' ? t.moveHint : t.copyHint, { n })}</Muted>
      {Array.from({ length: 7 }, (_, day) => (
        <View key={day} style={{ flexDirection: 'row', alignItems: 'stretch', gap: 8 }}>
          <Text style={{ width: 44, paddingTop: 14, color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.meta }}>
            {dayLabel(day)}
          </Text>
          {WEEK_SLOTS.map((slot) => {
            const cell = cells.find((c) => c.day === day && c.slot === slot);
            if (!cell) return <View key={slot} style={{ flex: 1 }} />;
            const index = pickIndex(cell);
            const picked = index >= 0;
            const source = isSource(cell);
            const disabled = cell.disabled || (!picked && picks.length >= n);
            return (
              <Pressable
                key={slot}
                accessibilityRole="button"
                accessibilityState={{ selected: picked, disabled: cell.disabled }}
                accessibilityLabel={`${dayLabel(day)} ${slotLabel(slot)}${cell.title ? `, ${cell.title}` : ''}`}
                disabled={disabled && !picked}
                onPress={() => onPick(cell)}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 52,
                  padding: 8,
                  borderRadius: radius.card,
                  borderWidth: picked ? 2 : 1,
                  borderStyle: cell.title || picked ? 'solid' : 'dashed',
                  borderColor: picked ? colors.text : colors.border,
                  backgroundColor: picked ? colors.bgGrouped : pressed ? colors.cardPressed : 'transparent',
                  opacity: cell.disabled ? 0.4 : 1,
                  gap: 2,
                })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ flex: 1, color: colors.textMuted, fontFamily: fonts.uiSemi, fontSize: 10, letterSpacing: 1 }}>
                    {slotLabel(slot).toUpperCase()}
                    {source ? ` · ${t.moving}` : ''}
                  </Text>
                  {picked ? (
                    <View
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 10,
                        backgroundColor: colors.text,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ color: colors.bg, fontFamily: fonts.uiSemi, fontSize: 11 }}>{index + 1}</Text>
                    </View>
                  ) : null}
                </View>
                <Text
                  numberOfLines={2}
                  style={{ color: cell.title ? colors.text : colors.textMuted, fontFamily: fonts.ui, fontSize: 12 }}
                >
                  {cell.title ?? cell.note ?? '—'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </WeekSheet>
  );
}
