import {
  findDuplicate,
  normalizeSourceUrl,
  normalizeTitle,
  type DuplicateCandidate,
} from '@/lib/duplicates';

const ing = (...names: string[]) => names.map((name) => ({ name }));

const library: DuplicateCandidate[] = [
  {
    id: 'pollo',
    title: 'Pollo, verduras, aceitunas y limón al horno',
    source_urls: ['https://www.instagram.com/reel/DdlCpVAIrK6/?stkn=MTIwcWs5MDU2eWx6bQ=='],
  },
  {
    id: 'leek',
    title: 'Leek Frittata',
    recipe_translations: [{ title: 'Frittata de puerro' }, { title: 'Frittata aux poireaux' }],
  },
  {
    id: 'dakos',
    title: 'Dakos salad',
    ingredients: ing(
      'cherry tomatoes',
      'tomatoes',
      'capers',
      'Kalamata olives',
      'red onion',
      'Cretan rusks',
      'parsley',
      'oregano',
      'feta',
      'olive oil'
    ),
  },
  {
    id: 'nyt',
    title: 'Carbonara',
    source_urls: ['https://cooking.nytimes.com/recipes/12965-spaghetti-carbonara?unlocked_article_code=abc'],
  },
  { id: 'mine', title: 'Leek Frittata', variant_of: 'leek' },
];

describe('normalizeSourceUrl', () => {
  it('reduces Instagram share links to the media id', () => {
    expect(normalizeSourceUrl('https://www.instagram.com/reel/DZX_TGdi_HE/?igsi=bmNi')).toBe(
      'instagram:DZX_TGdi_HE'
    );
    expect(normalizeSourceUrl('instagram.com/reel/DZX_TGdi_HE/?stkn=bmNi')).toBe('instagram:DZX_TGdi_HE');
  });

  it('drops query, hash, www and trailing slash on web pages', () => {
    expect(normalizeSourceUrl('https://www.Example.com/Recipe/?utm=1#top')).toBe('example.com/recipe');
  });

  it('keeps the YouTube video id from the query', () => {
    expect(normalizeSourceUrl('https://www.youtube.com/watch?v=abc123&t=4')).toBe('youtube:abc123');
    expect(normalizeSourceUrl('https://youtu.be/abc123')).toBe('youtube:abc123');
  });

  it('ignores text that is not a link', () => {
    expect(normalizeSourceUrl('2 eggs and some flour')).toBeNull();
    expect(normalizeSourceUrl(null)).toBeNull();
  });
});

describe('normalizeTitle', () => {
  it('ignores case, accents, punctuation and cookbook numbering', () => {
    expect(normalizeTitle('25. Keftedes Arni!')).toBe('keftedes arni');
    expect(normalizeTitle('§2. Frittata')).toBe('frittata');
    expect(normalizeTitle('POLLO A LA NARANJA')).toBe(normalizeTitle('Pollo a la naranja'));
    expect(normalizeTitle('Lomo a la sal')).toBe(normalizeTitle('Lómo  a la sal'));
  });
});

describe('findDuplicate', () => {
  it('matches the same reel saved with a different share token', () => {
    const m = findDuplicate(
      { url: 'https://www.instagram.com/reel/DdlCpVAIrK6/', title: 'Pollo con verduras' },
      library
    );
    expect(m).toMatchObject({ recipeId: 'pollo', reason: 'link' });
  });

  it('matches a web page whatever its tracking query', () => {
    const m = findDuplicate({ url: 'https://cooking.nytimes.com/recipes/12965-spaghetti-carbonara' }, library);
    expect(m).toMatchObject({ recipeId: 'nyt', reason: 'link' });
  });

  it('matches a title in another language via translations', () => {
    expect(findDuplicate({ title: 'Frittata de Puerro' }, library)).toMatchObject({
      recipeId: 'leek',
      reason: 'title',
    });
  });

  it('matches nearly the same ingredients under a different title', () => {
    const m = findDuplicate(
      {
        title: 'Greek Salad',
        ingredientNames: [
          'cherry tomatoes',
          'tomatoes',
          'capers',
          'kalamata olives',
          'red onion',
          'Cretan rusks',
          'parsley',
          'oregano',
          'feta',
          'olive oil',
        ],
      },
      library
    );
    expect(m).toMatchObject({ recipeId: 'dakos', reason: 'ingredients', shared: 10, total: 10 });
  });

  it('does not match a short list contained in a long one', () => {
    expect(
      findDuplicate({ title: 'Tomato salad', ingredientNames: ['tomatoes', 'capers', 'olive oil', 'oregano'] }, library)
    ).toBeNull();
  });

  it('skips the recipe itself and My version copies', () => {
    expect(findDuplicate({ title: 'Leek Frittata' }, library, 'leek')).toBeNull();
  });

  it('returns null for a new dish', () => {
    expect(findDuplicate({ title: 'Lomo saltado', url: 'https://example.com/lomo' }, library)).toBeNull();
  });
});
