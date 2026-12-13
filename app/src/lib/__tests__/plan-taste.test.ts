import { applyLimitSwaps, dishFlags, lineBreaks, limitPenalty, parseLimits, swapFor, type FoodLimit } from '@/lib/food-limits';
import { dishGroups, healthReport, healthSwaps, type DishGroups } from '@/lib/healthy-week';
import { buildHabits, habitBonus, isUsualAt, parsePins, usualInfo, withPin } from '@/lib/plan-habits';
import { parseRoutine } from '@/lib/plan-routine';

const lactose = (level: FoodLimit['level']): FoodLimit => ({ group: 'lactose', level });

describe('food limits', () => {
  it('parses limits and defaults lactose to lactose-free OK', () => {
    expect(parseLimits([{ group: 'lactose' }, { group: 'nuts', level: 'small_ok' }, { group: 'nope' }, 'x'])).toEqual([
      { group: 'lactose', level: 'lactose_free_ok' },
      { group: 'nuts', level: 'none' },
    ]);
    expect(parseLimits(undefined)).toEqual([]);
  });

  it('flags dairy by level, in several languages', () => {
    const lf = lactose('lactose_free_ok');
    expect(lineBreaks(lf, '250 g ricotta')).toBe(true);
    expect(lineBreaks(lf, '2 cuillères de crème fraîche')).toBe(true);
    expect(lineBreaks(lf, '40 g de mantequilla')).toBe(true);
    expect(lineBreaks(lf, '40 g parmesan')).toBe(false);
    expect(lineBreaks(lf, '200 ml lait sans lactose')).toBe(false);
    expect(lineBreaks(lf, '400 ml coconut milk')).toBe(false);
    expect(lineBreaks(lf, '3 tomates')).toBe(false);
    const small = lactose('small_ok');
    expect(lineBreaks(small, '20 g butter')).toBe(false);
    expect(lineBreaks(small, '100 g feta')).toBe(false);
    expect(lineBreaks(small, '200 ml cream')).toBe(true);
    const none = lactose('none');
    expect(lineBreaks(none, '40 g parmesan')).toBe(true);
  });

  it('suggests swaps', () => {
    expect(swapFor(lactose('lactose_free_ok'), 'ricotta')).toBe('lactose-free ricotta');
    expect(swapFor(lactose('lactose_free_ok'), 'butter')).toBe('olive oil');
    expect(swapFor({ group: 'nuts', level: 'none' }, 'almonds')).toBeNull();
    expect(swapFor({ group: 'gluten', level: 'none' }, 'spaghetti')).toBe('gluten-free spaghetti');
  });

  it('builds flags, penalties and a swapped ingredient list', () => {
    const ingredients = [
      { raw: '250 g ricotta', quantity: 250, unit: 'g', name: 'ricotta', group: null, fodmap: null },
      { raw: '40 g parmesan', quantity: 40, unit: 'g', name: 'parmesan', group: null, fodmap: null },
      { raw: '300 g pasta', quantity: 300, unit: 'g', name: 'pasta', group: null, fodmap: null },
    ];
    const flags = dishFlags([{ personId: 'r', name: 'Ruben', limits: [lactose('lactose_free_ok')] }], ingredients);
    expect(flags).toHaveLength(1);
    expect(flags[0].hits.map((h) => h.name)).toEqual(['ricotta']);
    expect(flags[0].fixable).toBe(true);
    expect(limitPenalty(flags)).toBe(-150);
    expect(limitPenalty([])).toBe(0);
    const swapped = applyLimitSwaps(ingredients, flags);
    expect(swapped[0]).toMatchObject({ name: 'lactose-free ricotta', raw: '250 g lactose-free ricotta' });
    expect(swapped[1]).toBe(ingredients[1]);
    const nuts = dishFlags([{ personId: 'm', name: 'Marc', limits: [{ group: 'nuts', level: 'none' }] }], [
      { raw: '50 g almendras', name: 'almendras' },
    ]);
    expect(limitPenalty(nuts)).toBe(-3000);
  });
});

