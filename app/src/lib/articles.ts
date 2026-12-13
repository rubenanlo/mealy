import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';

import type { Locale } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { workerUrl } from '@/lib/worker-url';

/**
 * Kitchen Notes (migration 0045): AI-written cooking articles. Technique
 * guides are written by the worker for every household, and a shared reel
 * that teaches a technique becomes an article too. `recipe_techniques` links
 * recipe steps to the guides they use. The app only reads; the worker writes.
 */

export interface ArticleBody {
  title: string;
  lede: string;
  why: string;
  steps: string[];
  mistakes: string[];
  moments: string[];
  tip: string;
}

export interface Article {
  id: string;
  kind: 'technique' | 'reel';
  slug: string;
  technique: string | null;
  content: Partial<Record<Locale, ArticleBody>>;
  read_minutes: number;
  source_url: string | null;
  source_author: string | null;
  created_at: string;
}

export interface TechniqueLink {
  recipe_id: string;
  article_id: string;
  step_index: number;
}

const ARTICLE_COLUMNS = 'id, kind, slug, technique, content, read_minutes, source_url, source_author, created_at';

export const articleKeys = {
  all: (householdId: string) => ['articles', householdId] as const,
  links: (householdId: string) => ['article-links', householdId] as const,
};

/** The article in the app's language, English when that one is missing. */
export function articleBody(article: Pick<Article, 'content'>, locale: Locale): ArticleBody | null {
  return article.content[locale] ?? article.content.en ?? Object.values(article.content)[0] ?? null;
}

async function fetchArticles(householdId: string): Promise<Article[]> {
  const { data, error } = await supabase
    .from('articles')
    .select(ARTICLE_COLUMNS)
    .eq('household_id', householdId)
    .order('created_at', { ascending: false });
  // Before 0045 is applied the table is missing: show no articles, never fail Home.
  if (error) return [];
  return (data ?? []) as Article[];
}

const PAGE = 1000;

async function fetchLinks(householdId: string): Promise<TechniqueLink[]> {
  const rows: TechniqueLink[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('recipe_techniques')
      .select('recipe_id, article_id, step_index')
      .eq('household_id', householdId)
      .order('recipe_id')
      .range(from, from + PAGE - 1);
    if (error) return rows;
    rows.push(...((data ?? []) as TechniqueLink[]));
    if (!data || data.length < PAGE) return rows;
  }
}

export function useArticles(householdId: string) {
  return useQuery({
    queryKey: articleKeys.all(householdId),
    queryFn: () => fetchArticles(householdId),
    enabled: !!householdId,
  });
}

export function useTechniqueLinks(householdId: string) {
  return useQuery({
    queryKey: articleKeys.links(householdId),
    queryFn: () => fetchLinks(householdId),
    enabled: !!householdId,
  });
}

/** Ids of the guides an article is about: itself, plus the technique guide
 *  a reel article relates to. */
export function relatedArticleIds(article: Article, all: Article[]): Set<string> {
  const ids = new Set([article.id]);
  if (article.technique) {
    for (const a of all) if (a.kind === 'technique' && a.slug === article.technique) ids.add(a.id);
  }
  return ids;
}

/** Recipes whose steps use this article's technique: recipe id → first step index. */
export function recipesUsing(article: Article, all: Article[], links: TechniqueLink[]): Map<string, number> {
  const ids = relatedArticleIds(article, all);
  const out = new Map<string, number>();
  for (const link of links) {
    if (!ids.has(link.article_id)) continue;
    const prev = out.get(link.recipe_id);
    if (prev === undefined || link.step_index < prev) out.set(link.recipe_id, link.step_index);
  }
  return out;
}

/** Step index → technique guides used in that step, for one recipe. */
export function techniquesByStep(
  recipeIds: string[],
  articles: Article[],
  links: TechniqueLink[]
): Map<number, Article[]> {
  const byId = new Map(articles.map((a) => [a.id, a]));
  const wanted = new Set(recipeIds);
  const out = new Map<number, Article[]>();
  for (const link of links) {
    if (!wanted.has(link.recipe_id)) continue;
    const article = byId.get(link.article_id);
    if (!article) continue;
    const list = out.get(link.step_index) ?? [];
    if (!list.some((a) => a.id === article.id) && list.length < 2) list.push(article);
    out.set(link.step_index, list);
  }
  return out;
}

export interface UpcomingMealRef {
  recipeId: string;
  title: string;
  day: number;
  slot: 'lunch' | 'dinner';
  /** Days from today; only meals within the next few days lead. */
  daysAway: number;
}

