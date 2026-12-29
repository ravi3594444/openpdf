import type { ExtractedTextRun } from '../pdf/types';
import {
  estimateMonospaceConfidence,
  extractCleanInkMaskAndColors,
} from './fontMatcher';
import {
  addGlyphsToAtlas,
  createEmptyGlyphAtlas,
  deblendClearTypePixel,
  extractVerifiedGlyphsFromRun,
  type PageGlyphAtlas,
} from './glyphAtlas';
import { matchFontByRenderAndCompare } from './canvasFontMatcher';

export interface PageStyleObservation {
  textLength: number;
  pdfFallback: 'sans' | 'serif' | 'mono';
  cssFamily: string;
  label: string;
  matchScore: number;
  fontScaleX: number;
  subpixelOrder: 'none' | 'rgb' | 'bgr';
  subpixelStrength: number;
  inkPixelCount: number;
  effectiveUpscaleFactor: number;
}

export interface PageStyleConsensus {
  dominantProportionalFamily: {
    cssFamily: string;
    label: string;
    votes: number;
    avgScore: number;
  } | null;
  dominantMonoFamily: {
    cssFamily: string;
    label: string;
    votes: number;
    avgScore: number;
  } | null;
  globalSubpixelOrder: 'none' | 'rgb' | 'bgr';
  globalSubpixelStrength: number;
  /** Median horizontal scale ratio observed across long proportional anchor lines (null if 1:1 or insufficient data) */
  globalProportionalScaleX: number | null;
  /** Median effective upscale factor across page runs */
  globalUpscaleFactor: number;
  anchorCount: number;
}

