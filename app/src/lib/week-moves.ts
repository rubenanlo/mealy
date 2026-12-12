// Pure helpers for the week page's Select mode and Rearrange (week-plan
// ideas from Paprika, board 2) and for menus (board 3).
//
// The unit is always a whole meal slot: its main, sides, other dishes and
// plates move together. Leftover rows stay linked to the dish they come
// from; a move that would put leftovers at or before their dish is flagged
// so the page can ask first.

import { awayIds, slotEntries, type CookType, type MealSlot, type PlanAbsence, type PlanEntry } from '@/lib/plan';
import { isPastDay } from '@/lib/plan-ideas';
import { everyoneAway, splitSlot } from '@/lib/week-page';

export interface Cell {
  day: number;
  slot: MealSlot;
}

export const cellKey = (c: Cell) => `${c.day}-${c.slot}`;
/** Order of meals in a week: Mon lunch = 0, Mon dinner = 1, … Sun dinner = 13. */
export const cellOrder = (c: Cell) => c.day * 2 + (c.slot === 'lunch' ? 0 : 1);
const sameCell = (a: Cell, b: Cell) => a.day === b.day && a.slot === b.slot;

type Row = Pick<PlanEntry, 'id' | 'day' | 'slot' | 'position'> & { leftover_of?: string | null; person_ids?: string[] };

/** A slot that can take meals: not in the past and someone is home. */
export function canTakeMeals(
  weekIso: string,
  cell: Cell,
  absences: readonly PlanAbsence[],
  eaterIds: readonly string[],
  now: Date = new Date()
): boolean {
  return !isPastDay(weekIso, cell.day, now) && !everyoneAway(absences, cell.day, cell.slot, eaterIds);
}

export interface MovePlan {
  /** New day/slot for each moved row. */
  updates: { id: string; day: number; slot: MealSlot }[];
  /** Leftover rows that would end up at or before the dish they come from. */
  leftoversFirst: string[];
}

/**
 * Move the meals in `sources[i]` to `targets[i]`. A target that already
 * holds a meal (and isn't moving itself) swaps: its meal goes to a slot the
 * moving meals left, in order. Same length lists; a target equal to its
 * source is a no-op.
 */
export function planMove<T extends Row>(entries: readonly T[], sources: readonly Cell[], targets: readonly Cell[]): MovePlan {
  if (sources.length !== targets.length) throw new Error('Each meal needs one place to go.');
  const dest = new Map<string, Cell>();
  sources.forEach((s, i) => dest.set(cellKey(s), targets[i]!));
  // Slots the moving meals leave and nobody moves into: where swapped meals go.
  const freed = sources.filter((s) => !targets.some((t) => sameCell(t, s)));
  let next = 0;
  for (const t of targets) {
    if (sources.some((s) => sameCell(s, t))) continue;
    if (slotEntries([...entries], t.day, t.slot).length === 0) continue;
    const to = freed[next++];
    if (to) dest.set(cellKey(t), to);
  }
  const updates: MovePlan['updates'] = [];
  const newCell = new Map<string, Cell>();
  for (const e of entries) {
    const to = dest.get(cellKey(e));
    const cell = to ?? { day: e.day, slot: e.slot };
    newCell.set(e.id, cell);
    if (to && !sameCell(to, e)) updates.push({ id: e.id, day: to.day, slot: to.slot });
  }
  const leftoversFirst = entries
    .filter((e) => e.leftover_of && newCell.has(e.leftover_of))
    .filter((e) => updates.some((u) => u.id === e.id || u.id === e.leftover_of))
    .filter((e) => cellOrder(newCell.get(e.id)!) <= cellOrder(newCell.get(e.leftover_of!)!))
    .map((e) => e.id);
  return { updates, leftoversFirst };
}

/** Rows a removal takes: the slots' own rows plus leftovers eaten from them elsewhere. */
export function removalIds<T extends Row>(entries: readonly T[], cells: readonly Cell[]): string[] {
  const own = entries.filter((e) => cells.some((c) => sameCell(c, e))).map((e) => e.id);
  const fed = entries.filter((e) => e.leftover_of && own.includes(e.leftover_of)).map((e) => e.id);
  return [...new Set([...own, ...fed])];
}

