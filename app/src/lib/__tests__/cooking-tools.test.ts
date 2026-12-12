import { cookStats, entryDate, sortRecipes, todayKey } from '@/lib/cook-history';
import { currentStep, usableProgress } from '@/lib/cook-progress';
import { effectiveFactor, formatFactor, scalePresets } from '@/lib/quick-scale';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

describe('cook history', () => {
  it('turns a week + day into a local date, across month ends', () => {
    expect(entryDate('2026-11-30', 0)).toBe('2026-11-30');
    expect(entryDate('2026-11-30', 3)).toBe('2026-12-03');
    expect(todayKey(new Date(2026, 11, 12, 23, 30))).toBe('2026-12-12');
  });

  it('counts one cook per day and ignores future days', () => {
    const stats = cookStats(
      [
        { recipe_id: 'a', week_start: '2026-11-30', day: 0 },
        { recipe_id: 'a', week_start: '2026-11-30', day: 0 }, // lunch + dinner
        { recipe_id: 'a', week_start: '2026-12-07', day: 2 },
        { recipe_id: 'a', week_start: '2026-12-14', day: 1 }, // planned, not cooked yet
        { recipe_id: 'b', week_start: '2026-12-07', day: 6 }, // Sunday 13th: future
      ],
      '2026-12-12'
    );
    expect(stats.get('a')).toEqual({ count: 2, last: '2026-12-09' });
    expect(stats.has('b')).toBe(false);
  });

  it('sorts stably, keeping newest-first for ties', () => {
    const items = [
      { id: 'new', prep_minutes: 10, cook_minutes: 30 },
      { id: 'mid', prep_minutes: 5, cook_minutes: 5 },
      { id: 'old', prep_minutes: null, cook_minutes: null },
    ];
    const ratings = new Map([
      ['mid', 5],
      ['old', 5],
    ]);
    const stats = new Map([
      ['new', { count: 1, last: '2026-12-01' }],
      ['old', { count: 4, last: '2026-10-01' }],
    ]);
    const ids = (s: Parameters<typeof sortRecipes>[1]) => sortRecipes(items, s, ratings, stats).map((r) => r.id);
    expect(ids('recent')).toEqual(['new', 'mid', 'old']);
    expect(ids('rated')).toEqual(['mid', 'old', 'new']);
    expect(ids('cooked')).toEqual(['old', 'new', 'mid']);
    expect(ids('stale')).toEqual(['old', 'new', 'mid']);
    expect(ids('quick')).toEqual(['mid', 'new', 'old']);
  });
});

describe('quick scale', () => {
  it('lets a pick win over the plan, with ×1 meaning as saved', () => {
    expect(effectiveFactor(null, 1.5)).toBe(1.5);
    expect(effectiveFactor(2, 1.5)).toBe(2);
    expect(effectiveFactor(1, 1.5)).toBeNull();
    expect(effectiveFactor(null, null)).toBeNull();
  });

  it('formats factors and presets', () => {
    expect(formatFactor(0.5)).toBe('½');
    expect(formatFactor(1.3333)).toBe('1.33');
    expect(scalePresets([3, 2, 3, 0, 2.5, 6])).toEqual([2, 3, 6]);
  });
});

describe('cook progress', () => {
  const saved = {
    day: '2026-12-12',
    ingredients: [0],
    steps: [0, 1],
    ingredientCount: 5,
    stepCount: 4,
    updatedAt: 1,
  };

  it('keeps today’s progress only while the recipe is unchanged', () => {
    expect(usableProgress(saved, '2026-12-12', 5, 4)).toBe(saved);
    expect(usableProgress(saved, '2026-12-13', 5, 4)).toBeNull();
    expect(usableProgress(saved, '2026-12-12', 6, 4)).toBeNull();
    expect(usableProgress(null, '2026-12-12', 5, 4)).toBeNull();
  });

  it('finds the first step not done', () => {
    expect(currentStep(new Set([0, 1]), 4)).toBe(2);
    expect(currentStep(new Set([0, 1, 2, 3]), 4)).toBe(3);
    expect(currentStep(new Set(), 0)).toBe(0);
  });
});
