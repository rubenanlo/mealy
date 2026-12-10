import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, LayoutAnimation, Platform, Pressable, Switch, Text, UIManager, View } from 'react-native';

import { GuestStepper } from '@/components/guest-stepper';
import { PersonChip, type PersonLike } from '@/components/person-chip';
import { RecipeImage } from '@/components/recipe-cards';
import { Button, Eyebrow, Field, LinkButton, Muted } from '@/components/ui';
import { Pill, WeekSheet } from '@/components/week/sheet';
import { fmt, useI18n } from '@/lib/i18n';
import { effectivePersonIds, type CookType, type PlanEntry } from '@/lib/plan';
import { entryServings } from '@/lib/servings';
import { fonts, fontSize, minTapTarget, radius, useTheme } from '@/lib/theme';

export interface MealPatch {
  person_ids: string[];
  guest_count: number;
  assigned_cook: CookType;
  cook_part: boolean;
  instructions: string | null;
}

type CookChoice = 'family' | 'employee' | 'part';

if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true);

/** Let the next layout change (rows appearing, faces moving, the sheet resizing) ease in. */
const smooth = () =>
  LayoutAnimation.configureNext(LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));

const nativeDriver = Platform.OS !== 'web';

/** A screen of the sheet slides in from the side it came from (forward = from the right). */
function SlideIn({ dir, children }: { dir: number; children: ReactNode }) {
  const v = useRef(new Animated.Value(dir === 0 ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }).start();
  }, [v]);
  return (
    <Animated.View
      style={{
        gap: 14,
        opacity: v,
        transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [dir * 40, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** Round tick that pops when it turns on. */
function PopTick({ on, onColor, offColor, checkColor }: { on: boolean; onColor: string; offColor: string; checkColor: string }) {
  const scale = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!on) return;
    scale.setValue(0.6);
    Animated.spring(scale, { toValue: 1, friction: 4, tension: 180, useNativeDriver: nativeDriver }).start();
  }, [on, scale]);
  return on ? (
    <Animated.View
      style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: onColor, alignItems: 'center', justifyContent: 'center', transform: [{ scale }] }}
    >
      <Ionicons name="checkmark" size={16} color={checkColor} />
    </Animated.View>
  ) : (
    <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: offColor }} />
  );
}

/** One dish of the meal: its own row, with its own cook, note, guests and sides. */
export interface SheetDish {
  id: string;
  entry: PlanEntry;
  title: string;
  coverPath: string | null;
  hasRecipe: boolean;
  /** Who eats it, as a concrete list of people home (an everyone-dish lists everyone home). */
  personIds: string[];
  isMain: boolean;
  sides: PlanEntry[];
}

/** Moves between dishes; each applies right away. Absent = one dish only (person view, leftovers). */
export interface DishActions {
  /** Move a person onto another dish of this meal. */
  onMovePerson: (personId: string, dishId: string) => void;
  /** Mark a person away for this meal (true) or home again (false). */
  onSetAway: (personId: string, away: boolean) => void;
  /** Pick the recipe for a new dish these people will eat. */
  onChooseDish: (personIds: string[]) => void;
  /**
   * Drop a dish. A plate's people join the main dish; the main's people join
   * `joinId`, or get a new dish picked for them when it is null.
   */
  onRemoveDish: (dishId: string, joinId?: string | null) => void;
  onSameForEveryone: () => void;
}

type Page =
  | { kind: 'eats'; dishId: string }
  | { kind: 'cook'; dishId: string }
  | { kind: 'extras'; dishId: string }
  | { kind: 'add' }
  | { kind: 'away' };

const cookOf = (e: PlanEntry): CookChoice =>
  e.assigned_cook === 'employee' ? (e.cook_part ? 'part' : 'employee') : 'family';

const patchOf = (e: PlanEntry, next: Partial<MealPatch> = {}): MealPatch => ({
  person_ids: e.person_ids,
  guest_count: e.guest_count,
  assigned_cook: e.assigned_cook === 'employee' ? 'employee' : 'family',
  cook_part: !!e.cook_part,
  instructions: e.instructions ?? null,
  ...next,
});

