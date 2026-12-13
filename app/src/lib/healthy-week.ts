import { coreProteins } from '@/lib/category';
import type { MealSlot } from '@/lib/plan';

/**
 * "Healthy week": the week's meals checked against Spain's AESAN dietary
 * recommendations for adults (2022): pulses at least 4 times a week, fish at
 * least 3, meat at most 3 (mostly poultry), processed meat as little as
 * possible, vegetables in every meal. The planner aims for them; the card on
 * the proposal shows which the week meets. Pure and testable.
 */

export type HealthTarget = 'pulses' | 'fish' | 'meat' | 'processed' | 'veg';

export const HEALTH_TARGETS: readonly HealthTarget[] = ['pulses', 'fish', 'meat', 'processed', 'veg'];

/** AESAN 2022 weekly targets. `veg` is per meal (every meal at home). */
export const HEALTH_RULES = {
  pulses: { min: 4 },
  fish: { min: 3 },
  meat: { max: 3 },
  processed: { max: 1 },
} as const;

/** Planner buckets (AutoCandidate.kinds) for the two groups that aren't protein categories. */
export const PULSES_KIND = 'pulses';
export const PROCESSED_KIND = 'processed';

export interface DishGroups {
  fish: boolean;
  meat: boolean;
  poultry: boolean;
  pulses: boolean;
  processed: boolean;
  veg: boolean;
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
const words = (list: string[]) => new RegExp(`(^|[^a-z])(${list.join('|')})([^a-z]|$)`);

const PULSES = words([
  'chickpeas?',
  'garbanzos?',
  'pois chiches?',
  'cigrons?',
  'ceci',
  'lentils?',
  'lentejas?',
  'lentilles?',
  'llenties',
  'llentia',
  'lenticchie',
  'alubias?',
  'judias blancas',
  'judias pintas',
  'fesols?',
  'mongetes',
  'frijol(es)?',
  'haricots? (blancs?|rouges?|noirs?|secs?)',
  'flageolets?',
  'cannellini',
  'borlotti',
  '(white|black|kidney|pinto|butter|navy|haricot|broad) beans?',
  'fava',
  'habas',
  'faves',
  'dal',
  'dhal',
  'daal',
  'hummus',
  'houmous',
  'split peas?',
  'pois casses',
  'edamame',
]);

const PROCESSED = words([
  'bacon',
  'lardons?',
  'pancetta',
  'panceta',
  'ham',
  'jambon',
  'jamon',
  'pernil',
  'prosciutto',
  'chorizo',
  'sausages?',
  'saucisses?',
  'saucisson',
  'salchichas?',
  'butifarra',
  'botifarra',
  'fuet',
  'salami',
  'salchichon',
  'sobrasada',
  'morcilla',
  'mortadella',
  'hot dogs?',
  'guanciale',
  'speck',
  'cecina',
]);

const POULTRY = words([
  'chicken',
  'poulet',
  'volaille',
  'pollo',
  'pollastre',
  'turkey',
  'dinde',
  'pavo',
  'gall dindi',
  'tacchino',
  'duck',
  'canard',
  'pato',
  'rabbit',
  'lapin',
  'conejo',
  'conill',
  'coniglio',
]);

const VEG = words([
  'tomato(es)?',
  'tomates?',
  'tomaquets?',
  'pomodori',
  'lettuce',
  'laitue',
  'lechuga',
  'enciam',
  'salad',
  'salade',
  'ensalada',
  'amanida',
  'insalata',
  'spinach',
  'epinards?',
  'espinacas?',
  'espinacs',
  'spinaci',
  'courgettes?',
  'zucchin[ie]',
  'calabacin(es)?',
  'carbasso',
  'aubergines?',
  'eggplants?',
  'berenjenas?',
  'alberginies?',
  'peppers?',
  'poivrons?',
  'pimientos?',
  'pebrots?',
  'peperoni',
  'carrots?',
  'carottes?',
  'zanahorias?',
  'pastanagues?',
  'broccoli',
  'brocoli',
  'cauliflower',
  'chou[- ]fleur',
  'coliflor',
  'cabbage',
  'chou',
  'col',
  'col lombarda',
  'kale',
  'green beans?',
  'haricots verts',
  'judias verdes',
  'mongetes tendres',
  'peas',
  'petits pois',
  'guisantes',
  'pesols',
  'asparagus',
  'asperges?',
  'esparragos',
  'esparrecs',
  'mushrooms?',
  'champignons?',
  'champinones?',
  'setas?',
  'bolets',
  'cucumbers?',
  'concombres?',
  'pepinos?',
  'cogombres?',
  'leeks?',
  'poireaux?',
  'puerros?',
  'porros?',
  'squash',
  'pumpkin',
  'potiron',
  'courge',
  'calabaza',
  'carbassa',
  'artichokes?',
  'artichauts?',
  'alcachofas?',
  'carxofes?',
  'beetroots?',
  'betteraves?',
  'remolacha',
  'chard',
  'blettes?',
  'acelgas?',
  'bledes',
  'arugula',
  'rocket',
  'roquette',
  'rucula',
  'endives?',
  'fennel',
  'fenouil',
  'hinojo',
  'celery',
  'celeri',
  'apio',
  'radish(es)?',
  'radis',
  'rabanos?',
  'avocados?',
  'avocats?',
  'aguacates?',
  'bok choy',
  'pak choi',
]);

const anyLine = (re: RegExp, lines: readonly string[]) => lines.some((l) => re.test(fold(l)));

/**
 * Food groups of one dish, from its protein category, title and ingredient
 * lines (and canonical 'vegetable' matches, passed in as `vegMatch`).
 */
export function dishGroups(input: {
  title: string;
  category: string | null;
  ingredients: readonly string[];
  vegMatch?: boolean;
}): DishGroups {
  const cores = input.category ? coreProteins(input.category) : [];
  const lines = [input.title, ...input.ingredients];
  const processed = anyLine(PROCESSED, lines);
  const meat = cores.includes('meat') || processed;
  return {
    fish: cores.includes('fish'),
    meat,
    poultry: meat && anyLine(POULTRY, lines),
    pulses: input.category === 'legume' || anyLine(PULSES, lines),
    processed,
    veg: !!input.vegMatch || anyLine(VEG, lines),
  };
}

export interface HealthMeal {
  day: number;
  slot: MealSlot;
  /** Every dish served at this meal (main, sides, plates). */
  dishes: DishGroups[];
}

export interface HealthLine {
  target: HealthTarget;
  count: number;
  /** For veg: number of meals; for the others the weekly bound. */
  of: number;
  ok: boolean;
}

export interface HealthReport {
  lines: HealthLine[];
  met: number;
  /** Meals at home without a vegetable. */
  noVeg: { day: number; slot: MealSlot }[];
}

/** Check a week's meals (one entry per meal at home) against the targets. */
export function healthReport(meals: readonly HealthMeal[]): HealthReport {
  const has = (m: HealthMeal, k: keyof DishGroups) => m.dishes.some((d) => d[k]);
  const count = (k: keyof DishGroups) => meals.filter((m) => has(m, k)).length;
  const pulses = count('pulses');
  const fish = count('fish');
  const meat = count('meat');
  const processed = count('processed');
  const noVeg = meals.filter((m) => !has(m, 'veg')).map((m) => ({ day: m.day, slot: m.slot }));
  const lines: HealthLine[] = [
    { target: 'pulses', count: pulses, of: HEALTH_RULES.pulses.min, ok: pulses >= HEALTH_RULES.pulses.min },
    { target: 'fish', count: fish, of: HEALTH_RULES.fish.min, ok: fish >= HEALTH_RULES.fish.min },
    { target: 'meat', count: meat, of: HEALTH_RULES.meat.max, ok: meat <= HEALTH_RULES.meat.max },
    { target: 'processed', count: processed, of: HEALTH_RULES.processed.max, ok: processed <= HEALTH_RULES.processed.max },
    { target: 'veg', count: meals.length - noVeg.length, of: meals.length, ok: noVeg.length === 0 },
  ];
  return { lines, met: lines.filter((l) => l.ok).length, noVeg };
}

export interface SwapCell {
  day: number;
  slot: MealSlot;
  recipeId: string;
  /** Usual or pinned dishes are swapped only as a last resort. */
  usual: boolean;
}

export interface HealthSwap {
  target: HealthTarget;
  day: number;
  slot: MealSlot;
  fromId: string;
  toId: string;
}

/**
 * One swap per missed target (veg aside): which proposed meal to replace and
 * with what. `pick(cell, want)` returns the best library dish for that cell
 * that has the wanted group (the planner's own scoring), or null.
 */
export function healthSwaps(
  report: HealthReport,
  cells: readonly SwapCell[],
  groupsOf: (recipeId: string) => DishGroups | null,
  pick: (cell: SwapCell, want: (g: DishGroups) => boolean) => string | null
): HealthSwap[] {
  const out: HealthSwap[] = [];
  const taken = new Set<string>();
  const ck = (c: { day: number; slot: MealSlot }) => `${c.day}-${c.slot}`;
  const order = (pred: (g: DishGroups) => boolean) =>
    cells
      .filter((c) => !taken.has(ck(c)))
      .filter((c) => {
        const g = groupsOf(c.recipeId);
        return !!g && pred(g);
      })
      .sort((a, b) => Number(a.usual) - Number(b.usual));
  const tryOn = (target: HealthTarget, from: (g: DishGroups) => boolean, want: (g: DishGroups) => boolean) => {
    for (const cell of order(from)) {
      const toId = pick(cell, want);
      if (!toId || toId === cell.recipeId) continue;
      taken.add(ck(cell));
      out.push({ target, day: cell.day, slot: cell.slot, fromId: cell.recipeId, toId });
      return;
    }
  };
  const miss = (t: HealthTarget) => report.lines.find((l) => l.target === t && !l.ok);
  if (miss('processed')) tryOn('processed', (g) => g.processed, (g) => !g.processed && !g.meat);
  if (miss('meat')) tryOn('meat', (g) => g.meat && !g.poultry, (g) => !g.meat);
  if (miss('pulses')) {
    // Replace a meat dish first (meat is usually what's left over), else anything but fish.
    tryOn('pulses', (g) => g.meat && !g.pulses, (g) => g.pulses && !g.meat);
    if (!out.some((s) => s.target === 'pulses')) tryOn('pulses', (g) => !g.fish && !g.pulses, (g) => g.pulses);
  }
  if (miss('fish')) tryOn('fish', (g) => g.meat && !g.fish, (g) => g.fish && !g.processed);
  return out;
}