export interface PageStyleProfile extends PageStyleConsensus {
  glyphAtlas: PageGlyphAtlas;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Pure, deterministic page-level consensus aggregator.
 * Combines observations across anchor lines on a screenshot to elect the unified page font family,
 * true monitor ClearType subpixel order, and global anisotropic stretch ratio — eliminating
 * noisy per-line font/ClearType flips on short 4–8 character labels!
 */
export function aggregatePageStyleObservations(
  observations: PageStyleObservation[]
): PageStyleConsensus {
  if (observations.length === 0) {
    return {
      dominantProportionalFamily: null,
      dominantMonoFamily: null,
      globalSubpixelOrder: 'none',
      globalSubpixelStrength: 0,
      globalProportionalScaleX: null,
      globalUpscaleFactor: 1,
      anchorCount: 0,
    };
  }

  // 1. Dominant proportional & mono font family election (weighted by text length & confidence)
  const propBuckets = new Map<
    string,
    { cssFamily: string; label: string; votes: number; scoreSum: number; weightSum: number; maxLen: number }
  >();
  const monoBuckets = new Map<
    string,
    { cssFamily: string; label: string; votes: number; scoreSum: number; weightSum: number; maxLen: number }
  >();

  let rgbWeight = 0;
  let bgrWeight = 0;
  let noneWeight = 0;
  let rgbStrengthSum = 0;
  let bgrStrengthSum = 0;

  const propScales: number[] = [];
  const upscales: number[] = [];

  for (const obs of observations) {
    const pxWeight = Math.max(10, obs.inkPixelCount);
    if (obs.subpixelOrder === 'rgb' && obs.subpixelStrength >= 0.14) {
      rgbWeight += pxWeight;
      rgbStrengthSum += obs.subpixelStrength * pxWeight;
    } else if (obs.subpixelOrder === 'bgr' && obs.subpixelStrength >= 0.14) {
      bgrWeight += pxWeight;
      bgrStrengthSum += obs.subpixelStrength * pxWeight;
    } else {
      noneWeight += pxWeight;
    }

    if (obs.effectiveUpscaleFactor >= 1) {
      upscales.push(obs.effectiveUpscaleFactor);
    }

    if (obs.matchScore >= 0.56) {
      const targetMap = obs.pdfFallback === 'mono' ? monoBuckets : propBuckets;
      const lenWeight = Math.min(42, Math.max(4, obs.textLength)) * obs.matchScore;
      const existing = targetMap.get(obs.cssFamily);
      if (existing) {
        existing.votes++;
        existing.scoreSum += obs.matchScore;
        existing.weightSum += lenWeight;
        existing.maxLen = Math.max(existing.maxLen, obs.textLength);
      } else {
        targetMap.set(obs.cssFamily, {
          cssFamily: obs.cssFamily,
          label: obs.label,
          votes: 1,
          scoreSum: obs.matchScore,
          weightSum: lenWeight,
          maxLen: obs.textLength,
        });
      }
    }

    if (
      obs.pdfFallback !== 'mono' &&
      obs.textLength >= 10 &&
      obs.matchScore >= 0.6 &&
      obs.fontScaleX >= 0.8 &&
      obs.fontScaleX <= 1.35
    ) {
      propScales.push(obs.fontScaleX);
    }
  }

  const pickWinner = (
    buckets: Map<
      string,
      { cssFamily: string; label: string; votes: number; scoreSum: number; weightSum: number; maxLen: number }
    >
  ) => {
    let best: {
      cssFamily: string;
      label: string;
      votes: number;
      scoreSum: number;
      weightSum: number;
      maxLen: number;
    } | null = null;
    for (const item of buckets.values()) {
      if (!best || item.weightSum > best.weightSum) {
        best = item;
      }
    }
    if (!best) return null;
    const avgScore = best.scoreSum / best.votes;
    // Commit dominant family only when corroborated by >= 2 lines OR a long (>= 18-char) high-confidence anchor
    if (best.votes >= 2 || (best.maxLen >= 18 && avgScore >= 0.72)) {
      return {
        cssFamily: best.cssFamily,
        label: best.label,
        votes: best.votes,
        avgScore: Math.round(avgScore * 100) / 100,
      };
    }
    return null;
  };

  // Subpixel order consensus: require clear majority of ink pixels
  const totalSubWeight = rgbWeight + bgrWeight + noneWeight;
  let globalSubpixelOrder: 'none' | 'rgb' | 'bgr' = 'none';
  let globalSubpixelStrength = 0;
  if (totalSubWeight > 0) {
    if (rgbWeight >= bgrWeight * 1.4 && rgbWeight / totalSubWeight >= 0.45) {
      globalSubpixelOrder = 'rgb';
      globalSubpixelStrength = Math.round((rgbStrengthSum / rgbWeight) * 100) / 100;
    } else if (bgrWeight >= rgbWeight * 1.4 && bgrWeight / totalSubWeight >= 0.45) {
      globalSubpixelOrder = 'bgr';
      globalSubpixelStrength = Math.round((bgrStrengthSum / bgrWeight) * 100) / 100;
    }
  }

  let globalProportionalScaleX: number | null = null;
  if (propScales.length >= 2) {
    const medScale = medianOf(propScales);
    if (Math.abs(medScale - 1) >= 0.075) {
      globalProportionalScaleX = Math.round(medScale * 1000) / 1000;
    }
  }

  return {
    dominantProportionalFamily: pickWinner(propBuckets),
    dominantMonoFamily: pickWinner(monoBuckets),
    globalSubpixelOrder,
    globalSubpixelStrength,
    globalProportionalScaleX,
    globalUpscaleFactor: upscales.length > 0 ? Math.round(medianOf(upscales) * 100) / 100 : 1,
    anchorCount: observations.length,
  };
}

/**
 * Extracts a clean, transparent ClearType-exact RGBA strip from `sourceRgba` inside the
 * horizontal slice `[sliceStartX..sliceEndX]` so untouched suffix pixels can be transplanted
 * horizontally onto the reconstructed backdrop with ZERO stale background box or ClearType loss!
 */
export function buildDeBlendedSuffixStripRgba(params: {
  sourceRgba: Uint8ClampedArray | Uint8Array;
  srcW: number;
  srcH: number;
  sliceStartX: number;
  sliceEndX: number;
  inkOffsetX: number;
  inkOffsetY: number;
  inkW: number;
  inkH: number;
  tightAlphaMask: Float32Array;
  inkRgb: [number, number, number];
  bgRgb: [number, number, number];
}): { rgba: Uint8ClampedArray; width: number; height: number } {
  const {
    sourceRgba,
    srcW,
    srcH,
    sliceStartX,
    sliceEndX,
    inkOffsetX,
    inkOffsetY,
    inkW,
    inkH,
    tightAlphaMask,
    inkRgb,
    bgRgb,
  } = params;

  const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sliceStartX)));
  const x1 = Math.max(x0 + 1, Math.min(srcW, Math.ceil(sliceEndX)));
  const stripW = x1 - x0;
  const stripH = srcH;
  const out = new Uint8ClampedArray(stripW * stripH * 4);

  for (let y = 0; y < stripH; y++) {
    const iy = y - inkOffsetY;
    const inY = iy >= 0 && iy < inkH;
    for (let lx = 0; lx < stripW; lx++) {
      const sx = x0 + lx;
      const ix = sx - inkOffsetX;
      let maskA = 0;
      if (inY && ix >= 0 && ix < inkW) {
        maskA = tightAlphaMask[iy * inkW + ix];
      }
      // Also allow 1px anti-alias halo directly adjacent to ink bounds
      if (maskA < 0.04) {
        const sp = (y * srcW + sx) * 4;
        const nearInk =
          iy >= -1 && iy <= inkH && ix >= -1 && ix <= inkW;
        if (!nearInk) continue;
        const dBg = Math.hypot(
          sourceRgba[sp] - bgRgb[0],
          sourceRgba[sp + 1] - bgRgb[1],
          sourceRgba[sp + 2] - bgRgb[2]
        );
        if (dBg < 24) continue;
      }

      const sp = (y * srcW + sx) * 4;
      const [r, g, b, a] = deblendClearTypePixel(
        sourceRgba[sp],
        sourceRgba[sp + 1],
        sourceRgba[sp + 2],
        bgRgb,
        inkRgb,
        maskA
      );
      const dp = (y * stripW + lx) * 4;
      out[dp] = r;
      out[dp + 1] = g;
      out[dp + 2] = b;
      out[dp + 3] = a;
    }
  }

  return { rgba: out, width: stripW, height: stripH };
}

