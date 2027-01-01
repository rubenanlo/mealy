import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DuplicateTitleHint } from '@/components/duplicate-sheet';
import { AddToWeekSheet } from '@/components/add-to-week';
import { AskChatSheet, EditChatSheet, ManageVersionSheet, UnitsSheet } from '@/components/ai-assist';
import { LanguageChip, LanguageSheet } from '@/components/language-sheet';
import { AiActionsSheet, AiButton, VersionToggle, type VersionKey } from '@/components/ai-sheet';
import { FodmapFlowSheet } from '@/components/fodmap-flow';
import { CookMode } from '@/components/cook-mode';
import {
  NotesCard,
  RatingRow,
  RatingSheet,
  ResumeCard,
  ScaleBanner,
  ScaleSheet,
  ScaleSwitch,
  Tick,
  useRecipeCookHistory,
} from '@/components/cooking-tools';
import { CoverRepositionModal } from '@/components/cover-editor';
import { EditRowControls, SectionTitle } from '@/components/editable-list';
import { FixMatchSheet } from '@/components/fix-match';
import { ImageLightbox } from '@/components/image-lightbox';
import { IngredientRow } from '@/components/ingredient-row';
import { RecipeSheet } from '@/components/recipe-sheet';
import { SaveSheet } from '@/components/save-sheet';
import { AllIngredientsGrid, CHIP_STRIP_HEIGHT, IngredientStrip, StepUses } from '@/components/step-ingredients';
import { StepText, TimerTray } from '@/components/timers';
import { WeekSheet } from '@/components/week/sheet';
import {
  Body,
  BookmarkChip,
  Button,
  CategoryDot,
  Eyebrow,
  Field,
  Hairline,
  LinkButton,
  Muted,
  Title,
} from '@/components/ui';
import { useAuth, useHousehold } from '@/lib/auth';
import type { CanonicalIngredient, FodmapTier } from '@/lib/canonical';
import { confirmDestructive, notify } from '@/lib/confirm';
import { markRatingsChanged, markRecipesChanged, queryClient } from '@/lib/household-data';
import { invalidateLists } from '@/lib/list-refresh';
import { backOr } from '@/lib/nav';
import { recordRecentlyViewed } from '@/lib/recently-viewed';
import { shareRecipe } from '@/lib/recipe-share';
import { anchorFromEvent, pickOption } from '@/lib/options';
import {
  CATEGORY_LABELS,
  deriveCategory,
  PROTEIN_CATEGORIES,
  resolveProteinCategory,
  type ProteinCategory,
} from '@/lib/category';
import { focalToContentPosition } from '@/lib/cover-focal';
import { normalizeDietProfile } from '@/lib/diet';
import { moveItem, removeItem, updateItem } from '@/lib/edit-list';
import {
  computeRecipeFodmap,
  type RecipeFodmap,
} from '@/lib/fodmap';
import { fmt, useI18n, type Dict } from '@/lib/i18n';
import {
  checkRecipe,
  loadFodmapList,
  resolveListMatches,
  type FodmapListEntry,
  type RecipeCheck,
} from '@/lib/fodmap-list';
import { resolveMatches } from '@/lib/matching';
import { useImageSource } from '@/lib/media';
import { useReducedMotion } from '@/lib/motion';
import { amountLabel, mapStepIngredients } from '@/lib/step-ingredients';
import { type MealSlot, weekStart } from '@/lib/plan';
import { assignRecipeToSlot, isRecipeUntouched } from '@/lib/recipes';
import {
  deleteVariant,
  diffVersion,
  loadVariantFamily,
  saveCustomVariant,
  type VariantFamily,
} from '@/lib/recipe-variants';
import { currentStep, useCookProgress } from '@/lib/cook-progress';
import { effectiveFactor, scalePresets } from '@/lib/quick-scale';
import { entryServings, rescaleIngredients, servingsFactor } from '@/lib/servings';
import { amountText, tidyAmount } from '@/lib/kitchen-amount';
import { convertIngredients, convertStepText, needsAiConversion, type UnitSystem } from '@/lib/unit-convert';
import { supabase } from '@/lib/supabase';
import { controlHeight, fonts, fontSize, minTapTarget, radius, screenPadding, useTheme } from '@/lib/theme';
import {
  isUsableTranslation,
  languageDisplayName,
  languageOptions,
  localizeContent,
  missingTranslationLocales,
  queueRecipeTranslation,
  translateAndStore,
  translationPending,
  type TranslationRow,
} from '@/lib/translations';
import { useCanonicalIndex } from '@/lib/use-canonical';
import {
  aiEstimateUnits,
  fetchWebImage,
  type AiEditResult,
  type AiUnitEstimate,
  reExtract,
  type CanonicalRecipe,
  type IngredientRow as IngredientData,
  type SourceKind,
  type Verbatim,
} from '@/lib/worker';
import { BottomSheetModal } from '@/components/bottom-sheet-modal';
import { StepTechniques } from '@/components/kitchen-notes';
import { SwitchedUndo, SwitchSheet, TipNudge, type SwitchedParams } from '@/components/switch-kind';
import {
  canSwitchToArticle,
  convertRecipeToArticle,
  isRecipePlanned,
  keepAsRecipe,
  keptAsRecipe,
  looksLikeTip,
  type SwitchError,
} from '@/lib/switch-kind';
import { articleKeys, techniquesByStep, useArticles, useTechniqueLinks, type Article } from '@/lib/articles';

interface RecipeDetail {
  id: string;
  household_id: string;
  title: string;
  language: string;
  servings: number | null;
  prep_minutes: number | null;
  cook_minutes: number | null;
  dish_type: string | null;
  tags: string[];
  ingredients: IngredientData[];
  steps: string[];
  needs_review: boolean;
  cover_image_path: string | null;
  cover_focal: { x: number; y: number } | null;
  /** Manual FODMAP level; null = derived from ingredients. */
  fodmap_override: 'low' | 'moderate' | 'high' | null;
  /** Planner classification; null is treated as 'main' (lunch/dinner). */
  meal_type: 'main' | 'breakfast' | 'dessert' | 'side' | null;
  /** Bumped on every edit — used to ignore not-yet-regenerated translations. */
  updated_at: string | null;
  /** Set on an AI-adapted version: the original it was derived from (0033). */
  variant_of: string | null;
  variant_kind: 'low_fodmap' | 'custom' | null;
  /** My version only: what the household asked Mealy AI to change (0036). */
  variant_note?: string | null;
  /** The source's tips, shown after the steps (0047; absent before the migration). */
  tips?: string[] | null;
  /** Household star rating 1–5 (0043; absent before the migration). */
  rating?: number | null;
  /** Shared household note, "Our notes" (0043). */
  household_note?: string | null;
  household_note_at?: string | null;
}

interface SourceRow {
  id: string;
  kind: SourceKind;
  url: string | null;
  verbatim: Verbatim;
  media_paths: string[];
}

interface ImageRow {
  id: string;
  storage_path: string;
  position: number;
}


/** Localized display word for a FODMAP tier ('low' | 'moderate' | 'high' | 'check'). */
function tierWord(d: Dict, tier: FodmapTier): string {
  return tier === 'low'
    ? d.recipe.tierLow
    : tier === 'moderate'
      ? d.recipe.tierModerate
      : tier === 'high'
        ? d.recipe.tierHigh
        : d.recipe.tierCheck;
}

