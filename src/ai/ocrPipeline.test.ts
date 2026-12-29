import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areInkColorsCompatibleForSameRun,
  computeDetTargetSize,
  rgbaToDetFloatTensor,
  extractBoxesFromDbProbMap,
  rgbaCropToRecFloatTensor,
  decodeCtcGreedy,
  ocrLinesToExtractedRuns,
  splitDetectedBoxByColorSegments,
} from './ocrPipeline';
import { OCR_ENGLISH_CHARSET } from './ocrDictionary';

test('computeDetTargetSize snaps dimensions to multiples of 32 under maxSide', () => {
  const large = computeDetTargetSize(2400, 1800, 960);
  assert.equal(large.width % 32, 0);
  assert.equal(large.height % 32, 0);
  assert.ok(large.width <= 960 && large.height <= 960);
  assert.equal(large.width, 960);
  assert.equal(large.height, 736);

  const tiny = computeDetTargetSize(10, 10, 960);
  assert.equal(tiny.width, 32);
  assert.equal(tiny.height, 32);
});

test('rgbaToDetFloatTensor normalizes CHW tensor in expected ImageNet range', () => {
  // 2x2 solid white RGBA
  const rgba = new Uint8ClampedArray(2 * 2 * 4).fill(255);
  const tensor = rgbaToDetFloatTensor(rgba, 2, 2);
  assert.equal(tensor.length, 3 * 4);
  // (1.0 - 0.485) / 0.229 ~= 2.2489
  assert.ok(Math.abs(tensor[0] - (1 - 0.485) / 0.229) < 0.01);
  // (1.0 - 0.456) / 0.224 ~= 2.4285
  assert.ok(Math.abs(tensor[4] - (1 - 0.456) / 0.224) < 0.01);
  // (1.0 - 0.406) / 0.225 ~= 2.64
  assert.ok(Math.abs(tensor[8] - (1 - 0.406) / 0.225) < 0.01);
});

test('extractBoxesFromDbProbMap detects multiple lines, applies unclip, and sorts in reading order', () => {
  const mapW = 128;
  const mapH = 128;
  const probMap = new Float32Array(mapW * mapH);

  // Paint line 2 lower down first, then line 1 near top to verify sorting
  for (let y = 80; y < 88; y++) {
    for (let x = 16; x < 76; x++) {
      probMap[y * mapW + x] = 0.92;
    }
  }
  for (let y = 20; y < 28; y++) {
    for (let x = 20; x < 90; x++) {
      probMap[y * mapW + x] = 0.88;
    }
  }
  // Tiny 2x2 noise speck that must be filtered out
  probMap[5 * mapW + 5] = 0.99;
  probMap[5 * mapW + 6] = 0.99;

  const boxes = extractBoxesFromDbProbMap(probMap, mapW, mapH, 640, 640);
  assert.equal(boxes.length, 2);
  // Line 1 (y~20) must come before Line 2 (y~80)
  assert.ok(boxes[0].y < boxes[1].y);
  // Unclip expansion should make box wider and taller than raw 70*5=350px and 8*5=40px
  assert.ok(boxes[0].w > 350);
  assert.ok(boxes[0].h > 40);
});

test('rgbaCropToRecFloatTensor enforces fixed height 48 and [-1, 1] normalization', () => {
  const cropW = 120;
  const cropH = 24;
  const rgba = new Uint8ClampedArray(cropW * cropH * 4);
  for (let i = 0; i < cropW * cropH; i++) {
    rgba[i * 4] = 0; // R = 0 -> -1
    rgba[i * 4 + 1] = 128; // G ~= 0
    rgba[i * 4 + 2] = 255; // B = 255 -> +1
    rgba[i * 4 + 3] = 255;
  }

  const rec = rgbaCropToRecFloatTensor(rgba, cropW, cropH, 48);
  assert.equal(rec.height, 48);
  assert.equal(rec.width, 240); // aspect ratio 5 * 48
  assert.equal(rec.data.length, 3 * 48 * 240);
  // Channel 0 is B (+1), Channel 2 is R (-1)
  assert.ok(rec.data[0] > 0.95);
  assert.ok(rec.data[2 * 48 * 240] < -0.95);
});

