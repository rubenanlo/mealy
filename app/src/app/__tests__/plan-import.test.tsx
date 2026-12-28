import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ThemeProvider } from '@/lib/theme';

import ImportPlanScreen from '../(tabs)/plan/import';

const mockReplace = jest.fn();
const mockWrites: { table: string; op: string; rows: unknown }[] = [];
const mockImport = jest.fn();
const mockPlans: unknown[] = [];

jest.mock('@/lib/auth', () => ({ useHousehold: () => ({ householdId: 'hh-1' }) }));
jest.mock('@/lib/confirm', () => ({ notify: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-clipboard', () => ({ getStringAsync: () => Promise.resolve('Dijous:\n• amanida…') }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: mockReplace, back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/lib/worker', () => ({
  aiImportPlan: (body: unknown) => mockImport(body),
  aiPlanText: jest.fn(),
}));
jest.mock('@/lib/supabase', () => {
  const data: Record<string, unknown[]> = {
    persons: [
      { id: 'r', name: 'Ruben', is_employee: false },
      { id: 'p', name: 'Patricia', is_employee: false },
      { id: 'm', name: 'Marc', is_employee: false },
      { id: 's', name: 'Sindy', is_employee: true },
    ],
    recipes: [{ id: 'r-tacos', title: 'Tacos de pollo', recipe_translations: [] }],
    plan_import_matches: [{ phrase: 'arros chaufa', recipe_id: null, custom_title: 'Arroz chaufa' }],
    plan_ideas: [{ recipe_id: null, custom_title: 'Tonyina' }],
    // What the plan holds after the import, read back to log planned events on approve.
    plan_entries: [{ recipe_id: 'r-tacos', custom_title: null, person_ids: [], day: 3, slot: 'dinner' }],
  };
  const builder = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'order', 'delete']) q[m] = () => q;
    for (const op of ['insert', 'upsert', 'update']) {
      q[op] = (rows: unknown) => {
        mockWrites.push({ table, op, rows });
        return q;
      };
    }
    q.maybeSingle = () => Promise.resolve({ data: null, error: null });
    q.single = () => Promise.resolve({ data: { id: `plan-${mockWrites.length}` }, error: null });
    q.then = (resolve: (v: unknown) => void) =>
      resolve({ data: table === 'meal_plans' ? mockPlans : (data[table] ?? []), error: null });
    return q;
  };
  return { supabase: { from: (table: string) => builder(table) } };
});

const dish = (phrase: string, title: string, recipe_id: string | null = null) => ({ phrase, title, recipe_id });
const meal = (over: Record<string, unknown>) => ({
  day_word: 'Dijous',
  day_index: 0,
  weekday: 3,
  slot: 'lunch',
  source: 'x',
  eating_out: false,
  main: null,
  sides: [],
  extra_dishes: [],
  away_names: [],
  employee_part: null,
  employee_whole: false,
  undecided: false,
  options: [],
  note: null,
  ...over,
});

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = () =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <ImportPlanScreen />
      </ThemeProvider>
    </SafeAreaProvider>
  );

