// Database side of menus and of inserting copied meals (migration 0044).

import { supabase } from '@/lib/supabase';
import type { Menu, MenuItem, NewRow } from '@/lib/week-moves';

const ITEM_COLUMNS =
  'id, menu_id, day, slot, recipe_id, custom_title, person_ids, guest_count, assigned_cook, cook_part, instructions, position, leftover_of';

/** Every menu of the household, newest first, with its items. */
export async function loadMenus(householdId: string): Promise<Menu[]> {
  const { data } = await supabase
    .from('meal_menus')
    .select(`id, name, created_at, meal_menu_items(${ITEM_COLUMNS})`)
    .eq('household_id', householdId)
    .order('created_at', { ascending: false });
  return ((data ?? []) as { id: string; name: string; meal_menu_items: MenuItem[] | null }[]).map((m) => ({
    id: m.id,
    name: m.name,
    items: m.meal_menu_items ?? [],
  }));
}

/**
 * Insert rows into plan_entries (with meal_plan_id) or meal_menu_items (with
 * menu_id). Dishes go first so a leftovers row can point at a dish of the
 * same batch. Returns false if anything failed.
 */
export async function insertRows(
  table: 'plan_entries' | 'meal_menu_items',
  parent: { meal_plan_id: string } | { menu_id: string },
  rows: readonly NewRow[]
): Promise<boolean> {
  const ids = new Map<string, string>();
  const payload = (r: NewRow) => ({
    ...parent,
    day: r.day,
    slot: r.slot,
    recipe_id: r.recipe_id,
    custom_title: r.custom_title,
    person_ids: r.person_ids,
    guest_count: r.guest_count,
    assigned_cook: r.assigned_cook,
    cook_part: r.cook_part,
    instructions: r.instructions,
    position: r.position,
    leftover_of:
      r.leftover_of === null ? null : 'id' in r.leftover_of ? r.leftover_of.id : (ids.get(r.leftover_of.key) ?? null),
  });
  const dishes = rows.filter((r) => r.leftover_of === null || 'id' in r.leftover_of);
  const leftovers = rows.filter((r) => r.leftover_of !== null && 'key' in r.leftover_of);
  if (dishes.length > 0) {
    const { data, error } = await supabase.from(table).insert(dishes.map(payload)).select('id');
    if (error || !data) return false;
    // Postgres returns inserted rows in the order given.
    (data as { id: string }[]).forEach((d, i) => ids.set(dishes[i]!.key, d.id));
  }
  const linked = leftovers.filter((r) => r.leftover_of && 'key' in r.leftover_of && ids.has(r.leftover_of.key));
  if (linked.length > 0) {
    const { error } = await supabase.from(table).insert(linked.map(payload));
    if (error) return false;
  }
  return true;
}

/** Save rows as a new menu. Returns the menu id, or null on failure. */
export async function saveMenu(householdId: string, name: string, rows: readonly NewRow[]): Promise<string | null> {
  const { data, error } = await supabase
    .from('meal_menus')
    .insert({ household_id: householdId, name: name.trim() })
    .select('id')
    .single();
  if (error || !data) return null;
  const id = (data as { id: string }).id;
  if (!(await insertRows('meal_menu_items', { menu_id: id }, rows))) {
    await supabase.from('meal_menus').delete().eq('id', id);
    return null;
  }
  return id;
}

export async function deleteMenu(id: string): Promise<boolean> {
  const { error } = await supabase.from('meal_menus').delete().eq('id', id);
  return !error;
}
