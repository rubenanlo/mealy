import { supabase } from '@/lib/supabase';

import {
  missingTranslationLocales,
  isUsableTranslation,
  languageOptions,
  localizeContent,
  localizedTitle,
  nativeLanguageName,
  translateAndStore,
  translationPending,
  withLocalizedTitles,
} from '../translations';

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: jest.fn(),
    auth: {
      getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: 'tok' } } }),
    },
  },
}));

const mockFrom = supabase.from as jest.Mock;

const ING = (raw: string, name: string) => ({
  raw,
  name,
  quantity: null,
  unit: null,
  group: null,
  fodmap: null,
});

const RECIPE = {
  title: 'Soupe de légumes',
  language: 'fr',
  ingredients: [ING('1 oignon', 'oignon')],
  steps: ['Émincer.'],
};

describe('localizedTitle', () => {
  it('picks the embedded translation for the active locale', () => {
    const row = {
      title: 'Soupe',
      recipe_translations: [
        { locale: 'es', title: 'Sopa' },
        { locale: 'en', title: 'Soup' },
      ],
    };
    expect(localizedTitle(row, 'es')).toBe('Sopa');
  });

  it('falls back to the original title when no row matches', () => {
    expect(localizedTitle({ title: 'Soupe', recipe_translations: [] }, 'it')).toBe('Soupe');
    expect(localizedTitle({ title: 'Soupe' }, 'es')).toBe('Soupe');
  });
});

describe('localizeContent', () => {
  it('returns the translation content for the active locale', () => {
    const translation = {
      locale: 'en',
      title: 'Vegetable soup',
      ingredients: [ING('1 onion', 'onion')],
      steps: ['Slice.'],
    };
    const out = localizeContent(RECIPE, translation);
    expect(out.title).toBe('Vegetable soup');
    expect(out.ingredients[0].name).toBe('onion');
    expect(out.steps).toEqual(['Slice.']);
  });

  it('uses translated tips only when they line up with the original tips', () => {
    const base = { locale: 'en', title: 'Soup', ingredients: [ING('1 onion', 'onion')], steps: ['Slice.'] };
    const withTips = { ...RECIPE, tips: ['Sans sel.', 'Demande les os.'] };
    expect(localizeContent(withTips, { ...base, tips: ['No salt.', 'Ask for the bones.'] }).tips).toEqual([
      'No salt.',
      'Ask for the bones.',
    ]);
    // A row made before tips existed, or one that lost a tip: the original tips show.
    expect(localizeContent(withTips, base).tips).toEqual(withTips.tips);
    expect(localizeContent(withTips, { ...base, tips: ['No salt.'] }).tips).toEqual(withTips.tips);
    expect(localizeContent(RECIPE, base).tips).toEqual([]);
  });

  it('falls back to the original content without a translation', () => {
    const out = localizeContent(RECIPE, null);
    expect(out.title).toBe('Soupe de légumes');
    expect(out.steps).toEqual(['Émincer.']);
  });
});

describe('translateAndStore', () => {
  const WORKER_REPLY = {
    source_language: 'fr',
    translations: {
      en: { title: 'Soup', ingredients: [ING('1 onion', 'onion')], steps: ['Slice.'] },
      es: { title: 'Sopa', ingredients: [ING('1 cebolla', 'cebolla')], steps: ['Corta.'] },
      it: {
        title: 'Zuppa',
        ingredients: [ING('1 cipolla', 'cipolla')],
        steps: ['Affetta.'],
      },
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(WORKER_REPLY),
    }) as jest.Mock;
  });

  function tableMocks() {
    const translationsTable = {
      delete: jest.fn().mockReturnThis(),
      eq: jest.fn().mockResolvedValue({ error: null }),
      upsert: jest.fn().mockResolvedValue({ error: null }),
    };
    const recipesTable = {
      update: jest.fn().mockReturnThis(),
      eq: jest.fn().mockResolvedValue({ error: null }),
    };
    mockFrom.mockImplementation((table: string) =>
      table === 'recipe_translations' ? translationsTable : recipesTable
    );
    return { translationsTable, recipesTable };
  }

  it('stores one row per translated locale', async () => {
    const { translationsTable } = tableMocks();
    const ok = await translateAndStore('r-1', RECIPE);
    expect(ok).toBe(true);
    const rows = translationsTable.upsert.mock.calls[0][0];
    expect(rows).toHaveLength(3);
    expect(rows.map((r: { locale: string }) => r.locale).sort()).toEqual(['en', 'es', 'it']);
    expect(rows[0].recipe_id).toBe('r-1');
  });

  it('writes no tips column for a recipe without tips', async () => {
    const { translationsTable } = tableMocks();
    await translateAndStore('r-1', RECIPE);
    const rows = translationsTable.upsert.mock.calls[0][0];
    expect(rows.every((r: object) => !('tips' in r))).toBe(true);
  });

  it('sends the tips and stores the translated ones when the recipe has tips', async () => {
    const { translationsTable } = tableMocks();
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          source_language: 'fr',
          translations: {
            en: { ...WORKER_REPLY.translations.en, tips: ['No salt.'] },
            es: { ...WORKER_REPLY.translations.es, tips: ['Sin sal.'] },
            it: { ...WORKER_REPLY.translations.it },
          },
        }),
    });
    await translateAndStore('r-1', { ...RECIPE, tips: ['Sans sel.'] });
    const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.tips).toEqual(['Sans sel.']);
    const rows = translationsTable.upsert.mock.calls[0][0];
    const byLocale = Object.fromEntries(rows.map((r: { locale: string; tips: string[] }) => [r.locale, r.tips]));
    expect(byLocale).toEqual({ en: ['No salt.'], es: ['Sin sal.'], it: [] });
  });

  it('updates recipes.language when detection differs from the stored value', async () => {
    const { recipesTable } = tableMocks();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ...WORKER_REPLY, source_language: 'ca' }),
    }) as jest.Mock;
    await translateAndStore('r-1', RECIPE);
    expect(recipesTable.update).toHaveBeenCalledWith({ language: 'ca' });
  });

  it('returns false and writes nothing when the worker fails', async () => {
    const { translationsTable } = tableMocks();
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as jest.Mock;
    const ok = await translateAndStore('r-1', RECIPE);
    expect(ok).toBe(false);
    expect(translationsTable.upsert).not.toHaveBeenCalled();
  });
});

