import { rgbToHex } from '../pdf/textLayout';
import {
  buildRectEraseMaskAlpha,
  cropRgbaRegion,
  reconstructMaskedPatchFallback,
} from './inpaintPipeline';

export interface AnalyzedTextStyle {
  /** Exact sampled median foreground glyph ink color (hex) */
  inkColor: string;
  /** Sampled median perimeter background color (hex) */
  backgroundColor: string;
  /** True if perimeter varies enough (gradient/shaded card) to benefit from reconstructed backdrop */
  hasGradientBackground: boolean;
  /** Detected font weight from stroke-width-to-height ratio */
  fontWeight: 'normal' | 'bold';
  /** Detected font family from glyph spacing & serif terminal forensics */
  fontFamily: 'sans' | 'serif' | 'mono';
  /** Estimated point size from tight ink cap/em height */
  estimatedFontSizePt: number;
  /** Tight foreground glyph bounding box inside the crop (px) */
  inkBoundsPx: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
  /** Diagnostic ratios (helpful for deterministic testing) */
  metrics: {
    strokeRatio: number;
    serifScore: number;
    monoScore: number;
    borderSpread: number;
  };
}

const DESCENDER_REGEX = /[gjpqy,;_()]/;
const ASCENDER_OR_CAP_REGEX = /[A-Z0-9bdfhklt!?"'#%&*+/$]/;

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Pure pixel-level typography analyzer for a cropped text line.
 * Samples true glyph ink color, detects flat vs. gradient backgrounds,
 * measures tight glyph ink bounds, estimates cap-height font size,
 * detects Bold vs Regular from stroke thickness, and classifies Serif / Sans / Mono.
 */
export function analyzeTextCropTypography(params: {
  cropRgba: Uint8ClampedArray | Uint8Array;
  cropW: number;
  cropH: number;
  text: string;
  pageHeightPx: number;
  pageHeightPt: number;
}): AnalyzedTextStyle {
  const { cropRgba, cropW, cropH, text, pageHeightPx, pageHeightPt } = params;
  const safeW = Math.max(4, Math.floor(cropW));
  const safeH = Math.max(4, Math.floor(cropH));

  // 1. Sample 2px outer perimeter for background color & gradient spread
  const borderRs: number[] = [];
  const borderGs: number[] = [];
  const borderBs: number[] = [];

  for (let y = 0; y < safeH; y++) {
    for (let x = 0; x < safeW; x++) {
      const isBorder = x < 2 || x >= safeW - 2 || y < 2 || y >= safeH - 2;
      if (!isBorder) continue;
      const p = (y * safeW + x) * 4;
      if (cropRgba[p + 3] < 180) continue;
      borderRs.push(cropRgba[p]);
      borderGs.push(cropRgba[p + 1]);
      borderBs.push(cropRgba[p + 2]);
    }
  }

  const bgR = borderRs.length > 0 ? medianOf(borderRs) : 255;
  const bgG = borderGs.length > 0 ? medianOf(borderGs) : 255;
  const bgB = borderBs.length > 0 ? medianOf(borderBs) : 255;

  // Measure 90th vs 10th percentile border spread to distinguish flat paper from colored gradients
  const spreadOf = (arr: number[]) => {
    if (arr.length < 4) return 0;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length * 0.9)] - s[Math.floor(s.length * 0.1)];
  };
  const borderSpread = Math.max(spreadOf(borderRs), spreadOf(borderGs), spreadOf(borderBs));
  const hasGradientBackground = borderSpread >= 12;

  const isNearWhiteBg = !hasGradientBackground && bgR >= 248 && bgG >= 248 && bgB >= 248;
  const backgroundColor = isNearWhiteBg ? '#FFFFFF' : rgbToHex(bgR, bgG, bgB);

  // 2. Separate foreground glyph ink pixels using local horizontal/vertical background interpolation
  // (using per-column top/bottom border interpolation so gradient banners don't confuse ink separation!)
  const distMap = new Float32Array(safeW * safeH);
  let maxDist = 0;

  for (let x = 0; x < safeW; x++) {
    const pTop = x * 4;
    const pBot = ((safeH - 1) * safeW + x) * 4;
    const topR = cropRgba[pTop];
    const topG = cropRgba[pTop + 1];
    const topB = cropRgba[pTop + 2];
    const botR = cropRgba[pBot];
    const botG = cropRgba[pBot + 1];
    const botB = cropRgba[pBot + 2];

    for (let y = 0; y < safeH; y++) {
      const t = safeH > 1 ? y / (safeH - 1) : 0;
      const localBgR = hasGradientBackground ? topR + (botR - topR) * t : bgR;
      const localBgG = hasGradientBackground ? topG + (botG - topG) * t : bgG;
      const localBgB = hasGradientBackground ? topB + (botB - topB) * t : bgB;

      const idx = y * safeW + x;
      const p = idx * 4;
      const d = Math.hypot(
        cropRgba[p] - localBgR,
        cropRgba[p + 1] - localBgG,
        cropRgba[p + 2] - localBgB
      );
      distMap[idx] = d;
      if (x >= 1 && x < safeW - 1 && y >= 1 && y < safeH - 1 && d > maxDist) {
        maxDist = d;
      }
    }
  }

  const inkThresh = Math.max(28, maxDist * 0.34);
  const coreInkThresh = Math.max(inkThresh, maxDist * 0.62);
  const inkMask = new Uint8Array(safeW * safeH);

  let minInkX = safeW;
  let maxInkX = -1;
  let minInkY = safeH;
  let maxInkY = -1;
  const coreRs: number[] = [];
  const coreGs: number[] = [];
  const coreBs: number[] = [];

  for (let y = 1; y < safeH - 1; y++) {
    for (let x = 1; x < safeW - 1; x++) {
      const idx = y * safeW + x;
      const d = distMap[idx];
      if (d >= inkThresh) {
        inkMask[idx] = 1;
        if (x < minInkX) minInkX = x;
        if (x > maxInkX) maxInkX = x;
        if (y < minInkY) minInkY = y;
        if (y > maxInkY) maxInkY = y;

        if (d >= coreInkThresh) {
          const p = idx * 4;
          coreRs.push(cropRgba[p]);
          coreGs.push(cropRgba[p + 1]);
          coreBs.push(cropRgba[p + 2]);
        }
      }
    }
  }

  // Fallback if crop had almost no ink
  if (maxInkX <= minInkX || maxInkY <= minInkY || coreRs.length < 4) {
    const fallbackPt = Math.max(8, Math.min(48, Math.round((safeH / Math.max(1, pageHeightPx)) * pageHeightPt * 0.72)));
    const bgLum = (0.299 * bgR + 0.587 * bgG + 0.114 * bgB) / 255;
    return {
      inkColor: bgLum < 0.45 ? '#FFFFFF' : '#111827',
      backgroundColor,
      hasGradientBackground,
      fontWeight: 'normal',
      fontFamily: 'sans',
      estimatedFontSizePt: fallbackPt,
      inkBoundsPx: { x: 0, y: 0, w: safeW, h: safeH },
      metrics: { strokeRatio: 0.1, serifScore: 0, monoScore: 0, borderSpread },
    };
  }

  // 3. True Ink Color (median of strong core glyph pixels, snapping near-black/near-white cleanly)
  const rawInkR = medianOf(coreRs);
  const rawInkG = medianOf(coreGs);
  const rawInkB = medianOf(coreBs);
  const inkColor =
    rawInkR <= 26 && rawInkG <= 26 && rawInkB <= 26
      ? '#111827'
      : rawInkR >= 242 && rawInkG >= 242 && rawInkB >= 242
        ? '#FFFFFF'
        : rgbToHex(rawInkR, rawInkG, rawInkB);

  const inkW = maxInkX - minInkX + 1;
  const inkH = maxInkY - minInkY + 1;

  // 4. Stroke-Width Bold Detection (measure horizontal stroke run lengths across middle 60% of glyph height)
  const midY0 = minInkY + Math.floor(inkH * 0.2);
  const midY1 = Math.max(midY0 + 1, maxInkY - Math.floor(inkH * 0.2));
  const strokeLengths: number[] = [];

  for (let y = midY0; y <= midY1; y++) {
    let run = 0;
    for (let x = minInkX; x <= maxInkX + 1; x++) {
      const on = x <= maxInkX && inkMask[y * safeW + x] === 1;
      if (on) {
        run++;
      } else if (run > 0) {
        // Ignore wide horizontal bars (like top of T/E/F or underscores) when measuring stem thickness
        if (run <= inkH * 0.45) {
          strokeLengths.push(run);
        }
        run = 0;
      }
    }
  }

  const medianStrokePx = strokeLengths.length > 0 ? medianOf(strokeLengths) : inkH * 0.1;
  const strokeRatio = medianStrokePx / Math.max(4, inkH);
  const fontWeight: 'normal' | 'bold' = strokeRatio >= 0.145 ? 'bold' : 'normal';

  // 5. Monospace Detection via vertical column projection glyph pitch uniformity
  const colHasInk = new Uint8Array(inkW);
  for (let x = minInkX; x <= maxInkX; x++) {
    for (let y = minInkY; y <= maxInkY; y++) {
      if (inkMask[y * safeW + x]) {
        colHasInk[x - minInkX] = 1;
        break;
      }
    }
  }

  const glyphBlobs: Array<{ start: number; end: number; center: number; width: number }> = [];
  let inBlob = false;
  let blobStart = 0;
  for (let i = 0; i <= inkW; i++) {
    const on = i < inkW && colHasInk[i] === 1;
    if (on && !inBlob) {
      inBlob = true;
      blobStart = i;
    } else if (!on && inBlob) {
      inBlob = false;
      const end = i - 1;
      glyphBlobs.push({
        start: blobStart,
        end,
        center: (blobStart + end) * 0.5,
        width: end - blobStart + 1,
      });
    }
  }

  let monoScore = 0;
  if (glyphBlobs.length >= 6) {
    const pitches: number[] = [];
    for (let i = 1; i < glyphBlobs.length; i++) {
      pitches.push(glyphBlobs[i].center - glyphBlobs[i - 1].center);
    }
    const medPitch = medianOf(pitches);
    // Filter out inter-word spaces (> 1.55x median pitch) and merged kerning pairs (< 0.55x)
    const charPitches = pitches.filter((p) => p >= medPitch * 0.55 && p <= medPitch * 1.55);
    if (charPitches.length >= 5 && medPitch > 2) {
      const meanPitch = charPitches.reduce((s, v) => s + v, 0) / charPitches.length;
      const variance =
        charPitches.reduce((s, v) => s + (v - meanPitch) * (v - meanPitch), 0) / charPitches.length;
      const cv = Math.sqrt(variance) / Math.max(1e-3, meanPitch);
      // Verify the text mixes narrow/punctuation glyphs with wide glyphs so uniform strings don't false-positive
      const trimmed = text.replace(/\s+/g, '');
      const hasNarrow = /[ilI1!|.,:;'tfrj\-]/.test(trimmed);
      const hasWide = /[mwMWGDOQ0-9A-HK-Z]/.test(trimmed);
      if (hasNarrow && hasWide) {
        monoScore = Math.max(0, 1 - cv * 4); // cv <= 0.105 -> monoScore >= 0.58
      }
    }
  }

  // 6. Serif vs. Sans Detection using true alphabetic baseline projection (skipping descender tails like g/p/y)
  const rowInkCounts = new Int32Array(safeH);
  const lowerHalfStart = minInkY + Math.floor(inkH * 0.45);
  let maxLowerRowInk = 0;
  for (let y = lowerHalfStart; y <= maxInkY; y++) {
    let cnt = 0;
    for (let x = minInkX; x <= maxInkX; x++) {
      if (inkMask[y * safeW + x]) cnt++;
    }
    rowInkCounts[y] = cnt;
    if (cnt > maxLowerRowInk) maxLowerRowInk = cnt;
  }

  // Lowest row carrying >= 35% of peak lower-half ink density lands directly on the alphabetic baseline
  let baselineY = maxInkY;
  if (maxLowerRowInk >= 6) {
    for (let y = maxInkY; y >= lowerHalfStart; y--) {
      if (rowInkCounts[y] >= maxLowerRowInk * 0.35) {
        baselineY = y;
        break;
      }
    }
  }

  const capHeightEstimate = Math.max(6, baselineY - minInkY + 1);
  const baseBandH = Math.max(1, Math.floor(capHeightEstimate * 0.1));
  const baseY0 = Math.max(minInkY + 2, baselineY - baseBandH);
  const stemCheckY = Math.max(minInkY, baseY0 - Math.max(2, Math.floor(capHeightEstimate * 0.2)));
  const stemUpperY = Math.max(minInkY, stemCheckY - Math.max(1, Math.floor(capHeightEstimate * 0.12)));

  let baseInkCount = 0;
  let footFlareCount = 0;

  for (let y = baseY0; y <= baselineY; y++) {
    for (let x = minInkX + 1; x < maxInkX; x++) {
      if (!inkMask[y * safeW + x]) continue;
      baseInkCount++;
      // A serif foot extends horizontally beside a vertical stem: ink at baseline,
      // empty directly above at stemCheckY, with a vertical stem present at neighbor ±1..2px
      const aboveEmpty = inkMask[stemCheckY * safeW + x] === 0;
      const hasVerticalStemAt = (sx: number) =>
        inkMask[stemCheckY * safeW + sx] === 1 && inkMask[stemUpperY * safeW + sx] === 1;
      const neighborStem =
        hasVerticalStemAt(Math.max(minInkX, x - 2)) ||
        hasVerticalStemAt(Math.min(maxInkX, x + 2)) ||
        hasVerticalStemAt(Math.max(minInkX, x - 1)) ||
        hasVerticalStemAt(Math.min(maxInkX, x + 1));
      if (aboveEmpty && neighborStem) {
        footFlareCount++;
      }
    }
  }

  const serifScore = baseInkCount >= 12 ? footFlareCount / baseInkCount : 0;

  let fontFamily: 'sans' | 'serif' | 'mono' = 'sans';
  if (monoScore >= 0.58) {
    fontFamily = 'mono';
  } else if (serifScore >= 0.21) {
    fontFamily = 'serif';
  }

  // 7. Tight Cap-Height / Em-Height Font Size Estimate
  const hasDescenders = DESCENDER_REGEX.test(text);
  const hasAscendersOrCaps = ASCENDER_OR_CAP_REGEX.test(text);
  // Typical font metrics: Caps+Descenders ~= 0.95em, Caps-only ~= 0.72em, x-height-only ~= 0.53em
  const emRatio =
    hasAscendersOrCaps && hasDescenders
      ? 0.94
      : hasAscendersOrCaps
        ? 0.72
        : hasDescenders
          ? 0.74
          : 0.54;

  const inkHeightPt = (inkH / Math.max(1, pageHeightPx)) * pageHeightPt;
  const estimatedFontSizePt = Math.max(7, Math.min(64, Math.round((inkHeightPt / emRatio) * 10) / 10));

  return {
    inkColor,
    backgroundColor,
    hasGradientBackground,
    fontWeight,
    fontFamily,
    estimatedFontSizePt,
    inkBoundsPx: {
      x: minInkX,
      y: minInkY,
      w: inkW,
      h: inkH,
    },
    metrics: {
      strokeRatio: Math.round(strokeRatio * 1000) / 1000,
      serifScore: Math.round(serifScore * 1000) / 1000,
      monoScore: Math.round(monoScore * 1000) / 1000,
      borderSpread,
    },
  };
}

