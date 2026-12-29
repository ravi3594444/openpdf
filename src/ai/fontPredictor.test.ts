import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHorizontalSubpixelStrokeDelta,
  buildContinuousVariableWeightGrid,
  estimateSerifnessFromAlphaMask,
  measureAlphaMaskStrokeDensity,
  rankFontCandidatesByFeatures,
  solveSubpixelStrokeDelta,
  type PredictableFontCandidate,
} from './fontPredictor';
import { applySubpixelLcdAndLuminanceMatch } from './fontMatcher';
import { classifyLocalFontName } from './localFontDiscovery';

function buildVerticalStemsMask(params: {
  w: number;
  h: number;
  stemXs: number[];
  stemW: number;
  serifFootExtendPx: number;
}): Float32Array {
  const { w, h, stemXs, stemW, serifFootExtendPx } = params;
  const mask = new Float32Array(w * h);
  for (const sx of stemXs) {
    for (let y = 1; y < h - 1; y++) {
      const isBaselineFoot = serifFootExtendPx > 0 && y >= h - 3 && y <= h - 2;
      const x0 = Math.max(0, sx - (isBaselineFoot ? serifFootExtendPx : 0));
      const x1 = Math.min(w - 1, sx + stemW - 1 + (isBaselineFoot ? serifFootExtendPx : 0));
      for (let x = x0; x <= x1; x++) {
        mask[y * w + x] = 1.0;
      }
    }
  }
  return mask;
}

test('estimateSerifnessFromAlphaMask: two-way detects serif baseline flares and rejects clean sans stems', () => {
  const serifMask = buildVerticalStemsMask({
    w: 64,
    h: 18,
    stemXs: [6, 18, 30, 42, 54],
    stemW: 2,
    serifFootExtendPx: 2,
  });
  const sansMask = buildVerticalStemsMask({
    w: 64,
    h: 18,
    stemXs: [6, 18, 30, 42, 54],
    stemW: 2,
    serifFootExtendPx: 0,
  });

  const serifScore = estimateSerifnessFromAlphaMask({
    tightAlphaMask: serifMask,
    inkW: 64,
    inkH: 18,
    text: 'HELLO',
  });
  const sansScore = estimateSerifnessFromAlphaMask({
    tightAlphaMask: sansMask,
    inkW: 64,
    inkH: 18,
    text: 'HELLO',
  });

  assert.ok(serifScore >= 0.45, `expected serif mask to score >= 0.45, got ${serifScore}`);
  assert.ok(sansScore <= 0.15, `expected sans mask to score <= 0.15, got ${sansScore}`);

  // Short-string guard returns 0
  assert.equal(
    estimateSerifnessFromAlphaMask({
      tightAlphaMask: serifMask,
      inkW: 64,
      inkH: 18,
      text: 'Hi',
    }),
    0
  );
});

const MOCK_CATALOG: PredictableFontCandidate[] = [
  { id: 'segoe', cssFamily: '"Segoe UI Variable"', pdfFallback: 'sans', styleClass: 'sans-humanist', isSystemInstalled: true, everydayPrior: 0.94 },
  { id: 'inter', cssFamily: '"Inter"', pdfFallback: 'sans', styleClass: 'sans-ui', everydayPrior: 0.95 },
  { id: 'roboto', cssFamily: '"Roboto"', pdfFallback: 'sans', styleClass: 'sans-ui', everydayPrior: 0.92 },
  { id: 'open-sans', cssFamily: '"Open Sans"', pdfFallback: 'sans', styleClass: 'sans-humanist', everydayPrior: 0.88 },
  { id: 'oswald', cssFamily: '"Oswald"', pdfFallback: 'sans', styleClass: 'sans-condensed', everydayPrior: 0.48 },
  { id: 'georgia', cssFamily: 'Georgia', pdfFallback: 'serif', styleClass: 'serif', everydayPrior: 0.78 },
  { id: 'times', cssFamily: '"Times New Roman"', pdfFallback: 'serif', styleClass: 'serif', everydayPrior: 0.8 },
  { id: 'lora', cssFamily: '"Lora"', pdfFallback: 'serif', styleClass: 'serif', everydayPrior: 0.66 },
  { id: 'consolas', cssFamily: 'Consolas', pdfFallback: 'mono', styleClass: 'mono-terminal', isSystemInstalled: true, everydayPrior: 0.92 },
  { id: 'jetbrains', cssFamily: '"JetBrains Mono"', pdfFallback: 'mono', styleClass: 'mono-code', everydayPrior: 0.9 },
  { id: 'fira-code', cssFamily: '"Fira Code"', pdfFallback: 'mono', styleClass: 'mono-code', everydayPrior: 0.86 },
  { id: 'courier', cssFamily: '"Courier New"', pdfFallback: 'mono', styleClass: 'mono-terminal', everydayPrior: 0.78 },
];

