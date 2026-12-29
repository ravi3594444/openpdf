import {
  computeCalibratedFontSizeFromCoreBounds,
  computeCoreAlphaBounds,
  computeHorizontalWidthCalibration,
  estimateMonospaceConfidence,
  resampleAlphaMask,
  scoreFontTemplateMatch,
  type CleanInkExtraction,
} from './fontMatcher';
import {
  buildContinuousVariableWeightGrid,
  estimateSerifnessFromAlphaMask,
  measureAlphaMaskStrokeDensity,
  rankFontCandidatesByFeatures,
  solveSubpixelStrokeDelta,
  type FontStyleClass,
} from './fontPredictor';
import {
  EVERYDAY_FONT_INDEX,
  detectTextScript,
  ensureFontsLoadedOnDemand,
  isRtlText,
  type EverydayFontEntry,
  type TextScript,
} from './everydayFontIndex';
import {
  detectInstalledOsFonts,
  getUnlockedDesktopFonts,
} from './localFontDiscovery';

export interface FontCatalogEntry {
  id: string;
  label: string;
  cssFamily: string;
  googleFamilySpec?: string;
  primaryFontName?: string;
  pdfFallback: 'sans' | 'serif' | 'mono';
  styleClass: FontStyleClass;
  scripts?: TextScript[];
  weights: number[];
  isVariable: boolean;
  hasItalic: boolean;
  /** Everyday real-world screenshot prevalence prior [0..1] */
  everydayPrior: number;
  preloaded?: boolean;
  isSystemInstalled?: boolean;
}

export interface MatchedFontOption {
  label: string;
  cssFamily: string;
  pdfFallback: 'sans' | 'serif' | 'mono';
  weight: number;
  style: 'normal' | 'italic';
  score: number;
}

export interface VisualFontMatchResult {
  best: MatchedFontOption;
  topMatches: MatchedFontOption[];
  /** Exact calibrated font size in canvas pixels using actualBoundingBoxAscent + Descent */
  exactFontSizePx: number;
  /** Exact alphabetic baseline offset below tight ink top in canvas pixels */
  baselineOffsetBelowInkTopPx: number;
  /** Fine-tuned optical letter-spacing in em to match original line width */
  letterSpacingEm: number;
  /** Horizontal glyph scale ratio (e.g. wide terminal/monospace or condensed UI fonts) */
  fontScaleX: number;
  /** Continuous sub-pixel horizontal stroke calibration delta in [-0.42, +0.52] */
  strokeDelta: number;
}

/**
 * Full 130+ everyday & multilingual font index (core 25 preloaded in index.html;
 * remaining 105+ everyday UI, SaaS, display, editorial, monospace, and global script
 * fonts load lazily on demand with zero startup bloat).
 */
export const MATCHER_FONT_CATALOG: FontCatalogEntry[] = EVERYDAY_FONT_INDEX;

/**
 * Merges zero-permission detected OS fonts + optional Chrome Local Font Access desktop fonts
 * ahead of the 130+ global everyday font index (deduplicated by cssFamily).
 */
export function getActiveMatcherFontCatalog(): FontCatalogEntry[] {
  const seen = new Set<string>();
  const merged: FontCatalogEntry[] = [];

  for (const osFont of detectInstalledOsFonts()) {
    if (seen.has(osFont.cssFamily)) continue;
    seen.add(osFont.cssFamily);
    merged.push({
      id: osFont.id,
      label: osFont.label,
      cssFamily: osFont.cssFamily,
      pdfFallback: osFont.pdfFallback,
      styleClass: osFont.styleClass,
      scripts: ['latin', 'cyrillic', 'greek'],
      weights: osFont.weights,
      isVariable: osFont.isVariable,
      hasItalic: osFont.hasItalic,
      everydayPrior: 0.94,
      isSystemInstalled: true,
    });
  }

  for (const localFont of getUnlockedDesktopFonts()) {
    if (seen.has(localFont.cssFamily)) continue;
    seen.add(localFont.cssFamily);
    merged.push({
      id: localFont.id,
      label: localFont.label,
      cssFamily: localFont.cssFamily,
      pdfFallback: localFont.pdfFallback,
      styleClass: localFont.styleClass,
      scripts: ['latin'],
      weights: localFont.weights,
      isVariable: localFont.isVariable,
      hasItalic: localFont.hasItalic,
      everydayPrior: 0.88,
      isSystemInstalled: true,
    });
  }

  for (const entry of MATCHER_FONT_CATALOG) {
    if (seen.has(entry.cssFamily)) continue;
    seen.add(entry.cssFamily);
    merged.push(entry);
  }

  return merged;
}