export type LeadReason =
  | { kind: 'upcoming'; meal: UpcomingMealRef }
  | { kind: 'reel' }
  | { kind: 'basics' };

export interface KitchenNotesPick {
  lead: Article;
  reason: LeadReason;
  more: { article: Article; reason: LeadReason }[];
}

const LEAD_WINDOW_DAYS = 3;
const NEW_REEL_DAYS = 14;

function dayNumber(now: Date): number {
  return Math.floor(new Date(now).setHours(0, 0, 0, 0) / 86_400_000);
}

/**
 * What the Home band shows: a guide for a meal coming up in the next days
 * leads; else a reel article shared lately; else a basics guide that changes
 * daily. Two more stories follow, never repeating the lead.
 */
export function pickKitchenNotes(
  articles: Article[],
  links: TechniqueLink[],
  upcoming: UpcomingMealRef[],
  now: Date = new Date()
): KitchenNotesPick | null {
  if (articles.length === 0) return null;
  const byId = new Map(articles.map((a) => [a.id, a]));
  const picked: { article: Article; reason: LeadReason }[] = [];
  const used = new Set<string>();
  const add = (article: Article | undefined, reason: LeadReason) => {
    if (!article || used.has(article.id)) return;
    used.add(article.id);
    picked.push({ article, reason });
  };

  const soon = upcoming
    .filter((m) => m.daysAway >= 0 && m.daysAway <= LEAD_WINDOW_DAYS)
    .sort((a, b) => a.daysAway - b.daysAway || (a.slot === b.slot ? 0 : a.slot === 'lunch' ? -1 : 1));
  for (const meal of soon) {
    const link = links
      .filter((l) => l.recipe_id === meal.recipeId)
      .sort((a, b) => a.step_index - b.step_index)
      .find((l) => byId.has(l.article_id) && !used.has(l.article_id));
    if (link) {
      add(byId.get(link.article_id), { kind: 'upcoming', meal });
      break;
    }
  }

  const cutoff = now.getTime() - NEW_REEL_DAYS * 86_400_000;
  const reels = articles.filter((a) => a.kind === 'reel');
  const freshReel = reels.find((a) => new Date(a.created_at).getTime() >= cutoff);
  add(freshReel, { kind: 'reel' });

  // Basics rotate by day, guides the household's recipes use first.
  const usedGuides = new Set(links.map((l) => l.article_id));
  const guides = articles
    .filter((a) => a.kind === 'technique')
    .sort((a, b) => Number(usedGuides.has(b.id)) - Number(usedGuides.has(a.id)) || a.slug.localeCompare(b.slug));
  if (guides.length > 0) {
    const start = dayNumber(now) % guides.length;
    for (let i = 0; i < guides.length && picked.length < 3; i++) {
      add(guides[(start + i) % guides.length], { kind: 'basics' });
    }
  }
  for (const reel of reels) if (picked.length < 3) add(reel, { kind: 'reel' });

  if (picked.length === 0) return null;
  const [lead, ...more] = picked;
  return { lead: lead.article, reason: lead.reason, more: more.slice(0, 2) };
}

const SYNC_KEY = 'mealy.articles.syncedAt.';
const SYNC_EVERY_MS = 12 * 3_600_000;
const SYNC_RETRY_EMPTY_MS = 15 * 60_000;

/**
 * Ask the worker to write missing guides and tag new recipes. Fire and
 * forget, at most every 12 hours per device (15 minutes while the household
 * has no articles yet). Never throws.
 */
export async function requestArticleSync(householdId: string, hasArticles: boolean): Promise<void> {
  try {
    const base = workerUrl();
    if (!base || !householdId) return;
    const key = SYNC_KEY + householdId;
    const last = Number((await AsyncStorage.getItem(key)) ?? 0);
    const wait = hasArticles ? SYNC_EVERY_MS : SYNC_RETRY_EMPTY_MS;
    if (Date.now() - last < wait) return;
    await AsyncStorage.setItem(key, String(Date.now()));
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch(`${base}/articles/sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ household_id: householdId }),
    });
  } catch {
    // best effort: the next Home visit tries again later
  }
}

/** Delete an article (reel articles; guides would just be written again). */
export async function deleteArticle(id: string): Promise<boolean> {
  const { error } = await supabase.from('articles').delete().eq('id', id);
  return !error;
}

/** Calm earthy tile colours for articles without a photo, stable per slug. */
const TILES = ['#3B2A22', '#2F3B33', '#3A3346', '#40352A', '#2B3843'];
export function tileColor(slug: string): string {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return TILES[h % TILES.length];
}
