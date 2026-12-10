import { useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

const BUCKET = 'recipe-media';
/** Signed URLs live for an hour; refresh a few minutes early. */
const SIGNED_TTL_S = 3600;
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

const cache = new Map<string, { url: string; expiresAt: number }>();
const inflight = new Map<string, Promise<string | null>>();
let queue: { path: string; resolve: (url: string | null) => void }[] = [];
let flushScheduled = false;

/** Test hook: forget every cached and pending URL. */
export function _resetImageUrlCache(): void {
  cache.clear();
  inflight.clear();
  queue = [];
  flushScheduled = false;
}

function isRemote(path: string): boolean {
  return path.startsWith('http://') || path.startsWith('https://');
}

function cachedUrl(path: string): string | null {
  const hit = cache.get(path);
  if (!hit) return null;
  if (hit.expiresAt - REFRESH_MARGIN_MS <= Date.now()) {
    cache.delete(path);
    return null;
  }
  return hit.url;
}

/**
 * Sign every path requested in the same tick with one request: a grid of
 * recipe cards mounting together costs one round trip instead of one each.
 */
async function flush(): Promise<void> {
  flushScheduled = false;
  const batch = queue;
  queue = [];
  const paths = [...new Set(batch.map((b) => b.path))];
  const signed = new Map<string, string>();
  try {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, SIGNED_TTL_S);
    const expiresAt = Date.now() + SIGNED_TTL_S * 1000;
    for (const row of data ?? []) {
      if (row.path && row.signedUrl && !row.error) {
        signed.set(row.path, row.signedUrl);
        cache.set(row.path, { url: row.signedUrl, expiresAt });
      }
    }
  } catch {
    // Network error: every image in the batch falls back to its placeholder.
  }
  for (const { path, resolve } of batch) resolve(signed.get(path) ?? null);
}

/**
 * Resolve a recipe image reference to a displayable URL.
 * Remote https URLs (Phase 1 stores them directly) pass through;
 * storage paths get a 1-hour signed URL on the private 'recipe-media' bucket,
 * cached until shortly before it expires.
 */
export function resolveImageUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return Promise.resolve(null);
  if (isRemote(path)) return Promise.resolve(path);
  const hit = cachedUrl(path);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(path);
  if (pending) return pending;
  const promise = new Promise<string | null>((resolve) => {
    queue.push({ path, resolve });
    if (!flushScheduled) {
      flushScheduled = true;
      setTimeout(() => void flush(), 0);
    }
  }).finally(() => inflight.delete(path));
  inflight.set(path, promise);
  return promise;
}

export function useImageUrl(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() =>
    path ? (isRemote(path) ? path : cachedUrl(path)) : null
  );
  useEffect(() => {
    let cancelled = false;
    resolveImageUrl(path).then((resolved) => {
      if (!cancelled) setUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [path]);
  return url;
}

/**
 * expo-image source for a recipe image. Signed URLs change every hour, so the
 * storage path is the cache key: the disk cache keeps working across sessions
 * instead of re-downloading the same photo under each new signature.
 */
export function useImageSource(
  path: string | null | undefined
): { uri: string; cacheKey?: string } | null {
  const url = useImageUrl(path);
  if (!url || !path) return null;
  return isRemote(path) ? { uri: url } : { uri: url, cacheKey: path };
}