// WeakMap cache per canvas element so page-level calibration runs ONCE per screenshot (0ms on subsequent clicks!)
const pageProfileCache = new WeakMap<
  HTMLCanvasElement,
  { signature: string; profile: PageStyleProfile }
>();

/**
 * Lazily computes and caches a unified PageStyleProfile (dominant font family, global ClearType
 * subpixel order, global anisotropic stretch ratio, and verified 1:1 Donor Glyph Atlas) across
 * all OCR runs on the current screenshot canvas.
 */
export function getOrBuildPageStyleProfile(params: {
  canvas: HTMLCanvasElement | null;
  runs: ExtractedTextRun[];
}): PageStyleProfile | undefined {
  const { canvas, runs } = params;
  if (!canvas || canvas.width < 16 || canvas.height < 16) return undefined;

  const ocrRuns = runs.filter((r) => r.id.startsWith('ocr-run-') && r.text.trim().length >= 2);
  if (ocrRuns.length === 0) return undefined;

  const signature = `${canvas.width}x${canvas.height}:${ocrRuns.length}:${ocrRuns[0]?.id}:${ocrRuns[ocrRuns.length - 1]?.id}`;
  const cached = pageProfileCache.get(canvas);
  if (cached && cached.signature === signature) {
    return cached.profile;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return undefined;

  const W = canvas.width;
  const H = canvas.height;
  const glyphAtlas = createEmptyGlyphAtlas();
  const observations: PageStyleObservation[] = [];

  // Sort runs by character length descending so longest, cleanest lines serve as typography anchors
  const rankedRuns = [...ocrRuns].sort((a, b) => b.text.trim().length - a.text.trim().length);
  const maxAtlasRuns = Math.min(rankedRuns.length, 24);
  const maxFontAnchors = Math.min(rankedRuns.length, 6);

  for (let i = 0; i < maxAtlasRuns; i++) {
    const run = rankedRuns[i];
    const rx = Math.floor(run.rect.x * W);
    const ry = Math.floor(run.rect.y * H);
    const rw = Math.max(8, Math.ceil(run.rect.w * W));
    const rh = Math.max(8, Math.ceil(run.rect.h * H));
    const bPadX = Math.max(5, Math.min(18, Math.round(rh * 0.22)));
    const bPadY = Math.max(5, Math.min(26, Math.round(rh * 0.32)));
    const cropX0 = Math.max(0, rx - bPadX);
    const cropY0 = Math.max(0, ry - bPadY);
    const cropX1 = Math.min(W, rx + rw + bPadX);
    const cropY1 = Math.min(H, ry + rh + bPadY);
    const cropW = Math.max(4, cropX1 - cropX0);
    const cropH = Math.max(4, cropY1 - cropY0);

    let cropData: ImageData;
    try {
      cropData = ctx.getImageData(cropX0, cropY0, cropW, cropH);
    } catch {
      continue;
    }

    const extraction = extractCleanInkMaskAndColors({
      cropRgba: cropData.data,
      cropW,
      cropH,
      runBoxInCrop: {
        x: rx - cropX0,
        y: ry - cropY0,
        w: rw,
        h: rh,
      },
    });

    if (extraction.inkBoundsPx.w < 8 || extraction.inkBoundsPx.h < 6) continue;

    const monoConf = estimateMonospaceConfidence({
      tightAlphaMask: extraction.tightAlphaMask,
      inkW: extraction.inkBoundsPx.w,
      inkH: extraction.inkBoundsPx.h,
      text: run.text.trim(),
    });

    let baselineOffsetPx = extraction.inkBoundsPx.h * 0.82;

    // Run full font render-and-compare on the top 6 longest anchor lines to elect page font & stretch
    if (i < maxFontAnchors && run.text.trim().length >= 7) {
      const visual = matchFontByRenderAndCompare({
        text: run.text,
        extraction,
      });
      baselineOffsetPx = visual.baselineOffsetBelowInkTopPx;
      observations.push({
        textLength: run.text.trim().length,
        pdfFallback: visual.best.pdfFallback,
        cssFamily: visual.best.cssFamily,
        label: visual.best.label,
        matchScore: visual.best.score,
        fontScaleX: visual.fontScaleX,
        subpixelOrder: extraction.subpixelOrder,
        subpixelStrength: extraction.subpixelStrength,
        inkPixelCount: extraction.inkBoundsPx.w * extraction.inkBoundsPx.h,
        effectiveUpscaleFactor: extraction.effectiveUpscaleFactor,
      });
    }

    // Attempt strictly verified 1:1 donor glyph extraction for the Page Glyph Atlas
    const verifiedGlyphs = extractVerifiedGlyphsFromRun({
      cropRgba: cropData.data,
      cropW,
      cropH,
      inkBoundsPx: extraction.inkBoundsPx,
      tightAlphaMask: extraction.tightAlphaMask,
      text: run.text,
      baselineOffsetBelowInkTopPx: baselineOffsetPx,
      inkRgb: extraction.inkRgb,
      bgRgb: extraction.bgRgb,
      strokeRatio: extraction.strokeRatio,
      monoConf,
    });
    if (verifiedGlyphs.length > 0) {
      addGlyphsToAtlas(glyphAtlas, verifiedGlyphs);
    }
  }

  const consensus = aggregatePageStyleObservations(observations);
  const profile: PageStyleProfile = {
    ...consensus,
    glyphAtlas,
  };
  pageProfileCache.set(canvas, { signature, profile });
  return profile;
}
