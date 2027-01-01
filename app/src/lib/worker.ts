import { Platform } from 'react-native';

import { markRecipesChanged } from '@/lib/household-data';
import { supabase } from '@/lib/supabase';
import type { ImportedIdea, ImportedMeal } from '@/lib/plan-import';
import { queueRecipeTranslation } from '@/lib/translations';
import { workerUrl } from '@/lib/worker-url';

// ---------------------------------------------------------------------------
// Types mirrored from the worker's IngestResult (worker Task 3 models).
// ---------------------------------------------------------------------------

export type SourceKind = 'url' | 'reel' | 'photo' | 'pdf' | 'paste';

export interface IngredientRow {
  raw: string;
  quantity: number | null;
  unit: string | null;
  name: string;
  group: string | null;
  fodmap: string | null;
}

export interface CanonicalRecipe {
  title: string;
  language: string;
  servings: number | null;
  prep_minutes: number | null;
  cook_minutes: number | null;
  dish_type: string | null;
  tags: string[];
  ingredients: IngredientRow[];
  steps: string[];
  /** The source's own tips, word for word (0047); absent from older workers. */
  tips?: string[];
  nutrition: Record<string, unknown> | null;
  confidence: number;
}

export interface Verbatim {
  kind: SourceKind;
  url: string | null;
  json_ld: Record<string, unknown> | null;
  page_text: string | null;
  caption: string | null;
  transcript: string | null;
  overlay_text: string | null;
  ocr_text: string | null;
  pasted: string | null;
}

export interface IngestResult {
  verbatim: Verbatim;
  canonical: CanonicalRecipe | null;
  needs_review: boolean;
  image_urls: string[];
}

export interface MediaAsset {
  uri: string;
  mimeType?: string | null;
  fileName?: string | null;
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested).
// ---------------------------------------------------------------------------

export type CaptureKind = 'url' | 'social' | 'text';

const SOCIAL_HOSTS = ['instagram.com', 'tiktok.com'];

/** Auto-detect what a pasted string is: a social URL, a plain URL, or recipe text. */
/**
 * Pull a single URL out of pasted input, tolerating share-sheet cruft
 * ("Check this out! https://… 🍲") as long as the non-URL remainder is
 * short. Real recipe text stays text: it is far longer than the allowance.
 */
export function extractCaptureUrl(input: string): string | null {
  const match = input.match(/https?:\/\/\S+/i);
  if (!match) return null;
  const remainder = input.replace(match[0], '').trim();
  if (remainder.length > 24) return null;
  return match[0];
}

export function detectCaptureKind(input: string): CaptureKind {
  const url = extractCaptureUrl(input);
  if (!url) return 'text';
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (SOCIAL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return 'social';
  } catch {
    return 'text';
  }
  return 'url';
}

export interface RecipeRowsContext {
  householdId: string;
  userId: string;
}

export interface RecipeRows {
  recipe: {
    household_id: string;
    title: string;
    language: string;
    servings: number | null;
    prep_minutes: number | null;
    cook_minutes: number | null;
    dish_type: string | null;
    tags: string[];
    ingredients: IngredientRow[];
    steps: string[];
    nutrition: Record<string, unknown> | null;
    cover_image_path: string | null;
    needs_review: boolean;
    created_by: string;
  };
  /** recipe_id is filled in after the recipe insert. */
  source: {
    kind: SourceKind;
    url: string | null;
    verbatim: Verbatim;
    media_paths: string[];
  };
}

/**
 * Build the `recipes` + `recipe_sources` insert payloads from an IngestResult.
 * The verbatim layer passes through BYTE-IDENTICAL (spec §3.1): the exact
 * object received from the worker is used, never copied field-by-field or
 * re-serialised.
 */
