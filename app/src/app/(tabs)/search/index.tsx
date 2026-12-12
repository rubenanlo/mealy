import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { LibraryStatsLine, SortSheet, sortName } from '@/components/cooking-tools';
import { RecipeRow, type RecipeListItem } from '@/components/recipe-cards';
import { EmptyState, Field, FilterChip, Hairline, LinkButton, Loading, Muted, Title } from '@/components/ui';
import { useHousehold } from '@/lib/auth';
import { cookStats, sortRecipes, todayKey, type LibrarySort } from '@/lib/cook-history';
import {
  useHouseholdRecipes,
  usePlanHistory,
  useRecipeRatings,
  useRefetchOnFocus,
} from '@/lib/household-data';
import { coreProteins, resolveProteinCategory, type ProteinCategory } from '@/lib/category';
import { fmt, useI18n, type Dict } from '@/lib/i18n';
import { buildSearchIndex, scoreRecipes } from '@/lib/search-text';
import { localizedTitle } from '@/lib/translations';
import { fonts, minTapTarget, radius, screenPadding, tabBarClearance, useTheme } from '@/lib/theme';
import { useCanonicalIndex } from '@/lib/use-canonical';

type MealTypeFilter = 'main' | 'breakfast' | 'dessert' | 'side';
type Filter = 'all' | ProteinCategory | MealTypeFilter | 'needs_review';

const MEAL_TYPE_FILTERS: readonly MealTypeFilter[] = ['main', 'breakfast', 'dessert', 'side'];

const FILTERS: { value: Filter; labelKey: keyof Dict['search'] }[] = [
  { value: 'all', labelKey: 'filterAll' },
  { value: 'fish', labelKey: 'filterFish' },
  { value: 'meat', labelKey: 'filterMeat' },
  { value: 'fish & meat', labelKey: 'filterFishMeat' },
  { value: 'vegan', labelKey: 'filterVegan' },
  { value: 'vegetarian', labelKey: 'filterVegetarian' },
  { value: 'legume', labelKey: 'filterLegume' },
  { value: 'main', labelKey: 'filterMain' },
  { value: 'breakfast', labelKey: 'filterBreakfast' },
  { value: 'side', labelKey: 'filterSide' },
  { value: 'dessert', labelKey: 'filterDessert' },
  { value: 'needs_review', labelKey: 'filterNeedsReview' },
];

