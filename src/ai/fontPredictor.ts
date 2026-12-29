import type { TextScript } from './everydayFontIndex';

export type FontStyleClass =
  | 'sans-ui'
  | 'sans-humanist'
  | 'sans-geometric'
  | 'sans-condensed'
  | 'serif'
  | 'mono-code'
  | 'mono-terminal';

export interface FontFeatureFingerprint {
  /** Monospace confidence [0..1] from fixed-pitch phase coherence */
  monoConf: number;
  /** Serifness score [0..1] measuring horizontal terminal flares at baseline & cap-top vs mid-stem */
  serifScore: number;
  /** Average horizontal advance per character normalized by ink height */
  charAspectRatio: number;
  /** Core ink stroke thickness ratio */
  strokeRatio: number;
  /** Measured italic slant score */
  italicSlantScore: number;
  /** Character count of sample */
  charCount: number;
  /** Detected Unicode script of the sample text (defaults to 'latin') */
  detectedScript?: TextScript;
}

export interface PredictableFontCandidate {
  id: string;
  cssFamily: string;
  pdfFallback: 'sans' | 'serif' | 'mono';
  styleClass: FontStyleClass;
  scripts?: TextScript[];
  isSystemInstalled?: boolean;
  /** Everyday real-world screenshot prevalence prior [0..1] */
  everydayPrior?: number;
}

/**
 * Estimates whether a cropped alpha mask exhibits serif terminal flares (Times/Georgia/Merriweather/Lora)
 * vs clean sans-serif stems (Inter/Segoe/Roboto/SF Pro) by comparing horizontal ink density along
 * the baseline/cap-top bands against the mid-height stem band.
 */
export function estimateSerifnessFromAlphaMask(params: {
  tightAlphaMask: Float32Array;
  inkW: number;
  inkH: number;
  text: string;
}): number {
  const { tightAlphaMask, inkW, inkH, text } = params;
  const clean = text.replace(/\s+/g, '');
  if (inkW < 16 || inkH < 10 || clean.length < 3) return 0;

  // Measure average ink occupancy in top-cap band, mid-x-height band, and baseline band.
  // Serif fonts concentrate extra horizontal feet right at the baseline (~72-88% height) and
  // cap top (~4-16% height) relative to the narrower vertical stems at mid-height (~36-56%).
  const rowDensity = new Float32Array(inkH);
  for (let y = 0; y < inkH; y++) {
    let sum = 0;
    const row = y * inkW;
    for (let x = 0; x < inkW; x++) {
      if (tightAlphaMask[row + x] >= 0.35) sum++;
    }
    rowDensity[y] = sum / inkW;
  }

  const bandMean = (yFrac0: number, yFrac1: number) => {
    const y0 = Math.max(0, Math.floor(yFrac0 * inkH));
    const y1 = Math.min(inkH - 1, Math.ceil(yFrac1 * inkH));
    let sum = 0;
    let cnt = 0;
    for (let y = y0; y <= y1; y++) {
      sum += rowDensity[y];
      cnt++;
    }
    return cnt > 0 ? sum / cnt : 0;
  };

  const midBand = bandMean(0.36, 0.58);
  if (midBand < 0.08) return 0;

  // Find peak density near the baseline band (handles both descender and non-descender lines)
  const hasDescenders = /[gjpqy]/.test(clean);
  const baseStart = hasDescenders ? 0.64 : 0.78;
  const baseEnd = hasDescenders ? 0.8 : 0.96;
  let basePeak = 0;
  for (let y = Math.floor(baseStart * inkH); y <= Math.min(inkH - 1, Math.ceil(baseEnd * inkH)); y++) {
    if (rowDensity[y] > basePeak) basePeak = rowDensity[y];
  }

  // Also measure cap-top flare (bold serifs like 700 Georgia have pronounced top + baseline feet
  // even when thick vertical stems compress the baseline-only flare ratio)
  let topPeak = 0;
  for (let y = 0; y <= Math.min(inkH - 1, Math.ceil(0.18 * inkH)); y++) {
    if (rowDensity[y] > topPeak) topPeak = rowDensity[y];
  }

  // Serif feet produce a crisp baseline/cap-top flare significantly wider than mid-stem width
  const flareRatio = Math.max(basePeak, topPeak * 0.94) / Math.max(0.05, midBand);
  // Sans-serif typically sits ~1.05..1.38; classic serifs sit ~1.40..2.05
  const rawScore = (flareRatio - 1.34) / 0.50;
  return Math.round(Math.max(0, Math.min(1, rawScore)) * 100) / 100;
}

/**
 * Stage-1 Fast Local Font Family Predictor:
 * Ranks a large catalog (125+ global everyday app/web fonts + installed OS/desktop fonts)
 * using Unicode script routing + a 6D typographic feature vector + page-level consensus prior
 * so Stage-2 Render-and-Compare only renders the top K most plausible families (< 18ms total).
 */