/**
 * Lazily downloads ONLY the top predicted on-demand fonts for a specific OCR line's Unicode script
 * right before Stage-2 Render-and-Compare (cached permanently in browser HTTP/font cache).
 */
export async function preloadPredictedFontsForText(
  text: string,
  timeoutMs = 1500
): Promise<number> {
  const clean = text.trim();
  if (!clean) return 0;
  const script = detectTextScript(clean);

  // For non-Latin scripts (Devanagari/Hindi, Arabic, CJK, Tamil, Telugu, Bengali, Thai, etc.),
  // fetch the top script-capable variable/everyday fonts immediately so Stage-2 matches real glyphs!
  let candidates: EverydayFontEntry[];
  if (script !== 'latin') {
    candidates = EVERYDAY_FONT_INDEX.filter((e) => e.scripts.includes(script))
      .sort((a, b) => b.everydayPrior - a.everydayPrior)
      .slice(0, 8);
  } else {
    // For Latin, core everyday fonts are already preloaded in index.html; warm the top 6
    // high-prevalence modern on-demand SaaS/editorial fonts non-blockingly on first Latin edit.
    candidates = EVERYDAY_FONT_INDEX.filter(
      (e) => !e.preloaded && e.googleFamilySpec && e.scripts.includes('latin')
    )
      .sort((a, b) => b.everydayPrior - a.everydayPrior)
      .slice(0, 6);
  }

  return ensureFontsLoadedOnDemand(candidates, clean, timeoutMs);
}

/**
 * Background pre-warmer called right after Local OCR completes on a page: inspects detected scripts
 * across all lines on the page and begins loading ONLY the required script font packs immediately.
 */
export function preloadFontsForDetectedRuns(runs: ReadonlyArray<{ text: string }>): void {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const sampleByScript = new Map<TextScript, string>();
  for (const r of runs) {
    const t = r.text.trim();
    if (!t) continue;
    const sc = detectTextScript(t);
    if (!sampleByScript.has(sc)) {
      sampleByScript.set(sc, t.slice(0, 32));
    }
  }
  for (const [script, sample] of sampleByScript.entries()) {
    if (script === 'latin') continue;
    const candidates = EVERYDAY_FONT_INDEX.filter((e) => e.scripts.includes(script))
      .sort((a, b) => b.everydayPrior - a.everydayPrior)
      .slice(0, 6);
    void ensureFontsLoadedOnDemand(candidates, sample, 2500);
  }
}

function formatWeightSuffix(weight: number): string {
  if (weight % 100 !== 0) return ` ${weight}`;
  if (weight >= 800) return ' ExtraBold';
  if (weight >= 700) return ' Bold';
  if (weight >= 600) return ' SemiBold';
  if (weight === 500) return ' Medium';
  if (weight <= 300) return ' Light';
  return '';
}

let fontsPreloadStarted = false;

/**
 * Triggers non-blocking browser font loading for our curated variable matcher pack so
 * WOFF2 variable glyphs are warm in RAM before the user clicks any OCR line.
 */