test('decodeCtcGreedy collapses duplicates, skips blanks, and decodes trailing space char', () => {
  const charset = ['A', 'B', 'C'];
  const vocabSize = charset.length + 2; // 0=blank, 1=A, 2=B, 3=C, 4=' '
  // Sequence: A, A, blank, B, space, C, C -> "AB C"
  const indices = [1, 1, 0, 2, 4, 3, 3];
  const logits = new Float32Array(indices.length * vocabSize);
  indices.forEach((idx, t) => {
    logits[t * vocabSize + idx] = 0.96;
  });

  const decoded = decodeCtcGreedy(logits, indices.length, vocabSize, charset);
  assert.equal(decoded.text, 'AB C');
  assert.ok(decoded.confidence > 0.9);
  assert.ok(OCR_ENGLISH_CHARSET.length >= 400);
});

test('ocrLinesToExtractedRuns maps pixel OCR boxes to normalized ExtractedTextRun coordinates', () => {
  const runs = ocrLinesToExtractedRuns(
    [
      { x: 100, y: 200, w: 400, h: 40, score: 0.9, text: 'CONFIDENTIAL INVOICE', confidence: 0.94 },
      { x: 100, y: 300, w: 100, h: 20, score: 0.5, text: 'noise', confidence: 0.2 },
    ],
    1000,
    2000,
    792
  );

  assert.equal(runs.length, 1);
  assert.equal(runs[0].text, 'CONFIDENTIAL INVOICE');
  assert.equal(runs[0].rect.x, 0.1);
  assert.equal(runs[0].rect.y, 0.1);
  assert.equal(runs[0].rect.w, 0.4);
  assert.equal(runs[0].rect.h, 0.02);
  assert.ok(runs[0].fontSizePt >= 8);
});

test('ocrLinesToExtractedRuns merges adjacent same-line words while keeping distant columns separate', () => {
  const runs = ocrLinesToExtractedRuns(
    [
      { x: 80, y: 500, w: 90, h: 30, score: 0.9, text: 'TOKEN:', confidence: 0.95 },
      { x: 195, y: 501, w: 140, h: 29, score: 0.9, text: '8849-X12', confidence: 0.92 },
      { x: 700, y: 500, w: 120, h: 30, score: 0.9, text: '$420.00', confidence: 0.96 },
    ],
    1000,
    1000,
    792
  );

  assert.equal(runs.length, 2);
  assert.equal(runs[0].text, 'TOKEN: 8849-X12');
  assert.ok(runs[0].rect.w > 0.24);
  assert.equal(runs[1].text, '$420.00');
});

