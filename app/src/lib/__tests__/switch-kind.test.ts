import AsyncStorage from '@react-native-async-storage/async-storage';

import { canSwitchToArticle, keepAsRecipe, keptAsRecipe, looksLikeTip } from '../switch-kind';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/worker-url', () => ({ workerUrl: () => null }));

describe('canSwitchToArticle', () => {
  it('allows recipes captured from a reel or web page', () => {
    expect(canSwitchToArticle([{ kind: 'reel' }], null)).toBe(true);
    expect(canSwitchToArticle([{ kind: 'url' }], null)).toBe(true);
  });

  it('never offers it for photos, pastes, PDFs or versions', () => {
    expect(canSwitchToArticle([{ kind: 'photo' }], null)).toBe(false);
    expect(canSwitchToArticle([{ kind: 'paste' }], null)).toBe(false);
    expect(canSwitchToArticle([], null)).toBe(false);
    expect(canSwitchToArticle([{ kind: 'reel' }], 'original-id')).toBe(false);
  });
});

describe('looksLikeTip', () => {
  const reel = [{ kind: 'reel' }];
  it('flags a reel import with 2 or fewer ingredients', () => {
    expect(looksLikeTip({ ingredients: [1, 2], variant_of: null }, reel)).toBe(true);
    expect(looksLikeTip({ ingredients: [], variant_of: null }, reel)).toBe(true);
  });

  it('leaves real recipes, web pages and versions alone', () => {
    expect(looksLikeTip({ ingredients: [1, 2, 3], variant_of: null }, reel)).toBe(false);
    expect(looksLikeTip({ ingredients: [1], variant_of: null }, [{ kind: 'url' }])).toBe(false);
    expect(looksLikeTip({ ingredients: [1], variant_of: 'x' }, reel)).toBe(false);
  });
});

describe('Keep as recipe', () => {
  beforeEach(() => AsyncStorage.clear());

  it('remembers dismissed recipes once each', async () => {
    expect(await keptAsRecipe()).toEqual([]);
    await keepAsRecipe('r1');
    await keepAsRecipe('r2');
    await keepAsRecipe('r1');
    expect(await keptAsRecipe()).toEqual(['r2', 'r1']);
  });
});