export function rankFontCandidatesByFeatures<T extends PredictableFontCandidate>(params: {
  catalog: T[];
  fingerprint: FontFeatureFingerprint;
  pageDominantProportionalCss?: string | null;
  pageDominantMonoCss?: string | null;
  topK?: number;
}): T[] {
  const {
    catalog,
    fingerprint,
    pageDominantProportionalCss,
    pageDominantMonoCss,
    topK = 16,
  } = params;

  const detectedScript: TextScript = fingerprint.detectedScript ?? 'latin';

  // Script-compatibility filter:
  // - Non-Latin scripts (Devanagari/Hindi, Arabic/Urdu, CJK, Tamil, Telugu, Bengali, Thai, Cyrillic, Greek)
  //   MUST route strictly to fonts capable of rendering that script (when available in catalog).
  // - Latin lines filter OUT script-only fonts (e.g. Noto Sans Devanagari / Noto Sans Arabic) so they
  //   never steal slots from Latin UI/editorial/code families.
  let eligibleCatalog = catalog;
  if (detectedScript !== 'latin') {
    const scriptMatches = catalog.filter((entry) => entry.scripts?.includes(detectedScript));
    if (scriptMatches.length > 0) {
      eligibleCatalog = scriptMatches;
    }
  } else {
    const latinMatches = catalog.filter(
      (entry) => !entry.scripts || entry.scripts.length === 0 || entry.scripts.includes('latin')
    );
    if (latinMatches.length > 0) {
      eligibleCatalog = latinMatches;
    }
  }

  if (eligibleCatalog.length <= topK) {
    // Still sort eligible script fonts by everydayPrior + serifness so the best font sits at index 0
    return [...eligibleCatalog].sort((a, b) => {
      const sa = (a.everydayPrior ?? 0.5) + (a.isSystemInstalled ? 0.2 : 0);
      const sb = (b.everydayPrior ?? 0.5) + (b.isSystemInstalled ? 0.2 : 0);
      return sb - sa;
    });
  }

  const { monoConf, serifScore, charAspectRatio, charCount } = fingerprint;
  const isStrongMono = detectedScript === 'latin' && monoConf >= 0.62;
  const isClearProportional = charCount >= 7 && monoConf < 0.36;
  const isLikelyCondensed = charAspectRatio > 0 && charAspectRatio < 0.44 && !isStrongMono;
  const isLikelyWide = charAspectRatio > 0.68 && !isStrongMono;

  const scored = eligibleCatalog.map((entry) => {
    let score = (entry.everydayPrior ?? 0.5) * 0.25;

    // 1. Monospace vs proportional routing
    if (isStrongMono) {
      score += entry.pdfFallback === 'mono' ? 1.4 : -0.6;
    } else if (isClearProportional) {
      score += entry.pdfFallback === 'mono' ? -0.9 : 0.45;
    } else if (entry.pdfFallback === 'mono') {
      // Ambiguous short string -> keep a few top mono fonts eligible
      score += monoConf * 0.55;
    }

    // 2. Serif vs sans routing
    if (serifScore >= 0.48 && !isStrongMono) {
      score += entry.pdfFallback === 'serif' ? 0.65 * serifScore : 0.05;
    } else if (serifScore < 0.22 && !isStrongMono) {
      score += entry.pdfFallback === 'sans' ? 0.38 : -0.15;
    }

    // 3. Width / proportion class matching
    if (isLikelyCondensed && entry.styleClass === 'sans-condensed') {
      score += 0.45;
    } else if (!isLikelyCondensed && entry.styleClass === 'sans-condensed') {
      score -= 0.22;
    }
    if (isLikelyWide && (entry.styleClass === 'sans-geometric' || entry.id === 'verdana')) {
      score += 0.16;
    }

    // 4. Native installed OS font boost (e.g. real Segoe UI Variable on Windows, SF Pro on macOS)
    if (entry.isSystemInstalled) {
      score += 0.34;
    }

    // 5. Page-level typography coherence prior
    if (pageDominantProportionalCss && entry.cssFamily === pageDominantProportionalCss && !isStrongMono) {
      score += 0.6;
    }
    if (pageDominantMonoCss && entry.cssFamily === pageDominantMonoCss && isStrongMono) {
      score += 0.6;
    }

    return { entry, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const limit = Math.max(4, topK);
  const picked = scored.slice(0, limit).map((s) => s.entry);

  // On Latin proportional lines, always guarantee at least 3 top serif families make the Stage-2
  // Render-and-Compare shortlist (even on a predominantly sans-serif page) so serif headings like
  // Georgia / Times / Merriweather are pixel-tested directly instead of being crowded out by sans priors!
  if (detectedScript === 'latin' && !isStrongMono && limit >= 8) {
    const minSerifs = serifScore >= 0.2 ? 4 : 3;
    const currentSerifs = picked.filter((e) => e.pdfFallback === 'serif').length;
    if (currentSerifs < minSerifs) {
      const pickedIds = new Set(picked.map((e) => e.id));
      const extraSerifs = scored
        .filter((s) => s.entry.pdfFallback === 'serif' && !pickedIds.has(s.entry.id))
        .slice(0, minSerifs - currentSerifs)
        .map((s) => s.entry);
      if (extraSerifs.length > 0) {
        const trimmed = picked.slice(0, Math.max(1, limit - extraSerifs.length));
        return [...trimmed, ...extraSerifs];
      }
    }
  }

  return picked;
}

/**
 * Generates fine continuous variable-font weight candidates around a coarse winner
 * in steps of 25 (e.g. coarse 500 -> [425, 450, 475, 525, 550, 575]) clamped to [minW..maxW],
 * eliminating discrete 400 -> 600 -> 700 optical weight jumps!
 */
export function buildContinuousVariableWeightGrid(params: {
  coarseWeight: number;
  minWeight?: number;
  maxWeight?: number;
  step?: number;
  radius?: number;
}): number[] {
  const { coarseWeight, minWeight = 325, maxWeight = 800, step = 25, radius = 100 } = params;
  const out: number[] = [];
  const lo = Math.max(minWeight, coarseWeight - radius);
  const hi = Math.min(maxWeight, coarseWeight + radius);
  for (let w = lo; w <= hi; w += step) {
    if (w !== coarseWeight) {
      out.push(w);
    }
  }
  return out;
}

/**
 * Measures normalized mean active stroke density on a cropped alpha mask (average alpha across
 * active foreground pixels >= 0.12 combined with fill ratio), used to calibrate sub-pixel
 * stroke thickness when matching fixed-weight or slightly mismatched fonts.
 */
export function measureAlphaMaskStrokeDensity(
  mask: Float32Array,
  w: number,
  h: number
): { meanActiveAlpha: number; fillDensity: number } {
  const total = Math.max(1, w * h);
  let activeSum = 0;
  let activeCount = 0;
  for (let i = 0; i < total; i++) {
    const a = mask[i];
    if (a >= 0.12) {
      activeSum += a;
      activeCount++;
    }
  }
  if (activeCount < 4) {
    return { meanActiveAlpha: 0, fillDensity: 0 };
  }
  return {
    meanActiveAlpha: activeSum / activeCount,
    fillDensity: activeSum / total,
  };
}

/**
 * Solves for a bounded continuous horizontal sub-pixel stroke micro-adjustment `strokeDelta`
 * in [-0.45, +0.55] on the 3x-oversampled subpixel grid (equivalent to [-0.15px, +0.18px] per edge)
 * to eliminate residual thin/thick weight mismatches between source screenshot glyphs and Canvas2D!
 */
export function solveSubpixelStrokeDelta(params: {
  sourceFillDensity: number;
  candidateFillDensity: number;
  fontSizePx: number;
}): number {
  const { sourceFillDensity, candidateFillDensity, fontSizePx } = params;
  if (sourceFillDensity < 0.04 || candidateFillDensity < 0.04 || fontSizePx < 9) {
    return 0;
  }

  const relDiff = (sourceFillDensity - candidateFillDensity) / Math.max(0.05, candidateFillDensity);
  // Deadband +-7% so well-matched variable fonts stay completely untouched (zero over-processing!)
  if (Math.abs(relDiff) < 0.07) {
    return 0;
  }

  // Smooth linear map capped cleanly so thin letters never blob together and bold stems never erode away
  const rawDelta = (relDiff - Math.sign(relDiff) * 0.07) * 1.35;
  return Math.round(Math.max(-0.42, Math.min(0.52, rawDelta)) * 100) / 100;
}

/**
 * Applies continuous sub-pixel horizontal stroke calibration directly on the 3x-oversampled
 * glyph alpha grid BEFORE the ClearType LCD FIR filter:
 * - `strokeDelta > 0`: smoothly widens vertical/diagonal stems by blending toward local 3-subpixel max
 * - `strokeDelta < 0`: smoothly thins overly heavy stems by blending toward local 3-subpixel min
 * - `strokeDelta === 0`: fast zero-copy passthrough
 * Strictly preserves pure zero background outside glyph edges.
 */
export function applyHorizontalSubpixelStrokeDelta(
  oversampledAlpha: Uint8Array,
  subW: number,
  height: number,
  strokeDelta: number
): Uint8Array {
  if (Math.abs(strokeDelta) < 0.03 || subW < 4 || height < 2) {
    return oversampledAlpha;
  }

  const out = new Uint8Array(oversampledAlpha.length);
  const absT = Math.min(0.65, Math.abs(strokeDelta));
  const widen = strokeDelta > 0;

  for (let y = 0; y < height; y++) {
    const row = y * subW;
    for (let s = 0; s < subW; s++) {
      const c = oversampledAlpha[row + s];
      const l = s > 0 ? oversampledAlpha[row + s - 1] : 0;
      const r = s + 1 < subW ? oversampledAlpha[row + s + 1] : 0;

      if (widen) {
        const m = l > c ? (l > r ? l : r) : (c > r ? c : r);
        if (m === 0) continue;
        // Blend strictly where at least one adjacent subpixel is active (> 18) to avoid noisy halos
        out[row + s] = m > 18 ? Math.min(255, Math.round(c + (m - c) * absT)) : c;
      } else {
        if (c === 0) continue;
        const m = l < c ? (l < r ? l : r) : (c < r ? c : r);
        out[row + s] = Math.max(0, Math.round(c - (c - m) * absT));
      }
    }
  }

  return out;
}
