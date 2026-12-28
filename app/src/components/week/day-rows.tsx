import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { PersonChip, type PersonLike } from '@/components/person-chip';
import { RecipeImage } from '@/components/recipe-cards';
import { Badge } from '@/components/week/sheet';
import { fmt, useI18n } from '@/lib/i18n';
import { awayIds, dayDate, type MealSlot, type PlanAbsence, type PlanEntry } from '@/lib/plan';
import { isPastDay } from '@/lib/plan-ideas';
import { fonts, fontSize, radius, useTheme } from '@/lib/theme';
import { dayRuns, fullAwayDays, type AwayCell } from '@/lib/time-away';
import { WEEK_SLOTS, everyoneAway, splitSlot, uncoveredEaters } from '@/lib/week-page';

interface RecipeLike {
  id: string;
  title: string;
  cover_image_path: string | null;
}

/** Select mode / Rearrange (week-plan ideas, board 2): how a slot shows and what tapping it does. */
export interface DayRowsPick {
  /** selected = ticked (select) or picked up (rearrange); disabled = can't take part. */
  state: (day: number, slot: MealSlot) => 'selected' | 'idle' | 'disabled';
  onPress: (day: number, slot: MealSlot) => void;
}

/**
 * The week as seven compact day blocks (design A): a day line, then one row
 * per meal with a thumbnail, the dish (+ sides) and who cooks. Empty meals
 * are a dashed "+ Add" row; going-out meals say so instead. Tapping a dish
 * opens the meal's details (its recipe is one tap further, via "Open
 * recipe"); people eating out show as hollow faces on that meal.
 */