/**
 * Calibrates fontSizePt so canvas-measured text width matches the actual measured glyph ink width
 * on the original scan/screenshot (clamped safely against OCR typos or outlier boxes).
 */
export function calibrateFontSizeToInkWidth(params: {
  initialFontSizePt: number;
  measuredTextWidthPxAtInitial: number;
  targetInkWidthPx: number;
  minPt?: number;
  maxPt?: number;
}): number {
  const {
    initialFontSizePt,
    measuredTextWidthPxAtInitial,
    targetInkWidthPx,
    minPt = 7,
    maxPt = 72,
  } = params;

  if (
    !Number.isFinite(measuredTextWidthPxAtInitial) ||
    measuredTextWidthPxAtInitial <= 4 ||
    !Number.isFinite(targetInkWidthPx) ||
    targetInkWidthPx <= 4
  ) {
    return Math.round(Math.max(minPt, Math.min(maxPt, initialFontSizePt)));
  }

  const rawRatio = targetInkWidthPx / measuredTextWidthPxAtInitial;
  // Clamp adjustment ratio cleanly to [0.76, 1.32] so partial OCR reads can't explode font size
  const clampedRatio = Math.max(0.76, Math.min(1.32, rawRatio));
  // Blend 80% width-fit + 20% height-fit for natural optical rhythm
  const blended = initialFontSizePt * (0.2 + 0.8 * clampedRatio);
  return Math.max(minPt, Math.min(maxPt, Math.round(blended * 2) / 2));
}

