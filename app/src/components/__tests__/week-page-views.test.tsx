import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { PickRequest } from '@/lib/options';
import { ThemeProvider } from '@/lib/theme';

import { WeekPage } from '../week/week-page';

const mockCalls: { table: string; op: string; payload?: unknown; filter?: unknown[] }[] = [];
let mockPick: PickRequest | null = null;

jest.mock('@/lib/auth', () => ({ useHousehold: () => ({ householdId: 'hh-1' }) }));
jest.mock('@/lib/use-canonical', () => ({ useCanonicalIndex: () => null }));
jest.mock('@/lib/options', () => ({
  ...jest.requireActual('@/lib/options'),
  pickOption: (req: PickRequest) => {
    mockPick = req;
  },
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
  };
});
jest.mock('@/lib/supabase', () => {
  const persons = [
    { id: 'r', name: 'Ruben', is_employee: false, diet_profile: null },
    { id: 'm', name: 'Marc', is_employee: false, diet_profile: null },
  ];
  const plan = { id: 'p1', week_start: '2026-11-16', status: 'draft', employee_notes: [] };
  const entry = (id: string, day: number, slot: string, title: string) => ({
    id,
    meal_plan_id: 'p1',
    day,
    slot,
    recipe_id: null,
    custom_title: title,
    person_ids: [],
    guest_count: 0,
    assigned_cook: 'family',
    position: 0,
    leftover_of: null,
  });
  const entries = [entry('e1', 0, 'lunch', 'Lentejas'), entry('e2', 1, 'dinner', 'Salmón al horno')];
  const builder = (table: string) => {
    const rows =
      table === 'persons'
        ? persons
        : table === 'plan_entries'
          ? entries
          : table === 'meal_plans'
            ? [{ id: 'p1', week_start: '2026-11-16' }]
            : [];
    const q: Record<string, unknown> = {};
    let current: { table: string; op: string; payload?: unknown; filter?: unknown[] } | null = null;
    for (const m of ['select', 'gte', 'lte', 'not', 'order', 'range', 'is', 'limit', 'gt']) q[m] = () => q;
    for (const op of ['update', 'delete', 'insert', 'upsert']) {
      q[op] = (payload?: unknown) => {
        current = { table, op, payload };
        mockCalls.push(current);
        return q;
      };
    }
    q.eq = (...args: unknown[]) => {
      if (current) current.filter = args;
      return q;
    };
    q.in = (...args: unknown[]) => {
      if (current) current.filter = args;
      return q;
    };
    q.maybeSingle = () => Promise.resolve({ data: table === 'meal_plans' ? plan : null, error: null });
    q.single = () => Promise.resolve({ data: null, error: null });
    q.then = (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
    return q;
  };
  return { supabase: { from: (table: string) => builder(table) } };
});

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}>
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <WeekPage />
        </ThemeProvider>
      </SafeAreaProvider>
    </QueryClientProvider>
  );

describe('WeekPage views and select mode', () => {
  beforeEach(() => {
    mockCalls.length = 0;
    mockPick = null;
    // Monday 16 Nov 2026, morning: no meal of the week is past.
    jest.useFakeTimers({ now: new Date(2026, 10, 16, 9, 0), doNotFake: ['nextTick', 'setImmediate'] });
  });
  afterEach(() => jest.useRealTimers());

  it('keeps Week as the default and switches to Day and Month', async () => {
    const page = renderPage();
    await waitFor(() => expect(page.getByText('2 of 14')).toBeTruthy());
    expect(page.getByText('THIS WEEK')).toBeTruthy();
    expect(page.getByLabelText('Show the plan by Week').props.accessibilityState).toMatchObject({ selected: true });

    fireEvent.press(page.getByLabelText('Show the plan by Day'));
    expect(page.getByText('TODAY')).toBeTruthy();
    expect(page.getByText('Lentejas')).toBeTruthy();
    // Week-only parts step aside: no progress line or bottom bar.
    expect(page.queryByText('2 of 14')).toBeNull();
    // The top bar turns into day chips with each day's meal count.
    await waitFor(() => expect(page.getByLabelText(/^Today, /)).toBeTruthy());
    expect(page.queryByLabelText('Next day')).toBeNull();
    fireEvent.press(page.getByText('Tomorrow'));
    expect(page.getByText('TOMORROW')).toBeTruthy();
    expect(page.getByText('Salmón al horno')).toBeTruthy();

    fireEvent.press(page.getByLabelText('Show the plan by Month'));
    // Month chips: last, this and next month.
    expect(page.getByText('This month')).toBeTruthy();
    expect(page.getByText('Next month')).toBeTruthy();
    expect(page.getByText('Top bar = lunch, bottom = dinner. Tap a day to open it.')).toBeTruthy();
    // Tapping a day opens it in the Day view.
    await waitFor(() => expect(page.getByText('17')).toBeTruthy());
    fireEvent.press(page.getByText('17'));
    expect(page.getByText('Salmón al horno')).toBeTruthy();
  });

  it('selects a meal and moves it to a picked slot', async () => {
    const page = renderPage();
    await waitFor(() => expect(page.getByText('2 of 14')).toBeTruthy());
    fireEvent.press(page.getByLabelText('More for this week'));
    const labels = mockPick!.options.map((o) => o.label);
    expect(labels).toEqual([
      'Eating out',
      'Time away…',
      'Save an idea',
      'Select meals',
      'Rearrange',
      'Save this week as a menu',
      'Copy to another week',
      'Import a plan',
      'Print or share the plan',
      'Add to my calendar',
      'Delete this week’s plan',
    ]);
    act(() => mockPick!.options.find((o) => o.label === 'Select meals')!.onPress());
    expect(page.getByText('Tap meals to select them')).toBeTruthy();
    // Empty slots can't be selected; a planned one can.
    expect(page.getByLabelText('Select Wednesday Lunch').props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(page.getByLabelText('Select Monday Lunch'));
    expect(page.getByText('1 meal selected')).toBeTruthy();

    fireEvent.press(page.getByText('Move'));
    expect(page.getByText('Move this meal to')).toBeTruthy();
    fireEvent.press(page.getByLabelText('Thu Lunch'));
    expect(page.getByText('1 of 1 picked')).toBeTruthy();
    const moveButtons = page.getAllByText('Move');
    fireEvent.press(moveButtons[moveButtons.length - 1]!);
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    await waitFor(() =>
      expect(mockCalls).toContainEqual({ table: 'plan_entries', op: 'update', payload: { day: 3, slot: 'lunch' }, filter: ['id', 'e1'] })
    );
  });
});
