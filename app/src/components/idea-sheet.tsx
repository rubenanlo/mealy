import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AddToWeekSheet } from '@/components/add-to-week';
import { Body, Button, Eyebrow, Field, Muted, Title } from '@/components/ui';
import { WeekChips, useWeekSummaries } from '@/components/week-chips';
import { useHousehold } from '@/lib/auth';
import { invalidateLists } from '@/lib/list-refresh';
import { fmt, useI18n } from '@/lib/i18n';
import { dayDate, weekStart } from '@/lib/plan';
import { ideaPayload, weekChoices, type PlanIdea } from '@/lib/plan-ideas';
import { titleMatches } from '@/lib/search-text';
import { supabase } from '@/lib/supabase';
import { localizedTitle } from '@/lib/translations';
import { fonts, fontSize, minTapTarget, screenPadding, useTheme } from '@/lib/theme';

interface RecipeOption {
  id: string;
  /** Title in the active locale. */
  title: string;
  /** Original + every translated title, for cross-language search. */
  titles: string[];
}

type Choice = { kind: 'recipe'; id: string; title: string } | { kind: 'custom'; title: string };

const MAX_RESULTS = 6;
/** Saved ideas shown before "Show all". */
const IDEAS_PREVIEW = 5;

/**
 * "Save an idea": park a library recipe or a typed meal for a later week,
 * without a day (migration 0037). Opened from the week screen and the
 * Meal plans overview. Below the form it lists the ideas already saved for
 * the chosen week; Plan opens the Add to plan sheet with that idea, which
 * gives it a day and meal and takes it off the list.
 */
