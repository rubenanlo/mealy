import type { IngredientRow } from '@/lib/worker';

/**
 * Kitchen-friendly amounts for scaled recipes (display only).
 *
 * Scaling a recipe by ½ used to show "0.5 tbsp", and ⅓ cup became "0.3 cup".
 * Cooks measure with spoons and cups, so after scaling we move spoon and cup
 * amounts to the measure that reads cleanly in the SAME language and style
 * ("½ tbsp" → "1½ tsp", "6 tbsp" stays, "12 tbsp" → "¾ cup"), and show
 * fractions instead of decimals. Grams and millilitres round to sensible
 * steps and step down from kg/l when below 1. Stored quantities never change.
 */

type Family = 'tsp' | 'tbsp' | 'cup';
/** Teaspoons per measure (tsp 5 ml, tbsp 15 ml, cup 240 ml). */
const TSP: Record<Family, number> = { tsp: 1, tbsp: 3, cup: 48 };

/** Singular/plural spelling of each measure, per writing style. */
type Style = Record<Family, [string, string]>;
const STYLES: Record<string, Style> = {
  enShort: { tsp: ['tsp', 'tsp'], tbsp: ['tbsp', 'tbsp'], cup: ['cup', 'cups'] },
  enLong: { tsp: ['teaspoon', 'teaspoons'], tbsp: ['tablespoon', 'tablespoons'], cup: ['cup', 'cups'] },
  frShort: { tsp: ['c. à c.', 'c. à c.'], tbsp: ['c. à s.', 'c. à s.'], cup: ['tasse', 'tasses'] },
  frTiny: { tsp: ['càc', 'càc'], tbsp: ['càs', 'càs'], cup: ['tasse', 'tasses'] },
  frLong: {
    tsp: ['cuillère à café', 'cuillères à café'],
    tbsp: ['cuillère à soupe', 'cuillères à soupe'],
    cup: ['tasse', 'tasses'],
  },
  esShort: { tsp: ['cdta', 'cdtas'], tbsp: ['cda', 'cdas'], cup: ['taza', 'tazas'] },
  esLong: { tsp: ['cucharadita', 'cucharaditas'], tbsp: ['cucharada', 'cucharadas'], cup: ['taza', 'tazas'] },
  it: { tsp: ['cucchiaino', 'cucchiaini'], tbsp: ['cucchiaio', 'cucchiai'], cup: ['tazza', 'tazze'] },
};

/** Every spelling we read → its measure and the style to answer in. */
const SPOONS = new Map<string, { family: Family; style: string }>();
for (const [style, forms] of Object.entries(STYLES)) {
  for (const family of ['tsp', 'tbsp', 'cup'] as Family[]) {
    for (const form of forms[family]) {
      if (!SPOONS.has(form)) SPOONS.set(form, { family, style });
    }
  }
}
for (const [alias, target] of [
  ['tbs', 'tbsp'],
  ['tbps', 'tbsp'],
  ['tbsps', 'tbsp'],
  ['tsps', 'tsp'],
  ['c. à s', 'c. à s.'],
  ['c. à c', 'c. à c.'],
  ['cas', 'càs'],
  ['cac', 'càc'],
  ['cs', 'càs'],
  ['cc', 'càc'],
  ['cuillères à soupe', 'cuillère à soupe'],
  ['cuillères à café', 'cuillère à café'],
] as const) {
  const hit = SPOONS.get(target);
  if (hit) SPOONS.set(alias, hit);
}

const METRIC_MASS: Record<string, number> = { g: 1, gr: 1, kg: 1000 };
const METRIC_VOLUME: Record<string, number> = { ml: 1, cl: 10, dl: 100, l: 1000 };
const METRIC_WORDS = new Set([
  'gram', 'grams', 'gramme', 'grammes', 'gramo', 'gramos', 'grammo', 'grammi',
  'kilo', 'kilos', 'litre', 'litres', 'liter', 'liters', 'litro', 'litros', 'litri', 'mg',
]);

