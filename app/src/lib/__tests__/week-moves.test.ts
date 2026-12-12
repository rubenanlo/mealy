import type { PlanAbsence } from '../plan';
import {
  canTakeMeals,
  ideaDishes,
  layMenu,
  menuItemsFromWeek,
  menuRows,
  menuShape,
  planCopy,
  planMove,
  removalIds,
  type MealRow,
  type Menu,
} from '../week-moves';

const row = (id: string, day: number, slot: 'lunch' | 'dinner', extra: Partial<MealRow> = {}): MealRow => ({
  id,
  day,
  slot,
  recipe_id: `r-${id}`,
  custom_title: null,
  person_ids: [],
  guest_count: 0,
  assigned_cook: 'family',
  position: 0,
  leftover_of: null,
  ...extra,
});

const WEEK = '2026-12-14'; // Monday
const MONDAY = new Date(2026, 11, 14, 9);

describe('planMove', () => {
  it('moves a whole slot (main, side and plate) together', () => {
    const entries = [
      row('main', 0, 'dinner'),
      row('side', 0, 'dinner', { position: 1 }),
      row('plate', 0, 'dinner', { position: 2, person_ids: ['m'] }),
      row('other', 1, 'lunch'),
    ];
    const { updates } = planMove(entries, [{ day: 0, slot: 'dinner' }], [{ day: 2, slot: 'dinner' }]);
    expect(updates.map((u) => u.id).sort()).toEqual(['main', 'plate', 'side']);
    expect(updates.every((u) => u.day === 2 && u.slot === 'dinner')).toBe(true);
  });

  it('swaps with a taken slot', () => {
    const entries = [row('a', 0, 'lunch'), row('b', 1, 'lunch')];
    const { updates } = planMove(entries, [{ day: 0, slot: 'lunch' }], [{ day: 1, slot: 'lunch' }]);
    expect(updates).toEqual(
      expect.arrayContaining([
        { id: 'a', day: 1, slot: 'lunch' },
        { id: 'b', day: 0, slot: 'lunch' },
      ])
    );
  });

  it('moves several meals, swapping a taken target into a freed slot', () => {
    const entries = [row('a', 0, 'lunch'), row('b', 0, 'dinner'), row('c', 3, 'dinner')];
    const { updates } = planMove(
      entries,
      [
        { day: 0, slot: 'lunch' },
        { day: 0, slot: 'dinner' },
      ],
      [
        { day: 3, slot: 'lunch' },
        { day: 3, slot: 'dinner' },
      ]
    );
    const at = (id: string) => updates.find((u) => u.id === id);
    expect(at('a')).toMatchObject({ day: 3, slot: 'lunch' });
    expect(at('b')).toMatchObject({ day: 3, slot: 'dinner' });
    expect(at('c')).toMatchObject({ day: 0, slot: 'lunch' });
  });

  it('flags leftovers that would come before their dish', () => {
    const entries = [row('salmon', 1, 'dinner'), row('left', 2, 'dinner', { leftover_of: 'salmon', person_ids: ['m'] })];
    expect(planMove(entries, [{ day: 1, slot: 'dinner' }], [{ day: 4, slot: 'dinner' }]).leftoversFirst).toEqual(['left']);
    expect(planMove(entries, [{ day: 1, slot: 'dinner' }], [{ day: 0, slot: 'dinner' }]).leftoversFirst).toEqual([]);
  });

  it('needs one target per meal', () => {
    expect(() => planMove([], [{ day: 0, slot: 'lunch' }], [])).toThrow();
  });
});

describe('removal and ideas', () => {
  it('removes leftovers eaten from a removed dish', () => {
    const entries = [row('salmon', 1, 'dinner'), row('left', 2, 'dinner', { leftover_of: 'salmon' }), row('x', 3, 'lunch')];
    expect(removalIds(entries, [{ day: 1, slot: 'dinner' }]).sort()).toEqual(['left', 'salmon']);
  });

  it('sends the main and other dishes to ideas, not sides or leftovers', () => {
    const entries = [
      row('main', 0, 'dinner'),
      row('side', 0, 'dinner', { position: 1 }),
      row('plate', 0, 'dinner', { position: 2, person_ids: ['m'], recipe_id: null, custom_title: 'Pasta' }),
    ];
    // The main has no person list, so the plate overlaps it and reads as a side.
    expect(ideaDishes(entries, [{ day: 0, slot: 'dinner' }])).toEqual([{ recipe_id: 'r-main', custom_title: null }]);
    const split = [row('main', 0, 'dinner', { person_ids: ['r', 'p'] }), row('plate', 0, 'dinner', { position: 1, person_ids: ['m'] })];
    expect(ideaDishes(split, [{ day: 0, slot: 'dinner' }])).toHaveLength(2);
  });
});