export function IdeaSheet({
  visible,
  initialWeek,
  onClose,
  onSaved,
}: {
  visible: boolean;
  initialWeek?: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const { householdId } = useHousehold();
  const weeks = useMemo(() => weekChoices(), []);

  const [recipes, setRecipes] = useState<RecipeOption[]>([]);
  const [search, setSearch] = useState('');
  const [choice, setChoice] = useState<Choice | null>(null);
  const [weekIso, setWeekIso] = useState(weeks[1]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Ideas already saved for the chosen week. */
  const [ideas, setIdeas] = useState<PlanIdea[]>([]);
  /** Bumped after an idea is planned or removed, to reload the list and chip counts. */
  const [ideasKey, setIdeasKey] = useState(0);
  const [showAllIdeas, setShowAllIdeas] = useState(false);
  /** Idea whose ··· was tapped: its row shows Remove instead of Plan. */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [ideaToPlan, setIdeaToPlan] = useState<PlanIdea | null>(null);

  const summaries = useWeekSummaries(householdId, weeks, visible, ideasKey);

  useEffect(() => {
    setShowAllIdeas(false);
    setConfirmId(null);
  }, [weekIso, visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    supabase
      .from('plan_ideas')
      .select('*')
      .eq('household_id', householdId)
      .eq('week_start', weekIso)
      .order('created_at')
      .then(({ data }) => {
        if (!cancelled) setIdeas((data as PlanIdea[]) ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, householdId, weekIso, ideasKey]);

  useEffect(() => {
    if (!visible) return;
    setSearch('');
    setChoice(null);
    setNote('');
    setError(null);
    setWeekIso(initialWeek && initialWeek >= weekStart(new Date()) ? initialWeek : weeks[1]);
    let cancelled = false;
    supabase
      .from('recipes')
      .select('id, title, recipe_translations(locale, title)')
      .eq('household_id', householdId)
      .order('title')
      .then(({ data }) => {
        if (cancelled || !data) return;
        setRecipes(
          (data as {
            id: string;
            title: string;
            recipe_translations: { locale: string; title: string }[] | null;
          }[]).map((r) => ({
            id: r.id,
            title: localizedTitle(r, locale),
            titles: [r.title, ...(r.recipe_translations ?? []).map((t) => t.title)],
          }))
        );
      });
    return () => {
      cancelled = true;
    };
  }, [visible, householdId, initialWeek, locale, weeks]);

  const recipeTitles = useMemo(() => new Map(recipes.map((r) => [r.id, r.title])), [recipes]);
  const ideaTitle = (idea: PlanIdea) =>
    idea.custom_title ?? (idea.recipe_id ? recipeTitles.get(idea.recipe_id) : undefined) ?? d.plan.recipeFallback;

  /** Something changed the week's ideas: reload here and let the opener refresh. */
  const ideasChanged = () => {
    setIdeasKey((k) => k + 1);
    invalidateLists('plan');
    onSaved?.();
  };

  const removeIdea = async (idea: PlanIdea) => {
    setError(null);
    const { error: deleteErr } = await supabase.from('plan_ideas').delete().eq('id', idea.id);
    if (deleteErr) {
      setError(d.components.removeIdeaError);
      return;
    }
    setConfirmId(null);
    setIdeas((list) => list.filter((i) => i.id !== idea.id));
    ideasChanged();
  };

  const query = search.trim();
  const results = query
    ? recipes.filter((r) => titleMatches(r.titles, query)).slice(0, MAX_RESULTS)
    : [];

  const save = async () => {
    if (!choice) return;
    setBusy(true);
    setError(null);
    try {
      const { error: insertErr } = await supabase.from('plan_ideas').insert(
        ideaPayload({
          householdId,
          weekStart: weekIso,
          ...(choice.kind === 'recipe' ? { recipeId: choice.id } : { customTitle: choice.title }),
          note,
        })
      );
      if (insertErr) throw new Error(insertErr.message);
      invalidateLists('plan');
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : d.components.saveIdeaError);
    } finally {
      setBusy(false);
    }
  };

  const row = (label: string, selected: boolean, onPress: () => void, muted = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: minTapTarget,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: pressed ? colors.cardPressed : 'transparent',
      })}
    >
      <Text
        style={{
          flex: 1,
          color: muted ? colors.textMuted : colors.text,
          fontSize: fontSize.small,
          fontFamily: selected ? fonts.uiSemi : fonts.ui,
        }}
      >
        {label}
      </Text>
      {selected ? (
        <Ionicons name="checkmark" size={20} color={colors.accent} accessibilityLabel={d.components.pickedA11y} />
      ) : null}
    </Pressable>
  );

  const weekDateLong = dayDate(weekIso, 0).toLocaleDateString(locale, { month: 'long', day: 'numeric' });

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={{ padding: screenPadding, gap: 16, paddingBottom: 32 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: 4 }}>
            <Title>{d.components.saveIdeaTitle}</Title>
            <Muted>{d.components.saveIdeaSub}</Muted>
          </View>

          <View style={{ gap: 8 }}>
            <Eyebrow>{d.components.ideaWhat}</Eyebrow>
            <Field
              icon="search"
              value={search}
              onChangeText={(text) => {
                setSearch(text);
                if (choice?.kind === 'custom') setChoice(null);
              }}
              placeholder={d.components.searchOrType}
              accessibilityLabel={d.components.searchOrType}
              autoCorrect={false}
            />
            {choice && !query ? row(choice.title, true, () => setChoice(null)) : null}
            {results.map((r) =>
              row(r.title, choice?.kind === 'recipe' && choice.id === r.id, () =>
                setChoice({ kind: 'recipe', id: r.id, title: r.title })
              )
            )}
            {query
              ? row(
                  fmt(d.components.useAsCustom, { title: query }),
                  choice?.kind === 'custom',
                  () => setChoice({ kind: 'custom', title: query }),
                  choice?.kind !== 'custom'
                )
              : null}
          </View>

          <View style={{ gap: 8 }}>
            <Eyebrow>{d.components.forWhichWeek}</Eyebrow>
            <WeekChips weeks={weeks} selected={weekIso} onSelect={setWeekIso} summaries={summaries} />
          </View>

          <View style={{ gap: 8 }}>
            <Eyebrow>{d.components.ideaNote}</Eyebrow>
            <Field
              value={note}
              onChangeText={setNote}
              placeholder={d.components.ideaNotePlaceholder}
              accessibilityLabel={d.components.ideaNote}
            />
          </View>

          {error ? <Body style={{ color: colors.danger }}>{error}</Body> : null}
          <Button
            label={fmt(d.components.saveIdeaCta, { date: weekDateLong })}
            onPress={() => void save()}
            loading={busy}
            disabled={!choice}
          />

          {ideas.length > 0 ? (
            <View style={{ marginTop: 8 }}>
              <Eyebrow>{fmt(d.components.savedIdeasHead, { n: ideas.length })}</Eyebrow>
              {(showAllIdeas ? ideas : ideas.slice(0, IDEAS_PREVIEW)).map((idea) => {
                const title = ideaTitle(idea);
                const confirming = confirmId === idea.id;
                return (
                  <View
                    key={idea.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      minHeight: 56,
                      borderBottomWidth: 1,
                      borderBottomColor: colors.border,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0, paddingVertical: 8 }}>
                      <Text numberOfLines={2} style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>
                        {title}
                      </Text>
                      {idea.note ? (
                        <Text numberOfLines={1} style={{ color: colors.textMuted, fontFamily: fonts.ui, fontSize: fontSize.meta }}>
                          {idea.note}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={fmt(confirming ? d.components.removeIdeaA11y : d.components.planIdeaA11y, { title })}
                      onPress={() => (confirming ? void removeIdea(idea) : setIdeaToPlan(idea))}
                      style={({ pressed }) => ({
                        minHeight: 36,
                        paddingHorizontal: 16,
                        borderRadius: 999,
                        borderWidth: 1.5,
                        borderColor: confirming ? colors.danger : colors.text,
                        backgroundColor: confirming ? colors.danger : pressed ? colors.cardPressed : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                      })}
                    >
                      <Text
                        style={{
                          color: confirming ? colors.accentText : colors.text,
                          fontFamily: fonts.uiSemi,
                          fontSize: fontSize.meta,
                        }}
                      >
                        {confirming ? d.components.removeIdea : d.components.planIdea}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={fmt(d.components.ideaMoreA11y, { title })}
                      accessibilityState={{ expanded: confirming }}
                      onPress={() => setConfirmId(confirming ? null : idea.id)}
                      hitSlop={4}
                      style={({ pressed }) => ({
                        width: minTapTarget,
                        height: minTapTarget,
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: pressed ? 0.6 : 1,
                      })}
                    >
                      <Ionicons name={confirming ? 'close' : 'ellipsis-horizontal'} size={20} color={colors.text} />
                    </Pressable>
                  </View>
                );
              })}
              {ideas.length > IDEAS_PREVIEW ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowAllIdeas((v) => !v)}
                  style={({ pressed }) => ({
                    minHeight: minTapTarget,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>
                    {showAllIdeas ? d.components.showFewerIdeas : fmt(d.components.showAllIdeas, { n: ideas.length })}
                  </Text>
                  <Ionicons name={showAllIdeas ? 'chevron-up' : 'chevron-down'} size={16} color={colors.text} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <Button label={d.common.cancel} kind="secondary" onPress={onClose} disabled={busy} />
        </ScrollView>
      </SafeAreaView>

      {/* Plan an idea: same sheet the week page uses (pick day + lunch/dinner). */}
      <AddToWeekSheet
        visible={ideaToPlan !== null}
        recipeId={ideaToPlan?.recipe_id ?? null}
        customTitle={ideaToPlan?.custom_title ?? null}
        recipeTitle={ideaToPlan ? ideaTitle(ideaToPlan) : ''}
        idea={ideaToPlan}
        initialWeek={weekIso}
        onClose={() => setIdeaToPlan(null)}
        onAdded={ideasChanged}
      />
    </Modal>
  );
}