export function warmMatcherFontsInBackground(): void {
  if (fontsPreloadStarted || typeof document === 'undefined' || !('fonts' in document)) return;
  fontsPreloadStarted = true;
  const specs = [
    '400 24px "Inter"',
    '600 24px "Inter"',
    '400 24px "Roboto"',
    '700 24px "Roboto"',
    '400 24px "Open Sans"',
    '600 24px "Open Sans"',
    '400 24px "Source Sans 3"',
    '400 24px "Noto Sans"',
    '400 24px "IBM Plex Sans"',
    '600 24px "IBM Plex Sans"',
    '400 24px "DM Sans"',
    '400 24px "Plus Jakarta Sans"',
    '400 24px "Manrope"',
    '400 24px "Nunito Sans"',
    '400 24px "Poppins"',
    '600 24px "Poppins"',
    '400 24px "Work Sans"',
    '400 24px "Lato"',
    '700 24px "Lato"',
    '600 24px "Montserrat"',
    '600 24px "Oswald"',
    '400 24px "Merriweather"',
    '700 24px "Merriweather"',
    '400 24px "Playfair Display"',
    '400 24px "Lora"',
    '400 24px "JetBrains Mono"',
    '400 24px "Fira Code"',
    '400 24px "Source Code Pro"',
    '400 24px "Roboto Mono"',
    '400 24px "IBM Plex Mono"',
    '700 24px "IBM Plex Mono"',
  ];
  for (const spec of specs) {
    void document.fonts.load(spec).catch(() => {});
  }
}