function makeSolidRgba(w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray {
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

test('splitDetectedBoxByColorSegments splits gray breadcrumb > black title while keeping same-color words together', () => {
  const W = 560;
  const H = 60;
  const rgba = makeSolidRgba(W, H, 237, 243, 248);

  // "Accounts" in muted gray #57585A (x=20..180, y=16..42)
  for (let i = 0; i < 8; i++) {
    paintRect(rgba, W, H, 20 + i * 19, 16, 14, 24, 87, 88, 90);
  }
  // Narrow chevron ">" in gray #6B6E70 (x=202..210)
  paintRect(rgba, W, H, 202, 22, 8, 12, 107, 110, 112);
  // "Sign-in" in deep black #121212 (x=236..356)
  for (let i = 0; i < 6; i++) {
    paintRect(rgba, W, H, 236 + i * 19, 16, 14, 26, 18, 18, 18);
  }
  // "options" in same deep black #121313 after normal 16px space (x=372..498)
  for (let i = 0; i < 6; i++) {
    paintRect(rgba, W, H, 372 + i * 19, 16, 14, 26, 18, 19, 19);
  }

  const split = splitDetectedBoxByColorSegments(rgba, W, H, {
    x: 12,
    y: 10,
    w: 500,
    h: 40,
    score: 0.92,
  });

  assert.equal(split.length, 2, `Expected exactly 2 color segments, got ${split.length}`);
  // Left segment covers "Accounts" and excludes chevron ">"
  assert.ok(split[0].x <= 22 && split[0].x + split[0].w < 200);
  // Right segment covers BOTH "Sign-in" and "options" together
  assert.ok(split[1].x > 212 && split[1].x <= 240);
  assert.ok(split[1].x + split[1].w >= 480);
});

test('splitDetectedBoxByColorSegments splits gray body sentence from blue inline link and strips colored leading icon', () => {
  const W = 440;
  const H = 40;
  const rgba = makeSolidRgba(W, H, 255, 255, 255);

  // Gray sentence words (#666666)
  for (let i = 0; i < 5; i++) {
    paintRect(rgba, W, H, 16 + i * 56, 12, 42, 14, 102, 102, 102);
  }
  // Blue "Learn more" link (#2B539A) after normal 10px word space
  paintRect(rgba, W, H, 306, 12, 44, 14, 43, 83, 154);
  paintRect(rgba, W, H, 360, 12, 42, 14, 43, 83, 154);

  const linkSplit = splitDetectedBoxByColorSegments(rgba, W, H, {
    x: 10,
    y: 8,
    w: 400,
    h: 24,
    score: 0.9,
  });
  assert.equal(linkSplit.length, 2, `Expected gray sentence + blue link split, got ${linkSplit.length}`);
  assert.ok(linkSplit[0].x + linkSplit[0].w < 305);
  assert.ok(linkSplit[1].x >= 300);

  // Leading blue (i) icon fused onto dark gray text (#292929)
  const iconBuf = makeSolidRgba(360, 40, 245, 247, 250);
  paintRect(iconBuf, 360, 40, 16, 12, 14, 14, 0, 103, 192); // blue (i) icon
  for (let i = 0; i < 4; i++) {
    paintRect(iconBuf, 360, 40, 46 + i * 64, 12, 50, 14, 41, 41, 41);
  }
  const iconSplit = splitDetectedBoxByColorSegments(iconBuf, 360, 40, {
    x: 10,
    y: 8,
    w: 310,
    h: 24,
    score: 0.9,
  });
  assert.equal(iconSplit.length, 1, 'Standalone leading colored icon should be stripped, leaving 1 clean text box');
  assert.ok(iconSplit[0].x >= 38, `Expected icon at x=16..30 stripped, got x=${iconSplit[0].x}`);
});

test('splitDetectedBoxByColorSegments OPPOSITE PATH keeps single-color sentences, gradients, and punctuation bridges intact', () => {
  // 1. Single-color dark sentence on solid light bg
  const W = 400;
  const H = 40;
  const solid = makeSolidRgba(W, H, 245, 247, 250);
  for (let i = 0; i < 5; i++) {
    paintRect(solid, W, H, 16 + i * 72, 12, 56, 14, 41, 41, 41);
  }
  const solidOut = splitDetectedBoxByColorSegments(solid, W, H, { x: 10, y: 8, w: 380, h: 24, score: 0.9 });
  assert.equal(solidOut.length, 1, 'Single-color sentence must NEVER split');

  // 2. Single-color white text on horizontal blue->purple gradient bg
  const grad = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = x / (W - 1);
      const p = (y * W + x) * 4;
      grad[p] = Math.round(30 + t * 110);
      grad[p + 1] = Math.round(64 - t * 20);
      grad[p + 2] = Math.round(175 + t * 35);
      grad[p + 3] = 255;
    }
  }
  for (let i = 0; i < 4; i++) {
    paintRect(grad, W, H, 20 + i * 86, 12, 68, 16, 250, 250, 250);
  }
  const gradOut = splitDetectedBoxByColorSegments(grad, W, H, { x: 12, y: 8, w: 360, h: 24, score: 0.9 });
  assert.equal(gradOut.length, 1, 'Single-color text over horizontal gradient must NEVER split');

  // 3. Same-color numeric metric with thin dimmer AA slash bridge ("10.4 / 167.1 GB")
  const dark = makeSolidRgba(320, 40, 31, 31, 31);
  paintRect(dark, 320, 40, 20, 12, 48, 16, 225, 225, 225); // "10.4"
  paintRect(dark, 320, 40, 82, 12, 4, 16, 165, 165, 165); // thin slightly-dimmer AA "/"
  paintRect(dark, 320, 40, 100, 12, 62, 16, 225, 225, 225); // "167.1"
  paintRect(dark, 320, 40, 178, 12, 34, 16, 225, 225, 225); // "GB"
  const bridgeOut = splitDetectedBoxByColorSegments(dark, 320, 40, { x: 12, y: 8, w: 220, h: 24, score: 0.9 });
  assert.equal(bridgeOut.length, 1, 'Narrow punctuation bridge between same-color words must stay 1 run');
});