test('rankFontCandidatesByFeatures: two-way routes mono vs proportional, serif vs sans, and respects OS + page priors', () => {
  // 1. Strong monospace -> top 3 are all mono
  const monoTop = rankFontCandidatesByFeatures({
    catalog: MOCK_CATALOG,
    fingerprint: {
      monoConf: 0.86,
      serifScore: 0.05,
      charAspectRatio: 0.58,
      strokeRatio: 0.11,
      italicSlantScore: 0,
      charCount: 20,
    },
    topK: 4,
  });
  assert.equal(monoTop.length, 4);
  assert.ok(
    monoTop.slice(0, 3).every((c) => c.pdfFallback === 'mono'),
    `expected top 3 to be mono, got ${monoTop.map((c) => c.id).join(', ')}`
  );

  // 2. Opposite path: proportional sans text demotes mono fonts out of top 4
  const sansTop = rankFontCandidatesByFeatures({
    catalog: MOCK_CATALOG,
    fingerprint: {
      monoConf: 0.12,
      serifScore: 0.04,
      charAspectRatio: 0.52,
      strokeRatio: 0.1,
      italicSlantScore: 0,
      charCount: 18,
    },
    pageDominantProportionalCss: '"Open Sans"',
    topK: 4,
  });
  assert.ok(
    sansTop.every((c) => c.pdfFallback !== 'mono'),
    `expected zero mono fonts in proportional top 4, got ${sansTop.map((c) => c.id).join(', ')}`
  );
  // Page dominant family and installed OS font should lead the shortlist
  assert.ok(
    sansTop.slice(0, 2).some((c) => c.id === 'open-sans'),
    'expected page-dominant proportional font in top 2'
  );
  assert.ok(
    sansTop.slice(0, 2).some((c) => c.id === 'segoe'),
    'expected system-installed OS font in top 2'
  );

  // 3. Serif path promotes serif candidates into top tier
  const serifTop = rankFontCandidatesByFeatures({
    catalog: MOCK_CATALOG,
    fingerprint: {
      monoConf: 0.1,
      serifScore: 0.85,
      charAspectRatio: 0.54,
      strokeRatio: 0.11,
      italicSlantScore: 0,
      charCount: 22,
    },
    topK: 4,
  });
  assert.ok(
    serifTop.some((c) => c.pdfFallback === 'serif'),
    `expected serif font in top 4 for high serifScore, got ${serifTop.map((c) => c.id).join(', ')}`
  );
});

test('buildContinuousVariableWeightGrid: generates step-25 continuous weights without duplicates and respects clamps', () => {
  const midGrid = buildContinuousVariableWeightGrid({
    coarseWeight: 500,
    minWeight: 325,
    maxWeight: 800,
    step: 25,
    radius: 100,
  });
  assert.deepEqual(midGrid, [400, 425, 450, 475, 525, 550, 575, 600]);
  assert.equal(midGrid.includes(500), false, 'must exclude already-evaluated coarse weight');

  const lowGrid = buildContinuousVariableWeightGrid({
    coarseWeight: 350,
    minWeight: 325,
    maxWeight: 800,
    step: 25,
    radius: 100,
  });
  assert.ok(lowGrid.every((w) => w >= 325), `expected all weights >= 325, got ${lowGrid.join(',')}`);
  assert.equal(lowGrid[0], 325);

  const highGrid = buildContinuousVariableWeightGrid({
    coarseWeight: 775,
    minWeight: 325,
    maxWeight: 800,
    step: 25,
    radius: 100,
  });
  assert.ok(highGrid.every((w) => w <= 800), `expected all weights <= 800, got ${highGrid.join(',')}`);
  assert.equal(highGrid[highGrid.length - 1], 800);
});

test('solveSubpixelStrokeDelta: two-way widens thicker source, thins lighter source, and honors +-7% deadband', () => {
  // Positive path: source is meaningfully thicker -> positive strokeDelta bounded <= 0.52
  const widen = solveSubpixelStrokeDelta({
    sourceFillDensity: 0.44,
    candidateFillDensity: 0.3,
    fontSizePx: 14,
  });
  assert.ok(widen > 0.1 && widen <= 0.52, `expected positive bounded widen delta, got ${widen}`);

  // Opposite path: source is meaningfully thinner -> negative strokeDelta bounded >= -0.42
  const thin = solveSubpixelStrokeDelta({
    sourceFillDensity: 0.21,
    candidateFillDensity: 0.34,
    fontSizePx: 14,
  });
  assert.ok(thin < -0.1 && thin >= -0.42, `expected negative bounded thin delta, got ${thin}`);

  // Deadband invariant: within +-7% stays exact 0
  assert.equal(
    solveSubpixelStrokeDelta({
      sourceFillDensity: 0.315,
      candidateFillDensity: 0.3,
      fontSizePx: 14,
    }),
    0
  );

  // Tiny font safety guard returns 0
  assert.equal(
    solveSubpixelStrokeDelta({
      sourceFillDensity: 0.45,
      candidateFillDensity: 0.25,
      fontSizePx: 7,
    }),
    0
  );
});

