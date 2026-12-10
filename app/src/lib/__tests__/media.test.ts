const mockCreateSignedUrls = jest.fn();

jest.mock('@/lib/supabase', () => ({
  supabase: { storage: { from: () => ({ createSignedUrls: mockCreateSignedUrls }) } },
}));

import { _resetImageUrlCache, resolveImageUrl } from '@/lib/media';

function signAll(paths: string[]) {
  return Promise.resolve({
    data: paths.map((path) => ({ path, signedUrl: `https://signed/${path}`, error: null })),
    error: null,
  });
}

beforeEach(() => {
  _resetImageUrlCache();
  mockCreateSignedUrls.mockReset();
  mockCreateSignedUrls.mockImplementation(signAll);
});

describe('resolveImageUrl', () => {
  it('passes remote URLs through without signing', async () => {
    await expect(resolveImageUrl('https://example.com/a.jpg')).resolves.toBe('https://example.com/a.jpg');
    expect(mockCreateSignedUrls).not.toHaveBeenCalled();
  });

  it('signs paths requested in the same tick with one request', async () => {
    const urls = await Promise.all([resolveImageUrl('a.jpg'), resolveImageUrl('b.jpg'), resolveImageUrl('a.jpg')]);
    expect(urls).toEqual(['https://signed/a.jpg', 'https://signed/b.jpg', 'https://signed/a.jpg']);
    expect(mockCreateSignedUrls).toHaveBeenCalledTimes(1);
    expect(mockCreateSignedUrls).toHaveBeenCalledWith(['a.jpg', 'b.jpg'], 3600);
  });

  it('serves cached URLs until shortly before they expire', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await resolveImageUrl('a.jpg');
    now.mockReturnValue(1_000_000 + 50 * 60 * 1000);
    await resolveImageUrl('a.jpg');
    expect(mockCreateSignedUrls).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_000_000 + 56 * 60 * 1000);
    await resolveImageUrl('a.jpg');
    expect(mockCreateSignedUrls).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it('resolves null when signing fails', async () => {
    mockCreateSignedUrls.mockImplementation(() => Promise.reject(new Error('offline')));
    await expect(resolveImageUrl('a.jpg')).resolves.toBeNull();
  });
});