export default function SearchScreen() {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { householdId } = useHousehold();

  const recipesQuery = useHouseholdRecipes(householdId);
  useRefetchOnFocus(recipesQuery);
  const loaded = recipesQuery.data !== undefined;
  // Localize the display title, but keep every language variant around so
  // the query matches any of them. Low-FODMAP versions live under their
  // original (toggle on the recipe page).
  const recipes: (RecipeListItem & { searchTitles: string[]; searchIngredients: string[] })[] =
    useMemo(
      () =>
        (recipesQuery.data ?? [])
          .filter((r) => r.variant_of === null)
          .map(({ recipe_translations, dish_type: _dishType, variant_of: _variantOf, ...r }) => ({
            ...r,
            title: localizedTitle({ title: r.title, recipe_translations }, locale),
            searchTitles: [r.title, ...(recipe_translations ?? []).map((t) => t.title)],
            searchIngredients: [
              ...(r.ingredients ?? []),
              ...(recipe_translations ?? []).flatMap((t) => t.ingredients ?? []),
            ]
              .map((i) => i?.name ?? '')
              .filter(Boolean),
          })),
      [recipesQuery.data, locale]
    );
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<LibrarySort>('recent');
  const [sortOpen, setSortOpen] = useState(false);
  // Stars + "Cooked 6×" (Phase 1). Both queries are optional extras: the
  // list works without them (ratings are empty until migration 0043).
  const ratingsQuery = useRecipeRatings(householdId);
  const historyQuery = usePlanHistory(householdId);
  const ratings = useMemo(() => ratingsQuery.data ?? new Map<string, number>(), [ratingsQuery.data]);
  const stats = useMemo(() => cookStats(historyQuery.data ?? [], todayKey()), [historyQuery.data]);
  const index = useCanonicalIndex();

  // Every language variant of titles + ingredient names, so a query in any
  // language (or with a typo) finds the recipe regardless of the app locale.
  const searchIndex = useMemo(
    () =>
      buildSearchIndex(
        recipes.map((r) => ({ titles: r.searchTitles, ingredients: r.searchIngredients }))
      ),
    [recipes]
  );
  const scores = useMemo(() => scoreRecipes(searchIndex, query), [searchIndex, query]);

  const filtered = useMemo(() => {
    const matches = recipes.filter((recipe, i) => {
      if (scores && scores[i] === 0) return false;
      if (filter === 'all') return true;
      if (filter === 'needs_review') return recipe.needs_review;
      if ((MEAL_TYPE_FILTERS as readonly string[]).includes(filter)) {
        return (recipe.meal_type ?? 'main') === filter;
      }
      const category = resolveProteinCategory(recipe.tags, recipe.ingredients, index);
      if (category === null) return false;
      // Vegan recipes satisfy the Vegetarian chip (vegan ⊂ vegetarian).
      if (filter === 'vegetarian') return category === 'vegetarian' || category === 'vegan';
      // 'fish & meat' recipes satisfy the Fish and Meat chips too.
      return category === filter || coreProteins(category).includes(filter);
    });
    if (!scores) return sortRecipes(matches, sort, ratings, stats);
    // Best matches first; ties keep the newest-first order.
    const scoreOf = new Map(recipes.map((r, i) => [r.id, scores[i]]));
    return matches
      .map((r, order) => ({ r, order, score: scoreOf.get(r.id) ?? 0 }))
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .map(({ r }) => r);
  }, [recipes, scores, filter, index, sort, ratings, stats]);

  const hasActiveFilters = query.trim().length > 0 || filter !== 'all';
  const clearFilters = () => {
    setQuery('');
    setFilter('all');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={{ paddingHorizontal: screenPadding, paddingVertical: 8, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Title>{d.search.title}</Title>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={d.cooking.sortTitle}
            onPress={() => setSortOpen(true)}
            hitSlop={8}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              minHeight: minTapTarget,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Ionicons name="swap-vertical" size={16} color={colors.textMuted} />
            <Text style={{ color: colors.textMuted, fontSize: 13, fontFamily: fonts.uiMedium }}>
              {fmt(d.cooking.sortLabel, { name: sortName(d, sort) })}
            </Text>
          </Pressable>
        </View>
        <Field
          icon="search-outline"
          value={query}
          onChangeText={setQuery}
          placeholder={d.search.placeholder}
          autoCapitalize="none"
          returnKeyType="search"
          style={{ minHeight: minTapTarget }}
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingHorizontal: screenPadding }}
          style={{ marginHorizontal: -screenPadding }}
        >
          {FILTERS.map(({ value, labelKey }) => (
            <FilterChip
              key={value}
              label={d.search[labelKey]}
              selected={filter === value}
              onPress={() => setFilter(value)}
            />
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <RecipeRow
            recipe={item}
            onPress={() => router.push(`/recipe/${item.id}`)}
            extra={
              <LibraryStatsLine
                rating={ratings.get(item.id) ?? null}
                count={stats.get(item.id)?.count ?? 0}
                last={stats.get(item.id)?.last ?? null}
              />
            }
          />
        )}
        ItemSeparatorComponent={Hairline}
        ListEmptyComponent={
          !loaded ? (
            <Loading />
          ) : recipes.length === 0 ? (
            <EmptyState
              message={d.search.emptyLibrary}
              actionLabel={d.search.addFirstRecipe}
              onAction={() => router.push('/capture')}
            />
          ) : (
            <View style={{ paddingVertical: 32, alignItems: 'flex-start', gap: 4 }}>
              <Muted>{d.search.noMatches}</Muted>
              {hasActiveFilters ? (
                <LinkButton
                  label={d.search.clearFilters}
                  onPress={clearFilters}
                  style={{ minHeight: minTapTarget, borderRadius: radius.control }}
                />
              ) : null}
            </View>
          )
        }
        contentContainerStyle={{
          paddingHorizontal: screenPadding,
          paddingBottom: insets.bottom + tabBarClearance,
        }}
      />
      <SortSheet visible={sortOpen} value={sort} onPick={setSort} onClose={() => setSortOpen(false)} />
    </SafeAreaView>
  );
}