describe('translationPending', () => {
  it('pending when the locale differs from the source and no usable translation', () => {
    expect(translationPending('ro', 'es', false)).toBe(true);
    expect(translationPending('en', 'fr', false)).toBe(true);
  });

  it('not pending once a usable translation exists', () => {
    expect(translationPending('ro', 'es', true)).toBe(false);
  });

  it('not pending when viewing the original language or the source is unknown', () => {
    expect(translationPending('es', 'es', false)).toBe(false);
    expect(translationPending(null, 'es', false)).toBe(false);
    expect(translationPending('', 'es', false)).toBe(false);
  });
});

describe('languageDisplayName', () => {
  const { languageDisplayName } = jest.requireActual('@/lib/translations');

  it('renders the language name in the active locale', () => {
    expect(languageDisplayName('it', 'en')).toBe('Italian');
    expect(languageDisplayName('it', 'es')).toBe('Italiano');
  });

  it('falls back for unknown or missing codes', () => {
    expect(languageDisplayName(null, 'en')).toBeNull();
    expect(languageDisplayName('zz', 'en')).toBe('ZZ');
  });
});

describe('languageOptions', () => {
  it('lists the original first, then the other locales with availability', () => {
    expect(languageOptions('en', ['es', 'fr'])).toEqual([
      { code: 'en', original: true, available: true },
      { code: 'es', original: false, available: true },
      { code: 'fr', original: false, available: true },
      { code: 'it', original: false, available: false },
    ]);
  });

  it('keeps a non-app source language as the original', () => {
    const opts = languageOptions('de', ['en']);
    expect(opts[0]).toEqual({ code: 'de', original: true, available: true });
    expect(opts.map((o) => o.code)).toEqual(['de', 'en', 'es', 'fr', 'it']);
  });

  it('falls back to an "original" entry when the language is unknown', () => {
    expect(languageOptions(null, [])[0]).toEqual({ code: 'original', original: true, available: true });
  });
});

describe('isUsableTranslation', () => {
  const recipe = { updated_at: '2026-11-15T10:00:00Z', ingredients: [1, 2], steps: ['a'] };
  it('accepts a fresh, aligned row', () => {
    expect(isUsableTranslation(recipe, { translated_at: '2026-11-15T11:00:00Z', ingredients: [1, 2], steps: ['a'] })).toBe(true);
  });
  it('rejects a stale row', () => {
    expect(isUsableTranslation(recipe, { translated_at: '2026-11-15T09:00:00Z', ingredients: [1, 2], steps: ['a'] })).toBe(false);
  });
  it('rejects a misaligned row', () => {
    expect(isUsableTranslation(recipe, { translated_at: null, ingredients: [1], steps: ['a'] })).toBe(false);
  });
});

describe('nativeLanguageName', () => {
  it('uses the app label for supported locales', () => {
    expect(nativeLanguageName('es')).toBe('Español');
  });
});

describe('withLocalizedTitles', () => {
  it('swaps in the locale title and drops the embed', () => {
    const rows = withLocalizedTitles(
      [
        { id: '1', title: 'Lentejas', recipe_translations: [{ locale: 'en', title: 'Lentils' }] },
        { id: '2', title: 'Tortilla', recipe_translations: null },
      ],
      'en'
    );
    expect(rows).toEqual([
      { id: '1', title: 'Lentils' },
      { id: '2', title: 'Tortilla' },
    ]);
  });

  it('treats a missing result as an empty list', () => {
    expect(withLocalizedTitles(null, 'es')).toEqual([]);
  });
});

describe('missingTranslationLocales', () => {
  it('lists supported locales without a usable row, never the source', () => {
    expect(missingTranslationLocales('en', ['es', 'it'])).toEqual(['fr']);
    expect(missingTranslationLocales('ca', ['en', 'es', 'fr', 'it'])).toEqual([]);
    expect(missingTranslationLocales('fr', [])).toEqual(['en', 'es', 'it']);
  });

  it('is empty while the source language is unknown', () => {
    expect(missingTranslationLocales(null, [])).toEqual([]);
  });
});
