import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  type GestureResponderEvent,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { DuplicateJobCard } from "@/components/duplicate-review";
import { AddToWeekSheet } from "@/components/add-to-week";
import { QuickFilters } from "@/components/quick-filters";
import {
  buildUploaderOptions,
  filterByUploader,
} from "@/lib/uploader-filter";
import {
  CarouselCard,
  Hero,
  RecentlyViewedCard,
  RecentlyViewedHeader,
  RecipeImage,
  RecipeRow,
  type RecipeListItem,
} from "@/components/recipe-cards";
import {
  type UpcomingCell,
} from "@/components/upcoming-strip";
import { UpNextCarousel } from "@/components/week/up-next-card";
import { KitchenNotesBand } from "@/components/kitchen-notes";
import {
  pickKitchenNotes,
  requestArticleSync,
  useArticles,
  useTechniqueLinks,
  type UpcomingMealRef,
} from "@/lib/articles";
import { SaveSheet } from "@/components/save-sheet";
import {
  EmptyState,
  Eyebrow,
  Hairline,
  Loading,
  Muted,
  SectionHeader,
} from "@/components/ui";
import { confirmDestructive, notify } from "@/lib/confirm";
import { anchorFromEvent, pickOption } from "@/lib/options";
import { useAuth, useHousehold } from "@/lib/auth";
import { consumeInvalidation } from "@/lib/list-refresh";
import { pickHeroIndex } from "@/lib/hero-rotation";
import { loadRecentlyViewed, resolveRecentlyViewed } from "@/lib/recently-viewed";
import { matchCanonical, normalizeRaw } from "@/lib/canonical";
import {
  dismissCaptureJob,
  JOB_ERROR_NO_RECIPE,
  JOB_ERROR_SITE_BLOCKED,
  loadActiveCaptureJobs,
  retriggerStaleJobs,
  retryCaptureJob,
  type CaptureJobRow,
} from "@/lib/capture-jobs";
import type { ProteinCategory } from "@/lib/category";
import { resolveProteinCategory } from "@/lib/category";
import { computeRecipeFodmap } from "@/lib/fodmap";
import { fmt, useI18n } from "@/lib/i18n";
import {
  collageCovers,
  groupByOwner,
  savedRecipeIds,
  summarizeFolders,
  type FolderLink,
  type FolderRow,
  type FolderSummary,
} from "@/lib/folders";
import { buildCells, type EntryRow, type RecipeLite } from "@/lib/meal-cells";
import {
  isMealUpcoming,
  normalizeMealTimes,
  type MealTimes,
} from "@/lib/meal-times";
import { addWeeks, dayDate, weekStart } from "@/lib/plan";
import { matchesQuickFilters, type QuickFilter } from "@/lib/quick-filters";
import { supabase } from "@/lib/supabase";
import {
  markRecipesChanged,
  useHouseholdPersons,
  useHouseholdRecipes,
  usePlanHistory,
  useRefetchOnFocus,
} from "@/lib/household-data";
import { withLocalizedTitles } from "@/lib/translations";
import {
  fonts,
  fontSize,
  minTapTarget,
  radius,
  screenPadding,
  tabBarClearance,
  useTheme,
} from "@/lib/theme";
import { useCanonicalIndex } from "@/lib/use-canonical";
import { BottomSheetModal } from '@/components/bottom-sheet-modal';

/** Persisted folders-section layout (NYT Recipe Box has both). */
type FolderView = "grid" | "list";
const FOLDER_VIEW_KEY = "mealy.folder-view";

type MemberRow = { user_id: string; email: string | null; person_id: string | null };

/** Cheap change check for the polled capture jobs (id + status). */
function jobSignature(jobs: CaptureJobRow[]): string {
  return jobs.map((j) => `${j.id}:${j.status}`).join(",");
}