function renderCandidateAlphaMask(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  text: string,
  fontDecl: string
): { mask: Float32Array; w: number; h: number } | null {
  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.font = fontDecl;
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'alphabetic';
  if ('direction' in ctx) {
    ctx.direction = isRtlText(text) ? 'rtl' : 'ltr';
  }

  const baselineY = Math.round(canvasH * 0.72);
  ctx.fillText(text, isRtlText(text) ? canvasW - 16 : 12, baselineY);

  const img = ctx.getImageData(0, 0, canvasW, canvasH).data;
  let minX = canvasW;
  let maxX = -1;
  let minY = canvasH;
  let maxY = -1;

  for (let y = 0; y < canvasH; y++) {
    const row = y * canvasW;
    for (let x = 0; x < canvasW; x++) {
      if (img[(row + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) return null;
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const mask = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const srcRow = (minY + y) * canvasW;
    const dstRow = y * w;
    for (let x = 0; x < w; x++) {
      mask[dstRow + x] = img[(srcRow + minX + x) * 4 + 3] / 255;
    }
  }
  return { mask, w, h };
}

/**
 * Performs 2-stage local font prediction + WhatTheFont Render-and-Compare pixel matching
 * + continuous step-25 variable-weight refinement + sub-pixel stroke calibration (< 22 ms,
 * 100% client-side, zero cloud calls).
 */
export interface PageFontPrior {
  dominantProportionalCssFamily?: string | null;
  dominantMonoCssFamily?: string | null;
  globalProportionalScaleX?: number | null;
}

function getScriptDefaultFont(script: TextScript): { label: string; cssFamily: string } {
  switch (script) {
    case 'devanagari':
      return { label: 'Noto Sans Devanagari', cssFamily: '"Noto Sans Devanagari", system-ui, sans-serif' };
    case 'arabic':
      return { label: 'Noto Sans Arabic', cssFamily: '"Noto Sans Arabic", system-ui, sans-serif' };
    case 'cjk':
      return { label: 'Noto Sans SC', cssFamily: '"Noto Sans SC", system-ui, sans-serif' };
    case 'tamil':
      return { label: 'Noto Sans Tamil', cssFamily: '"Noto Sans Tamil", system-ui, sans-serif' };
    case 'telugu':
      return { label: 'Noto Sans Telugu', cssFamily: '"Noto Sans Telugu", system-ui, sans-serif' };
    case 'bengali':
      return { label: 'Noto Sans Bengali', cssFamily: '"Noto Sans Bengali", system-ui, sans-serif' };
    case 'thai':
      return { label: 'Noto Sans Thai', cssFamily: '"Noto Sans Thai", system-ui, sans-serif' };
    default:
      return { label: 'Arial / Helvetica', cssFamily: 'Arial, Helvetica, "Liberation Sans", sans-serif' };
  }
}

export function matchFontByRenderAndCompare(params: {
  text: string;
  extraction: CleanInkExtraction;
  pageFontPrior?: PageFontPrior;
}): VisualFontMatchResult {
  const { text, extraction, pageFontPrior } = params;
  // NEVER truncate sampleText shorter than the cropped targetMask! Truncating to 36 chars on
  // 45-70 char body lines made targetMask 25-50% wider than the candidate, falsely rewarding wide Bold fonts!
  const sampleText = text.trim().slice(0, 110);
  const { inkBoundsPx, tightAlphaMask, strokeRatio, italicSlantScore } = extraction;
  const detectedScript = detectTextScript(sampleText);
  const scriptFallback = getScriptDefaultFont(detectedScript);

  const defaultWinner: MatchedFontOption = {
    label: scriptFallback.label,
    cssFamily: scriptFallback.cssFamily,
    pdfFallback: 'sans',
    weight: strokeRatio >= 0.14 ? 700 : 400,
    style: italicSlantScore >= 0.08 ? 'italic' : 'normal',
    score: 0.5,
  };

  if (
    typeof document === 'undefined' ||
    sampleText.length < 2 ||
    inkBoundsPx.w < 8 ||
    inkBoundsPx.h < 6
  ) {
    return {
      best: defaultWinner,
      topMatches: [defaultWinner],
      exactFontSizePx: Math.max(10, inkBoundsPx.h * 1.25),
      baselineOffsetBelowInkTopPx: inkBoundsPx.h * 0.85,
      letterSpacingEm: 0,
      fontScaleX: 1,
      strokeDelta: 0,
    };
  }

  // Match at the ACTUAL source pixel height so anti-aliasing & stroke thickness-to-height
  // ratios match 1:1 on both small 12px UI body text (never misclassifying Regular 400 as Bold!)
  // and large 48px bold display headlines!
  const targetH = Math.max(12, Math.min(28, Math.round(inkBoundsPx.h)));
  const targetAspect = inkBoundsPx.w / Math.max(1, inkBoundsPx.h);
  const targetW = Math.max(12, Math.min(520, Math.round(targetH * targetAspect)));
  const targetMask = resampleAlphaMask(
    tightAlphaMask,
    inkBoundsPx.w,
    inkBoundsPx.h,
    targetW,
    targetH
  );

  // Render candidate fonts at the true native (pre-upscale) source font height so stroke-to-height
  // ratios match 1:1 even on 2-3x zoomed/upscaled terminal screenshots!
  const nativeInkH = inkBoundsPx.h / Math.max(1, extraction.effectiveUpscaleFactor || 1);
  const probePx = Math.max(11, Math.min(46, Math.round(nativeInkH * 1.32)));
  const scratchW = Math.max(240, Math.min(2600, Math.round(sampleText.length * probePx * 1.15 + 64)));
  const scratchH = Math.max(40, Math.round(probePx * 2.1));
  const scratchCanvas = document.createElement('canvas');
  scratchCanvas.width = scratchW;
  scratchCanvas.height = scratchH;
  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    scratchCanvas.width = 0;
    scratchCanvas.height = 0;
    return {
      best: defaultWinner,
      topMatches: [defaultWinner],
      exactFontSizePx: Math.max(10, inkBoundsPx.h * 1.25),
      baselineOffsetBelowInkTopPx: inkBoundsPx.h * 0.85,
      letterSpacingEm: 0,
      fontScaleX: 1,
      strokeDelta: 0,
    };
  }

  const testStyles: Array<'normal' | 'italic'> =
    italicSlantScore >= 0.055 ? ['normal', 'italic'] : ['normal'];

  const monoConf =
    detectedScript === 'latin'
      ? estimateMonospaceConfidence({
          tightAlphaMask,
          inkW: inkBoundsPx.w,
          inkH: inkBoundsPx.h,
          text: sampleText,
        })
      : 0;

  const serifScore = estimateSerifnessFromAlphaMask({
    tightAlphaMask,
    inkW: inkBoundsPx.w,
    inkH: inkBoundsPx.h,
    text: sampleText,
  });
  const charAspectRatio = (inkBoundsPx.w / Math.max(1, sampleText.length)) / Math.max(1, inkBoundsPx.h);

  // Stage 1: Fast Script-Aware 6D Typographic Feature Predictor narrows 130+ global + OS fonts
  // to the top 16 highest-probability families in <0.5ms!
  const activeCatalog = getActiveMatcherFontCatalog();
  const shortlistedCatalog = rankFontCandidatesByFeatures({
    catalog: activeCatalog,
    fingerprint: {
      monoConf,
      serifScore,
      charAspectRatio,
      strokeRatio,
      italicSlantScore,
      charCount: sampleText.length,
      detectedScript,
    },
    pageDominantProportionalCss:
      detectedScript === 'latin' ? pageFontPrior?.dominantProportionalCssFamily : null,
    pageDominantMonoCss:
      detectedScript === 'latin' ? pageFontPrior?.dominantMonoCssFamily : null,
    topK: 16,
  });

  const entryByCss = new Map<string, FontCatalogEntry>();
  for (const entry of shortlistedCatalog) {
    entryByCss.set(entry.cssFamily, entry);
  }

  interface ScoredWithMask {
    option: MatchedFontOption;
    rendered: { mask: Float32Array; w: number; h: number };
  }

  const evaluateCandidate = (
    entry: FontCatalogEntry,
    style: 'normal' | 'italic',
    weight: number
  ): ScoredWithMask | null => {
    const fontDecl = `${style === 'italic' ? 'italic ' : ''}${weight} ${probePx}px ${entry.cssFamily}`;
    const rendered = renderCandidateAlphaMask(ctx, scratchW, scratchH, sampleText, fontDecl);
    if (!rendered) return null;

    const templateScore = scoreFontTemplateMatch({
      targetMask,
      targetW,
      targetH,
      targetOriginalAspect: targetAspect,
      candidateMask: rendered.mask,
      candW: rendered.w,
      candH: rendered.h,
    });

    let adjustedScore = templateScore.score;
    if (monoConf >= 0.62) {
      if (entry.pdfFallback === 'mono') {
        adjustedScore = Math.min(1, adjustedScore + 0.09 * monoConf);
      } else if (monoConf >= 0.72) {
        adjustedScore = Math.max(0, adjustedScore - 0.045);
      }
    } else {
      // Two-way monospace guard: when a >=7-char line directly measures variable-width proportional
      // glyph rhythm (low monoConf), prevent monospace fonts from stealing wide/stretched proportional text!
      if (sampleText.length >= 7 && entry.pdfFallback === 'mono') {
        if (monoConf < 0.32) {
          adjustedScore = Math.max(0, adjustedScore - 0.085);
        } else if (monoConf < 0.45) {
          adjustedScore = Math.max(0, adjustedScore - 0.045);
        }
      }
      if (sampleText.length <= 12 && inkBoundsPx.h <= 24) {
        if (entry.id === 'oswald' || entry.id === 'playfair') {
          adjustedScore = Math.max(0, adjustedScore - 0.03);
        } else if (entry.pdfFallback === 'mono' && monoConf < 0.35 && sampleText.length < 7) {
          adjustedScore = Math.max(0, adjustedScore - 0.025);
        }
      }
    }

    // Page-level typography coherence prior (subtle so a genuine serif heading on a sans dashboard
    // always preserves its true serif face rather than being overridden into sans-serif!)
    if (pageFontPrior) {
      if (
        monoConf >= 0.62 &&
        entry.pdfFallback === 'mono' &&
        pageFontPrior.dominantMonoCssFamily &&
        entry.cssFamily === pageFontPrior.dominantMonoCssFamily
      ) {
        adjustedScore = Math.min(1, adjustedScore + 0.032);
      } else if (
        monoConf < 0.52 &&
        entry.pdfFallback !== 'mono' &&
        pageFontPrior.dominantProportionalCssFamily &&
        entry.cssFamily === pageFontPrior.dominantProportionalCssFamily &&
        !(entry.pdfFallback === 'sans' && serifScore >= 0.25)
      ) {
        adjustedScore = Math.min(1, adjustedScore + 0.02);
      }
    }

    return {
      option: {
        label: `${entry.label}${formatWeightSuffix(weight)}${style === 'italic' ? ' Italic' : ''}`,
        cssFamily: entry.cssFamily,
        pdfFallback: entry.pdfFallback,
        weight,
        style,
        score: adjustedScore,
      },
      rendered,
    };
  };

  // Stage 2A: Coarse Render-and-Compare pass across the 16 predicted families
  const scored: ScoredWithMask[] = [];

  for (const entry of shortlistedCatalog) {
    const coarseWeights = entry.isVariable
      ? entry.weights.filter((w) => w === 400 || w === 600 || w === 700)
      : entry.weights;
    const candidateWeights =
      inkBoundsPx.h >= 28
        ? coarseWeights.filter((w) => {
            if (strokeRatio >= 0.175) return w >= 600;
            if (strokeRatio <= 0.085) return w <= 500;
            return true;
          })
        : coarseWeights.filter((w) => w >= 400 && w <= 700);
    const weightsToRun =
      candidateWeights.length > 0
        ? candidateWeights
        : coarseWeights.length > 0
          ? coarseWeights
          : entry.weights;

    for (const style of testStyles) {
      if (style === 'italic' && !entry.hasItalic) continue;
      for (const weight of weightsToRun) {
        const res = evaluateCandidate(entry, style, weight);
        if (res) scored.push(res);
      }
    }
  }

  scored.sort((a, b) => b.option.score - a.option.score);

  // Stage 2B: Continuous Variable Weight Refinement (step = 25) around top 3 variable winners
  // Eliminates harsh 400 -> 600 -> 700 weight jumps by discovering exact intermediate weights
  // such as 425, 450, 475, 525, 550, 575, 625!
  const refinedFamilies = new Set<string>();
  const coarseTopSnapshot = scored.slice(0, 12);
  for (const cand of coarseTopSnapshot) {
    if (refinedFamilies.size >= 3) break;
    const entry = entryByCss.get(cand.option.cssFamily);
    if (!entry || !entry.isVariable) continue;
    if (refinedFamilies.has(entry.cssFamily)) continue;
    refinedFamilies.add(entry.cssFamily);

    const fineWeights = buildContinuousVariableWeightGrid({
      coarseWeight: cand.option.weight,
      minWeight: 325,
      maxWeight: 800,
      step: 25,
      radius: 100,
    });
    for (const fineW of fineWeights) {
      const fineRes = evaluateCandidate(entry, cand.option.style, fineW);
      if (fineRes) scored.push(fineRes);
    }
  }

  scored.sort((a, b) => b.option.score - a.option.score);
  const bestItem = scored[0] ?? null;
  const best = bestItem?.option ?? defaultWinner;

  // Deduplicate top 5 distinct font families for 1-click user switching
  const seenFamilies = new Set<string>();
  const topMatches: MatchedFontOption[] = [];
  for (const item of scored) {
    if (seenFamilies.has(item.option.cssFamily)) continue;
    seenFamilies.add(item.option.cssFamily);
    topMatches.push(item.option);
    if (topMatches.length >= 5) break;
  }

  // Exact font size, alphabetic baseline, and optical letter-spacing via APPLES-TO-APPLES
  // 50%-alpha core glyph bounds (prevents 1-2px anti-alias halo from inflating small UI fonts by +20-35%!)
  const calibPx = 48;
  const fullText = text.trim();
  const calibFontDecl = `${best.style === 'italic' ? 'italic ' : ''}${best.weight} ${calibPx}px ${best.cssFamily}`;
  ctx.font = calibFontDecl;
  const metrics = ctx.measureText(fullText);

  const sourceCore = computeCoreAlphaBounds(
    tightAlphaMask,
    inkBoundsPx.w,
    inkBoundsPx.h,
    0.5
  );

  // Measure candidate's exact 50%-alpha core height & width on the same canvas rasterizer
  const candCalibW = Math.max(240, Math.min(2600, Math.round(metrics.width + 48)));
  const candCalibH = Math.max(72, Math.round(calibPx * 2.0));
  let candidateCoreH =
    typeof metrics.actualBoundingBoxAscent === 'number' &&
    typeof metrics.actualBoundingBoxDescent === 'number' &&
    metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent > 4
      ? metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent
      : calibPx * 0.72;
  let candidateCoreW =
    typeof metrics.actualBoundingBoxLeft === 'number' &&
    typeof metrics.actualBoundingBoxRight === 'number' &&
    metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight > 4
      ? metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight
      : metrics.width;
  let candidateBaselineBelowCoreTop =
    typeof metrics.actualBoundingBoxAscent === 'number' && metrics.actualBoundingBoxAscent > 2
      ? metrics.actualBoundingBoxAscent
      : candidateCoreH * 0.82;

  if (candCalibW <= 2600 && candCalibH <= 200) {
    scratchCanvas.width = candCalibW;
    scratchCanvas.height = candCalibH;
    const cctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
    if (cctx) {
      const renderedCalib = renderCandidateAlphaMask(
        cctx,
        candCalibW,
        candCalibH,
        fullText.slice(0, 110),
        calibFontDecl
      );
      if (renderedCalib && renderedCalib.h >= 6 && renderedCalib.w >= 6) {
        const candCore = computeCoreAlphaBounds(
          renderedCalib.mask,
          renderedCalib.w,
          renderedCalib.h,
          0.5
        );
        if (candCore.h >= 6 && candCore.w >= 6) {
          candidateCoreH = candCore.h;
          candidateCoreW = candCore.w;
        }
      }
    }
  }

  const exactFontSizePx = computeCalibratedFontSizeFromCoreBounds({
    sourceCoreH: sourceCore.h,
    sourceCoreW: sourceCore.w,
    candidateCoreH,
    candidateCoreW,
    calibPx,
  });

  // Stage 3: Solve continuous horizontal sub-pixel stroke calibration delta on apples-to-apples
  // targetMask vs winning candidate mask so even fixed-weight fonts match exact stem thickness!
  let strokeDelta = 0;
  if (bestItem) {
    const srcDensity = measureAlphaMaskStrokeDensity(targetMask, targetW, targetH);
    const candResampled = resampleAlphaMask(
      bestItem.rendered.mask,
      bestItem.rendered.w,
      bestItem.rendered.h,
      targetW,
      targetH
    );
    const candDensity = measureAlphaMaskStrokeDensity(candResampled, targetW, targetH);
    strokeDelta = solveSubpixelStrokeDelta({
      sourceFillDensity: srcDensity.fillDensity,
      candidateFillDensity: candDensity.fillDensity,
      fontSizePx: exactFontSizePx,
    });
  }

  // Compute exact baseline offset below top of tight ink box (accounting for sourceCore.minY top halo)
  const ascentRatio = Math.max(0.68, Math.min(0.96, candidateBaselineBelowCoreTop / Math.max(4, candidateCoreH)));
  const baselineOffsetBelowInkTopPx = sourceCore.minY + sourceCore.h * ascentRatio;

  // Separate horizontal glyph width scaling (fontScaleX) from tracking (letterSpacingEm)
  const predictedW = Math.max(4, (candidateCoreW / calibPx) * exactFontSizePx);
  let { fontScaleX, letterSpacingEm } = computeHorizontalWidthCalibration({
    sourceCoreW: sourceCore.w,
    predictedW,
    text: fullText,
    exactFontSizePx,
    isMono: best.pdfFallback === 'mono',
  });

  // For ultra-short proportional labels (< 5 chars) on a globally stretched screenshot, inherit
  // the screenshot's proven global stretch factor when per-line width calibration skipped scaling.
  if (
    best.pdfFallback !== 'mono' &&
    fullText.length < 5 &&
    fontScaleX === 1 &&
    pageFontPrior?.globalProportionalScaleX &&
    Math.abs(pageFontPrior.globalProportionalScaleX - 1) >= 0.075
  ) {
    fontScaleX = pageFontPrior.globalProportionalScaleX;
  }

  // Zero scratch canvas immediately for zero-trace memory hygiene
  ctx.clearRect(0, 0, scratchCanvas.width, scratchCanvas.height);
  scratchCanvas.width = 0;
  scratchCanvas.height = 0;

  return {
    best,
    topMatches,
    exactFontSizePx: Math.max(6, exactFontSizePx),
    baselineOffsetBelowInkTopPx,
    letterSpacingEm,
    fontScaleX,
    strokeDelta,
  };
}

/**
 * Mozilla PDF.js TextLayer-grade calibration for native PDF text runs:
 * Measures the matched browser CSS font via Canvas2D `measureText` against the PDF's exact
 * vector run width (`targetWidthPt`) and optional canvas core glyph height so clicking to edit
 * NEVER inflates font size or stretches lines wider than the original PDF!
 */
export function calibratePdfNativeTextMetrics(params: {
  text: string;
  nominalFontSizePt: number;
  targetWidthPt: number;
  cssFamily: string;
  fontWeightNumeric: number;
  fontStyle: 'normal' | 'italic';
  sourceCoreInkHPx?: number;
  pxPerPt?: number;
}): { fontSizePt: number; fontScaleX: number } {
  const {
    text,
    nominalFontSizePt,
    targetWidthPt,
    cssFamily,
    fontWeightNumeric,
    fontStyle,
    sourceCoreInkHPx,
    pxPerPt,
  } = params;

  const cleanText = text.trim();
  if (typeof document === 'undefined' || cleanText.length < 2 || nominalFontSizePt <= 0) {
    return { fontSizePt: nominalFontSizePt, fontScaleX: 1 };
  }

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return { fontSizePt: nominalFontSizePt, fontScaleX: 1 };
  }

  // Measure at 4x scale for crisp sub-pixel precision (identical to mozilla/pdf.js TextLayer)
  const measureScale = 4;
  const testPx = nominalFontSizePt * measureScale;
  ctx.font = `${fontStyle === 'italic' ? 'italic ' : ''}${fontWeightNumeric} ${testPx}px ${cssFamily}`;
  const metrics = ctx.measureText(cleanText);
  const measuredWidthPt = metrics.width / measureScale;

  // Always preserve the exact mathematical PDF fontSizePt from the PDF transform matrix;
  // only apply subtle horizontal scaleX when the browser fallback font's advance width differs
  // from the PDF's actual run width (mozilla/pdf.js TextLayer approach).
  let fontScaleX = 1;
  if (targetWidthPt > 8 && measuredWidthPt > 8) {
    const rawScaleX = targetWidthPt / measuredWidthPt;
    if (Math.abs(rawScaleX - 1) >= 0.025 && rawScaleX >= 0.72 && rawScaleX <= 1.28) {
      fontScaleX = Math.round(Math.max(0.85, Math.min(1.15, rawScaleX)) * 1000) / 1000;
    }
  }

  canvas.width = 0;
  canvas.height = 0;

  return {
    fontSizePt: Math.max(4, Math.min(144, nominalFontSizePt)),
    fontScaleX,
  };
}

