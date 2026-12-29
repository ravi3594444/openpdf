import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addGlyphsToAtlas,
  canRenderTextFromDonorAtlas,
  createEmptyGlyphAtlas,
  deblendClearTypePixel,
  extractVerifiedGlyphsFromRun,
  findBestDonorGlyph,
  renderTextFromDonorAtlas,
} from './glyphAtlas';

function buildSyntheticRunCrop(params: {
  glyphBoxes: Array<{ x0: number; x1: number; y0: number; y1: number; tagR?: number }>;
  w: number;
  h: number;
  bgRgb: [number, number, number];
  inkRgb: [number, number, number];
}) {
  const { glyphBoxes, w, h, bgRgb, inkRgb } = params;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const mask = new Float32Array(w * h);

  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = bgRgb[0];
    rgba[i * 4 + 1] = bgRgb[1];
    rgba[i * 4 + 2] = bgRgb[2];
    rgba[i * 4 + 3] = 255;
  }

  for (const b of glyphBoxes) {
    for (let y = b.y0; y <= b.y1; y++) {
      for (let x = b.x0; x <= b.x1; x++) {
        const idx = y * w + x;
        mask[idx] = 1;
        rgba[idx * 4] = b.tagR ?? inkRgb[0];
        rgba[idx * 4 + 1] = inkRgb[1];
        rgba[idx * 4 + 2] = inkRgb[2];
        rgba[idx * 4 + 3] = 255;
      }
    }
  }

  return { rgba, mask };
}

test('deblendClearTypePixel reconstructs RGB ClearType fringe pixels bit-for-bit on alpha re-composite', () => {
  const bg: [number, number, number] = [30, 30, 30];
  const ink: [number, number, number] = [230, 230, 230];
  // Asymmetric RGB ClearType subpixel fringe (R=0.7, G=0.5, B=0.3 coverage)
  const srcR = 170;
  const srcG = 130;
  const srcB = 90;

  const [fgR, fgG, fgB, alphaByte] = deblendClearTypePixel(srcR, srcG, srcB, bg, ink, 0.5);
  assert.ok(alphaByte >= 175 && alphaByte <= 185, `Expected peak coverage ~0.7 (179), got ${alphaByte}`);

  // Alpha-composite back onto original dark background
  const a = alphaByte / 255;
  const outR = Math.round(fgR * a + bg[0] * (1 - a));
  const outG = Math.round(fgG * a + bg[1] * (1 - a));
  const outB = Math.round(fgB * a + bg[2] * (1 - a));

  assert.ok(Math.abs(outR - srcR) <= 1, `R mismatch: ${outR} vs ${srcR}`);
  assert.ok(Math.abs(outG - srcG) <= 1, `G mismatch: ${outG} vs ${srcG}`);
  assert.ok(Math.abs(outB - srcB) <= 1, `B mismatch: ${outB} vs ${srcB}`);

  // Opposite path: pure background pixel stays 100% transparent
  const [, , , bgA] = deblendClearTypePixel(30, 30, 30, bg, ink, 0);
  assert.equal(bgA, 0);
});

