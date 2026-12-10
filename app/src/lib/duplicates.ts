/**
 * Duplicate-recipe detection: "this looks like one you already have".
 *
 * A new recipe matches an existing one when it has
 *  - the same source link (same page, or the same Instagram reel/post,
 *    ignoring tracking query strings, `www.`, `m.` and trailing slashes),
 *  - the same title in any language the library knows it in (original or a
 *    stored translation, compared without case, accents, punctuation or a
 *    leading "25." / "§2." cookbook number), or
 *  - nearly the same ingredients: at least INGREDIENT_MATCH of the ingredient
 *    names are shared, in any of the recipe's languages.
 *
 * "My version" variants are never candidates (they are copies by design).
 * The worker mirrors this logic in worker/src/mealy_worker/duplicates.py for
 * background imports; keep the two in step.
 */

export type DuplicateReason = 'link' | 'title' | 'ingredients';

export interface DuplicateCandidate {
  id: string;
  title: string;
  variant_of?: string | null;
  ingredients?: { name?: string | null }[] | null;
  recipe_translations?: { title?: string | null; ingredients?: { name?: string | null }[] | null }[] | null;
  /** Source URLs of this recipe, when known. */
  source_urls?: (string | null)[] | null;
}

export interface NewRecipeProbe {
  title?: string | null;
  url?: string | null;
  ingredientNames?: string[] | null;
}

export interface DuplicateMatch {
  recipeId: string;
  title: string;
  reason: DuplicateReason;
  /** Ingredient matches only: shared / total of the smaller list. */
  shared?: number;
  total?: number;
}

/** Share of ingredient names that must match. */
export const INGREDIENT_MATCH = 0.8;
/** Below this many ingredients, overlap is too weak a signal. */
const MIN_INGREDIENTS = 4;

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Canonical key for a source link, or null when it isn't a link.
 * Instagram reels/posts reduce to their media id, so share-sheet variants of
 * the same reel (`?igsh=…`, `?stkn=…`) compare equal.
 */
export function normalizeSourceUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed) && !/^(www\.)?[a-z0-9-]+\.[a-z]{2,}\//i.test(trimmed)) return null;
  const full = trimmed.replace(/^https?:\/\//i, '').replace(/^(www\.|m\.)/i, '');
  const yt = /^(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/)|youtu\.be\/)([\w-]+)/i.exec(full);
  if (yt) return `youtube:${yt[1]}`;
  let rest = full.split('#')[0].split('?')[0];
  rest = rest.replace(/^(www\.|m\.)/i, '').replace(/\/+$/, '');
  const lower = rest.toLowerCase();
  const insta = /^instagram\.com\/(?:[^/]+\/)?(reel|reels|p|tv)\/([^/]+)/i.exec(rest);
  if (insta) return `instagram:${insta[2]}`; // media ids are case-sensitive
  const tiktok = /^(?:vm\.)?tiktok\.com\/.*\/video\/(\d+)/i.exec(lower);
  if (tiktok) return `tiktok:${tiktok[1]}`;
  return lower;
}

/** Title key: lowercase, no accents/punctuation/leading numbering. */
export function normalizeTitle(title: string | null | undefined): string {
  if (!title) return '';
  return stripAccents(title)
    .toLowerCase()
    .replace(/^\s*(§\s*)?\d+[.)]\s*/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Ingredient key: lowercase, no accents, words only. */
export function normalizeIngredient(name: string | null | undefined): string {
  if (!name) return '';
  return stripAccents(name)
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function nameSet(list: { name?: string | null }[] | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const i of list ?? []) {
    const k = normalizeIngredient(i?.name);
    if (k) out.add(k);
  }
  return out;
}

/** Shared ingredient count between two name sets, over the smaller set. */
export function ingredientOverlap(a: Set<string>, b: Set<string>): { shared: number; total: number } {
  let shared = 0;
  for (const k of a) if (b.has(k)) shared += 1;
  return { shared, total: Math.min(a.size, b.size) };
}

/**
 * Best existing match for a new recipe, or null. Link beats title beats
 * ingredients. `excludeId` skips the new recipe itself when it is already
 * saved.
 */
export function findDuplicate(
  probe: NewRecipeProbe,
  library: DuplicateCandidate[],
  excludeId?: string | null
): DuplicateMatch | null {
  const pool = library.filter((r) => r.id !== excludeId && !r.variant_of);
  const url = normalizeSourceUrl(probe.url);
  if (url) {
    const hit = pool.find((r) => (r.source_urls ?? []).some((u) => normalizeSourceUrl(u) === url));
    if (hit) return { recipeId: hit.id, title: hit.title, reason: 'link' };
  }

  const title = normalizeTitle(probe.title);
  if (title.length >= 3) {
    const hit = pool.find(
      (r) =>
        normalizeTitle(r.title) === title ||
        (r.recipe_translations ?? []).some((t) => normalizeTitle(t?.title) === title)
    );
    if (hit) return { recipeId: hit.id, title: hit.title, reason: 'title' };
  }

  const mine = new Set((probe.ingredientNames ?? []).map(normalizeIngredient).filter(Boolean));
  if (mine.size >= MIN_INGREDIENTS) {
    let best: DuplicateMatch | null = null;
    let bestRatio = 0;
    for (const r of pool) {
      const sets = [nameSet(r.ingredients), ...(r.recipe_translations ?? []).map((t) => nameSet(t?.ingredients))];
      for (const theirs of sets) {
        if (theirs.size < MIN_INGREDIENTS) continue;
        // Compare against the larger list too, so a 4-item list doesn't
        // "match" every 20-item recipe that happens to contain it.
        const { shared } = ingredientOverlap(mine, theirs);
        const ratio = shared / Math.max(mine.size, theirs.size);
        if (ratio >= INGREDIENT_MATCH && ratio > bestRatio) {
          bestRatio = ratio;
          best = {
            recipeId: r.id,
            title: r.title,
            reason: 'ingredients',
            shared,
            total: Math.max(mine.size, theirs.size),
          };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

