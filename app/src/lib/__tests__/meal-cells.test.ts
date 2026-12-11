import { buildCells, type EntryRow, type RecipeLite } from '@/lib/meal-cells';

const recipes = new Map<string, RecipeLite>([
  ['salmon', { id: 'salmon', title: 'Miso salmon', cover_image_path: 'salmon.jpg' }],
]);
const base = { meal_plan_id: 'w', day: 3, slot: 'dinner' as const, assigned_cook: 'family' as const, person_ids: [], guest_count: 0 };

describe('buildCells ordering', () => {
  it('puts the lowest-position dish first even when the query returns the side first', () => {
    const entries: EntryRow[] = [
      { ...base, recipe_id: null, custom_title: 'Mongetes i arros', position: 1 },
      { ...base, recipe_id: 'salmon', custom_title: null, position: 0 },
    ];
    const [cell] = buildCells(entries, recipes, 3, 'Recipe', new Map());
    expect(cell.titles).toEqual(['Miso salmon', 'Mongetes i arros']);
    expect(cell.covers[0]).toBe('salmon.jpg');
    expect(cell.dishRecipeIds).toEqual(['salmon', null]);
    expect(cell.dishes).toHaveLength(1);
    expect(cell.dishes[0]).toMatchObject({ title: 'Miso salmon', sides: ['Mongetes i arros'] });
  });

  it('keeps an empty cell for a slot whose rows have no recipe or title', () => {
    const entries: EntryRow[] = [{ ...base, recipe_id: null, custom_title: null, position: 0 }];
    const cells = buildCells(entries, recipes, 3, 'Recipe', new Map());
    expect(cells).toHaveLength(1);
    expect(cells[0].titles).toEqual([]);
  });
});
