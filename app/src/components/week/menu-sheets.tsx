// Menus (week-plan ideas, board 3): "Use a menu" lays a saved menu onto the
// shown week; "Save this week as a menu" names and saves the week's meals.

import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, Text, View, type GestureResponderEvent } from 'react-native';

import { Button, Eyebrow, Field, Muted } from '@/components/ui';
import { WeekSheet } from '@/components/week/sheet';
import { fmt, useI18n } from '@/lib/i18n';
import { anchorFromEvent, pickOption } from '@/lib/options';
import { fonts, fontSize, minTapTarget, useTheme } from '@/lib/theme';
import { cellKey, type MenuSlot } from '@/lib/week-moves';

export interface MenuSlotView extends MenuSlot {
  /** "Tortellini de espinaca + Ensalada" */
  title: string;
  /** "Family cooks" / "Employee cooks" / "Marc: Leftovers of …" */
  sub: string | null;
}

export function UseMenuSheet({
  visible,
  name,
  shape,
  weekLabel,
  slots,
  busy,
  onAdd,
  onDelete,
  onClose,
}: {
  visible: boolean;
  name: string;
  /** "5 dinners" */
  shape: string;
  /** "14 – 20 Dec" */
  weekLabel: string;
  slots: MenuSlotView[];
  busy: boolean;
  onAdd: (slots: MenuSlotView[]) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const t = d.weekPage;
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (visible) setChosen(new Set(slots.filter((s) => s.state === 'add').map(cellKey)));
    // Reset only when the sheet opens or the menu changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, name]);

  const picked = slots.filter((s) => s.state === 'add' && chosen.has(cellKey(s)));
  const skipLabel = (s: MenuSlotView) =>
    s.state === 'planned' ? t.skipPlanned : s.state === 'out' ? t.skipOut : s.state === 'past' ? t.skipPast : null;
  const more = (e: GestureResponderEvent) =>
    pickOption({
      title: name,
      cancelLabel: d.common.cancel,
      anchor: anchorFromEvent(e),
      options: [{ label: t.deleteMenu, destructive: true, onPress: onDelete }],
    });

  return (
    <WeekSheet
      visible={visible}
      onClose={onClose}
      title={name}
      subtitle={`${fmt(t.useMenuEyebrow, { shape })} · ${weekLabel}`}
      headerRight={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.menuMoreA11y}
          onPress={more}
          style={{ width: minTapTarget, height: minTapTarget, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
        </Pressable>
      }
      footer={
        <Button
          label={picked.length === 1 ? t.addMealsOne : fmt(t.addMealsMany, { n: picked.length })}
          disabled={picked.length === 0}
          loading={busy}
          onPress={() => onAdd(picked)}
        />
      }
    >
      {slots.map((s) => {
        const skip = skipLabel(s);
        const on = !skip && chosen.has(cellKey(s));
        const label = `${d.common.days[s.day]!.slice(0, 3)} ${(s.slot === 'lunch' ? d.common.lunch : d.common.dinner).toLowerCase()}`;
        return (
          <Pressable
            key={cellKey(s)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled: !!skip }}
            disabled={!!skip}
            onPress={() =>
              setChosen((prev) => {
                const next = new Set(prev);
                const key = cellKey(s);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
              })
            }
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              minHeight: 56,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
            }}
          >
            <Text style={{ width: 64, color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.meta }}>{label}</Text>
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                numberOfLines={2}
                style={{ color: skip ? colors.textMuted : colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}
              >
                {s.title}
              </Text>
              <Muted numberOfLines={1} style={{ fontSize: 12 }}>
                {skip ?? s.sub ?? ''}
              </Muted>
            </View>
            <Ionicons
              name={on ? 'checkbox' : 'square-outline'}
              size={24}
              color={skip ? colors.border : on ? colors.text : colors.textMuted}
            />
          </Pressable>
        );
      })}
      <Muted style={{ paddingTop: 8 }}>{t.useMenuNote}</Muted>
    </WeekSheet>
  );
}

export function SaveMenuSheet({
  visible,
  shape,
  busy,
  onSave,
  onClose,
}: {
  visible: boolean;
  shape: string;
  busy: boolean;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const { d } = useI18n();
  const t = d.weekPage;
  const [name, setName] = useState('');
  useEffect(() => {
    if (visible) setName('');
  }, [visible]);
  const ready = name.trim().length > 0;
  return (
    <WeekSheet
      visible={visible}
      onClose={onClose}
      title={t.saveMenuTitle}
      footer={<Button label={t.saveMenuButton} disabled={!ready} loading={busy} onPress={() => onSave(name)} />}
    >
      <Field
        value={name}
        onChangeText={setName}
        placeholder={t.saveMenuPlaceholder}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={() => {
          if (ready) onSave(name);
        }}
      />
      <Eyebrow style={{ paddingTop: 4 }}>{t.menusSection}</Eyebrow>
      <Muted>{fmt(t.saveMenuHint, { shape })}</Muted>
    </WeekSheet>
  );
}
