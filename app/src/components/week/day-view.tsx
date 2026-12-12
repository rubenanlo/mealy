// Day view (week-plan ideas, board 1): one day's meals as big cards, one
// per dish, so split meals, plates and leftovers read as on the Week page.
// Tapping a card opens the same meal details sheet; "Recipe · for N" opens
// the recipe sized for that dish.

import { Pressable, Text, View } from 'react-native';

import { PersonChip, type PersonLike } from '@/components/person-chip';
import { RecipeImage } from '@/components/recipe-cards';
import { Eyebrow, Muted } from '@/components/ui';
import { Badge } from '@/components/week/sheet';
import { fmt, useI18n } from '@/lib/i18n';
import { awayIds, type MealSlot, type PlanAbsence, type PlanEntry } from '@/lib/plan';
import { fonts, fontSize, radius, useTheme } from '@/lib/theme';
import { WEEK_SLOTS, everyoneAway, splitSlot, uncoveredEaters } from '@/lib/week-page';

interface RecipeLike {
  id: string;
  title: string;
  cover_image_path: string | null;
}

export function DayView({
  day,
  entries,
  absences,
  eaters,
  recipeById,
  readOnly,
  onOpen,
  onRecipe,
  onAdd,
  onAddFor,
}: {
  day: number;
  entries: PlanEntry[];
  absences: PlanAbsence[];
  eaters: PersonLike[];
  recipeById: ReadonlyMap<string, RecipeLike>;
  /** A past day: no adding. */
  readOnly: boolean;
  onOpen: (entry: PlanEntry) => void;
  onRecipe: (entry: PlanEntry, servings: number) => void;
  onAdd: (day: number, slot: MealSlot) => void;
  onAddFor: (day: number, slot: MealSlot, personIds: string[]) => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const t = d.weekPage;
  const eaterIds = eaters.map((p) => p.id);
  const titleOf = (e: PlanEntry) =>
    e.custom_title ?? (e.recipe_id ? recipeById.get(e.recipe_id)?.title : undefined) ?? d.plan.recipeFallback;
  const slotLabel = (slot: MealSlot) => (slot === 'lunch' ? d.common.lunch : d.common.dinner);

  return (
    <View style={{ gap: 18 }}>
      {WEEK_SLOTS.map((slot) => {
        const { main, sides, plates, leftovers } = splitSlot(entries, day, slot);
        const away = awayIds(absences, day, slot);
        const out = everyoneAway(absences, day, slot, eaterIds);
        const homeIds = eaterIds.filter((id) => !away.has(id));
        if (!main) {
          return (
            <View key={slot} style={{ gap: 8 }}>
              <Eyebrow>{slotLabel(slot).toUpperCase()}</Eyebrow>
              {out || readOnly ? (
                <Muted>{out ? t.goingOut : t.dayNothing}</Muted>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onAdd(day, slot)}
                  style={({ pressed }) => ({
                    minHeight: 56,
                    borderRadius: radius.card,
                    borderWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: colors.border,
                    justifyContent: 'center',
                    paddingHorizontal: 14,
                    backgroundColor: pressed ? colors.cardPressed : 'transparent',
                  })}
                >
                  <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: fontSize.base }}>
                    {fmt(t.addSlot, { slot: slotLabel(slot).toLowerCase() })}
                  </Text>
                </Pressable>
              )}
            </View>
          );
        }
        const dishes = [{ dish: main, sides }, ...plates.map((p) => ({ dish: p.dish, sides: p.sides }))];
        const uncovered = uncoveredEaters(entries, absences, day, slot, eaterIds);
        const awayNames = eaters.filter((p) => away.has(p.id)).map((p) => p.name);
        return (
          <View key={slot} style={{ gap: 8 }}>
            <Eyebrow>{slotLabel(slot).toUpperCase()}</Eyebrow>
            {dishes.map(({ dish, sides: dishSides }) => {
              const ids = dish.person_ids.length === 0 ? homeIds : dish.person_ids.filter((id) => !away.has(id));
              const who = eaters.filter((p) => ids.includes(p.id));
              const servings = ids.length + dish.guest_count;
              const cover = dish.recipe_id ? (recipeById.get(dish.recipe_id)?.cover_image_path ?? null) : null;
              const title = [dish, ...dishSides].map(titleOf).join(' + ');
              const meta = [
                dish.guest_count > 0
                  ? dish.guest_count === 1
                    ? d.plan.guestsOne
                    : fmt(d.plan.guestsMany, { count: dish.guest_count })
                  : null,
                dish.instructions?.trim() || null,
              ].filter(Boolean);
              return (
                <Pressable
                  key={dish.id}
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
                  <RecipeImage path={cover} style={{ width: '100%', height: 150 }} iconSize={28} />
                  <View style={{ padding: 12, gap: 8 }}>
                    <Text style={{ color: colors.text, fontFamily: fonts.displaySemi, fontSize: 20 }}>{title}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                      {who.map((p) => (
                        <PersonChip key={p.id} person={p} />
                      ))}
                      {dish.assigned_cook === 'employee' ? (
                        <Badge label={dish.cook_part ? `${t.employee} · ${d.aiPlan.partBadge}` : t.employee} />
                      ) : null}
                    </View>
                    {meta.length > 0 ? <Muted numberOfLines={3}>{meta.join(' · ')}</Muted> : null}
                    {dish.recipe_id ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => onRecipe(dish, servings)}
                        style={({ pressed }) => ({
                          alignSelf: 'flex-start',
                          minHeight: 44,
                          paddingHorizontal: 14,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: colors.border,
                          justifyContent: 'center',
                          backgroundColor: pressed ? colors.cardPressed : 'transparent',
                        })}
                      >
                        <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>
                          {fmt(t.recipeFor, { n: servings })}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
            {[
              awayNames.length > 0 ? fmt(d.plan.eatsAwayLine, { names: awayNames.join(', ') }) : null,
              ...leftovers.map((l) => {
                const source = entries.find((e) => e.id === l.leftover_of);
                const names = eaters.filter((p) => l.person_ids.includes(p.id)).map((p) => p.name);
                return fmt(d.routine.leftoverRow, { names: names.join(', '), title: source ? titleOf(source) : titleOf(l) });
              }),
            ]
              .filter(Boolean)
              .map((line) => (
                <Muted key={line}>{line}</Muted>
              ))}
            {uncovered.length > 0 && !readOnly ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => onAddFor(day, slot, uncovered)}
                style={({ pressed }) => ({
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
                  {fmt(t.addDishFor, {
                    names: eaters
                      .filter((p) => uncovered.includes(p.id))
                      .map((p) => p.name)
                      .join(', '),
                  })}
                </Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
