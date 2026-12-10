const mockRange = jest.fn();

jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('@/lib/supabase', () => {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'not', 'order']) q[m] = () => q;
  q.range = (from: number, to: number) => mockRange(from, to);
  return { supabase: { from: () => q } };
});

import { _fetchers, householdKeys, markRecipesChanged, queryClient } from '@/lib/household-data';

beforeEach(() => mockRange.mockReset());

describe('household data fetchers', () => {
  it('pages past the 1000-row cap', async () => {
    const page = (n: number, offset: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `r${offset + i}`, title: 't' }));
    mockRange
      .mockResolvedValueOnce({ data: page(1000, 0), error: null })
      .mockResolvedValueOnce({ data: page(3, 1000), error: null });
    const rows = await _fetchers.fetchRecipes('hh');
    expect(rows).toHaveLength(1003);
    expect(mockRange).toHaveBeenNthCalledWith(1, 0, 999);
    expect(mockRange).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it('flattens plan history to recipe + week', async () => {
    mockRange.mockResolvedValueOnce({
      data: [{ id: 'e1', recipe_id: 'r1', meal_plans: { household_id: 'hh', week_start: '2026-12-07' } }],
      error: null,
    });
    await expect(_fetchers.fetchPlanHistory('hh')).resolves.toEqual([
      { recipe_id: 'r1', week_start: '2026-12-07' },
    ]);
  });

  it('throws on a query error so the cached data is kept', async () => {
    mockRange.mockResolvedValueOnce({ data: null, error: new Error('boom') });
    await expect(_fetchers.fetchRecipes('hh')).rejects.toThrow('boom');
  });
});

describe('markRecipesChanged', () => {
  it('marks every household recipe query stale and leaves others alone', async () => {
    queryClient.setQueryData(householdKeys.recipes('hh'), []);
    queryClient.setQueryData(householdKeys.persons('hh'), []);
    markRecipesChanged();
    expect(queryClient.getQueryState(householdKeys.recipes('hh'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(householdKeys.persons('hh'))?.isInvalidated).toBe(false);
    queryClient.clear();
  });
});
