import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregatePageStyleObservations,
  buildDeBlendedSuffixStripRgba,
  type PageStyleObservation,
} from './pageStyleGraph';

test('aggregatePageStyleObservations elects unified page font family, ClearType order, and stretch consensus', () => {
  const obs: PageStyleObservation[] = [
    {
      textLength: 28,
      pdfFallback: 'sans',
      cssFamily: '"DM Sans", system-ui, sans-serif',
      label: 'DM Sans',
      matchScore: 0.78,
      fontScaleX: 1.24,
      subpixelOrder: 'rgb',
      subpixelStrength: 0.34,
      inkPixelCount: 2400,
      effectiveUpscaleFactor: 1,
    },
    {
      textLength: 36,
      pdfFallback: 'sans',
      cssFamily: '"DM Sans", system-ui, sans-serif',
      label: 'DM Sans',
      matchScore: 0.81,
      fontScaleX: 1.26,
      subpixelOrder: 'rgb',
      subpixelStrength: 0.38,
      inkPixelCount: 3200,
      effectiveUpscaleFactor: 1,
    },
    {
      textLength: 14,
      pdfFallback: 'sans',
      cssFamily: '"Inter", system-ui, sans-serif',
      label: 'Inter',
      matchScore: 0.72,
      fontScaleX: 1.22,
      subpixelOrder: 'none',
      subpixelStrength: 0.05,
      inkPixelCount: 800,
      effectiveUpscaleFactor: 1,
    },
  ];

  const consensus = aggregatePageStyleObservations(obs);
  assert.equal(consensus.dominantProportionalFamily?.cssFamily, '"DM Sans", system-ui, sans-serif');
  assert.equal(consensus.dominantProportionalFamily?.votes, 2);
  assert.equal(consensus.globalSubpixelOrder, 'rgb');
  assert.ok(consensus.globalSubpixelStrength >= 0.32);
  assert.ok(
    consensus.globalProportionalScaleX != null &&
      consensus.globalProportionalScaleX >= 1.22 &&
      consensus.globalProportionalScaleX <= 1.26
  );
});

test('aggregatePageStyleObservations refuses to hallucinate consensus from noisy single short or conflicting lines', () => {
  const conflicting: PageStyleObservation[] = [
    {
      textLength: 8,
      pdfFallback: 'sans',
      cssFamily: '"Inter", system-ui, sans-serif',
      label: 'Inter',
      matchScore: 0.64,
      fontScaleX: 1.0,
      subpixelOrder: 'rgb',
      subpixelStrength: 0.22,
      inkPixelCount: 500,
      effectiveUpscaleFactor: 1,
    },
    {
      textLength: 8,
      pdfFallback: 'sans',
      cssFamily: '"Roboto", Arial, sans-serif',
      label: 'Roboto',
      matchScore: 0.65,
      fontScaleX: 1.02,
      subpixelOrder: 'bgr',
      subpixelStrength: 0.22,
      inkPixelCount: 500,
      effectiveUpscaleFactor: 1,
    },
  ];

  const consensus = aggregatePageStyleObservations(conflicting);
  assert.equal(consensus.dominantProportionalFamily, null);
  assert.equal(consensus.globalSubpixelOrder, 'none');
  assert.equal(consensus.globalProportionalScaleX, null);
});

test('buildDeBlendedSuffixStripRgba keeps suffix glyph pixels transparent-backed with exact ClearType colors', () => {
  const w = 30;
  const h = 12;
  const bg: [number, number, number] = [245, 245, 245];
  const ink: [number, number, number] = [20, 20, 20];
  const src = new Uint8ClampedArray(w * h * 4);
  const mask = new Float32Array(w * h);

  for (let i = 0; i < w * h; i++) {
    src[i * 4] = bg[0];
    src[i * 4 + 1] = bg[1];
    src[i * 4 + 2] = bg[2];
    src[i * 4 + 3] = 255;
  }
  // Paint a suffix stroke at x = 18..24, y = 3..9
  for (let y = 3; y <= 9; y++) {
    for (let x = 18; x <= 24; x++) {
      const idx = y * w + x;
      mask[idx] = 1;
      src[idx * 4] = ink[0];
      src[idx * 4 + 1] = ink[1];
      src[idx * 4 + 2] = ink[2];
    }
  }

  const strip = buildDeBlendedSuffixStripRgba({
    sourceRgba: src,
    srcW: w,
    srcH: h,
    sliceStartX: 15,
    sliceEndX: 30,
    inkOffsetX: 0,
    inkOffsetY: 0,
    inkW: w,
    inkH: h,
    tightAlphaMask: mask,
    inkRgb: ink,
    bgRgb: bg,
  });

  assert.equal(strip.width, 15);
  assert.equal(strip.height, 12);
  // Pure background pixel inside strip (lx=0 -> sx=15) MUST be 100% transparent
  assert.equal(strip.rgba[(5 * strip.width + 0) * 4 + 3], 0);
  // Ink stroke pixel inside strip (lx=5 -> sx=20) MUST be opaque ink
  assert.equal(strip.rgba[(5 * strip.width + 5) * 4 + 3], 255);
  assert.equal(strip.rgba[(5 * strip.width + 5) * 4], ink[0]);
});