const norm = (unit: string | null | undefined) => (unit ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Round to the nearest multiple of `step`. */
const toStep = (n: number, step: number) => Math.round(n / step) * step;

/** Closest "kitchen" value: thirds or quarters, whichever is nearer. */
function niceCups(n: number): number {
  const q = toStep(n, 0.25);
  const t = toStep(n, 1 / 3);
  return Math.abs(t - n) < Math.abs(q - n) ? t : q;
}

function spoonAmount(totalTsp: number, original: Family, style: string): { quantity: number; unit: string } {
  const forms = STYLES[style] ?? STYLES.enShort;
  const pick = (family: Family, quantity: number) => ({
    quantity,
    unit: forms[family][quantity > 1 ? 1 : 0],
  });
  const cups = totalTsp / TSP.cup;
  const tbsp = totalTsp / TSP.tbsp;
  // Cups from ¼ cup up, when the recipe already speaks in cups or it lands on
  // a clean fraction (12 tbsp → ¾ cup).
  if (cups >= 0.25) {
    const nice = niceCups(cups);
    if (original === 'cup' || Math.abs(nice - cups) / cups < 0.04) return pick('cup', nice);
  }
  if (tbsp >= 1) {
    // A teaspoon recipe keeps teaspoons up to 2 tsp ("2 tsp", not "⅔ tbsp").
    if (original === 'tsp' && totalTsp <= 2) return pick('tsp', toStep(totalTsp, 0.25));
    return pick('tbsp', toStep(tbsp, 0.5));
  }
  const tsp = totalTsp >= 1 ? toStep(totalTsp, 0.25) : Math.max(0.125, toStep(totalTsp, 0.125));
  return pick('tsp', tsp);
}

function roundMetric(n: number): number {
  if (n >= 100) return toStep(n, 5);
  if (n >= 10) return Math.round(n);
  return Math.round(n * 10) / 10;
}

/**
 * The same ingredient with a kitchen-friendly quantity and unit. Lines with no
 * quantity, and units we don't know, keep their unit; counts ("2 eggs",
 * "1 clove") round to the nearest quarter.
 */
export function tidyAmount(ing: IngredientRow): IngredientRow {
  if (ing.quantity === null || !Number.isFinite(ing.quantity) || ing.quantity <= 0) return ing;
  const unit = norm(ing.unit);
  const spoon = SPOONS.get(unit);
  if (spoon) {
    const next = spoonAmount(ing.quantity * TSP[spoon.family], spoon.family, spoon.style);
    return { ...ing, ...next };
  }
  if (unit in METRIC_MASS) {
    const g = ing.quantity * METRIC_MASS[unit];
    if (unit === 'kg' && g < 1000) return { ...ing, quantity: roundMetric(g), unit: 'g' };
    return { ...ing, quantity: unit === 'kg' ? Math.round(ing.quantity * 100) / 100 : roundMetric(ing.quantity) };
  }
  if (unit in METRIC_VOLUME) {
    const ml = ing.quantity * METRIC_VOLUME[unit];
    if ((unit === 'l' && ml < 1000) || (unit !== 'ml' && ml < 10)) {
      return { ...ing, quantity: roundMetric(ml), unit: 'ml' };
    }
    if (unit === 'cl' || unit === 'dl') return { ...ing, quantity: Math.round(ing.quantity * 10) / 10 };
    return { ...ing, quantity: Math.round(ing.quantity * 100) / 100 };
  }
  if (METRIC_WORDS.has(unit)) return { ...ing, quantity: roundMetric(ing.quantity) };
  // Counts, pinches, cloves, tins, ounces…: quarters below 10, whole above.
  const q = ing.quantity >= 10 ? Math.round(ing.quantity) : Math.max(0.25, toStep(ing.quantity, 0.25));
  return { ...ing, quantity: q };
}

const FRACTIONS: [number, string][] = [
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
];

const isMetric = (unit: string) =>
  unit in METRIC_MASS || unit in METRIC_VOLUME || METRIC_WORDS.has(unit);

/** "1½", "⅓", "2" — or "0.5" for metric units, where decimals are normal. */
export function formatQuantity(quantity: number, unit: string | null | undefined): string {
  const u = norm(unit);
  if (isMetric(u)) return String(Math.round(quantity * 100) / 100);
  const whole = Math.floor(quantity + 1e-6);
  const rest = quantity - whole;
  if (rest < 0.02) return String(whole);
  for (const [value, glyph] of FRACTIONS) {
    if (Math.abs(rest - value) < 0.02) return whole > 0 ? `${whole}${glyph}` : glyph;
  }
  if (rest > 0.98) return String(whole + 1);
  return String(Math.round(quantity * 10) / 10);
}

/** "1½ tsp", "200 g", "2" — the amount column of an ingredient line. */
export function amountText(ing: Pick<IngredientRow, 'quantity' | 'unit'>): string {
  if (ing.quantity === null || ing.quantity === undefined) return ing.unit ?? '';
  const q = formatQuantity(ing.quantity, ing.unit);
  return ing.unit ? `${q} ${ing.unit}` : q;
}
