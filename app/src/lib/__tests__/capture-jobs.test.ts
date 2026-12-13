import AsyncStorage from '@react-native-async-storage/async-storage';

import { canChooseSaveAs, jobPayload, rememberSaveAs, savedSaveAs } from '../capture-jobs';

// jobPayload is pure; the supabase client is mocked (hoisted above the
// import by jest) only so the module loads.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

describe('jobPayload', () => {
  it('routes social links to a social job with the bare URL', () => {
    expect(
      jobPayload('Check this! https://www.instagram.com/reel/DcaqTjyCVwi/?igsi=abc 🍲')
    ).toEqual({ kind: 'social', input: 'https://www.instagram.com/reel/DcaqTjyCVwi/?igsi=abc' });
  });

  it('routes plain URLs to a url job, trimmed', () => {
    expect(jobPayload('  https://www.marmiton.org/recettes/tarte.aspx  ')).toEqual({
      kind: 'url',
      input: 'https://www.marmiton.org/recettes/tarte.aspx',
    });
  });

  it('keeps recipe text verbatim as a text job', () => {
    const text = 'Tarte aux pommes\n200 g de farine\n3 pommes\nMélanger et cuire.';
    expect(jobPayload(text)).toEqual({ kind: 'text', input: text });
  });
});

describe('Save it as', () => {
  beforeEach(() => AsyncStorage.clear());

  it('is offered for links only', () => {
    expect(canChooseSaveAs('https://www.instagram.com/reel/abc/')).toBe(true);
    expect(canChooseSaveAs('https://www.marmiton.org/recettes/tarte.aspx')).toBe(true);
    expect(canChooseSaveAs('Tarte aux pommes\n200 g de farine')).toBe(false);
    expect(canChooseSaveAs('   ')).toBe(false);
  });

  it('remembers a choice per job so a retry sends it again', async () => {
    await rememberSaveAs('job-1', 'article');
    await rememberSaveAs('job-2', 'recipe');
    expect(await savedSaveAs('job-1')).toBe('article');
    expect(await savedSaveAs('job-2')).toBe('recipe');
    expect(await savedSaveAs('job-3')).toBe('auto');
  });

  it('stores nothing for auto and keeps only the newest 50', async () => {
    await rememberSaveAs('job-auto', 'auto');
    expect(await AsyncStorage.getItem('mealy.captureSaveAs')).toBeNull();
    for (let i = 0; i < 55; i++) await rememberSaveAs(`job-${i}`, 'article');
    expect(await savedSaveAs('job-0')).toBe('auto');
    expect(await savedSaveAs('job-54')).toBe('article');
  });

  it('falls back to auto on unreadable storage', async () => {
    await AsyncStorage.setItem('mealy.captureSaveAs', '{not json');
    expect(await savedSaveAs('job-1')).toBe('auto');
  });
});
