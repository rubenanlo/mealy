import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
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
            : table === 'household_time_away'
              ? [
                  {
                    id: 't1',
                    label: 'Ski trip',
                    start_date: '2026-11-21',
                    start_slot: 'lunch',
                    back_date: '2026-11-23',
                    back_slot: 'lunch',
                  },
                ]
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

describe('WeekPage with time away', () => {
  beforeEach(() => {
    mockCalls.length = 0;
    mockPick = null;
    jest.useFakeTimers({ now: new Date(2026, 10, 16, 9, 0), doNotFake: ['nextTick', 'setImmediate'] });
  });
  afterEach(() => jest.useRealTimers());

  it('leaves the away weekend out of the plan and folds it into one row', async () => {
    const page = renderPage();
    // Saturday and Sunday are away: 10 meals to plan, not 14.
    await waitFor(() => expect(page.getByText('2 of 10')).toBeTruthy());
    expect(page.getByText('Ski trip')).toBeTruthy();
    expect(page.getByText('4 meals · away')).toBeTruthy();
    // Unfold: each away meal says so.
    fireEvent.press(page.getByText('4 meals · away'));
    expect(page.getAllByText('Away · Ski trip')).toHaveLength(4);
  });

  it('offers Time away in the week menu and never saves the trip as eating out', async () => {
    const page = renderPage();
    await waitFor(() => expect(page.getByText('2 of 10')).toBeTruthy());
    fireEvent.press(page.getByLabelText('More for this week'));
    const labels = mockPick!.options.map((o) => o.label);
    expect(labels).toContain('Time away…');
    // The eating-out badge counts only real eating-out marks (none here).
    expect(page.queryByText(/out$/)).toBeNull();
    expect(mockCalls.filter((c) => c.table === 'plan_absences')).toEqual([]);
  });
});
