import type { DuplicateCandidate } from '@/lib/duplicates';
import { supabase } from '@/lib/supabase';

// ---------------------------------------------------------------------------
// Loading the library to check against.
// ---------------------------------------------------------------------------

export type LibraryRecipe = DuplicateCandidate & { cover_image_path: string | null; created_at: string };

const PAGE = 1000;

/** Every recipe of the household with what the matcher needs. */
export async function loadDuplicateLibrary(householdId: string): Promise<LibraryRecipe[]> {
  const rows: LibraryRecipe[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('recipes')
      .select(
        'id, title, variant_of, cover_image_path, created_at, ingredients, recipe_translations(title, ingredients), recipe_sources(url)'
      )
      .eq('household_id', householdId)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const r of (data ?? []) as unknown as (LibraryRecipe & { recipe_sources: { url: string | null }[] | null })[]) {
      rows.push({ ...r, source_urls: (r.recipe_sources ?? []).map((s) => s.url) });
    }
    if (!data || data.length < PAGE) return rows;
  }
}