/**
 * Generates a reconstructed gradient/surface RGBA backdrop for an edit-text region so
 * editing text over colored gradients or shaded UI cards leaves zero flat rectangle seams.
 */
export function buildReconstructedEditBackdropRgba(params: {
  canvasRgba: Uint8ClampedArray | Uint8Array;
  canvasW: number;
  canvasH: number;
  rectPx: { x: number; y: number; w: number; h: number };
}): { rgba: Uint8ClampedArray; width: number; height: number } {
  const { canvasRgba, canvasW, canvasH, rectPx } = params;
  const pad = 12;
  const cx0 = Math.max(0, Math.floor(rectPx.x) - pad);
  const cy0 = Math.max(0, Math.floor(rectPx.y) - pad);
  const cx1 = Math.min(canvasW, Math.ceil(rectPx.x + rectPx.w) + pad);
  const cy1 = Math.min(canvasH, Math.ceil(rectPx.y + rectPx.h) + pad);

  const crop = cropRgbaRegion(canvasRgba, canvasW, canvasH, {
    x: cx0,
    y: cy0,
    w: Math.max(4, cx1 - cx0),
    h: Math.max(4, cy1 - cy0),
  });

  const maskOffsetX = Math.max(0, Math.floor(rectPx.x) - cx0);
  const maskOffsetY = Math.max(0, Math.floor(rectPx.y) - cy0);
  const maskW = Math.max(2, Math.min(crop.width - maskOffsetX, Math.ceil(rectPx.w)));
  const maskH = Math.max(2, Math.min(crop.height - maskOffsetY, Math.ceil(rectPx.h)));

  const eraseMask = buildRectEraseMaskAlpha(crop.width, crop.height, {
    x: maskOffsetX,
    y: maskOffsetY,
    w: maskW,
    h: maskH,
  });

  const reconstructed = reconstructMaskedPatchFallback(
    crop.rgba,
    eraseMask,
    crop.width,
    crop.height,
    20
  );

  const tight = cropRgbaRegion(reconstructed, crop.width, crop.height, {
    x: maskOffsetX,
    y: maskOffsetY,
    w: maskW,
    h: maskH,
  });

  return { rgba: tight.rgba, width: tight.width, height: tight.height };
}