export function DayRows({
  weekIso,
  entries,
  absences,
  eaters,
  recipeById,
  todayIndex,
  readOnly,
  onAdd,
  onOpen,
  onAddFor,
  onHome,
  pick,
  days,
  awayCells = [],
}: {
  weekIso: string;
  entries: PlanEntry[];
  absences: PlanAbsence[];
  eaters: PersonLike[];
  recipeById: ReadonlyMap<string, RecipeLike>;
  todayIndex: number;
  readOnly: boolean;
  onAdd: (day: number, slot: MealSlot) => void;
  /** Open a dish's meal details sheet. */
  onOpen: (entry: PlanEntry) => void;
  /** Add a dish just for these people (they're home but the meal's dish is for someone else). */
  onAddFor: (day: number, slot: MealSlot, personIds: string[]) => void;
  onHome: () => void;
  /** When set, rows are compact and tapping selects instead of opening. */
  pick?: DayRowsPick;
  /** Only these days (default: the whole week). */
  days?: readonly number[];
  /** Meals the household is away for (time away): labelled, and whole empty days fold into one row. */
  awayCells?: readonly AwayCell[];
}) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const t = d.weekPage;
  const eaterIds = eaters.map((p) => p.id);
  const slotLabel = (slot: MealSlot) => (slot === 'lunch' ? d.common.lunch : d.common.dinner);
  const titleOf = (e: PlanEntry) =>
    e.custom_title ?? (e.recipe_id ? recipeById.get(e.recipe_id)?.title : undefined) ?? d.plan.recipeFallback;
  const [unfolded, setUnfolded] = useState(false);
  const tripAt = (day: number, slot: MealSlot) =>
    awayCells.find((c) => c.day === day && c.slot === slot)?.period ?? null;
  const shown = days ?? [0, 1, 2, 3, 4, 5, 6];
  // Whole days away with nothing planned fold into one row per run (not in select mode).
  const foldable =
    pick || unfolded
      ? []
      : fullAwayDays(awayCells).filter((day) => shown.includes(day) && !entries.some((e) => e.day === day));
  const runs = dayRuns(foldable);
  const runStart = new Map(runs.map(([a, b]) => [a, b]));
  const folded = new Set(foldable);
  const dayShort = (day: number) => dayDate(weekIso, day).toLocaleDateString(locale, { weekday: 'short', day: 'numeric' });

  return (
    <View>
      {shown.map((day, i) => {
        if (folded.has(day)) {
          const end = runStart.get(day);
          if (end === undefined) return null;
          const meals = (end - day + 1) * 2;
          const label = day === end ? dayShort(day) : `${dayShort(day)} – ${dayShort(end)}`;
          const trip = tripAt(day, 'lunch');
          return (
            <Pressable
              key={`away-${day}`}
              accessibilityRole="button"
              accessibilityLabel={`${label}, ${fmt(d.timeAway.awayRow, { n: meals })}${trip?.label ? `, ${trip.label}` : ''}`}
              onPress={() => setUnfolded(true)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                minHeight: 56,
                paddingVertical: 8,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: colors.border,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: colors.textMuted, fontFamily: fonts.display, fontSize: 18 }}>{label}</Text>
                <Text style={{ color: colors.textMuted, fontFamily: fonts.ui, fontSize: fontSize.meta }}>
                  {fmt(d.timeAway.awayRow, { n: meals })}
                </Text>
              </View>
              <Ionicons name="briefcase-outline" size={20} color={colors.spineFish} />
            </Pressable>
          );
        }
        const date = dayDate(weekIso, day);
        const past = isPastDay(weekIso, day);
        const isToday = day === todayIndex;
        return (
          <View
            key={day}
            style={{
              borderTopWidth: i === 0 ? 0 : 1,
              borderTopColor: colors.border,
              paddingVertical: 8,
              opacity: past && !isToday ? 0.55 : 1,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${d.common.days[day]} · ${t.homeA11y}`}
              onPress={onHome}
              disabled={readOnly || !!pick}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 }}
            >
              <Text style={{ flex: 1, color: colors.text, fontFamily: fonts.display, fontSize: 18 }}>
                {date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric' })}
                {isToday ? (
                  <Text style={{ color: colors.saffron, fontFamily: fonts.uiSemi, fontSize: fontSize.eyebrow }}>
                    {`  ${d.plan.today.toUpperCase()}`}
                  </Text>
                ) : null}
              </Text>
            </Pressable>
            {WEEK_SLOTS.map((slot) => {
              const { main, sides, plates, leftovers } = splitSlot(entries, day, slot);
              const away = awayIds(absences, day, slot);
              const out = everyoneAway(absences, day, slot, eaterIds);
              /** Who's eating out at this meal, as hollow faces on its row. */
              const awayFaces =
                away.size > 0 && !out ? (
                  <View style={{ flexDirection: 'row', gap: 2 }}>
                    {eaters
                      .filter((p) => away.has(p.id))
                      .map((p) => (
                        <PersonChip key={p.id} person={p} hollow />
                      ))}
                  </View>
                ) : null;
              const label = (width = 64) => (
                <Text
                  style={{
                    width,
                    color: colors.textMuted,
                    fontFamily: fonts.uiSemi,
                    fontSize: 11,
                    letterSpacing: 1.2,
                  }}
                >
                  {slotLabel(slot).toUpperCase()}
                </Text>
              );
              if (pick) {
                const state = pick.state(day, slot);
                const dishTitle = main
                  ? [main, ...sides, ...plates.flatMap((p) => [p.dish, ...p.sides])].map(titleOf).join(' + ')
                  : out
                    ? t.goingOut
                    : '—';
                return (
                  <Pressable
                    key={slot}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: state === 'selected', disabled: state === 'disabled' }}
                    accessibilityLabel={fmt(t.selA11y, { slot: `${d.common.days[day]} ${slotLabel(slot)}` })}
                    disabled={state === 'disabled'}
                    onPress={() => pick.onPress(day, slot)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      minHeight: 52,
                      paddingHorizontal: 6,
                      marginHorizontal: -6,
                      borderRadius: radius.card,
                      opacity: state === 'disabled' ? 0.4 : 1,
                      backgroundColor: state === 'selected' ? colors.bgGrouped : pressed ? colors.cardPressed : 'transparent',
                    })}
                  >
                    {label(54)}
                    <Text
                      numberOfLines={2}
                      style={{
                        flex: 1,
                        color: main ? colors.text : colors.textMuted,
                        fontFamily: main ? fonts.uiMedium : fonts.ui,
                        fontSize: fontSize.small,
                      }}
                    >
                      {dishTitle}
                    </Text>
                    <Ionicons
                      name={state === 'selected' ? 'checkmark-circle' : 'ellipse-outline'}
                      size={24}
                      color={state === 'selected' ? colors.text : colors.border}
                    />
                  </Pressable>
                );
              }
              if (!main) {
                if (out || past || readOnly) {
                  return (
                    <View key={slot} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
                      {label()}
                      <Text style={{ flex: 1, color: colors.textMuted, fontFamily: fonts.ui, fontSize: fontSize.small }}>
                        {out
                          ? tripAt(day, slot)
                            ? fmt(d.timeAway.awayMeal, { name: tripAt(day, slot)?.label || d.timeAway.fallbackName })
                            : t.goingOut
                          : '—'}
                      </Text>
                    </View>
                  );
                }
                return (
                  <View key={slot} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52 }}>
                    {label()}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={fmt(d.plan.addDishA11y, { day: d.common.days[day], slot: slotLabel(slot) })}
                      onPress={() => onAdd(day, slot)}
                      style={({ pressed }) => ({
                        flex: 1,
                        minHeight: 44,
                        borderRadius: radius.card,
                        borderWidth: 1,
                        borderStyle: 'dashed',
                        borderColor: colors.border,
                        justifyContent: 'center',
                        paddingHorizontal: 12,
                        backgroundColor: pressed ? colors.cardPressed : 'transparent',
                      })}
                    >
                      <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}>
                        {fmt(t.addSlot, { slot: slotLabel(slot).toLowerCase() })}
                      </Text>
                    </Pressable>
                    {awayFaces ? <View style={{ marginLeft: 6 }}>{awayFaces}</View> : null}
                  </View>
                );
              }
              const recipe = main.recipe_id ? recipeById.get(main.recipe_id) : undefined;
              const awayNames = eaters.filter((p) => away.has(p.id)).map((p) => p.name);
              // Main cooked for only some of the people home: say who.
              const homeIds = eaterIds.filter((id) => !away.has(id));
              const mainFor =
                main.person_ids.length > 0 && homeIds.some((id) => !main.person_ids.includes(id))
                  ? eaters.filter((p) => main.person_ids.includes(p.id)).map((p) => p.name)
                  : [];
              const uncovered = uncoveredEaters(entries, absences, day, slot, eaterIds);
              const uncoveredNames = eaters.filter((p) => uncovered.includes(p.id)).map((p) => p.name);
              const meta = [
                mainFor.length > 0 ? fmt(t.forNames, { names: mainFor.join(', ') }) : null,
                awayNames.length > 0 ? fmt(d.plan.eatsAwayLine, { names: awayNames.join(', ') }) : null,
                main.guest_count > 0
                  ? main.guest_count === 1
                    ? d.plan.guestsOne
                    : fmt(d.plan.guestsMany, { count: main.guest_count })
                  : null,
                ...plates.map((p) => {
                  const names = eaters.filter((e) => p.dish.person_ids.includes(e.id)).map((e) => e.name);
                  const title = [p.dish, ...p.sides].map(titleOf).join(' + ');
                  return fmt(t.plateRow, { names: names.join(', '), title });
                }),
                ...leftovers.map((l) => {
                  const source = entries.find((e) => e.id === l.leftover_of);
                  const names = eaters.filter((p) => l.person_ids.includes(p.id)).map((p) => p.name);
                  return fmt(d.routine.leftoverRow, { names: names.join(', '), title: source ? titleOf(source) : titleOf(l) });
                }),
              ].filter(Boolean);
              const employee = [main, ...sides, ...plates.flatMap((p) => [p.dish, ...p.sides])].some(
                (e) => e.assigned_cook === 'employee'
              );
              const addFor =
                uncovered.length > 0 && !past && !readOnly ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => onAddFor(day, slot, uncovered)}
                    style={({ pressed }) => ({
                      marginLeft: 64,
                      minHeight: 44,
                      borderRadius: radius.card,
                      borderWidth: 1,
                      borderStyle: 'dashed',
                      borderColor: colors.border,
                      justifyContent: 'center',
                      paddingHorizontal: 12,
                      backgroundColor: pressed ? colors.cardPressed : 'transparent',
                    })}
                  >
                    <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}>
                      {fmt(t.addDishFor, { names: uncoveredNames.join(', ') })}
                    </Text>
                  </Pressable>
                ) : null;
              if (plates.length > 0) {
                // Several dishes for different people (design E3): side-by-side
                // cards (photo, title, eaters); tap = that dish's details.
                const dishes = [{ entry: main, sides }, ...plates.map((p) => ({ entry: p.dish, sides: p.sides }))];
                const scroll = dishes.length > 2;
                const extra = [
                  awayNames.length > 0 ? fmt(d.plan.eatsAwayLine, { names: awayNames.join(', ') }) : null,
                  ...leftovers.map((l) => {
                    const source = entries.find((e) => e.id === l.leftover_of);
                    const names = eaters.filter((p) => l.person_ids.includes(p.id)).map((p) => p.name);
                    return fmt(d.routine.leftoverRow, { names: names.join(', '), title: source ? titleOf(source) : titleOf(l) });
                  }),
                ].filter(Boolean);
                const cards = dishes.map(({ entry: dish, sides: dishSides }) => {
                  const ids = dish.person_ids.length === 0 ? homeIds : dish.person_ids;
                  const who = eaters.filter((p) => ids.includes(p.id) && !away.has(p.id));
                  const cover = dish.recipe_id ? (recipeById.get(dish.recipe_id)?.cover_image_path ?? null) : null;
                  const title = [dish, ...dishSides].map(titleOf).join(' + ');
                  return (
                    <View key={dish.id} style={scroll ? { width: 150 } : { flex: 1 }}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={fmt(t.openDishA11y, { title, names: who.map((p) => p.name).join(', ') })}
                        onPress={() => onOpen(dish)}
                        style={({ pressed }) => ({
                          borderWidth: 1,
                          borderColor: colors.border,
                          borderRadius: radius.card,
                          overflow: 'hidden',
                          backgroundColor: pressed ? colors.cardPressed : colors.card,
                        })}
                      >
                        <RecipeImage path={cover} style={{ width: '100%', height: 72 }} iconSize={18} />
                        <View style={{ padding: 8, gap: 6 }}>
                          <Text numberOfLines={2} style={{ color: colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.meta, minHeight: 32 }}>
                            {title}
                          </Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
                            {who.map((p) => (
                              <PersonChip key={p.id} person={p} />
                            ))}
                            {dish.assigned_cook === 'employee' ? <Badge label={t.employee} /> : null}
                          </View>
                        </View>
                      </Pressable>
                    </View>
                  );
                });
                return (
                  <View key={slot} style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 4 }}>
                      <View style={{ paddingTop: 8 }}>{label(54)}</View>
                      <View style={{ flex: 1, gap: 6 }}>
                        {scroll ? (
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                            {cards}
                          </ScrollView>
                        ) : (
                          <View style={{ flexDirection: 'row', gap: 8 }}>{cards}</View>
                        )}
                        {extra.length > 0 ? (
                          <Text style={{ color: colors.textMuted, fontFamily: fonts.ui, fontSize: fontSize.meta, paddingLeft: 4 }}>
                            {extra.join(' · ')}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    {addFor}
                  </View>
                );
              }
              return (
                <View key={slot} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={fmt(d.plan.editMealA11y, { title: titleOf(main) })}
                  onPress={() => onOpen(main)}
                  style={({ pressed }) => ({
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    minHeight: 56,
                    paddingVertical: 4,
                    borderRadius: radius.card,
                    backgroundColor: pressed ? colors.cardPressed : 'transparent',
                  })}
                >
                  {label(54)}
                  <RecipeImage
                    path={recipe?.cover_image_path ?? null}
                    style={{ width: 40, height: 40, borderRadius: radius.thumb }}
                    iconSize={16}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text numberOfLines={2} style={{ color: colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}>
                      {titleOf(main)}
                      {sides.length > 0 ? (
                        <Text style={{ color: colors.textMuted, fontFamily: fonts.ui }}>
                          {` + ${sides.map(titleOf).join(', ')}`}
                        </Text>
                      ) : null}
                    </Text>
                    {meta.length > 0 ? (
                      <Text numberOfLines={2} style={{ color: colors.textMuted, fontFamily: fonts.ui, fontSize: fontSize.meta }}>
                        {meta.join(' · ')}
                      </Text>
                    ) : null}
                  </View>
                  {awayFaces}
                  {employee ? (
                    <Badge label={main.cook_part ? `${t.employee} · ${d.aiPlan.partBadge}` : t.employee} />
                  ) : null}
                </Pressable>
                </View>
                {addFor}
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}