export function buildRecipeRows(result: IngestResult, ctx: RecipeRowsContext): RecipeRows {
  const canonical = result.canonical;
  if (!canonical) {
    throw new Error('buildRecipeRows requires a canonical recipe (needs_review flow handles null)');
  }
  const remoteCover = result.image_urls.find((u) => u.startsWith('https://')) ?? null;
  return {
    recipe: {
      household_id: ctx.householdId,
      title: canonical.title,
      language: canonical.language,
      servings: canonical.servings,
      prep_minutes: canonical.prep_minutes,
      cook_minutes: canonical.cook_minutes,
      dish_type: canonical.dish_type,
      tags: canonical.tags,
      ingredients: canonical.ingredients,
      steps: canonical.steps,
      nutrition: canonical.nutrition,
      cover_image_path: remoteCover,
      needs_review: result.needs_review,
      created_by: ctx.userId,
      // Only sent when there are tips: a recipe without any saves the same row as before.
      ...(canonical.tips && canonical.tips.length > 0 ? { tips: canonical.tips } : {}),
    },
    source: {
      kind: result.verbatim.kind,
      url: result.verbatim.url,
      verbatim: result.verbatim,
      media_paths: [],
    },
  };
}

// ---------------------------------------------------------------------------
// Worker HTTP client.
// ---------------------------------------------------------------------------

// Resolved once per session: bundler host in Expo Go (survives DHCP changes),
// EXPO_PUBLIC_WORKER_URL otherwise. See lib/worker-url.ts.
const WORKER_URL = workerUrl();

async function accessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Session expired — sign in again.');
  return token;
}

async function postWorker(path: string, body: FormData | Record<string, unknown>): Promise<IngestResult> {
  if (!WORKER_URL) throw new Error('EXPO_PUBLIC_WORKER_URL is missing — check app/.env');
  const token = await accessToken();
  const isForm = body instanceof FormData;
  const response = await fetch(`${WORKER_URL}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
    },
    body: isForm ? body : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`The import service answered ${response.status}.`);
  }
  return (await response.json()) as IngestResult;
}

function assetFormPart(asset: MediaAsset, index: number): { uri: string; name: string; type: string } {
  return {
    uri: asset.uri,
    name: asset.fileName ?? `media-${index}`,
    type: asset.mimeType ?? 'application/octet-stream',
  };
}

export async function ingestUrl(url: string): Promise<IngestResult> {
  return postWorker('/ingest/url', { url });
}

export async function ingestSocial(url: string): Promise<IngestResult> {
  return postWorker('/ingest/social', { url });
}

export async function ingestText(text: string): Promise<IngestResult> {
  return postWorker('/ingest/text', { text });
}

export async function ingestImages(assets: MediaAsset[]): Promise<IngestResult> {
  const form = new FormData();
  assets.forEach((asset, i) => {
    form.append('files', assetFormPart(asset, i) as unknown as Blob);
  });
  return postWorker('/ingest/images', form);
}

export async function ingestPdf(asset: MediaAsset): Promise<IngestResult> {
  const form = new FormData();
  form.append('file', assetFormPart(asset, 0) as unknown as Blob);
  return postWorker('/ingest/pdf', form);
}

// ---------------------------------------------------------------------------
// Ingredient → canonical LLM fallback matcher (Phase 2 Task 4 endpoint).
// ---------------------------------------------------------------------------

export interface IngredientMatch {
  line: string;
  /** A candidate slug or null — the worker may only answer from candidates. */
  slug: string | null;
}

/**
 * Ask the worker to map unmatched raw lines to candidate slugs. Returns null
 * when the worker is unreachable/out of credits/answers garbage — callers
 * degrade gracefully (lines stay unmatched, nothing is cached).
 */
export async function matchIngredients(
  lines: string[],
  candidates: string[]
): Promise<IngredientMatch[] | null> {
  if (lines.length === 0) return [];
  if (!WORKER_URL) return null;
  try {
    const token = await accessToken();
    const response = await fetch(`${WORKER_URL}/match/ingredients`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ lines, candidates }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { matches?: unknown };
    if (!Array.isArray(payload.matches)) return null;
    const candidateSet = new Set(candidates);
    return payload.matches
      .filter(
        (m): m is { line: string; slug: string | null } =>
          !!m &&
          typeof (m as { line?: unknown }).line === 'string' &&
          ((m as { slug?: unknown }).slug === null ||
            typeof (m as { slug?: unknown }).slug === 'string')
      )
      .map((m) => ({
        line: m.line,
        // Defense in depth: never accept a slug outside the candidate list (§4).
        slug: m.slug !== null && candidateSet.has(m.slug) ? m.slug : null,
      }));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Unit classification fallback (groceries aggregation).
// ---------------------------------------------------------------------------

export interface UnitConversionReply {
  unit: string;
  kind: 'mass' | 'volume' | 'count' | null;
  factor: number | null;
}

/**
 * Ask the worker to classify unknown units of measure. Returns null when the
 * worker is unreachable — callers degrade gracefully (units stay unmerged,
 * nothing is cached).
 */
export async function classifyUnits(units: string[]): Promise<UnitConversionReply[] | null> {
  if (units.length === 0) return [];
  if (!WORKER_URL) return null;
  try {
    const token = await accessToken();
    const response = await fetch(`${WORKER_URL}/units/classify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ units }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { conversions?: unknown };
    if (!Array.isArray(payload.conversions)) return null;
    // Defense in depth: only accept well-formed kinds and finite factors.
    return payload.conversions
      .filter(
        (c): c is { unit: string; kind: unknown; factor: unknown } =>
          !!c && typeof (c as { unit?: unknown }).unit === 'string'
      )
      .map((c) => ({
        unit: c.unit,
        kind: c.kind === 'mass' || c.kind === 'volume' || c.kind === 'count' ? c.kind : null,
        factor: typeof c.factor === 'number' && Number.isFinite(c.factor) && c.factor > 0 ? c.factor : null,
      }));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Re-extraction from a stored source (Phase 2 Task 13 / spec Part 6).
// ---------------------------------------------------------------------------

/**
 * Re-run extraction on a stored verbatim (spec Part 6). force_llm skips the
 * JSON-LD shortcut so a bad direct-map gets a fresh model pass. Returns null
 * on any failure — the caller shows "could not re-extract".
 */
export async function reExtract(verbatim: Verbatim): Promise<CanonicalRecipe | null> {
  if (!WORKER_URL) return null;
  try {
    const token = await accessToken();
    const response = await fetch(`${WORKER_URL}/structure`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ verbatim, force_llm: true }),
    });
    if (!response.ok) return null;
    return (await response.json()) as CanonicalRecipe;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Web cover image fetch/validation (Phase 2 Task 15 / spec Part 4/7).
