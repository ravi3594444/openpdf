import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBidirectionalEditPlan } from './bidirectionalEditPlan';

function makeColumnMask(totalW: number, charSpans: Array<[number, number]>): Uint8Array {
  const cols = new Uint8Array(totalW);
  for (const [a, b] of charSpans) {
    for (let x = a; x <= b && x < totalW; x++) cols[x] = 1;
  }
  return cols;
}

test('computeBidirectionalEditPlan preserves untouched right suffix on start-of-line numeric edits (and blocks when unanchored)', () => {
  // "10.4 / 167.1 GB": [0..35] = "10.4", [36..44] = space gap, [45..139] = "/ 167.1 GB"
  const cols = makeColumnMask(140, [
    [0, 35],
    [45, 139],
  ]);

  const plan = computeBidirectionalEditPlan({
    originalText: '10.4 / 167.1 GB',
    newText: '24.8 / 167.1 GB',
    prefixWidthRatio: 0,
    suffixStartWidthRatio: 38 / 140,
    inkColHasInk: cols,
    matchedFontConfidence: 0.88,
    isOriginAnchored: true,
    preserveUnchangedPixels: true,
  });

  assert.equal(plan.mode, 'partial-replace');
  assert.equal(plan.keepPrefix, false);
  assert.equal(plan.keepSuffix, true);
  assert.equal(plan.preservedSuffix, ' / 167.1 GB');
  assert.equal(plan.removedMiddle, '10.4');
  assert.equal(plan.replacementMiddle, '24.8');
  assert.ok(plan.suffixStartInkX >= 36 && plan.suffixStartInkX <= 44);

  // Opposite path: dragged/unanchored box must NOT preserve old pixels
  const unanchored = computeBidirectionalEditPlan({
    originalText: '10.4 / 167.1 GB',
    newText: '24.8 / 167.1 GB',
    prefixWidthRatio: 0,
    suffixStartWidthRatio: 38 / 140,
    inkColHasInk: cols,
    matchedFontConfidence: 0.92,
    isOriginAnchored: false,
    preserveUnchangedPixels: true,
  });
  assert.equal(unanchored.mode, 'none');
});

test('computeBidirectionalEditPlan preserves BOTH left prefix and right suffix on middle-word edits', () => {
  // "Python 3 Google Compute Engine backend (GPU)"
  // prefix "Python 3 Google " ~ 0..95, gap 96..101, "Compute" 102..149, gap 150..155, "Engine backend (GPU)" 156..279
  const cols = makeColumnMask(280, [
    [0, 95],
    [102, 149],
    [156, 279],
  ]);

  const plan = computeBidirectionalEditPlan({
    originalText: 'Python 3 Google Compute Engine backend (GPU)',
    newText: 'Python 3 Google Cloud Engine backend (GPU)',
    prefixWidthRatio: 100 / 280,
    suffixStartWidthRatio: 152 / 280,
    inkColHasInk: cols,
    matchedFontConfidence: 0.85,
    isOriginAnchored: true,
    preserveUnchangedPixels: true,
  });

  assert.equal(plan.mode, 'partial-replace');
  assert.equal(plan.keepPrefix, true);
  assert.equal(plan.keepSuffix, true);
  assert.equal(plan.preservedPrefix, 'Python 3 Google ');
  assert.equal(plan.replacementMiddle, 'Cloud');
  assert.equal(plan.preservedSuffix, ' Engine backend (GPU)');
  assert.ok(plan.prefixEndInkX >= 96 && plan.prefixEndInkX <= 101);
  assert.ok(plan.suffixStartInkX >= 150 && plan.suffixStartInkX <= 155);
  assert.ok(plan.suffixStartInkX > plan.prefixEndInkX);
});

