import { findDurations, formatClock, splitStepTimers } from '@/lib/step-timers';

const secs = (s: string) => findDurations(s).map((d) => d.seconds);

describe('findDurations', () => {
  it('reads minutes, hours and seconds in four languages', () => {
    expect(secs('Sear the beef for 2 min, in batches.')).toEqual([120]);
    expect(secs('Faire revenir pendant 5 minutes.')).toEqual([300]);
    expect(secs('Cocer 30 seg y servir.')).toEqual([30]);
    expect(secs('Cuocere per 10 minuti.')).toEqual([600]);
    expect(secs('Bake for 1 hour.')).toEqual([3600]);
    expect(secs('Laisser reposer 2 heures.')).toEqual([7200]);
  });

  it('handles compound hours and ranges', () => {
    expect(secs('Cuire 1 h 30 à feu doux.')).toEqual([5400]);
    expect(secs('Cuire 1h30.')).toEqual([5400]);
    expect(secs('Simmer 1 hour and 15 minutes.')).toEqual([4500]);
    expect(secs('Cook 3-4 minutes per side.')).toEqual([240]);
    expect(secs('Hornear de 20 a 25 minutos.')).toEqual([1500]);
    expect(secs('Rest ½ hour.')).toEqual([1800]);
    expect(secs('Cook 1,5 min.')).toEqual([90]);
  });

  it('finds several durations and keeps their text', () => {
    const found = findDurations('Stir-fry the onion for 3 min, then add tomato for 1 min.');
    expect(found.map((d) => d.text)).toEqual(['3 min', '1 min']);
  });

  it('ignores lookalikes', () => {
    expect(secs('Add 2 mince pies and 1 huile.')).toEqual([]);
    expect(secs('Preheat to 180 °C.')).toEqual([]);
    expect(secs('Use 4 eggs.')).toEqual([]);
    expect(secs('0 min')).toEqual([]);
  });
});

describe('splitStepTimers', () => {
  it('splits text around chips', () => {
    expect(splitStepTimers('Cook 2 min. Serve.')).toEqual([
      { kind: 'text', text: 'Cook ' },
      { kind: 'timer', text: '2 min', seconds: 120 },
      { kind: 'text', text: '. Serve.' },
    ]);
    expect(splitStepTimers('No time here')).toEqual([{ kind: 'text', text: 'No time here' }]);
  });
});

describe('formatClock', () => {
  it('formats', () => {
    expect(formatClock(161)).toBe('2:41');
    expect(formatClock(3720)).toBe('1:02:00');
    expect(formatClock(-3)).toBe('0:00');
  });
});