test('applyHorizontalSubpixelStrokeDelta + applySubpixelLcdAndLuminanceMatch: two-way widens/thins stems while keeping ClearType fringes & zero background', () => {
  const outW = 16;
  const outH = 12;
  const subW = outW * 3;
  const oversampled = new Uint8Array(subW * outH);

  // Draw a clean vertical 6-subpixel (2px) stem centered at subpixel x=21..26
  for (let y = 2; y < 10; y++) {
    for (let s = 21; s <= 26; s++) {
      oversampled[y * subW + s] = 255;
    }
  }

  // Zero-copy passthrough when strokeDelta === 0
  assert.equal(applyHorizontalSubpixelStrokeDelta(oversampled, subW, outH, 0), oversampled);

  const widened = applyHorizontalSubpixelStrokeDelta(oversampled, subW, outH, 0.45);
  const thinned = applyHorizontalSubpixelStrokeDelta(oversampled, subW, outH, -0.4);

  const sumArr = (arr: Uint8Array) => arr.reduce((acc, v) => acc + v, 0);
  const baseSum = sumArr(oversampled);
  assert.ok(sumArr(widened) > baseSum, 'positive strokeDelta must widen stem alpha mass');
  assert.ok(sumArr(thinned) < baseSum, 'negative strokeDelta must thin stem alpha mass');
  // Pure background far from stem stays strictly 0
  assert.equal(widened[0], 0);
  assert.equal(thinned[0], 0);

  // End-to-end integration inside applySubpixelLcdAndLuminanceMatch
  const baseRgba = applySubpixelLcdAndLuminanceMatch({
    oversampledAlpha: oversampled,
    outW,
    outH,
    inkRgb: [20, 20, 20],
    bgRgb: [255, 255, 255],
    subpixelOrder: 'rgb',
    subpixelStrength: 0.8,
    strokeDelta: 0,
  });
  const widenRgba = applySubpixelLcdAndLuminanceMatch({
    oversampledAlpha: oversampled,
    outW,
    outH,
    inkRgb: [20, 20, 20],
    bgRgb: [255, 255, 255],
    subpixelOrder: 'rgb',
    subpixelStrength: 0.8,
    strokeDelta: 0.45,
  });
  const thinRgba = applySubpixelLcdAndLuminanceMatch({
    oversampledAlpha: oversampled,
    outW,
    outH,
    inkRgb: [20, 20, 20],
    bgRgb: [255, 255, 255],
    subpixelOrder: 'rgb',
    subpixelStrength: 0.8,
    strokeDelta: -0.4,
  });

  const alphaMass = (rgba: Uint8ClampedArray) => {
    let s = 0;
    for (let i = 3; i < rgba.length; i += 4) s += rgba[i];
    return s;
  };
  assert.ok(
    alphaMass(widenRgba) > alphaMass(baseRgba),
    'compositor must render heavier alpha mass for positive strokeDelta'
  );
  assert.ok(
    alphaMass(thinRgba) < alphaMass(baseRgba),
    'compositor must render lighter alpha mass for negative strokeDelta'
  );

  // Verify ClearType RGB subpixel fringes remain intact on widened edge pixel
  let foundChromaticFringe = false;
  for (let i = 0; i < widenRgba.length; i += 4) {
    if (widenRgba[i + 3] > 20 && Math.abs(widenRgba[i] - widenRgba[i + 2]) >= 12) {
      foundChromaticFringe = true;
      break;
    }
  }
  assert.ok(foundChromaticFringe, 'expected ClearType RGB subpixel fringe to survive strokeDelta calibration');
});

test('measureAlphaMaskStrokeDensity and classifyLocalFontName: accurate density & family classification', () => {
  const mask = new Float32Array(20);
  mask.fill(0.8, 0, 10);
  const density = measureAlphaMaskStrokeDensity(mask, 5, 4);
  assert.ok(Math.abs(density.fillDensity - 0.4) < 1e-5);
  assert.ok(Math.abs(density.meanActiveAlpha - 0.8) < 1e-5);

  // Empty mask returns zeros
  const empty = measureAlphaMaskStrokeDensity(new Float32Array(20), 5, 4);
  assert.equal(empty.fillDensity, 0);

  // Family classifier two-way check
  assert.equal(classifyLocalFontName('Cascadia Mono').pdfFallback, 'mono');
  assert.equal(classifyLocalFontName('Menlo').styleClass, 'mono-terminal');
  assert.equal(classifyLocalFontName('Georgia').pdfFallback, 'serif');
  assert.equal(classifyLocalFontName('Segoe UI Variable').styleClass, 'sans-humanist');
  assert.equal(classifyLocalFontName('Avenir Next').styleClass, 'sans-geometric');
  assert.equal(classifyLocalFontName('Arial Narrow').styleClass, 'sans-condensed');
  assert.equal(classifyLocalFontName('SF Pro Text').styleClass, 'sans-ui');
});

