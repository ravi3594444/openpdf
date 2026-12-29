import assert from 'node:assert/strict';
import test from 'node:test';
import { AI_MODEL_CACHE_NAME } from '../ai/modelRegistry';
import {
  IDLE_WIPE_DURATION_MS,
  computeIdleRemainingMs,
  computeSavingsPercent,
  formatCountdownMs,
  formatTodayStamp,
  parsePageRange,
  purgeBrowserSessionTraces,
  shouldPreserveCacheDuringDocumentWipe,
  zeroizePdfBuffers,
} from './privacyVault';

test('parsePageRange parses single pages, ranges, deduplicates, and rejects out-of-bounds', () => {
  assert.deepEqual(parsePageRange('1-3, 5', 6), { indices: [0, 1, 2, 4] });
  assert.deepEqual(parsePageRange('2, 2, 1-2', 4), { indices: [1, 0] });
  assert.deepEqual(parsePageRange('3-1', 3), { indices: [2, 1, 0] });

  const invalid = parsePageRange('1-8', 3);
  assert.equal(invalid.indices.length, 0);
  assert.ok(invalid.error?.includes('between 1 and 3'));

  const malformed = parsePageRange('abc', 3);
  assert.equal(malformed.indices.length, 0);
  assert.ok(malformed.error);
});

test('zeroizePdfBuffers overwrites every byte of sensitive Uint8Array buffers with 0', () => {
  const secretA = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
  const secretB = new Uint8Array([65, 66, 67, 68]);

  const wiped = zeroizePdfBuffers([secretA, null, secretB]);
  assert.equal(wiped, 12);
  assert.deepEqual(Array.from(secretA), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(Array.from(secretB), [0, 0, 0, 0]);
});

test('formatTodayStamp, computeSavingsPercent, and idle countdown helpers work deterministically', () => {
  const stamp = formatTodayStamp(new Date('2026-12-21T12:00:00Z'));
  assert.ok(stamp.includes('2026'));
  assert.equal(computeSavingsPercent(1000, 350), 65);
  assert.equal(computeSavingsPercent(0, 100), 0);

  const rem = computeIdleRemainingMs(1000, 66_000, IDLE_WIPE_DURATION_MS);
  assert.equal(rem, IDLE_WIPE_DURATION_MS - 65_000);
  assert.equal(formatCountdownMs(rem), '8:55');
  assert.equal(formatCountdownMs(0), '0:00');
});

test('purgeBrowserSessionTraces preserves public AI model cache while deleting session caches & storage', async () => {
  assert.equal(shouldPreserveCacheDuringDocumentWipe(AI_MODEL_CACHE_NAME), true);
  assert.equal(shouldPreserveCacheDuringDocumentWipe('foliopdf-temp-session-cache'), false);

  const deletedCaches: string[] = [];
  const lsCleared: string[] = [];
  const ssCleared: string[] = [];
  const prevWindow = (globalThis as { window?: unknown }).window;

  (globalThis as { window?: unknown }).window = {
    localStorage: {
      length: 2,
      clear: () => lsCleared.push('cleared'),
    },
    sessionStorage: {
      length: 1,
      clear: () => ssCleared.push('cleared'),
    },
    caches: {
      keys: async () => [AI_MODEL_CACHE_NAME, 'session-pdf-preview-cache'],
      delete: async (name: string) => {
        deletedCaches.push(name);
        return true;
      },
    },
  };

  try {
    const res = await purgeBrowserSessionTraces();
    assert.equal(res.clearedStorageKeys, 3);
    assert.equal(res.clearedCaches, 1);
    assert.equal(res.preservedCaches, 1);
    assert.deepEqual(deletedCaches, ['session-pdf-preview-cache']);
    assert.equal(lsCleared.length, 1);
    assert.equal(ssCleared.length, 1);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});