// ---------------------------------------------------------------------------

/** Download + validate a web image via the worker (spec Part 4/7). */
export async function fetchWebImage(url: string): Promise<ArrayBuffer | null> {
  if (!WORKER_URL) return null;
  try {
    const token = await accessToken();
    const response = await fetch(`${WORKER_URL}/image/fetch`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!response.ok) return null;
    return await response.arrayBuffer();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Low-FODMAP swap suggestions (Phase 2 Task 16/17 / spec Part 8).
// ---------------------------------------------------------------------------

export interface FodmapSwapRequest {
  title: string;
  language: string;
  servings: number | null;
  ingredients: IngredientRow[];
  steps: string[];
  /** raw ingredient lines flagged high/moderate FODMAP */
  flagged: string[];
  /** flagged raw line → low-FODMAP alternates from the cited table (grounding) */
  hints?: Record<string, string[]>;
}

export interface FodmapSwapResult {
  swaps: { raw: string; replacement: IngredientRow; note: string }[];
  steps: string[];
}

/**
 * Ask the worker for low-FODMAP substitutions + rewritten steps (spec Part 8).
 * Returns null on any failure — the caller shows "could not fetch suggestions".
 */
export async function fodmapSwaps(request: FodmapSwapRequest): Promise<FodmapSwapResult | null> {
  if (!WORKER_URL) return null;
  try {
    const token = await accessToken();
    const response = await fetch(`${WORKER_URL}/fodmap/swaps`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    if (!response.ok) return null;
    return (await response.json()) as FodmapSwapResult;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Mealy AI assistant: change a recipe, ask about it, estimate unit gaps.
// ---------------------------------------------------------------------------

export interface AiChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiRecipeContext {
  title: string;
  language: string;
  servings: number | null;
  ingredients: IngredientRow[];
  steps: string[];
}

export type AiLineChange = 'same' | 'changed' | 'added';

export interface AiEditResult {
  summary: string;
  title_suffix: string;
  ingredients: (IngredientRow & { change: AiLineChange; was: string | null })[];
  removed: string[];
  steps: { text: string; change: AiLineChange }[];
  extra_minutes: number | null;
}

export interface AiAskResult {
  answer: string;
  suggested_change: string;
}

export interface AiUnitEstimate {
  raw: string;
  quantity: number | null;
  unit: string | null;
}

/** JSON POST that degrades to null on any failure (the AI sheets show a retry). */
async function postAi<T>(path: string, body: unknown): Promise<T | null> {
  if (!WORKER_URL) return null;
  try {
    const token = await accessToken();
    const response = await fetch(`${WORKER_URL}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Which language the AI writes its own words in. The worker answers in the
 * language the cook typed; `uiLanguage` (the Settings language) is the
 * fallback when that can't be told, and `replyLanguage` forces it for
 * requests the app writes itself.
 */
export interface AiReplyLanguage {
  uiLanguage?: string;
  replyLanguage?: string;
}

function replyLanguageBody(lang: AiReplyLanguage = {}) {
  return { ui_language: lang.uiLanguage ?? null, reply_language: lang.replyLanguage ?? null };
}

/** Ask the worker to rewrite the recipe for the cook's change. Null on failure. */
export async function aiEditRecipe(
  recipe: AiRecipeContext,
  request: string,
  history: AiChatTurn[] = [],
  lang: AiReplyLanguage = {}
): Promise<AiEditResult | null> {
  const reply = await postAi<AiEditResult>('/ai/edit', { ...recipe, request, history, ...replyLanguageBody(lang) });
  if (!reply || !Array.isArray(reply.ingredients) || !Array.isArray(reply.steps)) return null;
  return reply;
}

/** Ask a question about the recipe. Null on failure. */
export async function aiAskRecipe(
  recipe: AiRecipeContext,
  question: string,
  history: AiChatTurn[] = [],
  lang: AiReplyLanguage = {}
): Promise<AiAskResult | null> {
  const reply = await postAi<AiAskResult>('/ai/ask', { ...recipe, question, history, ...replyLanguageBody(lang) });
  if (!reply || typeof reply.answer !== 'string') return null;
  return reply;
}

/** Estimate conversions the unit table couldn't do (display only). Null on failure. */
export async function aiEstimateUnits(
  target: 'metric' | 'us',
  language: string,
  lines: { raw: string; quantity: number | null; unit: string | null; name: string }[]
): Promise<AiUnitEstimate[] | null> {
  if (lines.length === 0) return [];
  const reply = await postAi<{ lines?: unknown }>('/ai/units', { target, language, lines });
  if (!reply || !Array.isArray(reply.lines)) return null;
  return (reply.lines as AiUnitEstimate[]).filter(
    (l) =>
      !!l &&
      typeof l.raw === 'string' &&
      (l.quantity === null || (typeof l.quantity === 'number' && Number.isFinite(l.quantity) && l.quantity > 0))
  );
}

// ---------------------------------------------------------------------------
// Persistence: IngestResult -> Supabase rows (+ media upload).
// ---------------------------------------------------------------------------

export interface CaptureOutcome {
  /** null when the worker could not extract a recipe (offer the paste fallback). */
  recipeId: string | null;
  result: IngestResult;
}

async function uploadAsset(path: string, asset: MediaAsset): Promise<void> {
  const data = await fetch(asset.uri).then((r) => r.arrayBuffer());
  const { error } = await supabase.storage.from('recipe-media').upload(path, data, {
    contentType: asset.mimeType ?? 'application/octet-stream',
    upsert: true,
  });
  if (error) throw new Error(`Media upload failed: ${error.message}`);
}

/** Persist an IngestResult: recipes + recipe_sources + recipe_images (+ Storage). */
export async function persistIngestResult(
  result: IngestResult,
  ctx: RecipeRowsContext,
  localAssets: MediaAsset[] = [],
  /** User-entered capture URL — kept even if the worker's verbatim drops it. */
  sourceUrl: string | null = null
): Promise<string> {
  const rows = buildRecipeRows(result, ctx);

  const { data: recipe, error: recipeError } = await supabase
    .from('recipes')
    .insert(rows.recipe)
    .select('id')
    .single();
  if (recipeError || !recipe) {
    throw new Error(`Saving the recipe failed: ${recipeError?.message}`);
  }
  const recipeId = recipe.id as string;

  const mediaPaths: string[] = [];
  for (let i = 0; i < localAssets.length; i++) {
    const path = `${ctx.householdId}/${recipeId}/${i}`;
    await uploadAsset(path, localAssets[i]);
    mediaPaths.push(path);
  }

  const { error: sourceError } = await supabase.from('recipe_sources').insert({
    ...rows.source,
    url: rows.source.url ?? sourceUrl,
    recipe_id: recipeId,
    media_paths: mediaPaths,
  });
  if (sourceError) {
    throw new Error(`Saving the source failed: ${sourceError.message}`);
  }

  const galleryPaths = [
    ...mediaPaths,
    ...result.image_urls.filter((u) => u.startsWith('https://')),
  ];
  if (galleryPaths.length > 0) {
    await supabase.from('recipe_images').insert(
      galleryPaths.map((path, i) => ({
        recipe_id: recipeId,
        storage_path: path,
        position: i,
        is_cover: i === 0,
      }))
    );
  }

  if (!rows.recipe.cover_image_path && mediaPaths.length > 0) {
    await supabase.from('recipes').update({ cover_image_path: mediaPaths[0] }).eq('id', recipeId);
  }

  // Derived translation layer: fire-and-forget so capture never waits on it.
  queueRecipeTranslation(recipeId, {
    title: rows.recipe.title,
    language: rows.recipe.language,
    ingredients: rows.recipe.ingredients,
    steps: rows.recipe.steps,
    tips: result.canonical?.tips,
  });

  markRecipesChanged();
  return recipeId;
}

// ---------------------------------------------------------------------------
// Capture entry points used by the capture screen.
// ---------------------------------------------------------------------------

async function captureCommon(
  result: IngestResult,
  ctx: RecipeRowsContext,
  localAssets: MediaAsset[] = [],
  sourceUrl: string | null = null
): Promise<CaptureOutcome> {
  if (!result.canonical) return { recipeId: null, result };
  const recipeId = await persistIngestResult(result, ctx, localAssets, sourceUrl);
  return { recipeId, result };
}

export async function captureFromUrl(input: string, ctx: RecipeRowsContext): Promise<CaptureOutcome> {
  const kind = detectCaptureKind(input);
  const url = extractCaptureUrl(input) ?? input.trim();
  const result = kind === 'social' ? await ingestSocial(url) : await ingestUrl(url);
  return captureCommon(result, ctx, [], url);
}

export async function captureFromText(text: string, ctx: RecipeRowsContext): Promise<CaptureOutcome> {
  const result = await ingestText(text);
  return captureCommon(result, ctx);
}

export async function captureFromImages(
  assets: MediaAsset[],
  ctx: RecipeRowsContext
): Promise<CaptureOutcome> {
  const result = await ingestImages(assets);
  return captureCommon(result, ctx, assets);
}

export async function captureFromPdf(asset: MediaAsset, ctx: RecipeRowsContext): Promise<CaptureOutcome> {
  const result = await ingestPdf(asset);
  return captureCommon(result, ctx, [asset]);
}

// ---------------------------------------------------------------------------
// ✦ AI week planning: free-text changes to a proposed plan (/ai/plan-change)
// ---------------------------------------------------------------------------

export interface AiPlanCell {
  day: number;
  slot: 'lunch' | 'dinner';
  recipe_id: string | null;
  title: string | null;
  category: string | null;
  locked: boolean;
  going_out: boolean;
  eaters: string | null;
}

export interface AiPlanCandidate {
  id: string;
  title: string;
  category: string | null;
  salad: boolean;
  minutes: number | null;
  weeks_since: number | null;
}

export interface AiPlanChange {
  day: number;
  slot: 'lunch' | 'dinner';
  action: 'set' | 'clear';
  recipe_id: string | null;
  custom_title: string | null;
}

export interface AiPlanChangeResult {
  message: string;
  changes: AiPlanChange[];
}

/** Ask the worker to apply the family's change to the proposal. Null on failure. */
export async function aiChangePlan(body: {
  request: string;
  language: string;
  cells: AiPlanCell[];
  candidates: AiPlanCandidate[];
  history: AiChatTurn[];
  /** The household routine and own rules, as plain lines (migration 0039). */
  rules?: string[];
}): Promise<AiPlanChangeResult | null> {
  const reply = await postAi<AiPlanChangeResult>('/ai/plan-change', body);
  if (!reply || typeof reply.message !== 'string' || !Array.isArray(reply.changes)) return null;
  return reply;
}

export interface AiRuleCard {
  title: string;
  summary: string;
  days: number[];
  slots: ('lunch' | 'dinner')[];
  avoid_categories: string[];
  avoid_words: string[];
  person_ids: string[];
}

/** Turn a household rule written in plain words into a card. Null on failure. */
export async function aiRoutineRule(body: {
  text: string;
  language: string;
  people: { id: string; name: string }[];
}): Promise<AiRuleCard | null> {
  const reply = await postAi<AiRuleCard>('/ai/routine-rule', body);
  if (!reply || typeof reply.title !== 'string') return null;
  return {
    title: reply.title,
    summary: typeof reply.summary === 'string' ? reply.summary : '',
    days: Array.isArray(reply.days) ? reply.days : [],
    slots: Array.isArray(reply.slots) ? reply.slots : [],
    avoid_categories: Array.isArray(reply.avoid_categories) ? reply.avoid_categories : [],
    avoid_words: Array.isArray(reply.avoid_words) ? reply.avoid_words : [],
    person_ids: Array.isArray(reply.person_ids) ? reply.person_ids : [],
  };
}

// ---- FODMAP list (migration 0040) -----------------------------------------

/** Which list entry each line is (index into `entries`, or null). Null on failure. */
export async function fodmapListMatch(
  lines: { key: string; text: string }[],
  entries: { i: number; name: string }[]
): Promise<{ key: string; index: number | null }[] | null> {
  const reply = await postAi<{ matches?: unknown }>('/fodmap/list-match', { lines, entries });
  if (!reply || !Array.isArray(reply.matches)) return null;
  return reply.matches as { key: string; index: number | null }[];
}

export interface FodmapAltOption {
  line: string;
  quantity: number | null;
  unit: string | null;
  name: string;
  entry_index: number | null;
  remove: boolean;
  recommended: boolean;
  note: string;
}

export interface FodmapAlternativesResult {
  message: string;
  alternatives: { for_raw: string; options: FodmapAltOption[] }[];
}

/** Chat turn about low-FODMAP alternatives for the flagged lines. Null on failure. */
export async function fodmapAlternatives(body: AiRecipeContext & {
  flagged: { raw: string; entry: string | null; detail: string }[];
  entries: {
    i: number;
    name: string;
    overall: string;
    green_max: number | null;
    red_qty: number | null;
    unit: string;
  }[];
  question: string;
  history: AiChatTurn[];
}): Promise<FodmapAlternativesResult | null> {
  const reply = await postAi<FodmapAlternativesResult>('/fodmap/alternatives', body);
  if (!reply || typeof reply.message !== 'string' || !Array.isArray(reply.alternatives)) return null;
  return reply;
}

// ---------------------------------------------------------------------------
// Import a plan sent as a message (/ai/plan-import, /ai/plan-import/images)
// ---------------------------------------------------------------------------

/** Read a week plan written as a message into meals. Null on failure. */
export async function aiImportPlan(body: {
  text: string;
  language: string;
  people: { id: string; name: string; employee: boolean }[];
  recipes: { id: string; title: string }[];
  remembered: { phrase: string; recipe_id: string | null; title: string | null }[];
}): Promise<{ meals: ImportedMeal[]; ideas: ImportedIdea[] } | null> {
  const reply = await postAi<{ meals: ImportedMeal[]; ideas?: ImportedIdea[] }>('/ai/plan-import', body);
  if (!reply || !Array.isArray(reply.meals)) return null;
  return { meals: reply.meals, ideas: Array.isArray(reply.ideas) ? reply.ideas : [] };
}

/** Transcribe screenshots of a plan message, in order. Null on failure. */
export async function aiPlanText(assets: MediaAsset[]): Promise<string | null> {
  if (!WORKER_URL) return null;
  try {
    const token = await accessToken();
    const form = new FormData();
    for (const [i, asset] of assets.entries()) {
      if (Platform.OS === 'web') {
        // react-native-web's FormData needs a real Blob, not a {uri} part.
        const blob = await fetch(asset.uri).then((r) => r.blob());
        form.append('files', blob, asset.fileName ?? `screenshot-${i}.${blob.type.split('/')[1] || 'png'}`);
      } else {
        form.append('files', assetFormPart(asset, i) as unknown as Blob);
      }
    }
    const response = await fetch(`${WORKER_URL}/ai/plan-import/images`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    if (!response.ok) return null;
    const json = (await response.json()) as { text?: unknown };
    return typeof json.text === 'string' ? json.text : null;
  } catch {
    return null;
  }
}
