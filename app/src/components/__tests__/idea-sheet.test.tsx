import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { ThemeProvider } from '@/lib/theme';

import { IdeaSheet } from '../idea-sheet';

const mockDeletes: { table: string; id: unknown }[] = [];
const mockIdeas = Array.from({ length: 7 }, (_, i) => ({
  id: `idea-${i + 1}`,
  household_id: 'hh-1',
  week_start: '2026-11-16',
  recipe_id: i === 0 ? 'r1' : null,
  custom_title: i === 0 ? null : `Dish ${i + 1}`,
  note: i === 1 ? 'when Marta visits' : null,
  created_by: null,
  created_at: `2026-11-1${i}T10:00:00Z`,
}));

jest.mock('@/lib/auth', () => ({ useHousehold: () => ({ householdId: 'hh-1' }) }));
jest.mock('@/lib/supabase', () => {
  // Chainable query stub. plan_ideas answers with the week's ideas, recipes with one recipe.
  const builder = (table: string) => {
    const filters: Record<string, unknown> = {};
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'in', 'gte', 'order', 'update']) q[m] = () => q;
    q.eq = (col: string, val: unknown) => {
      filters[col] = val;
      return q;
    };
    let deleting = false;
    q.delete = () => {
      deleting = true;
      return q;
    };
    q.maybeSingle = () => Promise.resolve({ data: null, error: null });
    q.insert = () => Object.assign(Promise.resolve({ error: null }), q);
    q.then = (resolve: (v: unknown) => void) => {
      if (deleting) {
        mockDeletes.push({ table, id: filters.id });
        return resolve({ error: null });
      }
      if (table === 'plan_ideas')
        return resolve({ data: mockIdeas.filter((i) => i.week_start === filters.week_start), error: null });
      if (table === 'recipes')
        return resolve({ data: [{ id: 'r1', title: 'Arroz chaufa', recipe_translations: [] }], error: null });
      return resolve({ data: table === 'persons' ? [] : null, error: null, count: 0 });
    };
    return q;
  };
  return { supabase: { from: (table: string) => builder(table) } };
});

describe('IdeaSheet saved ideas', () => {
  beforeEach(() => {
    mockDeletes.length = 0;
    // Thursday 12 Nov 2026: "Next week" = week of 16 Nov, the sheet's default.
    jest.useFakeTimers({ now: new Date(2026, 10, 12, 12, 0), doNotFake: ['nextTick', 'setImmediate'] });
  });
  afterEach(() => jest.useRealTimers());

  const renderSheet = (onSaved = jest.fn()) =>
    render(
      <ThemeProvider>
        <IdeaSheet visible onClose={() => {}} onSaved={onSaved} />
      </ThemeProvider>
    );

  it('lists the chosen week’s ideas, five first, then all', async () => {
    const { findByText, getByText, queryByText } = renderSheet();
    expect(await findByText('Already saved for this week · 7')).toBeTruthy();
    expect(await findByText('Arroz chaufa')).toBeTruthy();
    expect(getByText('when Marta visits')).toBeTruthy();
    expect(queryByText('Dish 6')).toBeNull();

    fireEvent.press(getByText('Show all 7'));
    expect(getByText('Dish 7')).toBeTruthy();
    expect(getByText('Show fewer')).toBeTruthy();
  });

  it('shows no list for a week without ideas', async () => {
    const { findByText, getByText, queryByText } = renderSheet();
    await findByText('Already saved for this week · 7');
    fireEvent.press(getByText('This week'));
    await waitFor(() => expect(queryByText(/Already saved for this week/)).toBeNull());
  });

  it('opens the plan sheet for an idea', async () => {
    const { findByLabelText, getByText } = renderSheet();
    fireEvent.press(await findByLabelText('Plan Arroz chaufa on a day'));
    expect(getByText('Add to plan')).toBeTruthy();
  });

  it('removes an idea after ··· then Remove', async () => {
    const onSaved = jest.fn();
    const { findByLabelText, getByLabelText } = renderSheet(onSaved);
    fireEvent.press(await findByLabelText('More for Dish 2'));
    await act(async () => {
      fireEvent.press(getByLabelText('Remove idea Dish 2'));
    });
    expect(mockDeletes).toEqual([{ table: 'plan_ideas', id: 'idea-2' }]);
    expect(onSaved).toHaveBeenCalled();
  });
});
