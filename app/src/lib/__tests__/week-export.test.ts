import { DEFAULT_MEAL_TIMES } from '../meal-times';
import { weekIcs, weekPlanHtml, weekPlanText, type ExportLabels, type ExportMeal } from '../week-export';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));

const labels: ExportLabels = {
  heading: 'Week of 14 – 20 Dec',
  days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  slot: (s) => (s === 'lunch' ? 'Lunch' : 'Dinner'),
  goingOut: 'Going out',
};

const meals: ExportMeal[] = [
  { day: 0, slot: 'lunch', title: 'Ensalada César', details: [] },
  { day: 1, slot: 'dinner', title: 'Salmón al horno + Arroz', details: ['Employee cooks', 'Marc: leftovers, Tortellini'] },
];

describe('week export', () => {
  it('writes the week as text, with going-out meals and no empty days', () => {
    const text = weekPlanText('2026-12-14', meals, new Set(['4-dinner']), labels);
    expect(text).toBe(
      'Week of 14 – 20 Dec\n\nMonday 14\nLunch: Ensalada César\n\nTuesday 15\nDinner: Salmón al horno + Arroz\n  Employee cooks\n  Marc: leftovers, Tortellini\n\nFriday 18\nDinner: Going out'
    );
  });

  it('escapes the printable page', () => {
    const html = weekPlanHtml('2026-12-14', [{ day: 0, slot: 'lunch', title: 'Mac & <cheese>', details: [] }], new Set(), labels);
    expect(html).toContain('Mac &amp; &lt;cheese&gt;');
    expect(html).toContain('<th scope="col">Lunch</th>');
  });

  it('builds one calendar event per meal at the meal times', () => {
    const ics = weekIcs('2026-12-14', meals, DEFAULT_MEAL_TIMES, new Date(Date.UTC(2026, 11, 12, 22, 0)));
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain('DTSTART:20261214T120000');
    expect(ics).toContain('DTEND:20261215T230000');
    expect(ics).toContain('UID:mealy-2026-12-14-1-dinner@app.rawdev.link');
    expect(ics).toContain('SUMMARY:Salmón al horno + Arroz');
    expect(ics).toContain('DESCRIPTION:Employee cooks\\nMarc: leftovers\\, Tortellini');
    expect(ics).toContain('DTSTAMP:20261212T220000Z');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});