function Hero({
  path,
  saved,
  onBookmark,
  onPress,
  focal = null,
  onEdit,
  onAi,
  language,
  onShare,
}: {
  path: string | null;
  saved: boolean;
  onBookmark: () => void;
  onPress?: () => void;
  focal?: { x: number; y: number } | null;
  onEdit?: () => void;
  /** Opens the Mealy AI sheet; the ✦ chip sits top-left, clear of the bookmark. */
  onAi?: () => void;
  /** Translate chip under the bookmark; opens the language sheet. */
  language?: { translated: boolean; name: string; onPress: () => void } | null;
  /** Share chip, last in the column under the bookmark and translate chips. */
  onShare?: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const source = useImageSource(path);
  return (
    <View
      style={{
        aspectRatio: path ? 4 / 3 : undefined,
        height: path ? undefined : onEdit ? 96 : 64,
        backgroundColor: colors.cardPressed,
      }}
    >
      {source ? (
        <Pressable
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={onPress ? d.recipe.expandImage : undefined}
          onPress={onPress}
          disabled={!onPress}
          style={{ flex: 1 }}
        >
          <Image
            source={source}
            style={{ flex: 1 }}
            contentFit="cover"
            contentPosition={focalToContentPosition(focal)}
          />
        </Pressable>
      ) : onEdit ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={d.recipe.addCoverPhoto}
          onPress={onEdit}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Ionicons name="camera-outline" size={20} color={colors.textMuted} />
          <Text style={{ color: colors.textMuted, fontSize: fontSize.meta, fontFamily: fonts.uiMedium }}>
            {d.recipe.addCoverPhoto}
          </Text>
        </Pressable>
      ) : null}
      {/* Bookmark chip sits above the image Pressable so it keeps its own taps. */}
      {path ? (
        <BookmarkChip
          saved={saved}
          onPress={onBookmark}
          accessibilityLabel={saved ? d.components.savedToFolders : d.components.saveToFolder}
          style={{ top: 12, right: 12 }}
        />
      ) : null}
      {onAi ? <AiButton onPress={onAi} style={{ position: 'absolute', top: 12, left: 12 }} /> : null}
      {language ? (
        <LanguageChip
          translated={language.translated}
          languageName={language.name}
          onPress={language.onPress}
          // Under the bookmark when there is a photo, else in its corner.
          style={{ top: path ? 56 : 12, right: 12 }}
        />
      ) : null}
      {onShare ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={d.recipe.shareRecipeA11y}
          onPress={onShare}
          hitSlop={6}
          style={({ pressed }) => [
            {
              position: 'absolute',
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.75 : 1,
            },
            // With a photo: next free place in the column. Without one the
            // strip is short, so it sits beside the translate chip instead.
            path ? { top: language ? 100 : 56, right: 12 } : { top: 12, right: language ? 56 : 12 },
          ]}
        >
          <Ionicons name="share-outline" size={18} color={colors.text} />
        </Pressable>
      ) : null}
      {/* Edit chip sits bottom-right, clear of the top-right bookmark chip. */}
      {path && onEdit ? (
        <View style={{ position: 'absolute', bottom: 12, right: 12 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={d.recipe.editCoverImage}
            onPress={onEdit}
            style={({ pressed }) => ({
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Ionicons name="camera-outline" size={18} color={colors.text} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function GalleryImage({ path, onPress }: { path: string; onPress?: () => void }) {
  const source = useImageSource(path);
  const { colors } = useTheme();
  const { d } = useI18n();
  const surface = {
    width: 240,
    height: 180,
    borderRadius: 8,
    overflow: 'hidden' as const,
    backgroundColor: colors.cardPressed,
  };
  const inner = source ? (
    <Image source={source} style={{ flex: 1 }} contentFit="cover" />
  ) : null;
  if (!onPress) return <View style={surface}>{inner}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={d.recipe.expandImage}
      onPress={onPress}
      style={({ pressed }) => [surface, { opacity: pressed ? 0.7 : 1 }]}
    >
      {inner}
    </Pressable>
  );
}

/** Clickable original-source link (url/reel captures). */
function SourceLink({ url }: { url: string }) {
  const { colors } = useTheme();
  const { d } = useI18n();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={fmt(d.recipe.openOriginalSourceA11y, { url })}
      onPress={() => Linking.openURL(url).catch(() => {})}
      style={({ pressed }) => ({
        minHeight: minTapTarget,
        justifyContent: 'center',
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text
        numberOfLines={1}
        ellipsizeMode="middle"
        style={{ color: colors.accent, fontSize: fontSize.base, fontFamily: fonts.uiSemi }}
      >
        {url}
      </Text>
    </Pressable>
  );
}

/** FODMAP tier dot: high = red, moderate = badge, check = hollow, low = none. */
function TierDot({ tier }: { tier: FodmapTier }) {
  const { colors } = useTheme();
  const { d } = useI18n();
  if (tier === 'low') return null;
  const filled = tier === 'high' ? colors.danger : tier === 'moderate' ? colors.saffron : null;
  return (
    <View
      accessibilityLabel={fmt(d.recipe.fodmapTierLabel, { tier: tierWord(d, tier) })}
      style={{
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: filled ?? 'transparent',
        borderWidth: filled ? 0 : 1.5,
        borderColor: colors.saffron,
      }}
    />
  );
}

/** The recipe fields that list screens show, as a comparable string. */
function listSnapshot(r: RecipeDetail): string {
  return JSON.stringify([
    r.title,
    r.tags,
    r.needs_review,
    r.cover_image_path,
    r.servings,
    r.prep_minutes,
    r.cook_minutes,
    r.ingredients,
    r.fodmap_override,
    r.meal_type,
    r.dish_type,
  ]);
}

export default function RecipeSheetScreen() {
  const {
    id,
    planServings: planServingsParam,
    planFor,
    planShare: planShareParam,
    planShareName,
    isNew: isNewParam,
    assignDay,
    assignSlot,
    assignWeek,
    version: versionParam,
    lang: langParam,
    switchedFrom,
    switchedKind,
    keep: keepParam,
  } = useLocalSearchParams<{
    id: string;
    /** Set when opened from the planner / "what's next": scale to this meal's servings. */
    planServings?: string;
    /** Opened from one person's week tab: "Marc · Monday dinner" shown above the title. */
    planFor?: string;
    /** That person's portions of a shared dish; enables the Whole dish / share switch. */
    planShare?: string;
    planShareName?: string;
    /** '1' when this is a freshly created blank manual recipe (enables auto-delete + Done). */
    isNew?: string;
    /** Slot to auto-assign this recipe into on finish, when created from the planner. */
    assignDay?: string;
    assignSlot?: string;
    assignWeek?: string;
    /** 'original' when the reader picked Original on the toggle (skip opening My version). */
    version?: string;
    /** Language picked in the language sheet; carried across version switches. */
    lang?: string;
  } & SwitchedParams>();
  const { colors, dark } = useTheme();
  const { d, locale } = useI18n();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { householdId } = useHousehold();
  // Kitchen Notes: technique guides linked to this recipe's steps (0045).
  const articlesQuery = useArticles(householdId);
  const techniqueLinksQuery = useTechniqueLinks(householdId);
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const canonicalIndex = useCanonicalIndex();

  const isNew = isNewParam === '1';
  const assignTarget =
    assignWeek && assignDay != null && assignSlot
      ? { week: assignWeek, day: parseInt(assignDay, 10), slot: assignSlot as MealSlot }
      : null;
  const [busyAssign, setBusyAssign] = useState(false);
  // Guards the abandon cleanup: a blank recipe left untouched is deleted on unmount
  // unless the user finalized it (Done / assigned to a slot).
  const finalizedRef = useRef(false);
  const recipeRef = useRef<RecipeDetail | null>(null);
  /** List-visible fields as first loaded; compared on leave (shared cache). */
  const listSnapshotRef = useRef<string | null>(null);

  const [recipe, setRecipe] = useState<RecipeDetail | null>(null);
  /** Every translation row of this recipe (one per supported locale). */
  const [translations, setTranslations] = useState<
    (TranslationRow & { translated_at: string | null })[]
  >([]);
  /** Recipe id whose translation rows are loaded (guards the heal below). */
  const [translationsFor, setTranslationsFor] = useState<string | null>(null);
  /** Recipe ids already re-translated on this screen (once each). */
  const healedRef = useRef<Set<string>>(new Set());
  /** Live "who eats this" servings for this week's plan (null = not planned). */
  const [livePlanServings, setLivePlanServings] = useState<number | null>(null);
  /** Whole dish (false) or only the opening person's share (true), see planShare. */
  const [shareOnly, setShareOnly] = useState(false);
  /** NYT-style unit conversion (display only), persisted across recipes. */
  const [unitSystem, setUnitSystem] = useState<UnitSystem>('original');

  useEffect(() => {
    AsyncStorage.getItem('mealy.unit-system')
      .then((v) => {
        if (v === 'metric' || v === 'us') setUnitSystem(v);
      })
      .catch(() => {});
  }, []);

  const changeUnitSystem = (system: UnitSystem) => {
    setUnitSystem(system);
    AsyncStorage.setItem('mealy.unit-system', system).catch(() => {});
  };

  // Ask Mealy AI once per line + system for amounts the unit table can't
  // convert (a tin, a bunch). Display only: nothing is written back.
  useEffect(() => {
    if (!recipe || unitSystem === 'original') return;
    const system = unitSystem;
    const asked = estimatedKeysRef.current;
    const pending = recipe.ingredients.filter((ing) => {
      const key = `${system}:${ing.raw || ing.name}`;
      return needsAiConversion(ing, system) && !asked.has(key);
    });
    if (pending.length === 0) return;
    for (const ing of pending) asked.add(`${system}:${ing.raw || ing.name}`);
    let cancelled = false;
    let done = false;
    setUnitsEstimating(true);
    void aiEstimateUnits(
      system,
      recipe.language,
      pending.map((ing) => ({ raw: ing.raw || ing.name, quantity: ing.quantity, unit: ing.unit, name: ing.name }))
    ).then((estimates) => {
      done = true;
      if (cancelled) return;
      setUnitsEstimating(false);
      if (!estimates) {
        // Let a later visit retry.
        for (const ing of pending) asked.delete(`${system}:${ing.raw || ing.name}`);
        return;
      }
      setUnitEstimates((prev) => {
        const next = new Map(prev);
        for (const est of estimates) next.set(`${system}:${est.raw}`, est);
        return next;
      });
    });
    return () => {
      cancelled = true;
      setUnitsEstimating(false);
      // Superseded before the answer came back: allow the next run to ask again.
      if (!done) for (const ing of pending) asked.delete(`${system}:${ing.raw || ing.name}`);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe?.id, recipe?.updated_at, unitSystem]);

  const pickUnitSystem = (e?: GestureResponderEvent) => {
    const systems: [UnitSystem, string][] = [
      ['original', d.recipe.unitsOriginal],
      ['metric', d.recipe.unitsMetric],
      ['us', d.recipe.unitsUs],
    ];
    pickOption({
      title: d.recipe.unitsTitle,
      cancelLabel: d.common.cancel,
      anchor: anchorFromEvent(e),
      options: systems.map(([system, label]) => ({
        label,
        checked: unitSystem === system,
        onPress: () => changeUnitSystem(system),
      })),
    });
  };
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [images, setImages] = useState<ImageRow[]>([]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [details, setDetails] = useState<{
    servings: string;
    prep: string;
    cook: string;
  }>({ servings: '', prep: '', cook: '' });
  const [inThisWeek, setInThisWeek] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  /** Bookmark fill + Save-recipe sheet: is this recipe in one of MY folders? */
  const [savedToFolder, setSavedToFolder] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  // Language sheet: the language picked for display (null = the app locale).
  const [chosenLang, setChosenLang] = useState<string | null>(langParam ?? null);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [coverMenuOpen, setCoverMenuOpen] = useState(false);
  const [repositionOpen, setRepositionOpen] = useState(false);
  const [pickCapturedOpen, setPickCapturedOpen] = useState(false);
  // "From the web" cover sheet (spec Part 4/7). The ref is the synchronous
  // re-entrancy mutex (mirrors reExtractingRef) — a fast double-tap on Fetch
  // fires both presses before the fetching-state flush.
  const [webCoverOpen, setWebCoverOpen] = useState(false);
  const [webCoverUrl, setWebCoverUrl] = useState('');
  const [webCoverError, setWebCoverError] = useState<string | null>(null);
  const webCoverFetchingRef = useRef(false);
  const [webCoverFetching, setWebCoverFetching] = useState(false);
  // Full-screen image viewer for the Original source gallery.
  const [viewer, setViewer] = useState<{
    paths: string[];
    index: number;
    /** Source-gallery viewer allows per-image deletion; the hero view doesn't. */
    deletable?: boolean;
  } | null>(null);
  // FODMAP flags + match corrections (Phase 2 Task 7)
  const [matches, setMatches] = useState<Map<string, CanonicalIngredient | null>>(new Map());
  const [fodmapPersons, setFodmapPersons] = useState<string[]>([]);
  const [expandedRaw, setExpandedRaw] = useState<string | null>(null);
  const [fixRaw, setFixRaw] = useState<string | null>(null);
  const [ingredientsDraft, setIngredientsDraft] = useState<IngredientData[] | null>(null);
  const [stepsDraft, setStepsDraft] = useState<string[] | null>(null);
  const [tipsDraft, setTipsDraft] = useState<string[] | null>(null);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  // Re-extract from stored source (confirm-before-replace, spec Part 6).
  // The ref is the synchronous re-entrancy mutex (LinkButton has no disabled
  // prop, and a fast double-tap can beat the state flush); the state only
  // drives the label swap.
  const reExtractingRef = useRef(false);
  const [reExtracting, setReExtracting] = useState(false);
  const [reExtractResult, setReExtractResult] = useState<CanonicalRecipe | null>(null);
  // Tracked separately from reExtractResult so "worker returned null" (show the
  // failure message) is distinguishable from "sheet closed" (both null).
  const [reExtractFailed, setReExtractFailed] = useState(false);
  // ✦ FODMAP check against the household's list + low-FODMAP → My version (migration 0040).
  const [fodmapOpen, setFodmapOpen] = useState(false);
  const [listStatus, setListStatus] = useState<'loading' | 'empty' | 'failed' | 'ready'>('loading');
  const [listEntries, setListEntries] = useState<FodmapListEntry[]>([]);
  const [listCheck, setListCheck] = useState<RecipeCheck | null>(null);
  // Mealy AI sheet + low-FODMAP versions (migration 0033).
  const [aiOpen, setAiOpen] = useState(false);
  const [family, setFamily] = useState<VariantFamily | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  // Recipe → Kitchen Notes article (switch-kind): sheet, nudge dismissals.
  const [switchOpen, setSwitchOpen] = useState(false);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState<SwitchError | null>(null);
  const [switchPlanned, setSwitchPlanned] = useState(false);
  const [keptIds, setKeptIds] = useState<string[] | null>(null);
  useEffect(() => {
    void keptAsRecipe().then(setKeptIds);
  }, []);
  // Mealy AI assistant: change → My version, ask, units (migration 0036).
  const [editOpen, setEditOpen] = useState(false);
  const [editInitial, setEditInitial] = useState<string | null>(null);
  /** Start the change chat from the original even when My version is open. */
  const [editFromOriginal, setEditFromOriginal] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [savingCustom, setSavingCustom] = useState(false);
  const [customSaveError, setCustomSaveError] = useState(false);
  /** The original's content, for diff dots and "start over" while My version is open. */
  const [originalContent, setOriginalContent] = useState<{
    ingredients: IngredientData[];
    steps: string[];
  } | null>(null);
  /** Mealy AI unit estimates, keyed `${system}:${raw}` (display only). */
  const [unitEstimates, setUnitEstimates] = useState<Map<string, AiUnitEstimate>>(new Map());
  const [unitsEstimating, setUnitsEstimating] = useState(false);
  const estimatedKeysRef = useRef<Set<string>>(new Set());
  // v3.2 pinned-ingredients state
  const [stepsY, setStepsY] = useState<number | null>(null);
  const [pinnedVisible, setPinnedVisible] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  /** Cook mode (one step per screen) and the ingredient-chip details sheet. */
  const [cookOpen, setCookOpen] = useState(false);
  const [chipIdx, setChipIdx] = useState<number | null>(null);
  const [sheetHeight, setSheetHeight] = useState(0);
  /** Quick scale: the factor picked on the switch (display only); null = as saved / plan. */
  const [scalePick, setScalePick] = useState<number | null>(null);
  const [scaleSheetOpen, setScaleSheetOpen] = useState(false);
  const [householdEaters, setHouseholdEaters] = useState<number | null>(null);
  const [ratingOpen, setRatingOpen] = useState(false);
  // Rating, notes and cook history belong to the dish, not to one version:
  // plans and the library point at the original, while My version / low-FODMAP
  // pages open on the variant's id. Always use the family's original.
  const familyRootId = isNew ? null : (recipe?.variant_of ?? recipe?.id ?? null);
  const cookHistory = useRecipeCookHistory(familyRootId);
  const [familyRating, setFamilyRating] = useState<{
    rating: number | null;
    note: string | null;
    at: string | null;
  }>({ rating: null, note: null, at: null });
  const loadFamilyRating = useCallback(async () => {
    if (!familyRootId) return;
    const { data, error } = await supabase
      .from('recipes')
      .select('rating, household_note, household_note_at')
      .eq('id', familyRootId)
      .maybeSingle();
    // Before migration 0043 the columns don't exist: show "not rated".
    if (error || !data) return;
    const row = data as { rating: number | null; household_note: string | null; household_note_at: string | null };
    setFamilyRating({ rating: row.rating, note: row.household_note, at: row.household_note_at });
  }, [familyRootId]);
  useEffect(() => {
    setFamilyRating({ rating: null, note: null, at: null });
    void loadFamilyRating();
  }, [loadFamilyRating]);
  /** Ticked ingredients + done steps, shared with cook mode, kept for the day. */
  const progress = useCookProgress(
    isNew ? null : (id ?? null),
    recipe?.ingredients.length ?? 0,
    recipe?.steps.length ?? 0
  );
  const [cookStart, setCookStart] = useState(0);
  const panelProgress = useRef(new Animated.Value(0)).current;

  const load = useCallback(async () => {
    if (!id) return;
    const [r, s, i, t, weekPlan, myFolders, folderLinks] = await Promise.all([
      supabase.from('recipes').select('*').eq('id', id).single(),
      supabase.from('recipe_sources').select('*').eq('recipe_id', id).order('captured_at'),
      supabase.from('recipe_images').select('id, storage_path, position').eq('recipe_id', id).order('position'),
      supabase
        .from('recipe_translations')
        .select('*')
        .eq('recipe_id', id),
      supabase
        .from('meal_plans')
        .select('id')
        .eq('household_id', householdId)
        .eq('week_start', weekStart(new Date()))
        .maybeSingle(),
      supabase.from('folders').select('id').eq('owner_id', userId),
      supabase.from('folder_recipes').select('folder_id').eq('recipe_id', id),
    ]);
    if (r.data) setRecipe(r.data as RecipeDetail);
    // A version has no capture of its own: show its original's source + gallery.
    const originalId = (r.data as RecipeDetail | null)?.variant_of ?? null;
    if (originalId) {
      const [os, oi] = await Promise.all([
        supabase.from('recipe_sources').select('*').eq('recipe_id', originalId).order('captured_at'),
        supabase
          .from('recipe_images')
          .select('id, storage_path, position')
          .eq('recipe_id', originalId)
          .order('position'),
      ]);
      setSources((os.data as SourceRow[]) ?? []);
      setImages((oi.data as ImageRow[]) ?? []);
    } else {
      if (s.data) setSources(s.data as SourceRow[]);
      if (i.data) setImages(i.data as ImageRow[]);
    }
    const mine = new Set(
      (((myFolders.data ?? []) as { id: string }[])).map((f) => f.id)
    );
    setSavedToFolder(
      (((folderLinks.data ?? []) as { folder_id: string }[])).some((l) => mine.has(l.folder_id))
    );
    setTranslations((t.data as (TranslationRow & { translated_at: string | null })[] | null) ?? []);
    if (!t.error) setTranslationsFor(id);
    if (weekPlan.data) {
      // Live meal servings: reflects who eats this right now, so quantities
      // rescale immediately when people/guests are added to the meal.
      const [{ data: entryRows }, { data: personRows }] = await Promise.all([
        supabase
          .from('plan_entries')
          .select('person_ids, guest_count')
          .eq('meal_plan_id', weekPlan.data.id)
          .eq('recipe_id', id),
        supabase.from('persons').select('is_employee').eq('household_id', householdId),
      ]);
      setHouseholdEaters(
        (((personRows as { is_employee: boolean }[]) ?? [])).filter((p) => !p.is_employee).length || null
      );
      const entries = (entryRows as { person_ids: string[]; guest_count: number }[]) ?? [];
      setInThisWeek(entries.length > 0);
      if (entries.length > 0) {
        const eaterCount = (((personRows as { is_employee: boolean }[]) ?? [])).filter(
          (p) => !p.is_employee
        ).length;
        // Planned more than once this week: scale to the largest meal.
        setLivePlanServings(
          Math.max(
            ...entries.map((e) => entryServings(e.person_ids ?? [], e.guest_count ?? 0, eaterCount))
          )
        );
      } else {
        setLivePlanServings(null);
      }
    } else {
      setInThisWeek(false);
      setLivePlanServings(null);
    }
  }, [id, householdId, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Feeds Home's "Recently viewed" row; blank drafts don't count as views.
  useEffect(() => {
    if (recipe?.id && !isNew) void recordRecentlyViewed(userId, recipe.id);
  }, [recipe?.id, isNew, userId]);

  useEffect(() => {
    recipeRef.current = recipe;
    if (recipe && listSnapshotRef.current === null) listSnapshotRef.current = listSnapshot(recipe);
  }, [recipe]);

  // Original ↔ low-FODMAP version ids for the toggle under the title.
  const familyKey = recipe ? `${recipe.id}:${recipe.variant_of ?? ''}` : '';
  useEffect(() => {
    if (!recipe || isNew) return;
    let cancelled = false;
    void loadVariantFamily(recipe).then((f) => {
      if (!cancelled) setFamily(f);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [familyKey, isNew]);

  // My version opens by default; the toggle's Original passes version=original.
  // Swap the id in place (setParams) rather than router.replace: a replace
  // pushes a fresh screen, so the recipe visibly opened twice when a plan,
  // Home card or link pointed at the original (2026-12-10). Other params
  // (planServings, planFor, lang…) are kept as they are.
  useEffect(() => {
    if (!recipe || isNew || !family || recipe.variant_of) return;
    if (family.customId && family.originalId === recipe.id && versionParam !== 'original') {
      router.setParams({ id: family.customId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [family, recipe?.id]);

  // While My version is open, load the original's lines for the change dots.
  useEffect(() => {
    if (!recipe?.variant_of || recipe.variant_kind !== 'custom') {
      setOriginalContent(null);
      return;
    }
    let cancelled = false;
    void supabase
      .from('recipes')
      .select('ingredients, steps')
      .eq('id', recipe.variant_of)
      .single()
      .then(({ data }) => {
        if (!cancelled && data) setOriginalContent(data as { ingredients: IngredientData[]; steps: string[] });
      });
    return () => {
      cancelled = true;
    };
  }, [recipe?.variant_of, recipe?.variant_kind]);

  useEffect(() => {
    if (!savedToast) return;
    const timer = setTimeout(() => setSavedToast(null), 3500);
    return () => clearTimeout(timer);
  }, [savedToast]);

  // A blank manual recipe the user opened but never filled in is deleted when
  // they leave, so abandoned blanks don't pile up in the library.
  useEffect(() => {
    return () => {
      const r = recipeRef.current;
      if (isNew && !finalizedRef.current && r && isRecipeUntouched(r)) {
        // .then() is what fires the request — lazy builder.
        supabase.from('recipes').delete().eq('id', r.id).then(() => markRecipesChanged());
      } else if (isNew || (r && listSnapshotRef.current !== null && listSnapshot(r) !== listSnapshotRef.current)) {
        // Something the library, search or week page shows changed here.
        markRecipesChanged();
      }
    };
  }, [isNew]);

  // Language on screen: the one picked in the language sheet, else the app
  // locale. Picking the recipe's own language (or one with no usable row)
  // shows the original.
  const viewLocale = chosenLang ?? locale;
  const usableLocales = recipe
    ? translations.filter((t) => isUsableTranslation(recipe, t)).map((t) => t.locale)
    : [];
  const translation = translations.find((t) => t.locale === viewLocale) ?? null;
  // A translation into the viewed language exists and matches the current
  // content (fresh + same line counts) — the display can use it.
  const usableTranslation = !!(recipe && translation && usableLocales.includes(translation.locale));
  // Only the app locale is ever "on its way" by default; a picked language
  // was usable when picked.
  const awaitingTranslation =
    !!recipe && chosenLang === null && translationPending(recipe.language, locale, usableTranslation);

  // "Translating…" pill: while a translation should be on its way, refetch
  // its row every few seconds so the content flips over by itself. Bounded —
  // a permanently failed translation stops the poll (and the pill) quietly.
  const [translatePolls, setTranslatePolls] = useState(0);
  const showTranslating = awaitingTranslation && translatePolls < 20;
  useEffect(() => {
    if (!id || !awaitingTranslation || translatePolls >= 20) return;
    const timer = setTimeout(() => {
      void (async () => {
        const { data } = await supabase
          .from('recipe_translations')
          .select('*')
          .eq('recipe_id', id);
        if (data) setTranslations(data as (TranslationRow & { translated_at: string | null })[]);
        setTranslatePolls((c) => c + 1);
      })();
    }, 4000);
    return () => clearTimeout(timer);
  }, [id, locale, awaitingTranslation, translatePolls]);

  // Heal translation gaps once per visit: a language with no fresh row (never
  // made, or lost when the source language was corrected) is regenerated
  // with the rest, then the rows are reloaded so the language sheet fills in.
  useEffect(() => {
    if (!recipe || translationsFor !== recipe.id || healedRef.current.has(recipe.id)) return;
    if (recipe.steps.length === 0 && recipe.ingredients.length === 0) return;
    if (missingTranslationLocales(recipe.language, usableLocales).length === 0) return;
    healedRef.current.add(recipe.id);
    void translateAndStore(recipe.id, {
      title: recipe.title,
      language: recipe.language,
      ingredients: recipe.ingredients,
      steps: recipe.steps,
      tips: recipe.tips,
    })
      .then((ok) => (ok ? load() : undefined))
      .catch(() => {});
    // usableLocales is derived from recipe + translations, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe, translations, translationsFor, load]);

  // Resolve ingredient→canonical matches + who has a FODMAP mode enabled.
  const loadMatches = useCallback(async () => {
    if (!recipe || recipe.ingredients.length === 0) return;
    try {
      const [resolved, { data: personRows }] = await Promise.all([
        resolveMatches(recipe.ingredients.map((ing) => ing.raw || ing.name)),
        supabase
          .from('persons')
          .select('name, is_employee, diet_profile')
          .eq('household_id', householdId),
      ]);
      setMatches(new Map([...resolved.entries()].map(([raw, m]) => [raw, m.ingredient])));
      setFodmapPersons(
        ((personRows as { name: string; is_employee: boolean; diet_profile: unknown }[]) ?? [])
          .filter((p) => !p.is_employee && normalizeDietProfile(p.diet_profile).fodmap.mode !== 'off')
          .map((p) => p.name)
      );
    } catch {
      // Reference table unreachable — skip flags this session.
    }
  }, [recipe, householdId]);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  const fodmap: RecipeFodmap | null = useMemo(() => {
    if (!recipe || recipe.ingredients.length === 0 || matches.size === 0) return null;
    return computeRecipeFodmap(
      recipe.ingredients.map((ing) => ({
        raw: ing.raw || ing.name,
        name: ing.name,
        quantity: ing.quantity,
        unit: ing.unit,
      })),
      recipe.servings,
      (line) => matches.get(line.raw) ?? null,
      (slug) => canonicalIndex?.bySlug.get(slug) ?? null
    );
  }, [recipe, matches, canonicalIndex]);

  const flagByRaw = useMemo(
    () => new Map((fodmap?.flags ?? []).map((flag) => [flag.raw, flag])),
    [fodmap]
  );

  /** Single write path for the structured layer (recipe_sources never touched). */
  const saveRecipe = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!recipe) return;
      // updated_at means "translatable content last edited": the freshness
      // guard compares translated_at against it, so bumping it on non-content
      // edits (tags, meal type, FODMAP override, cover) would permanently
      // mark every translation stale — those edits never regenerate them.
      const contentEdit = 'title' in patch || 'ingredients' in patch || 'steps' in patch || 'tips' in patch;
      await supabase
        .from('recipes')
        .update(contentEdit ? { ...patch, updated_at: new Date().toISOString() } : patch)
        .eq('id', recipe.id);
      // Content edits invalidate the derived translations: regenerate them all
      // (fire-and-forget) so the other languages never drift from the original.
      if (contentEdit) {
        const next = { ...recipe, ...patch } as RecipeDetail;
        queueRecipeTranslation(recipe.id, {
          title: next.title,
          language: next.language,
          ingredients: next.ingredients,
          steps: next.steps,
          tips: next.tips,
        });
      }
      void load();
    },
    [recipe, load]
  );

  const pickCoverFromLibrary = async () => {
    if (!recipe) return;
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    const asset = picked.assets?.[0];
    if (!asset) return;
    const path = `${householdId}/${recipe.id}/cover-custom.jpg`;
    const data = await fetch(asset.uri).then((r) => r.arrayBuffer());
    const { error } = await supabase.storage
      .from('recipe-media')
      .upload(path, data, { contentType: asset.mimeType ?? 'image/jpeg', upsert: true });
    if (error) return;
    await saveRecipe({ cover_image_path: path, cover_focal: null });
  };

  const replaceCoverFromWeb = async () => {
    if (!recipe || webCoverFetchingRef.current) return;
    const imageUrl = webCoverUrl.trim();
    if (!imageUrl) {
      setWebCoverError(d.recipe.pasteUrlFirst);
      return;
    }
    webCoverFetchingRef.current = true;
    setWebCoverFetching(true);
    setWebCoverError(null);
    try {
      const data = await fetchWebImage(imageUrl);
      if (!data) {
        setWebCoverError(d.recipe.imageUnusable);
        return;
      }
      const path = `${householdId}/${recipe.id}/cover-web.jpg`;
      const { error } = await supabase.storage
        .from('recipe-media')
        .upload(path, data, { contentType: 'image/jpeg', upsert: true });
      if (error) {
        setWebCoverError(d.recipe.uploadFailed);
        return;
      }
      setWebCoverOpen(false);
      setWebCoverUrl('');
      setWebCoverError(null);
      await saveRecipe({ cover_image_path: path, cover_focal: null });
    } finally {
      webCoverFetchingRef.current = false;
      setWebCoverFetching(false);
    }
  };

  /** Trash button in the source-image viewer: delete one gallery image. */
  const deleteSourceImage = (path: string) => {
    confirmDestructive({
      title: d.recipe.deleteImageTitle,
      message: d.recipe.deleteImageBody,
      confirmLabel: d.common.delete,
      cancelLabel: d.common.cancel,
      onConfirm: () => {
        void (async () => {
            if (!recipe) return;
            const row = images.find((img) => img.storage_path === path);
            if (row) await supabase.from('recipe_images').delete().eq('id', row.id);
            await supabase.storage.from('recipe-media').remove([path]);
            // The cover falls back to the next gallery image when it
            // pointed at the deleted file.
            if (recipe.cover_image_path === path) {
              const next =
                images.find((img) => img.storage_path !== path)?.storage_path ?? null;
              await supabase
                .from('recipes')
                .update({ cover_image_path: next, cover_focal: null })
                .eq('id', recipe.id);
            }
            setViewer((prev) => {
              if (!prev) return prev;
              const paths = prev.paths.filter((p) => p !== path);
              if (paths.length === 0) return null;
              return { ...prev, paths, index: Math.min(prev.index, paths.length - 1) };
            });
            void load();
          })();
      },
    });
  };

  /** Tap the byline type: pick the recipe category in place (stored as a tag). */
  const editCategory = (e?: GestureResponderEvent) => {
    if (!recipe) return;
    const currentTag = deriveCategory(recipe.tags);
    const pick = (cat: ProteinCategory | null) => {
      const rest = recipe.tags.filter(
        (t) => !(PROTEIN_CATEGORIES as readonly string[]).includes(t)
      );
      void saveRecipe({ tags: cat ? [...rest, cat] : rest });
    };
    pickOption({
      title: d.recipe.recipeTypeTitle,
      message: d.recipe.autoDerivesHint,
      cancelLabel: d.common.cancel,
      anchor: anchorFromEvent(e),
      options: [
        { label: d.recipe.auto, checked: currentTag === null, onPress: () => pick(null) },
        ...PROTEIN_CATEGORIES.map((cat) => ({
          label: CATEGORY_LABELS[cat],
          checked: currentTag === cat,
          onPress: () => pick(cat),
        })),
      ],
    });
  };

  /** Tap the byline meal chip: main (lunch/dinner) / breakfast / dessert / side. */
  const editMealType = (e?: GestureResponderEvent) => {
    if (!recipe) return;
    const current = recipe.meal_type ?? 'main';
    const options: ['main' | 'breakfast' | 'dessert' | 'side', string][] = [
      ['main', d.recipe.mealMainOption],
      ['breakfast', d.recipe.mealBreakfast],
      ['dessert', d.recipe.mealDessert],
      ['side', d.recipe.mealSide],
    ];
    pickOption({
      title: d.recipe.mealTypeTitle,
      message: d.recipe.mealTypeHint,
      cancelLabel: d.common.cancel,
      anchor: anchorFromEvent(e),
      options: options.map(([value, label]) => ({
        label,
        checked: current === value,
        onPress: () => void saveRecipe({ meal_type: value }),
      })),
    });
  };

  const saveDetails = async () => {
    if (!recipe) return;
    const toInt = (v: string) => {
      const n = parseInt(v, 10);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const newServings = toInt(details.servings);
    const patch: Record<string, unknown> = {
      servings: newServings,
      prep_minutes: toInt(details.prep),
      cook_minutes: toInt(details.cook),
    };
    // Servings change rescales parsed quantities (spec Part 3).
    if (newServings && recipe.servings && newServings !== recipe.servings) {
      patch.ingredients = rescaleIngredients(recipe.ingredients, newServings / recipe.servings, true);
    }
    setDetailsOpen(false);
    setIngredientsDraft(null);
    await saveRecipe(patch);
  };

  /** Quick scale's "Save N as this recipe's servings": the old edit path, now explicit. */
  const saveScaleAsDefault = async () => {
    if (!recipe?.servings || !pickedScale) return;
    const newServings = Math.round(recipe.servings * pickedScale);
    if (newServings < 1) return;
    setScalePick(null);
    await saveRecipe({
      servings: newServings,
      ingredients: rescaleIngredients(recipe.ingredients, newServings / recipe.servings, true),
    });
  };

  /** Rating + "Our notes" (0043). False when the save failed (e.g. migration not applied). */
  const saveRating = async (rating: number | null, note: string): Promise<boolean> => {
    if (!recipe || !familyRootId) return false;
    const { error } = await supabase
      .from('recipes')
      .update({
        rating,
        household_note: note || null,
        household_note_at: note !== (familyRating.note ?? '') ? new Date().toISOString() : familyRating.at,
      })
      .eq('id', familyRootId);
    if (error) return false;
    markRatingsChanged();
    await loadFamilyRating();
    return true;
  };

  const markReviewed = async () => {
    if (!recipe) return;
    await supabase.from('recipes').update({ needs_review: false }).eq('id', recipe.id);
    void load();
  };

  const runReExtract = async () => {
    // Check-and-set the ref synchronously: a fast double-tap fires both
    // presses before the reExtracting state flush, so state alone can let
    // two concurrent /structure calls through.
    if (sources.length === 0 || reExtractingRef.current) return;
    reExtractingRef.current = true;
    setReExtracting(true);
    try {
      const result = await reExtract(sources[0].verbatim);
      setReExtractResult(result); // null → sheet shows the failure message
      setReExtractFailed(result === null);
    } finally {
      reExtractingRef.current = false;
      setReExtracting(false);
    }
  };

  const closeReExtractSheet = () => {
    setReExtractResult(null);
    setReExtractFailed(false);
  };

  const applyReExtract = async () => {
    const r = reExtractResult;
    if (!r) return;
    setReExtractResult(null);
    setTitleDraft(null);
    setIngredientsDraft(null);
    setStepsDraft(null);
    setTipsDraft(null);
    await saveRecipe({
      title: r.title,
      language: r.language,
      servings: r.servings,
      prep_minutes: r.prep_minutes,
      cook_minutes: r.cook_minutes,
      dish_type: r.dish_type,
      tags: r.tags,
      ingredients: r.ingredients,
      steps: r.steps,
      // Re-extraction replaces the content with the source's, tips included;
      // an older worker that sends no tips leaves the saved ones alone.
      ...(r.tips ? { tips: r.tips } : {}),
      nutrition: r.nutrition,
      needs_review: r.confidence < 0.6,
    });
  };

  /** Opens the ✦ FODMAP check: loads the household's list and matches each line to it. */
  const openFodmapChat = () => {
    setAiOpen(false);
    if (!recipe) return;
    setFodmapOpen(true);
    setListStatus('loading');
    setListCheck(null);
    const lines = recipe.ingredients.map((ing) => ({
      raw: ing.raw || ing.name,
      name: ing.name,
      quantity: ing.quantity,
      unit: ing.unit,
    }));
    void (async () => {
      try {
        const entries = await loadFodmapList(householdId);
        setListEntries(entries);
        if (entries.length === 0) {
          setListStatus('empty');
          return;
        }
        const listMatches = await resolveListMatches(householdId, lines, entries);
        setListCheck(
          checkRecipe(
            lines,
            recipe.servings,
            (raw) => listMatches.get(raw) ?? null,
            (raw) => matches.get(raw) ?? null
          )
        );
        setListStatus('ready');
      } catch {
        setListStatus('failed');
      }
    })();
  };

  const switchVersion = (which: VersionKey) => {
    if (!family) return;
    const target =
      which === 'original' ? family.originalId : which === 'low_fodmap' ? family.lowFodmapId : family.customId;
    if (target && target !== recipe?.id) {
      router.replace({
        pathname: '/recipe/[id]',
        params: {
          id: target,
          ...(which === 'original' ? { version: 'original' } : {}),
          ...(planServingsParam ? { planServings: planServingsParam } : {}),
          // The picked language follows the reader to the other version.
          ...(chosenLang ? { lang: chosenLang } : {}),
        },
      });
    }
  };

  // ---- Mealy AI: change → My version -------------------------------------

  const openEditChat = (opts: { initial?: string | null; fromOriginal?: boolean } = {}) => {
    setAiOpen(false);
    setAskOpen(false);
    setManageOpen(false);
    setCustomSaveError(false);
    setEditInitial(opts.initial ?? null);
    setEditFromOriginal(!!opts.fromOriginal);
    setEditOpen(true);
  };

  /** Save the accepted rewrite as the household's My version (never over the original). */
  const saveCustom = async (result: AiEditResult, note: string): Promise<boolean> => {
    if (!recipe || savingCustom) return false;
    setSavingCustom(true);
    setCustomSaveError(false);
    try {
      const ingredients: IngredientData[] = result.ingredients.map(({ change: _c, was: _w, ...ing }) => ({
        raw: ing.raw || ing.name,
        quantity: ing.quantity ?? null,
        unit: ing.unit ?? null,
        name: ing.name,
        group: ing.group ?? null,
        fodmap: ing.fodmap ?? null,
      }));
      const steps = result.steps.map((st) => st.text).filter((t) => t.trim());
      // Changing My version again keeps the earlier requests in its note.
      const priorNote = recipe.variant_kind === 'custom' && !editFromOriginal ? recipe.variant_note : null;
      const variantId = await saveCustomVariant({
        original: { ...recipe, id: recipe.variant_of ?? recipe.id },
        ingredients,
        steps,
        note: [priorNote, note].filter(Boolean).join(' · ').slice(0, 300) || null,
        userId: userId || null,
      });
      queueRecipeTranslation(variantId, {
        title: recipe.title,
        language: recipe.language,
        ingredients,
        steps,
        tips: recipe.tips,
      });
      setEditOpen(false);
      setSavedToast(d.assist.savedToast);
      if (variantId === recipe.id) void load();
      else router.replace({ pathname: '/recipe/[id]', params: { id: variantId } });
      return true;
    } catch {
      setCustomSaveError(true);
      return false;
    } finally {
      setSavingCustom(false);
    }
  };

  const deleteCustom = () => {
    if (!recipe?.variant_of || recipe.variant_kind !== 'custom') return;
    const originalId = recipe.variant_of;
    setManageOpen(false);
    confirmDestructive({
      title: d.assist.deleteTitle,
      message: d.assist.deleteBody,
      confirmLabel: d.assist.deleteConfirm,
      cancelLabel: d.common.cancel,
      onConfirm: () => {
        void deleteVariant(recipe.id)
          .then(() =>
            router.replace({ pathname: '/recipe/[id]', params: { id: originalId, version: 'original' } })
          )
          .catch(() => notify(d.assist.saveFailed));
      },
    });
  };

  /** Bookmark chip: save into my folders — same sheet as the library cards. */
  const onBookmark = () => {
    if (!recipe) return;
    setSaveOpen(true);
  };

  const togglePanel = useCallback(
    (open: boolean) => {
      setPanelOpen(open);
      if (reduced) {
        panelProgress.setValue(open ? 1 : 0);
        return;
      }
      Animated.timing(panelProgress, {
        toValue: open ? 1 : 0,
        duration: 200,
        easing: Easing.out(Easing.quad),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    },
    [reduced, panelProgress]
  );

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (stepsY === null) return;
    const y = event.nativeEvent.contentOffset.y;
    const shouldPin = y >= stepsY - CHIP_STRIP_HEIGHT;
    if (shouldPin !== pinnedVisible) {
      setPinnedVisible(shouldPin);
      if (!shouldPin && panelOpen) togglePanel(false);
    }
  };

  const dismiss = () => backOr('/(tabs)/library');

  // Manual recipe created from Library/Search: keep it, drop the isNew flag,
  // and show it in normal view mode.
  const finishManual = () => {
    finalizedRef.current = true;
    router.replace({ pathname: '/recipe/[id]', params: { id } });
  };

  // Manual/automatic recipe created from the planner: drop it into the slot and
  // return to the planner (which reloads the week on focus).
  const finishAssign = async () => {
    if (!recipe || !assignTarget) return;
    setBusyAssign(true);
    try {
      await assignRecipeToSlot({
        householdId,
        recipeId: recipe.id,
        weekIso: assignTarget.week,
        day: assignTarget.day,
        slot: assignTarget.slot,
      });
      finalizedRef.current = true;
      backOr('/(tabs)/plan');
    } catch {
      notify(d.recipe.addToPlannerFailTitle, d.common.genericError);
    } finally {
      setBusyAssign(false);
    }
  };

  if (!recipe) {
    return (
      <RecipeSheet onDismiss={dismiss}>
        <View style={{ padding: screenPadding }}>
          <Muted>{d.common.loading}</Muted>
        </View>
      </RecipeSheet>
    );
  }

  const category = resolveProteinCategory(recipe.tags, recipe.ingredients, canonicalIndex);
  // Scale ingredient amounts to the meal's servings (eaters + guests) whenever
  // the recipe is planned this week — live from the plan, so adding people to
  // the meal updates the quantities on the next load. The route param is only
  // the fallback while the live value hasn't loaded. Display only — the
  // recipe's stored quantities always stay at its own base yield.
  const sharePortions = planShareParam ? parseInt(planShareParam, 10) : null;
  const planServings =
    shareOnly && sharePortions
      ? sharePortions
      : (livePlanServings ?? (planServingsParam ? parseInt(planServingsParam, 10) : null));
  const planFactor =
    planServings != null ? servingsFactor(planServings, recipe.servings) : null;
  // Quick scale: a factor picked on the switch wins over the plan (display only).
  const scaleFactor = recipe.servings ? effectiveFactor(scalePick, planFactor) : planFactor;
  const pickedScale = scalePick !== null && scalePick !== 1 && recipe.servings ? scalePick : null;
  // Active-locale translation, used for DISPLAY only. Edits always operate on
  // the original content; the fidelity guard (same counts) lets flags/matches
  // keyed on original raws pair with translated lines by index. A stale or
  // mismatched translation is ignored rather than half-applied.
  // Freshness: after an edit (e.g. a servings change rescaled the parsed
  // quantities) the translations regenerate asynchronously — until the fresh
  // rows land, the stale ones would show the OLD quantities, so ignore any
  // translation older than the recipe's last edit.
  const contentTranslation = usableTranslation ? translation : null;
  // Language sheet: shown once at least one translation can be displayed.
  const langOptions = languageOptions(recipe.language, usableLocales);
  const activeLangCode = contentTranslation ? contentTranslation.locale : langOptions[0].code;
  const activeLangName = contentTranslation
    ? (languageDisplayName(contentTranslation.locale, locale) ?? contentTranslation.locale)
    : (languageDisplayName(recipe.language, locale) ?? d.recipe.languageOriginal);
  const showLanguage = usableLocales.some((l) => l !== recipe.language);
  const localized = localizeContent(recipe, contentTranslation);
  const displayTitle = localized.title;
  // What Mealy AI sees: the stored lines (never the display conversion).
  const aiContext = {
    title: recipe.title,
    language: recipe.language,
    servings: recipe.servings,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
  };
  // Step prose follows the unit toggle too ("½ cup water", "400 degrees").
  const displaySteps = localized.steps.map((s) => convertStepText(s, unitSystem));
  // Display pipeline: plan scaling first, then the unit-system conversion.
  // Both are skipped while editing — drafts always operate on the original.
  const scaledIngredients = scaleFactor
    ? // Scaled amounts move to the measure a cook would use ("½ tbsp" →
      // "1½ tsp") and round to kitchen steps; the saved recipe is untouched.
      rescaleIngredients(localized.ingredients, scaleFactor, true).map(tidyAmount)
    : localized.ingredients;
  const convertedIngredients =
    ingredientsDraft !== null ? localized.ingredients : convertIngredients(scaledIngredients, unitSystem);
  // Mealy AI fills the lines the unit table can't (a tin, a bunch): estimates
  // are for the unscaled line, so the plan factor applies on top. Keyed on the
  // ORIGINAL raw line (index-aligned with the translated display line).
  const estimatedIdx = new Set<number>();
  const viewIngredients =
    ingredientsDraft !== null || unitSystem === 'original'
      ? convertedIngredients
      : convertedIngredients.map((ing, i) => {
          const orig = recipe.ingredients[i];
          const est = orig ? unitEstimates.get(`${unitSystem}:${orig.raw || orig.name}`) : undefined;
          if (!est || est.quantity === null || !est.unit) return ing;
          estimatedIdx.add(i);
          const q = est.quantity * (scaleFactor ?? 1);
          return { ...ing, quantity: parseFloat(q.toFixed(q >= 10 ? 0 : 2)), unit: est.unit };
        });
  // My version: dots on the lines and steps that differ from the original.
  const versionDiff =
    recipe.variant_kind === 'custom' && originalContent && ingredientsDraft === null
      ? diffVersion(originalContent, { ingredients: recipe.ingredients, steps: recipe.steps })
      : null;
  const metaParts = [
    pickedScale && recipe.servings
      ? fmt(d.cooking.scaleFor, { n: Math.round(recipe.servings * pickedScale * 10) / 10 })
      : scalePick === null && planFactor && planServings != null
      ? fmt(d.recipe.servingsThisWeek, { n: planServings })
      : recipe.servings
        ? fmt(d.recipe.servingsCount, { n: recipe.servings })
        : null,
    recipe.prep_minutes ? fmt(d.recipe.prepMin, { n: recipe.prep_minutes }) : null,
    recipe.cook_minutes ? fmt(d.recipe.cookMin, { n: recipe.cook_minutes }) : null,
  ].filter(Boolean);

  const galleryPaths =
    images.length > 0
      ? images.map((img) => img.storage_path)
      : recipe.cover_image_path
        ? [recipe.cover_image_path]
        : [];
  const heroPath = recipe.cover_image_path ?? galleryPaths[0] ?? null;
  const restPaths = galleryPaths.filter((p) => p !== heroPath);
  // url/reel captures carry the original link; photo/paste/PDF are null.
  const sourceUrl = sources.find((s) => s.url)?.url ?? null;
  const hasSource = galleryPaths.length > 0 || sourceUrl !== null;

  const deleteRecipe = () => {
    confirmDestructive({
      title: d.recipe.deleteRecipeTitle,
      message: fmt(d.recipe.deleteRecipeBody, { title: recipe.title }),
      confirmLabel: d.common.delete,
      cancelLabel: d.common.cancel,
      onConfirm: () => {
        void (async () => {
          // Best-effort storage cleanup; the row delete is what matters.
          // A version shares its original's media: never remove those files.
          const paths = recipe.variant_of
            ? []
            : Array.from(new Set([heroPath, ...galleryPaths].filter((p): p is string => p !== null)));
          if (paths.length > 0) {
            await supabase.storage.from('recipe-media').remove(paths);
          }
          const { error } = await supabase.from('recipes').delete().eq('id', recipe.id);
          if (error) {
            notify(d.recipe.deleteRecipeFailTitle, d.recipe.tryAgain);
            return;
          }
          invalidateLists('library', 'plan', 'groceries');
          backOr('/(tabs)/library');
        })();
      },
    });
  };
  // Share the recipe as it reads on screen (active translation), at its own
  // base yield: plan scaling and unit toggles are personal, not the recipe.
  const onShare = () => {
    void shareRecipe(
      {
        id: recipe.id,
        title: displayTitle,
        meta: [
          recipe.servings ? fmt(d.recipe.servingsCount, { n: recipe.servings }) : null,
          recipe.prep_minutes ? fmt(d.recipe.prepMin, { n: recipe.prep_minutes }) : null,
          recipe.cook_minutes ? fmt(d.recipe.cookMin, { n: recipe.cook_minutes }) : null,
        ].filter((p): p is string => p !== null),
        ingredients: localized.ingredients,
        steps: localized.steps,
        tips: localized.tips,
      },
      {
        ingredients: d.recipe.ingredients,
        steps: d.recipe.steps,
        tips: d.recipe.tips,
        openInMealy: d.recipe.openInMealy,
      },
      d.recipe.recipeCopied
    );
  };
  const showPinnedBar = pinnedVisible;
  // Which ingredients each step names (display language, display amounts).
  const stepMap = mapStepIngredients(displaySteps, viewIngredients);
  // Technique chips per step: this recipe's own tags, else its original's
  // (a My version not tagged yet shares the original's steps).
  const stepTechniques = (() => {
    const articles = articlesQuery.data ?? [];
    const links = techniqueLinksQuery.data ?? [];
    if (articles.length === 0 || links.length === 0) return new Map<number, Article[]>();
    const own = techniquesByStep([recipe.id], articles, links);
    return own.size > 0 || !recipe.variant_of ? own : techniquesByStep([recipe.variant_of], articles, links);
  })();
  const openArticle = (articleId: string) => router.push(`/article/${articleId}`);
  const canMakeArticle = !isNew && canSwitchToArticle(sources, recipe.variant_of);
  const showTipNudge =
    canMakeArticle && keptIds !== null && !keptIds.includes(recipe.id) && looksLikeTip(recipe, sources);
  const openSwitch = () => {
    setSwitchError(null);
    setSwitchPlanned(false);
    setSwitchOpen(true);
    void isRecipePlanned(recipe.id).then(setSwitchPlanned);
  };
  const confirmSwitch = async (keep: boolean) => {
    if (switchBusy) return;
    setSwitchBusy(true);
    setSwitchError(null);
    const result = await convertRecipeToArticle(recipe.id);
    setSwitchBusy(false);
    if ('error' in result) {
      setSwitchError(result.error);
      return;
    }
    // Refetch first so the article page has the new article to show.
    await queryClient.invalidateQueries({ queryKey: articleKeys.all(householdId) });
    setSwitchOpen(false);
    router.replace({
      pathname: '/article/[id]',
      params: { id: result.id, switchedFrom: recipe.id, switchedKind: 'recipe', keep: keep ? '1' : '0' },
    });
  };
  const canCook = !isNew && !assignTarget && displaySteps.length > 0;
  const actionBottom = (Platform.OS === 'ios' ? insets.bottom : insets.bottom) + 16;
  // While a list is in edit mode the floating action covers the editor's own
  // Add/Save controls — and "add to this week" is the wrong verb mid-edit.
  const editingLists = ingredientsDraft !== null || stepsDraft !== null || tipsDraft !== null;

  return (
    <RecipeSheet onDismiss={dismiss}>
      <ImageLightbox
        visible={viewer !== null}
        paths={viewer?.paths ?? []}
        initialIndex={viewer?.index ?? 0}
        onClose={() => setViewer(null)}
        onDelete={viewer?.deletable ? deleteSourceImage : undefined}
      />
      <View
        style={{ flex: 1 }}
        onLayout={(e) => setSheetHeight(e.nativeEvent.layout.height)}
      >
        <ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 140 }}
        >
          <Hero
            path={heroPath}
            saved={savedToFolder}
            onBookmark={onBookmark}
            focal={recipe.cover_focal}
            onEdit={() => setCoverMenuOpen(true)}
            onAi={isNew ? undefined : () => setAiOpen(true)}
            onShare={isNew ? undefined : onShare}
            language={
              showLanguage
                ? { translated: !!contentTranslation, name: activeLangName, onPress: () => setLanguageOpen(true) }
                : null
            }
            onPress={
              heroPath
                ? // The cover enlarges alone; the Original source gallery below
                  // is where multi-image paging lives.
                  () => setViewer({ paths: [heroPath], index: 0 })
                : undefined
            }
          />

          <View style={{ padding: screenPadding, gap: 14 }}>
            {titleDraft !== null ? (
              <View style={{ gap: 12 }}>
                <Field value={titleDraft} onChangeText={setTitleDraft} accessibilityLabel={d.recipe.editTitleA11y} />
                <DuplicateTitleHint
                  householdId={householdId}
                  title={titleDraft}
                  excludeId={recipe.variant_of ?? recipe.id}
                  onOpen={(otherId) => router.push({ pathname: '/recipe/[id]', params: { id: otherId } })}
                />
                <Button
                  label={d.common.save}
                  onPress={() =>
                    void saveRecipe({ title: titleDraft.trim() || recipe.title }).then(() => setTitleDraft(null))
                  }
                />
                <Button label={d.common.cancel} kind="secondary" onPress={() => setTitleDraft(null)} />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text
                  style={{
                    flex: 1,
                    color: colors.text,
                    fontSize: fontSize.heroTitle,
                    lineHeight: Math.round(fontSize.heroTitle * 1.15),
                    letterSpacing: -0.3,
                    fontFamily: fonts.display,
                  }}
                >
                  {displayTitle}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={d.recipe.editTitleA11y}
                  onPress={() => setTitleDraft(recipe.title)}
                  hitSlop={8}
                  style={({ pressed }) => ({
                    width: minTapTarget - 8,
                    height: minTapTarget - 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: (minTapTarget - 8) / 2,
                    backgroundColor: pressed ? colors.cardPressed : 'transparent',
                  })}
                >
                  <Ionicons name="create-outline" size={20} color={colors.textMuted} />
                </Pressable>
              </View>
            )}

            {(family?.lowFodmapId || family?.customId) && titleDraft === null ? (
              <View style={{ gap: 8 }}>
                <VersionToggle
                  active={recipe.variant_kind ?? 'original'}
                  available={[
                    'original',
                    ...(family.lowFodmapId ? (['low_fodmap'] as const) : []),
                    ...(family.customId ? (['custom'] as const) : []),
                  ]}
                  onSelect={switchVersion}
                  onActivePress={(which) => {
                    if (which === 'custom') setManageOpen(true);
                  }}
                />
                {recipe.variant_kind === 'custom' && recipe.variant_note ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text
                      numberOfLines={1}
                      style={{ flex: 1, color: colors.textMuted, fontSize: fontSize.meta, fontFamily: fonts.uiMedium }}
                    >
                      {recipe.variant_note}
                    </Text>
                    <LinkButton
                      label={d.assist.changeAgainShort}
                      onPress={() => openEditChat()}
                      style={{ minHeight: 36 }}
                      textStyle={{ fontSize: fontSize.meta }}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}

            {planFor ? (
              <Text style={{ color: colors.textMuted, fontFamily: fonts.uiSemi, fontSize: fontSize.meta }}>{planFor}</Text>
            ) : null}
            {sharePortions && planShareName ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[false, true].map((share) => {
                  const selected = shareOnly === share;
                  const label = share
                    ? fmt(d.weekPage.shareN, { name: planShareName, n: sharePortions })
                    : fmt(d.weekPage.wholeDishN, {
                        n: livePlanServings ?? (planServingsParam ? parseInt(planServingsParam, 10) : 0),
                      });
                  return (
                    <Pressable
                      key={String(share)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setShareOnly(share)}
                      style={({ pressed }) => ({
                        minHeight: 36,
                        paddingHorizontal: 14,
                        borderRadius: 999,
                        justifyContent: 'center',
                        borderWidth: 1,
                        borderColor: selected ? colors.text : colors.border,
                        backgroundColor: selected ? colors.text : pressed ? colors.cardPressed : 'transparent',
                      })}
                    >
                      <Text style={{ color: selected ? colors.bg : colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.small }}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {/* Byline-style meta */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={fmt(d.recipe.recipeTypeA11y, {
                  type: category ? CATEGORY_LABELS[category] : d.recipe.typeUnset,
                })}
                onPress={editCategory}
                hitSlop={8}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                {category ? <CategoryDot category={category} /> : null}
                <Muted>{category ? CATEGORY_LABELS[category] : d.recipe.typeUnknown}</Muted>
                <Ionicons name="chevron-down" size={12} color={colors.textMuted} />
              </Pressable>
              <Muted>·</Muted>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={d.recipe.mealTypeA11y}
                onPress={editMealType}
                hitSlop={8}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 2,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Muted>
                  {recipe.meal_type === 'breakfast'
                    ? d.recipe.mealBreakfast
                    : recipe.meal_type === 'dessert'
                      ? d.recipe.mealDessert
                      : recipe.meal_type === 'side'
                        ? d.recipe.mealSide
                        : d.recipe.mealMain}
                </Muted>
                <Ionicons name="chevron-down" size={12} color={colors.textMuted} />
              </Pressable>
              {metaParts.length > 0 ? <Muted>·</Muted> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={d.recipe.editServingsTimesA11y}
                onPress={() => {
                  setDetails({
                    servings: recipe.servings?.toString() ?? '',
                    prep: recipe.prep_minutes?.toString() ?? '',
                    cook: recipe.cook_minutes?.toString() ?? '',
                  });
                  setDetailsOpen(true);
                }}
              >
                {metaParts.length > 0 ? (
                  <Muted>{metaParts.join(' · ')}</Muted>
                ) : (
                  <Muted>{d.recipe.addServingsTime}</Muted>
                )}
              </Pressable>
              {recipe.needs_review ? (
                <Text style={{ color: colors.saffron, fontSize: fontSize.meta, fontFamily: fonts.uiSemi }}>
                  {d.recipe.needsReview}
                </Text>
              ) : null}
              {showTranslating ? (
                <Text style={{ color: colors.textMuted, fontSize: fontSize.meta, fontFamily: fonts.uiSemi }}>
                  {d.recipe.translating}
                </Text>
              ) : null}
            </View>

            {showTipNudge ? (
              <TipNudge
                onMakeArticle={openSwitch}
                onKeep={() => {
                  setKeptIds((ids) => [recipe.id, ...(ids ?? [])]);
                  void keepAsRecipe(recipe.id);
                }}
              />
            ) : null}

            {!isNew ? (
              <RatingRow rating={familyRating.rating} history={cookHistory} onPress={() => setRatingOpen(true)} />
            ) : null}
            {familyRating.note ? (
              <NotesCard
                note={familyRating.note}
                byName={null}
                at={familyRating.at}
                onEdit={() => setRatingOpen(true)}
              />
            ) : null}
            {/* Not after "Done cooking" (every step done): nothing left to resume. */}
            {progress.started && canCook && !cookOpen && progress.done.size < displaySteps.length ? (
              <ResumeCard
                step={currentStep(progress.done, displaySteps.length)}
                totalSteps={displaySteps.length}
                ready={progress.ticked.size}
                ingredientCount={recipe.ingredients.length}
                onContinue={() => {
                  setCookStart(currentStep(progress.done, displaySteps.length));
                  setCookOpen(true);
                }}
                onStartOver={progress.reset}
              />
            ) : null}

            {recipe.needs_review ? (
              <Button label={d.recipe.markReviewed} kind="secondary" onPress={() => void markReviewed()} />
            ) : null}

            {sources.length > 0 ? (
              <LinkButton
                label={reExtracting ? d.recipe.reExtracting : d.recipe.reExtractFromSource}
                onPress={() => void runReExtract()}
              />
            ) : null}
            {canMakeArticle ? <LinkButton label={d.switchKind.turnIntoArticle} onPress={openSwitch} /> : null}

            <Hairline />

            <View style={{ gap: 18 }}>
              {hasSource ? (
                <View style={{ gap: 12 }}>
                  <Title>{d.recipe.originalSource}</Title>
                  {sourceUrl ? <SourceLink url={sourceUrl} /> : null}
                  {restPaths.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 12 }}
                    >
                      {restPaths.map((path) => (
                        <GalleryImage
                          key={path}
                          path={path}
                          // heroPath may not be galleryPaths[0] (cover_image_path wins), so
                          // look up this image's real position for the lightbox.
                          onPress={() =>
                            setViewer({
                              paths: galleryPaths,
                              index: galleryPaths.indexOf(path),
                              deletable: true,
                            })
                          }
                        />
                      ))}
                    </ScrollView>
                  ) : null}
                </View>
              ) : null}

              <SectionTitle
                title={d.recipe.ingredients}
                editing={ingredientsDraft !== null}
                onToggle={() =>
                  setIngredientsDraft(
                    ingredientsDraft === null ? recipe.ingredients.map((i) => ({ ...i })) : null
                  )
                }
                extra={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={d.recipe.convertUnitsA11y}
                    onPress={pickUnitSystem}
                    hitSlop={8}
                    style={({ pressed }) => ({
                      width: minTapTarget - 8,
                      height: minTapTarget - 8,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: (minTapTarget - 8) / 2,
                      backgroundColor: pressed ? colors.cardPressed : 'transparent',
                    })}
                  >
                    <Ionicons
                      name="swap-horizontal"
                      size={20}
                      color={unitSystem === 'original' ? colors.textMuted : colors.text}
                    />
                  </Pressable>
                }
              />

              {/* Phase 1: quick scale (display only) + cross-off progress. */}
              {ingredientsDraft === null && recipe.ingredients.length > 0 ? (
                <View style={{ gap: 8 }}>
                  {recipe.servings ? (
                    <ScaleSwitch
                      factor={scalePick}
                      // With a planned meal, ×1 means "as written" and the
                      // "For N" segment (the meal's people) is the default.
                      onPick={(f) => setScalePick(f === 1 && planServings == null ? null : f)}
                      onOther={() => setScaleSheetOpen(true)}
                      planPeople={planFactor ? planServings : null}
                      onPickPlan={() => setScalePick(null)}
                    />
                  ) : null}
                  {pickedScale && recipe.servings ? (
                    <ScaleBanner
                      factor={pickedScale}
                      baseServings={recipe.servings}
                      onReset={() => setScalePick(null)}
                      onSaveDefault={() => void saveScaleAsDefault()}
                    />
                  ) : null}
                  {progress.ticked.size > 0 ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Muted>
                        {fmt(d.cooking.readyCount, { n: progress.ticked.size, total: recipe.ingredients.length })}
                      </Muted>
                      <Muted>·</Muted>
                      <LinkButton
                        label={d.cooking.resetProgress}
                        onPress={progress.reset}
                        style={{ minHeight: 36 }}
                        textStyle={{ fontSize: fontSize.meta }}
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* FODMAP summary per FODMAP-mode person (spec §4) */}
              {fodmap && fodmapPersons.length > 0 && fodmap.hasWarnings ? (
                <View style={{ gap: 6 }}>
                  {fodmapPersons.map((personName) => {
                    const high = fodmap.flags.filter((f) => f.tier === 'high').map((f) => f.name);
                    const check = fodmap.flags.filter((f) => f.tier === 'check').map((f) => f.name);
                    const moderate = fodmap.flags
                      .filter((f) => f.tier === 'moderate')
                      .map((f) => f.name);
                    const partsList = [
                      high.length > 0
                        ? fmt(d.recipe.highFor, { name: personName, items: high.join(', ') })
                        : null,
                      moderate.length > 0
                        ? fmt(d.recipe.moderateList, { items: moderate.join(', ') })
                        : null,
                      check.length > 0
                        ? fmt(d.recipe.checkList, { items: check.join(', ') })
                        : null,
                    ].filter(Boolean);
                    return partsList.length > 0 ? (
                      <Body key={personName} style={{ fontSize: fontSize.small }}>
                        {partsList.join(' · ')}
                      </Body>
                    ) : null;
                  })}
                  {[
                    ...new Map(
                      fodmap.flags
                        .filter(
                          (f) => (f.tier === 'high' || f.tier === 'moderate') && f.swaps.length > 0
                        )
                        .map((f) => [f.name, f])
                    ).values(),
                  ].map((flag) => (
                    <Muted key={`swap-${flag.name}`}>
                      {fmt(d.recipe.swapLine, {
                        name: flag.name,
                        swaps: flag.swaps.join(` ${d.common.or} `),
                      })}
                    </Muted>
                  ))}
                  {fodmap.stacking.map((warning) => (
                    <Muted key={warning.group}>
                      {fmt(d.recipe.stackingWarning, {
                        ingredients: warning.ingredients.join(' + '),
                        group: warning.group,
                      })}
                    </Muted>
                  ))}
                  <Muted style={{ fontStyle: 'italic' }}>{d.recipe.fodmapDisclaimer}</Muted>
                </View>
              ) : null}

              {ingredientsDraft !== null ? (
                <View style={{ gap: 10 }}>
                  {ingredientsDraft.map((ing, i) => (
                    <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Field
                        value={ing.quantity?.toString() ?? ''}
                        onChangeText={(v) => {
                          const n = parseFloat(v.replace(',', '.'));
                          setIngredientsDraft(
                            updateItem(ingredientsDraft, i, {
                              ...ing,
                              quantity: Number.isFinite(n) ? n : null,
                            })
                          );
                        }}
                        keyboardType="decimal-pad"
                        placeholder={d.recipe.qtyPlaceholder}
                        style={{ width: 64 }}
                      />
                      <Field
                        value={ing.unit ?? ''}
                        onChangeText={(v) =>
                          setIngredientsDraft(updateItem(ingredientsDraft, i, { ...ing, unit: v || null }))
                        }
                        placeholder={d.recipe.unitPlaceholder}
                        style={{ width: 64 }}
                      />
                      <View style={{ flex: 1 }}>
                        <Field
                          value={ing.name}
                          onChangeText={(v) =>
                            setIngredientsDraft(updateItem(ingredientsDraft, i, { ...ing, name: v }))
                          }
                          placeholder={d.recipe.ingredientPlaceholder}
                        />
                      </View>
                      <EditRowControls
                        index={i}
                        count={ingredientsDraft.length}
                        onMove={(from, to) => setIngredientsDraft(moveItem(ingredientsDraft, from, to))}
                        onRemove={(idx) => setIngredientsDraft(removeItem(ingredientsDraft, idx))}
                      />
                    </View>
                  ))}
                  <Button
                    label={d.recipe.addIngredient}
                    kind="secondary"
                    onPress={() =>
                      setIngredientsDraft([
                        ...ingredientsDraft,
                        { raw: '', quantity: null, unit: null, name: '', group: null, fodmap: null },
                      ])
                    }
                  />
                  <Button
                    label={d.recipe.saveIngredients}
                    onPress={() =>
                      void saveRecipe({
                        ingredients: ingredientsDraft
                          .filter((ing) => ing.name.trim())
                          .map((ing) => ({ ...ing, raw: ing.raw || ing.name.trim(), name: ing.name.trim() })),
                      }).then(() => setIngredientsDraft(null))
                    }
                  />
                </View>
              ) : (
                <View>
                  {viewIngredients.map((ing, i) => {
                    // Flags/matches are keyed on the ORIGINAL raw line; the
                    // fidelity guard guarantees index alignment with the
                    // translated display line.
                    const orig = recipe.ingredients[i] ?? ing;
                    const rawKey = orig.raw || orig.name;
                    const flag = flagByRaw.get(rawKey);
                    const canonical = matches.get(rawKey) ?? null;
                    const isExpanded = expandedRaw === rawKey;
                    const ticked = progress.ticked.has(i);
                    return (
                      <View key={`${rawKey}-${i}`}>
                        {i > 0 ? <Hairline /> : null}
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: ticked }}
                          accessibilityLabel={fmt(d.recipe.tickA11y, { name: ing.name })}
                          onPress={() => progress.toggleIngredient(i)}
                          hitSlop={4}
                          style={({ pressed }) => ({
                            width: 40,
                            minHeight: 44,
                            justifyContent: 'center',
                            opacity: pressed ? 0.6 : 1,
                          })}
                        >
                          <Tick on={ticked} />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={fmt(d.recipe.ingredientDetailsA11y, { name: ing.name })}
                          accessibilityState={{ expanded: isExpanded }}
                          onPress={() => setExpandedRaw(isExpanded ? null : rawKey)}
                          style={({ pressed }) => ({
                            flex: 1,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 10,
                            opacity: ticked ? 0.45 : 1,
                            backgroundColor: pressed ? colors.cardPressed : 'transparent',
                          })}
                        >
                          <View style={{ flex: 1 }}>
                            <IngredientRow
                              ingredient={ing}
                              marker={versionDiff?.ingredients[i] ?? null}
                              estimated={estimatedIdx.has(i)}
                              struck={ticked}
                            />
                          </View>
                          {fodmapPersons.length > 0 && flag ? <TierDot tier={flag.tier} /> : null}
                        </Pressable>
                        </View>
                        {isExpanded ? (
                          <View style={{ paddingBottom: 10, gap: 4 }}>
                            <Muted>
                              {canonical
                                ? fmt(d.recipe.matchedTo, { name: canonical.name_fr })
                                : d.recipe.notMatched}
                            </Muted>
                            {fodmapPersons.length > 0 && flag ? (
                              <Muted>
                                {fmt(d.recipe.fodmapTierLine, {
                                  tier: tierWord(d, flag.tier),
                                  explanation: flag.explanation,
                                })}
                              </Muted>
                            ) : null}
                            <LinkButton
                              label={d.recipe.correctMatch}
                              onPress={() => setFixRaw(rawKey)}
                              style={{ minHeight: 36 }}
                              textStyle={{ fontSize: fontSize.small }}
                            />
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                  {recipe.ingredients.length === 0 ? <Muted>{d.recipe.noIngredients}</Muted> : null}
                </View>
              )}
            </View>
          </View>

          {/* Steps live in their own content-level container so onLayout gives
              the exact scroll offset for the pinned-ingredients bar (v3.2). */}
          <View
            onLayout={(e) => setStepsY(e.nativeEvent.layout.y)}
            style={{ paddingHorizontal: screenPadding, gap: 18 }}
          >
            <SectionTitle
              title={d.recipe.steps}
              editing={stepsDraft !== null}
              onToggle={() => setStepsDraft(stepsDraft === null ? [...recipe.steps] : null)}
            />
            {stepsDraft !== null ? (
              <View style={{ gap: 10 }}>
                {stepsDraft.map((step, i) => (
                  <View key={i} style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Eyebrow>{fmt(d.recipe.stepN, { n: i + 1 })}</Eyebrow>
                      <EditRowControls
                        index={i}
                        count={stepsDraft.length}
                        onMove={(from, to) => setStepsDraft(moveItem(stepsDraft, from, to))}
                        onRemove={(idx) => setStepsDraft(removeItem(stepsDraft, idx))}
                      />
                    </View>
                    <Field
                      value={step}
                      onChangeText={(v) => setStepsDraft(updateItem(stepsDraft, i, v))}
                      multiline
                      accessibilityLabel={fmt(d.recipe.stepN, { n: i + 1 })}
                    />
                  </View>
                ))}
                <Button label={d.recipe.addStep} kind="secondary" onPress={() => setStepsDraft([...stepsDraft, ''])} />
                <Button
                  label={d.recipe.saveSteps}
                  onPress={() =>
                    void saveRecipe({ steps: stepsDraft.map((s) => s.trim()).filter(Boolean) }).then(() =>
                      setStepsDraft(null)
                    )
                  }
                />
              </View>
            ) : (
              <View style={{ gap: 20 }}>
                {displaySteps.map((step, i) => {
                  const stepDone = progress.done.has(i);
                  // "You are here": the first step not done, once cooking started.
                  const here = progress.done.size > 0 && i === currentStep(progress.done, displaySteps.length) && !stepDone;
                  return (
                    <Pressable
                      key={i}
                      accessibilityRole="text"
                      onPress={() => {
                        if (panelOpen) togglePanel(false);
                      }}
                      style={{
                        gap: 6,
                        ...(here
                          ? { backgroundColor: dark ? '#3A1F1A' : '#FBEDEA', borderRadius: 14, padding: 12, marginHorizontal: -12 }
                          : {}),
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: stepDone }}
                          accessibilityLabel={fmt(stepDone ? d.cooking.stepUndoA11y : d.cooking.stepDoneA11y, { n: i + 1 })}
                          onPress={() => progress.toggleStep(i)}
                          hitSlop={10}
                          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                        >
                          <Tick on={stepDone} size={22} />
                        </Pressable>
                        <Eyebrow style={here ? { color: colors.accent } : undefined}>
                          {here
                            ? `${fmt(d.recipe.stepN, { n: i + 1 })} · ${d.cooking.youAreHere}`
                            : versionDiff?.steps[i]
                              ? fmt(d.assist.stepChanged, { n: i + 1 })
                              : fmt(d.recipe.stepN, { n: i + 1 })}
                        </Eyebrow>
                      </View>
                      <StepText
                        text={step}
                        ctx={{ recipeTitle: displayTitle, recipeId: recipe.id, step: i + 1 }}
                        style={stepDone ? { color: colors.textMuted, textDecorationLine: 'line-through' } : undefined}
                      />
                      <StepUses
                        indexes={stepMap.byStep[i] ?? []}
                        ingredients={viewIngredients}
                        onPress={setChipIdx}
                      />
                      <StepTechniques
                        articles={stepTechniques.get(i) ?? []}
                        onOpen={(article) => openArticle(article.id)}
                      />
                    </Pressable>
                  );
                })}
                {displaySteps.length === 0 ? <Muted>{d.recipe.noSteps}</Muted> : null}
              </View>
            )}
          </View>

          {/* Tips ("Consejos", 0047): the source's own tips, after the steps.
              Hidden when there are none, apart from a small "Add a tip" link. */}
          {tipsDraft !== null || localized.tips.length > 0 ? (
            <View style={{ paddingHorizontal: screenPadding, paddingTop: 32, gap: 16 }}>
              <Hairline />
              <SectionTitle
                title={d.recipe.tips}
                editing={tipsDraft !== null}
                onToggle={() => setTipsDraft(tipsDraft === null ? [...(recipe.tips ?? [])] : null)}
              />
              {tipsDraft !== null ? (
                <View style={{ gap: 10 }}>
                  {tipsDraft.map((tip, i) => (
                    <View key={i} style={{ gap: 4 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Eyebrow>{fmt(d.recipe.tipN, { n: i + 1 })}</Eyebrow>
                        <EditRowControls
                          index={i}
                          count={tipsDraft.length}
                          onMove={(from, to) => setTipsDraft(moveItem(tipsDraft, from, to))}
                          onRemove={(idx) => setTipsDraft(removeItem(tipsDraft, idx))}
                        />
                      </View>
                      <Field
                        value={tip}
                        onChangeText={(v) => setTipsDraft(updateItem(tipsDraft, i, v))}
                        multiline
                        accessibilityLabel={fmt(d.recipe.tipN, { n: i + 1 })}
                      />
                    </View>
                  ))}
                  <Button label={d.recipe.addTip} kind="secondary" onPress={() => setTipsDraft([...tipsDraft, ''])} />
                  <Button
                    label={d.recipe.saveTips}
                    onPress={() =>
                      void saveRecipe({ tips: tipsDraft.map((t) => t.trim()).filter(Boolean) }).then(() =>
                        setTipsDraft(null)
                      )
                    }
                  />
                </View>
              ) : (
                <View style={{ gap: 14 }}>
                  {localized.tips.map((tip, i) => (
                    <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
                      <Ionicons
                        name="bulb-outline"
                        size={18}
                        color={colors.saffron}
                        style={{ marginTop: 3 }}
                        accessible={false}
                      />
                      <Text
                        style={{
                          flex: 1,
                          color: colors.text,
                          fontSize: fontSize.cardTitle,
                          lineHeight: 25,
                          fontFamily: fonts.ui,
                        }}
                      >
                        {convertStepText(tip, unitSystem)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          ) : !isNew && !editingLists ? (
            <View style={{ paddingHorizontal: screenPadding, paddingTop: 24 }}>
              <LinkButton label={`+ ${d.recipe.addTip}`} onPress={() => setTipsDraft([''])} />
            </View>
          ) : null}

          <View style={{ paddingHorizontal: screenPadding, paddingTop: 32 }}>
            <Button label={d.recipe.deleteRecipe} kind="danger" onPress={deleteRecipe} />
          </View>
        </ScrollView>

        {/* Sticky ingredient strip while reading steps: amounts at a glance,
            "All" drops down the full grid. Replaces the thin v3.2 bar. */}
        {showPinnedBar ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 15 }}>
            <IngredientStrip
              ingredients={viewIngredients}
              open={panelOpen}
              onToggleAll={() => togglePanel(!panelOpen)}
              onPress={setChipIdx}
            />
            {panelOpen ? (
              <Animated.View
                style={{
                  maxHeight: Math.max(sheetHeight * 0.8, 320),
                  backgroundColor: colors.bg,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: colors.border,
                  borderBottomLeftRadius: 20,
                  borderBottomRightRadius: 20,
                  ...Platform.select({
                    ios: {
                      shadowColor: '#000000',
                      shadowOpacity: 0.16,
                      shadowRadius: 20,
                      shadowOffset: { width: 0, height: 8 },
                    },
                    android: { elevation: 10 },
                    web: { boxShadow: '0 10px 30px rgba(0, 0, 0, 0.18)' } as object,
                    default: {},
                  }),
                  opacity: panelProgress,
                  transform: [
                    {
                      translateY: panelProgress.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }),
                    },
                  ],
                }}
              >
                <ScrollView
                  contentContainerStyle={{
                    paddingHorizontal: screenPadding - 4,
                    paddingTop: 12,
                    paddingBottom: 20,
                    gap: 10,
                  }}
                >
                  <Text style={{ color: colors.text, fontSize: fontSize.dayName, fontFamily: fonts.display }}>
                    {d.recipe.allIngredients}
                  </Text>
                  <AllIngredientsGrid
                    ingredients={viewIngredients}
                    firstStep={stepMap.firstStep}
                    onPress={setChipIdx}
                  />
                </ScrollView>
              </Animated.View>
            ) : null}
          </View>
        ) : null}

        {/* Running kitchen timers float just above the dock. Kept out of the
            dock itself so its drop shadow doesn't wrap the pills. */}
        {editingLists || assignTarget || isNew ? null : (
          <TimerTray
            style={{
              position: 'absolute',
              left: screenPadding,
              right: screenPadding,
              bottom: actionBottom + controlHeight + 12,
            }}
          />
        )}

        {/* v3.2: primary action floats inside the sheet, above its bottom edge */}
        {editingLists ? null : (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            left: screenPadding,
            right: screenPadding,
            bottom: actionBottom,
            ...Platform.select({
              ios: {
                shadowColor: '#000000',
                shadowOpacity: 0.12,
                shadowRadius: 16,
                shadowOffset: { width: 0, height: 4 },
              },
              android: { elevation: 8 },
              web: { boxShadow: '0 4px 16px rgba(0, 0, 0, 0.12)' } as object,
              default: {},
            }),
          }}
        >
          {assignTarget ? (
            <Button
              label={fmt(d.recipe.addToSlot, {
                day: d.common.days[assignTarget.day],
                slot: assignTarget.slot === 'lunch' ? d.common.lunch : d.common.dinner,
              })}
              onPress={() => void finishAssign()}
              loading={busyAssign}
            />
          ) : isNew ? (
            <Button label={d.common.done} onPress={finishManual} />
          ) : canCook ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (panelOpen) togglePanel(false);
                  setCookStart(progress.started ? currentStep(progress.done, displaySteps.length) : 0);
                  setCookOpen(true);
                }}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: controlHeight,
                  borderRadius: radius.control,
                  backgroundColor: colors.text,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Ionicons name="play" size={16} color={colors.bg} />
                <Text style={{ color: colors.bg, fontSize: fontSize.base, fontFamily: fonts.uiSemi }}>
                  {d.recipe.startCooking}
                </Text>
              </Pressable>
              <Button
                label={inThisWeek ? d.recipe.addAgainShort : d.recipe.addToWeekShort}
                onPress={() => setSheetOpen(true)}
                style={{ flex: 1, paddingHorizontal: 12 }}
              />
            </View>
          ) : (
            <Button
              label={inThisWeek ? d.recipe.addAgainThisWeek : d.recipe.addToPlan}
              onPress={() => setSheetOpen(true)}
            />
          )}
        </View>
        )}
      </View>

      <CookMode
        visible={cookOpen}
        onClose={() => setCookOpen(false)}
        title={displayTitle}
        steps={displaySteps}
        ingredients={viewIngredients}
        map={stepMap}
        servingsLabel={(metaParts[0] as string | undefined) ?? null}
        recipeId={recipe.id}
        startIndex={cookStart}
        ticked={progress.ticked}
        onToggleIngredient={progress.toggleIngredient}
        onReachStep={progress.reachStep}
        onFinish={() => progress.reachStep(displaySteps.length)}
        techniques={stepTechniques}
      />

      {recipe.servings ? (
        <ScaleSheet
          visible={scaleSheetOpen}
          title={displayTitle}
          baseServings={recipe.servings}
          initial={pickedScale ? Math.max(1, Math.round(recipe.servings * pickedScale)) : recipe.servings}
          presets={scalePresets([2, householdEaters ?? 0, (householdEaters ?? 0) + 2, recipe.servings])}
          onClose={() => setScaleSheetOpen(false)}
          onApply={(n) => {
            setScaleSheetOpen(false);
            // The saved yield means "as written" (×1); with a planned meal
            // that must stay explicit, or the plan's people would come back.
            setScalePick(n === recipe.servings ? (planServings != null ? 1 : null) : n / (recipe.servings ?? n));
          }}
        />
      ) : null}

      <RatingSheet
        visible={ratingOpen}
        title={displayTitle}
        rating={familyRating.rating}
        note={familyRating.note ?? ''}
        history={cookHistory}
        onClose={() => setRatingOpen(false)}
        onSave={saveRating}
      />

      {(() => {
        const chip = chipIdx !== null ? viewIngredients[chipIdx] : undefined;
        const orig = chipIdx !== null ? recipe.ingredients[chipIdx] : undefined;
        const flag = orig ? flagByRaw.get(orig.raw || orig.name) : undefined;
        const first = chipIdx !== null ? stepMap.firstStep[chipIdx] : null;
        return (
          <WeekSheet
            visible={chip !== undefined}
            onClose={() => setChipIdx(null)}
            title={chip?.name ?? ''}
            headerRight={
              chip && amountLabel(chip) ? (
                <Text
                  style={{ color: colors.text, fontSize: fontSize.dayName, fontFamily: fonts.uiSemi, fontVariant: ['tabular-nums'] }}
                >
                  {amountLabel(chip)}
                </Text>
              ) : undefined
            }
          >
            {chip ? (
              <View style={{ gap: 6, paddingBottom: 8 }}>
                {chip.raw && chip.raw !== chip.name ? <Muted>{chip.raw}</Muted> : null}
                <Muted>
                  {first !== null && first !== undefined
                    ? fmt(d.recipe.usedInStep, { n: first + 1 })
                    : d.recipe.notInSteps}
                </Muted>
                {fodmapPersons.length > 0 && flag ? (
                  <Muted>
                    {fmt(d.recipe.fodmapTierLine, { tier: tierWord(d, flag.tier), explanation: flag.explanation })}
                  </Muted>
                ) : null}
              </View>
            ) : null}
          </WeekSheet>
        );
      })()}

      <AddToWeekSheet
        visible={sheetOpen}
        recipeId={recipe.id}
        recipeTitle={displayTitle}
        onClose={() => setSheetOpen(false)}
        onAdded={() => void load()}
      />

      <SaveSheet
        visible={saveOpen}
        recipeId={recipe.id}
        recipeTitle={displayTitle}
        householdId={householdId}
        userId={userId}
        onClose={() => setSaveOpen(false)}
        onAddToWeek={() => {
          setSaveOpen(false);
          setSheetOpen(true);
        }}
        onChanged={() => {
          // Library's bookmark fills key off folder membership too.
          invalidateLists('library');
          void load();
        }}
      />

      <BottomSheetModal
        visible={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        scrimColor="rgba(0,0,0,0.45)"
        cardStyle={{ backgroundColor: colors.bg, padding: screenPadding, paddingBottom: insets.bottom + 16, gap: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16 }}
      >
          <Eyebrow>{d.recipe.servings}</Eyebrow>
          <Field
            value={details.servings}
            onChangeText={(v) => setDetails({ ...details, servings: v })}
            keyboardType="number-pad"
            accessibilityLabel={d.recipe.servings}
          />
          <Eyebrow>{d.recipe.prepMinLabel}</Eyebrow>
          <Field
            value={details.prep}
            onChangeText={(v) => setDetails({ ...details, prep: v })}
            keyboardType="number-pad"
            accessibilityLabel={d.recipe.prepMinLabel}
          />
          <Eyebrow>{d.recipe.cookMinLabel}</Eyebrow>
          <Field
            value={details.cook}
            onChangeText={(v) => setDetails({ ...details, cook: v })}
            keyboardType="number-pad"
            accessibilityLabel={d.recipe.cookMinLabel}
          />
          <Button label={d.common.save} onPress={() => void saveDetails()} />
          <Button label={d.common.cancel} kind="secondary" onPress={() => setDetailsOpen(false)} />
      </BottomSheetModal>

      <BottomSheetModal
        visible={coverMenuOpen}
        onClose={() => setCoverMenuOpen(false)}
        scrimColor="rgba(0,0,0,0.45)"
        cardStyle={{ backgroundColor: colors.bg, padding: screenPadding, paddingBottom: insets.bottom + 16, gap: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16 }}
      >
          <Eyebrow>{d.recipe.coverImage}</Eyebrow>
          {heroPath ? (
            <Button
              label={d.recipe.reposition}
              kind="secondary"
              onPress={() => {
                setCoverMenuOpen(false);
                setRepositionOpen(true);
              }}
            />
          ) : null}
          {images.length > 0 ? (
            <Button
              label={d.recipe.chooseFromCaptured}
              kind="secondary"
              onPress={() => {
                setCoverMenuOpen(false);
                setPickCapturedOpen(true);
              }}
            />
          ) : null}
          <Button
            label={d.recipe.chooseFromLibrary}
            kind="secondary"
            onPress={() => {
              setCoverMenuOpen(false);
              void pickCoverFromLibrary();
            }}
          />
          <Button
            label={d.recipe.fromTheWeb}
            kind="secondary"
            onPress={() => {
              setCoverMenuOpen(false);
              setWebCoverUrl('');
              setWebCoverError(null);
              setWebCoverOpen(true);
            }}
          />
          <Button label={d.common.cancel} kind="secondary" onPress={() => setCoverMenuOpen(false)} />
      </BottomSheetModal>

      <BottomSheetModal
        visible={webCoverOpen}
        onClose={() => setWebCoverOpen(false)}
        scrimColor="rgba(0,0,0,0.45)"
        cardStyle={{ backgroundColor: colors.bg, padding: screenPadding, paddingBottom: insets.bottom + 16, gap: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16 }}
      >
          <Eyebrow>{d.recipe.fromTheWeb}</Eyebrow>
          <Field
            value={webCoverUrl}
            onChangeText={(v) => {
              setWebCoverUrl(v);
              setWebCoverError(null);
            }}
            placeholder={d.recipe.pasteImageUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          {webCoverError ? (
            <Body style={{ color: colors.danger }}>{webCoverError}</Body>
          ) : null}
          <Button
            label={webCoverFetching ? d.recipe.fetching : d.recipe.fetchBtn}
            disabled={webCoverFetching}
            onPress={() => void replaceCoverFromWeb()}
          />
          <Button
            label={d.common.cancel}
            kind="secondary"
            onPress={() => {
              setWebCoverOpen(false);
              setWebCoverUrl('');
              setWebCoverError(null);
            }}
          />
      </BottomSheetModal>

      <BottomSheetModal
        visible={pickCapturedOpen}
        onClose={() => setPickCapturedOpen(false)}
        scrimColor="rgba(0,0,0,0.45)"
        cardStyle={{ backgroundColor: colors.bg, padding: screenPadding, paddingBottom: insets.bottom + 16, gap: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16 }}
      >
          <Eyebrow>{d.recipe.chooseFromCaptured}</Eyebrow>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {galleryPaths.map((path) => (
              <GalleryImage
                key={path}
                path={path}
                onPress={() => {
                  setPickCapturedOpen(false);
                  void saveRecipe({ cover_image_path: path, cover_focal: null });
                }}
              />
            ))}
          </ScrollView>
          <Button label={d.common.cancel} kind="secondary" onPress={() => setPickCapturedOpen(false)} />
      </BottomSheetModal>

      <BottomSheetModal
        visible={reExtractResult !== null || reExtractFailed}
        onClose={closeReExtractSheet}
        scrimColor="rgba(0,0,0,0.45)"
        cardStyle={{ backgroundColor: colors.bg, padding: screenPadding, paddingBottom: insets.bottom + 16, gap: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16 }}
      >
          <Eyebrow>{d.recipe.reExtractFromSource}</Eyebrow>
          {reExtractFailed ? (
            <>
              <Body>{d.recipe.reExtractFailedMsg}</Body>
              <Button label={d.common.close} kind="secondary" onPress={closeReExtractSheet} />
            </>
          ) : reExtractResult ? (
            <>
              <Title>{reExtractResult.title}</Title>
              <Muted>
                {fmt(d.recipe.ingredientsStepsCount, {
                  ingredients: reExtractResult.ingredients.length,
                  steps: reExtractResult.steps.length,
                })}
              </Muted>
              <Muted>
                {[
                  reExtractResult.servings
                    ? fmt(d.recipe.servingsCount, { n: reExtractResult.servings })
                    : null,
                  reExtractResult.prep_minutes
                    ? fmt(d.recipe.prepMin, { n: reExtractResult.prep_minutes })
                    : null,
                  reExtractResult.cook_minutes
                    ? fmt(d.recipe.cookMin, { n: reExtractResult.cook_minutes })
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || d.recipe.noServingsOrTime}
              </Muted>
              <Button label={d.recipe.apply} onPress={() => void applyReExtract()} />
              <Button label={d.common.cancel} kind="secondary" onPress={closeReExtractSheet} />
            </>
          ) : null}
      </BottomSheetModal>

      <LanguageSheet
        visible={languageOpen}
        options={langOptions}
        activeCode={activeLangCode}
        onClose={() => setLanguageOpen(false)}
        onSelect={(option) => {
          setLanguageOpen(false);
          setChosenLang(option.original ? (recipe.language ?? 'original') : option.code);
        }}
      />
      <AiActionsSheet
        visible={aiOpen}
        onClose={() => setAiOpen(false)}
        onChange={() => openEditChat()}
        onAsk={() => {
          setAiOpen(false);
          setAskOpen(true);
        }}
        onUnits={() => {
          setAiOpen(false);
          setUnitsOpen(true);
        }}
        onLowFodmap={openFodmapChat}
        hasFodmapWork
      />

      <FodmapFlowSheet
        visible={fodmapOpen}
        recipe={{ ...aiContext, title: displayTitle }}
        status={listStatus}
        check={listCheck}
        entries={listEntries}
        replacesExisting={!!family?.customId && recipe.variant_kind !== 'custom'}
        saving={savingCustom}
        saveError={customSaveError}
        onSave={(result, note) => {
          setCustomSaveError(false);
          void saveCustom(result, note).then((ok) => {
            if (ok) setFodmapOpen(false);
          });
        }}
        onClose={() => setFodmapOpen(false)}
      />

      <EditChatSheet
        visible={editOpen}
        recipeTitle={displayTitle}
        base={
          editFromOriginal && originalContent
            ? { ...aiContext, ingredients: originalContent.ingredients, steps: originalContent.steps }
            : aiContext
        }
        replacesExisting={!!family?.customId && (recipe.variant_kind !== 'custom' || editFromOriginal)}
        initialRequest={editInitial}
        saving={savingCustom}
        saveError={customSaveError}
        onSave={(result, note) => void saveCustom(result, note)}
        onClose={() => setEditOpen(false)}
      />

      <AskChatSheet
        visible={askOpen}
        recipeTitle={displayTitle}
        recipe={aiContext}
        onApply={(change) => openEditChat({ initial: change })}
        onClose={() => setAskOpen(false)}
      />

      <UnitsSheet
        visible={unitsOpen}
        system={unitSystem}
        onChange={changeUnitSystem}
        preview={viewIngredients
          .filter((ing) => ing.quantity !== null)
          .map((ing) => ({
            name: ing.name,
            amount: amountText(ing),
            estimated: estimatedIdx.has(viewIngredients.indexOf(ing)),
          }))}
        estimating={unitsEstimating}
        onClose={() => setUnitsOpen(false)}
      />

      <ManageVersionSheet
        visible={manageOpen}
        note={recipe.variant_note ?? null}
        onChangeAgain={() => openEditChat()}
        onStartOver={() => openEditChat({ fromOriginal: true })}
        onDelete={deleteCustom}
        onClose={() => setManageOpen(false)}
      />

      <SwitchSheet
        visible={switchOpen}
        direction="toArticle"
        planned={switchPlanned}
        busy={switchBusy}
        error={switchError}
        onConfirm={(keep) => void confirmSwitch(keep)}
        onClose={() => setSwitchOpen(false)}
      />
      <SwitchedUndo
        params={{ switchedFrom, switchedKind, keep: keepParam }}
        newId={recipe.id}
        newKind="recipe"
        householdId={householdId}
        bottom={insets.bottom + 96}
      />

      {savedToast ? (
        <View
          pointerEvents="none"
          accessibilityLiveRegion="polite"
          style={{
            position: 'absolute',
            left: 16,
            right: 16,
            bottom: insets.bottom + 24,
            backgroundColor: colors.text,
            borderRadius: 10,
            paddingHorizontal: 16,
            paddingVertical: 14,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <Ionicons name="checkmark" size={18} color={colors.bg} />
          <Text style={{ color: colors.bg, fontSize: fontSize.small, fontFamily: fonts.uiMedium }}>
            {savedToast}
          </Text>
        </View>
      ) : null}

      {heroPath && repositionOpen ? (
        <CoverRepositionModal
          visible
          path={heroPath}
          focal={recipe.cover_focal}
          onClose={() => setRepositionOpen(false)}
          onSave={(f) => {
            setRepositionOpen(false);
            void saveRecipe({ cover_focal: f, cover_image_path: heroPath });
          }}
        />
      ) : null}

      {fixRaw !== null ? (
        <FixMatchSheet
          visible
          raw={fixRaw}
          current={matches.get(fixRaw) ?? null}
          onClose={() => setFixRaw(null)}
          onCorrected={() => void loadMatches()}
        />
      ) : null}
    </RecipeSheet>
  );
}