test('ocrLinesToExtractedRuns keeps different ink colors & breadcrumb separators apart while merging same-color words', () => {
  assert.equal(areInkColorsCompatibleForSameRun([87, 88, 90], 278, [18, 18, 18], 405), false);
  assert.equal(areInkColorsCompatibleForSameRun([102, 102, 102], 240, [43, 83, 154], 235), false);
  assert.equal(areInkColorsCompatibleForSameRun([18, 18, 18], 405, [22, 23, 24], 398), true);

  const runs = ocrLinesToExtractedRuns(
    [
      { x: 100, y: 80, w: 120, h: 28, score: 0.92, text: 'Accounts', confidence: 0.95, inkRgb: [87, 88, 90], inkContrast: 278 },
      { x: 255, y: 80, w: 100, h: 28, score: 0.92, text: 'Sign-in', confidence: 0.95, inkRgb: [18, 18, 18], inkContrast: 405 },
      { x: 368, y: 80, w: 105, h: 28, score: 0.92, text: 'options', confidence: 0.95, inkRgb: [19, 19, 20], inkContrast: 400 },
      { x: 100, y: 300, w: 260, h: 16, score: 0.9, text: 'Update your PIN.', confidence: 0.94, inkRgb: [102, 102, 102], inkContrast: 240 },
      { x: 370, y: 300, w: 72, h: 16, score: 0.9, text: 'Learn more', confidence: 0.94, inkRgb: [43, 83, 154], inkContrast: 235 },
    ],
    1000,
    500,
    353
  );

  assert.equal(runs.length, 4, `Expected 4 runs, got ${runs.map((r) => r.text).join(' | ')}`);
  assert.equal(runs[0].text, 'Accounts');
  assert.equal(runs[1].text, 'Sign-in options');
  assert.equal(runs[2].text, 'Update your PIN.');
  assert.equal(runs[3].text, 'Learn more');
});

test('splitDetectedBoxByColorSegments splits genuine mixed font-size inline spans while keeping normal ascender/x-height words intact', () => {
  const W = 260;
  const H = 48;
  // Positive path: large 28px figure "$129" + small 12px unit "/month" (ratio 2.33x >= 1.62)
  const mixed = makeSolidRgba(W, H, 250, 250, 250);
  paintRect(mixed, W, H, 20, 8, 86, 28, 18, 18, 18); // large "$129"
  paintRect(mixed, W, H, 126, 24, 64, 12, 18, 18, 18); // small "/month"
  const splitOut = splitDetectedBoxByColorSegments(mixed, W, H, { x: 14, y: 4, w: 190, h: 38, score: 0.9 });
  assert.equal(splitOut.length, 2, `Expected 2 runs for mixed font size, got ${splitOut.length}`);

  // Opposite path: normal same-font tall word (22px) + lowercase-only word (16px, ratio 1.375x < 1.62)
  const normal = makeSolidRgba(W, H, 250, 250, 250);
  paintRect(normal, W, H, 20, 10, 74, 22, 18, 18, 18); // "Higher"
  paintRect(normal, W, H, 110, 16, 68, 16, 18, 18, 18); // "score"
  const sameOut = splitDetectedBoxByColorSegments(normal, W, H, { x: 14, y: 6, w: 180, h: 30, score: 0.9 });
  assert.equal(sameOut.length, 1, 'Normal tall + x-height same-font words must stay 1 run');
});