test('extractVerifiedGlyphsFromRun enforces strict 1:1 bijection and rejects merged/ambiguous runs', () => {
  const bg: [number, number, number] = [255, 255, 255];
  const ink: [number, number, number] = [18, 18, 18];

  // Clean 1:1 string "10.4 7" -> 5 non-space chars, 5 separated boxes, wider gap before '7'
  const clean = buildSyntheticRunCrop({
    w: 90,
    h: 20,
    bgRgb: bg,
    inkRgb: ink,
    glyphBoxes: [
      { x0: 2, x1: 7, y0: 2, y1: 16, tagR: 11 }, // '1'
      { x0: 10, x1: 18, y0: 2, y1: 16, tagR: 22 }, // '0'
      { x0: 21, x1: 23, y0: 13, y1: 16, tagR: 33 }, // '.'
      { x0: 26, x1: 34, y0: 2, y1: 16, tagR: 44 }, // '4'
      { x0: 46, x1: 54, y0: 2, y1: 16, tagR: 55 }, // '7' (space gap = 11px vs intra 2px)
    ],
  });

  const glyphs = extractVerifiedGlyphsFromRun({
    cropRgba: clean.rgba,
    cropW: 90,
    cropH: 20,
    inkBoundsPx: { x: 0, y: 0, w: 90, h: 20 },
    tightAlphaMask: clean.mask,
    text: '10.4 7',
    baselineOffsetBelowInkTopPx: 16,
    inkRgb: ink,
    bgRgb: bg,
    strokeRatio: 0.14,
    monoConf: 0.2,
  });

  assert.equal(glyphs.length, 5);
  assert.deepEqual(
    glyphs.map((g) => g.char),
    ['1', '0', '.', '4', '7']
  );

  // Opposite path 1: touching/merged letters (4 blobs for 5 chars) -> MUST return []
  const merged = buildSyntheticRunCrop({
    w: 90,
    h: 20,
    bgRgb: bg,
    inkRgb: ink,
    glyphBoxes: [
      { x0: 2, x1: 18, y0: 2, y1: 16 }, // '10' merged!
      { x0: 21, x1: 23, y0: 13, y1: 16 },
      { x0: 26, x1: 34, y0: 2, y1: 16 },
      { x0: 46, x1: 54, y0: 2, y1: 16 },
    ],
  });
  const rejectedMerged = extractVerifiedGlyphsFromRun({
    cropRgba: merged.rgba,
    cropW: 90,
    cropH: 20,
    inkBoundsPx: { x: 0, y: 0, w: 90, h: 20 },
    tightAlphaMask: merged.mask,
    text: '10.4 7',
    baselineOffsetBelowInkTopPx: 16,
    inkRgb: ink,
    bgRgb: bg,
    strokeRatio: 0.14,
    monoConf: 0.2,
  });
  assert.equal(rejectedMerged.length, 0);

  // Build atlas and verify style-bucketed donor rendering (positive + opposite paths!)
  const atlas = createEmptyGlyphAtlas();
  addGlyphsToAtlas(atlas, glyphs);

  const sameStyle = {
    runInkHeightPx: 20,
    inkRgb: ink,
    bgRgb: bg,
    strokeRatio: 0.14,
    isMono: false,
  };

  assert.equal(canRenderTextFromDonorAtlas(atlas, '47.1', sameStyle), true);
  const rendered = renderTextFromDonorAtlas({
    atlas,
    text: '47.1',
    target: sameStyle,
    outW: 80,
    outH: 24,
    startX: 4,
    baselineY: 18,
    spaceAdvancePx: 6,
  });
  assert.ok(rendered && rendered.glyphCount === 4 && rendered.advanceWidthPx > 15);

  // Opposite path 2: unseen character '9' -> all-or-nothing returns false / null
  assert.equal(canRenderTextFromDonorAtlas(atlas, '49.1', sameStyle), false);
  assert.equal(
    renderTextFromDonorAtlas({
      atlas,
      text: '49.1',
      target: sameStyle,
      outW: 80,
      outH: 24,
      startX: 4,
      baselineY: 18,
      spaceAdvancePx: 6,
    }),
    null
  );

  // Opposite path 3: different font height, different color, different stroke weight, or mono mismatch -> REJECTED!
  assert.equal(findBestDonorGlyph(atlas, '4', { ...sameStyle, runInkHeightPx: 30 }), null);
  assert.equal(findBestDonorGlyph(atlas, '4', { ...sameStyle, inkRgb: [40, 85, 165] }), null);
  assert.equal(findBestDonorGlyph(atlas, '4', { ...sameStyle, strokeRatio: 0.24 }), null);
  assert.equal(findBestDonorGlyph(atlas, '4', { ...sameStyle, isMono: true }), null);
});
