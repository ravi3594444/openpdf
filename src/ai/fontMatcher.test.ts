import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySubpixelLcdAndLuminanceMatch,
  buildGlyphMaskedErasePatchRgba,
  computeCalibratedFontSizeFromCoreBounds,
  computeCommonPrefixEditPlan,
  computeCoreAlphaBounds,
  computeHorizontalWidthCalibration,
  estimateMonospaceConfidence,
  extractCleanInkMaskAndColors,
  resampleAlphaMask,
  scoreFontTemplateMatch,
  shouldAttemptPrefixPreservation,
} from './fontMatcher';

function makeRgba(w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function paintBox(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  bw: number,
  bh: number,
  r: number,
  g: number,
  b: number
) {
  for (let y = Math.max(0, y0); y < Math.min(h, y0 + bh); y++) {
    for (let x = Math.max(0, x0); x < Math.min(w, x0 + bw); x++) {
      const p = (y * w + x) * 4;
      buf[p] = r;
      buf[p + 1] = g;
      buf[p + 2] = b;
      buf[p + 3] = 255;
    }
  }
}

test('extractCleanInkMaskAndColors recovers exact core ink without anti-alias washout and ignores border noise', () => {
  const w = 140;
  const h = 38;
  const buf = makeRgba(w, h, 255, 255, 255);

  // Paint a stray dark border line on row 0 (top edge) to simulate a card border touching the crop
  paintBox(buf, w, h, 0, 0, w, 1, 200, 30, 30);

  // Paint anti-aliased strokes in #2563EB (37, 99, 235): 1px soft halo (50% blended with white) around 2px core
  for (let i = 0; i < 6; i++) {
    const gx = 14 + i * 20;
    // Soft halo (146, 177, 245)
    paintBox(buf, w, h, gx - 1, 8, 4, 22, 146, 177, 245);
    // Crisp 2px core (37, 99, 235)
    paintBox(buf, w, h, gx, 9, 2, 20, 37, 99, 235);
  }

  const res = extractCleanInkMaskAndColors({ cropRgba: buf, cropW: w, cropH: h });
  assert.equal(res.backgroundColor, '#FFFFFF');
  assert.equal(res.hasGradientBackground, false);
  // True peak-contrast core ink must stay right at #2563eb (not washed out to #7da2f0!)
  assert.ok(Math.abs(res.inkRgb[0] - 37) <= 5, `Expected R~37, got ${res.inkRgb[0]}`);
  assert.ok(Math.abs(res.inkRgb[1] - 99) <= 5, `Expected G~99, got ${res.inkRgb[1]}`);
  assert.ok(Math.abs(res.inkRgb[2] - 235) <= 5, `Expected B~235, got ${res.inkRgb[2]}`);
  assert.equal(res.inkColor.toLowerCase(), '#2563eb');
});

test('scoreFontTemplateMatch strictly prefers matching weight and glyph silhouette over mismatched candidates', () => {
  const w = 80;
  const h = 24;
  // Target: bold vertical stems (4px wide) with serif feet at bottom
  const target = new Float32Array(w * h);
  const paintMask = (m: Float32Array, mw: number, mh: number, x0: number, y0: number, bw: number, bh: number) => {
    for (let y = y0; y < Math.min(mh, y0 + bh); y++) {
      for (let x = x0; x < Math.min(mw, x0 + bw); x++) {
        m[y * mw + x] = 1;
      }
    }
  };
  for (let i = 0; i < 4; i++) {
    paintMask(target, w, h, 8 + i * 18, 2, 4, 20);
    paintMask(target, w, h, 5 + i * 18, 20, 10, 2);
  }

  // Candidate A: exact matching bold serif (shifted by 1px to test subpixel shift tolerance)
  const candExact = new Float32Array(w * h);
  for (let i = 0; i < 4; i++) {
    paintMask(candExact, w, h, 9 + i * 18, 2, 4, 20);
    paintMask(candExact, w, h, 6 + i * 18, 20, 10, 2);
  }

  // Candidate B: thin sans (2px stems, no serifs)
  const candThinSans = new Float32Array(w * h);
  for (let i = 0; i < 4; i++) {
    paintMask(candThinSans, w, h, 8 + i * 18, 2, 2, 20);
  }

  // Candidate C: wide condensed/mismatched aspect
  const wideW = 110;
  const candWide = resampleAlphaMask(candThinSans, w, h, wideW, h);

  const sExact = scoreFontTemplateMatch({
    targetMask: target,
    targetW: w,
    targetH: h,
    targetOriginalAspect: w / h,
    candidateMask: candExact,
    candW: w,
    candH: h,
  });

  const sThin = scoreFontTemplateMatch({
    targetMask: target,
    targetW: w,
    targetH: h,
    targetOriginalAspect: w / h,
    candidateMask: candThinSans,
    candW: w,
    candH: h,
  });

  const sWide = scoreFontTemplateMatch({
    targetMask: target,
    targetW: w,
    targetH: h,
    targetOriginalAspect: w / h,
    candidateMask: candWide,
    candW: wideW,
    candH: h,
  });

  assert.ok(sExact.score > 0.92, `Expected exact match > 0.92, got ${sExact.score}`);
  assert.ok(
    sExact.score > sThin.score + 0.15,
    `Expected exact (${sExact.score.toFixed(3)}) to beat thin sans (${sThin.score.toFixed(3)})`
  );
  assert.ok(
    sThin.score > sWide.score,
    `Expected matching-aspect thin (${sThin.score.toFixed(3)}) to beat wide aspect (${sWide.score.toFixed(3)})`
  );
});

test('computeCommonPrefixEditPlan preserves unchanged prefix at exact zero-ink glyph gap', () => {
  // Simulate "INVOICE #9042" with 100px ink width and a clean 0-ink gap at x=77..79 before "42"
  const inkCols = new Uint8Array(100);
  inkCols.fill(1);
  inkCols[77] = 0;
  inkCols[78] = 0;
  inkCols[79] = 0;

  const partial = computeCommonPrefixEditPlan({
    originalText: 'INVOICE #9042',
    newText: 'INVOICE #9099',
    prefixWidthRatio: 0.78,
    inkColHasInk: inkCols,
  });
  assert.equal(partial.canPreservePrefix, true);
  assert.equal(partial.preservedPrefix, 'INVOICE #90');
  assert.equal(partial.replacementSuffix, '99');
  assert.ok(partial.splitInkX >= 77 && partial.splitInkX <= 79);

  // Full line replacement ("PRIORITY NOTICE" -> "FINAL RECEIPT") should NOT preserve prefix
  const fullReplace = computeCommonPrefixEditPlan({
    originalText: 'PRIORITY NOTICE',
    newText: 'FINAL RECEIPT',
    prefixWidthRatio: 0,
    inkColHasInk: inkCols,
  });
  assert.equal(fullReplace.canPreservePrefix, false);
  assert.equal(fullReplace.replacementSuffix, 'FINAL RECEIPT');

  // Pure tail deletion ("Sign-in options" -> "Sign-in optio"): allowed even at moderate confidence (0.72)
  // because zero new glyphs are rendered, and splitInkX centers cleanly in the zero-ink gap!
  const pureDelGate = shouldAttemptPrefixPreservation({
    originalText: 'Sign-in options',
    newText: 'Sign-in optio',
    matchedFontConfidence: 0.72,
    isOriginAnchored: true,
    preserveUnchangedPrefix: true,
    inkColCount: 100,
  });
  assert.equal(pureDelGate.shouldAttempt, true);
  assert.equal(pureDelGate.isPureTailDeletion, true);
  const pureDelPlan = computeCommonPrefixEditPlan({
    originalText: 'Sign-in options',
    newText: 'Sign-in optio',
    prefixWidthRatio: 0.78,
    inkColHasInk: inkCols,
  });
  assert.equal(pureDelPlan.canPreservePrefix, true);
  assert.equal(pureDelPlan.replacementSuffix, '');
  assert.equal(pureDelPlan.splitInkX, 78);

  // Opposite path: suffix replacement at moderate confidence (0.72) MUST be blocked to prevent mid-line font seams,
  // while high confidence (0.88) with >= 45% preserved IS allowed!
  const lowConfSuffix = shouldAttemptPrefixPreservation({
    originalText: 'Sign-in options',
    newText: 'Sign-in settings',
    matchedFontConfidence: 0.72,
    isOriginAnchored: true,
    preserveUnchangedPrefix: true,
    inkColCount: 100,
  });
  assert.equal(lowConfSuffix.shouldAttempt, false);

  const highConfSuffix = shouldAttemptPrefixPreservation({
    originalText: 'Sign-in options',
    newText: 'Sign-in settings',
    matchedFontConfidence: 0.88,
    isOriginAnchored: true,
    preserveUnchangedPrefix: true,
    inkColCount: 100,
  });
  assert.equal(highConfSuffix.shouldAttempt, true);
  assert.equal(highConfSuffix.isPureTailDeletion, false);

  // Opposite path: full rewrite MUST NEVER trigger prefix preservation even at 0.99 confidence
  const fullRewriteGate = shouldAttemptPrefixPreservation({
    originalText: 'Sign-in options',
    newText: 'Login settings',
    matchedFontConfidence: 0.99,
    isOriginAnchored: true,
    preserveUnchangedPrefix: true,
    inkColCount: 100,
  });
  assert.equal(fullRewriteGate.shouldAttempt, false);
});

test('computeHorizontalWidthCalibration absorbs anisotropic screenshot stretch via fontScaleX without typewriter tracking', () => {
  // Horizontally stretched Windows Settings screenshot (~1.26x wide)
  const stretched = computeHorizontalWidthCalibration({
    sourceCoreW: 252,
    predictedW: 200,
    text: 'Sign-in options',
    exactFontSizePx: 24,
    isMono: false,
  });
  assert.ok(stretched.fontScaleX >= 1.24 && stretched.fontScaleX <= 1.28, `Expected scaleX~1.26, got ${stretched.fontScaleX}`);
  assert.ok(Math.abs(stretched.letterSpacingEm) <= 0.008, `Expected near-zero tracking, got ${stretched.letterSpacingEm}`);

  // Opposite path 1: normal 1:1 screenshot (within +-7.5%) stays strictly unstretched (fontScaleX = 1)
  const normal = computeHorizontalWidthCalibration({
    sourceCoreW: 206,
    predictedW: 200,
    text: 'Sign-in options',
    exactFontSizePx: 24,
    isMono: false,
  });
  assert.equal(normal.fontScaleX, 1);

  // Opposite path 2: tracked ALL-CAPS headline preserves fontScaleX = 1 and uses optical tracking
  const allCaps = computeHorizontalWidthCalibration({
    sourceCoreW: 220,
    predictedW: 200,
    text: 'ACCOUNT SUMMARY',
    exactFontSizePx: 20,
    isMono: false,
  });
  assert.equal(allCaps.fontScaleX, 1);
  assert.ok(allCaps.letterSpacingEm >= 0.03, `Expected positive ALL-CAPS tracking, got ${allCaps.letterSpacingEm}`);
});

test('extractCleanInkMaskAndColors rejects stray neighboring-line ascenders touching bottom edge', () => {
  const w = 120;
  const h = 44;
  const buf = makeRgba(w, h, 246, 243, 238);

  // Target line glyphs centered vertically (y=10..28)
  for (let i = 0; i < 4; i++) {
    paintBox(buf, w, h, 14 + i * 22, 10, 8, 18, 15, 15, 15);
  }
  // Foreign neighboring line's ascender tops poking into bottom 4px border (y=40..43)
  paintBox(buf, w, h, 20, 40, 12, 4, 15, 15, 15);
  paintBox(buf, w, h, 60, 41, 14, 3, 15, 15, 15);

  const res = extractCleanInkMaskAndColors({ cropRgba: buf, cropW: w, cropH: h });
  assert.ok(
    res.inkBoundsPx.y + res.inkBoundsPx.h <= 30,
    `Expected neighbor ascenders at y>=40 to be rejected, got bottom=${res.inkBoundsPx.y + res.inkBoundsPx.h}`
  );
  assert.ok(res.inkBoundsPx.y >= 9 && res.inkBoundsPx.y <= 11);
});

test('buildGlyphMaskedErasePatchRgba erases ONLY glyphs seamlessly on gradient while leaving surroundings 100% transparent', () => {
  const winW = 140;
  const winH = 80;
  const winRgba = new Uint8ClampedArray(winW * winH * 4);

  // Paint smooth warm rice-paper horizontal gradient (248,244,238 -> 236,224,212)
  for (let y = 0; y < winH; y++) {
    for (let x = 0; x < winW; x++) {
      const t = x / (winW - 1);
      const p = (y * winW + x) * 4;
      winRgba[p] = Math.round(248 - 12 * t);
      winRgba[p + 1] = Math.round(244 - 20 * t);
      winRgba[p + 2] = Math.round(238 - 26 * t);
      winRgba[p + 3] = 255;
    }
  }

  // Paint a bold black glyph block at x=30..50, y=28..44
  paintBox(winRgba, winW, winH, 30, 28, 20, 16, 10, 10, 10);
  // Paint a neighboring line right below at y=50..62 (must NOT be erased or bleed into inpaint!)
  paintBox(winRgba, winW, winH, 26, 50, 60, 12, 10, 10, 10);

  const tightAlpha = new Float32Array(20 * 16).fill(1);
  const patch = buildGlyphMaskedErasePatchRgba({
    winRgba,
    winW,
    winH,
    editBoxInWin: { x: 24, y: 24, w: 96, h: 36 },
    inkBoxInWin: { x: 30, y: 28, w: 20, h: 16 },
    tightAlphaMask: tightAlpha,
    bgRgb: [242, 234, 225],
    dilateRadiusPx: 2,
    featherRadiusPx: 2,
  });

  // 1. Inside old glyph center (patch x=16, y=12 => win x=40, y=36): opaque & matches smooth gradient!
  const centerIdx = (12 * patch.width + 16) * 4;
  assert.equal(patch.rgba[centerIdx + 3], 255, 'Old glyph pixel must be fully erased (alpha=255)');
  const expectedT = 40 / (winW - 1);
  const expR = Math.round(248 - 12 * expectedT);
  const expG = Math.round(244 - 20 * expectedT);
  assert.ok(
    Math.abs(patch.rgba[centerIdx] - expR) <= 6 && Math.abs(patch.rgba[centerIdx + 1] - expG) <= 6,
    `Expected inpainted pixel ~(${expR},${expG}), got (${patch.rgba[centerIdx]},${patch.rgba[centerIdx + 1]})`
  );

  // 2. Empty right side of edit box (patch x=75, y=12): MUST be 100% transparent (zero beige box border!)
  const rightIdx = (12 * patch.width + 75) * 4;
  assert.equal(patch.rgba[rightIdx + 3], 0, 'Empty margin outside glyphs must be 100% transparent');

  // 3. Neighboring line below (patch x=16, y=30 => win y=54): MUST be 100% transparent (zero line slicing!)
  const belowIdx = (30 * patch.width + 16) * 4;
  assert.equal(patch.rgba[belowIdx + 3], 0, 'Neighboring line below must remain 100% transparent');
});

test('buildGlyphMaskedErasePatchRgba preserves periodic weave texture when texturedBackground is enabled', () => {
  const winW = 140;
  const winH = 90;
  const winRgba = new Uint8ClampedArray(winW * winH * 4);
  for (let y = 0; y < winH; y++) {
    for (let x = 0; x < winW; x++) {
      const weave = (x + y) % 8 < 4 ? 16 : -16;
      const p = (y * winW + x) * 4;
      winRgba[p] = 200 + weave;
      winRgba[p + 1] = 190 + weave;
      winRgba[p + 2] = 175 + weave;
      winRgba[p + 3] = 255;
    }
  }
  paintBox(winRgba, winW, winH, 40, 36, 24, 18, 20, 18, 16);
  const tightAlpha = new Float32Array(24 * 18).fill(1);
  const patch = buildGlyphMaskedErasePatchRgba({
    winRgba,
    winW,
    winH,
    editBoxInWin: { x: 34, y: 30, w: 36, h: 30 },
    inkBoxInWin: { x: 40, y: 36, w: 24, h: 18 },
    tightAlphaMask: tightAlpha,
    bgRgb: [200, 190, 175],
    dilateRadiusPx: 2,
    featherRadiusPx: 2,
    texturedBackground: true,
  });

  // Measure high-frequency spread inside the erased glyph interior (patch x=8..26, y=8..22)
  let minR = 255;
  let maxR = 0;
  for (let y = 8; y <= 22; y++) {
    for (let x = 8; x <= 26; x++) {
      const p = (y * patch.width + x) * 4;
      assert.equal(patch.rgba[p + 3], 255);
      if (patch.rgba[p] < minR) minR = patch.rgba[p];
      if (patch.rgba[p] > maxR) maxR = patch.rgba[p];
    }
  }
  assert.ok(
    maxR - minR >= 18,
    `Expected textured erase interior to preserve weave contrast >= 18, got ${maxR - minR}`
  );
});

test('extractCleanInkMaskAndColors measures higher edgeSoftnessPx on soft anti-aliased strokes than sharp binary strokes', () => {
  const w = 100;
  const h = 36;
  // Crisp binary strokes (0 soft fringe)
  const crisp = makeRgba(w, h, 255, 255, 255);
  for (let i = 0; i < 4; i++) {
    paintBox(crisp, w, h, 14 + i * 20, 8, 6, 20, 10, 10, 10);
  }
  const crispRes = extractCleanInkMaskAndColors({ cropRgba: crisp, cropW: w, cropH: h });

  // Soft screenshot strokes (wide mid-gray anti-aliased halo around 2px core)
  const soft = makeRgba(w, h, 255, 255, 255);
  for (let i = 0; i < 4; i++) {
    paintBox(soft, w, h, 12 + i * 20, 7, 8, 22, 165, 165, 165);
    paintBox(soft, w, h, 15 + i * 20, 8, 2, 20, 10, 10, 10);
  }
  const softRes = extractCleanInkMaskAndColors({ cropRgba: soft, cropW: w, cropH: h });

  assert.ok(
    softRes.edgeSoftnessPx > crispRes.edgeSoftnessPx + 0.1,
    `Expected soft screenshot (${softRes.edgeSoftnessPx}) > crisp (${crispRes.edgeSoftnessPx})`
  );
});

test('extractCleanInkMaskAndColors uses runBoxInCrop to preserve white text on tight dark/red buttons surrounded by white outer page', () => {
  const w = 140;
  const h = 48;
  // Outer page is bright white (#FFFFFF)
  const buf = makeRgba(w, h, 255, 255, 255);
  // Tight dark button inside crop (x=20..120, y=14..34) in #121A2B (18, 26, 43)
  paintBox(buf, w, h, 20, 14, 100, 20, 18, 26, 43);
  // Thin anti-aliased off-white text strokes inside button (232, 232, 230)
  for (let i = 0; i < 6; i++) {
    paintBox(buf, w, h, 28 + i * 14, 18, 2, 12, 232, 232, 230);
  }

  const res = extractCleanInkMaskAndColors({
    cropRgba: buf,
    cropW: w,
    cropH: h,
    runBoxInCrop: { x: 24, y: 16, w: 92, h: 16 },
  });

  // Background MUST be the dark button, NOT the outer white page!
  assert.ok(res.bgRgb[0] < 40 && res.bgRgb[1] < 45 && res.bgRgb[2] < 65, `Expected dark button bg, got ${res.bgRgb}`);
  // Thin white-on-dark strokes should match the actual painted off-white shade (232,232,230)
  // faithfully without inverting to outer white page contrast or artificially brightening into shiny white
  assert.ok(
    res.inkRgb[0] >= 226 &&
      res.inkRgb[0] <= 238 &&
      res.inkRgb[1] >= 226 &&
      res.inkRgb[1] <= 238 &&
      res.inkRgb[2] >= 224 &&
      res.inkRgb[2] <= 236,
    `Expected faithful off-white ink near (232,232,230), got ${res.inkColor} (${res.inkRgb})`
  );
});

test('computeCoreAlphaBounds strips soft anti-alias halo so font size calibration has zero inflation', () => {
  // Simulate a 12px-tall solid glyph core surrounded by a 2px 0.30-alpha anti-alias halo (16px outer box)
  const w = 80;
  const h = 24;
  const sourceMask = new Float32Array(w * h);
  for (let y = 4; y < 20; y++) {
    for (let x = 8; x < 72; x++) {
      sourceMask[y * w + x] = 0.3; // soft outer anti-alias halo (16px tall!)
    }
  }
  for (let y = 6; y < 18; y++) {
    for (let x = 10; x < 70; x++) {
      sourceMask[y * w + x] = 0.95; // crisp 12px core glyph ink
    }
  }

  const core = computeCoreAlphaBounds(sourceMask, w, h, 0.5);
  assert.ok(core, 'Expected valid core bounds');
  assert.equal(core.h, 12, `Expected 12px core height without halo, got ${core.h}`);
  assert.equal(core.w, 60, `Expected 60px core width without halo, got ${core.w}`);

  // Candidate rendered at calibPx=48 has exact 3x scale (36px core height, 180px core width)
  // => true font size must recover 48 * (12 / 36) = 16.0px (NOT 48 * 16 / 36 = 21.3px!)
  const calibrated = computeCalibratedFontSizeFromCoreBounds({
    sourceCoreH: core.h,
    sourceCoreW: core.w,
    candidateCoreH: 36,
    candidateCoreW: 180,
    calibPx: 48,
  });
  assert.ok(
    Math.abs(calibrated - 16) <= 0.15,
    `Expected calibrated size 16.0px (0% halo inflation), got ${calibrated}`
  );
});

test('extractCleanInkMaskAndColors preserves dark-mode #D2D5D9 / #E3E3E3 UI text without falsely blasting it to #FFFFFF', () => {
  const w = 160;
  const h = 44;
  // Dark-mode Google Colab panel background #282A2C (40, 42, 44)
  const buf = makeRgba(w, h, 40, 42, 44);
  // 18px tall dark-mode UI text in #D2D5D9 (210, 213, 217)
  for (let i = 0; i < 6; i++) {
    paintBox(buf, w, h, 16 + i * 22, 12, 3, 18, 210, 213, 217);
  }

  const res = extractCleanInkMaskAndColors({ cropRgba: buf, cropW: w, cropH: h });
  assert.ok(res.inkRgb[0] >= 205 && res.inkRgb[0] <= 216, `Expected R~210 (not 255!), got ${res.inkRgb[0]}`);
  assert.ok(res.inkRgb[1] >= 208 && res.inkRgb[1] <= 219, `Expected G~213 (not 255!), got ${res.inkRgb[1]}`);
  assert.ok(res.inkRgb[2] >= 212 && res.inkRgb[2] <= 223, `Expected B~217 (not 255!), got ${res.inkRgb[2]}`);
  assert.notEqual(res.inkColor, '#FFFFFF');
});

test('extractCleanInkMaskAndColors detects Windows ClearType RGB/BGR subpixels accurately with zero false positives on grayscale or warm text', () => {
  const w = 140;
  const h = 40;
  // 1. Dark-mode RGB ClearType strokes (#E3E3E3 on #282A2C): cyan left edge (B > R), amber right edge (R > B)
  const rgbBuf = makeRgba(w, h, 40, 42, 44);
  for (let i = 0; i < 6; i++) {
    const gx = 16 + i * 20;
    paintBox(rgbBuf, w, h, gx - 1, 10, 1, 18, 86, 138, 178); // cyan rising edge (R - B = -92)
    paintBox(rgbBuf, w, h, gx, 10, 2, 18, 227, 227, 227);    // solid core
    paintBox(rgbBuf, w, h, gx + 2, 10, 1, 18, 182, 134, 84); // amber falling edge (R - B = +98)
  }
  const rgbRes = extractCleanInkMaskAndColors({ cropRgba: rgbBuf, cropW: w, cropH: h });
  assert.equal(rgbRes.subpixelOrder, 'rgb', `Expected rgb ClearType, got ${rgbRes.subpixelOrder}`);
  assert.ok(rgbRes.subpixelStrength >= 0.55, `Expected strong subpixelStrength, got ${rgbRes.subpixelStrength}`);

  // 2. BGR ClearType strokes (reversed fringes: amber left, cyan right)
  const bgrBuf = makeRgba(w, h, 40, 42, 44);
  for (let i = 0; i < 6; i++) {
    const gx = 16 + i * 20;
    paintBox(bgrBuf, w, h, gx - 1, 10, 1, 18, 182, 134, 84);
    paintBox(bgrBuf, w, h, gx, 10, 2, 18, 227, 227, 227);
    paintBox(bgrBuf, w, h, gx + 2, 10, 1, 18, 86, 138, 178);
  }
  const bgrRes = extractCleanInkMaskAndColors({ cropRgba: bgrBuf, cropW: w, cropH: h });
  assert.equal(bgrRes.subpixelOrder, 'bgr', `Expected bgr ClearType, got ${bgrRes.subpixelOrder}`);
  assert.ok(bgrRes.subpixelStrength >= 0.55);

  // 3. Pure grayscale anti-aliased strokes (macOS Retina / Canvas2D) => MUST be 'none'
  const grayBuf = makeRgba(w, h, 40, 42, 44);
  for (let i = 0; i < 6; i++) {
    const gx = 16 + i * 20;
    paintBox(grayBuf, w, h, gx - 1, 10, 1, 18, 132, 134, 136);
    paintBox(grayBuf, w, h, gx, 10, 2, 18, 227, 227, 227);
    paintBox(grayBuf, w, h, gx + 2, 10, 1, 18, 132, 134, 136);
  }
  const grayRes = extractCleanInkMaskAndColors({ cropRgba: grayBuf, cropW: w, cropH: h });
  assert.equal(grayRes.subpixelOrder, 'none');
  assert.equal(grayRes.subpixelStrength, 0);

  // 4. Warm-tinted non-subpixel text (uniform R > B bias on BOTH left and right edges) => MUST be 'none'
  const warmBuf = makeRgba(w, h, 40, 42, 44);
  for (let i = 0; i < 6; i++) {
    const gx = 16 + i * 20;
    paintBox(warmBuf, w, h, gx - 1, 10, 1, 18, 148, 132, 118);
    paintBox(warmBuf, w, h, gx, 10, 2, 18, 232, 220, 206);
    paintBox(warmBuf, w, h, gx + 2, 10, 1, 18, 148, 132, 118);
  }
  const warmRes = extractCleanInkMaskAndColors({ cropRgba: warmBuf, cropW: w, cropH: h });
  assert.equal(warmRes.subpixelOrder, 'none');
  assert.equal(warmRes.subpixelStrength, 0);
});

test('applySubpixelLcdAndLuminanceMatch reproduces exact ClearType RGB fringes and locks perceptual brightness', () => {
  const outW = 60;
  const outH = 24;
  const subW = outW * 3;
  const overAlpha = new Uint8Array(subW * outH);

  // Paint 4 vertical stems at 3x horizontal resolution (5 subpixels wide: [0,0,1] on x=8, [1,1,1] on x=9, [1,0,0] on x=10)
  for (let i = 0; i < 4; i++) {
    const sx0 = (8 + i * 12) * 3 + 2; // starts at B subpixel of left edge pixel!
    for (let y = 4; y < 20; y++) {
      for (let sx = sx0; sx < sx0 + 5; sx++) {
        overAlpha[y * subW + sx] = 255;
      }
    }
  }

  const bgRgb: [number, number, number] = [40, 42, 44];
  const inkRgb: [number, number, number] = [227, 227, 227];

  const rgba = applySubpixelLcdAndLuminanceMatch({
    oversampledAlpha: overAlpha,
    outW,
    outH,
    inkRgb,
    bgRgb,
    subpixelOrder: 'rgb',
    subpixelStrength: 0.9,
    targetMedianContrastRatio: 0.72,
    targetUpperContrastRatio: 0.9,
    matchSourceBrightness: true,
  });

  // Composite transparent-margin RGBA over bgRgb (just like browser <img> over screenshot)
  const comp = makeRgba(outW, outH, bgRgb[0], bgRgb[1], bgRgb[2]);
  for (let i = 0; i < outW * outH; i++) {
    const p = i * 4;
    const a = rgba[p + 3] / 255;
    comp[p] = Math.round(bgRgb[0] + (rgba[p] - bgRgb[0]) * a);
    comp[p + 1] = Math.round(bgRgb[1] + (rgba[p + 1] - bgRgb[1]) * a);
    comp[p + 2] = Math.round(bgRgb[2] + (rgba[p + 2] - bgRgb[2]) * a);
  }

  // Left edge pixel of first stem (x=8, y=10) must have cyan fringe (B > R => R - B < -15)
  const leftP = (10 * outW + 8) * 4;
  assert.ok(
    comp[leftP] - comp[leftP + 2] < -15,
    `Expected cyan left edge (R - B < -15), got R=${comp[leftP]}, B=${comp[leftP + 2]}`
  );

  // Right edge pixel of first stem (x=10, y=10) must have amber fringe (R > B => R - B > +15)
  const rightP = (10 * outW + 10) * 4;
  assert.ok(
    comp[rightP] - comp[rightP + 2] > 15,
    `Expected amber right edge (R - B > +15), got R=${comp[rightP]}, B=${comp[rightP + 2]}`
  );

  // Empty background pixel (x=2, y=10) must stay 100% transparent (alpha = 0)
  assert.equal(rgba[(10 * outW + 2) * 4 + 3], 0);

  // Re-extracting the composited ClearType glyphs MUST detect 'rgb' ClearType again!
  const reDetected = extractCleanInkMaskAndColors({ cropRgba: comp, cropW: outW, cropH: outH });
  assert.equal(reDetected.subpixelOrder, 'rgb');
  assert.ok(reDetected.subpixelStrength >= 0.45, `Expected re-detected ClearType strength >= 0.45, got ${reDetected.subpixelStrength}`);
});

test('estimateMonospaceConfidence distinguishes fixed-pitch terminal grids from proportional sans text', () => {
  // 1. Fixed-pitch terminal line: 12 chars at exact 18px cell pitch (inkW = 216, inkH = 26)
  const monoW = 216;
  const monoH = 26;
  const monoMask = new Float32Array(monoW * monoH);
  for (let c = 0; c < 12; c++) {
    const cx = c * 18 + 9;
    // Mix narrow glyphs (w=4) and wide glyphs (w=12) centered on exact 18px grid cells
    const gw = c % 3 === 0 ? 4 : 12;
    const x0 = Math.round(cx - gw / 2);
    for (let y = 3; y < 23; y++) {
      for (let x = x0; x < x0 + gw; x++) {
        monoMask[y * monoW + x] = 1;
      }
    }
  }
  const monoScore = estimateMonospaceConfidence({
    tightAlphaMask: monoMask,
    inkW: monoW,
    inkH: monoH,
    text: 'C:\\Windows\\i',
  });
  assert.ok(monoScore >= 0.72, `Expected monospace confidence >= 0.72, got ${monoScore}`);

  // 2. Proportional sans line: irregular widths & pitches (narrow i/l/t vs wide m/W/o)
  const propW = 190;
  const propH = 26;
  const propMask = new Float32Array(propW * propH);
  const propBlobs = [
    [2, 16], [19, 23], [26, 30], [34, 52], [56, 61], [65, 81],
    [85, 89], [93, 111], [115, 120], [124, 144], [148, 152], [156, 174],
  ];
  for (const [x0, x1] of propBlobs) {
    for (let y = 3; y < 23; y++) {
      for (let x = x0; x <= x1; x++) {
        propMask[y * propW + x] = 1;
      }
    }
  }
  const propScore = estimateMonospaceConfidence({
    tightAlphaMask: propMask,
    inkW: propW,
    inkH: propH,
    text: 'GilmWoiMtiWo',
  });
  assert.ok(propScore <= 0.45, `Expected proportional confidence <= 0.45, got ${propScore}`);
});

test('applySubpixelLcdAndLuminanceMatch preserves 100% solid core brightness on grayscale terminal screenshots without dimming', () => {
  const outW = 40;
  const outH = 24;
  const subW = outW * 3;
  const overAlpha = new Uint8Array(subW * outH);
  // Paint solid 2px-wide vertical stems (6 subpixels wide)
  for (let i = 0; i < 3; i++) {
    const sx0 = (6 + i * 11) * 3;
    for (let y = 4; y < 20; y++) {
      for (let sx = sx0; sx < sx0 + 6; sx++) {
        overAlpha[y * subW + sx] = 255;
      }
    }
  }

  const rgba = applySubpixelLcdAndLuminanceMatch({
    oversampledAlpha: overAlpha,
    outW,
    outH,
    inkRgb: [246, 246, 246],
    bgRgb: [12, 12, 12],
    subpixelOrder: 'none',
    subpixelStrength: 0,
    targetMedianContrastRatio: 0.55,
    targetUpperContrastRatio: 0.81,
    matchSourceBrightness: true,
  });

  // Solid stem center pixel (x=6, y=10) MUST stay 100% opaque at exact [246,246,246] (NEVER dimmed to 202!)
  const p = (10 * outW + 6) * 4;
  assert.equal(rgba[p], 246);
  assert.equal(rgba[p + 1], 246);
  assert.equal(rgba[p + 2], 246);
  assert.equal(rgba[p + 3], 255);
});

test('extractCleanInkMaskAndColors preserves colored chat sender name color and bounds next to avatar and white message below', () => {
  // Simulate a dark-mode WhatsApp group bubble (#202C33) crop containing:
  // - Left edge (x=0..8): bright red circular profile avatar (#EF4444)
  // - Inside runBoxInCrop (x=14..84, y=8..22): teal sender name (#00A884)
  // - Bottom edge (y=26..35): bright white message text (#E9EDEF) only 4px below the name!
  const W = 98;
  const H = 36;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    rgba[i * 4] = 32;
    rgba[i * 4 + 1] = 44;
    rgba[i * 4 + 2] = 51;
    rgba[i * 4 + 3] = 255;
  }

  // Paint bright red avatar sliver on left margin (x=0..7, y=4..30)
  for (let y = 4; y <= 30; y++) {
    for (let x = 0; x <= 7; x++) {
      const p = (y * W + x) * 4;
      rgba[p] = 239;
      rgba[p + 1] = 68;
      rgba[p + 2] = 68;
    }
  }

  // Paint teal sender name strokes inside runBoxInCrop (x=16..80, y=9..21)
  for (let c = 0; c < 5; c++) {
    const gx = 16 + c * 13;
    for (let y = 9; y <= 21; y++) {
      for (let x = gx; x < gx + 4; x++) {
        const p = (y * W + x) * 4;
        rgba[p] = 0;
        rgba[p + 1] = 168;
        rgba[p + 2] = 132;
      }
    }
  }

  // Paint higher-contrast white message text poking into bottom margin (y=26..35)
  for (let c = 0; c < 6; c++) {
    const gx = 15 + c * 12;
    for (let y = 26; y <= 35; y++) {
      for (let x = gx; x < gx + 5; x++) {
        const p = (y * W + x) * 4;
        rgba[p] = 233;
        rgba[p + 1] = 237;
        rgba[p + 2] = 239;
      }
    }
  }

  const res = extractCleanInkMaskAndColors({
    cropRgba: rgba,
    cropW: W,
    cropH: H,
    runBoxInCrop: { x: 14, y: 8, w: 70, h: 15 },
  });

  // Ink color MUST remain exact teal #00A884 (never hijacked to white #E9EDEF or red avatar #EF4444!)
  assert.ok(res.inkRgb[0] <= 12, `Expected teal R <= 12, got ${res.inkRgb[0]}`);
  assert.ok(Math.abs(res.inkRgb[1] - 168) <= 8, `Expected teal G ~ 168, got ${res.inkRgb[1]}`);
  assert.ok(Math.abs(res.inkRgb[2] - 132) <= 8, `Expected teal B ~ 132, got ${res.inkRgb[2]}`);

  // Tight ink bounds MUST stay strictly around the teal name (never expanding into avatar or white message!)
  assert.ok(res.inkBoundsPx.x >= 14, `Expected inkBoundsPx.x >= 14 (excluding avatar), got ${res.inkBoundsPx.x}`);
  assert.ok(
    res.inkBoundsPx.y + res.inkBoundsPx.h <= 24,
    `Expected inkBoundsPx bottom <= 24 (excluding white message), got ${res.inkBoundsPx.y + res.inkBoundsPx.h}`
  );
});

test('estimateMonospaceConfidence never forces short proportional chat names into monospace', () => {
  // 5-letter proportional name "Rahul" where R, a, h, u are similar widths and l is narrow
  const W = 72;
  const H = 18;
  const mask = new Float32Array(W * H);
  const blobs = [
    [2, 12], [15, 25], [28, 38], [41, 51], [54, 57],
  ];
  for (const [x0, x1] of blobs) {
    for (let y = 2; y < 16; y++) {
      for (let x = x0; x <= x1; x++) {
        mask[y * W + x] = 1;
      }
    }
  }
  const conf = estimateMonospaceConfidence({
    tightAlphaMask: mask,
    inkW: W,
    inkH: H,
    text: 'Rahul',
  });
  assert.equal(conf, 0, `Expected short proportional name confidence 0, got ${conf}`);
});