describe('Import a plan', () => {
  beforeEach(() => {
    mockWrites.length = 0;
    mockPlans.length = 0;
    mockReplace.mockClear();
    // Saturday 21 Nov 2026: the plan's Thursday is the 26th.
    jest.useFakeTimers({ now: new Date(2026, 10, 21, 12, 0), doNotFake: ['nextTick', 'setImmediate'] });
    mockImport.mockResolvedValue({
      meals: [
        meal({ slot: 'lunch', source: 'amanida Centr? O fora...', main: dish('amanida Centr', 'Amanida Centre'), undecided: true, options: ['Amanida Centre', 'Fora'] }),
        meal({ slot: 'dinner', source: 'tacos pollastre (Sindy patates)', main: dish('tacos pollastre', 'Tacos de pollastre', 'r-tacos'), employee_part: 'patates' }),
        meal({ day_word: 'Diumenge', day_index: 1, weekday: 6, slot: 'lunch', source: 'fora', eating_out: true }),
        meal({ day_word: 'Diumenge', day_index: 1, weekday: 6, slot: 'dinner', source: 'arros chaufa', main: dish('arros chaufa', 'Arròs chaufa') }),
      ],
      ideas: [
        ['chana masala', 'Chana masala', null],
        ['tacos', 'Tacos', 'r-tacos'],
        ['tonyina', 'Tonyina', null],
        ['porc bolets', 'Porc amb bolets', null],
      ].map(([phrase, title, id]) => ({ heading: 'Setmana que ve', when: 'next_week', source: phrase, dish: dish(phrase as string, title as string, id) })),
    });
  });
  afterEach(() => jest.useRealTimers());

  it('reads a pasted plan, lets you settle questions and saves it', async () => {
    const screen = wrap();
    fireEvent.press(screen.getByText('Paste from clipboard'));
    await waitFor(() => expect(screen.getByText('Paste again')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Read the plan')).toBeTruthy());
    // Persons load asynchronously; wait until the button is enabled.
    await waitFor(() => {
      fireEvent.press(screen.getByText('Read the plan'));
      expect(mockImport).toHaveBeenCalled();
    });
    const body = mockImport.mock.calls[0][0];
    expect(body.people).toContainEqual({ id: 's', name: 'Sindy', employee: true });
    expect(body.remembered).toEqual([{ phrase: 'arros chaufa', recipe_id: null, title: 'Arroz chaufa' }]);

    // Which week? Next week (Thu 26 Nov) is preselected and empty.
    await waitFor(() => expect(screen.getByText('Which week is this plan for?')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Continue')).toBeTruthy());
    fireEvent.press(screen.getByText('Continue'));
    await waitFor(() => expect(screen.getByText('Check the plan')).toBeTruthy());
    expect(screen.getByText('NEXT WEEK')).toBeTruthy();
    // Once as Thursday dinner, once as an idea.
    expect(screen.getAllByText('Tacos de pollo')).toHaveLength(2);
    expect(screen.getByText('Sindy: patates')).toBeTruthy();
    expect(screen.getByText('Marc away')).toBeTruthy();
    expect(screen.getByText('Everyone out')).toBeTruthy();
    // Remembered from an earlier import.
    expect(screen.getByText('Arroz chaufa')).toBeTruthy();
    expect(screen.getByText('Remembered')).toBeTruthy();
    // Thursday has both meals, Sunday too: one undecided meal to check.
    expect(screen.getByText('1 to check')).toBeTruthy();

    fireEvent.press(screen.getByText('Fora'));
    expect(screen.queryByText('1 to check')).toBeNull();

    // Ideas: last section, for the week after the plan starts.
    expect(screen.getByText('4 ideas for next week')).toBeTruthy();
    expect(screen.getByText('Next week · Nov 30')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Porc amb bolets'));
    expect(screen.getByText('Save as draft')).toBeTruthy();
    fireEvent.press(screen.getByText('Approve 4 meals and 3 ideas'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/plan/detail', params: { week: '2026-11-23' } });

    const entries = mockWrites.find((w) => w.table === 'plan_entries')?.rows as Record<string, unknown>[];
    expect(entries.map((e) => [e.day, e.slot, e.recipe_id ?? e.custom_title, e.assigned_cook])).toEqual([
      [3, 'dinner', 'r-tacos', 'employee'],
      [6, 'dinner', 'Arroz chaufa', 'family'],
    ]);
    const absences = mockWrites.find((w) => w.table === 'plan_absences')?.rows as Record<string, unknown>[];
    // Thursday lunch out for everyone, Sunday lunch out for everyone.
    expect(absences).toHaveLength(6);
    const matches = mockWrites.find((w) => w.table === 'plan_import_matches')?.rows as Record<string, unknown>[];
    expect(matches.map((m) => [m.phrase, m.recipe_id ?? m.custom_title])).toEqual([
      ['tacos pollastre', 'r-tacos'],
      ['arros chaufa', 'Arroz chaufa'],
      ['chana masala', 'Chana masala'],
      ['tacos', 'r-tacos'],
      ['tonyina', 'Tonyina'],
    ]);
    // Approved like the week page: status plus planned events.
    expect(mockWrites.find((w) => w.table === 'meal_plans' && w.op === 'update')?.rows).toEqual({ status: 'approved' });
    expect(mockWrites.some((w) => w.table === 'events')).toBe(true);
    // Tonyina is already in that week's ideas; the unticked one is skipped.
    const ideas = mockWrites.find((w) => w.table === 'plan_ideas')?.rows as Record<string, unknown>[];
    expect(ideas.map((i) => [i.week_start, i.recipe_id ?? i.custom_title])).toEqual([
      ['2026-11-30', 'Chana masala'],
      ['2026-11-30', 'r-tacos'],
    ]);
  });

  it('splits "X / Y" by person, or keeps one dish', async () => {
    mockImport.mockResolvedValueOnce({
      meals: [
        meal({ day_word: 'Dilluns', weekday: 0, slot: 'lunch', source: 'ceviche gambes/ truita', main: dish('ceviche gambes', 'Ceviche'), extra_dishes: [{ dish: dish('truita', 'Truita'), for_names: [], for_label: null }] }),
        meal({ day_word: 'Dilluns', weekday: 0, slot: 'dinner', source: 'bacalla/ Marc llenguado', main: dish('bacalla', 'Bacallà'), extra_dishes: [{ dish: dish('llenguado', 'Llenguado'), for_names: ['Marc'], for_label: null }] }),
      ],
      ideas: [],
    });
    const screen = wrap();
    fireEvent.press(screen.getByText('Paste from clipboard'));
    await waitFor(() => expect(screen.getByText('Paste again')).toBeTruthy());
    await waitFor(() => {
      fireEvent.press(screen.getByText('Read the plan'));
      expect(mockImport).toHaveBeenCalled();
    });
    await waitFor(() => expect(screen.getByText('Continue')).toBeTruthy());
    fireEvent.press(screen.getByText('Continue'));
    await waitFor(() => expect(screen.getByText('Check the plan')).toBeTruthy());
    // No name: ask first. With a name: two dish cards straight away.
    expect(screen.getByText('Ceviche / Truita')).toBeTruthy();
    expect(screen.getByText('Split by person')).toBeTruthy();
    expect(screen.getByText('Llenguado')).toBeTruthy();
    fireEvent.press(screen.getByText('Only Truita'));
    expect(screen.queryByText('Split by person')).toBeNull();

    fireEvent.press(screen.getByText('Save as draft'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    const entries = mockWrites.find((w) => w.table === 'plan_entries')?.rows as Record<string, unknown>[];
    expect(entries.map((e) => [e.slot, e.custom_title, e.person_ids])).toEqual([
      // Marc is at school on Monday lunch.
      ['lunch', 'Truita', ['r', 'p']],
      ['dinner', 'Bacallà', ['r', 'p']],
      ['dinner', 'Llenguado', ['m']],
    ]);
    // A draft is not approved.
    expect(mockWrites.some((w) => w.table === 'meal_plans' && w.op === 'update')).toBe(false);
  });

  it('asks before overwriting a week that has meals, and can keep them', async () => {
    // Next week already has Thursday lunch (and Sunday lunch eating out); the week after is empty.
    mockPlans.push({
      week_start: '2026-11-23',
      plan_entries: [{ day: 3, slot: 'lunch', position: 0, recipe_id: null, custom_title: 'Lentejas' }],
      plan_absences: [{ day: 6, slot: 'lunch' }],
    });
    const screen = wrap();
    fireEvent.press(screen.getByText('Paste from clipboard'));
    await waitFor(() => expect(screen.getByText('Paste again')).toBeTruthy());
    await waitFor(() => {
      fireEvent.press(screen.getByText('Read the plan'));
      expect(mockImport).toHaveBeenCalled();
    });
    await waitFor(() => expect(screen.getByText('2 meals planned')).toBeTruthy());
    // The first empty week is preselected; pick next week instead.
    expect(screen.getByRole('radio', { checked: true })).toHaveTextContent(/Week after/);
    fireEvent.press(screen.getByText('Next week'));
    fireEvent.press(screen.getByText('Continue'));
    await waitFor(() => expect(screen.getByText('Already 2 meals planned')).toBeTruthy());
    expect(screen.getByText(/Lentejas/)).toBeTruthy();
    fireEvent.press(screen.getByText('Keep them, fill only empty meals'));

    await waitFor(() => expect(screen.getByText('Check the plan')).toBeTruthy());
    expect(screen.getByText('Keeping 2 planned meals')).toBeTruthy();
    expect(screen.getAllByText('Already planned, kept')).toHaveLength(2);
    // Thursday dinner and Sunday dinner are left to save.
    expect(screen.getByText('Approve 2 meals and 4 ideas')).toBeTruthy();

    fireEvent.press(screen.getByText('Save as draft'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    const entries = mockWrites.find((w) => w.table === 'plan_entries')?.rows as Record<string, unknown>[];
    expect(entries.map((e) => [e.day, e.slot])).toEqual([
      [3, 'dinner'],
      [6, 'dinner'],
    ]);
    // Nothing is written for the kept Sunday lunch (eating out).
    expect(mockWrites.some((w) => w.table === 'plan_absences')).toBe(false);
  });
});