describe('plan habits', () => {
  const rows = [
    ...['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'].map((w) => ({ recipe_id: 'pasta', week_start: w, day: 2, slot: 'lunch' as const })),
    { recipe_id: 'tacos', week_start: '2026-10-05', day: 3, slot: 'dinner' as const },
    { recipe_id: 'old', week_start: '2026-12-14', day: 2, slot: 'lunch' as const },
  ];
  const index = buildHabits(rows, '2026-12-14');

  it('learns what is usual at a day and meal', () => {
    expect(index.weeks).toEqual(['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26']);
    expect(usualInfo(index, 'pasta', 2, 'lunch')).toMatchObject({ count: 4, weeks: 4, usual: true });
    expect(usualInfo(index, 'pasta', 2, 'dinner').usual).toBe(false);
    expect(usualInfo(index, 'tacos', 3, 'dinner').usual).toBe(false);
    expect(usualInfo(index, 'old', 2, 'lunch').count).toBe(0);
  });

  it('scores usual, pinned and muted dishes', () => {
    expect(habitBonus(index, [], [], 'pasta', 2, 'lunch')).toBe(900);
    expect(habitBonus(index, [], [], 'tacos', 3, 'dinner')).toBe(40);
    expect(habitBonus(index, [{ recipeId: 'x', day: 0, slot: 'lunch' }], [], 'x', 0, 'lunch')).toBe(2500);
    const mutes = [{ recipeId: 'pasta', day: 2, slot: 'lunch' as const }];
    expect(habitBonus(index, [], mutes, 'pasta', 2, 'lunch')).toBe(0);
    expect(isUsualAt(index, [], mutes, 'pasta', 2, 'lunch')).toBe(false);
  });

  it('parses pins and keeps them unique', () => {
    expect(parsePins([{ recipeId: 'a', day: 2, slot: 'lunch' }, { recipeId: 'a', day: 2, slot: 'lunch' }, { recipeId: 'b', day: 9, slot: 'lunch' }])).toEqual([
      { recipeId: 'a', day: 2, slot: 'lunch' },
    ]);
    expect(withPin([{ recipeId: 'a', day: 2, slot: 'lunch' }], { recipeId: 'a', day: 2, slot: 'lunch' })).toHaveLength(1);
    const routine = parseRoutine({ habitPins: [{ recipeId: 'a', day: 1, slot: 'dinner' }] });
    expect(routine.habitPins).toHaveLength(1);
    expect(routine.healthyWeek).toBe(true);
  });
});

describe('healthy week', () => {
  const g = (over: Partial<DishGroups>): DishGroups => ({
    fish: false,
    meat: false,
    poultry: false,
    pulses: false,
    processed: false,
    veg: true,
    ...over,
  });

  it('finds the food groups of a dish', () => {
    expect(dishGroups({ title: 'Chana masala', category: 'legume', ingredients: ['400 g garbanzos', '2 tomates'] })).toMatchObject({
      pulses: true,
      veg: true,
      meat: false,
    });
    expect(dishGroups({ title: 'Ensalada judías, patatas y jamón', category: null, ingredients: ['jamón serrano'] })).toMatchObject({
      processed: true,
      meat: true,
      veg: true,
    });
    expect(dishGroups({ title: 'Grilled chicken', category: 'meat', ingredients: ['chicken thighs'] })).toMatchObject({ poultry: true });
    expect(dishGroups({ title: 'Haricots verts', category: null, ingredients: ['haricots verts'] }).pulses).toBe(false);
  });

  it('reports the targets and suggests swaps', () => {
    const meals = [
      { day: 0, slot: 'lunch' as const, dishes: [g({ meat: true })] },
      { day: 0, slot: 'dinner' as const, dishes: [g({ fish: true })] },
      { day: 1, slot: 'lunch' as const, dishes: [g({ pulses: true })] },
      { day: 1, slot: 'dinner' as const, dishes: [g({ meat: true, veg: false })] },
    ];
    const report = healthReport(meals);
    expect(report.lines.find((l) => l.target === 'pulses')).toMatchObject({ count: 1, ok: false });
    expect(report.lines.find((l) => l.target === 'meat')).toMatchObject({ count: 2, ok: true });
    expect(report.noVeg).toEqual([{ day: 1, slot: 'dinner' }]);
    const groups: Record<string, DishGroups> = { m1: g({ meat: true }), m2: g({ meat: true }), lentils: g({ pulses: true }) };
    const swaps = healthSwaps(
      report,
      [
        { day: 0, slot: 'lunch', recipeId: 'm1', usual: true },
        { day: 1, slot: 'dinner', recipeId: 'm2', usual: false },
      ],
      (id) => groups[id] ?? null,
      (_cell, want) => (want(groups.lentils) ? 'lentils' : null)
    );
    expect(swaps[0]).toMatchObject({ target: 'pulses', day: 1, slot: 'dinner', fromId: 'm2', toId: 'lentils' });
  });
});

describe('health chip labels', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { healthChipLabel } = require('@/components/plan-taste-sheets');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { taste } = require('@/lib/i18n/taste');
  it('reads like the mockup', () => {
    const t = taste.en;
    expect(healthChipLabel(t, { target: 'pulses', count: 3, of: 4, ok: false })).toBe('Pulses 3 of 4');
    expect(healthChipLabel(t, { target: 'fish', count: 3, of: 3, ok: true })).toBe('Fish 3 ✓');
    expect(healthChipLabel(t, { target: 'meat', count: 4, of: 3, ok: false })).toBe('Meat 4, max 3');
    expect(healthChipLabel(t, { target: 'veg', count: 14, of: 14, ok: true })).toBe('Veg every meal ✓');
  });
});
