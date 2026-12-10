import { fireEvent, render } from '@testing-library/react-native';

import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ThemeProvider } from '@/lib/theme';
import { SCHOOL_LUNCH_DAYS } from '@/lib/ai-week';
import type { PlanAbsence, PlanEntry } from '@/lib/plan';

import { ChangeMealPanel } from '../change-meal-panel';
import { AddMealSheet } from '../week/add-meal-sheet';
import { DayRows } from '../week/day-rows';
import { HomeSheet } from '../week/home-sheet';
import { MealSheet } from '../week/meal-sheet';
import { ReviewSheet } from '../week/review-sheet';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>{ui}</ThemeProvider>
    </SafeAreaProvider>
  );

const WEEK = '2026-11-16';
/** A week that never turns past, so every meal stays tappable. */
const FUTURE_WEEK = '2099-01-05';
const eaters = [
  { id: 'r', name: 'Ruben' },
  { id: 'm', name: 'Marc' },
];

function entry(over: Partial<PlanEntry>): PlanEntry {
  return {
    id: 'e1',
    meal_plan_id: 'p1',
    day: 0,
    slot: 'dinner',
    recipe_id: 'salmon',
    custom_title: null,
    person_ids: [],
    guest_count: 0,
    assigned_cook: 'family',
    position: 0,
    instructions: null,
    cook_part: false,
    ...over,
  };
}

const recipeById = new Map([
  ['salmon', { id: 'salmon', title: 'Salmon with dill', cover_image_path: null }],
  ['soup', { id: 'soup', title: 'Lentil soup', cover_image_path: null }],
]);

