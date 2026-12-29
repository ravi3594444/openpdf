import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTextCropTypography,
  buildReconstructedEditBackdropRgba,
  calibrateFontSizeToInkWidth,
} from './fontForensics';

function makeSolidCanvas(w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function paintRect(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  r: number,
  g: number,
  b: number
) {
  for (let y = Math.max(0, y0); y < Math.min(h, y0 + rh); y++) {
    for (let x = Math.max(0, x0); x < Math.min(w, x0 + rw); x++) {
      const p = (y * w + x) * 4;
      buf[p] = r;
      buf[p + 1] = g;
      buf[p + 2] = b;
      buf[p + 3] = 255;
    }
  }
}

test('analyzeTextCropTypography extracts true colored ink and distinguishes bold vs regular stroke thickness', () => {
  const w = 220;
  const h = 44;

  // Regular crimson vertical strokes (3px wide on 26px tall glyphs -> strokeRatio ~= 0.115)
  const regularBuf = makeSolidCanvas(w, h, 255, 255, 255);
  for (let i = 0; i < 8; i++) {
    paintRect(regularBuf, w, h, 14 + i * 22, 9, 3, 26, 220, 38, 38);
  }
  const regularRes = analyzeTextCropTypography({
    cropRgba: regularBuf,
    cropW: w,
    cropH: h,
    text: 'INVOICE',
    pageHeightPx: 1100,
    pageHeightPt: 792,
  });

  assert.equal(regularRes.fontWeight, 'normal');
  assert.equal(regularRes.inkColor.toLowerCase(), '#dc2626');
  assert.equal(regularRes.hasGradientBackground, false);
  assert.equal(regularRes.inkBoundsPx.h, 26);

  // Bold cobalt vertical strokes (6px wide on 26px tall glyphs -> strokeRatio ~= 0.23)
  const boldBuf = makeSolidCanvas(w, h, 255, 255, 255);
  for (let i = 0; i < 8; i++) {
    paintRect(boldBuf, w, h, 14 + i * 22, 9, 6, 26, 29, 78, 216);
  }
  const boldRes = analyzeTextCropTypography({
    cropRgba: boldBuf,
    cropW: w,
    cropH: h,
    text: 'INVOICE',
    pageHeightPx: 1100,
    pageHeightPt: 792,
  });

  assert.equal(boldRes.fontWeight, 'bold');
  assert.equal(boldRes.inkColor.toLowerCase(), '#1d4ed8');
  assert.ok(boldRes.metrics.strokeRatio > regularRes.metrics.strokeRatio);
});

test('analyzeTextCropTypography detects monospace pitch uniformity and serif baseline feet', () => {
  const w = 240;
  const h = 42;

  // Uniform pitch monospace glyphs (every 20px exactly, mixed narrow + wide text)
  const monoBuf = makeSolidCanvas(w, h, 255, 255, 255);
  for (let i = 0; i < 10; i++) {
    paintRect(monoBuf, w, h, 16 + i * 20, 8, 3, 24, 17, 24, 39);
  }
  const monoRes = analyzeTextCropTypography({
    cropRgba: monoBuf,
    cropW: w,
    cropH: h,
    text: 'ID-9042-ilW',
    pageHeightPx: 1000,
    pageHeightPt: 792,
  });
  assert.equal(monoRes.fontFamily, 'mono');

  // Variable-pitch serif glyphs with pronounced horizontal baseline feet + a descender tail
  const serifBuf = makeSolidCanvas(w, h, 255, 255, 255);
  const xs = [12, 34, 48, 76, 92, 128, 144, 178];
  for (const gx of xs) {
    // Vertical stem
    paintRect(serifBuf, w, h, gx, 8, 3, 24, 17, 24, 39);
    // Horizontal serif foot at baseline extending 2px left and 2px right of stem
    paintRect(serifBuf, w, h, gx - 2, 30, 7, 2, 17, 24, 39);
  }
  // Simulated 'g'/'p' descender dropping 8px below alphabetic baseline
  paintRect(serifBuf, w, h, 34, 32, 3, 8, 17, 24, 39);
  const serifRes = analyzeTextCropTypography({
    cropRgba: serifBuf,
    cropW: w,
    cropH: h,
    text: 'Agreement Terms',
    pageHeightPx: 1000,
    pageHeightPt: 792,
  });
  assert.equal(serifRes.fontFamily, 'serif');
  assert.ok(serifRes.metrics.serifScore >= 0.3);
});

test('analyzeTextCropTypography detects yellow ink on blue gradient banner & builds seamless backdrop', () => {
  const w = 180;
  const h = 50;
  const buf = new Uint8ClampedArray(w * h * 4);

  // Blue-to-cyan horizontal gradient
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      buf[p] = 20 + Math.round((x / w) * 20);
      buf[p + 1] = 60 + Math.round((x / w) * 110);
      buf[p + 2] = 160 + Math.round((x / w) * 80);
      buf[p + 3] = 255;
    }
  }

  // Yellow text bars inside center
  for (let i = 0; i < 6; i++) {
    paintRect(buf, w, h, 30 + i * 20, 14, 5, 22, 254, 240, 138);
  }

  const res = analyzeTextCropTypography({
    cropRgba: buf,
    cropW: w,
    cropH: h,
    text: 'WATERMARK',
    pageHeightPx: 1100,
    pageHeightPt: 792,
  });

  assert.equal(res.hasGradientBackground, true);
  // Sampled ink should be close to bright yellow #fef08a
  assert.equal(res.inkColor.toLowerCase(), '#fef08a');

  const backdrop = buildReconstructedEditBackdropRgba({
    canvasRgba: buf,
    canvasW: w,
    canvasH: h,
    rectPx: { x: 26, y: 12, w: 128, h: 26 },
  });
  // Center of reconstructed backdrop should match the smooth blue gradient, NOT yellow!
  const midP = (Math.floor(backdrop.height / 2) * backdrop.width + Math.floor(backdrop.width / 2)) * 4;
  assert.ok(backdrop.rgba[midP] < 60, `Expected blue-channel low R (<60), got ${backdrop.rgba[midP]}`);
  assert.ok(backdrop.rgba[midP + 2] > 180, `Expected high B (>180), got ${backdrop.rgba[midP + 2]}`);
});

test('calibrateFontSizeToInkWidth refines fontSizePt to match ink width while clamping outliers', () => {
  // Original height guess was 12pt, measured 120px, actual ink is 150px (+25%) -> should grow cleanly
  const refined = calibrateFontSizeToInkWidth({
    initialFontSizePt: 12,
    measuredTextWidthPxAtInitial: 120,
    targetInkWidthPx: 150,
  });
  assert.ok(refined >= 14 && refined <= 15.5, `Expected ~14.5pt, got ${refined}`);

  // Extreme outlier (target 5x wider due to partial OCR) must stay safely clamped (<= 1.32x)
  const clamped = calibrateFontSizeToInkWidth({
    initialFontSizePt: 12,
    measuredTextWidthPxAtInitial: 100,
    targetInkWidthPx: 500,
  });
  assert.ok(clamped <= 15.5, `Expected clamped <= 15.5pt, got ${clamped}`);
});
