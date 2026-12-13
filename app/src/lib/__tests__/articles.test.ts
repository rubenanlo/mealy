import { articleBody, pickKitchenNotes, recipesUsing, techniquesByStep, type Article } from '@/lib/articles';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const body = (title: string) => ({ title, lede: '', why: '', steps: [], mistakes: [], moments: [], tip: '' });

function article(id: string, over: Partial<Article> = {}): Article {
  return {
    id,
    kind: 'technique',
    slug: id,
    technique: id,
    content: { en: body(`EN ${id}`), es: body(`ES ${id}`) },
    read_minutes: 3,
    source_url: null,
    source_author: null,
    created_at: '2026-12-01T00:00:00Z',
    ...over,
  };
}

const NOW = new Date('2026-12-13T12:00:00Z');

describe('articleBody', () => {
  it('uses the app language, English when missing', () => {
    expect(articleBody(article('a'), 'es')?.title).toBe('ES a');
    expect(articleBody(article('a'), 'it')?.title).toBe('EN a');
  });
});

describe('pickKitchenNotes', () => {
  it('leads with the guide for the next upcoming meal', () => {
    const arts = [article('searing'), article('pasta-water'), article('emulsions')];
    const links = [{ recipe_id: 'lomo', article_id: 'searing', step_index: 1 }];
    const pick = pickKitchenNotes(
      arts,
      links,
      [{ recipeId: 'lomo', title: 'Lomo saltado', day: 1, slot: 'dinner', daysAway: 2 }],
      NOW
    )!;
    expect(pick.lead.id).toBe('searing');
    expect(pick.reason).toEqual({ kind: 'upcoming', meal: expect.objectContaining({ title: 'Lomo saltado' }) });
    expect(pick.more).toHaveLength(2);
    expect(pick.more.map((m) => m.article.id)).not.toContain('searing');
  });

  it('ignores meals further than 3 days away and leads with a fresh reel', () => {
    const reel = article('reel-1', { kind: 'reel', technique: null, created_at: '2026-12-12T00:00:00Z' });
    const arts = [article('searing'), reel];
    const pick = pickKitchenNotes(
      arts,
      [{ recipe_id: 'lomo', article_id: 'searing', step_index: 0 }],
      [{ recipeId: 'lomo', title: 'Lomo', day: 5, slot: 'lunch', daysAway: 6 }],
      NOW
    )!;
    expect(pick.lead.id).toBe('reel-1');
    expect(pick.reason.kind).toBe('reel');
  });

  it('returns null with no articles', () => {
    expect(pickKitchenNotes([], [], [], NOW)).toBeNull();
  });
});

describe('links', () => {
  const searing = article('searing');
  const reel = article('reel-1', { kind: 'reel', technique: 'searing' });
  const links = [
    { recipe_id: 'r1', article_id: 'searing', step_index: 3 },
    { recipe_id: 'r1', article_id: 'searing', step_index: 1 },
    { recipe_id: 'r2', article_id: 'other', step_index: 0 },
  ];

  it('a reel article shows the recipes of the guide it relates to, first step', () => {
    expect([...recipesUsing(reel, [searing, reel], links)]).toEqual([['r1', 1]]);
  });

  it('groups guides by step, skipping unknown articles', () => {
    const map = techniquesByStep(['r1', 'r2'], [searing], links);
    expect([...map.keys()].sort()).toEqual([1, 3]);
    expect(map.get(1)?.[0].id).toBe('searing');
  });
});