describe('week page sheets', () => {
  beforeEach(() => {
    // Sunday before the shown week, so every day of it is in the future.
    jest.useFakeTimers({ now: new Date(2026, 10, 15, 12, 0), doNotFake: ['nextTick', 'setImmediate'] });
  });
  afterEach(() => jest.useRealTimers());

  it('day rows show dishes, sides, cook, going out and add buttons', () => {
    const onAdd = jest.fn();
    const onOpen = jest.fn();
    const absences: PlanAbsence[] = [
      { day: 4, slot: 'dinner', person_id: 'r' },
      { day: 4, slot: 'dinner', person_id: 'm' },
    ];
    const { getByText, getAllByText, getByLabelText } = wrap(
      <DayRows
        weekIso={WEEK}
        entries={[
          entry({}),
          entry({ id: 'side', recipe_id: null, custom_title: 'Rice', position: 1 }),
          entry({ id: 'e2', day: 0, slot: 'lunch', recipe_id: 'soup', assigned_cook: 'employee', cook_part: true }),
        ]}
        absences={absences}
        eaters={eaters}
        recipeById={recipeById}
        todayIndex={-1}
        readOnly={false}
        onAdd={onAdd}
        onOpen={onOpen}
        onAddFor={() => {}}
        onHome={() => {}}
      />
    );
    expect(getByText(/Salmon with dill/)).toBeTruthy();
    expect(getByText(' + Rice')).toBeTruthy();
    expect(getByText('Employee · part')).toBeTruthy();
    expect(getByText('Going out')).toBeTruthy();
    expect(getAllByText('+ Add dinner').length).toBe(5);
    fireEvent.press(getAllByText('+ Add lunch')[0]!);
    expect(onAdd).toHaveBeenCalledWith(1, 'lunch');
    fireEvent.press(getByLabelText('Edit Salmon with dill'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1' }));
  });

  it('day rows show a card per dish of a split meal and open the tapped one', () => {
    const onOpen = jest.fn();
    const { getByLabelText, getByText, queryByLabelText } = wrap(
      <DayRows
        weekIso={WEEK}
        entries={[entry({ person_ids: ['r'] }), entry({ id: 'rice', recipe_id: null, custom_title: 'Fried rice', person_ids: ['m'], position: 1 })]}
        absences={[]}
        eaters={eaters}
        recipeById={recipeById}
        todayIndex={-1}
        readOnly={false}
        onAdd={() => {}}
        onOpen={onOpen}
        onAddFor={() => {}}
        onHome={() => {}}
      />
    );
    expect(getByText('Fried rice')).toBeTruthy();
    fireEvent.press(getByLabelText('Open Fried rice, for Marc'));
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'rice' }));
    fireEvent.press(getByLabelText('Open Salmon with dill, for Ruben'));
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'e1' }));
    // No separate ··· button on the cards any more.
    expect(queryByLabelText('Edit Salmon with dill')).toBeNull();
  });

  it('day rows say who a dish is for and offer a dish for the others', () => {
    const onAddFor = jest.fn();
    const { getByText } = wrap(
      <DayRows
        weekIso={WEEK}
        entries={[entry({ person_ids: ['m'] })]}
        absences={[]}
        eaters={eaters}
        recipeById={recipeById}
        todayIndex={-1}
        readOnly={false}
        onAdd={() => {}}
        onOpen={() => {}}
        onAddFor={onAddFor}
        onHome={() => {}}
      />
    );
    expect(getByText('For Marc')).toBeTruthy();
    fireEvent.press(getByText('+ Add a dish for Ruben'));
    expect(onAddFor).toHaveBeenCalledWith(0, 'dinner', ['r']);
  });

  it('tapping a dish opens its details, with no ··· button, and who is out shows on that meal', () => {
    const onOpen = jest.fn();
    const { getAllByLabelText, getAllByText, queryByLabelText } = wrap(
      <DayRows
        weekIso={WEEK}
        entries={[entry({})]}
        absences={[{ day: 0, slot: 'dinner', person_id: 'm' }]}
        eaters={eaters}
        recipeById={recipeById}
        todayIndex={-1}
        readOnly={false}
        onAdd={() => {}}
        onOpen={onOpen}
        onAddFor={() => {}}
        onHome={() => {}}
      />
    );
    expect(queryByLabelText('Open recipe: Salmon with dill')).toBeNull();
    expect(getAllByLabelText('Edit Salmon with dill').length).toBe(1);
    fireEvent.press(getAllByLabelText('Edit Salmon with dill')[0]!);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1' }));
    // Marc's hollow face sits on Monday dinner only, not on the day line.
    expect(getAllByText('M').length).toBe(1);
  });

  const sheetDish = (over: Partial<PlanEntry>, title: string, personIds: string[], isMain = true) => ({
    id: over.id ?? 'e1',
    entry: entry(over),
    title,
    coverPath: null,
    hasRecipe: over.recipe_id !== null,
    personIds,
    isMain,
    sides: [],
  });
  const sheetProps = {
    visible: true,
    heading: 'Monday · Dinner',
    eaters,
    away: new Set<string>(),
    employeeName: 'Rosa',
    sideTitle: () => '',
    onOpenRecipe: () => {},
    onChangeDish: () => {},
    onSaveDish: () => {},
    onAddSide: () => {},
    onRemoveSide: () => {},
    onRemoveMeal: () => {},
    onClose: () => {},
  };

  it('meal sheet opens read-only, then Edit saves who cooks and the note per dish', () => {
    const onSaveDish = jest.fn();
    const onRemoveMeal = jest.fn();
    const { getByText, getByPlaceholderText, queryByText } = wrap(
      <MealSheet
        {...sheetProps}
        dishes={[sheetDish({}, 'Salmon with dill', ['r', 'm'])]}
        onSaveDish={onSaveDish}
        onRemoveMeal={onRemoveMeal}
      />
    );
    // Read view: no controls, just the dish, its cook and a Recipe button.
    expect(getByText('Family cooks')).toBeTruthy();
    expect(getByText('Recipe')).toBeTruthy();
    expect(queryByText('Remove this meal')).toBeNull();
    fireEvent.press(getByText('Edit'));
    fireEvent.press(getByText('Who cooks'));
    fireEvent.press(getByText('Rosa, part of it'));
    expect(onSaveDish).toHaveBeenLastCalledWith('e1', expect.objectContaining({ assigned_cook: 'employee', cook_part: true }));
    fireEvent.changeText(getByPlaceholderText(/./), 'Marinate it');
    fireEvent.press(getByText('Back'));
    expect(onSaveDish).toHaveBeenLastCalledWith('e1', expect.objectContaining({ instructions: 'Marinate it' }));
    fireEvent.press(getByText('Remove this meal'));
    expect(onRemoveMeal).toHaveBeenCalled();
  });

  it('swap panel: ideas, dishes that fill the gaps, leave empty and eating out', () => {
    const onPick = jest.fn();
    const onLeaveEmpty = jest.fn();
    const onEatingOut = jest.fn();
    const { getByText, getByLabelText } = wrap(
      <ChangeMealPanel
        title="Monday · Dinner"
        currentTitle="Salmon with dill"
        recipes={[{ id: 'hake', title: 'Hake in salsa verde', ingredients: ['hake'], meta: ['35 min'] }]}
        ideasWeek={[{ ideaId: 'i1', recipeId: null, customTitle: 'Ceviche', sub: null }]}
        ideasLater={[]}
        suggestions={['hake']}
        suggestionsLabel="Fills the gaps"
        onPick={onPick}
        onLeaveEmpty={onLeaveEmpty}
        onEatingOut={onEatingOut}
        onClose={() => {}}
      />
    );
    expect(getByText('FILLS THE GAPS')).toBeTruthy();
    fireEvent.press(getByLabelText('Use Hake in salsa verde'));
    expect(onPick).toHaveBeenCalledWith({ recipeId: 'hake', customTitle: null });
    fireEvent.press(getByLabelText('Use Ceviche'));
    expect(onPick).toHaveBeenLastCalledWith({ recipeId: null, customTitle: 'Ceviche', ideaId: 'i1' });
    fireEvent.press(getByText('Leave it empty'));
    expect(onLeaveEmpty).toHaveBeenCalled();
    fireEvent.press(getByText('We’re eating out'));
    expect(onEatingOut).toHaveBeenCalled();
  });

  it('meal sheet opens each dish recipe at its own servings and shows its own note', () => {
    const onOpenRecipe = jest.fn();
    const onChangeDish = jest.fn();
    const { getByText, getAllByText, getByLabelText } = wrap(
      <MealSheet
        {...sheetProps}
        dishes={[
          sheetDish({ person_ids: ['r'], guest_count: 1 }, 'Salmon with dill', ['r']),
          sheetDish({ id: 'e2', recipe_id: null, custom_title: 'Pasta', person_ids: ['m'], assigned_cook: 'employee', instructions: 'Cook the pasta' }, 'Pasta', ['m'], false),
        ]}
        onOpenRecipe={onOpenRecipe}
        onChangeDish={onChangeDish}
      />
    );
    expect(getByText('2 dishes')).toBeTruthy();
    expect(getByText('Cook the pasta')).toBeTruthy();
    fireEvent.press(getByLabelText('Open recipe: Salmon with dill'));
    expect(onOpenRecipe).toHaveBeenCalledWith('e1', 2);
    // A dish with no recipe offers Swap instead.
    fireEvent.press(getAllByText('Swap')[0]!);
    expect(onChangeDish).toHaveBeenCalledWith('e2');
  });

  it('meal sheet edit: move people, add a dish for someone, remove a dish, merge', () => {
    const actions = {
      onMovePerson: jest.fn(),
      onSetAway: jest.fn(),
      onChooseDish: jest.fn(),
      onRemoveDish: jest.fn(),
      onSameForEveryone: jest.fn(),
    };
    // One dish: "Different dishes" asks who gets the other dish.
    const one = wrap(
      <MealSheet {...sheetProps} dishActions={actions} dishes={[sheetDish({}, 'Salmon with dill', ['r', 'm'])]} />
    );
    fireEvent.press(one.getByText('Edit'));
    fireEvent.press(one.getByText('+ Add another dish'));
    fireEvent.press(one.getByText('Marc'));
    fireEvent.press(one.getByText('Choose a dish for Marc'));
    expect(actions.onChooseDish).toHaveBeenCalledWith(['m']);
    one.unmount();

    // Two dishes: tick Marc on the salmon to move him; remove the pasta; merge.
    const two = wrap(
      <MealSheet
        {...sheetProps}
        dishActions={actions}
        dishes={[
          sheetDish({ person_ids: ['r'] }, 'Salmon with dill', ['r']),
          sheetDish({ id: 'e2', recipe_id: null, custom_title: 'Pasta', person_ids: ['m'] }, 'Pasta', ['m'], false),
        ]}
      />
    );
    fireEvent.press(two.getByText('Edit'));
    fireEvent.press(two.getAllByText('Who eats')[0]!);
    fireEvent.press(two.getByText('Marc'));
    expect(actions.onMovePerson).toHaveBeenCalledWith('m', 'e1');
    fireEvent.press(two.getByText('Back'));
    // Remove the second dish: its people join the first.
    fireEvent.press(two.getAllByText('Remove this dish')[1]!);
    fireEvent.press(two.getByText('Remove dish'));
    expect(actions.onRemoveDish).toHaveBeenLastCalledWith('e2');
    // Remove the first dish: pick where its people go.
    fireEvent.press(two.getAllByText('Remove this dish')[0]!);
    expect(two.getByText('What will Ruben eat?')).toBeTruthy();
    fireEvent.press(two.getByText('A new dish for them…'));
    fireEvent.press(two.getByText('Remove dish'));
    expect(actions.onRemoveDish).toHaveBeenLastCalledWith('e1', null);
    fireEvent(two.getByLabelText('Different dishes'), 'valueChange', false);
    fireEvent.press(two.getByText('Yes, one dish for everyone'));
    expect(actions.onSameForEveryone).toHaveBeenCalled();
  });

  it('school chip marks the child away for the usual school lunches', () => {
    const onChange = jest.fn();
    const { getByText } = wrap(
      <HomeSheet
        visible
        weekIso={FUTURE_WEEK}
        eaters={eaters}
        absences={[]}
        schoolChild={eaters[1]!}
        onChange={onChange}
        onClose={() => {}}
      />
    );
    fireEvent.press(getByText('Marc'));
    fireEvent.press(getByText('Marc at school (Mon Tue Thu Fri)'));
    expect(onChange).toHaveBeenCalledWith(
      SCHOOL_LUNCH_DAYS.map((day) => ({ day, slot: 'lunch', personId: 'm', away: true }))
    );
  });

  it('eating out sheet: one person per tab, tap a meal, and a summary for everyone', () => {
    const onChange = jest.fn();
    const absences: PlanAbsence[] = [
      { day: 5, slot: 'dinner', person_id: 'r' },
      { day: 6, slot: 'lunch', person_id: 'r' },
      { day: 6, slot: 'lunch', person_id: 'm' },
    ];
    const { getByText, getByLabelText } = wrap(
      <HomeSheet
        visible
        weekIso={FUTURE_WEEK}
        eaters={eaters}
        absences={absences}
        schoolChild={null}
        onChange={onChange}
        onClose={() => {}}
      />
    );
    // Opens on the first person: Ruben's own week.
    expect(getByText(/Ruben · out for 2 of 14 meals/)).toBeTruthy();
    fireEvent.press(getByLabelText('Ruben, Sunday Dinner: home'));
    expect(onChange).toHaveBeenCalledWith([{ day: 6, slot: 'dinner', personId: 'r', away: true }]);
    fireEvent.press(getByText('Everyone'));
    expect(getByText('Sat dinner · Sun lunch')).toBeTruthy();
    expect(getByText('Sat dinner · only Marc')).toBeTruthy();
    expect(getByText('Sun lunch · everyone out')).toBeTruthy();
  });

  it('add sheet: ideas first, one tap picks, typing adds a free-text meal', () => {
    const onPick = jest.fn();
    const recipes = [
      { id: 'hake', title: 'Hake in salsa verde', cover_image_path: null, category: 'fish', isSalad: false, weeksSince: 8, totalMinutes: 35 },
      { id: 'greek', title: 'Greek salad', cover_image_path: null, category: 'vegetarian', isSalad: true, weeksSince: null, totalMinutes: 15 },
    ];
    const { getByText, getByLabelText, getByPlaceholderText } = wrap(
      <AddMealSheet
        visible
        title="Tuesday · Dinner"
        recipes={recipes}
        suggestions={{ ideas: ['hake'], gaps: ['greek'], recent: [] }}
        customIdeas={[]}
        ideaIdByRecipe={new Map([['hake', 'idea-1']])}
        onPick={onPick}
        onClose={() => {}}
      />
    );
    expect(getByText('Ideas for this week')).toBeTruthy();
    expect(getByText('Salad · 15 min · not cooked yet')).toBeTruthy();
    fireEvent.press(getByLabelText('Add Hake in salsa verde'));
    expect(onPick).toHaveBeenCalledWith({ recipeId: 'hake', ideaId: 'idea-1' });
    fireEvent.changeText(getByPlaceholderText('Search or type a meal'), 'Pizza night');
    fireEvent.press(getByText('Add “Pizza night” as a meal'));
    expect(onPick).toHaveBeenLastCalledWith({ customTitle: 'Pizza night' });
  });

  it('add sheet: Recently cooked shows photo cards that add in one tap', () => {
    const onPick = jest.fn();
    const recipes = [
      { id: 'tacos', title: 'Easy Chicken Tacos', cover_image_path: null, category: 'meat', isSalad: false, weeksSince: 2, totalMinutes: 25 },
      { id: 'rice', title: 'Shrimp Fried Rice', cover_image_path: null, category: 'fish', isSalad: false, weeksSince: 4, totalMinutes: 20 },
    ];
    const { getByText, getByLabelText } = wrap(
      <AddMealSheet
        visible
        title="Thursday · Lunch"
        recipes={recipes}
        suggestions={{ ideas: [], gaps: [], recent: ['tacos', 'rice'] }}
        customIdeas={[]}
        ideaIdByRecipe={new Map()}
        onPick={onPick}
        onClose={() => {}}
      />
    );
    expect(getByText('Recently cooked')).toBeTruthy();
    expect(getByText('Meat · 2 wk ago')).toBeTruthy();
    expect(getByText('Fish · 4 wk ago')).toBeTruthy();
    fireEvent.press(getByLabelText('Add Shrimp Fried Rice'));
    expect(onPick).toHaveBeenCalledWith({ recipeId: 'rice', ideaId: undefined });
  });

  it('add sheet: a Leftovers row adds a leftovers meal in one tap', () => {
    const onPick = jest.fn();
    const { getByLabelText, getByText, queryByText, rerender } = wrap(
      <AddMealSheet
        visible
        leftovers
        title="Wednesday · Dinner"
        recipes={[]}
        suggestions={{ ideas: [], gaps: [], recent: [] }}
        customIdeas={[]}
        ideaIdByRecipe={new Map()}
        onPick={onPick}
        onClose={() => {}}
      />
    );
    expect(getByText('Eat what\'s already in the fridge')).toBeTruthy();
    fireEvent.press(getByLabelText('Add Leftovers'));
    expect(onPick).toHaveBeenCalledWith({ customTitle: 'Leftovers' });
    rerender(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <AddMealSheet
            visible
            title="Sides"
            recipes={[]}
            suggestions={{ ideas: [], gaps: [], recent: [] }}
            customIdeas={[]}
            ideaIdByRecipe={new Map()}
            onPick={onPick}
            onClose={() => {}}
          />
        </ThemeProvider>
      </SafeAreaProvider>
    );
    expect(queryByText('Leftovers')).toBeNull();
  });

  it('review sheet lists her dishes and tasks and approves', () => {
    const onApprove = jest.fn();
    const onTasksChange = jest.fn();
    const { getByText, getByPlaceholderText } = wrap(
      <ReviewSheet
        visible
        approved={false}
        mealsCount={12}
        tally={['Meat 3', 'Fish 2']}
        employeeName="Rosa"
        canSend
        items={[{ id: 'e2', heading: 'Mon · Lunch', title: 'Lentil soup', coverPath: null, part: true, note: 'Only the stock' }]}
        tasks={['Iron shirts']}
        busy={false}
        onTasksChange={onTasksChange}
        onOpenItem={() => {}}
        onApprove={onApprove}
        onSendLink={() => {}}
        onClose={() => {}}
      />
    );
    expect(getByText('Rosa prepares (1)')).toBeTruthy();
    expect(getByText('Part: Only the stock')).toBeTruthy();
    fireEvent.changeText(getByPlaceholderText('e.g. Iron shirts'), 'Sew a button');
    fireEvent(getByPlaceholderText('e.g. Iron shirts'), 'submitEditing');
    expect(onTasksChange).toHaveBeenCalledWith(['Iron shirts', 'Sew a button']);
    fireEvent.press(getByText('Approve and send Rosa the link'));
    expect(onApprove).toHaveBeenCalledWith(true);
  });
});
