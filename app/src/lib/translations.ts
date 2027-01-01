import { markRecipesChanged } from '@/lib/household-data';
import { LOCALES, type Locale } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import type { IngredientRow } from '@/lib/worker';
import { workerUrl } from '@/lib/worker-url';

/**
 * Derived translation layer (spec 2026-08-25-recipe-translations-design.md).
 * Rows live in recipe_translations per supported locale except the recipe's
 * own language; display falls back to the original when a row is absent.
 * Translations regenerate wholesale on any content edit, so they never go stale.
 */

export interface TranslationRow {
  locale: string;
  title: string;
  ingredients: IngredientRow[];
  steps: string[];
  /** Translated tips (0047); absent or misaligned → the original tips show. */
  tips?: string[] | null;
}

export interface RecipeContent {
  title: string;
  language: string | null;
  ingredients: IngredientRow[];
  steps: string[];
  tips?: string[] | null;
}

/** Title for the active locale from an embedded recipe_translations select. */
export function localizedTitle(
  row: { title: string; recipe_translations?: { locale: string; title: string }[] | null },
  locale: Locale
): string {
  return row.recipe_translations?.find((t) => t.locale === locale)?.title ?? row.title;
}

type TitleTranslations = { recipe_translations?: { locale: string; title: string }[] | null };

/**
 * Localize the titles of recipe rows fetched with an embedded
 * `recipe_translations(locale, title)` select, dropping the embed so the
 * rows keep their plain shape downstream.
 */
export function withLocalizedTitles<T extends { title: string }>(
  rows: readonly (T & TitleTranslations)[] | null | undefined,
  locale: Locale
): T[] {
  return (rows ?? []).map(({ recipe_translations, ...r }) => ({
    ...(r as unknown as T),
    title: localizedTitle({ title: r.title, recipe_translations }, locale),
  }));
}

/** Full content for the active locale, falling back to the original. */
export function localizeContent(
  recipe: RecipeContent,
  translation: TranslationRow | null
): { title: string; ingredients: IngredientRow[]; steps: string[]; tips: string[] } {
  const tips = recipe.tips ?? [];
  if (!translation) {
    return { title: recipe.title, ingredients: recipe.ingredients, steps: recipe.steps, tips };
  }
  // Tips pair line for line; a row made before tips existed (or that lost
  // one) keeps the original tips rather than showing a partial set.
  const translatedTips = translation.tips ?? [];
  return {
    title: translation.title,
    ingredients: translation.ingredients,
    steps: translation.steps,
    tips: translatedTips.length === tips.length ? translatedTips : tips,
  };
}

interface WorkerTranslateReply {
  source_language: string;
  translations: Record<
    string,
    { title: string; ingredients: IngredientRow[]; steps: string[]; tips?: string[] }
  >;
}

/**
 * Translate a recipe's canonical content via the worker and replace its
 * translation rows. Returns false (writing nothing) on any worker failure —
 * the app keeps showing the original until a later attempt succeeds.
 */
