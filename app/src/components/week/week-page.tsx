// The one-page week planner (design A, 2026-11-15), opened from the Meal
// plans home (plan/index) at plan/detail: week chips on top, a progress
// line, compact day rows, and sheets for adding a meal, its details, who's
// home and the review/approve hand-off.

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, View, type GestureResponderEvent } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddToWeekSheet } from '@/components/add-to-week';
import { LiveCard } from '@/components/ai-week-live';
import { AiWeekPlanner, type PlannerContext } from '@/components/ai-week-planner';
import { ChangeMealPanel, PlannerPanel, type PanelIdea, type PanelPick, type PanelRecipe } from '@/components/change-meal-panel';
import { IdeaSheet } from '@/components/idea-sheet';
import { PersonChip } from '@/components/person-chip';
import { Button, Eyebrow, Muted } from '@/components/ui';
import { useWeekSummaryState } from '@/components/week-chips';
import { AddMealSheet, type AddPick, type AddRecipe, type MenuChoice } from '@/components/week/add-meal-sheet';
import { DayRows, type DayRowsPick } from '@/components/week/day-rows';
import { DayView } from '@/components/week/day-view';
import { SaveMenuSheet, UseMenuSheet, type MenuSlotView } from '@/components/week/menu-sheets';
import { MonthView } from '@/components/week/month-view';
import { MotionPane, PeriodBar, ViewSwitch, usePeriodCounts, type Motion, type PeriodChip } from '@/components/week/period-bar';
import { ChipsSkeleton, WeekSkeleton } from '@/components/week/week-skeleton';
import { SlotPickerSheet, type PickerCell } from '@/components/week/slot-picker-sheet';
import { PersonDayRows } from '@/components/week/person-day-rows';
import { HomeSheet, type AwayChange } from '@/components/week/home-sheet';
import { MealSheet, type DishActions, type MealPatch, type SheetDish } from '@/components/week/meal-sheet';
import { DeleteWeekSheet } from '@/components/week/delete-week-sheet';
import { ReviewSheet, type ReviewItem } from '@/components/week/review-sheet';
import { Badge, Pill } from '@/components/week/sheet';
import { TimeAwaySheet } from '@/components/week/time-away-sheet';
import { findSchoolChild, isSalad, sideSuggestions } from '@/lib/ai-week';
import { useHousehold } from '@/lib/auth';
import { useHouseholdPersons, useHouseholdRecipes, usePlanHistory, useRefetchOnFocus, useTimeAway } from '@/lib/household-data';
import type { AutoCandidate } from '@/lib/auto-plan';
import { matchCanonical, normalizeRaw } from '@/lib/canonical';
import { looksLikeDessert, resolveProteinCategory, type ProteinCategory } from '@/lib/category';
import { confirmDestructive, notify } from '@/lib/confirm';
import { normalizeDietProfile } from '@/lib/diet';
import { shareEmployeeLink } from '@/lib/employee-link';
import { computeRecipeFodmap, recipeFodmapTier } from '@/lib/fodmap';
import { fmt, useI18n } from '@/lib/i18n';
import { invalidateLists } from '@/lib/list-refresh';
import { normalizeMealTimes } from '@/lib/meal-times';
import { deleteMenu, insertRows, loadMenus, saveMenu } from '@/lib/menus';
import { backOr } from '@/lib/nav';
import { anchorFromEvent, pickOption } from '@/lib/options';
import {
  addWeeks,
  awayIds,
  dayDate,
  effectivePersonIds,
  plannedEvents,
  slotEntries,
  upsertEntryPayload,
  weekStart,
  type MealSlot,
  type PlanAbsence,
  type PlanEntry,
} from '@/lib/plan';
import { copyEntriesToWeek, weekEntryCount } from '@/lib/plan-copy';
import { ideaPayload, isPastDay, type PlanIdea } from '@/lib/plan-ideas';
import {
  dayChips,
  monthChips,
  monthKey,
  olderMonths,
  relativeDay,
  weeksForDays,
  weeksForMonths,
  type MonthRef,
} from '@/lib/period-chips';
import { quotaProgress } from '@/lib/quotas';
import { supabase } from '@/lib/supabase';
import {
  floatingActionOffset,
  fonts,
  fontSize,
  minTapTarget,
  radius,
  screenPadding,
  tabBarClearance,
  useTheme,
} from '@/lib/theme';
import { awayCellsForWeek, lastAwayMeal, withTimeAway, withoutAwayChanges, type TimeAway } from '@/lib/time-away';
import { withLocalizedTitles } from '@/lib/translations';
import { useCanonicalIndex } from '@/lib/use-canonical';
import { weekDeleteSummary } from '@/lib/week-delete';
import { parseRoutine } from '@/lib/plan-routine';
import {
  addSuggestions,
  chipWeeks,
  detachPerson,
  everyoneAway,
  mergeSlot,
  movePeople,
  openMeals,
  removeDish,
  splitSlot,
  weekProgress,
  type PersonMeal,
  type SlotChanges,
} from '@/lib/week-page';
import {
  addWeekToCalendar,
  printWeek,
  weekIcs,
  weekPlanHtml,
  weekPlanText,
  type ExportLabels,
  type ExportMeal,
} from '@/lib/week-export';
import {
  canTakeMeals,
  cellKey,
  ideaDishes,
  layMenu,
  menuItemsFromWeek,
  menuRows,
  menuShape,
  planCopy,
  planMove,
  removalIds,
  type Cell,
  type Menu,
} from '@/lib/week-moves';
import type { IngredientRow as IngredientData } from '@/lib/worker';

interface Person {
  id: string;
  name: string;
  is_employee: boolean;
  diet_profile: unknown;
  avatar_color?: string | null;
  share_token?: string | null;
}

interface RecipeLite {
  id: string;
  title: string;
  tags: string[];
  needs_review: boolean;
  cover_image_path: string | null;
  ingredients?: IngredientData[];
  prep_minutes: number | null;
  cook_minutes: number | null;
  servings: number | null;
  fodmap_override?: 'low' | 'moderate' | 'high' | null;
  meal_type?: 'main' | 'breakfast' | 'dessert' | 'side' | null;
  dish_type?: string | null;
  variant_of?: string | null;
  variant_kind?: 'low_fodmap' | 'custom' | null;
}

interface MealPlanRow {
  id: string;
  week_start: string;
  status: 'draft' | 'approved';
  employee_notes: string[] | null;
}

type AddTarget =
  | { mode: 'add'; day: number; slot: MealSlot }
  | { mode: 'side'; entry: PlanEntry }
  /** A dish for one person only (design D1), replacing what they ate at this meal. */
  | { mode: 'plate'; day: number; slot: MealSlot; personIds: string[] };

const PLAN_COLUMNS = 'id, week_start, status, employee_notes';

