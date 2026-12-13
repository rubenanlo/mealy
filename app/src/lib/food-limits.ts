import type { IngredientRow } from '@/lib/worker';

/**
 * Per-person "Can't eat" limits (persons.diet_profile.limits, no migration).
 * The AI planner never gives someone a dish that breaks a limit unless every
 * offending line has a swap; flagged dishes get a fix sheet. Matching is by
 * words in the ingredient lines (recipes are in en/es/fr/ca/it), so it is
 * deterministic and works offline. Everything here is pure.
 */

export type LimitGroup = 'lactose' | 'gluten' | 'nuts' | 'shellfish' | 'egg' | 'pork';

/** Lactose has levels; the other groups are always "none at all". */
export type LactoseLevel = 'none' | 'lactose_free_ok' | 'small_ok';

export interface FoodLimit {
  group: LimitGroup;
  level: LactoseLevel;
}

export const LIMIT_GROUPS: readonly LimitGroup[] = ['lactose', 'gluten', 'nuts', 'shellfish', 'egg', 'pork'];

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

const words = (list: string[]) => new RegExp(`(^|[^a-z])(${list.join('|')})([^a-z]|$)`);

/** Lines marked lactose-free (or plant-based) never count as dairy. */
const LACTOSE_FREE = words([
  'lactose[- ]?free',
  'sans lactose',
  'sin lactosa',
  'sense lactosa',
  'senza lattosio',
  'deslactosad[ao]s?',
  'delactosee?',
  'vegan',
  'vegetal',
  'oat milk',
  'almond milk',
  'soy milk',
  'coconut milk',
  'lait de coco',
  'leche de coco',
  'llet de coco',
  'latte di cocco',
  'coconut cream',
  'creme de coco',
  'peanut butter',
  'beurre de cacahuete',
  'cacao butter',
  'cocoa butter',
]);

/** Hard cheeses aged long enough to hold almost no lactose. */
const AGED_CHEESE = words([
  'parmesan',
  'parmigiano',
  'parmesano',
  'grana padano',
  'pecorino',
  'comte',
  'gruyere',
  'emmental',
  'manchego',
  'mimolette',
  'beaufort',
]);

/** Fresh, high-lactose dairy: flagged even at "small amounts OK". */
const HIGH_LACTOSE = words([
  'milk',
  'lait',
  'leche',
  'llet',
  'latte',
  'cream',
  'creme',
  'nata',
  'crema de leche',
  'panna',
  'ricotta',
  'requeson',
  'mascarpone',
  'cream cheese',
  'fromage frais',
  'queso fresco',
  'mato',
  'cottage',
  'yogh?o?urt',
  'yaourt',
  'yogur',
  'iogurt',
  'ice cream',
  'helado',
  'glace',
  'condensed',
  'evaporated',
  'bechamel',
  'besamel',
  'buttermilk',
  'kefir',
  'quark',
]);

/** Other dairy: flagged unless the level is "small amounts OK". */
const OTHER_DAIRY = words([
  'butter',
  'beurre',
  'mantequilla',
  'mantega',
  'burro',
  'cheese',
  'fromage',
  'queso',
  'formatge',
  'formaggio',
  'feta',
  'mozzarella',
  'burrata',
  'brie',
  'camembert',
  'cheddar',
  'gouda',
  'halloumi',
  'paneer',
  'chevre',
  'goat cheese',
  'roquefort',
  'gorgonzola',
  'stracciatella',
  'raclette',
  'reblochon',
  'ghee',
]);