export default function HomeScreen() {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { householdId } = useHousehold();
  const { session } = useAuth();
  const userId = session?.user.id ?? "";

  // "Added by" select: defaults to everyone's recipes.
  const [uploaderFilter, setUploaderFilter] = useState<string | null>(null);
  const [uploaderSheetOpen, setUploaderSheetOpen] = useState(false);
  const [weekEntries, setWeekEntries] = useState<EntryRow[]>([]);
  const [weekPlans, setWeekPlans] = useState<{ id: string; week_start: string }[]>([]);
  const [mealTimes, setMealTimes] = useState<MealTimes>(normalizeMealTimes(null));
  const [sheetRecipe, setSheetRecipe] = useState<RecipeListItem | null>(null);
  const [saveRecipe, setSaveRecipe] = useState<RecipeListItem | null>(null);
  const [folders, setFolders] = useState<FolderSummary[]>([]);
  const [folderView, setFolderView] = useState<FolderView>("grid");
  const [captureJobs, setCaptureJobs] = useState<CaptureJobRow[]>([]);
  const [viewedIds, setViewedIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(FOLDER_VIEW_KEY)
      .then((stored) => {
        if (!cancelled && (stored === "grid" || stored === "list")) {
          setFolderView(stored);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const changeFolderView = (view: FolderView) => {
    setFolderView(view);
    AsyncStorage.setItem(FOLDER_VIEW_KEY, view).catch(() => {});
  };
  const [activeFilters, setActiveFilters] = useState<Set<QuickFilter>>(
    new Set(),
  );
  const index = useCanonicalIndex();

  const toggleFilter = (f: QuickFilter) =>
    setActiveFilters((prev) => {
      const next = new Set(prev);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });

  const weekIso = weekStart(new Date());

  // Shared with the week page and search: cached across tabs, revalidated
  // on focus once stale (lib/household-data).
  const recipesQuery = useHouseholdRecipes(householdId);
  const personsQuery = useHouseholdPersons(householdId);
  const historyQuery = usePlanHistory(householdId);
  useRefetchOnFocus(recipesQuery, personsQuery, historyQuery);
  // Kitchen Notes (0045): articles + which recipe steps use them.
  const articlesQuery = useArticles(householdId);
  const linksQuery = useTechniqueLinks(householdId);
  useRefetchOnFocus(articlesQuery, linksQuery);
  const articleCount = articlesQuery.data?.length ?? 0;
  useEffect(() => {
    if (!articlesQuery.isSuccess) return;
    void requestArticleSync(householdId, articleCount > 0);
  }, [householdId, articlesQuery.isSuccess, articleCount]);
  const [restWeeks, setRestWeeks] = useState(3);
  const activeJobIds = useRef<Set<string>>(new Set());
  const [members, setMembers] = useState<MemberRow[]>([]);

  // Low-FODMAP versions live under their original (toggle on the recipe page).
  const householdRecipes = useMemo(
    () =>
      withLocalizedTitles<RecipeListItem>(
        (recipesQuery.data ?? []).filter((r) => r.variant_of === null),
        locale,
      ),
    [recipesQuery.data, locale],
  );
  const persons = useMemo(() => personsQuery.data ?? [], [personsQuery.data]);
  const eaterCount = persons.filter((p) => !p.is_employee).length;
  const personNameById = useMemo(
    () => new Map(persons.map((p) => [p.id, p.name])),
    [persons],
  );
  const memberEmails = useMemo(
    () => new Map(members.map((m) => [m.user_id, m.email])),
    [members],
  );
  const uploaderOptions = useMemo(
    () => buildUploaderOptions(members, persons, d.library.familyMember),
    [members, persons, d.library.familyMember],
  );
  // Suggestion cool-down: only picks within the household's rest window
  // hide a recipe from "Suggested for you" (settings → meal preferences).
  const plannedRecentIds = useMemo(() => {
    const cutoff = addWeeks(weekIso, -restWeeks);
    return new Set(
      (historyQuery.data ?? [])
        .filter((e) => e.week_start >= cutoff)
        .map((e) => e.recipe_id),
    );
  }, [historyQuery.data, restWeeks, weekIso]);
  const recipes = useMemo(
    () => filterByUploader(householdRecipes, uploaderFilter),
    [householdRecipes, uploaderFilter],
  );

  const load = useCallback(async () => {
    // A deletion elsewhere invalidated this list: spinner instead of stale rows.
    if (consumeInvalidation("library")) setLoaded(false);
    const [
      { data: hh },
      { data: weekPlan },
      { data: folderRows },
      { data: linkRows },
      { data: memberRows },
      jobRows,
    ] = await Promise.all([
      supabase
        .from("households")
        .select("suggested_rest_weeks, meal_times")
        .eq("id", householdId)
        .single(),
      supabase
        .from("meal_plans")
        .select("id, week_start")
        .eq("household_id", householdId)
        .gte("week_start", weekIso)
        .order("week_start"),
      supabase
        .from("folders")
        .select("id, household_id, owner_id, name, created_at")
        .eq("household_id", householdId),
      supabase.from("folder_recipes").select("folder_id, recipe_id, added_at"),
      supabase
        .from("household_members")
        .select("user_id, email, person_id")
        .eq("household_id", householdId),
      loadActiveCaptureJobs(householdId),
    ]);
    setCaptureJobs(jobRows);
    // An import that was running has finished: its recipe is new.
    const activeNow = new Set(
      jobRows
        .filter((j) => j.status === "pending" || j.status === "processing")
        .map((j) => j.id),
    );
    if ([...activeJobIds.current].some((id) => !activeNow.has(id))) {
      markRecipesChanged();
    }
    activeJobIds.current = activeNow;
    setViewedIds(await loadRecentlyViewed(userId));
    // Heal lost pings (app closed too fast / worker was down); the worker
    // claims jobs atomically so duplicates are harmless.
    retriggerStaleJobs(jobRows);
    setFolders(
      summarizeFolders(
        (folderRows as FolderRow[]) ?? [],
        (linkRows as FolderLink[]) ?? [],
      ),
    );
    setMembers((memberRows ?? []) as MemberRow[]);
    if (hh) {
      setRestWeeks(hh.suggested_rest_weeks ?? 3);
      setMealTimes(normalizeMealTimes(hh.meal_times));
    }
    const plansFromNow = ((weekPlan ?? []) as { id: string; week_start: string }[]);
    setWeekPlans(plansFromNow);
    if (plansFromNow.length > 0) {
      const { data: weekRows } = await supabase
        .from("plan_entries")
        .select(
          "meal_plan_id, day, slot, recipe_id, custom_title, assigned_cook, person_ids, guest_count, position, leftover_of",
        )
        .in(
          "meal_plan_id",
          plansFromNow.map((p) => p.id),
        );
      setWeekEntries((weekRows as EntryRow[]) ?? []);
    } else {
      setWeekEntries([]);
    }
    setLoaded(true);
  }, [householdId, userId, weekIso]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // While a background import runs, poll so its card resolves into the
  // finished recipe without a manual refresh.
  useEffect(() => {
    const active = captureJobs.some(
      (j) => j.status === "pending" || j.status === "processing",
    );
    if (!active) return;
    // Poll only the jobs table; reload the whole library once a job settles
    // (finished jobs drop out of the active list, failed ones change status).
    const activeIds = new Set(
      captureJobs
        .filter((j) => j.status === "pending" || j.status === "processing")
        .map((j) => j.id),
    );
    const timer = setInterval(async () => {
      const jobs = await loadActiveCaptureJobs(householdId);
      const stillActive = jobs.filter(
        (j) => j.status === "pending" || j.status === "processing",
      );
      const settled = [...activeIds].some(
        (id) => !stillActive.some((j) => j.id === id),
      );
      if (settled) void load();
      else if (jobSignature(jobs) !== jobSignature(captureJobs)) setCaptureJobs(jobs);
    }, 4000);
    return () => clearInterval(timer);
  }, [captureJobs, load, householdId]);

  // Recipes not planned within the rest window, newest first, max 6;
  // the hero rotates through the pool every 3 days.
  const suggestions = useMemo(
    () => recipes.filter((r) => !plannedRecentIds.has(r.id)).slice(0, 6),
    [recipes, plannedRecentIds],
  );
  const heroIndex = pickHeroIndex(suggestions.length);
  const hero = suggestions[heroIndex];
  const carousel = suggestions.filter((_, i) => i !== heroIndex);

  /** Recipes from the last two weeks, newest first, max 10 (hides as it ages). */
  const recentlyAdded = useMemo(() => {
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    return recipes
      .filter((r) => r.created_at && new Date(r.created_at).getTime() >= cutoff)
      .slice(0, 10);
  }, [recipes]);

  /** NYT "Recently viewed": recipes this user opened, newest first, max 10. */
  const recentlyViewed = useMemo(
    () => resolveRecentlyViewed(viewedIds, recipes).slice(0, 10),
    [viewedIds, recipes],
  );

  /** Browse-everything entry point; Search stays the actual full list. */
  const allRecipes = useMemo(() => recipes.slice(0, 10), [recipes]);

  /** Chip inputs per recipe — pure local matching only (no LLM/cache). */
  const filterInputs = useMemo(() => {
    const map = new Map<
      string,
      { category: ProteinCategory | null; fodmapFriendly: boolean | null }
    >();
    for (const r of recipes) {
      const category = resolveProteinCategory(r.tags, r.ingredients, index);
      let fodmapFriendly: boolean | null = null;
      if (index && r.ingredients && r.ingredients.length > 0) {
        const result = computeRecipeFodmap(
          r.ingredients.map((ing) => ({
            raw: ing.raw || ing.name,
            name: ing.name,
            quantity: ing.quantity,
            unit: ing.unit,
          })),
          r.servings,
          (line) =>
            matchCanonical(normalizeRaw(line.raw), index)?.ingredient ?? null,
        );
        fodmapFriendly = !result.flags.some((f) => f.tier === "high");
      }
      map.set(r.id, { category, fodmapFriendly });
    }
    return map;
  }, [recipes, index]);

  const filteredRecipes = useMemo(() => {
    if (activeFilters.size === 0) return recipes;
    return recipes.filter((r) => {
      const input = filterInputs.get(r.id);
      return matchesQuickFilters(
        {
          prep_minutes: r.prep_minutes,
          cook_minutes: r.cook_minutes,
          needs_review: r.needs_review,
          category: input?.category ?? null,
          fodmapFriendly: input?.fodmapFriendly ?? null,
        },
        activeFilters,
      );
    });
  }, [recipes, activeFilters, filterInputs]);

  /**
   * Same strip as the plan overview: this week's meals from now onward,
   * then future planned weeks' meals — one continuous strip.
   */
  const todayIndex = Math.floor(
    (new Date().setHours(0, 0, 0, 0) - dayDate(weekIso, 0).getTime()) / 86_400_000,
  );
  const upcoming = useMemo<UpcomingCell[]>(() => {
    if (weekEntries.length === 0) return [];
    const recipesById = new Map<string, RecipeLite>(
      householdRecipes.map((r) => [
        r.id,
        { id: r.id, title: r.title, cover_image_path: r.cover_image_path ?? null },
      ]),
    );
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    return weekPlans.flatMap((plan) => {
      const cells = buildCells(
        weekEntries.filter((e) => e.meal_plan_id === plan.id),
        recipesById,
        eaterCount,
        d.plan.recipeFallback,
        personNameById,
      );
      if (plan.week_start === weekIso) {
        return cells
          .filter((c) =>
            isMealUpcoming(c.day, c.slot, todayIndex, nowMinutes, mealTimes),
          )
          .map((c) => ({ ...c, weekIso: plan.week_start }));
      }
      return cells.map((c) => ({
        ...c,
        weekIso: plan.week_start,
        // Future weeks repeat the weekday names, so date the eyebrow.
        dayLabel: dayDate(plan.week_start, c.day).toLocaleDateString(locale, {
          weekday: "long",
          day: "numeric",
        }),
      }));
    });
  }, [
    weekEntries,
    weekPlans,
    weekIso,
    householdRecipes,
    eaterCount,
    personNameById,
    mealTimes,
    todayIndex,
    locale,
    d,
  ]);

  /** Upcoming meals with a recipe, for Kitchen Notes' "for Tuesday's…" lead. */
  const kitchenNotes = useMemo(() => {
    const articles = articlesQuery.data ?? [];
    if (articles.length === 0) return null;
    const today = new Date().setHours(0, 0, 0, 0);
    const refs: UpcomingMealRef[] = upcoming.flatMap((cell) => {
      const daysAway = Math.round(
        (dayDate(cell.weekIso ?? weekIso, cell.day).getTime() - today) / 86_400_000,
      );
      return cell.dishRecipeIds.flatMap((recipeId, i) =>
        recipeId
          ? [{ recipeId, title: cell.titles[i] ?? "", day: cell.day, slot: cell.slot, daysAway }]
          : [],
      );
    });
    const pick = pickKitchenNotes(articles, linksQuery.data ?? [], refs);
    if (!pick) return null;
    const leadCover =
      pick.reason.kind === "upcoming"
        ? (householdRecipes.find((r) => r.id === (pick.reason as { meal: UpcomingMealRef }).meal.recipeId)
            ?.cover_image_path ?? null)
        : null;
    return { pick, leadCover };
  }, [articlesQuery.data, linksQuery.data, upcoming, weekIso, householdRecipes]);

  const openRecipe = (id: string) => router.push(`/recipe/${id}`);

  const savedSet = useMemo(
    () => savedRecipeIds(folders, userId),
    [folders, userId],
  );
  const { mine: myFolders, others: otherFolders } = useMemo(
    () => groupByOwner(folders, userId),
    [folders, userId],
  );
  const coverByRecipe = useMemo(
    () => new Map(recipes.map((r) => [r.id, r.cover_image_path ?? null])),
    [recipes],
  );

  const renameFolderPrompt = (folder: FolderSummary) => {
    // Alert.prompt is iOS-only; elsewhere rename lives on the folder page.
    Alert.prompt(
      d.library.renameFolder,
      undefined,
      (name) => {
        const trimmed = name?.trim();
        if (!trimmed) return;
        void supabase
          .from("folders")
          .update({ name: trimmed })
          .eq("id", folder.id)
          .then(() => void load());
      },
      "plain-text",
      folder.name,
    );
  };

  const deleteFolderConfirm = (folder: FolderSummary) => {
    confirmDestructive({
      title: d.library.deleteFolderTitle,
      message: fmt(d.library.deleteFolderBody, { name: folder.name }),
      confirmLabel: d.common.delete,
      cancelLabel: d.common.cancel,
      onConfirm: () => {
        void supabase
          .from("folders")
          .delete()
          .eq("id", folder.id)
          .then(() => void load());
      },
    });
  };

  /** ⋯ on a folder I own: quick actions without opening the folder. */
  const folderMenu = (folder: FolderSummary, e?: GestureResponderEvent) => {
    pickOption({
      title: folder.name,
      cancelLabel: d.common.cancel,
      anchor: anchorFromEvent(e),
      options: [
        { label: d.library.open, onPress: () => router.push(`/folder/${folder.id}`) },
        // Alert.prompt is iOS-only; elsewhere rename lives on the folder page.
        ...(Platform.OS === "ios"
          ? [{ label: d.library.rename, onPress: () => renameFolderPrompt(folder) }]
          : []),
        {
          label: d.common.delete,
          destructive: true,
          onPress: () => deleteFolderConfirm(folder),
        },
      ],
    });
  };

  const createFolderPrompt = () => {
    // Alert.prompt is iOS-only; elsewhere folders are created from the save sheet.
    if (Platform.OS === "ios") {
      Alert.prompt(d.library.newFolder, undefined, (name) => {
        const trimmed = name?.trim();
        if (!trimmed) return;
        void supabase
          .from("folders")
          .insert({
            household_id: householdId,
            owner_id: userId,
            name: trimmed,
          })
          .then(() => void load());
      });
    } else {
      notify(d.library.newFolder, d.library.newFolderHint);
    }
  };

  const carouselStyle = {
    marginHorizontal: -screenPadding,
  } as const;
  const carouselContent = {
    gap: 14,
    paddingHorizontal: screenPadding,
  } as const;

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: colors.bg }}
      edges={["top"]}
    >
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: screenPadding,
          paddingBottom: insets.bottom + tabBarClearance,
        }}
      >
        {/* Brand lockup + capture icon — discovery only, no search here (v3) */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingVertical: 8,
          }}
        >
          <Image
            source={require("../../../../assets/images/brand-icon-source.png")}
            // ~wordmark cap height (Bitter 700/30); nudged for optical balance.
            style={{ width: 40, height: 40, marginTop: -2 }}
            accessibilityIgnoresInvertColors
          />
          <Text
            accessibilityRole="header"
            style={{
              flex: 1,
              color: colors.text,
              fontSize: fontSize.wordmark,
              letterSpacing: -0.3,
              fontFamily: fonts.display,
            }}
          >
            Mealy
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={d.library.addRecipeA11y}
            onPress={() => router.push("/capture")}
            style={({ pressed }) => ({
              width: minTapTarget,
              height: minTapTarget,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: minTapTarget / 2,
              backgroundColor: pressed ? colors.cardPressed : "transparent",
            })}
          >
            <Ionicons name="add" size={28} color={colors.text} />
          </Pressable>
          {/* v3.1b: Settings left the tab bar — NYT top-right gear, icon only */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={d.library.settingsA11y}
            onPress={() => router.push("/settings")}
            style={({ pressed }) => ({
              width: minTapTarget,
              height: minTapTarget,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: minTapTarget / 2,
              backgroundColor: pressed ? colors.cardPressed : "transparent",
            })}
          >
            <Ionicons name="settings-outline" size={24} color={colors.text} />
          </Pressable>
        </View>

        <QuickFilters
          active={activeFilters}
          onToggle={toggleFilter}
          leading={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={d.library.addedByTitle}
              onPress={() => setUploaderSheetOpen(true)}
              style={({ pressed }) => ({
                minHeight: 36,
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                borderRadius: 999,
                paddingHorizontal: 14,
                borderWidth: uploaderFilter ? 0 : 1,
                borderColor: colors.border,
                backgroundColor: uploaderFilter
                  ? colors.accent
                  : pressed
                    ? colors.cardPressed
                    : "transparent",
              })}
            >
              <Ionicons
                name="person-outline"
                size={13}
                color={uploaderFilter ? colors.accentText : colors.text}
              />
              <Text
                style={{
                  color: uploaderFilter ? colors.accentText : colors.text,
                  fontSize: fontSize.meta,
                  fontFamily: fonts.uiMedium,
                }}
              >
                {uploaderOptions.find((o) => o.id === uploaderFilter)?.name ??
                  d.library.addedByEveryone}
              </Text>
              <Ionicons
                name="chevron-down"
                size={12}
                color={uploaderFilter ? colors.accentText : colors.text}
              />
            </Pressable>
          }
        />

        <View style={{ marginBottom: 20 }} />

        {/* Background imports (capture_jobs): running + failed, newest first. */}
        {captureJobs.length > 0 ? (
          <View style={{ gap: 10, marginBottom: 20 }}>
            {captureJobs.map((job) =>
              job.status === "done" && job.duplicate_of ? (
                <DuplicateJobCard key={job.id} job={job} onChanged={() => void load()} />
              ) : (
                <CaptureJobCard key={job.id} job={job} onChanged={() => void load()} />
              ),
            )}
          </View>
        ) : null}

        {!loaded || !recipesQuery.data ? (
          <Loading />
        ) : recipes.length === 0 ? (
          householdRecipes.length > 0 ? (
            <EmptyState
              message={d.library.noFilterMatches}
              actionLabel={d.library.clearFilters}
              onAction={() => {
                setActiveFilters(new Set());
                setUploaderFilter(null);
              }}
            />
          ) : (
            <EmptyState
              message={d.library.emptyLibrary}
              actionLabel={d.library.addFirstRecipe}
              onAction={() => router.push("/capture")}
            />
          )
        ) : activeFilters.size > 0 ? (
          <View style={{ paddingTop: 8 }}>
            {filteredRecipes.map((recipe, i) => (
              <View key={recipe.id}>
                {i > 0 ? <Hairline /> : null}
                <RecipeRow
                  recipe={recipe}
                  onPress={() => openRecipe(recipe.id)}
                />
              </View>
            ))}
            {filteredRecipes.length === 0 ? (
              <EmptyState
                message={d.library.noFilterMatches}
                actionLabel={d.library.clearFilters}
                onAction={() => setActiveFilters(new Set())}
              />
            ) : null}
          </View>
        ) : (
          <View>
            {hero ? (
              <Hero
                recipe={hero}
                saved={savedSet.has(hero.id)}
                onPress={() => openRecipe(hero.id)}                onSave={() => setSaveRecipe(hero)}
              />
            ) : null}

            {recentlyViewed.length > 0 ? (
              <View style={{ paddingTop: 16, gap: 12 }}>
                <RecentlyViewedHeader
                  title={d.library.recentlyViewed}
                  onPress={() => router.push("/recently-viewed")}
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingHorizontal: screenPadding }}
                  style={carouselStyle}
                >
                  {recentlyViewed.map((recipe) => (
                    <RecentlyViewedCard
                      key={recipe.id}
                      recipe={recipe}
                      onPress={() => openRecipe(recipe.id)}
                    />
                  ))}
                </ScrollView>
                <Hairline />
              </View>
            ) : null}

            {upcoming.length > 0 ? (
              <View style={{ paddingTop: 16, gap: 12 }}>
                <SectionHeader
                  title={d.library.upcomingMeals}
                  linkLabel={d.library.seeAll}
                  onLinkPress={() => router.navigate("/plan")}
                />
                <UpNextCarousel
                  cells={upcoming}
                  onOpenRecipe={(id, servings) =>
                    router.push({
                      pathname: "/recipe/[id]",
                      params: { id, planServings: String(servings) },
                    })
                  }
                  // No onPressCell: on Home, tapping a card opens its recipe
                  // (or does nothing for a meal without one).
                  onPlanMore={() => router.navigate("/plan")}
                />
                <Hairline />
              </View>
            ) : null}

            {kitchenNotes ? (
              <KitchenNotesBand
                pick={kitchenNotes.pick}
                leadCover={kitchenNotes.leadCover}
                dateLabel={new Date().toLocaleDateString(locale, {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                })}
                onOpen={(article) => router.push(`/article/${article.id}`)}
                onSeeAll={() => router.push("/articles")}
              />
            ) : null}

            {carousel.length > 0 ? (
              <View style={{ paddingTop: 16, gap: 12 }}>
                <SectionHeader title={d.library.suggestedForYou} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={carouselContent}
                  style={carouselStyle}
                >
                  {carousel.map((recipe) => (
                    <CarouselCard
                      key={recipe.id}
                      recipe={recipe}
                      saved={savedSet.has(recipe.id)}
                      onPress={() => openRecipe(recipe.id)}
                      onSave={() => setSaveRecipe(recipe)}
                    />
                  ))}
                </ScrollView>
                <Hairline />
              </View>
            ) : null}

            {recentlyAdded.length > 0 ? (
              <View style={{ paddingTop: 16, gap: 12 }}>
                <SectionHeader title={d.library.recentlyAdded} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={carouselContent}
                  style={carouselStyle}
                >
                  {recentlyAdded.map((recipe) => (
                    <CarouselCard
                      key={recipe.id}
                      recipe={recipe}
                      saved={savedSet.has(recipe.id)}
                      onPress={() => openRecipe(recipe.id)}
                      onSave={() => setSaveRecipe(recipe)}
                    />
                  ))}
                </ScrollView>
                <Hairline />
              </View>
            ) : null}

            {/* Browse-everything entry point; Search stays the full list. */}
            {allRecipes.length > 0 ? (
              <View style={{ paddingTop: 16, gap: 12 }}>
                <SectionHeader
                  title={d.library.allRecipes}
                  linkLabel={d.library.seeAll}
                  onLinkPress={() => router.navigate("/search")}
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={carouselContent}
                  style={carouselStyle}
                >
                  {allRecipes.map((recipe) => (
                    <CarouselCard
                      key={recipe.id}
                      recipe={recipe}
                      saved={savedSet.has(recipe.id)}
                      onPress={() => openRecipe(recipe.id)}
                      onSave={() => setSaveRecipe(recipe)}
                    />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* Recipe Box (spec 2026-08-24): my folders, then the family's. */}
            <View style={{ paddingTop: 24, gap: 12 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <View style={{ flex: 1 }}>
                  <SectionHeader
                    title={d.library.yourFolders}
                    linkLabel={d.library.newFolderLink}
                    onLinkPress={createFolderPrompt}
                    style={{ marginRight: 5 }}
                  />
                </View>
                {(
                  [
                    ["grid", "grid"],
                    ["list", "list"],
                  ] as [FolderView, keyof typeof Ionicons.glyphMap][]
                ).map(([view, icon]) => {
                  const selected = folderView === view;
                  return (
                    <Pressable
                      key={view}
                      accessibilityRole="button"
                      accessibilityLabel={
                        view === "grid"
                          ? d.library.gridViewA11y
                          : d.library.listViewA11y
                      }
                      accessibilityState={{ selected }}
                      onPress={() => changeFolderView(view)}
                      hitSlop={4}
                      style={({ pressed }) => ({
                        width: 36,
                        height: 36,
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: 8,
                        backgroundColor:
                          pressed || selected
                            ? colors.cardPressed
                            : "transparent",
                      })}
                    >
                      <Ionicons
                        name={icon}
                        size={18}
                        color={selected ? colors.text : colors.textMuted}
                      />
                    </Pressable>
                  );
                })}
              </View>
              <FolderCollection
                folders={myFolders}
                view={folderView}
                coverByRecipe={coverByRecipe}
                onOpen={(id) => router.push(`/folder/${id}`)}
                onMenu={folderMenu}
              />
              {myFolders.length === 0 ? (
                <Muted>{d.library.foldersEmptyHint}</Muted>
              ) : null}
              {otherFolders.map((group) => (
                <View key={group.ownerId} style={{ gap: 12, paddingTop: 8 }}>
                  <Eyebrow>
                    {memberEmails.get(group.ownerId) ?? d.library.familyMember}
                  </Eyebrow>
                  <FolderCollection
                    folders={group.folders}
                    view={folderView}
                    coverByRecipe={coverByRecipe}
                    onOpen={(id) => router.push(`/folder/${id}`)}
                  />
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>

      {sheetRecipe ? (
        <AddToWeekSheet
          visible
          recipeId={sheetRecipe.id}
          recipeTitle={sheetRecipe.title}
          onClose={() => setSheetRecipe(null)}
          onAdded={() => void load()}
        />
      ) : null}

        <BottomSheetModal
          visible={uploaderSheetOpen}
          onClose={() => setUploaderSheetOpen(false)}
          scrimColor="rgba(0,0,0,0.5)"
          cardStyle={{
            backgroundColor: colors.card,
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            padding: screenPadding,
            paddingBottom: screenPadding + 12,
            gap: 4,
          }}
        >
              <Eyebrow style={{ marginBottom: 8 }}>{d.library.addedByTitle}</Eyebrow>
              {[{ id: null as string | null, name: d.library.addedByEveryone }, ...uploaderOptions].map(
                (option) => {
                  const selected = uploaderFilter === option.id;
                  return (
                    <Pressable
                      key={option.id ?? "everyone"}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setUploaderFilter(option.id);
                        setUploaderSheetOpen(false);
                      }}
                      style={({ pressed }) => ({
                        minHeight: 44,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        borderRadius: 10,
                        paddingHorizontal: 10,
                        backgroundColor: pressed ? colors.cardPressed : "transparent",
                      })}
                    >
                      <Text
                        style={{
                          color: colors.text,
                          fontSize: fontSize.base,
                          fontFamily: selected ? fonts.uiSemi : fonts.uiMedium,
                        }}
                      >
                        {option.name}
                      </Text>
                      {selected ? (
                        <Ionicons name="checkmark" size={18} color={colors.accent} />
                      ) : null}
                    </Pressable>
                  );
                },
              )}
        </BottomSheetModal>

      {saveRecipe ? (
        <SaveSheet
          visible
          recipeId={saveRecipe.id}
          recipeTitle={saveRecipe.title}
          householdId={householdId}
          userId={userId}
          onClose={() => setSaveRecipe(null)}
          onAddToWeek={() => {
            const r = saveRecipe;
            setSaveRecipe(null);
            if (r) setSheetRecipe(r);
          }}
          onChanged={() => void load()}
        />
      ) : null}
    </SafeAreaView>
  );
}

/** Background import status card: spinner while running, retry/dismiss on failure. */
function CaptureJobCard({
  job,
  onChanged,
}: {
  job: CaptureJobRow;
  onChanged: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const failed = job.status === "failed";
  const detail =
    job.error === JOB_ERROR_SITE_BLOCKED
      ? d.library.importSiteBlocked
      : job.error === JOB_ERROR_NO_RECIPE || !job.error
        ? d.library.importNoRecipe
        : job.error;
  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: radius.card,
        padding: 14,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        {failed ? (
          <Ionicons name="alert-circle-outline" size={20} color={colors.danger} />
        ) : (
          <ActivityIndicator size="small" color={colors.textMuted} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            style={{
              color: failed ? colors.danger : colors.text,
              fontSize: fontSize.base,
              fontFamily: fonts.uiSemi,
            }}
          >
            {failed ? d.library.importFailed : d.library.importingRecipe}
          </Text>
          <Muted numberOfLines={1}>{job.input}</Muted>
        </View>
      </View>
      {failed ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
          <Muted style={{ flex: 1 }} numberOfLines={3}>
            {detail}
          </Muted>
          {(
            [
              [
                d.library.importRetry,
                () => void retryCaptureJob(job.id).then(onChanged),
              ],
              [
                d.library.importDismiss,
                () => void dismissCaptureJob(job.id).then(onChanged),
              ],
            ] as const
          ).map(([label, onPress]) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              onPress={onPress}
              hitSlop={8}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <Text
                style={{
                  color: colors.text,
                  fontSize: fontSize.base,
                  fontFamily: fonts.uiSemi,
                }}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Grid/list renderer for a set of folders (NYT Recipe Box views). */
function FolderCollection({
  folders,
  view,
  coverByRecipe,
  onOpen,
  onMenu,
}: {
  folders: FolderSummary[];
  view: FolderView;
  coverByRecipe: Map<string, string | null>;
  onOpen: (id: string) => void;
  /** Present only for folders the viewer owns (⋯ quick actions). */
  onMenu?: (folder: FolderSummary, e?: GestureResponderEvent) => void;
}) {
  if (view === "list") {
    return (
      <View style={{ gap: 8 }}>
        {folders.map((f) => (
          <FolderRowItem
            key={f.id}
            folder={f}
            cover={collageCovers(f, coverByRecipe)[0]}
            onPress={() => onOpen(f.id)}
            onMenu={onMenu ? (e?: GestureResponderEvent) => onMenu(f, e) : undefined}
          />
        ))}
      </View>
    );
  }
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "space-between",
        rowGap: 24,
      }}
    >
      {folders.map((f) => (
        <FolderGridItem
          key={f.id}
          folder={f}
          covers={collageCovers(f, coverByRecipe)}
          onPress={() => onOpen(f.id)}
          onMenu={onMenu ? (e?: GestureResponderEvent) => onMenu(f, e) : undefined}
        />
      ))}
    </View>
  );
}

/** ⋯ quick-actions button shared by both folder views. */
function FolderMenuButton({
  name,
  onPress,
}: {
  name: string;
  onPress: (e?: GestureResponderEvent) => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={fmt(d.library.folderOptionsA11y, { name })}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, padding: 4 })}
    >
      <Ionicons name="ellipsis-horizontal" size={20} color={colors.textMuted} />
    </Pressable>
  );
}

/**
 * Collage tile size for a folder holding `count` recipes (capped at 4):
 * 1 → full square, 2 → side-by-side halves, 3 → two on top + one wide
 * below, 4 → the 2×2 grid.
 */
function collageTileStyle(count: number, index: number) {
  if (count <= 1) return { width: "100%", height: "100%" } as const;
  if (count === 2) return { width: "48.5%", height: "100%" } as const;
  if (count === 3 && index === 2) return { width: "100%", height: "48.5%" } as const;
  return { width: "48.5%", height: "48.5%" } as const;
}

/** NYT Recipe Box grid tile: gapped collage (up to 2×2), name + ⋯ row, count. */
function FolderGridItem({
  folder,
  covers,
  onPress,
  onMenu,
}: {
  folder: FolderSummary;
  covers: (string | null)[];
  onPress: () => void;
  onMenu?: (e?: GestureResponderEvent) => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  // The ⋯ button overlays the name row from outside the tile pressable:
  // nested role="button" pressables render nested <button>s on web.
  return (
    <View style={{ width: "47.5%" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={fmt(d.library.openFolderA11y, { name: folder.name })}
        onPress={onPress}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      >
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignContent: "space-between",
            aspectRatio: 1,
            borderRadius: radius.card,
            overflow: "hidden",
          }}
        >
          {covers.map((path, i) => (
            <RecipeImage
              key={i}
              path={path}
              style={collageTileStyle(covers.length, i)}
              iconSize={20}
            />
          ))}
        </View>
        <View style={{ paddingTop: 8, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                color: colors.text,
                fontSize: fontSize.cardTitle,
                fontFamily: fonts.displaySemi,
              }}
            >
              {folder.name}
            </Text>
            {/* Spacer keeps the name clear of the overlaid ⋯ button. */}
            {onMenu ? <View style={{ width: 28 }} /> : null}
          </View>
          <Muted>
            {fmt(
              folder.recipeIds.length === 1
                ? d.library.recipeCountOne
                : d.library.recipeCountMany,
              { count: folder.recipeIds.length },
            )}
          </Muted>
        </View>
      </Pressable>
      {onMenu ? (
        <View style={{ position: "absolute", right: -4, bottom: 16 }}>
          <FolderMenuButton name={folder.name} onPress={onMenu} />
        </View>
      ) : null}
    </View>
  );
}

/** NYT Recipe Box list row: single cover thumbnail, name, count, ⋯. */
function FolderRowItem({
  folder,
  cover,
  onPress,
  onMenu,
}: {
  folder: FolderSummary;
  cover: string | null;
  onPress: () => void;
  onMenu?: (e?: GestureResponderEvent) => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  // The ⋯ button sits beside (not inside) the row pressable: nested
  // role="button" pressables render nested <button>s on web — invalid HTML.
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={fmt(d.library.openFolderA11y, { name: folder.name })}
        onPress={onPress}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          paddingVertical: 6,
          backgroundColor: pressed ? colors.cardPressed : "transparent",
        })}
      >
        <RecipeImage
          path={cover}
          style={{ width: 64, height: 64, borderRadius: 8 }}
          iconSize={20}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            numberOfLines={1}
            style={{
              color: colors.text,
              fontSize: fontSize.cardTitle,
              fontFamily: fonts.displaySemi,
            }}
          >
            {folder.name}
          </Text>
          <Muted>
            {fmt(
              folder.recipeIds.length === 1
                ? d.library.recipeCountOne
                : d.library.recipeCountMany,
              { count: folder.recipeIds.length },
            )}
          </Muted>
        </View>
      </Pressable>
      {onMenu ? <FolderMenuButton name={folder.name} onPress={onMenu} /> : null}
    </View>
  );
}
