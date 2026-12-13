import { countEntries, dayChips, monthChips, olderMonths, relativeDay, weeksForMonths } from '@/lib/period-chips';

const today = new Date(2026, 11, 13); // Sun 13 Dec 2026

describe('Day and Month bar chips', () => {
  it('offers a week back to two weeks ahead of today, crossing weeks', () => {
    const chips = dayChips(today, '2026-12-07', 6);
    expect(chips).toHaveLength(21);
    expect(chips[0]).toMatchObject({ week: '2026-11-30', day: 6 });
    expect(chips[7]).toMatchObject({ week: '2026-12-07', day: 6 });
    expect(chips[8]).toMatchObject({ week: '2026-12-14', day: 0 });
    expect(chips[20]).toMatchObject({ week: '2026-12-21', day: 5 });
  });

  it('centres on the shown day when it is far from today', () => {
    const chips = dayChips(today, '2027-02-01', 2);
    expect(chips).toHaveLength(15);
    expect(chips[7]).toMatchObject({ week: '2027-02-01', day: 2 });
  });

  it('names yesterday, today and tomorrow', () => {
    expect(relativeDay(new Date(2026, 11, 12), today)).toBe('yesterday');
    expect(relativeDay(new Date(2026, 11, 13, 18), today)).toBe('today');
    expect(relativeDay(new Date(2026, 11, 14), today)).toBe('tomorrow');
    expect(relativeDay(new Date(2026, 11, 15), today)).toBeNull();
  });

  it('offers last, this and next month, plus the shown month', () => {
    const now = { year: 2026, month: 11 };
    expect(monthChips(now, now)).toEqual([
      { year: 2026, month: 10 },
      now,
      { year: 2027, month: 0 },
    ]);
    expect(monthChips(now, { year: 2026, month: 5 })[0]).toEqual({ year: 2026, month: 5 });
  });

  it('lists older months with plans, newest first', () => {
    const older = olderMonths(['2026-09-28', '2026-11-02', '2026-08-03'], { year: 2026, month: 11 });
    expect(older).toEqual([
      { year: 2026, month: 9 },
      { year: 2026, month: 8 },
      { year: 2026, month: 7 },
    ]);
  });

  it('covers every week touching a month', () => {
    const weeks = weeksForMonths([{ year: 2026, month: 11 }]);
    expect(weeks[0]).toBe('2026-11-30');
    expect(weeks[weeks.length - 1]).toBe('2026-12-28');
  });

  it('counts entries per day and per month', () => {
    const { byDay, byMonth } = countEntries([
      { week_start: '2026-11-30', day: 0 },
      { week_start: '2026-11-30', day: 0 },
      { week_start: '2026-11-30', day: 1 },
      { week_start: '2026-12-28', day: 4 },
    ]);
    expect(byDay.get('2026-11-30:0')).toBe(2);
    expect(byMonth.get('2026-10')).toBe(2); // Mon 30 Nov
    expect(byMonth.get('2026-11')).toBe(1); // Tue 1 Dec
    expect(byMonth.get('2027-0')).toBe(1);
  });
});