const GROUP_WORDS: Record<Exclude<LimitGroup, 'lactose'>, RegExp> = {
  gluten: words([
    'flour',
    'farine',
    'harina',
    'farina',
    'wheat',
    'ble',
    'trigo',
    'blat',
    'grano',
    'pasta',
    'pates',
    'spaghetti',
    'linguine',
    'tagliatelle',
    'penne',
    'macaroni',
    'lasagn[ae]',
    'gnocchi',
    'noodles?',
    'couscous',
    'bulgur',
    'semolina',
    'semoule',
    'bread',
    'pain',
    'pan',
    'breadcrumbs',
    'chapelure',
    'pan rallado',
    'puff pastry',
    'pate feuilletee',
    'hojaldre',
    'tortillas? de trigo',
    'flour tortillas?',
    'barley',
    'orge',
    'cebada',
    'rye',
    'seigle',
    'centeno',
    'galets',
    'fideos?',
    'soy sauce',
    'sauce soja',
    'salsa de soja',
  ]),
  nuts: words([
    'almonds?',
    'amandes?',
    'almendras?',
    'ametlles?',
    'mandorle',
    'walnuts?',
    'noix',
    'nueces',
    'nous',
    'hazelnuts?',
    'noisettes?',
    'avellanas?',
    'cashews?',
    'cajou',
    'anacardos?',
    'pistachios?',
    'pistaches?',
    'pistachos?',
    'pecans?',
    'pine nuts?',
    'pignons?',
    'pinones?',
    'peanuts?',
    'cacahuetes?',
    'cacahuates?',
    'mani',
  ]),
  shellfish: words([
    'shrimps?',
    'prawns?',
    'gambas?',
    'langostinos?',
    'crevettes?',
    'gamberi',
    'lobster',
    'homard',
    'langosta',
    'bogavante',
    'crab',
    'crabe',
    'cangrejo',
    'mussels?',
    'moules?',
    'mejillon(es)?',
    'musclos?',
    'clams?',
    'almejas?',
    'palourdes?',
    'oysters?',
    'huitres?',
    'ostras?',
    'scallops?',
    'saint[- ]jacques',
    'vieiras?',
    'squid',
    'calamar(es)?',
    'encornets?',
    'octopus',
    'pulpo',
    'poulpe',
  ]),
  egg: words(['eggs?', 'oeufs?', 'huevos?', 'ous?', 'uova', 'uovo', 'yolks?', 'jaunes?', 'yemas?', 'mayonnaise', 'mayonesa', 'mayo', 'alioli', 'aioli']),
  pork: words([
    'pork',
    'porc',
    'cerdo',
    'porc',
    'maiale',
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
    'salchichas?',
    'butifarra',
    'botifarra',
    'fuet',
    'salami',
    'lomo',
    'llom',
    'secreto',
    'presa',
    'sobrasada',
    'morcilla',
    'guanciale',
  ]),
};

/** The plain group key for every limit in a raw diet_profile.limits value. */
export function parseLimits(raw: unknown): FoodLimit[] {
  if (!Array.isArray(raw)) return [];
  const out: FoodLimit[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const group = (item as { group?: unknown }).group;
    if (typeof group !== 'string' || !(LIMIT_GROUPS as readonly string[]).includes(group)) continue;
    if (out.some((l) => l.group === group)) continue;
    const level = (item as { level?: unknown }).level;
    out.push({
      group: group as LimitGroup,
      level:
        group === 'lactose' && (level === 'none' || level === 'small_ok' || level === 'lactose_free_ok')
          ? level
          : group === 'lactose'
            ? 'lactose_free_ok'
            : 'none',
    });
  }
  return out;
}

/** True when this ingredient line breaks the limit. */
export function lineBreaks(limit: FoodLimit, line: string): boolean {
  const text = fold(line);
  if (limit.group !== 'lactose') return GROUP_WORDS[limit.group].test(text);
  const free = LACTOSE_FREE.test(text);
  const aged = AGED_CHEESE.test(text);
  const high = HIGH_LACTOSE.test(text);
  const other = OTHER_DAIRY.test(text);
  if (limit.level === 'none') return high || other || aged;
  if (free) return false;
  if (limit.level === 'small_ok') return high;
  // lactose_free_ok: aged hard cheese is fine unless the line also has fresh dairy.
  if (aged && !high) return false;
  return high || other;
}

export interface LimitHit {
  /** The ingredient line as written in the recipe. */
  line: string;
  /** Ingredient name of that line. */
  name: string;
  /** Suggested replacement name, or null when there's no simple swap. */
  swap: string | null;
}

