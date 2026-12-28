import { weekStart } from '@/lib/plan';
import {
  awayCellsForWeek,
  dayRuns,
  entriesInPeriod,
  fullAwayDays,
  isValidPeriod,
  lastAwayMeal,
  overlapsPeriod,
  periodAt,
  periodMeals,
  periodWeeks,
  upcomingPeriods,
  weekAwayInfo,
  withTimeAway,
  withoutAwayChanges,
  type TimeAway,
} from '@/lib/time-away';

// Ski trip: first meal away Sat Jan 9 2027 lunch, back home Sun Jan 17 dinner.
const ski: TimeAway = {
  id: 'ski',
  label: 'Ski trip',
  start_date: '2027-01-09',
  start_slot: 'lunch',
  back_date: '2027-01-17',
  back_slot: 'dinner',
};

describe('time away', () => {
  it('counts the meals from the first one away up to the first one back', () => {
    expect(periodMeals(ski)).toBe(17);
    expect(isValidPeriod(ski)).toBe(true);
    expect(isValidPeriod({ ...ski, back_date: '2027-01-09', back_slot: 'lunch' })).toBe(false);
    expect(isValidPeriod({ ...ski, back_date: '2027-01-09', back_slot: 'dinner' })).toBe(true);
  });

  it('knows which meals are away, the first meal back is home', () => {
    expect(periodAt([ski], '2027-01-09', 'lunch')).toBe(ski);
    expect(periodAt([ski], '2027-01-08', 'dinner')).toBeNull();
    expect(periodAt([ski], '2027-01-17', 'lunch')).toBe(ski);
    expect(periodAt([ski], '2027-01-17', 'dinner')).toBeNull();
  });

  it('lays a period over the weeks it touches', () => {
    const first = awayCellsForWeek([ski], '2027-01-04');
    expect(first.map((c) => `${c.day}${c.slot[0]}`)).toEqual(['5l', '5d', '6l', '6d']);
    const second = awayCellsForWeek([ski], '2027-01-11');
    expect(second).toHaveLength(13);
    expect(fullAwayDays(second)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(awayCellsForWeek([ski], '2027-01-18')).toEqual([]);
    expect(periodWeeks(ski, weekStart)).toEqual(['2027-01-04', '2027-01-11']);
  });

  it('adds everyone as away without touching saved absences', () => {
    const saved = [{ day: 5, slot: 'lunch' as const, person_id: 'r' }];
    const merged = withTimeAway(saved, [{ day: 5, slot: 'lunch' }], ['r', 'm', 'p']);
    expect(merged).toHaveLength(3);
    expect(merged[0]).toBe(saved[0]);
    expect(withTimeAway(saved, [], ['r'])).toBe(saved);
  });

  it('ignores eating-out changes on away meals', () => {
    const changes = [
      { day: 5, slot: 'lunch' as const, personId: 'r', away: false },
      { day: 4, slot: 'lunch' as const, personId: 'r', away: true },
    ];
    expect(withoutAwayChanges(changes, [{ day: 5, slot: 'lunch' }])).toEqual([changes[1]]);
  });

  it('groups days into runs', () => {
    expect(dayRuns([5, 0, 1, 2])).toEqual([
      [0, 2],
      [5, 5],
    ]);
  });

  it('gives the last meal away', () => {
    expect(lastAwayMeal(ski)).toEqual({ date: '2027-01-17', slot: 'lunch' });
    expect(lastAwayMeal({ back_date: '2027-03-01', back_slot: 'lunch' })).toEqual({ date: '2027-02-28', slot: 'dinner' });
  });

  it('finds overlaps and planned meals inside a period', () => {
    const next = { start_date: '2027-01-16', start_slot: 'dinner' as const, back_date: '2027-01-20', back_slot: 'lunch' as const };
    expect(overlapsPeriod([ski], next)).toBe(ski);
    expect(overlapsPeriod([ski], next, 'ski')).toBeNull();
    expect(overlapsPeriod([ski], { ...next, start_date: '2027-01-17' })).toBeNull();
    const rows = [
      { week_start: '2027-01-04', day: 5, slot: 'lunch' as const },
      { week_start: '2027-01-04', day: 4, slot: 'dinner' as const },
      { week_start: '2027-01-11', day: 6, slot: 'dinner' as const },
    ];
    expect(entriesInPeriod(rows, ski)).toEqual([rows[0]]);
  });

  it('lists periods that are not over yet', () => {
    const old = { ...ski, id: 'old', start_date: '2026-08-01', back_date: '2026-08-15' };
    expect(upcomingPeriods([ski, old], new Date(2027, 0, 1)).map((p) => p.id)).toEqual(['ski']);
    expect(upcomingPeriods([ski], new Date(2027, 0, 17)).map((p) => p.id)).toEqual(['ski']);
    expect(upcomingPeriods([ski], new Date(2027, 0, 18))).toEqual([]);
  });
});

describe('weekAwayInfo', () => {
  it('summarises a week for the plan home rows', () => {
    expect(weekAwayInfo([ski], '2027-01-04')).toMatchObject({ meals: 4, full: false, firstDay: 5, lastDay: 6 });
    expect(weekAwayInfo([ski], '2027-01-11')).toMatchObject({ meals: 13, full: false, firstDay: 0, lastDay: 6 });
    expect(weekAwayInfo([ski], '2027-01-18')).toBeNull();
  });
});