test('everydayFontIndex + detectTextScript + script-aware routing: two-way Hindi/Arabic/CJK vs Latin coverage', async () => {
  const {
    EVERYDAY_FONT_INDEX,
    buildGoogleFontsCss2Url,
    detectTextScript,
    isRtlText,
  } = await import('./everydayFontIndex');

  // 1. Catalog integrity: 120+ unique fonts covering global scripts
  assert.ok(
    EVERYDAY_FONT_INDEX.length >= 120,
    `expected >= 120 everyday & multilingual fonts, got ${EVERYDAY_FONT_INDEX.length}`
  );
  const ids = new Set(EVERYDAY_FONT_INDEX.map((f) => f.id));
  assert.equal(ids.size, EVERYDAY_FONT_INDEX.length, 'all font IDs must be unique');

  // 2. Two-way Unicode script detection
  assert.equal(detectTextScript('नमस्ते भारत 2025'), 'devanagari');
  assert.equal(detectTextScript('مرحبا بالعالم'), 'arabic');
  assert.equal(detectTextScript('日本語テスト'), 'cjk');
  assert.equal(detectTextScript('வணக்கம்'), 'tamil');
  assert.equal(detectTextScript('Привет мир'), 'cyrillic');
  assert.equal(detectTextScript('Account Settings 2025'), 'latin');
  assert.equal(isRtlText('مرحبا 2025'), true);
  assert.equal(isRtlText('नमस्ते भारत'), false);

  // 3. Script-aware Stage-1 routing (positive & opposite paths!)
  const hindiShortlist = rankFontCandidatesByFeatures({
    catalog: EVERYDAY_FONT_INDEX,
    fingerprint: {
      monoConf: 0,
      serifScore: 0.1,
      charAspectRatio: 0.55,
      strokeRatio: 0.11,
      italicSlantScore: 0,
      charCount: 12,
      detectedScript: 'devanagari',
    },
    topK: 8,
  });
  assert.ok(hindiShortlist.length >= 6, 'must return Devanagari font candidates');
  assert.ok(
    hindiShortlist.every((f) => f.scripts?.includes('devanagari')),
    `every candidate for Hindi must support devanagari, got ${hindiShortlist.map((f) => f.id).join(', ')}`
  );
  assert.equal(hindiShortlist[0].id, 'noto-sans-devanagari');

  const arabicShortlist = rankFontCandidatesByFeatures({
    catalog: EVERYDAY_FONT_INDEX,
    fingerprint: {
      monoConf: 0,
      serifScore: 0.1,
      charAspectRatio: 0.55,
      strokeRatio: 0.11,
      italicSlantScore: 0,
      charCount: 12,
      detectedScript: 'arabic',
    },
    topK: 6,
  });
  assert.ok(arabicShortlist.every((f) => f.scripts?.includes('arabic')));

  // Opposite path: Latin shortlist MUST NOT include Devanagari-only or Arabic-only fonts!
  const latinShortlist = rankFontCandidatesByFeatures({
    catalog: EVERYDAY_FONT_INDEX,
    fingerprint: {
      monoConf: 0.1,
      serifScore: 0.05,
      charAspectRatio: 0.52,
      strokeRatio: 0.1,
      italicSlantScore: 0,
      charCount: 20,
      detectedScript: 'latin',
    },
    topK: 16,
  });
  assert.ok(
    latinShortlist.every((f) => f.scripts?.includes('latin')),
    `Latin shortlist must exclude non-Latin-only fonts, got ${latinShortlist.map((f) => f.id).join(', ')}`
  );

  // 4. Lazy on-demand Google Fonts CSS2 URL builder skips preloaded/OS/already-loaded fonts
  const devFont = EVERYDAY_FONT_INDEX.find((f) => f.id === 'noto-sans-devanagari')!;
  const interPreloaded = EVERYDAY_FONT_INDEX.find((f) => f.id === 'inter')!;
  const url = buildGoogleFontsCss2Url([devFont, interPreloaded]);
  assert.ok(url?.includes('Noto+Sans+Devanagari'), 'must include un-loaded Devanagari font');
  assert.equal(url?.includes('Inter'), false, 'must NOT re-request already preloaded Inter');
  assert.equal(
    buildGoogleFontsCss2Url([devFont], new Set(['noto-sans-devanagari'])),
    null,
    'must return null when all requested fonts were already injected'
  );
});