const LACTOSE_SWAPS: { re: RegExp; to: (name: string) => string }[] = [
  { re: words(['butter', 'beurre', 'mantequilla', 'mantega', 'burro', 'ghee']), to: () => 'olive oil' },
  { re: words(['bechamel', 'besamel']), to: () => 'lactose-free béchamel' },
];

/** What replaces an offending line, or null when there's nothing simple. */
export function swapFor(limit: FoodLimit, name: string): string | null {
  if (limit.group === 'lactose') {
    if (limit.level === 'none') {
      const folded = fold(name);
      for (const s of LACTOSE_SWAPS) if (s.re.test(folded)) return s.to(name);
      if (/(milk|lait|leche|llet|latte)/.test(folded)) return 'oat milk';
      if (/(cream|creme|nata|panna)/.test(folded)) return 'oat cream';
      return null;
    }
    const folded = fold(name);
    for (const s of LACTOSE_SWAPS) if (s.re.test(folded)) return s.to(name);
    return `lactose-free ${name.trim()}`;
  }
  if (limit.group === 'gluten') {
    const folded = fold(name);
    if (/(pasta|pates|spaghetti|linguine|tagliatelle|penne|macaroni|fideo|galets|noodle)/.test(folded))
      return `gluten-free ${name.trim()}`;
    if (/(flour|farine|harina|farina)/.test(folded)) return 'gluten-free flour';
    if (/(bread|pain|pan)/.test(folded)) return `gluten-free ${name.trim()}`;
    if (/(soy sauce|sauce soja|salsa de soja)/.test(folded)) return 'tamari';
    return null;
  }
  return null;
}

/** Offending lines of a recipe for one limit, with their swaps. */
export function limitHits(limit: FoodLimit, ingredients: readonly Pick<IngredientRow, 'name' | 'raw'>[]): LimitHit[] {
  const hits: LimitHit[] = [];
  for (const ing of ingredients) {
    const line = ing.raw || ing.name;
    if (!line) continue;
    if (!lineBreaks(limit, line) && !lineBreaks(limit, ing.name)) continue;
    hits.push({ line, name: ing.name || line, swap: swapFor(limit, ing.name || line) });
  }
  return hits;
}

export interface PersonLimits {
  personId: string;
  name: string;
  limits: FoodLimit[];
}

export interface DishFlag {
  personId: string;
  name: string;
  group: LimitGroup;
  hits: LimitHit[];
  /** Every offending line has a swap. */
  fixable: boolean;
}

/** Every limit this recipe breaks for the people eating it. */
export function dishFlags(
  people: readonly PersonLimits[],
  ingredients: readonly Pick<IngredientRow, 'name' | 'raw'>[]
): DishFlag[] {
  const flags: DishFlag[] = [];
  for (const p of people) {
    for (const limit of p.limits) {
      const hits = limitHits(limit, ingredients);
      if (hits.length === 0) continue;
      flags.push({ personId: p.personId, name: p.name, group: limit.group, hits, fixable: hits.every((h) => h.swap !== null) });
    }
  }
  return flags;
}

/**
 * Planner score for a dish: a dish someone at the table can't eat and that
 * can't be fixed is near-forbidden; a fixable one loses a little, so a dish
 * that needs no swap wins between equals.
 */
export function limitPenalty(flags: readonly DishFlag[]): number {
  if (flags.length === 0) return 0;
  return flags.some((f) => !f.fixable) ? -3000 : -150;
}

/** Apply the swaps to a recipe's ingredient list (for a household "My version"). */
export function applyLimitSwaps<T extends IngredientRow>(ingredients: readonly T[], flags: readonly DishFlag[]): T[] {
  const byLine = new Map<string, string>();
  for (const f of flags) for (const h of f.hits) if (h.swap) byLine.set(h.line, h.swap);
  return ingredients.map((ing) => {
    const swap = byLine.get(ing.raw || ing.name);
    if (!swap) return ing;
    const amount = [ing.quantity ?? null, ing.unit ?? null].filter((x) => x !== null && x !== '').join(' ');
    return { ...ing, name: swap, raw: amount ? `${amount} ${swap}` : swap };
  });
}