/** The cooked dishes (main and other dishes, not sides or leftovers) of the slots, for "To ideas". */
export function ideaDishes<T extends Row & Pick<PlanEntry, 'recipe_id' | 'custom_title'>>(
  entries: readonly T[],
  cells: readonly Cell[]
): { recipe_id: string | null; custom_title: string | null }[] {
  const out: { recipe_id: string | null; custom_title: string | null }[] = [];
  const seen = new Set<string>();
  for (const c of cells) {
    const { main, plates } = splitSlot([...entries], c.day, c.slot);
    for (const dish of [main, ...plates.map((p) => p.dish)]) {
      if (!dish || dish.leftover_of) continue;
      const key = dish.recipe_id ?? `t:${dish.custom_title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ recipe_id: dish.recipe_id, custom_title: dish.recipe_id ? null : dish.custom_title });
    }
  }
  return out;
}

/** The fields a copied, moved or saved meal row carries. */
export type MealRow = Pick<
  PlanEntry,
  'day' | 'slot' | 'recipe_id' | 'custom_title' | 'person_ids' | 'guest_count' | 'assigned_cook' | 'position'
> & { id: string; cook_part?: boolean | null; instructions?: string | null; leftover_of?: string | null };

export interface NewRow {
  /** Temporary key, so a leftovers row can point at a dish inserted in the same batch. */
  key: string;
  day: number;
  slot: MealSlot;
  recipe_id: string | null;
  custom_title: string | null;
  person_ids: string[];
  guest_count: number;
  assigned_cook: CookType;
  cook_part: boolean;
  instructions: string | null;
  position: number;
  /** Key of a dish in the same batch, or the id of an existing row. */
  leftover_of: { key: string } | { id: string } | null;
}

/**
 * Copy the meals of `sources[i]` into the empty slot `targets[i]`. A
 * leftovers row keeps eating from its dish while that dish comes before it;
 * otherwise it's left out (those people show "+ Add a dish for …").
 */
export function planCopy(entries: readonly MealRow[], sources: readonly Cell[], targets: readonly Cell[]): NewRow[] {
  const rows: NewRow[] = [];
  sources.forEach((source, i) => {
    const target = targets[i]!;
    for (const e of slotEntries([...entries], source.day, source.slot)) {
      let leftover: NewRow['leftover_of'] = null;
      if (e.leftover_of) {
        const from = entries.find((x) => x.id === e.leftover_of);
        if (!from || cellOrder(from) >= cellOrder(target)) continue;
        leftover = { id: from.id };
      }
      rows.push({ ...toNewRow(e, target), key: `${i}:${e.id}`, leftover_of: leftover });
    }
  });
  return rows;
}

function toNewRow(e: MealRow, cell: Cell): NewRow {
  return {
    key: e.id,
    day: cell.day,
    slot: cell.slot,
    recipe_id: e.recipe_id,
    custom_title: e.recipe_id ? null : e.custom_title,
    person_ids: [...e.person_ids],
    guest_count: e.guest_count,
    assigned_cook: e.assigned_cook,
    cook_part: !!e.cook_part,
    instructions: e.instructions ?? null,
    position: e.position,
    leftover_of: null,
  };
}

// ---------- menus ----------

export interface MenuItem extends MealRow {
  menu_id?: string;
}

export interface Menu {
  id: string;
  name: string;
  items: MenuItem[];
}

/** Menu items saved from a week: every row, leftovers linked within the menu. */
export function menuItemsFromWeek(entries: readonly MealRow[]): NewRow[] {
  const ids = new Set(entries.map((e) => e.id));
  return entries
    .filter((e) => !e.leftover_of || ids.has(e.leftover_of))
    .map((e) => ({
      ...toNewRow(e, e),
      key: e.id,
      leftover_of: e.leftover_of ? { key: e.leftover_of } : null,
    }));
}

/** "5 dinners", "3 lunches + 4 dinners": how many meal slots a menu fills. */
export function menuShape(items: readonly Pick<MealRow, 'day' | 'slot'>[]): { lunches: number; dinners: number } {
  const cells = new Set(items.map(cellKey));
  let lunches = 0;
  let dinners = 0;
  for (const key of cells) {
    if (key.endsWith('lunch')) lunches += 1;
    else dinners += 1;
  }
  return { lunches, dinners };
}

export type MenuSlotState = 'add' | 'planned' | 'out' | 'past';

export interface MenuSlot extends Cell {
  /** The slot's dish rows from the menu (main first). */
  items: MenuItem[];
  state: MenuSlotState;
}

/**
 * Lay a menu onto a week from its Monday: one row per meal slot it fills,
 * marked planned (already has a meal), out (everyone away), past, or add.
 */
export function layMenu(
  menu: Menu,
  weekIso: string,
  entries: readonly Pick<PlanEntry, 'day' | 'slot' | 'position'>[],
  absences: readonly PlanAbsence[],
  eaterIds: readonly string[],
  now: Date = new Date()
): MenuSlot[] {
  const cells = new Map<string, MenuSlot>();
  for (const item of [...menu.items].sort((a, b) => cellOrder(a) - cellOrder(b) || a.position - b.position)) {
    const key = cellKey(item);
    if (!cells.has(key)) {
      const state: MenuSlotState = isPastDay(weekIso, item.day, now)
        ? 'past'
        : everyoneAway(absences, item.day, item.slot, eaterIds)
          ? 'out'
          : slotEntries([...entries], item.day, item.slot).length > 0
            ? 'planned'
            : 'add';
      cells.set(key, { day: item.day, slot: item.slot, items: [], state });
    }
    cells.get(key)!.items.push(item);
  }
  return [...cells.values()].sort((a, b) => cellOrder(a) - cellOrder(b));
}

/**
 * Rows to insert for the chosen menu slots. People away at a meal are left
 * off it, as when you add one; a dish left with nobody is dropped. A
 * leftovers item comes along only if the dish it eats from is added too.
 */
export function menuRows(
  slots: readonly MenuSlot[],
  absences: readonly PlanAbsence[],
  eaterIds: readonly string[]
): NewRow[] {
  const chosen = new Set(slots.flatMap((s) => s.items.map((i) => i.id)));
  const rows: NewRow[] = [];
  const kept = new Set<string>();
  // Dishes first, so leftovers can check their dish made it.
  const all = slots.flatMap((s) => s.items);
  const ordered = [...all.filter((i) => !i.leftover_of), ...all.filter((i) => i.leftover_of)];
  for (const item of ordered) {
    if (item.leftover_of && (!chosen.has(item.leftover_of) || !kept.has(item.leftover_of))) continue;
    const away = awayIds(absences, item.day, item.slot);
    let personIds = item.person_ids;
    if (personIds.length > 0) {
      personIds = personIds.filter((id) => !away.has(id));
      if (personIds.length === 0) continue;
    } else if (away.size > 0) {
      personIds = eaterIds.filter((id) => !away.has(id));
    }
    kept.add(item.id);
    rows.push({
      ...toNewRow(item, item),
      key: item.id,
      person_ids: personIds,
      leftover_of: item.leftover_of ? { key: item.leftover_of } : null,
    });
  }
  return rows;
}
