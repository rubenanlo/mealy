/**
 * Switch an imported item between a recipe and a Kitchen Notes article.
 *
 * The worker builds the new item from the capture already stored with the
 * old one (POST /convert/recipe-to-article | /convert/article-to-recipe) and
 * leaves the old item alone. The screen that opens on the new item removes
 * the old one only once its Undo window has passed, so a failure, or the app
 * closing mid-way, leaves both items rather than neither.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '@/lib/supabase';
import { workerUrl } from '@/lib/worker-url';

/** Capture kinds an article can be written from: a shared reel or web page. */
const ARTICLE_SOURCE_KINDS = new Set(['reel', 'url']);

export type SwitchError = 'no_source' | 'no_recipe' | 'failed';

async function postConvert(path: string, body: Record<string, string>): Promise<{ id: string } | { error: SwitchError }> {
  const base = workerUrl();
  if (!base) return { error: 'failed' };
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { error: 'failed' };
    const response = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      let detail: unknown = null;
      try {
        detail = ((await response.json()) as { detail?: unknown }).detail;
      } catch {
        // no JSON body
      }
      return { error: detail === 'no_source' || detail === 'no_recipe' ? detail : 'failed' };
    }
    const json = (await response.json()) as { article_id?: string; recipe_id?: string };
    const id = json.article_id ?? json.recipe_id;
    return id ? { id } : { error: 'failed' };
  } catch {
    return { error: 'failed' };
  }
}

export function convertRecipeToArticle(recipeId: string) {
  return postConvert('/convert/recipe-to-article', { recipe_id: recipeId });
}

export function convertArticleToRecipe(articleId: string) {
  return postConvert('/convert/article-to-recipe', { article_id: articleId });
}

interface SourceLike {
  kind: string;
}

/** A recipe (not a version) captured from a reel or web page can become an article. */
export function canSwitchToArticle(sources: SourceLike[], variantOf: string | null): boolean {
  return variantOf === null && sources.some((s) => ARTICLE_SOURCE_KINDS.has(s.kind));
}

/**
 * The "looks like a tip" nudge: a reel import that came out with 2 or fewer
 * ingredients is more likely a tip or technique than a dish.
 */
export function looksLikeTip(
  recipe: { ingredients: unknown[]; variant_of: string | null },
  sources: SourceLike[]
): boolean {
  return (
    recipe.variant_of === null &&
    recipe.ingredients.length <= 2 &&
    sources.some((s) => s.kind === 'reel')
  );
}

const KEEP_KEY = 'mealy.keptAsRecipe';
const KEEP_MAX = 200;

/** "Keep as recipe": hide the nudge for this recipe on this device. */
export async function keepAsRecipe(recipeId: string): Promise<void> {
  try {
    const ids = await keptAsRecipe();
    if (ids.includes(recipeId)) return;
    await AsyncStorage.setItem(KEEP_KEY, JSON.stringify([recipeId, ...ids].slice(0, KEEP_MAX)));
  } catch {
    // best effort: the nudge just shows again
  }
}

export async function keptAsRecipe(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEEP_KEY);
    const ids = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Whether a recipe is in any week plan (removing it would take it off). */
export async function isRecipePlanned(recipeId: string): Promise<boolean> {
  const { count, error } = await supabase
    .from('plan_entries')
    .select('id', { count: 'exact', head: true })
    .eq('recipe_id', recipeId);
  return !error && (count ?? 0) > 0;
}

/**
 * Remove the recipe a switch replaced. Same as "Delete recipe": uploaded
 * photos go from Storage (best effort), then the row. Remote image URLs are
 * not Storage files and are left alone.
 */
export async function removeSwitchedRecipe(recipeId: string): Promise<boolean> {
  const [{ data: recipe }, { data: images }] = await Promise.all([
    supabase.from('recipes').select('cover_image_path, variant_of').eq('id', recipeId).maybeSingle(),
    supabase.from('recipe_images').select('storage_path').eq('recipe_id', recipeId),
  ]);
  const row = recipe as { cover_image_path: string | null; variant_of: string | null } | null;
  if (row && !row.variant_of) {
    const paths = Array.from(
      new Set(
        [row.cover_image_path, ...((images ?? []) as { storage_path: string }[]).map((i) => i.storage_path)].filter(
          (p): p is string => !!p && !/^https?:\/\//.test(p)
        )
      )
    );
    if (paths.length > 0) await supabase.storage.from('recipe-media').remove(paths);
  }
  const { error } = await supabase.from('recipes').delete().eq('id', recipeId);
  return !error;
}

/** How long the Undo toast stays after a switch. */
export const SWITCH_UNDO_MS = 6000;