export function WeekPage({ showBack = false }: { showBack?: boolean }) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const t = d.weekPage;
  const { householdId } = useHousehold();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const index = useCanonicalIndex();
  const slotLabel = (slot: MealSlot) => (slot === 'lunch' ? d.common.lunch : d.common.dinner);

  const currentWeek = weekStart(new Date());
  const { week: weekParam } = useLocalSearchParams<{ week?: string }>();
  const [weekIso, setWeekIso] = useState(() =>
    weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam) ? weekParam : currentWeek
  );
  useEffect(() => {
    if (weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam)) setWeekIso(weekParam);
  }, [weekParam]);

  const [plan, setPlan] = useState<MealPlanRow | null>(null);
  const [entries, setEntries] = useState<PlanEntry[]>([]);
  /** Eating-out marks saved for this week (plan_absences); `absences` below adds time away. */
  const [planAbsences, setAbsences] = useState<PlanAbsence[]>([]);
  const [ideas, setIdeas] = useState<PlanIdea[]>([]);
  const [loadedWeek, setLoadedWeek] = useState<string | null>(null);
  // Shared with the library and search (lib/household-data): cached across
  // tabs and revalidated on focus once stale.
  const recipesQuery = useHouseholdRecipes(householdId);
  const personsQuery = useHouseholdPersons(householdId);
  const historyQuery = usePlanHistory(householdId);
  useRefetchOnFocus(recipesQuery, personsQuery, historyQuery);
  const persons = useMemo(() => (personsQuery.data ?? []) as Person[], [personsQuery.data]);
  const recipes = useMemo(
    () =>
      withLocalizedTitles<RecipeLite>(
        [...(recipesQuery.data ?? [])].sort((a, b) => a.title.localeCompare(b.title)),
        locale
      ),
    [recipesQuery.data, locale]
  );
  /** Most recent past week each recipe was planned for. */
  const lastPlanned = useMemo(() => {
    const last = new Map<string, string>();
    for (const row of historyQuery.data ?? []) {
      if (row.week_start >= currentWeek) continue;
      const prev = last.get(row.recipe_id);
      if (!prev || row.week_start > prev) last.set(row.recipe_id, row.week_start);
    }
    return last;
  }, [historyQuery.data, currentWeek]);
  /** Latest past week_start each recipe was planned (freshness for suggestions). */
  /** Future weeks that already hold meals or ideas (extra chips). */
  const [laterWeeks, setLaterWeeks] = useState<string[]>([]);
  const [olderWeeks, setOlderWeeks] = useState<string[]>([]);
  /** The past/later weeks lists are in (so "Older" won't pop in late). */
  const [weeksListed, setWeeksListed] = useState(false);
  const [summaryKey, setSummaryKey] = useState(0);
  const [busy, setBusy] = useState(false);

  // Sheets
  const [addTarget, setAddTarget] = useState<AddTarget | null>(null);
  const [openEntryId, setOpenEntryId] = useState<string | null>(null);
  /** Person tab (design D1): null = Everyone, else that person's week. */
  const [viewPersonId, setViewPersonId] = useState<string | null>(null);
  const [homeOpen, setHomeOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [ideaSheetOpen, setIdeaSheetOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [ideaToPlan, setIdeaToPlan] = useState<PlanIdea | null>(null);
  /** The dish being swapped in the change-meal panel (same panel as the ✦ planner). */
  const [swapEntry, setSwapEntry] = useState<PlanEntry | null>(null);
  /** Ideas parked for later weeks, loaded the first time the panel opens. */
  const [laterIdeas, setLaterIdeas] = useState<PlanIdea[] | null>(null);
  /** Swapping a dinner that feeds someone's leftovers: ask what they eat instead. */
  const [chainAsk, setChainAsk] = useState<{ entry: PlanEntry; pick: PanelPick; leftovers: PlanEntry[] } | null>(null);
  const [chainChoice, setChainChoice] = useState<'new' | 'off'>('new');
  const [liveSummary, setLiveSummary] = useState<{ meals: number; employee: number } | null>(null);
  const [toast, setToast] = useState<{ text: string; entryId: string | null } | null>(null);
  // ---------- week-plan ideas from Paprika (2026-12-12) ----------
  /** Day / Week / Month switch; Week is the page as it always was. */
  const [view, setView] = useState<'day' | 'week' | 'month'>('week');
  const [dayIndex, setDayIndex] = useState(() => (new Date().getDay() + 6) % 7);
  const [monthCursor, setMonthCursor] = useState(() => ({ year: new Date().getFullYear(), month: new Date().getMonth() }));
  /** Select mode (tick meals, then Move / Copy / To ideas / Remove) or Rearrange (pick up, drop). */
  const [pickMode, setPickMode] = useState<'select' | 'rearrange' | null>(null);
  const [selected, setSelected] = useState<Cell[]>([]);
  const [picker, setPicker] = useState<'move' | 'copy' | null>(null);
  const [picks, setPicks] = useState<Cell[]>([]);
  const [menus, setMenus] = useState<Menu[]>([]);
  const [menuOpen, setMenuOpen] = useState<Menu | null>(null);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadWeek = useCallback(
    async (week: string) => {
      const [{ data: planRow }, { data: ideaRows }] = await Promise.all([
        supabase
          .from('meal_plans')
          .select(PLAN_COLUMNS)
          .eq('household_id', householdId)
          .eq('week_start', week)
          .maybeSingle(),
        supabase
          .from('plan_ideas')
          .select('*')
          .eq('household_id', householdId)
          .eq('week_start', week)
          .order('created_at'),
      ]);
      setIdeas((ideaRows as PlanIdea[]) ?? []);
      setPlan((planRow as MealPlanRow) ?? null);
      if (planRow) {
        const [{ data: entryRows }, { data: absenceRows }] = await Promise.all([
          supabase.from('plan_entries').select('*').eq('meal_plan_id', planRow.id),
          supabase.from('plan_absences').select('day, slot, person_id').eq('meal_plan_id', planRow.id),
        ]);
        setEntries((entryRows as PlanEntry[]) ?? []);
        setAbsences((absenceRows as PlanAbsence[]) ?? []);
      } else {
        setEntries([]);
        setAbsences([]);
      }
      setLoadedWeek(week);
      setSummaryKey((k) => k + 1);
    },
    [householdId]
  );

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const [{ data: planRows }, { data: ideaWeeks }] =
          await Promise.all([
            supabase.from('meal_plans').select('week_start').eq('household_id', householdId),
            supabase
              .from('plan_ideas')
              .select('week_start')
              .eq('household_id', householdId)
              .gte('week_start', currentWeek),
          ]);
        if (cancelled) return;
        const planWeeks = ((planRows ?? []) as { week_start: string }[]).map((p) => p.week_start);
        setLaterWeeks([
          ...new Set([
            ...planWeeks.filter((w) => w > currentWeek),
            ...((ideaWeeks ?? []) as { week_start: string }[]).map((i) => i.week_start),
          ]),
        ]);
        setOlderWeeks(planWeeks.filter((w) => w < addWeeks(currentWeek, -1)).sort().reverse());
        setWeeksListed(true);
        await loadWeek(weekIso);
        const saved = await loadMenus(householdId);
        if (!cancelled) setMenus(saved);
      })();
      return () => {
        cancelled = true;
      };
    }, [householdId, weekIso, loadWeek, currentWeek])
  );

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    []
  );

  const recipeById = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const eaters = useMemo(() => persons.filter((p) => !p.is_employee), [persons]);
  const eaterIds = useMemo(() => eaters.map((p) => p.id), [eaters]);
  const employee = persons.find((p) => p.is_employee) ?? null;
  const schoolChild = useMemo(() => findSchoolChild(persons), [persons]);
  // Time away (migration 0046): every eater is out for those meals, so
  // planning, counts and the AI planner skip them. Never saved as absences.
  const timeAwayQuery = useTimeAway(householdId);
  useRefetchOnFocus(timeAwayQuery);
  const timeAway = useMemo(() => timeAwayQuery.data ?? [], [timeAwayQuery.data]);
  const awayCells = useMemo(() => awayCellsForWeek(timeAway, weekIso), [timeAway, weekIso]);
  const absences = useMemo(() => withTimeAway(planAbsences, awayCells, eaterIds), [planAbsences, awayCells, eaterIds]);
  /** Absences time away adds (not in plan_absences). */
  const awayAdded = useMemo(() => absences.slice(planAbsences.length), [absences, planAbsences]);
  /** Time away sheet: undefined = closed, null = new (this week picked), else the period. */
  const [awayEditing, setAwayEditing] = useState<TimeAway | null | undefined>(undefined);
  const isPastWeek = weekIso < currentWeek;
  const loaded = loadedWeek === weekIso && !!recipesQuery.data && !!personsQuery.data;
  const todayIndex = Array.from({ length: 7 }, (_, day) => day).findIndex(
    (day) => dayDate(weekIso, day).toDateString() === new Date().toDateString()
  );

  const titleOf = (e: Pick<PlanEntry, 'custom_title' | 'recipe_id'>) =>
    e.custom_title ?? (e.recipe_id ? recipeById.get(e.recipe_id)?.title : undefined) ?? d.plan.recipeFallback;
  const ideaTitle = (idea: PlanIdea) =>
    idea.custom_title ?? (idea.recipe_id ? recipeById.get(idea.recipe_id)?.title : undefined) ?? d.plan.recipeFallback;
  const categoryOf = useCallback(
    (r: RecipeLite) => resolveProteinCategory(r.tags, r.ingredients, index),
    [index]
  );

  // ---------- chips ----------
  const chips = useMemo(() => chipWeeks(currentWeek, laterWeeks), [currentWeek, laterWeeks]);
  const { summaries, ready: summariesReady } = useWeekSummaryState(householdId, chips, true, summaryKey);
  const shortDate = (week: string) =>
    dayDate(week, 0).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  const chipLabel = (week: string) =>
    week === currentWeek
      ? d.plan.thisWeek
      : week === addWeeks(currentWeek, 1)
        ? d.plan.nextWeek
        : week === addWeeks(currentWeek, -1)
          ? t.lastWeek
          : shortDate(week);
  /** Header: "This week" over the week's dates ("16 – 22 Nov"). */
  const weekEyebrow = [currentWeek, addWeeks(currentWeek, 1), addWeeks(currentWeek, -1)].includes(weekIso)
    ? chipLabel(weekIso)
    : t.title;
  const weekRange = (() => {
    const first = dayDate(weekIso, 0);
    const last = dayDate(weekIso, 6);
    const full = (date: Date) => date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
    const dayOnly = (date: Date) => date.toLocaleDateString(locale, { day: 'numeric' });
    if (first.getMonth() !== last.getMonth()) return `${full(first)} – ${full(last)}`;
    // Name the month once, on the side the locale puts it ("Nov 9 – 15" or "9 – 15 nov").
    return /^\d/.test(full(last)) ? `${dayOnly(first)} – ${full(last)}` : `${full(first)} – ${dayOnly(last)}`;
  })();
  const chipSub = (week: string) => {
    const s = summaries.get(week);
    if (s && s.meals > 0) return fmt(t.chipMeals, { n: s.meals });
    if (s && s.ideas > 0) return fmt(t.chipIdeas, { n: s.ideas });
    if (week === currentWeek || week === addWeeks(currentWeek, 1)) {
      return `${shortDate(week)} – ${dayDate(week, 6).toLocaleDateString(locale, { day: 'numeric' })}`;
    }
    return t.chipEmpty;
  };

  // ---------- progress & balance ----------
  const progress = useMemo(() => weekProgress(entries, absences, eaterIds), [entries, absences, eaterIds]);
  const open = useMemo(
    () => (isPastWeek ? [] : openMeals(entries, absences, eaterIds, weekIso)),
    [entries, absences, eaterIds, weekIso, isPastWeek]
  );

  const quotaChips = useMemo(() => {
    if (eaters.length === 0) return [];
    const quotaRecipes = recipes.map((r) => ({ ...r, category: categoryOf(r) }));
    const perPerson = eaters.map((person) =>
      quotaProgress(entries, person.id, quotaRecipes, normalizeDietProfile(person.diet_profile).proteinQuotas.targets)
    );
    const categories = new Set(perPerson.flat().map((p) => p.category));
    const out: { category: ProteinCategory; planned: number; target: number }[] = [];
    for (const category of ['meat', 'fish', 'vegetarian', 'legume'] as ProteinCategory[]) {
      if (!categories.has(category)) continue;
      const rows = perPerson
        .map((p) => p.find((row) => row.category === category))
        .filter((row) => row !== undefined);
      const target = Math.max(...rows.map((r) => r.min));
      if (target <= 0) continue;
      out.push({ category, planned: Math.min(...rows.map((r) => r.planned)), target });
    }
    return out;
  }, [eaters, entries, recipes, categoryOf]);

  const categoryName = (category: string) =>
    category === 'fish'
      ? d.plan.categoryFish
      : category === 'meat'
        ? d.plan.categoryMeat
        : category === 'vegetarian'
          ? d.plan.categoryVeg
          : category === 'legume'
            ? d.plan.categoryLegume
            : t.salad;

  const mains = useMemo(
    () => recipes.filter((r) => (r.meal_type ?? 'main') === 'main' && !looksLikeDessert(r.dish_type, r.tags)),
    [recipes]
  );
  const weeksSince = useCallback(
    (id: string) => {
      const last = lastPlanned.get(id);
      return last === undefined
        ? null
        : Math.max(0, Math.round((Date.parse(currentWeek) - Date.parse(last)) / 604_800_000));
    },
    [lastPlanned, currentWeek]
  );
  const toAddRecipe = useCallback(
    (r: RecipeLite): AddRecipe => ({
      id: r.id,
      title: r.title,
      cover_image_path: r.cover_image_path,
      category: categoryOf(r),
      isSalad: isSalad(r),
      weeksSince: weeksSince(r.id),
      totalMinutes:
        r.prep_minutes == null && r.cook_minutes == null ? null : (r.prep_minutes ?? 0) + (r.cook_minutes ?? 0),
    }),
    [categoryOf, weeksSince]
  );
  const addRecipes = useMemo(() => mains.map(toAddRecipe), [mains, toAddRecipe]);
  const allAddRecipes = useMemo(() => recipes.map(toAddRecipe), [recipes, toAddRecipe]);

  const mainEntries = useMemo(() => entries.filter((e) => splitSlot(entries, e.day, e.slot).main?.id === e.id), [entries]);
  const saladCount = mainEntries.filter((e) => e.recipe_id && recipeById.get(e.recipe_id) && isSalad(recipeById.get(e.recipe_id)!)).length;
  const missing = useMemo(() => {
    const short = quotaChips.filter((q) => q.planned < q.target).map((q) => q.category as string);
    return short.length > 0 ? short : saladCount === 0 ? ['salad'] : [];
  }, [quotaChips, saladCount]);

  const ideaIdByRecipe = useMemo(
    () => new Map(ideas.filter((i) => i.recipe_id).map((i) => [i.recipe_id!, i.id])),
    [ideas]
  );
  const suggestions = useMemo(() => {
    if (addTarget?.mode === 'side') {
      return { ideas: [], gaps: sideSuggestions(recipes, '', 6).map((r) => r.id), recent: [] };
    }
    return addSuggestions({
      recipes: addRecipes,
      ideaRecipeIds: ideas.map((i) => i.recipe_id).filter((id): id is string => !!id),
      plannedRecipeIds: new Set(entries.map((e) => e.recipe_id).filter((id): id is string => !!id)),
      missing,
    });
  }, [addTarget, recipes, addRecipes, ideas, entries, missing]);

  const tally = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of mainEntries) {
      const r = e.recipe_id ? recipeById.get(e.recipe_id) : undefined;
      if (!r) continue;
      const key = isSalad(r) ? 'salad' : categoryOf(r);
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return ['meat', 'fish', 'vegetarian', 'legume', 'salad']
      .filter((k) => counts.has(k))
      .map((k) => `${categoryName(k)} ${counts.get(k)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainEntries, recipeById, categoryOf, d]);

  // ---------- writes ----------
  const reload = async () => {
    await loadWeek(weekIso);
    invalidateLists('plan', 'groceries');
  };

  const ensurePlan = async (): Promise<string> => {
    if (plan) return plan.id;
    const { data, error } = await supabase
      .from('meal_plans')
      .insert({ household_id: householdId, week_start: weekIso })
      .select(PLAN_COLUMNS)
      .single();
    if (error || !data) throw new Error(error?.message ?? 'Could not create the week');
    setPlan(data as MealPlanRow);
    return (data as MealPlanRow).id;
  };

  /**
   * Open the next sheet once the current one has finished closing: iOS can't
   * present a modal while another is still animating out.
   */
  const afterSheet = (fn: () => void) => {
    if (Platform.OS === 'ios') setTimeout(fn, 450);
    else fn();
  };

  const showToast = (text: string, entryId: string | null) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, entryId });
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  };

  const onPick = async (pick: AddPick) => {
    const target = addTarget;
    if (!target) return;
    setAddTarget(null);
    const pickedTitle = 'recipeId' in pick ? (recipeById.get(pick.recipeId)?.title ?? '') : pick.customTitle;
    try {
      if (target.mode === 'plate') {
        const mealPlanId = await ensurePlan();
        const away = awayIds(absences, target.day, target.slot);
        await applySlotChanges(detachPerson(entries, target.day, target.slot, target.personIds, eaterIds, away));
        const rows = slotEntries(entries, target.day, target.slot).filter((r) => !r.leftover_of);
        const position = Math.max(...rows.map((r) => r.position), 0) + 1;
        await supabase.from('plan_entries').insert(
          upsertEntryPayload({
            mealPlanId,
            day: target.day,
            slot: target.slot,
            ...('recipeId' in pick ? { recipeId: pick.recipeId } : { customTitle: pick.customTitle }),
            personIds: target.personIds,
            guestCount: 0,
            assignedCook: 'family',
            position,
          })
        );
      } else if (target.mode === 'side') {
        const rows = slotEntries(entries, target.entry.day, target.entry.slot);
        const position = Math.max(...rows.map((r) => r.position), 0) + 1;
        await supabase.from('plan_entries').insert(
          upsertEntryPayload({
            mealPlanId: target.entry.meal_plan_id,
            day: target.entry.day,
            slot: target.entry.slot,
            ...('recipeId' in pick ? { recipeId: pick.recipeId } : { customTitle: pick.customTitle }),
            personIds: target.entry.person_ids,
            guestCount: target.entry.guest_count,
            assignedCook: 'family',
            position,
          })
        );
        afterSheet(() => setOpenEntryId(target.entry.id));
      } else {
        const mealPlanId = await ensurePlan();
        const position = slotEntries(entries, target.day, target.slot).length;
        const personIds = effectivePersonIds([], eaterIds, awayIds(absences, target.day, target.slot));
        const { data } = await supabase
          .from('plan_entries')
          .insert(
            upsertEntryPayload({
              mealPlanId,
              day: target.day,
              slot: target.slot,
              ...('recipeId' in pick ? { recipeId: pick.recipeId } : { customTitle: pick.customTitle }),
              personIds,
              guestCount: 0,
              assignedCook: 'family',
              position,
            })
          )
          .select('id')
          .single();
        if (data) showToast(fmt(t.added, { title: pickedTitle }), (data as { id: string }).id);
      }
      if (pick.ideaId) await supabase.from('plan_ideas').delete().eq('id', pick.ideaId);
    } catch {
      notify(d.common.genericError, '');
    }
    await reload();
  };

  /** Write the person_ids updates and deletes that detachPerson worked out. */
  const applySlotChanges = async (changes: SlotChanges) => {
    await Promise.all([
      ...changes.update.map((u) => supabase.from('plan_entries').update({ person_ids: u.person_ids }).eq('id', u.id)),
      changes.remove.length > 0
        ? supabase.from('plan_entries').delete().in('id', changes.remove)
        : Promise.resolve({ error: null }),
    ]);
  };

  // ---------- swap a dish (change-meal panel) ----------
  const openSwap = (entry: PlanEntry) => {
    setSwapEntry(entry);
    if (laterIdeas === null) {
      void supabase
        .from('plan_ideas')
        .select('*')
        .eq('household_id', householdId)
        .gt('week_start', weekIso)
        .order('week_start')
        .limit(30)
        .then(({ data }) => setLaterIdeas((data as PlanIdea[]) ?? []));
    }
  };

  /** A meal's own rows: the dish, its sides and any leftovers cooked from it. */
  const mealRowIds = (entry: PlanEntry) => {
    const split = splitSlot(entries, entry.day, entry.slot);
    const sides =
      split.main?.id === entry.id ? split.sides : (split.plates.find((p) => p.dish.id === entry.id)?.sides ?? []);
    return [entry.id, ...sides.map((x) => x.id), ...entries.filter((e) => e.leftover_of === entry.id).map((e) => e.id)];
  };

  const applySwap = async (entry: PlanEntry, pick: PanelPick, leftovers: PlanEntry[], chain: 'new' | 'off') => {
    const choice = pick.recipeId
      ? { recipe_id: pick.recipeId, custom_title: null }
      : { recipe_id: null, custom_title: pick.customTitle };
    try {
      await supabase.from('plan_entries').update(choice).eq('id', entry.id);
      if (leftovers.length > 0) {
        const ids = leftovers.map((l) => l.id);
        if (chain === 'new') {
          // The leftovers follow the new dish.
          await supabase.from('plan_entries').update(choice).in('id', ids);
        } else {
          // No leftovers: they eat that meal's dish with the others.
          await supabase.from('plan_entries').delete().in('id', ids);
          for (const l of leftovers) {
            const main = splitSlot(entries, l.day, l.slot).main;
            if (!main || main.id === l.id || main.person_ids.length === 0) continue;
            const missing = l.person_ids.filter((id) => !main.person_ids.includes(id));
            if (missing.length === 0) continue;
            await supabase
              .from('plan_entries')
              .update({ person_ids: [...main.person_ids, ...missing] })
              .eq('id', main.id);
          }
        }
      }
      if (pick.ideaId) await supabase.from('plan_ideas').delete().eq('id', pick.ideaId);
    } catch {
      notify(d.common.genericError, '');
    }
    await reload();
    if (!viewPerson) afterSheet(() => setOpenEntryId(entry.id));
  };

  const pickSwap = (pick: PanelPick) => {
    const entry = swapEntry;
    if (!entry) return;
    setSwapEntry(null);
    const leftovers = entries.filter((e) => e.leftover_of === entry.id);
    if (leftovers.length > 0) {
      setChainChoice('new');
      setChainAsk({ entry, pick, leftovers });
      return;
    }
    void applySwap(entry, pick, [], 'new');
  };

  const answerChain = () => {
    const ask = chainAsk;
    if (!ask) return;
    setChainAsk(null);
    void applySwap(ask.entry, ask.pick, ask.leftovers, chainChoice);
  };

  /** "Leave empty" / "Eating out" in the panel: the meal goes; eating out also marks everyone away. */
  const clearSwapped = async (eatingOut: boolean) => {
    const entry = swapEntry;
    if (!entry) return;
    setSwapEntry(null);
    try {
      await supabase.from('plan_entries').delete().in('id', mealRowIds(entry));
      if (eatingOut) {
        await applyAway(eaterIds.map((personId) => ({ day: entry.day, slot: entry.slot, personId, away: true })));
      }
    } catch {
      notify(d.common.genericError, '');
    }
    await reload();
  };

  // ---------- per-person view (design D1) ----------
  const viewPerson = eaters.find((p) => p.id === viewPersonId) ?? null;

  /** Tap a dish in a person's tab: open the recipe sized for the meal, with their share one tap away. */
  const openPersonDish = (entry: PlanEntry, day: number, slot: MealSlot) => {
    if (!viewPerson) return;
    if (!entry.recipe_id) {
      const main = splitSlot(entries, day, slot).main;
      setOpenEntryId(entry.leftover_of ? (main?.id ?? entry.id) : entry.id);
      return;
    }
    const servings = entry.person_ids.length === 0 ? eaterIds.length + entry.guest_count : entry.person_ids.length + entry.guest_count;
    router.push({
      pathname: '/recipe/[id]',
      params: {
        id: entry.recipe_id,
        planServings: String(servings),
        planFor: `${viewPerson.name} · ${d.common.days[day]} ${slotLabel(slot).toLowerCase()}`,
        ...(servings > 1 && !entry.leftover_of ? { planShareName: viewPerson.name, planShare: '1' } : {}),
      },
    });
  };

  const personMenu = (day: number, slot: MealSlot, meal: PersonMeal<PlanEntry>) => {
    const person = viewPerson;
    if (!person) return;
    const away = awayIds(absences, day, slot);
    const main = splitSlot(entries, day, slot).main;
    const run = (fn: () => Promise<unknown>) => () =>
      void (async () => {
        try {
          await fn();
        } catch {
          notify(d.common.genericError, '');
        }
        await reload();
      })();
    const options: { label: string; onPress: () => void; destructive?: boolean }[] = [];
    if (meal.kind === 'away') {
      options.push({
        label: fmt(t.markHome, { name: person.name }),
        onPress: () => void applyAway([{ day, slot, personId: person.id, away: false }]).then(() => invalidateLists('plan', 'groceries')),
      });
    } else {
      options.push({
        label: fmt(t.giveDifferent, { name: person.name }),
        onPress: () => setAddTarget({ mode: 'plate', day, slot, personIds: [person.id] }),
      });
      const onMain = meal.kind === 'dish' && meal.isMain;
      if (main && !onMain && !main.leftover_of) {
        options.push({
          label: fmt(t.joinOthers, { title: titleOf(main) }),
          onPress: run(() => applySlotChanges(detachPerson(entries, day, slot, person.id, eaterIds, away, { join: true }))),
        });
      }
      if (main) {
        options.push({ label: t.changeForEveryone, onPress: () => openSwap(main) });
        options.push({ label: t.mealDetails, onPress: () => setOpenEntryId(main.id) });
      }
      options.push({
        label: fmt(t.markNotHome, { name: person.name }),
        destructive: true,
        onPress: run(async () => {
          await applySlotChanges(detachPerson(entries, day, slot, person.id, eaterIds, away));
          await applyAway([{ day, slot, personId: person.id, away: true }]);
        }),
      });
    }
    pickOption({
      title: `${person.name} · ${d.common.days[day]} ${slotLabel(slot).toLowerCase()}`,
      cancelLabel: d.common.cancel,
      options,
    });
  };

  const openEntry = entries.find((e) => e.id === openEntryId) ?? null;
  /** Sides of one dish of a slot (the main's or a plate's). */
  const sidesOf = (entry: PlanEntry) => {
    const split = splitSlot(entries, entry.day, entry.slot);
    if (split.main?.id === entry.id) return split.sides;
    return split.plates.find((p) => p.dish.id === entry.id)?.sides ?? [];
  };

  /**
   * Every dish of the open meal, each with its own cook, note, guests and sides
   * (design D). The person view and leftovers show just the one row.
   */
  const sheetDishes: SheetDish[] = (() => {
    if (!openEntry) return [];
    const away = awayIds(absences, openEntry.day, openEntry.slot);
    const home = eaterIds.filter((id) => !away.has(id));
    const { main, plates } = splitSlot(entries, openEntry.day, openEntry.slot);
    const whole = !viewPerson && !openEntry.leftover_of && main && !main.leftover_of;
    const rows = whole ? [main, ...plates.map((p) => p.dish)] : [openEntry];
    return rows.map((dish) => ({
      id: dish.id,
      entry: dish,
      title: titleOf(dish),
      coverPath: dish.recipe_id ? (recipeById.get(dish.recipe_id)?.cover_image_path ?? null) : null,
      hasRecipe: !!dish.recipe_id,
      personIds: dish.person_ids.length === 0 ? home : dish.person_ids.filter((id) => !away.has(id)),
      isMain: dish.id === (whole ? main.id : openEntry.id),
      sides: sidesOf(dish),
    }));
  })();

  /** Moves between dishes save right away, then reload. */
  const dishActions: DishActions | undefined = openEntry
    ? (() => {
        const { day, slot } = openEntry;
        const away = awayIds(absences, day, slot);
        const run = (fn: () => Promise<unknown>) =>
          void (async () => {
            try {
              await fn();
            } catch {
              notify(d.common.genericError, '');
            }
            await reload();
          })();
        const leaveSheet = (next: () => void) => {
          setOpenEntryId(null);
          afterSheet(next);
        };
        return {
          onMovePerson: (personId, dishId) =>
            run(() => applySlotChanges(movePeople(entries, day, slot, [personId], dishId, eaterIds, away))),
          onSetAway: (personId, isAway) =>
            run(async () => {
              if (isAway) {
                const main = splitSlot(entries, day, slot).main;
                // The open row may be the one that goes: keep the sheet on the meal.
                if (main && main.id !== openEntryId) setOpenEntryId(main.id);
                await applySlotChanges(detachPerson(entries, day, slot, personId, eaterIds, away));
              }
              await applyAway([{ day, slot, personId, away: isAway }]);
            }),
          onChooseDish: (personIds) => leaveSheet(() => setAddTarget({ mode: 'plate', day, slot, personIds })),
          onRemoveDish: (dishId, joinId = null) => {
            const { main, plates } = splitSlot(entries, day, slot);
            const changes = removeDish(entries, day, slot, dishId, eaterIds, away, joinId);
            if (changes.remove.length === 0 && changes.update.length === 0) return;
            const isMain = main?.id === dishId;
            // Keep the sheet on a dish that stays.
            const stays = isMain ? (joinId ?? plates[0]?.dish.id ?? null) : (main?.id ?? null);
            if (isMain && !joinId) {
              // A new dish for the main's people: remove it, then pick their dish.
              void (async () => {
                try {
                  await applySlotChanges(changes);
                } catch {
                  notify(d.common.genericError, '');
                }
                await reload();
                leaveSheet(() => setAddTarget({ mode: 'plate', day, slot, personIds: changes.people }));
              })();
              return;
            }
            if (openEntryId === dishId || isMain) setOpenEntryId(stays);
            run(() => applySlotChanges(changes));
          },
          onSameForEveryone: () => {
            const main = splitSlot(entries, day, slot).main;
            if (main) setOpenEntryId(main.id);
            run(() => applySlotChanges(mergeSlot(entries, day, slot)));
          },
        };
      })()
    : undefined;

  /** Write one dish's details as they change; its sides feed the same people. */
  const saveDish = async (dishId: string, patch: MealPatch) => {
    const entry = entries.find((e) => e.id === dishId);
    if (!entry) return;
    const unchanged =
      JSON.stringify(entry.person_ids) === JSON.stringify(patch.person_ids) &&
      entry.guest_count === patch.guest_count &&
      entry.assigned_cook === patch.assigned_cook &&
      !!entry.cook_part === patch.cook_part &&
      (entry.instructions ?? null) === patch.instructions;
    if (unchanged) return;
    const sides = sidesOf(entry);
    setEntries((prev) =>
      prev.map((e) =>
        e.id === dishId
          ? { ...e, ...patch }
          : sides.some((x) => x.id === e.id)
            ? { ...e, person_ids: patch.person_ids, guest_count: patch.guest_count }
            : e
      )
    );
    await supabase.from('plan_entries').update(patch).eq('id', entry.id);
    if (sides.length > 0) {
      await supabase
        .from('plan_entries')
        .update({ person_ids: patch.person_ids, guest_count: patch.guest_count })
        .in(
          'id',
          sides.map((x) => x.id)
        );
    }
    await reload();
  };

  /** "Remove this meal": every dish of the sheet and their sides. */
  const removeMeal = async () => {
    const ids = sheetDishes.flatMap((dish) => [dish.id, ...dish.sides.map((x) => x.id)]);
    setOpenEntryId(null);
    if (ids.length === 0) return;
    await supabase.from('plan_entries').delete().in('id', ids);
    await reload();
  };

  const removeSide = async (id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
    await supabase.from('plan_entries').delete().eq('id', id);
    invalidateLists('plan', 'groceries');
  };

  const applyAway = async (all: AwayChange[]) => {
    // Away meals belong to the trip, not to the eating-out marks.
    const changes = withoutAwayChanges(all, awayCells);
    if (changes.length === 0) return;
    const key = (a: { day: number; slot: MealSlot; personId?: string; person_id?: string }) =>
      `${a.day}-${a.slot}-${a.personId ?? a.person_id}`;
    const before = planAbsences;
    let next = [...planAbsences];
    for (const c of changes) {
      next = next.filter((a) => key(a) !== key(c));
      if (c.away) next.push({ day: c.day, slot: c.slot, person_id: c.personId });
    }
    setAbsences(next);
    try {
      const mealPlanId = await ensurePlan();
      const adds = changes.filter((c) => c.away);
      const removes = changes.filter((c) => !c.away);
      const results = await Promise.all([
        adds.length > 0
          ? supabase.from('plan_absences').upsert(
              adds.map((c) => ({ meal_plan_id: mealPlanId, day: c.day, slot: c.slot, person_id: c.personId })),
              { onConflict: 'meal_plan_id,day,slot,person_id', ignoreDuplicates: true }
            )
          : Promise.resolve({ error: null }),
        ...removes.map((c) =>
          supabase
            .from('plan_absences')
            .delete()
            .eq('meal_plan_id', mealPlanId)
            .eq('day', c.day)
            .eq('slot', c.slot)
            .eq('person_id', c.personId)
        ),
      ]);
      if (results.some((r) => r.error)) setAbsences(before);
    } catch {
      setAbsences(before);
    }
  };

  /** Who was out last week ("Same as last week" in the eating-out sheet). */
  const loadLastWeekAbsences = async (): Promise<PlanAbsence[]> => {
    if (!householdId) return [];
    const { data: lastPlan } = await supabase
      .from('meal_plans')
      .select('id')
      .eq('household_id', householdId)
      .eq('week_start', addWeeks(weekIso, -1))
      .maybeSingle();
    if (!lastPlan) return [];
    const { data } = await supabase
      .from('plan_absences')
      .select('day, slot, person_id')
      .eq('meal_plan_id', (lastPlan as { id: string }).id);
    return (data as PlanAbsence[]) ?? [];
  };

  const saveTasks = async (next: string[]) => {
    const id = await ensurePlan();
    setPlan((p) => (p ? { ...p, employee_notes: next } : p));
    await supabase.from('meal_plans').update({ employee_notes: next }).eq('id', id);
  };

  const sendLink = () => {
    if (employee?.share_token) void shareEmployeeLink(employee.share_token, d.common.linkCopied);
  };

  const approve = async (send: boolean) => {
    if (!plan) return;
    setBusy(true);
    try {
      if (plan.status === 'draft') {
        await supabase.from('meal_plans').update({ status: 'approved' }).eq('id', plan.id);
        const events = plannedEvents(entries, householdId, eaterIds, weekIso);
        if (events.length > 0) await supabase.from('events').insert(events);
      }
      setReviewOpen(false);
      await loadWeek(weekIso);
      if (send) sendLink();
    } finally {
      setBusy(false);
    }
  };

  /** Copy this week's meals to this week or next week, like the past-week sheet on Meal plans. */
  const copyToWeek = () => {
    const source = entries;
    if (source.length === 0) return;
    pickOption({
      title: d.planHome.copyWhich,
      cancelLabel: d.common.cancel,
      options: [currentWeek, addWeeks(currentWeek, 1)]
        .filter((week) => week !== weekIso)
        .map((week) => ({
        label: `${chipLabel(week)} · ${shortDate(week)}`,
        onPress: () => {
          void (async () => {
            const { planId, count } = await weekEntryCount(householdId, week);
            const run = async () => {
              setBusy(true);
              try {
                if (!(await copyEntriesToWeek(householdId, source, week, planId))) {
                  notify(d.common.genericError, '');
                  return;
                }
                invalidateLists('plan', 'groceries');
                setWeekIso(week);
              } finally {
                setBusy(false);
              }
            };
            if (count === 0) {
              await run();
              return;
            }
            const name = chipLabel(week);
            confirmDestructive({
              title: fmt(d.planHome.replaceTitle, { week: name.toLowerCase() }),
              message: fmt(d.planHome.replaceBody, { week: name, n: count }),
              confirmLabel: d.plan.replace,
              cancelLabel: d.common.cancel,
              onConfirm: () => void run(),
            });
          })();
        },
      })),
    });
  };

  /** Delete this week's plan (any week, design A+1). Meals and who's out go with it (cascade). */
  const deleteWeek = async (removeIdeas: boolean) => {
    if (!plan) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('meal_plans').delete().eq('id', plan.id);
      if (error) {
        notify(d.plan.deletePlanFailTitle, d.common.genericError);
        return;
      }
      if (removeIdeas) {
        await supabase.from('plan_ideas').delete().eq('household_id', householdId).eq('week_start', weekIso);
        setLaterWeeks((prev) => prev.filter((w) => w !== weekIso));
      } else if (ideas.length === 0) {
        setLaterWeeks((prev) => prev.filter((w) => w !== weekIso));
      }
      setOlderWeeks((prev) => prev.filter((w) => w !== weekIso));
      setDeleteOpen(false);
      setLiveSummary(null);
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const openOlder = () =>
    pickOption({
      title: t.olderTitle,
      cancelLabel: d.common.cancel,
      options: olderWeeks.slice(0, 12).map((week) => ({
        label: fmt(d.plan.weekOf, { date: shortDate(week) }),
        onPress: () => setWeekIso(week),
      })),
    });

  const loadPlannerContext = async (): Promise<PlannerContext> => {
    const [{ data: hh }, { data: prevPlan }] = await Promise.all([
      supabase.from('households').select('suggested_rest_weeks, plan_routine').eq('id', householdId).single(),
      supabase
        .from('meal_plans')
        .select('id')
        .eq('household_id', householdId)
        .eq('week_start', addWeeks(weekIso, -1))
        .maybeSingle(),
    ]);
    // Last week's Sunday dinner can feed Monday's leftovers.
    let prevSundayDinner: PlannerContext['prevSundayDinner'] = null;
    if (prevPlan) {
      const { data: rows } = await supabase
        .from('plan_entries')
        .select('id, recipe_id, custom_title, position, leftover_of')
        .eq('meal_plan_id', prevPlan.id)
        .eq('day', 6)
        .eq('slot', 'dinner')
        .is('leftover_of', null)
        .order('position')
        .limit(1);
      const row = rows?.[0];
      if (row) prevSundayDinner = { id: row.id, recipeId: row.recipe_id, customTitle: row.custom_title };
    }
    const candidates: AutoCandidate[] = mains.map((r) => {
      const lines = (r.ingredients ?? []).map((ing) => ({
        raw: ing.raw || ing.name,
        name: ing.name,
        quantity: ing.quantity,
        unit: ing.unit,
      }));
      const computed =
        index && lines.length > 0
          ? recipeFodmapTier(
              computeRecipeFodmap(lines, r.servings ?? null, (line) => matchCanonical(normalizeRaw(line.raw), index)?.ingredient ?? null)
            )
          : 'check';
      const last = lastPlanned.get(r.id);
      return {
        id: r.id,
        category: categoryOf(r),
        fodmapTier: r.fodmap_override ?? computed,
        weeksSincePlanned:
          last !== undefined && last < weekIso
            ? Math.max(0, Math.round((Date.parse(weekIso) - Date.parse(last)) / 604_800_000))
            : null,
        totalMinutes:
          r.prep_minutes == null && r.cook_minutes == null ? null : (r.prep_minutes ?? 0) + (r.cook_minutes ?? 0),
      };
    });
    const quotaMap = new Map<string, { min: number; max: number | null }>();
    for (const person of eaters) {
      for (const target of normalizeDietProfile(person.diet_profile).proteinQuotas.targets) {
        const agg = quotaMap.get(target.category) ?? { min: 0, max: null };
        agg.min = Math.max(agg.min, target.min ?? 0);
        if (target.max !== null) agg.max = agg.max === null ? target.max : Math.min(agg.max, target.max);
        quotaMap.set(target.category, agg);
      }
    }
    return {
      candidates,
      quotas: [...quotaMap.entries()].map(([category, q]) => ({ category, ...q })),
      restWeeks: hh?.suggested_rest_weeks ?? 3,
      routine: parseRoutine(hh?.plan_routine),
      prevSundayDinner,
      history: historyQuery.data ?? [],
    };
  };

  // ---------- change-meal panel data ----------
  const panelRecipes: PanelRecipe[] = swapEntry
    ? mains.map((r) => {
        const total = r.prep_minutes == null && r.cook_minutes == null ? null : (r.prep_minutes ?? 0) + (r.cook_minutes ?? 0);
        const since = weeksSince(r.id);
        return {
          id: r.id,
          title: r.title,
          ingredients: (r.ingredients ?? []).map((i) => i.name),
          meta: [
            ...(total !== null ? [fmt(t.minutes, { n: total })] : []),
            ...(since === null ? [t.neverHad] : since > 0 ? [fmt(t.weeksAgo, { n: since })] : []),
          ],
        };
      })
    : [];
  const panelIdeasWeek: PanelIdea[] = ideas.map((i) => ({
    ideaId: i.id,
    recipeId: i.recipe_id,
    customTitle: i.custom_title,
    sub: i.note?.trim() || null,
  }));
  const panelIdeasLater: PanelIdea[] = (laterIdeas ?? []).map((i) => ({
    ideaId: i.id,
    recipeId: i.recipe_id,
    customTitle: i.custom_title,
    sub: fmt(d.routine.ideaFor, { date: shortDate(i.week_start) }),
  }));
  /** Dishes that fill what the week is still short of, minus the one being swapped. */
  const panelSuggestions = swapEntry
    ? addSuggestions({
        recipes: addRecipes,
        ideaRecipeIds: [],
        plannedRecipeIds: new Set(entries.map((e) => e.recipe_id).filter((id): id is string => !!id)),
        missing,
      })
        .gaps.filter((id) => id !== swapEntry.recipe_id)
        .slice(0, 4)
    : [];
  const chainNames = chainAsk
    ? eaters
        .filter((p) => chainAsk.leftovers.some((l) => l.person_ids.includes(p.id)))
        .map((p) => p.name)
        .join(', ')
    : '';

  // ---------- select mode, move, copy, rearrange (week-plan ideas, board 2) ----------
  const hasMeal = (c: Cell) => slotEntries(entries, c.day, c.slot).length > 0;
  const takes = (c: Cell) => canTakeMeals(weekIso, c, absences, eaterIds);
  const leavePickMode = () => {
    setPickMode(null);
    setSelected([]);
    setPicks([]);
    setPicker(null);
  };
  const startPickMode = (mode: 'select' | 'rearrange') => {
    setView('week');
    setViewPersonId(null);
    setSelected([]);
    setPickMode(mode);
  };
  const isSelected = (c: Cell) => selected.some((x) => cellKey(x) === cellKey(c));

  /** Write a move: rows change day/slot; leftovers that would come first are removed when asked. */
  const runMove = (sources: Cell[], targets: Cell[]) => {
    const move = planMove(entries, sources, targets);
    const write = async (dropLeftovers: boolean) => {
      setBusy(true);
      try {
        const updates = dropLeftovers ? move.updates.filter((u) => !move.leftoversFirst.includes(u.id)) : move.updates;
        const results = await Promise.all(
          updates.map((u) => supabase.from('plan_entries').update({ day: u.day, slot: u.slot }).eq('id', u.id))
        );
        if (dropLeftovers && move.leftoversFirst.length > 0) {
          await supabase.from('plan_entries').delete().in('id', move.leftoversFirst);
        }
        if (results.some((r) => r.error)) notify(d.common.genericError, '');
      } finally {
        setBusy(false);
      }
      setPicker(null);
      setPicks([]);
      setSelected([]);
      if (pickMode === 'select') setPickMode(null);
      await reload();
    };
    if (move.leftoversFirst.length === 0) {
      void write(false);
      return;
    }
    const left = entries.filter((e) => move.leftoversFirst.includes(e.id));
    const source = entries.find((e) => e.id === left[0]?.leftover_of);
    confirmDestructive({
      title: t.leftoversFirstTitle,
      message: fmt(t.leftoversFirstBody, {
        names: eaters
          .filter((p) => left.some((l) => l.person_ids.includes(p.id)))
          .map((p) => p.name)
          .join(', '),
        title: source ? titleOf(source) : '',
      }),
      confirmLabel: t.leftoversDrop,
      cancelLabel: d.common.cancel,
      onConfirm: () => void write(true),
    });
  };

  const runCopy = async (sources: Cell[], targets: Cell[]) => {
    setBusy(true);
    try {
      const mealPlanId = await ensurePlan();
      if (!(await insertRows('plan_entries', { meal_plan_id: mealPlanId }, planCopy(entries, sources, targets)))) {
        notify(d.common.genericError, '');
      }
    } catch {
      notify(d.common.genericError, '');
    } finally {
      setBusy(false);
    }
    leavePickMode();
    await reload();
  };

  const runToIdeas = async () => {
    const cells = selected;
    setBusy(true);
    try {
      const ideaRows = ideaDishes(entries, cells).map((dish) =>
        ideaPayload({ householdId, weekStart: weekIso, recipeId: dish.recipe_id, customTitle: dish.custom_title })
      );
      if (ideaRows.length > 0) {
        const { error } = await supabase.from('plan_ideas').insert(ideaRows);
        if (error) throw error;
      }
      await supabase.from('plan_entries').delete().in('id', removalIds(entries, cells));
      showToast(t.toIdeasDone, null);
    } catch {
      notify(d.common.genericError, '');
    } finally {
      setBusy(false);
    }
    leavePickMode();
    await reload();
  };

  const runRemove = () => {
    const cells = selected;
    confirmDestructive({
      title: cells.length === 1 ? t.removeSelTitleOne : fmt(t.removeSelTitleMany, { n: cells.length }),
      message: t.removeSelBody,
      confirmLabel: t.selRemove,
      cancelLabel: d.common.cancel,
      onConfirm: () =>
        void (async () => {
          await supabase.from('plan_entries').delete().in('id', removalIds(entries, cells));
          leavePickMode();
          await reload();
        })(),
    });
  };

  const rowsPick: DayRowsPick | undefined = pickMode
    ? {
        state: (day, slot) => {
          const c = { day, slot };
          if (pickMode === 'select') {
            if (isPastDay(weekIso, day) || !hasMeal(c)) return 'disabled';
            return isSelected(c) ? 'selected' : 'idle';
          }
          const held = selected[0];
          if (!held) return !isPastDay(weekIso, day) && hasMeal(c) ? 'idle' : 'disabled';
          if (cellKey(held) === cellKey(c)) return 'selected';
          return takes(c) ? 'idle' : 'disabled';
        },
        onPress: (day, slot) => {
          const c = { day, slot };
          if (pickMode === 'select') {
            setSelected((prev) => (isSelected(c) ? prev.filter((x) => cellKey(x) !== cellKey(c)) : [...prev, c]));
            return;
          }
          const held = selected[0];
          if (!held) setSelected([c]);
          else if (cellKey(held) === cellKey(c)) setSelected([]);
          else runMove([held], [c]);
        },
      }
    : undefined;

  const pickerCells: PickerCell[] = picker
    ? Array.from({ length: 7 }, (_, day) =>
        (['lunch', 'dinner'] as const).map((slot) => {
          const c = { day, slot };
          const main = splitSlot(entries, day, slot).main;
          const ok = takes(c) && (picker === 'move' || !main);
          return {
            day,
            slot,
            title: main ? titleOf(main) : null,
            disabled: !ok,
            note: everyoneAway(absences, day, slot, eaterIds) ? t.goingOut : null,
          };
        })
      ).flat()
    : [];

  // ---------- menus (board 3) ----------
  const shapeText = (items: readonly { day: number; slot: MealSlot }[]) => {
    const { lunches, dinners } = menuShape(items);
    return [
      lunches > 0 ? (lunches === 1 ? t.menuLunchOne : fmt(t.menuLunchMany, { n: lunches })) : null,
      dinners > 0 ? (dinners === 1 ? t.menuDinnerOne : fmt(t.menuDinnerMany, { n: dinners })) : null,
    ]
      .filter(Boolean)
      .join(' + ');
  };
  const menuChoices: MenuChoice[] = menus
    .filter((m) => m.items.length > 0)
    .map((m) => {
      const { lunches, dinners } = menuShape(m.items);
      return { id: m.id, name: m.name, sub: `${shapeText(m.items)} · ${t.menuLaysOut}`, count: lunches + dinners };
    });
  const menuSlots: MenuSlotView[] = menuOpen
    ? layMenu(menuOpen, weekIso, entries, absences, eaterIds).map((slot) => {
        const dishes = slot.items.filter((i) => !i.leftover_of);
        const itemTitle = (i: { recipe_id: string | null; custom_title: string | null }) =>
          i.custom_title ?? (i.recipe_id ? recipeById.get(i.recipe_id)?.title : undefined) ?? d.plan.recipeFallback;
        const leftoverLines = slot.items
          .filter((i) => i.leftover_of)
          .map((l) => {
            const from = menuOpen.items.find((i) => i.id === l.leftover_of);
            const names = eaters.filter((p) => l.person_ids.includes(p.id)).map((p) => p.name);
            return fmt(d.routine.leftoverRow, { names: names.join(', '), title: from ? itemTitle(from) : itemTitle(l) });
          });
        const cook = dishes.some((i) => i.assigned_cook === 'employee') ? d.plan.employeeCooks : null;
        return {
          ...slot,
          title: (dishes.length > 0 ? dishes : slot.items).map(itemTitle).join(' + '),
          sub: [cook, ...leftoverLines].filter(Boolean).join(' · ') || null,
        };
      })
    : [];

  const addFromMenu = async (slots: MenuSlotView[]) => {
    const menu = menuOpen;
    if (!menu) return;
    setBusy(true);
    try {
      const mealPlanId = await ensurePlan();
      const rows = menuRows(slots, absences, eaterIds);
      if (!(await insertRows('plan_entries', { meal_plan_id: mealPlanId }, rows))) throw new Error('insert');
      setMenuOpen(null);
      showToast(fmt(t.menusAdded, { n: slots.length, name: menu.name }), null);
    } catch {
      notify(d.common.genericError, '');
    } finally {
      setBusy(false);
    }
    await reload();
  };

  const removeMenu = () => {
    const menu = menuOpen;
    if (!menu) return;
    confirmDestructive({
      title: fmt(t.deleteMenuTitle, { name: menu.name }),
      message: t.deleteMenuBody,
      confirmLabel: t.deleteMenu,
      cancelLabel: d.common.cancel,
      onConfirm: () =>
        void (async () => {
          if (!(await deleteMenu(menu.id))) {
            notify(d.common.genericError, '');
            return;
          }
          setMenuOpen(null);
          setMenus((prev) => prev.filter((m) => m.id !== menu.id));
        })(),
    });
  };

  const saveWeekAsMenu = async (name: string) => {
    setBusy(true);
    try {
      const id = await saveMenu(householdId, name, menuItemsFromWeek(entries));
      if (!id) throw new Error('save');
      setSaveMenuOpen(false);
      setMenus(await loadMenus(householdId));
      showToast(fmt(t.menuSaved, { name: name.trim() }), null);
    } catch {
      notify(d.common.genericError, '');
    } finally {
      setBusy(false);
    }
  };

  // ---------- print, share, calendar (board 3) ----------
  const exportMeals = (): ExportMeal[] => {
    const meals: ExportMeal[] = [];
    for (let day = 0; day < 7; day += 1) {
      for (const slot of ['lunch', 'dinner'] as const) {
        const { main, sides, plates, leftovers } = splitSlot(entries, day, slot);
        if (!main) continue;
        const cooked = [main, ...sides, ...plates.flatMap((p) => [p.dish, ...p.sides])];
        const details = [
          ...plates.map((p) =>
            fmt(t.plateRow, {
              names: eaters
                .filter((e) => p.dish.person_ids.includes(e.id))
                .map((e) => e.name)
                .join(', '),
              title: [p.dish, ...p.sides].map(titleOf).join(' + '),
            })
          ),
          ...leftovers.map((l) => {
            const source = entries.find((e) => e.id === l.leftover_of);
            const names = eaters.filter((p) => l.person_ids.includes(p.id)).map((p) => p.name);
            return fmt(d.routine.leftoverRow, { names: names.join(', '), title: source ? titleOf(source) : titleOf(l) });
          }),
          ...(cooked.some((e) => e.assigned_cook === 'employee') ? [d.plan.employeeCooks] : []),
          ...cooked.map((e) => e.instructions?.trim()).filter((x): x is string => !!x),
        ];
        meals.push({ day, slot, title: [main, ...sides].map(titleOf).join(' + '), details });
      }
    }
    return meals;
  };
  const exportLabels: ExportLabels = {
    heading: fmt(d.plan.weekOf, { date: weekRange }),
    days: d.common.days,
    slot: slotLabel,
    goingOut: t.goingOut,
  };
  const outCells = () =>
    new Set(
      Array.from({ length: 7 }, (_, day) =>
        (['lunch', 'dinner'] as const).filter((slot) => everyoneAway(absences, day, slot, eaterIds)).map((slot) => `${day}-${slot}`)
      ).flat()
    );
  const printPlan = () => {
    const meals = exportMeals();
    const out = outCells();
    void printWeek(
      weekPlanHtml(weekIso, meals, out, exportLabels),
      weekPlanText(weekIso, meals, out, exportLabels),
      exportLabels.heading,
      t.printCopied
    );
  };
  const addToCalendar = async () => {
    const { data: hh } = await supabase.from('households').select('meal_times').eq('id', householdId).single();
    const times = normalizeMealTimes((hh as { meal_times?: unknown } | null)?.meal_times);
    await addWeekToCalendar(weekIcs(weekIso, exportMeals(), times), `mealy-${weekIso}.ics`, t.calendarFail);
  };

  // ---------- Day / Week / Month (board 1) ----------
  const goToday = () => {
    setWeekIso(currentWeek);
    setDayIndex((new Date().getDay() + 6) % 7);
    setMonthCursor({ year: new Date().getFullYear(), month: new Date().getMonth() });
  };
  const switchView = (next: 'day' | 'week' | 'month') => {
    if (next !== 'week') leavePickMode();
    if (next === 'month') {
      const shown = dayDate(weekIso, view === 'day' ? dayIndex : 0);
      setMonthCursor({ year: shown.getFullYear(), month: shown.getMonth() });
    }
    if (next === 'day' && view !== 'day') setDayIndex(weekIso === currentWeek ? (new Date().getDay() + 6) % 7 : 0);
    setView(next);
  };
  const shownDay = dayDate(weekIso, dayIndex);
  const todayKey = new Date().toDateString();
  const thisMonth: MonthRef = { year: new Date().getFullYear(), month: new Date().getMonth() };
  const monthOffset = (m: MonthRef) => (m.year - thisMonth.year) * 12 + (m.month - thisMonth.month);
  const monthLabel = (m: MonthRef) => {
    const offset = monthOffset(m);
    if (offset === -1) return t.lastMonth;
    if (offset === 0) return t.thisMonth;
    if (offset === 1) return t.nextMonthChip;
    return null;
  };
  const dayLabel = (date: Date) => {
    const rel = relativeDay(date, new Date());
    return rel === 'yesterday' ? t.yesterday : rel === 'today' ? d.plan.today : rel === 'tomorrow' ? t.tomorrow : null;
  };
  const headerEyebrow =
    view === 'day'
      ? (dayLabel(shownDay) ?? shownDay.toLocaleDateString(locale, { weekday: 'long' }))
      : view === 'month'
        ? (monthLabel(monthCursor) ?? t.viewMonth)
        : weekEyebrow;
  const headerTitle =
    view === 'day'
      ? shownDay.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
      : view === 'month'
        ? new Date(monthCursor.year, monthCursor.month, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' })
        : weekRange;

  // Top bar for Day and Month: the week chips' look, one chip per day or month.
  const countSub = (n: number | undefined, ready: boolean) =>
    !ready ? ' ' : !n ? t.chipEmpty : n === 1 ? t.chipMealOne : fmt(t.chipMeals, { n });
  const dayChipList = useMemo(
    () => dayChips(new Date(), weekIso, dayIndex),
    // `todayKey` rolls the window over at midnight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weekIso, dayIndex, todayKey]
  );
  const monthChipList = useMemo(
    () => monthChips(thisMonth, monthCursor),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthCursor, thisMonth.year, thisMonth.month]
  );
  const countWeeks = useMemo(
    () => (view === 'day' ? weeksForDays(dayChipList) : view === 'month' ? weeksForMonths(monthChipList) : []),
    [view, dayChipList, monthChipList]
  );
  const periodCounts = usePeriodCounts(householdId, countWeeks, view !== 'week', summaryKey);
  const barChips: PeriodChip[] =
    view === 'day'
      ? dayChipList.map((c) => ({
          key: `${c.week}:${c.day}`,
          label: dayLabel(c.date) ?? `${c.date.toLocaleDateString(locale, { weekday: 'short' })} ${c.date.getDate()}`,
          sub: countSub(periodCounts.byDay.get(`${c.week}:${c.day}`), periodCounts.ready),
          selected: c.week === weekIso && c.day === dayIndex,
          onPress: () => {
            setWeekIso(c.week);
            setDayIndex(c.day);
          },
        }))
      : view === 'month'
        ? monthChipList.map((m) => ({
            key: monthKey(m),
            label: monthLabel(m) ?? new Date(m.year, m.month, 1).toLocaleDateString(locale, { month: 'short', year: 'numeric' }),
            sub: countSub(periodCounts.byMonth.get(monthKey(m)), periodCounts.ready),
            selected: monthKey(m) === monthKey(monthCursor),
            onPress: () => setMonthCursor(m),
          }))
        : [...(chips.includes(weekIso) ? chips : [...chips, weekIso].sort())].map((week) => ({
            key: week,
            label: chipLabel(week),
            sub: chipSub(week),
            selected: week === weekIso,
            onPress: () => setWeekIso(week),
          }));
  const olderMonthList = olderMonths(olderWeeks, thisMonth);
  const openOlderMonths = () =>
    pickOption({
      title: t.olderMonthsTitle,
      cancelLabel: d.common.cancel,
      options: olderMonthList.slice(0, 12).map((m) => ({
        label: new Date(m.year, m.month, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' }),
        onPress: () => setMonthCursor(m),
      })),
    });
  const barLead =
    view === 'week' && olderWeeks.length > 0 ? (
      <Pill label={t.older} onPress={openOlder} />
    ) : view === 'month' && olderMonthList.length > 0 ? (
      <Pill label={t.older} onPress={openOlderMonths} />
    ) : null;

  // Motion: Day zooms in from Week, Month zooms out; a new day, week or
  // month slides in from the side it comes from.
  const periodOrder =
    view === 'day' ? shownDay.getTime() : view === 'week' ? dayDate(weekIso, 0).getTime() : monthCursor.year * 12 + monthCursor.month;
  const paneKey = `${view}|${periodOrder}`;
  const [pane, setPane] = useState<{ key: string; view: typeof view; order: number; motion: Motion }>(() => ({
    key: paneKey,
    view,
    order: periodOrder,
    motion: 'none',
  }));
  if (pane.key !== paneKey) {
    const rank = { day: 0, week: 1, month: 2 } as const;
    setPane({
      key: paneKey,
      view,
      order: periodOrder,
      motion:
        view !== pane.view
          ? rank[view] < rank[pane.view]
            ? 'zoomIn'
            : 'zoomOut'
          : periodOrder > pane.order
            ? 'next'
            : 'prev',
    });
  }
  // Hold the page back until everything that changes its layout is in
  // (week, chip counts, Older, people, recipes), then fade it in once.
  const [pageShown, setPageShown] = useState(false);
  if (!pageShown && loaded && summariesReady && weeksListed) setPageShown(true);

  // ---------- derived UI bits ----------
  const addTitle = (() => {
    if (!addTarget) return '';
    if (addTarget.mode === 'add') return `${d.common.days[addTarget.day]} · ${slotLabel(addTarget.slot)}`;
    if (addTarget.mode === 'side') return fmt(t.sideTitle, { title: titleOf(addTarget.entry) });
    const name = eaters
      .filter((p) => addTarget.personIds.includes(p.id))
      .map((p) => p.name)
      .join(', ');
    return `${fmt(t.plateTitle, { name })} · ${d.common.days[addTarget.day]} ${slotLabel(addTarget.slot).toLowerCase()}`;
  })();
  const addSubtitle = (() => {
    if (!addTarget) return undefined;
    if (addTarget.mode === 'plate') return undefined;
    const day = addTarget.mode === 'add' ? addTarget.day : addTarget.entry.day;
    const slot = addTarget.mode === 'add' ? addTarget.slot : addTarget.entry.slot;
    const away = awayIds(absences, day, slot);
    const names = eaters.filter((p) => away.has(p.id)).map((p) => p.name);
    return names.length > 0 ? fmt(t.someAway, { names: names.join(', ') }) : t.everyoneHome;
  })();

  const reviewItems: ReviewItem[] = entries
    .filter((e) => e.assigned_cook === 'employee')
    .sort((a, b) => a.day - b.day || (a.slot === b.slot ? a.position - b.position : a.slot === 'lunch' ? -1 : 1))
    .map((e) => ({
      id: e.id,
      heading: `${d.common.days[e.day]!.slice(0, 3)} · ${slotLabel(e.slot)}`,
      title: titleOf(e),
      coverPath: e.recipe_id ? (recipeById.get(e.recipe_id)?.cover_image_path ?? null) : null,
      part: !!e.cook_part,
      note: e.instructions ?? null,
    }));

  const approved = plan?.status === 'approved';
  const showFill = !isPastWeek && loaded && open.length > 0;
  const showReview = loaded && entries.length > 0 && !isPastWeek;
  // Once approved, the review step is done: the header badge opens the
  // approved sheet, so the bar only stays for filling open slots.
  const showBar = view === 'week' && !pickMode && (showFill || (showReview && !approved));
  /** One primary action: AI while several meals are open, then the review. */
  const fillPrimary = showFill && (open.length >= 3 || !showReview);
  const outPeople = new Set(planAbsences.map((a) => a.person_id).filter((id) => eaterIds.includes(id))).size;
  /** The trip this week is part of (first one, if several). */
  const weekTrip = awayCells[0]?.period ?? null;
  const tripLine = (() => {
    if (!weekTrip) return '';
    const name = (iso: string) => {
      const [y, m, day] = iso.split('-').map(Number);
      return new Date(y, m - 1, day).toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
    };
    const slot = (s: MealSlot) => (s === 'lunch' ? d.common.lunch : d.common.dinner).toLowerCase();
    const weekEnd = addWeeks(weekIso, 1);
    const startsHere = weekTrip.start_date >= weekIso;
    const endsHere = weekTrip.back_date < weekEnd;
    if (startsHere && endsHere) {
      const last = lastAwayMeal(weekTrip);
      return fmt(d.timeAway.range, {
        start: name(weekTrip.start_date),
        startSlot: slot(weekTrip.start_slot),
        end: name(last.date),
        endSlot: slot(last.slot),
      });
    }
    if (startsHere) return fmt(d.timeAway.awayFrom, { date: name(weekTrip.start_date), slot: slot(weekTrip.start_slot) });
    if (endsHere) return fmt(d.timeAway.awayUntil, { date: name(weekTrip.back_date), slot: slot(weekTrip.back_slot) });
    return d.timeAway.awayWhole;
  })();
  /** The week's ··· menu (design A, 2026-11-25): eating out, ideas, copy, import, delete. */
  const openMenu = (e?: GestureResponderEvent) =>
    pickOption({
      title: weekRange,
      cancelLabel: d.common.cancel,
      anchor: anchorFromEvent(e),
      options: [
        ...(!isPastWeek
          ? [
              {
                label: outPeople > 0 ? `${t.eatingOut} (${outPeople})` : t.eatingOut,
                onPress: () => setHomeOpen(true),
              },
            ]
          : []),
        ...(!isPastWeek ? [{ label: d.timeAway.menuRow, onPress: () => setAwayEditing(weekTrip) }] : []),
        { label: t.menuSaveIdea, onPress: () => setIdeaSheetOpen(true) },
        ...(!isPastWeek && entries.length > 0
          ? [
              { label: t.menuSelect, onPress: () => startPickMode('select') },
              { label: t.menuRearrange, onPress: () => startPickMode('rearrange') },
            ]
          : []),
        ...(entries.length > 0 ? [{ label: t.menuSaveMenu, onPress: () => setSaveMenuOpen(true) }] : []),
        ...(entries.length > 0 ? [{ label: t.menuCopy, onPress: copyToWeek }] : []),
        ...(!isPastWeek
          ? [
              {
                label: d.planImport.entry,
                onPress: () => router.push({ pathname: '/plan/import', params: { week: weekIso } }),
              },
            ]
          : []),
        ...(entries.length > 0
          ? [
              { label: t.menuPrint, onPress: printPlan },
              { label: t.menuCalendar, onPress: () => void addToCalendar() },
            ]
          : []),
        ...(plan ? [{ label: t.menuDelete, destructive: true, onPress: () => setDeleteOpen(true) }] : []),
      ],
    });
  const openIdeas = () => {
    if (recipeIdeas.length === 1) {
      setIdeaToPlan(recipeIdeas[0]!);
      return;
    }
    pickOption({
      title: t.ideasSection,
      cancelLabel: d.common.cancel,
      options: recipeIdeas.map((idea) => ({ label: ideaTitle(idea), onPress: () => setIdeaToPlan(idea) })),
    });
  };
  const barButton = ({
    label,
    icon,
    tone,
    wide = false,
    a11y,
    onPress,
  }: {
    label?: string;
    icon?: keyof typeof Ionicons.glyphMap;
    tone: 'dark' | 'accent' | 'quiet';
    wide?: boolean;
    a11y?: string;
    onPress: () => void;
  }) => {
    const fg = tone === 'dark' ? colors.bg : tone === 'accent' ? colors.accentText : colors.text;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a11y ?? label}
        onPress={onPress}
        style={({ pressed }) => ({
          flex: wide ? 1 : undefined,
          minWidth: 50,
          minHeight: 50,
          paddingHorizontal: label ? 16 : 0,
          borderRadius: 12,
          backgroundColor: tone === 'dark' ? colors.text : tone === 'accent' ? colors.accent : colors.bg,
          borderWidth: tone === 'quiet' ? 1 : 0,
          borderColor: colors.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
        {label ? <Text style={{ color: fg, fontFamily: fonts.uiSemi, fontSize: fontSize.base }}>{label}</Text> : null}
      </Pressable>
    );
  };
  const recipeIdeas = ideas.filter((i) => i.recipe_id || i.custom_title);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: screenPadding,
          paddingBottom: insets.bottom + tabBarClearance + (showBar || pickMode ? 72 : 0),
          gap: 14,
        }}
      >
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 8 }}>
          {showBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={d.plan.backToWeeks}
              onPress={() => backOr('/plan')}
              style={{ width: 36, height: minTapTarget, justifyContent: 'center', marginLeft: -8 }}
            >
              <Ionicons name="chevron-back" size={24} color={colors.text} />
            </Pressable>
          ) : null}
          <View style={{ flex: 1, gap: 2 }}>
            <Eyebrow>{headerEyebrow.toUpperCase()}</Eyebrow>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              style={{ color: colors.text, fontFamily: fonts.display, fontSize: fontSize.sectionHead, letterSpacing: -0.3 }}
            >
              {headerTitle}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.weekMoreA11y}
            onPress={openMenu}
            style={({ pressed }) => ({
              width: minTapTarget,
              height: minTapTarget,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: minTapTarget / 2,
              backgroundColor: pressed ? colors.cardPressed : 'transparent',
            })}
          >
            <Ionicons name="ellipsis-horizontal" size={22} color={colors.text} />
          </Pressable>
        </View>

        {/* Period chips: weeks, days or months, by view */}
        {pageShown ? (
          <MotionPane key={view} motion="fade">
            <PeriodBar chips={barChips} lead={barLead} />
          </MotionPane>
        ) : (
          <ChipsSkeleton />
        )}

        {/* Day / Week / Month switch + Today (week-plan ideas, board 1) */}
        {pickMode ? null : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ViewSwitch
              views={['day', 'week', 'month'] as const}
              value={view}
              labels={{ day: t.viewDay, week: t.viewWeek, month: t.viewMonth }}
              a11y={(label) => fmt(t.viewA11y, { view: label })}
              onChange={switchView}
            />
            <Pill label={t.todayBtn} onPress={goToday} />
          </View>
        )}

        {pickMode ? (
          <View style={{ gap: 2 }}>
            <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.base }}>
              {pickMode === 'select'
                ? selected.length === 0
                  ? t.selectHint
                  : selected.length === 1
                    ? t.selectedOne
                    : fmt(t.selectedMany, { n: selected.length })
                : t.menuRearrange}
            </Text>
            {pickMode === 'rearrange' ? (
              <Muted>
                {selected[0]
                  ? fmt(t.rearrangePicked, {
                      title: (() => {
                        const main = splitSlot(entries, selected[0].day, selected[0].slot).main;
                        return main ? titleOf(main) : '';
                      })(),
                    })
                  : t.rearrangeHint}
              </Muted>
            ) : null}
          </View>
        ) : null}

        {pageShown ? (
          <MotionPane key={pane.key} motion={pane.motion}>
        {view === 'month' && householdId ? (
          <MonthView
            householdId={householdId}
            year={monthCursor.year}
            month={monthCursor.month}
            eaterIds={eaterIds}
            selectedWeek={weekIso}
            refreshKey={summaryKey}
            onOpenDay={(week, day) => {
              setWeekIso(week);
              setDayIndex(day);
              setView('day');
            }}
          />
        ) : null}

        {view !== 'month' && !loaded ? <WeekSkeleton rowsOnly /> : null}

        {view === 'day' && loaded ? (
          <MotionPane motion="fade">
          <DayView
            day={dayIndex}
            entries={entries}
            absences={absences}
            eaters={eaters}
            recipeById={recipeById}
            readOnly={isPastDay(weekIso, dayIndex)}
            onOpen={(entry) => setOpenEntryId(entry.id)}
            onRecipe={(entry, servings) => {
              if (entry.recipe_id) {
                router.push({ pathname: '/recipe/[id]', params: { id: entry.recipe_id, planServings: String(servings) } });
              }
            }}
            onAdd={(day, slot) => setAddTarget({ mode: 'add', day, slot })}
            onAddFor={(day, slot, personIds) => setAddTarget({ mode: 'plate', day, slot, personIds })}
          />
          </MotionPane>
        ) : null}

        {view === 'week' && loaded ? (
          <MotionPane motion="fade">
            {/* Status: progress, balance and plan state on one line; ideas on the next */}
            <View style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <View
                  style={{ width: 36, height: 6, borderRadius: 3, backgroundColor: colors.bgGrouped, overflow: 'hidden' }}
                >
                  <View
                    style={{
                      width: `${progress.total > 0 ? Math.round((progress.planned / progress.total) * 100) : 0}%`,
                      height: 6,
                      backgroundColor: colors.text,
                    }}
                  />
                </View>
                <Text
                  accessibilityLabel={fmt(t.progress, { planned: progress.planned, total: progress.total })}
                  style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small, marginRight: 2 }}
                >
                  {fmt(t.progressShort, { planned: progress.planned, total: progress.total })}
                </Text>
                {quotaChips.map((q) => (
                  <Badge
                    key={q.category}
                    label={`${categoryName(q.category)} ${q.planned}/${q.target}`}
                    accent={!isPastWeek && q.planned < q.target}
                  />
                ))}
                {plan && approved ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t.approvedTitle}
                    onPress={() => setReviewOpen(true)}
                    hitSlop={10}
                    style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                  >
                    <Badge label={t.approved} />
                  </Pressable>
                ) : plan ? (
                  <Badge label={t.draft} />
                ) : null}
                {!isPastWeek && outPeople > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${t.homeTitle}, ${fmt(t.outCount, { n: outPeople })}`}
                    onPress={() => setHomeOpen(true)}
                    hitSlop={10}
                    style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                  >
                    <Badge label={fmt(t.outCount, { n: outPeople })} />
                  </Pressable>
                ) : null}
              </View>
              {!isPastWeek && recipeIdeas.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={openIdeas}
                  style={({ pressed }) => ({
                    minHeight: 40,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    borderRadius: 8,
                    backgroundColor: pressed ? colors.cardPressed : 'transparent',
                  })}
                >
                  <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.meta }}>
                    {recipeIdeas.length === 1 ? t.ideaOne : fmt(t.ideaMany, { n: recipeIdeas.length })}
                    <Text style={{ color: colors.textMuted, fontFamily: fonts.ui }}>
                      {` · ${recipeIdeas.map(ideaTitle).join(', ')}`}
                    </Text>
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </Pressable>
              ) : null}
            </View>

            {weekTrip ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingVertical: 10,
                  paddingLeft: 14,
                  paddingRight: 4,
                  borderRadius: radius.card * 1.5,
                  backgroundColor: `${colors.spineFish}22`,
                }}
              >
                <Ionicons name="briefcase-outline" size={22} color={colors.spineFish} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: colors.text, fontFamily: fonts.displaySemi, fontSize: fontSize.cardTitle }}>
                    {weekTrip.label || d.timeAway.fallbackName}
                  </Text>
                  <Text style={{ color: colors.text, fontFamily: fonts.ui, fontSize: fontSize.meta }}>{tripLine}</Text>
                </View>
                {!isPastWeek ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${d.timeAway.edit} ${weekTrip.label || d.timeAway.fallbackName}`}
                    onPress={() => setAwayEditing(weekTrip)}
                    style={{ minHeight: minTapTarget, paddingHorizontal: 12, justifyContent: 'center' }}
                  >
                    <Text style={{ color: colors.accent, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>
                      {d.timeAway.edit}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {liveSummary ? (
              <LiveCard
                summary={liveSummary}
                employee={employee?.share_token ? employee : null}
                onGroceries={() => router.push('/groceries')}
                onDismiss={() => setLiveSummary(null)}
              />
            ) : null}

            {isPastWeek && entries.length > 0 ? (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button
                  label={d.planHome.copyToWeek}
                  kind="secondary"
                  onPress={copyToWeek}
                  loading={busy}
                  style={{ flex: 1 }}
                />
              </View>
            ) : null}

            {eaters.length > 1 && !pickMode ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -screenPadding }}
                contentContainerStyle={{ gap: 8, paddingHorizontal: screenPadding, alignItems: 'center' }}
              >
                <Pill label={t.everyone} selected={viewPerson === null} onPress={() => setViewPersonId(null)} />
                {eaters.map((p) => {
                  const selected = viewPerson?.id === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={fmt(t.personTabA11y, { name: p.name })}
                      onPress={() => setViewPersonId(selected ? null : p.id)}
                      style={({ pressed }) => ({
                        minHeight: 40,
                        paddingLeft: 4,
                        paddingRight: 14,
                        borderRadius: 999,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        borderWidth: 1,
                        borderColor: selected ? colors.text : colors.border,
                        backgroundColor: selected ? colors.text : pressed ? colors.cardPressed : 'transparent',
                      })}
                    >
                      <View pointerEvents="none">
                        <PersonChip person={p} />
                      </View>
                      <Text
                        style={{
                          color: selected ? colors.bg : colors.text,
                          fontFamily: fonts.uiMedium,
                          fontSize: fontSize.small,
                        }}
                      >
                        {p.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {viewPerson ? (
              <PersonDayRows
                weekIso={weekIso}
                person={viewPerson}
                entries={entries}
                absences={absences}
                eaters={eaters}
                recipeById={recipeById}
                todayIndex={todayIndex}
                readOnly={isPastWeek}
                onAdd={(day, slot) => setAddTarget({ mode: 'add', day, slot })}
                onOpenDish={openPersonDish}
                onMore={personMenu}
              />
            ) : (
            <DayRows
              weekIso={weekIso}
              entries={entries}
              absences={absences}
              eaters={eaters}
              recipeById={recipeById}
              todayIndex={todayIndex}
              readOnly={isPastWeek}
              onAdd={(day, slot) => setAddTarget({ mode: 'add', day, slot })}
              onOpen={(entry) => setOpenEntryId(entry.id)}
              onAddFor={(day, slot, personIds) => setAddTarget({ mode: 'plate', day, slot, personIds })}
              onHome={() => setHomeOpen(true)}
              pick={rowsPick}
              awayCells={awayCells}
            />
            )}
          </MotionPane>
        ) : null}
          </MotionPane>
        ) : (
          <WeekSkeleton />
        )}
      </ScrollView>

      {toast ? (
        <View
          style={{
            position: 'absolute',
            left: screenPadding,
            right: screenPadding,
            bottom: insets.bottom + floatingActionOffset + (showBar || pickMode ? 64 : 0),
            backgroundColor: colors.text,
            borderRadius: 12,
            paddingHorizontal: 14,
            minHeight: 48,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <Text numberOfLines={1} style={{ flex: 1, color: colors.bg, fontFamily: fonts.ui, fontSize: fontSize.small }}>
            {toast.text}
          </Text>
          {toast.entryId ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setOpenEntryId(toast.entryId);
                setToast(null);
              }}
              hitSlop={10}
            >
              <Text style={{ color: colors.bg, fontFamily: fonts.uiSemi, fontSize: fontSize.small, textDecorationLine: 'underline' }}>
                {t.edit}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {showBar ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            left: screenPadding,
            right: screenPadding,
            bottom: insets.bottom + floatingActionOffset,
            flexDirection: 'row',
            gap: 10,
            ...Platform.select({
              ios: { shadowColor: '#000000', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 4 } },
              android: { elevation: 8 },
              web: { boxShadow: '0 4px 16px rgba(0, 0, 0, 0.12)' } as object,
              default: {},
            }),
          }}
        >
          {approved ? (
            barButton({ label: fmt(t.fillWithAi, { n: open.length }), icon: 'sparkles-outline', tone: 'quiet', wide: true, onPress: () => setAiOpen(true) })
          ) : fillPrimary ? (
            <>
              {barButton({ label: fmt(t.fillWithAi, { n: open.length }), icon: 'sparkles-outline', tone: 'dark', wide: true, onPress: () => setAiOpen(true) })}
              {showReview ? barButton({ label: t.reviewShort, tone: 'quiet', a11y: t.review, onPress: () => setReviewOpen(true) }) : null}
            </>
          ) : (
            <>
              {barButton({ label: t.review, tone: 'accent', wide: true, onPress: () => setReviewOpen(true) })}
              {showFill
                ? barButton({ icon: 'sparkles-outline', tone: 'quiet', a11y: fmt(t.fillWithAi, { n: open.length }), onPress: () => setAiOpen(true) })
                : null}
            </>
          )}
        </View>
      ) : null}

      {pickMode ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            left: screenPadding,
            right: screenPadding,
            bottom: insets.bottom + floatingActionOffset,
            flexDirection: 'row',
            gap: 8,
            padding: 6,
            borderRadius: 16,
            backgroundColor: colors.text,
            ...Platform.select({
              ios: { shadowColor: '#000000', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 4 } },
              android: { elevation: 8 },
              web: { boxShadow: '0 4px 16px rgba(0, 0, 0, 0.12)' } as object,
              default: {},
            }),
          }}
        >
          {(pickMode === 'select'
            ? ([
                ['move', t.selMove, 'swap-vertical-outline'],
                ['copy', t.selCopy, 'copy-outline'],
                ['ideas', t.selIdeas, 'bulb-outline'],
                ['remove', t.selRemove, 'trash-outline'],
              ] as const)
            : []
          ).map(([key, label, icon]) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              disabled={selected.length === 0 || busy}
              onPress={() => {
                if (key === 'move' || key === 'copy') {
                  setPicks([]);
                  setPicker(key);
                } else if (key === 'ideas') void runToIdeas();
                else runRemove();
              }}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 50,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                opacity: selected.length === 0 ? 0.4 : pressed ? 0.7 : 1,
              })}
            >
              <Ionicons name={icon} size={18} color={key === 'remove' ? colors.accentText : colors.bg} />
              <Text style={{ color: colors.bg, fontFamily: fonts.uiSemi, fontSize: 12 }}>{label}</Text>
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            onPress={leavePickMode}
            style={({ pressed }) => ({
              flex: pickMode === 'select' ? undefined : 1,
              minHeight: 50,
              paddingHorizontal: 16,
              borderRadius: 12,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.bg,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.base }}>{t.selDone}</Text>
          </Pressable>
        </View>
      ) : null}

      <SlotPickerSheet
        visible={picker !== null}
        mode={picker ?? 'move'}
        sources={selected}
        cells={pickerCells}
        dayLabel={(day) => d.common.days[day]!.slice(0, 3)}
        picks={picks}
        onPick={(cell) =>
          setPicks((prev) =>
            prev.some((p) => cellKey(p) === cellKey(cell))
              ? prev.filter((p) => cellKey(p) !== cellKey(cell))
              : prev.length < selected.length
                ? [...prev, { day: cell.day, slot: cell.slot }]
                : prev
          )
        }
        onClear={() => setPicks([])}
        busy={busy}
        onConfirm={() => {
          const sources = selected;
          const targets = picks;
          if (picker === 'copy') void runCopy(sources, targets);
          else {
            setPicker(null);
            afterSheet(() => runMove(sources, targets));
          }
        }}
        onClose={() => {
          setPicker(null);
          setPicks([]);
        }}
      />

      <UseMenuSheet
        visible={menuOpen !== null}
        name={menuOpen?.name ?? ''}
        shape={menuOpen ? shapeText(menuOpen.items) : ''}
        weekLabel={weekRange}
        slots={menuSlots}
        busy={busy}
        onAdd={(slots) => void addFromMenu(slots)}
        onDelete={removeMenu}
        onClose={() => setMenuOpen(null)}
      />

      <SaveMenuSheet
        visible={saveMenuOpen}
        shape={shapeText(entries)}
        busy={busy}
        onSave={(name) => void saveWeekAsMenu(name)}
        onClose={() => setSaveMenuOpen(false)}
      />

      <AddMealSheet
        visible={addTarget !== null}
        title={addTitle}
        subtitle={addSubtitle}
        recipes={addTarget?.mode === 'side' ? allAddRecipes : addRecipes}
        suggestions={suggestions}
        customIdeas={
          addTarget?.mode === 'side'
            ? []
            : ideas.filter((i) => !i.recipe_id && i.custom_title).map((i) => ({ id: i.id, title: i.custom_title! }))
        }
        ideaIdByRecipe={addTarget?.mode === 'side' ? new Map() : ideaIdByRecipe}
        gapsLabel={addTarget?.mode === 'side' ? t.sides : undefined}
        leftovers={addTarget !== null && addTarget.mode !== 'side'}
        menus={addTarget?.mode === 'add' ? menuChoices : []}
        onPickMenu={(id) => {
          const menu = menus.find((m) => m.id === id) ?? null;
          setAddTarget(null);
          afterSheet(() => setMenuOpen(menu));
        }}
        onPick={(pick) => void onPick(pick)}
        onClose={() => {
          const target = addTarget;
          setAddTarget(null);
          if (target && target.mode === 'side' && !viewPerson) {
            afterSheet(() => setOpenEntryId(target.entry.id));
          }
        }}
      />

      <Modal
        visible={swapEntry !== null || chainAsk !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setSwapEntry(null);
          setChainAsk(null);
        }}
      >
        <View style={{ flex: 1 }}>
          {swapEntry ? (
            <ChangeMealPanel
              title={`${d.common.days[swapEntry.day]} · ${slotLabel(swapEntry.slot)}`}
              currentTitle={titleOf(swapEntry)}
              recipes={panelRecipes}
              ideasWeek={panelIdeasWeek}
              ideasLater={panelIdeasLater}
              suggestions={panelSuggestions}
              suggestionsLabel={t.gapsSection}
              leftovers={{ label: t.leftovers, hint: t.leftoversHint }}
              onPick={pickSwap}
              onLeaveEmpty={() => void clearSwapped(false)}
              onEatingOut={() => void clearSwapped(true)}
              onClose={() => {
                const entry = swapEntry;
                setSwapEntry(null);
                if (!viewPerson) afterSheet(() => setOpenEntryId(entry.id));
              }}
            />
          ) : null}
          {chainAsk ? (
            <PlannerPanel
              title={fmt(d.routine.chainQ, {
                name: chainNames,
                title: titleOf(chainAsk.entry),
                day: d.common.days[chainAsk.leftovers[0]!.day]!,
              })}
              onClose={() => setChainAsk(null)}
              footer={<Button label={d.routine.replace} onPress={answerChain} />}
            >
              {(
                [
                  [
                    'new',
                    fmt(d.routine.chainNew, {
                      name: chainNames,
                      title:
                        (chainAsk.pick.recipeId ? recipeById.get(chainAsk.pick.recipeId)?.title : chainAsk.pick.customTitle) ??
                        d.plan.recipeFallback,
                    }),
                    d.routine.chainNewHint,
                  ],
                  ['off', fmt(d.routine.chainOff, { name: chainNames }), d.routine.chainOffHint],
                ] as const
              ).map(([value, label, hint]) => {
                const selected = chainChoice === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    onPress={() => setChainChoice(value)}
                    style={{
                      flexDirection: 'row',
                      gap: 10,
                      alignItems: 'flex-start',
                      padding: 12,
                      borderRadius: 14,
                      borderWidth: selected ? 2 : 1,
                      borderColor: selected ? colors.text : colors.border,
                    }}
                  >
                    <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={colors.text} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ color: colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.base }}>{label}</Text>
                      <Muted>{hint}</Muted>
                    </View>
                  </Pressable>
                );
              })}
            </PlannerPanel>
          ) : null}
        </View>
      </Modal>

      <MealSheet
        visible={openEntry !== null}
        heading={openEntry ? `${d.common.days[openEntry.day]} · ${slotLabel(openEntry.slot)}` : ''}
        dishes={sheetDishes}
        eaters={eaters}
        away={openEntry ? awayIds(absences, openEntry.day, openEntry.slot) : new Set()}
        employeeName={employee?.name ?? null}
        sideTitle={titleOf}
        onOpenRecipe={(dishId, servings) => {
          const id = entries.find((e) => e.id === dishId)?.recipe_id;
          setOpenEntryId(null);
          if (id) router.push({ pathname: '/recipe/[id]', params: { id, planServings: String(servings) } });
        }}
        onChangeDish={(dishId) => {
          const entry = entries.find((e) => e.id === dishId);
          if (!entry) return;
          setOpenEntryId(null);
          afterSheet(() => openSwap(entry));
        }}
        onSaveDish={(dishId, patch) => void saveDish(dishId, patch)}
        onAddSide={(dishId) => {
          const entry = entries.find((e) => e.id === dishId);
          if (!entry) return;
          setOpenEntryId(null);
          afterSheet(() => setAddTarget({ mode: 'side', entry }));
        }}
        onRemoveSide={(id) => void removeSide(id)}
        onRemoveMeal={() => void removeMeal()}
        onClose={() => setOpenEntryId(null)}
        dishActions={viewPerson ? undefined : dishActions}
      />

      <DeleteWeekSheet
        visible={deleteOpen}
        weekLabel={weekRange}
        summary={weekDeleteSummary({
          entries,
          absences: planAbsences,
          eaterIds,
          employeeNotes: Array.isArray(plan?.employee_notes) ? plan.employee_notes : [],
          approved,
          employeeHasLink: !!employee?.share_token,
          ideas: ideas.length,
        })}
        employeeName={employee?.name ?? null}
        busy={busy}
        onConfirm={(removeIdeas) => void deleteWeek(removeIdeas)}
        onClose={() => setDeleteOpen(false)}
      />
      <HomeSheet
        visible={homeOpen}
        weekIso={weekIso}
        eaters={eaters}
        absences={absences}
        schoolChild={schoolChild}
        initialPersonId={viewPerson?.id ?? null}
        onChange={(changes) => void applyAway(changes)}
        lockedCells={awayCells}
        loadLastWeek={loadLastWeekAbsences}
        onClose={() => {
          setHomeOpen(false);
          invalidateLists('plan', 'groceries');
        }}
      />

      <ReviewSheet
        visible={reviewOpen}
        approved={approved}
        mealsCount={mainEntries.length}
        tally={tally}
        employeeName={employee?.name ?? null}
        canSend={!!employee?.share_token}
        items={reviewItems}
        tasks={Array.isArray(plan?.employee_notes) ? plan.employee_notes : []}
        busy={busy}
        onTasksChange={(next) => void saveTasks(next)}
        onOpenItem={(id) => {
          const entry = entries.find((e) => e.id === id);
          setReviewOpen(false);
          if (entry) {
            const id = splitSlot(entries, entry.day, entry.slot).main?.id ?? entry.id;
            afterSheet(() => setOpenEntryId(id));
          }
        }}
        onApprove={(send) => void approve(send)}
        onSendLink={sendLink}
        onClose={() => setReviewOpen(false)}
      />

      <TimeAwaySheet
        visible={awayEditing !== undefined}
        householdId={householdId}
        editing={awayEditing ?? null}
        initialWeek={awayEditing === null ? weekIso : null}
        periods={timeAway}
        employeeName={employee?.name ?? null}
        onClose={() => setAwayEditing(undefined)}
        onSaved={() => {
          setAwayEditing(undefined);
          void loadWeek(weekIso);
        }}
      />

      <AiWeekPlanner
        visible={aiOpen}
        weekIso={weekIso}
        planStatus={plan?.status ?? null}
        entries={entries}
        absences={absences}
        timeAway={awayAdded}
        tripName={weekTrip ? weekTrip.label || d.timeAway.fallbackName : null}
        ideas={ideas}
        persons={persons}
        recipes={recipes}
        loadContext={loadPlannerContext}
        ensurePlan={ensurePlan}
        onChanged={() => loadWeek(weekIso)}
        onApproved={setLiveSummary}
        onClose={() => setAiOpen(false)}
      />

      <AddToWeekSheet
        visible={ideaToPlan !== null}
        recipeId={ideaToPlan?.recipe_id ?? null}
        customTitle={ideaToPlan?.custom_title ?? null}
        recipeTitle={ideaToPlan ? ideaTitle(ideaToPlan) : ''}
        idea={ideaToPlan}
        initialWeek={weekIso}
        onClose={() => setIdeaToPlan(null)}
        onAdded={() => void reload()}
      />

      <IdeaSheet
        visible={ideaSheetOpen}
        initialWeek={addWeeks(weekIso, 1)}
        onClose={() => setIdeaSheetOpen(false)}
        onSaved={() => {
          setSummaryKey((k) => k + 1);
          void loadWeek(weekIso);
        }}
      />
    </SafeAreaView>
  );
}