export async function translateAndStore(recipeId: string, content: RecipeContent): Promise<boolean> {
  const base = workerUrl();
  if (!base) return false;
  let reply: WorkerTranslateReply;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return false;
    const response = await fetch(`${base}/translate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: content.title,
        language: content.language,
        ingredients: content.ingredients,
        steps: content.steps,
        tips: content.tips ?? [],
      }),
    });
    if (!response.ok) return false;
    reply = (await response.json()) as WorkerTranslateReply;
  } catch {
    return false;
  }

  // Tips are only written for a recipe that has some, so a recipe without
  // tips writes exactly the rows it always did.
  const hasTips = (content.tips ?? []).length > 0;
  const rows = Object.entries(reply.translations).map(([locale, t]) => ({
    recipe_id: recipeId,
    locale,
    title: t.title,
    ingredients: t.ingredients,
    steps: t.steps,
    ...(hasTips ? { tips: t.tips ?? [] } : {}),
    translated_at: new Date().toISOString(),
  }));
  // Replace wholesale: drop rows for locales no longer produced (e.g. the
  // detected source language), then upsert the fresh set.
  await supabase.from('recipe_translations').delete().eq('recipe_id', recipeId);
  const { error } = await supabase
    .from('recipe_translations')
    .upsert(rows, { onConflict: 'recipe_id,locale' });
  if (error) return false;
  // Library and search show translated titles from the shared cache.
  markRecipesChanged();

  const detected = reply.source_language;
  if (detected && detected !== content.language) {
    await supabase.from('recipes').update({ language: detected }).eq('id', recipeId);
  }
  return true;
}

/**
 * A translation into `locale` should be on its way: the source language is
 * known and different, and nothing usable has landed yet. Drives the
 * "Translating…" pill; an unknown source stays silent (nothing was queued).
 */
export function translationPending(
  recipeLanguage: string | null,
  locale: Locale,
  hasUsableTranslation: boolean
): boolean {
  if (hasUsableTranslation || !recipeLanguage) return false;
  return recipeLanguage !== locale;
}

/**
 * Supported locales a recipe should have a translation for but doesn't
 * (missing or stale). Empty while the source language is unknown. Lets the
 * recipe page heal gaps, e.g. after a wrong source language was corrected.
 */
export function missingTranslationLocales(recipeLanguage: string | null, usableLocales: string[]): Locale[] {
  if (!recipeLanguage) return [];
  const usable = new Set(usableLocales);
  return LOCALES.map((l) => l.code).filter((code) => code !== recipeLanguage && !usable.has(code));
}

/** Fire-and-forget: never blocks UX; failures leave the original displayed. */
export function queueRecipeTranslation(recipeId: string, content: RecipeContent): void {
  void translateAndStore(recipeId, content).catch(() => {});
}

/**
 * Human name of a recipe's source language in the viewer's locale
 * ("it" → "Italian" / "Italiano"). Falls back to the uppercased code.
 */
export function languageDisplayName(code: string | null, locale: Locale): string | null {
  if (!code) return null;
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
    if (name && name.toLowerCase() !== code.toLowerCase()) {
      return name.charAt(0).toUpperCase() + name.slice(1);
    }
  } catch {
    // Intl.DisplayNames unavailable (older Hermes) — fall through.
  }
  return code.toUpperCase();
}

/**
 * A translation row is safe to display for the current content: no older than
 * the recipe's last edit and line-for-line aligned (flags/matches pair by index).
 */
export function isUsableTranslation(
  recipe: { updated_at?: string | null; ingredients: unknown[]; steps: unknown[] },
  translation: { translated_at?: string | null; ingredients: unknown[]; steps: unknown[] }
): boolean {
  return (
    (!translation.translated_at || !recipe.updated_at || translation.translated_at >= recipe.updated_at) &&
    translation.ingredients.length === recipe.ingredients.length &&
    translation.steps.length === recipe.steps.length
  );
}

export interface LanguageOption {
  /** Language code: the recipe's own language, or a supported locale. */
  code: string;
  /** The recipe as written (always selectable). */
  original: boolean;
  /** A usable translation exists (always true for the original). */
  available: boolean;
}

/**
 * Choices for the recipe language sheet: the original first, then every other
 * supported locale, marked available when a usable translation row exists.
 * Unknown source language: the original is listed under the code 'original'.
 */
export function languageOptions(recipeLanguage: string | null, usableLocales: string[]): LanguageOption[] {
  const usable = new Set(usableLocales);
  const originalCode = recipeLanguage ?? 'original';
  return [
    { code: originalCode, original: true, available: true },
    ...LOCALES.filter((l) => l.code !== recipeLanguage).map((l) => ({
      code: l.code,
      original: false,
      available: usable.has(l.code),
    })),
  ];
}

/** A language's name in itself ("es" → "Español"), for the language sheet. */
export function nativeLanguageName(code: string): string {
  const known = LOCALES.find((l) => l.code === code);
  if (known) return known.label;
  return languageDisplayName(code, code as Locale) ?? code.toUpperCase();
}