describe('planCopy', () => {
  it('copies into the target and keeps leftovers only after their dish', () => {
    const entries = [row('salmon', 1, 'dinner'), row('left', 2, 'dinner', { leftover_of: 'salmon', position: 1 }), row('main', 2, 'dinner')];
    const later = planCopy(entries, [{ day: 2, slot: 'dinner' }], [{ day: 5, slot: 'dinner' }]);
    expect(later.map((r) => r.leftover_of)).toEqual(expect.arrayContaining([{ id: 'salmon' }, null]));
    const earlier = planCopy(entries, [{ day: 2, slot: 'dinner' }], [{ day: 0, slot: 'lunch' }]);
    expect(earlier).toHaveLength(1);
    expect(earlier[0]).toMatchObject({ day: 0, slot: 'lunch', recipe_id: 'r-main' });
  });
});

describe('canTakeMeals', () => {
  it('refuses past slots and slots where everyone is out', () => {
    const absences: PlanAbsence[] = [
      { day: 4, slot: 'dinner', person_id: 'a' },
      { day: 4, slot: 'dinner', person_id: 'b' },
    ];
    const now = new Date(2026, 11, 16, 9); // Wednesday
    expect(canTakeMeals(WEEK, { day: 1, slot: 'dinner' }, absences, ['a', 'b'], now)).toBe(false);
    expect(canTakeMeals(WEEK, { day: 4, slot: 'dinner' }, absences, ['a', 'b'], now)).toBe(false);
    expect(canTakeMeals(WEEK, { day: 4, slot: 'lunch' }, absences, ['a', 'b'], now)).toBe(true);
  });
});

describe('menus', () => {
  const week = [
    row('d0', 0, 'dinner'),
    row('d1', 1, 'dinner', { person_ids: ['r', 'p'] }),
    row('l2', 2, 'dinner', { person_ids: ['m'], leftover_of: 'd1' }),
    row('d2', 2, 'dinner', { person_ids: ['r', 'p'] }),
  ];

  it('saves every row with leftovers linked inside the menu', () => {
    const items = menuItemsFromWeek(week);
    expect(items).toHaveLength(4);
    expect(items.find((i) => i.key === 'l2')?.leftover_of).toEqual({ key: 'd1' });
    expect(menuShape(week)).toEqual({ lunches: 0, dinners: 3 });
  });

  const menu: Menu = { id: 'menu', name: 'Quick weekdays', items: week };

  it('skips planned, everyone-out and past slots', () => {
    const absences: PlanAbsence[] = [
      { day: 2, slot: 'dinner', person_id: 'r' },
      { day: 2, slot: 'dinner', person_id: 'p' },
      { day: 2, slot: 'dinner', person_id: 'm' },
    ];
    const slots = layMenu(menu, WEEK, [{ day: 0, slot: 'dinner', position: 0 }], absences, ['r', 'p', 'm'], MONDAY);
    expect(slots.map((s) => s.state)).toEqual(['planned', 'add', 'out']);
    const later = layMenu(menu, WEEK, [], [], ['r', 'p', 'm'], new Date(2026, 11, 16, 9));
    expect(later.map((s) => s.state)).toEqual(['past', 'past', 'add']);
  });

  it('leaves away people off and drops leftovers whose dish is not added', () => {
    const slots = layMenu(menu, WEEK, [], [{ day: 1, slot: 'dinner', person_id: 'p' }], ['r', 'p', 'm'], MONDAY);
    const tueAndWed = slots.filter((s) => s.day >= 1);
    const rows = menuRows(tueAndWed, [{ day: 1, slot: 'dinner', person_id: 'p' }], ['r', 'p', 'm']);
    expect(rows.find((r) => r.key === 'd1')?.person_ids).toEqual(['r']);
    expect(rows.find((r) => r.key === 'l2')?.leftover_of).toEqual({ key: 'd1' });
    const wedOnly = menuRows(slots.filter((s) => s.day === 2), [], ['r', 'p', 'm']);
    expect(wedOnly.map((r) => r.key)).toEqual(['d2']);
  });

  it('gives a whole-household dish the people home when someone is away', () => {
    const slots = layMenu(menu, WEEK, [], [{ day: 0, slot: 'dinner', person_id: 'm' }], ['r', 'p', 'm'], MONDAY);
    const rows = menuRows(slots.slice(0, 1), [{ day: 0, slot: 'dinner', person_id: 'm' }], ['r', 'p', 'm']);
    expect(rows[0]?.person_ids).toEqual(['r', 'p']);
  });
});
