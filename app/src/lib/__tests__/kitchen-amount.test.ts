import { amountText, formatQuantity, tidyAmount } from '@/lib/kitchen-amount';
import { rescaleIngredients } from '@/lib/servings';

const ing = (quantity: number | null, unit: string | null) => ({
  raw: 'x', quantity, unit, name: 'x', group: null, fodmap: null,
});
/** Scale like the recipe page does, then show the amount column. */
const scaled = (q: number, unit: string | null, factor: number) =>
  amountText(tidyAmount(rescaleIngredients([ing(q, unit)], factor, true)[0]));

describe('kitchen amounts after scaling', () => {
  it('moves half a tablespoon to teaspoons, in the same language', () => {
    expect(scaled(1, 'tbsp', 0.5)).toBe('1½ tsp');
    expect(scaled(1, 'tablespoon', 0.5)).toBe('1½ teaspoons');
    expect(scaled(1, 'cucharada', 0.5)).toBe('1½ cucharaditas');
    expect(scaled(1, 'c. à s.', 0.5)).toBe('1½ c. à c.');
    expect(scaled(1, 'cucchiaio', 0.5)).toBe('1½ cucchiaini');
  });

  it('keeps cups as cups with real fractions', () => {
    expect(scaled(1, 'cup', 1 / 3)).toBe('⅓ cup');
    expect(scaled(0.5, 'cup', 3)).toBe('1½ cups');
    expect(scaled(1, 'taza', 0.25)).toBe('¼ taza');
  });

  it('climbs to tablespoons or cups when that reads cleanly', () => {
    expect(scaled(1, 'tsp', 3)).toBe('1 tbsp');
    expect(scaled(2, 'tsp', 3)).toBe('2 tbsp');
    expect(scaled(4, 'tbsp', 2)).toBe('½ cup');
    expect(scaled(5, 'tbsp', 2)).toBe('10 tbsp');
    expect(scaled(1, 'tsp', 2)).toBe('2 tsp');
  });

  it('rounds metric to sensible steps and drops kg/l below one', () => {
    expect(scaled(250, 'g', 1 / 3)).toBe('83 g');
    expect(scaled(400, 'g', 1.5)).toBe('600 g');
    expect(scaled(333, 'g', 1.5)).toBe('500 g');
    expect(scaled(1, 'kg', 0.5)).toBe('500 g');
    expect(scaled(1, 'l', 0.25)).toBe('250 ml');
    expect(scaled(0.5, 'l', 0.1)).toBe('50 ml');
  });

  it('rounds counts to quarters', () => {
    expect(scaled(3, null, 0.5)).toBe('1½');
    expect(scaled(1, 'clove', 1 / 3)).toBe('¼ clove');
    expect(scaled(2, 'cans', 1.5)).toBe('3 cans');
  });
});

describe('formatQuantity', () => {
  it('shows fractions for kitchen units and decimals for metric', () => {
    expect(formatQuantity(0.5, 'tsp')).toBe('½');
    expect(formatQuantity(1.3333, 'cup')).toBe('1⅓');
    expect(formatQuantity(0.5, 'kg')).toBe('0.5');
    expect(formatQuantity(2, null)).toBe('2');
    expect(formatQuantity(0.3, 'tsp')).toBe('0.3');
  });
  it('leaves a line with no amount empty', () => {
    expect(amountText(ing(null, null))).toBe('');
  });
});
