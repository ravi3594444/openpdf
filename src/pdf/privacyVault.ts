import { AI_MODEL_CACHE_NAME } from '../ai/modelRegistry';

export interface PageRangeResult {
  indices: number[]; // 0-based page indices
  error?: string;
}

/**
 * Parses human page ranges like "1-3, 5" or "2" into validated 0-based indices.
 * Deduplicates while preserving user order.
 */
export function parsePageRange(rawInput: string, totalPages: number): PageRangeResult {
  if (totalPages <= 0) {
    return { indices: [], error: 'Document has no pages.' };
  }
  const cleaned = rawInput.trim();
  if (!cleaned) {
    return { indices: [], error: 'Enter a page number or range (e.g. 1-2, 3).' };
  }

  const parts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const seen = new Set<number>();
  const indices: number[] = [];

  for (const part of parts) {
    if (part.includes('-')) {
      const segs = part.split('-').map((s) => s.trim());
      if (segs.length !== 2) {
        return { indices: [], error: `Invalid range "${part}". Use format like 1-3.` };
      }
      const start = Number.parseInt(segs[0], 10);
      const end = Number.parseInt(segs[1], 10);
      if (!Number.isFinite(start) || !Number.isFinite(end)) {
        return { indices: [], error: `Invalid page numbers in "${part}".` };
      }
      if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
        return { indices: [], error: `Pages must be between 1 and ${totalPages}.` };
      }
      const step = start <= end ? 1 : -1;
      for (let p = start; step > 0 ? p <= end : p >= end; p += step) {
        const zeroIdx = p - 1;
        if (!seen.has(zeroIdx)) {
          seen.add(zeroIdx);
          indices.push(zeroIdx);
        }
      }
    } else {
      const pageNum = Number.parseInt(part, 10);
      if (!Number.isFinite(pageNum) || String(pageNum) !== part) {
        return { indices: [], error: `Invalid page number "${part}".` };
      }
      if (pageNum < 1 || pageNum > totalPages) {
        return { indices: [], error: `Page ${pageNum} is outside 1–${totalPages}.` };
      }
      const zeroIdx = pageNum - 1;
      if (!seen.has(zeroIdx)) {
        seen.add(zeroIdx);
        indices.push(zeroIdx);
      }
    }
  }

  if (indices.length === 0) {
    return { indices: [], error: 'No valid pages selected.' };
  }
  return { indices };
}

/**
 * Overwrites every sensitive PDF Uint8Array buffer in browser RAM with zeros
 * so document bytes do not linger in JS heap after the user finishes work.
 */
export function zeroizePdfBuffers(buffers: Iterable<Uint8Array | undefined | null>): number {
  let bytesWiped = 0;
  for (const buf of buffers) {
    if (!buf || buf.byteLength === 0) continue;
    try {
      buf.fill(0);
      bytesWiped += buf.byteLength;
    } catch {
      // Ignore already-detached ArrayBuffers
    }
  }
  return bytesWiped;
}

/**
 * Returns true if a Cache Storage bucket holds only immutable public AI model weights
 * (zero user document data) and should be preserved across document wipes so repeat visits
 * do not have to re-download OCR / Magic Erase models.
 */
export function shouldPreserveCacheDuringDocumentWipe(
  cacheName: string,
  preserveCacheNames: readonly string[] = [AI_MODEL_CACHE_NAME]
): boolean {
  return preserveCacheNames.includes(cacheName);
}

/**
 * Purges browser storage (localStorage, sessionStorage) and non-model Cache Storage entries
 * created on this origin so sensitive documents leave zero trace, while keeping public local
 * AI model weights cached for instant reuse on future visits.
 */
export async function purgeBrowserSessionTraces(options?: {
  preserveCacheNames?: readonly string[];
}): Promise<{
  clearedStorageKeys: number;
  clearedCaches: number;
  preservedCaches: number;
}> {
  const preserveCacheNames = options?.preserveCacheNames ?? [AI_MODEL_CACHE_NAME];
  let clearedStorageKeys = 0;
  let clearedCaches = 0;
  let preservedCaches = 0;

  if (typeof window !== 'undefined') {
    try {
      clearedStorageKeys += window.localStorage.length;
      window.localStorage.clear();
    } catch {
      // Ignore storage restrictions
    }
    try {
      clearedStorageKeys += window.sessionStorage.length;
      window.sessionStorage.clear();
    } catch {
      // Ignore storage restrictions
    }
    try {
      if ('caches' in window && window.caches) {
        const names = await window.caches.keys();
        await Promise.all(
          names.map(async (name) => {
            if (shouldPreserveCacheDuringDocumentWipe(name, preserveCacheNames)) {
              preservedCaches += 1;
              return;
            }
            const deleted = await window.caches.delete(name);
            if (deleted) clearedCaches += 1;
          })
        );
      }
    } catch {
      // Ignore Cache API restrictions in sandboxed iframes
    }
  }

  return { clearedStorageKeys, clearedCaches, preservedCaches };
}

export function formatTodayStamp(date = new Date()): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

export function computeSavingsPercent(originalBytes: number, nextBytes: number): number {
  if (!Number.isFinite(originalBytes) || originalBytes <= 0) return 0;
  return Math.round(((originalBytes - nextBytes) / originalBytes) * 100);
}

export const IDLE_WIPE_DURATION_MS = 10 * 60 * 1000;

export function computeIdleRemainingMs(
  lastActivityMs: number,
  nowMs: number,
  durationMs = IDLE_WIPE_DURATION_MS
): number {
  const elapsed = Math.max(0, nowMs - lastActivityMs);
  return Math.max(0, durationMs - elapsed);
}

export function formatCountdownMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