test('computeBidirectionalEditPlan handles pure deletions at start, middle, and end with zero synthetic glyphs', () => {
  const cols = makeColumnMask(200, [
    [0, 58],
    [66, 124],
    [132, 199],
  ]);

  // Middle deletion at moderate confidence (0.55) -> allowed because ZERO synthetic glyphs drawn!
  const midDel = computeBidirectionalEditPlan({
    originalText: 'Alpha Beta Gamma',
    newText: 'Alpha Gamma',
    prefixWidthRatio: 62 / 200,
    suffixStartWidthRatio: 128 / 200,
    inkColHasInk: cols,
    matchedFontConfidence: 0.55,
    isOriginAnchored: true,
    preserveUnchangedPixels: true,
  });
  assert.equal(midDel.mode, 'pure-deletion');
  assert.equal(midDel.replacementMiddle, '');
  assert.equal(midDel.keepPrefix, true);
  assert.equal(midDel.keepSuffix, true);

  // Opposite path: same moderate confidence (0.55) for synthetic Canvas2D replacement (no donor atlas) is BLOCKED
  const lowConfReplace = computeBidirectionalEditPlan({
    originalText: 'Alpha Beta Gamma',
    newText: 'Alpha Delta Gamma',
    prefixWidthRatio: 62 / 200,
    suffixStartWidthRatio: 128 / 200,
    inkColHasInk: cols,
    matchedFontConfidence: 0.55,
    isOriginAnchored: true,
    preserveUnchangedPixels: true,
    hasExactDonorAtlasMatch: false,
  });
  assert.equal(lowConfReplace.mode, 'none');

  // Exact Donor Atlas match unlocks partial preservation at moderate confidence (0.55) since pixels are authentic!
  const donorReplace = computeBidirectionalEditPlan({
    originalText: 'Alpha Beta Gamma',
    newText: 'Alpha Delta Gamma',
    prefixWidthRatio: 62 / 200,
    suffixStartWidthRatio: 128 / 200,
    inkColHasInk: cols,
    matchedFontConfidence: 0.55,
    isOriginAnchored: true,
    preserveUnchangedPixels: true,
    hasExactDonorAtlasMatch: true,
  });
  assert.equal(donorReplace.mode, 'partial-replace');
  assert.equal(donorReplace.keepPrefix, true);
  assert.equal(donorReplace.keepSuffix, true);
});

test('computeBidirectionalEditPlan falls back cleanly when no zero-ink gap exists near split points', () => {
  const solidInk = new Uint8Array(120).fill(1);
  const plan = computeBidirectionalEditPlan({
    originalText: 'ConnectedScriptText',
    newText: 'ConnectedOtherText',
    prefixWidthRatio: 0.5,
    suffixStartWidthRatio: 0.78,
    inkColHasInk: solidInk,
    matchedFontConfidence: 0.95,
    isOriginAnchored: true,
    preserveUnchangedPixels: true,
  });
  assert.equal(plan.mode, 'none');
});

test('pure prepend keeps suffixStartInkX at 0 so the first letter is never clipped', () => {
  // Simulate "Platform License" (160px wide, solid ink on 'P' from x=0..12, gap at 13..15, rest ink)
  const ink = new Uint8Array(160).fill(1);
  ink[13] = 0;
  ink[14] = 0;
  ink[80] = 0;
  ink[81] = 0;

  const plan = computeBidirectionalEditPlan({
    originalText: 'Platform License',
    newText: 'Enterprise Cloud Platform License',
    prefixWidthRatio: 0,
    suffixStartWidthRatio: 0,
    inkColHasInk: ink,
    matchedFontConfidence: 0.9,
    isOriginAnchored: true,
    preserveUnchangedPixels: true,
  });

  assert.equal(plan.mode, 'partial-replace');
  assert.equal(plan.keepPrefix, false);
  assert.equal(plan.keepSuffix, true);
  assert.equal(plan.preservedSuffix, 'Platform License');
  assert.equal(plan.replacementMiddle, 'Enterprise Cloud ');
  assert.equal(plan.suffixStartInkX, 0, 'pure prepend must start suffix at 0, not skip past P!');
});

test('pure append keeps prefixEndInkX at inkW so the final letter is never clipped', () => {
  const ink = new Uint8Array(160).fill(1);
  ink[144] = 0;
  ink[145] = 0;

  const plan = computeBidirectionalEditPlan({
    originalText: 'Platform License',
    newText: 'Platform License Plus',
    prefixWidthRatio: 1,
    suffixStartWidthRatio: 1,
    inkColHasInk: ink,
    matchedFontConfidence: 0.9,
    isOriginAnchored: true,
    preserveUnchangedPixels: true,
  });

  assert.equal(plan.mode, 'partial-replace');
  assert.equal(plan.keepPrefix, true);
  assert.equal(plan.keepSuffix, false);
  assert.equal(plan.preservedPrefix, 'Platform License');
  assert.equal(plan.replacementMiddle, ' Plus');
  assert.equal(plan.prefixEndInkX, 160, 'pure append must end prefix at full inkW, not skip before final e!');
});

test('snaps mid-token edits like TXN-904821 -> TXN-998877 back to the hyphen boundary', () => {
  // "TXN-" at [0..36], gap at [37..39], "904821" at [40..109]
  const cols = makeColumnMask(110, [
    [0, 36],
    [40, 109],
  ]);
  const plan = computeBidirectionalEditPlan({
    originalText: 'TXN-904821',
    newText: 'TXN-998877',
    prefixWidthRatio: 38 / 110,
    suffixStartWidthRatio: 1,
    inkColHasInk: cols,
    matchedFontConfidence: 0.9,
    isOriginAnchored: true,
    preserveUnchangedPixels: true,
  });

  assert.equal(plan.mode, 'partial-replace');
  assert.equal(plan.preservedPrefix, 'TXN-');
  assert.equal(plan.replacementMiddle, '998877');
  assert.ok(plan.prefixEndInkX >= 37 && plan.prefixEndInkX <= 39);
});