/**
 * Meal details (design D, 2026-12-10): opens read-only, one block per dish with
 * who eats it, who cooks it and its own note, plus a Recipe (or Swap) button.
 * "Edit" turns it into a short list, one card per dish (who eats / who cooks /
 * guests & sides), each row opening one small page. There is no "selected
 * dish": every change names the dish it is for and saves at once.
 */
export function MealSheet({
  visible,
  heading,
  dishes,
  eaters,
  away,
  employeeName,
  sideTitle,
  onOpenRecipe,
  onChangeDish,
  onSaveDish,
  onAddSide,
  onRemoveSide,
  onRemoveMeal,
  onClose,
  dishActions,
}: {
  visible: boolean;
  /** "Fri · Dinner" */
  heading: string;
  dishes: SheetDish[];
  eaters: PersonLike[];
  away: ReadonlySet<string>;
  /** Null when the household has no employee. */
  employeeName: string | null;
  sideTitle: (side: PlanEntry) => string;
  onOpenRecipe: (dishId: string, servings: number) => void;
  onChangeDish: (dishId: string) => void;
  onSaveDish: (dishId: string, patch: MealPatch) => void;
  onAddSide: (dishId: string) => void;
  onRemoveSide: (id: string) => void;
  onRemoveMeal: () => void;
  onClose: () => void;
  dishActions?: DishActions;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const t = d.weekPage;
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  /** The cook's note being typed on the "Who cooks" page. */
  const [note, setNote] = useState('');
  /** People ticked on the "A different dish for…" page. */
  const [picked, setPicked] = useState<string[]>([]);
  /** Where the main dish's people go when it is removed: another dish, or 'new'. */
  const [joinTo, setJoinTo] = useState<string>('new');
  const [confirm, setConfirm] = useState<{ kind: 'merge' } | { kind: 'removeDish'; dishId: string } | null>(null);

  const showConfirm = (next: typeof confirm) => {
    smooth();
    setConfirm(next);
  };
  /** Which way the next screen slides in: 1 forward, -1 back, 0 no slide. */
  const dir = useRef(0);
  const openEdit = (on: boolean) => {
    dir.current = on ? 1 : -1;
    smooth();
    setEditing(on);
  };

  // A different meal opening starts again on the read view.
  const mealKey = visible ? (dishes[0]?.entry.day ?? '') + '-' + (dishes[0]?.entry.slot ?? '') : null;
  useEffect(() => {
    dir.current = 0;
    setEditing(false);
    setPage(null);
    setConfirm(null);
  }, [mealKey]);

  const eaterIds = eaters.map((p) => p.id);
  // Someone moved, a dish came or went: let the rows and faces glide into place.
  const shape = dishes.map((x) => `${x.id}:${x.personIds.join('.')}:${x.sides.length}`).join('|') + `|${[...away].join('.')}`;
  const lastShape = useRef(shape);
  if (lastShape.current !== shape) {
    lastShape.current = shape;
    smooth();
  }
  const home = eaters.filter((p) => !away.has(p.id));
  const multi = dishes.length > 1;
  const dishOf = (id: string) => dishes.find((x) => x.id === id) ?? null;
  const placed = new Set(dishes.flatMap((x) => x.personIds));
  const unplaced = home.filter((p) => !placed.has(p.id));
  const servingsOf = (dish: SheetDish) =>
    entryServings(effectivePersonIds(dish.entry.person_ids, eaterIds, away), dish.entry.guest_count, eaters.length);
  const namesOf = (ids: string[]) =>
    eaters
      .filter((p) => ids.includes(p.id))
      .map((p) => p.name)
      .join(', ');
  const cookLabel = (e: PlanEntry) => {
    const c = cookOf(e);
    if (c === 'family' || !employeeName) return t.familyCooks;
    return fmt(c === 'part' ? t.employeeCooksPart : t.employeeCooks, { name: employeeName });
  };
  const extrasLabel = (dish: SheetDish) => {
    const bits: string[] = [];
    const g = dish.entry.guest_count;
    if (g > 0) bits.push(g === 1 ? t.guestOne : fmt(t.guestMany, { n: g }));
    for (const s of dish.sides) bits.push(sideTitle(s));
    return bits.join(' · ');
  };

  // The note typed on the cook page is saved when it loses focus, and again on leaving.
  const noteFor = useRef<string | null>(null);
  const flushNote = () => {
    const id = noteFor.current;
    if (!id) return;
    const dish = dishOf(id);
    const next = note.trim() || null;
    if (dish && (dish.entry.instructions ?? null) !== next) onSaveDish(id, patchOf(dish.entry, { instructions: next }));
  };
  const go = (next: Page | null) => {
    dir.current = next ? 1 : -1;
    smooth();
    flushNote();
    noteFor.current = null;
    setConfirm(null);
    if (next?.kind === 'cook') {
      const dish = dishOf(next.dishId);
      setNote(dish?.entry.instructions ?? '');
      noteFor.current = next.dishId;
    }
    if (next?.kind === 'add') setPicked([]);
    setPage(next);
  };
  const close = () => {
    flushNote();
    noteFor.current = null;
    onClose();
  };
  // A dish that went away (removed, merged) can't keep its page open.
  const pageDish = page && 'dishId' in page ? dishOf(page.dishId) : null;
  useEffect(() => {
    if (page && 'dishId' in page && !pageDish) {
      noteFor.current = null;
      setPage(null);
    }
  }, [page, pageDish]);

  const back = (label: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={d.common.back}
      onPress={() => go(null)}
      style={({ pressed }) => ({
        minHeight: minTapTarget,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        alignSelf: 'flex-start',
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Ionicons name="chevron-back" size={18} color={colors.accent} />
      <Text style={{ color: colors.accent, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>{label}</Text>
    </Pressable>
  );

  const card = (children: ReactNode) => (
    <View style={{ borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14 }}>
      {children}
    </View>
  );

  const row = ({
    label,
    value,
    right,
    onPress,
    first,
    danger,
    accent,
    noChevron,
  }: {
    label: string;
    value?: string;
    right?: ReactNode;
    onPress?: () => void;
    first?: boolean;
    danger?: boolean;
    accent?: boolean;
    noChevron?: boolean;
  }) => (
    <Pressable
      key={label}
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: minTapTarget + 4,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: colors.border,
        backgroundColor: pressed ? colors.cardPressed : 'transparent',
        marginHorizontal: -14,
        paddingHorizontal: 14,
        transform: [{ scale: pressed ? 0.985 : 1 }],
      })}
    >
      <Text
        style={{
          flex: 1,
          color: danger ? colors.danger : accent ? colors.accent : colors.text,
          fontFamily: accent ? fonts.uiSemi : fonts.uiMedium,
          fontSize: fontSize.small,
        }}
      >
        {label}
      </Text>
      {value ? (
        <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.textMuted, fontFamily: fonts.ui, fontSize: fontSize.small }}>
          {value}
        </Text>
      ) : null}
      {right}
      {onPress && !accent && !danger && !noChevron ? <Ionicons name="chevron-forward" size={16} color={colors.textMuted} /> : null}
    </Pressable>
  );

  const faces = (ids: string[]) => (
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {eaters
        .filter((p) => ids.includes(p.id))
        .map((p) => (
          <PersonChip key={p.id} person={p} />
        ))}
    </View>
  );

  const tick = (on: boolean) => <PopTick on={on} onColor={colors.text} offColor={colors.border} checkColor={colors.bg} />;

  const confirmBox = (title: string, message: string, label: string, onYes: () => void) => (
    <View style={{ gap: 8, borderRadius: radius.card, backgroundColor: colors.bgGrouped, padding: 12 }}>
      <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>{title}</Text>
      <Muted>{message}</Muted>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label={d.common.cancel} kind="secondary" onPress={() => showConfirm(null)} style={{ flex: 1 }} />
        <Button
          label={label}
          onPress={() => {
            showConfirm(null);
            onYes();
          }}
          style={{ flex: 2 }}
        />
      </View>
    </View>
  );

  const main = dishes.find((x) => x.isMain) ?? dishes[0];
  const removeConfirm = (dish: SheetDish, actions: DishActions) => {
    const others = dishes.filter((x) => x.id !== dish.id);
    const names = namesOf(dish.personIds) || '—';
    if (!dish.isMain) {
      return confirmBox(
        fmt(t.removeDishTitle, { title: dish.title }),
        fmt(t.removeDishMessage, { names, title: main?.title ?? '' }),
        t.removeDishConfirm,
        () => actions.onRemoveDish(dish.id)
      );
    }
    const choices: [string, string][] = [
      ...others.map((x): [string, string] => [x.id, x.title]),
      ['new', t.newDishForThem],
    ];
    return (
      <View style={{ gap: 8, borderRadius: radius.card, backgroundColor: colors.bgGrouped, padding: 12 }}>
        <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>
          {fmt(t.removeDishTitle, { title: dish.title })}
        </Text>
        <Muted>{fmt(t.whatWillEat, { names })}</Muted>
        {card(
          choices.map(([id, label], i) =>
            row({
              label,
              first: i === 0,
              right: tick(joinTo === id),
              noChevron: true,
              onPress: () => setJoinTo(id),
            })
          )
        )}
        <Muted>{t.noteGoesToo}</Muted>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label={d.common.cancel} kind="secondary" onPress={() => showConfirm(null)} style={{ flex: 1 }} />
          <Button
            label={t.removeDishConfirm}
            onPress={() => {
              showConfirm(null);
              actions.onRemoveDish(dish.id, joinTo === 'new' ? null : joinTo);
            }}
            style={{ flex: 2 }}
          />
        </View>
      </View>
    );
  };

  const sheetTitle = multi ? heading : (main?.title ?? heading);
  const sheetSubtitle = multi ? fmt(t.dishesN, { n: dishes.length }) : heading;

  // ---------- pages ----------
  let title = sheetTitle;
  let subtitle: string | undefined = sheetSubtitle;
  let headerRight: ReactNode = null;
  let footer: ReactNode = null;
  let body: ReactNode;

  if (page?.kind === 'eats' && pageDish) {
    title = pageDish.title;
    subtitle = multi ? fmt(t.dishOfMeal, { n: dishes.indexOf(pageDish) + 1, meal: heading }) : heading;
    footer = <Button label={d.common.back} kind="secondary" onPress={() => go(null)} />;
    const dishPeople = pageDish.personIds;
    const toggleSingle = (id: string) => {
      const current = pageDish.entry.person_ids.length === 0 ? home.map((p) => p.id) : pageDish.entry.person_ids;
      const next = current.includes(id) ? current.filter((p) => p !== id) : [...current, id];
      // Everyone home ticked again = "whole household" ([]).
      const ids = next.length === home.length && home.every((p) => next.includes(p.id)) ? [] : next;
      onSaveDish(pageDish.id, patchOf(pageDish.entry, { person_ids: effectivePersonIds(ids, eaterIds, away) }));
    };
    body = (
      <>
        {back(t.editMeal)}
        <Button label={t.changeDishLong} kind="secondary" onPress={() => onChangeDish(pageDish.id)} />
        <Eyebrow>{t.whoEatsThis}</Eyebrow>
        {card(
          home.map((p, i) => {
            const on = dishPeople.includes(p.id);
            const elsewhere = multi && !on ? dishes.find((x) => x.personIds.includes(p.id)) : null;
            return (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  if (!dishActions || !multi) toggleSingle(p.id);
                  else if (!on) dishActions.onMovePerson(p.id, pageDish.id);
                }}
                style={({ pressed }) => ({
                  minHeight: minTapTarget + 4,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: colors.border,
                  marginHorizontal: -14,
                  paddingHorizontal: 14,
                  backgroundColor: pressed ? colors.cardPressed : 'transparent',
                })}
              >
                <PersonChip person={p} />
                <Text style={{ flex: 1, color: colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}>{p.name}</Text>
                {multi && !on ? (
                  <Muted numberOfLines={1}>{elsewhere ? fmt(t.onDish, { title: elsewhere.title }) : t.noDishYet}</Muted>
                ) : null}
                {tick(on)}
              </Pressable>
            );
          })
        )}
        <Muted>{multi && dishActions ? t.moveHereTip : t.whoEatsTip}</Muted>
      </>
    );
  } else if (page?.kind === 'cook' && pageDish) {
    title = d.plan.whoCooks;
    subtitle = pageDish.title;
    footer = <Button label={d.common.back} kind="secondary" onPress={() => go(null)} />;
    const current = cookOf(pageDish.entry);
    const options: [CookChoice, string][] = employeeName
      ? [
          ['family', d.plan.familyCook],
          ['employee', fmt(t.cookWhole, { name: employeeName })],
          ['part', fmt(t.cookPart, { name: employeeName })],
        ]
      : [['family', d.plan.familyCook]];
    body = (
      <>
        {back(t.editMeal)}
        {card(
          options.map(([value, label], i) =>
            row({
              label,
              first: i === 0,
              right: current === value ? <Ionicons name="checkmark" size={18} color={colors.text} /> : null,
              noChevron: true,
              onPress: () =>
                onSaveDish(
                  pageDish.id,
                  patchOf(pageDish.entry, {
                    assigned_cook: value === 'family' ? 'family' : 'employee',
                    cook_part: value === 'part',
                    instructions: note.trim() || null,
                  })
                ),
            })
          )
        )}
        <Eyebrow>{d.plan.cookNote}</Eyebrow>
        <Field
          value={note}
          onChangeText={setNote}
          onBlur={flushNote}
          placeholder={current === 'part' ? t.partPlaceholder : d.plan.cookNotePlaceholder}
          multiline
          style={{ minHeight: 90, textAlignVertical: 'top' }}
        />
        {multi ? <Muted>{fmt(t.noteOnlyFor, { title: pageDish.title })}</Muted> : null}
      </>
    );
  } else if (page?.kind === 'extras' && pageDish) {
    title = t.guestsSides;
    subtitle = pageDish.title;
    footer = <Button label={d.common.back} kind="secondary" onPress={() => go(null)} />;
    body = (
      <>
        {back(t.editMeal)}
        {card(
          row({
            label: d.plan.guests,
            first: true,
            right: (
              <GuestStepper
                value={pageDish.entry.guest_count}
                onChange={(n) => onSaveDish(pageDish.id, patchOf(pageDish.entry, { guest_count: n }))}
              />
            ),
          })
        )}
        <Muted>{fmt(d.plan.serves, { n: servingsOf(pageDish) })}</Muted>
        <Eyebrow>{t.sides}</Eyebrow>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          {pageDish.sides.map((side) => (
            <Pill
              key={side.id}
              label={`${sideTitle(side)}  ×`}
              selected
              accessibilityLabel={fmt(t.removeSideA11y, { title: sideTitle(side) })}
              onPress={() => onRemoveSide(side.id)}
            />
          ))}
          <Pill label={t.addSide} tone="accent" onPress={() => onAddSide(pageDish.id)} />
        </View>
      </>
    );
  } else if (page?.kind === 'add' && dishActions) {
    title = t.differentDishFor;
    subtitle = heading;
    footer = (
      <Button
        label={picked.length === 0 ? t.pickPeople : fmt(t.chooseDishFor, { names: namesOf(picked) })}
        disabled={picked.length === 0}
        onPress={() => dishActions.onChooseDish(picked)}
      />
    );
    body = (
      <>
        {back(t.editMeal)}
        {card(
          home.map((p, i) => {
            const on = picked.includes(p.id);
            const on_ = dishes.find((x) => x.personIds.includes(p.id));
            return (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => setPicked(on ? picked.filter((x) => x !== p.id) : [...picked, p.id])}
                style={({ pressed }) => ({
                  minHeight: minTapTarget + 4,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: colors.border,
                  marginHorizontal: -14,
                  paddingHorizontal: 14,
                  backgroundColor: pressed ? colors.cardPressed : 'transparent',
                })}
              >
                <PersonChip person={p} />
                <Text style={{ flex: 1, color: colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}>{p.name}</Text>
                <Muted numberOfLines={1}>{on_ ? on_.title : t.noDishYet}</Muted>
                {tick(on)}
              </Pressable>
            );
          })
        )}
        <Muted>{t.chooseDishNext}</Muted>
      </>
    );
  } else if (page?.kind === 'away' && dishActions) {
    title = t.whoNotHome;
    subtitle = heading;
    footer = <Button label={d.common.back} kind="secondary" onPress={() => go(null)} />;
    body = (
      <>
        {back(t.editMeal)}
        {card(
          eaters.map((p, i) =>
            row({
              label: p.name,
              first: i === 0,
              right: (
                <Switch
                  value={away.has(p.id)}
                  onValueChange={(v) => dishActions.onSetAway(p.id, v)}
                  accessibilityLabel={fmt(t.markNotHome, { name: p.name })}
                />
              ),
            })
          )
        )}
        <Muted>{t.awayTip}</Muted>
      </>
    );
  } else if (editing) {
    title = t.editMeal;
    subtitle = heading;
    headerRight = (
      <LinkButton label={t.doneEditing} onPress={() => openEdit(false)} textStyle={{ fontSize: fontSize.small }} />
    );
    body = (
      <>
        {dishActions
          ? card(
              row({
                label: t.differentDishes,
                first: true,
                right: (
                  <Switch
                    value={multi}
                    onValueChange={(v) => (v ? go({ kind: 'add' }) : multi ? showConfirm({ kind: 'merge' }) : undefined)}
                    accessibilityLabel={t.differentDishes}
                  />
                ),
              })
            )
          : null}
        {confirm?.kind === 'merge' && dishActions
          ? confirmBox(
              fmt(t.mergeTitle, { title: main?.title ?? '' }),
              t.mergeMessage,
              t.mergeConfirm,
              () => dishActions.onSameForEveryone()
            )
          : null}
        {dishes.map((dish) => (
          <View key={dish.id}>
            {card(
              <>
                <Text
                  numberOfLines={2}
                  style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small, paddingTop: 12, paddingBottom: 6 }}
                >
                  {dish.title}
                </Text>
                {row({ label: d.plan.whoEats, right: faces(dish.personIds), onPress: () => go({ kind: 'eats', dishId: dish.id }) })}
                {row({
                  label: d.plan.whoCooks,
                  value: cookLabel(dish.entry) + (dish.entry.instructions ? ` · ${t.noteShort}` : ''),
                  onPress: () => go({ kind: 'cook', dishId: dish.id }),
                })}
                {row({
                  label: t.guestsSides,
                  value: extrasLabel(dish) || t.none,
                  onPress: () => go({ kind: 'extras', dishId: dish.id }),
                })}
                {multi && dishActions
                  ? row({
                      label: t.removeThisDish,
                      danger: true,
                      onPress: () => {
                        setJoinTo(dishes.find((x) => x.id !== dish.id)?.id ?? 'new');
                        showConfirm({ kind: 'removeDish', dishId: dish.id });
                      },
                    })
                  : null}
              </>
            )}
            {confirm?.kind === 'removeDish' && confirm.dishId === dish.id && dishActions ? (
              <View style={{ marginTop: 8 }}>{removeConfirm(dish, dishActions)}</View>
            ) : null}
          </View>
        ))}
        {unplaced.length > 0 ? <Muted>{fmt(t.noDishFor, { name: unplaced.map((p) => p.name).join(', ') })}</Muted> : null}
        {dishActions ? (
          <LinkButton label={t.addAnotherDish} onPress={() => go({ kind: 'add' })} textStyle={{ fontSize: fontSize.small }} />
        ) : null}
        {dishActions
          ? card(
              row({
                label: t.notHome,
                first: true,
                value: away.size > 0 ? namesOf([...away]) : t.nobody,
                onPress: () => go({ kind: 'away' }),
              })
            )
          : null}
        <LinkButton
          label={t.removeMeal}
          onPress={onRemoveMeal}
          textStyle={{ fontSize: fontSize.small, color: colors.danger }}
          style={{ alignSelf: 'center' }}
        />
      </>
    );
  } else {
    // ---------- read view ----------
    headerRight = <LinkButton label={t.edit} onPress={() => openEdit(true)} textStyle={{ fontSize: fontSize.small }} />;
    footer = <Button label={t.done} onPress={close} />;
    body = (
      <>
        {dishes.some((x) => x.coverPath) ? (
          <View style={{ flexDirection: 'row', height: multi ? 96 : 150, borderRadius: radius.card, overflow: 'hidden', gap: 2 }}>
            {dishes.map((dish) => (
              <RecipeImage key={dish.id} path={dish.coverPath} style={{ flex: dish.isMain ? 2 : 1, height: '100%' }} iconSize={20} />
            ))}
          </View>
        ) : null}
        {dishes.map((dish, i) => {
          const extras = extrasLabel(dish);
          return (
            <View key={dish.id} style={{ gap: 8, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.border, paddingTop: i === 0 ? 0 : 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                <View style={{ flex: 1, gap: 6 }}>
                  {multi ? (
                    <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.base }}>{dish.title}</Text>
                  ) : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {faces(dish.personIds)}
                    <Muted style={{ flexShrink: 1 }}>{[cookLabel(dish.entry), extras].filter(Boolean).join(' · ')}</Muted>
                  </View>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={dish.hasRecipe ? fmt(t.openRecipeA11y, { title: dish.title }) : `${t.swap}: ${dish.title}`}
                  onPress={() => (dish.hasRecipe ? onOpenRecipe(dish.id, servingsOf(dish)) : onChangeDish(dish.id))}
                  style={({ pressed }) => ({
                    minHeight: minTapTarget,
                    paddingHorizontal: 14,
                    borderRadius: radius.control,
                    borderWidth: 1,
                    borderColor: colors.border,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: pressed ? colors.cardPressed : 'transparent',
                    transform: [{ scale: pressed ? 0.96 : 1 }],
                  })}
                >
                  <Ionicons name={dish.hasRecipe ? 'book-outline' : 'swap-horizontal'} size={16} color={colors.text} />
                  <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>
                    {dish.hasRecipe ? t.recipe : t.swap}
                  </Text>
                </Pressable>
              </View>
              {dish.entry.instructions ? (
                <View style={{ borderRadius: radius.control, backgroundColor: colors.bgGrouped, padding: 10 }}>
                  <Text style={{ color: colors.text, fontFamily: fonts.ui, fontSize: fontSize.small, lineHeight: 20 }}>
                    {dish.entry.instructions}
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })}
        {unplaced.length > 0 ? <Muted>{fmt(t.noDishFor, { name: unplaced.map((p) => p.name).join(', ') })}</Muted> : null}
        {away.size > 0 ? <Muted>{fmt(d.plan.eatsAwayLine, { names: namesOf([...away]) })}</Muted> : null}
      </>
    );
  }

  const screenKey = page ? `${page.kind}-${'dishId' in page ? page.dishId : ''}` : editing ? 'edit' : 'view';
  return (
    <WeekSheet
      visible={visible}
      onClose={close}
      title={title}
      subtitle={subtitle}
      headerRight={headerRight}
      footer={footer}
    >
      <SlideIn key={screenKey} dir={dir.current}>
        {body}
      </SlideIn>
    </WeekSheet>
  );
}
