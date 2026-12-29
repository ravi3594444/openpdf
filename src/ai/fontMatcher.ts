import { rgbToHex } from '../pdf/textLayout';
import { applyHorizontalSubpixelStrokeDelta } from './fontPredictor';

export interface CleanInkExtraction {
  /** Exact peak-contrast core ink color (zero anti-alias washout) */
  inkColor: string;
  inkRgb: [number, number, number];
  /** Outlier-trimmed dominant background color */
  backgroundColor: string;
  bgRgb: [number, number, number];
  /** True only when inlier perimeter pixels show a genuine directional gradient ramp */
  hasGradientBackground: boolean;
  /** Tight foreground ink bounding box inside crop (px) */
  inkBoundsPx: { x: number; y: number; w: number; h: number };
  /** Soft 0..1 anti-aliased alpha mask at tight inkBoundsPx size (w * h) */
  tightAlphaMask: Float32Array;
  /** Binary vertical column ink projection across inkBoundsPx.w */
  inkColHasInk: Uint8Array;
  /** Estimated italic lean ratio (> 0.08 indicates right-leaning italic strokes) */
  italicSlantScore: number;
  /** Ink fill density inside tight box (mean alpha) */
  inkDensity: number;
  /** Horizontal stroke-width-to-cap-height ratio */
  strokeRatio: number;
  /** Measured anti-aliasing edge softness of source glyphs in native pixels (0..0.75) */
  edgeSoftnessPx: number;
  /** Measured subtle background grain amplitude (0..2.2 RGB) */
  bgGrainAmp: number;
  /** Detected LCD/ClearType horizontal subpixel layout ('rgb' | 'bgr' | 'none') */
  subpixelOrder: 'none' | 'rgb' | 'bgr';
  /** Measured LCD/ClearType horizontal subpixel fringe strength in [0, 1] */
  subpixelStrength: number;
  /** Median foreground pixel contrast relative to peak ink contrast (p50 / p98), for exact brightness matching */
  coreMedianContrastRatio: number;
  /** Upper-core foreground pixel contrast relative to peak ink contrast (p80 / p98) */
  coreUpperContrastRatio: number;
  /** Measured optical pixel upscale factor (>1 when screenshot itself was upscaled/zoomed before upload) */
  effectiveUpscaleFactor: number;
}

export interface FontTemplateScore {
  /** Combined similarity score in [0, 1] */
  score: number;
  /** Best aligned soft cosine/Tanimoto overlap */
  overlap: number;
  /** Aspect ratio similarity */
  aspectScore: number;
  /** Ink density / weight similarity */
  densityScore: number;
}

export interface CommonPrefixEditPlan {
  /** True when a meaningful prefix can be preserved directly as original screenshot pixels */
  canPreservePrefix: boolean;
  preservedPrefix: string;
  replacementSuffix: string;
  /** X split coordinate inside tight inkBoundsPx (0..inkW), snapped to an inter-glyph zero-ink gap */
  splitInkX: number;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Extracts clean foreground ink alpha mask, true peak-contrast core ink RGB (immune to
 * anti-aliasing washout), outlier-trimmed background color (immune to nearby UI borders),
 * and smooth directional gradient detection.
 */
export function extractCleanInkMaskAndColors(params: {
  cropRgba: Uint8ClampedArray | Uint8Array;
  cropW: number;
  cropH: number;
  /** Optional inner text-run box inside crop so background sampling stays inside tight buttons/cells */
  runBoxInCrop?: { x: number; y: number; w: number; h: number };
}): CleanInkExtraction {
  const { cropRgba, cropW, cropH, runBoxInCrop } = params;
  const W = Math.max(4, Math.floor(cropW));
  const H = Math.max(4, Math.floor(cropH));

  // 1. Sample 2px perimeter ring tightly hugging runBoxInCrop (stays inside colored buttons/pills/table cells!)
  //    or outer crop perimeter when runBoxInCrop is omitted
  const rx0 = runBoxInCrop ? Math.max(0, Math.floor(runBoxInCrop.x) - 2) : 0;
  const ry0 = runBoxInCrop ? Math.max(0, Math.floor(runBoxInCrop.y) - 2) : 0;
  const rx1 = runBoxInCrop ? Math.min(W - 1, Math.ceil(runBoxInCrop.x + runBoxInCrop.w) + 1) : W - 1;
  const ry1 = runBoxInCrop ? Math.min(H - 1, Math.ceil(runBoxInCrop.y + runBoxInCrop.h) + 1) : H - 1;

  const rawBorder: Array<{ x: number; y: number; r: number; g: number; b: number }> = [];
  for (let y = ry0; y <= ry1; y++) {
    for (let x = rx0; x <= rx1; x++) {
      if (x >= rx0 + 2 && x <= rx1 - 2 && y >= ry0 + 2 && y <= ry1 - 2) continue;
      const p = (y * W + x) * 4;
      if (cropRgba[p + 3] < 180) continue;
      rawBorder.push({ x, y, r: cropRgba[p], g: cropRgba[p + 1], b: cropRgba[p + 2] });
    }
  }

  const roughR = rawBorder.length > 0 ? medianOf(rawBorder.map((p) => p.r)) : 255;
  const roughG = rawBorder.length > 0 ? medianOf(rawBorder.map((p) => p.g)) : 255;
  const roughB = rawBorder.length > 0 ? medianOf(rawBorder.map((p) => p.b)) : 255;

  // Keep inlier background pixels within 56 Euclidean RGB distance of median (allows smooth gradients, rejects sudden borders)
  const inliers = rawBorder.filter(
    (p) => Math.hypot(p.r - roughR, p.g - roughG, p.b - roughB) <= 56
  );
  const bgPool = inliers.length >= 8 ? inliers : rawBorder;

  const bgR = bgPool.length > 0 ? medianOf(bgPool.map((p) => p.r)) : 255;
  const bgG = bgPool.length > 0 ? medianOf(bgPool.map((p) => p.g)) : 255;
  const bgB = bgPool.length > 0 ? medianOf(bgPool.map((p) => p.b)) : 255;

  // Measure smooth directional ramp across left/right and top/bottom inliers of the sampled
  // [rx0..rx1, ry0..ry1] perimeter ring (NOT full crop W/H, so shorter words inside wider crops
  // still populate all four side pools accurately!)
  const ringW = Math.max(1, rx1 - rx0);
  const ringH = Math.max(1, ry1 - ry0);
  const leftPool = bgPool.filter((p) => p.x <= rx0 + ringW * 0.25);
  const rightPool = bgPool.filter((p) => p.x >= rx0 + ringW * 0.75);
  const topPool = bgPool.filter((p) => p.y <= ry0 + ringH * 0.35);
  const botPool = bgPool.filter((p) => p.y >= ry0 + ringH * 0.65);

  const lR = leftPool.length >= 3 ? medianOf(leftPool.map((p) => p.r)) : bgR;
  const lG = leftPool.length >= 3 ? medianOf(leftPool.map((p) => p.g)) : bgG;
  const lB = leftPool.length >= 3 ? medianOf(leftPool.map((p) => p.b)) : bgB;

  const rR = rightPool.length >= 3 ? medianOf(rightPool.map((p) => p.r)) : bgR;
  const rG = rightPool.length >= 3 ? medianOf(rightPool.map((p) => p.g)) : bgG;
  const rB = rightPool.length >= 3 ? medianOf(rightPool.map((p) => p.b)) : bgB;

  const tR = topPool.length >= 3 ? medianOf(topPool.map((p) => p.r)) : bgR;
  const tG = topPool.length >= 3 ? medianOf(topPool.map((p) => p.g)) : bgG;
  const tB = topPool.length >= 3 ? medianOf(topPool.map((p) => p.b)) : bgB;

  const bR = botPool.length >= 3 ? medianOf(botPool.map((p) => p.r)) : bgR;
  const bG = botPool.length >= 3 ? medianOf(botPool.map((p) => p.g)) : bgG;
  const bB = botPool.length >= 3 ? medianOf(botPool.map((p) => p.b)) : bgB;

  const horizRamp = Math.hypot(rR - lR, rG - lG, rB - lB);
  const vertRamp = Math.hypot(bR - tR, bG - tG, bB - tB);
  // Euclidean norm across the perimeter-ring 75%/65% medians catches subtle & diagonal gradients
  // (~12+ RGB across the word box => hypot >= 8.5) while keeping flat/noisy backgrounds
  // (median noise <= 2 RGB => hypot <= 2.8 << 8.5) strictly non-gradient.
  const hasGradientBackground = Math.hypot(horizRamp, vertRamp) >= 8.5;
  const isDiagonalGradient = hasGradientBackground && horizRamp >= 4.5 && vertRamp >= 4.5;

  const isNearWhiteBg = !hasGradientBackground && bgR >= 248 && bgG >= 248 && bgB >= 248;
  const backgroundColor = isNearWhiteBg ? '#FFFFFF' : rgbToHex(bgR, bgG, bgB);

  // 2. Compute per-pixel distance from local smooth background.
  //    When runBoxInCrop is known, sample interiorDists strictly inside the text run box so
  //    neighboring avatars, badges, bubble edges, or adjacent higher-contrast message lines
  //    can NEVER inflate peakDist or steal ink color!
  const distMap = new Float32Array(W * H);
  const interiorDists: number[] = [];
  const runX0 = runBoxInCrop ? Math.max(0, Math.floor(runBoxInCrop.x)) : 2;
  const runY0 = runBoxInCrop ? Math.max(0, Math.floor(runBoxInCrop.y)) : 2;
  const runX1 = runBoxInCrop ? Math.min(W - 1, Math.ceil(runBoxInCrop.x + runBoxInCrop.w) - 1) : W - 3;
  const runY1 = runBoxInCrop ? Math.min(H - 1, Math.ceil(runBoxInCrop.y + runBoxInCrop.h) - 1) : H - 3;

  for (let y = 0; y < H; y++) {
    const ty = Math.max(-0.5, Math.min(1.5, (y - ry0) / ringH));
    for (let x = 0; x < W; x++) {
      const tx = Math.max(-0.5, Math.min(1.5, (x - rx0) / ringW));
      let localBgR = bgR;
      let localBgG = bgG;
      let localBgB = bgB;

      if (hasGradientBackground) {
        if (isDiagonalGradient) {
          localBgR = Math.max(0, Math.min(255, bgR + (rR - lR) * (tx - 0.5) + (bR - tR) * (ty - 0.5)));
          localBgG = Math.max(0, Math.min(255, bgG + (rG - lG) * (tx - 0.5) + (bG - tG) * (ty - 0.5)));
          localBgB = Math.max(0, Math.min(255, bgB + (rB - lB) * (tx - 0.5) + (bB - tB) * (ty - 0.5)));
        } else if (horizRamp >= vertRamp) {
          localBgR = Math.max(0, Math.min(255, lR + (rR - lR) * tx));
          localBgG = Math.max(0, Math.min(255, lG + (rG - lG) * tx));
          localBgB = Math.max(0, Math.min(255, lB + (rB - lB) * tx));
        } else {
          localBgR = Math.max(0, Math.min(255, tR + (bR - tR) * ty));
          localBgG = Math.max(0, Math.min(255, tG + (bG - tG) * ty));
          localBgB = Math.max(0, Math.min(255, tB + (bB - tB) * ty));
        }
      }

      const idx = y * W + x;
      const p = idx * 4;
      const d = Math.hypot(
        cropRgba[p] - localBgR,
        cropRgba[p + 1] - localBgG,
        cropRgba[p + 2] - localBgB
      );
      distMap[idx] = d;
      if (x >= runX0 && x <= runX1 && y >= runY0 && y <= runY1 && d >= 18) {
        interiorDists.push(d);
      }
    }
  }

  if (interiorDists.length < 6) {
    const bgLum = (0.299 * bgR + 0.587 * bgG + 0.114 * bgB) / 255;
    const fallbackRgb: [number, number, number] = bgLum < 0.45 ? [255, 255, 255] : [17, 24, 39];
    return {
      inkColor: bgLum < 0.45 ? '#FFFFFF' : '#111827',
      inkRgb: fallbackRgb,
      backgroundColor,
      bgRgb: [bgR, bgG, bgB],
      hasGradientBackground,
      inkBoundsPx: { x: 0, y: 0, w: W, h: H },
      tightAlphaMask: new Float32Array(W * H),
      inkColHasInk: new Uint8Array(W),
      italicSlantScore: 0,
      inkDensity: 0,
      strokeRatio: 0.1,
      edgeSoftnessPx: 0.15,
      bgGrainAmp: 0,
      subpixelOrder: 'none',
      subpixelStrength: 0,
      coreMedianContrastRatio: 0.85,
      coreUpperContrastRatio: 0.96,
      effectiveUpscaleFactor: 1.0,
    };
  }

  interiorDists.sort((a, b) => a - b);
  // 98th percentile avoids single hot pixel distortion while tracking true core stroke contrast
  const peakDist = interiorDists[Math.min(interiorDists.length - 1, Math.floor(interiorDists.length * 0.98))];
  const inkThresh = Math.max(24, peakDist * 0.30);

  // 3. Peak-Contrast Core Ink Color + Connected-Component Neighbor-Line Rejection
  const rawBinMask = new Uint8Array(W * H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      if (distMap[idx] >= inkThresh) {
        rawBinMask[idx] = 1;
      }
    }
  }

  // Filter connected components so stray ascenders/descenders from adjacent lines,
  // circular avatars on the left, badges/timestamps on the right, or chat bubble borders
  // poking into the crop margin are NEVER merged into this line's ink color or bounds!
  const binMask = new Uint8Array(W * H);
  const visited = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  const keptComponents: Array<{
    pixels: number[];
    insideFrac: number;
    touchesAnyEdge: boolean;
  }> = [];

  const allowX0 = runBoxInCrop ? Math.max(0, runX0 - 2) : 0;
  const allowY0 = runBoxInCrop ? Math.max(0, runY0 - 2) : 0;
  const allowX1 = runBoxInCrop ? Math.min(W - 1, runX1 + 2) : W - 1;
  const allowY1 = runBoxInCrop ? Math.min(H - 1, runY1 + 2) : H - 1;

  for (let startIdx = 0; startIdx < W * H; startIdx++) {
    if (!rawBinMask[startIdx] || visited[startIdx]) continue;
    let head = 0;
    let tail = 0;
    visited[startIdx] = 1;
    queue[tail++] = startIdx;
    const compPixels: number[] = [];

    let cMinX = W;
    let cMaxX = -1;
    let cMinY = H;
    let cMaxY = -1;
    let cSumY = 0;
    let insideCount = 0;
    let touchesTopEdge = false;
    let touchesBotEdge = false;
    let touchesLeftEdge = false;
    let touchesRightEdge = false;

    while (head < tail) {
      const curr = queue[head++];
      compPixels.push(curr);
      const cy = Math.floor(curr / W);
      const cx = curr - cy * W;
      if (cx < cMinX) cMinX = cx;
      if (cx > cMaxX) cMaxX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cy > cMaxY) cMaxY = cy;
      cSumY += cy;
      if (cx >= allowX0 && cx <= allowX1 && cy >= allowY0 && cy <= allowY1) {
        insideCount++;
      }
      if (cy <= 1) touchesTopEdge = true;
      if (cy >= H - 2) touchesBotEdge = true;
      if (cx <= 1) touchesLeftEdge = true;
      if (cx >= W - 2) touchesRightEdge = true;

      // 4-connected neighbors
      if (cx > 0 && rawBinMask[curr - 1] && !visited[curr - 1]) {
        visited[curr - 1] = 1;
        queue[tail++] = curr - 1;
      }
      if (cx + 1 < W && rawBinMask[curr + 1] && !visited[curr + 1]) {
        visited[curr + 1] = 1;
        queue[tail++] = curr + 1;
      }
      if (cy > 0 && rawBinMask[curr - W] && !visited[curr - W]) {
        visited[curr - W] = 1;
        queue[tail++] = curr - W;
      }
      if (cy + 1 < H && rawBinMask[curr + W] && !visited[curr + W]) {
        visited[curr + W] = 1;
        queue[tail++] = curr + W;
      }
    }

    const compH = cMaxY - cMinY + 1;
    const meanY = cSumY / Math.max(1, compPixels.length);
    const insideFrac = insideCount / Math.max(1, compPixels.length);
    const touchesAnyEdge = touchesTopEdge || touchesBotEdge || touchesLeftEdge || touchesRightEdge;

    // Reject foreign neighboring-line ink fragments stuck strictly to the extreme top/bottom border
    const isForeignTopFragment = touchesTopEdge && cMaxY < H * 0.28 && compH < H * 0.34;
    const isForeignBotFragment = touchesBotEdge && cMinY > H * 0.72 && compH < H * 0.34;
    const isTinyBorderSpeck =
      (touchesTopEdge || touchesBotEdge) &&
      compPixels.length <= 6 &&
      (meanY < H * 0.16 || meanY > H * 0.84);

    // Reject foreign avatars, icons, badges, bubble walls, or neighboring lines outside runBoxInCrop
    const isOutsideRunBox =
      runBoxInCrop != null &&
      (insideFrac < 0.38 ||
        (touchesLeftEdge && cMaxX <= runX0 + 1) ||
        (touchesRightEdge && cMinX >= runX1 - 1) ||
        (touchesTopEdge && cMaxY <= runY0 + 1) ||
        (touchesBotEdge && cMinY >= runY1 - 1));

    if (isForeignTopFragment || isForeignBotFragment || isTinyBorderSpeck || isOutsideRunBox) {
      continue;
    }

    keptComponents.push({ pixels: compPixels, insideFrac, touchesAnyEdge });
    for (let k = 0; k < compPixels.length; k++) {
      binMask[compPixels[k]] = 1;
    }
  }

  // 3b. Dominant RGB-ray clustering: every true glyph pixel of a single-color text run lies
  //     along the same RGB direction vector (p - bg) from the background. Computing the dominant
  //     direction from the middle-to-upper (p45..p90) pixels inside runBoxInCrop makes colored
  //     sender names (teal/orange/blue/purple/pink) 100% immune to stray higher-contrast pixels
  //     from an adjacent black/white message line, avatar, or verified badge!
  const rayCandidates: Array<{ d: number; dr: number; dg: number; db: number }> = [];
  for (let i = 0; i < keptComponents.length; i++) {
    const comp = keptComponents[i];
    for (let k = 0; k < comp.pixels.length; k++) {
      const idx = comp.pixels[k];
      const cy = Math.floor(idx / W);
      const cx = idx - cy * W;
      if (runBoxInCrop && (cx < allowX0 || cx > allowX1 || cy < allowY0 || cy > allowY1)) continue;
      const d = distMap[idx];
      if (d < inkThresh) continue;
      const p = idx * 4;
      rayCandidates.push({
        d,
        dr: cropRgba[p] - bgR,
        dg: cropRgba[p + 1] - bgG,
        db: cropRgba[p + 2] - bgB,
      });
    }
  }

  let domUx = 0;
  let domUy = 0;
  let domUz = 0;
  let hasDomRay = false;

  if (rayCandidates.length >= 8) {
    rayCandidates.sort((a, b) => a.d - b.d);
    const rStart = Math.floor(rayCandidates.length * 0.45);
    const rEnd = Math.max(rStart + 3, Math.floor(rayCandidates.length * 0.92));
    const midSlice = rayCandidates.slice(rStart, rEnd);
    const mDr = medianOf(midSlice.map((c) => c.dr));
    const mDg = medianOf(midSlice.map((c) => c.dg));
    const mDb = medianOf(midSlice.map((c) => c.db));
    const mNorm = Math.hypot(mDr, mDg, mDb);
    if (mNorm >= 20) {
      domUx = mDr / mNorm;
      domUy = mDg / mNorm;
      domUz = mDb / mNorm;
      hasDomRay = true;
    }
  }

  // Drop perimeter/partial components whose ink color direction strongly disagrees with the
  // line's dominant RGB ray (e.g. a black message ascender or blue badge touching a teal name!)
  if (hasDomRay && keptComponents.length >= 2) {
    for (let i = 0; i < keptComponents.length; i++) {
      const comp = keptComponents[i];
      if (!comp.touchesAnyEdge && comp.insideFrac >= 0.85) continue;
      if (comp.pixels.length < 4) continue;
      const cDrs: number[] = [];
      const cDgs: number[] = [];
      const cDbs: number[] = [];
      for (let k = 0; k < comp.pixels.length; k++) {
        const p = comp.pixels[k] * 4;
        cDrs.push(cropRgba[p] - bgR);
        cDgs.push(cropRgba[p + 1] - bgG);
        cDbs.push(cropRgba[p + 2] - bgB);
      }
      const cDr = medianOf(cDrs);
      const cDg = medianOf(cDgs);
      const cDb = medianOf(cDbs);
      const cNorm = Math.hypot(cDr, cDg, cDb);
      if (cNorm >= 20) {
        const cosAlign = (cDr * domUx + cDg * domUy + cDb * domUz) / cNorm;
        if (cosAlign < 0.92) {
          for (let k = 0; k < comp.pixels.length; k++) {
            binMask[comp.pixels[k]] = 0;
          }
        }
      }
    }
  }

  const fgPixels: Array<{ d: number; r: number; g: number; b: number; rayDot: number }> = [];
  let minInkX = W;
  let maxInkX = -1;
  let minInkY = H;
  let maxInkY = -1;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      if (binMask[idx]) {
        if (x < minInkX) minInkX = x;
        if (x > maxInkX) maxInkX = x;
        if (y < minInkY) minInkY = y;
        if (y > maxInkY) maxInkY = y;
        const p = idx * 4;
        const r = cropRgba[p];
        const g = cropRgba[p + 1];
        const b = cropRgba[p + 2];
        let rayDot = 1;
        if (hasDomRay) {
          const dr = r - bgR;
          const dg = g - bgG;
          const db = b - bgB;
          const n = Math.hypot(dr, dg, db);
          rayDot = n >= 16 ? (dr * domUx + dg * domUy + db * domUz) / n : 0;
        }
        fgPixels.push({ d: distMap[idx], r, g, b, rayDot });
      }
    }
  }

  if (maxInkX <= minInkX || maxInkY <= minInkY || fgPixels.length < 4) {
    const bgLum = (0.299 * bgR + 0.587 * bgG + 0.114 * bgB) / 255;
    const fallbackRgb: [number, number, number] = bgLum < 0.45 ? [255, 255, 255] : [17, 24, 39];
    return {
      inkColor: bgLum < 0.45 ? '#FFFFFF' : '#111827',
      inkRgb: fallbackRgb,
      backgroundColor,
      bgRgb: [bgR, bgG, bgB],
      hasGradientBackground,
      inkBoundsPx: { x: 0, y: 0, w: W, h: H },
      tightAlphaMask: new Float32Array(W * H),
      inkColHasInk: new Uint8Array(W),
      italicSlantScore: 0,
      inkDensity: 0,
      strokeRatio: 0.1,
      edgeSoftnessPx: 0.15,
      bgGrainAmp: 0,
      subpixelOrder: 'none',
      subpixelStrength: 0,
      coreMedianContrastRatio: 0.85,
      coreUpperContrastRatio: 0.96,
      effectiveUpscaleFactor: 1.0,
    };
  }

  const inkW = maxInkX - minInkX + 1;
  const inkH = maxInkY - minInkY + 1;

  // Detect JPEG DCT mosquito ringing in background pixels >=2px away from glyph strokes:
  // crisp PNGs (solid or smooth gradient) have near-zero halo residual outside the 1px AA fringe,
  // whereas JPEG q=0.55..0.85 creates 8x8 DCT ringing halos (d = 4..26) AND Gibbs overshoot spikes
  // in the top 1..3% of ink pixels (e.g. #111827 -> #000000 or #FACC15 -> #FFF355).
  let ringSampleTotal = 0;
  let ringSampleNoisy = 0;
  const ringX0 = Math.max(1, minInkX - 2);
  const ringY0 = Math.max(1, minInkY - 2);
  const ringX1 = Math.min(W - 2, maxInkX + 2);
  const ringY1 = Math.min(H - 2, maxInkY + 2);
  for (let y = ringY0; y <= ringY1; y++) {
    for (let x = ringX0; x <= ringX1; x++) {
      const idx = y * W + x;
      if (
        rawBinMask[idx] ||
        rawBinMask[idx - 1] ||
        rawBinMask[idx + 1] ||
        rawBinMask[idx - W] ||
        rawBinMask[idx + W] ||
        rawBinMask[idx - W - 1] ||
        rawBinMask[idx - W + 1] ||
        rawBinMask[idx + W - 1] ||
        rawBinMask[idx + W + 1]
      ) {
        continue;
      }
      ringSampleTotal++;
      const d = distMap[idx];
      if (d >= 4 && d < inkThresh) {
        ringSampleNoisy++;
      }
    }
  }
  const jpegRingFrac = ringSampleTotal >= 12 ? ringSampleNoisy / ringSampleTotal : 0;
  const hasJpegRinging = jpegRingFrac >= 0.14;

  // Sort foreground pixels by contrast descending, preferring dominant RGB-ray inliers
  // (cos >= 0.96, <=16deg) so touching higher-contrast black/white strokes (e.g. #000000
  // vs #00A884 teal has cos=0.907) can NEVER hijack colored sender/UI ink!
  const rayInliers = hasDomRay ? fgPixels.filter((p) => p.rayDot >= 0.96) : fgPixels;
  const colorPool = rayInliers.length >= Math.max(6, Math.floor(fgPixels.length * 0.25)) ? rayInliers : fgPixels;
  colorPool.sort((a, b) => b.d - a.d);
  fgPixels.sort((a, b) => b.d - a.d);
  // On JPEG-ringed crops, skip the top 3..4% Gibbs DCT overshoot spike and sample the true stroke interior (p96..p88);
  // on crisp PNGs, preserve tight peak-core sampling (p99.6..p94) so thin 1px strokes never wash out.
  const skipFrac = hasJpegRinging
    ? (inkH < 13 ? 0.025 : 0.04)
    : (inkH < 20 ? 0.002 : 0.004);
  const endFrac = hasJpegRinging
    ? (inkH < 13 ? 0.08 : 0.13)
    : (inkH < 20 ? 0.025 : inkH < 26 ? 0.05 : 0.06);
  const skipTop = Math.floor(colorPool.length * skipFrac);
  const coreEnd = Math.max(skipTop + 3, Math.min(colorPool.length, Math.floor(colorPool.length * endFrac)));
  const coreSlice = colorPool.slice(skipTop, coreEnd);

  let inkR = Math.round(medianOf(coreSlice.map((p) => p.r)));
  let inkG = Math.round(medianOf(coreSlice.map((p) => p.g)));
  let inkB = Math.round(medianOf(coreSlice.map((p) => p.b)));

  // Preserve genuine dark-mode UI text grays (#CCCCCC..#E8E8E8) faithfully without artificial brightening
  // (boosting >=230 by +12 previously made edited 11-14px dark-mode text look shinier than untouched neighbors!).
  const bgLum = (0.299 * bgR + 0.587 * bgG + 0.114 * bgB) / 255;
  const inkSpread = Math.max(inkR, inkG, inkB) - Math.min(inkR, inkG, inkB);
  if (bgLum < 0.35 && inkH <= 10 && inkSpread <= 8 && inkR >= 240 && inkG >= 240 && inkB >= 240) {
    inkR = Math.min(250, inkR + 4);
    inkG = Math.min(250, inkG + 4);
    inkB = Math.min(250, inkB + 4);
  }

  // Measure source perceptual stroke contrast distribution (median p50 & upper p80 vs peak p98)
  // so composited glyphs match the exact luminance weight of untouched ClearType/Retina text!
  const p98Dist = fgPixels[Math.min(fgPixels.length - 1, Math.floor(fgPixels.length * 0.02))].d;
  const p80Dist = fgPixels[Math.min(fgPixels.length - 1, Math.floor(fgPixels.length * 0.2))].d;
  const p50Dist = fgPixels[Math.min(fgPixels.length - 1, Math.floor(fgPixels.length * 0.5))].d;
  const coreMedianContrastRatio = Math.max(
    0.45,
    Math.min(1, Math.round((p50Dist / Math.max(16, p98Dist)) * 1000) / 1000)
  );
  const coreUpperContrastRatio = Math.max(
    0.65,
    Math.min(1, Math.round((p80Dist / Math.max(16, p98Dist)) * 1000) / 1000)
  );

  // Snap only extreme pure black (<=5) and pure white (>=251) so nuanced UI shades (#080C0F, #F4F4F4, #F8FAFC)
  // preserve their exact measured shade instead of turning harsh/shiny.
  const inkColor =
    inkR <= 5 && inkG <= 5 && inkB <= 5
      ? '#000000'
      : inkR >= 251 && inkG >= 251 && inkB >= 251
        ? '#FFFFFF'
        : rgbToHex(inkR, inkG, inkB);

  // 4. Build tight anti-aliased alpha mask (0..1) and column projection (excluding rejected foreign pixels!)
  const tightAlphaMask = new Float32Array(inkW * inkH);
  const inkColHasInk = new Uint8Array(inkW);
  const denom = Math.max(16, peakDist * 0.96 - inkThresh * 0.28);
  let alphaSum = 0;

  for (let y = 0; y < inkH; y++) {
    for (let x = 0; x < inkW; x++) {
      const idx = (minInkY + y) * W + (minInkX + x);
      // Only include alpha near accepted target-line ink so foreign neighbor strokes stay 0
      const hasAcceptedNear =
        binMask[idx] ||
        (minInkX + x > 0 && binMask[idx - 1]) ||
        (minInkX + x + 1 < W && binMask[idx + 1]) ||
        (minInkY + y > 0 && binMask[idx - W]) ||
        (minInkY + y + 1 < H && binMask[idx + W]);
      const d = hasAcceptedNear ? distMap[idx] : 0;
      const a = hasAcceptedNear ? Math.max(0, Math.min(1, (d - inkThresh * 0.28) / denom)) : 0;
      tightAlphaMask[y * inkW + x] = a;
      alphaSum += a;
      if (binMask[idx]) {
        inkColHasInk[x] = 1;
      }
    }
  }
  const inkDensity = alphaSum / Math.max(1, inkW * inkH);

  // 5. Measure horizontal stroke thickness ratio
  const midY0 = Math.floor(inkH * 0.2);
  const midY1 = Math.max(midY0 + 1, inkH - 1 - Math.floor(inkH * 0.2));
  const strokeRuns: number[] = [];
  for (let y = midY0; y <= midY1; y++) {
    let run = 0;
    for (let x = 0; x <= inkW; x++) {
      const on = x < inkW && tightAlphaMask[y * inkW + x] >= 0.45;
      if (on) {
        run++;
      } else if (run > 0) {
        if (run <= inkH * 0.45) strokeRuns.push(run);
        run = 0;
      }
    }
  }
  const medianStrokePx = strokeRuns.length > 0 ? medianOf(strokeRuns) : inkH * 0.1;
  const strokeRatio = medianStrokePx / Math.max(4, inkH);

  // 6. Measure italic slant score by comparing top-third vs bottom-third horizontal centroid per glyph blob
  const slants: number[] = [];
  let inBlob = false;
  let bStart = 0;
  for (let x = 0; x <= inkW; x++) {
    const on = x < inkW && inkColHasInk[x] === 1;
    if (on && !inBlob) {
      inBlob = true;
      bStart = x;
    } else if (!on && inBlob) {
      inBlob = false;
      const bEnd = x - 1;
      if (bEnd - bStart + 1 >= 3 && bEnd - bStart + 1 <= inkH * 1.4) {
        let topSumX = 0;
        let topW = 0;
        let botSumX = 0;
        let botW = 0;
        const topLim = Math.floor(inkH * 0.38);
        const botStart = Math.floor(inkH * 0.62);
        for (let bx = bStart; bx <= bEnd; bx++) {
          for (let by = 0; by < topLim; by++) {
            const a = tightAlphaMask[by * inkW + bx];
            topSumX += bx * a;
            topW += a;
          }
          for (let by = botStart; by < inkH; by++) {
            const a = tightAlphaMask[by * inkW + bx];
            botSumX += bx * a;
            botW += a;
          }
        }
        if (topW > 1.5 && botW > 1.5) {
          const shift = topSumX / topW - botSumX / botW;
          slants.push(shift / Math.max(6, inkH * 0.65));
        }
      }
    }
  }
  const italicSlantScore = slants.length >= 3 ? medianOf(slants) : 0;

  // 7. Measure source raster edge softness (anti-aliasing fringe vs solid core) & clean background grain
  let fringePxCount = 0;
  let corePxCount = 0;
  for (let i = 0; i < tightAlphaMask.length; i++) {
    const a = tightAlphaMask[i];
    if (a >= 0.78) corePxCount++;
    else if (a >= 0.15) fringePxCount++;
  }
  const fringeRatio = fringePxCount / Math.max(4, corePxCount + fringePxCount);
  // Crisp Retina/vector text has low fringe ratio (~0.25); softer 1080p/JPEG screenshots have higher (~0.55+)
  const edgeSoftnessPx = Math.max(0, Math.min(0.68, Math.round(Math.max(0, fringeRatio - 0.34) * 1.45 * 100) / 100));

  const grainDiffs: number[] = [];
  for (let i = 1; i < bgPool.length; i++) {
    const a = bgPool[i - 1];
    const b = bgPool[i];
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1) {
      const diff = (Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b)) / 3;
      if (diff <= 8) grainDiffs.push(diff);
    }
  }
  const bgGrainAmp = grainDiffs.length >= 12 ? Math.min(2.2, Math.round(medianOf(grainDiffs) * 0.85 * 100) / 100) : 0;

  // 8. Detect LCD / ClearType horizontal RGB or BGR subpixel rendering using symmetric
  //    rising-edge & falling-edge chromatic residual (R - B) consistency (zero false positives on colored text!)
  const bgLum255 = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
  const inkLum255 = 0.299 * inkR + 0.587 * inkG + 0.114 * inkB;
  const lumSpan = inkLum255 - bgLum255;
  const absLumSpan = Math.abs(lumSpan);

  let subpixelOrder: 'none' | 'rgb' | 'bgr' = 'none';
  let subpixelStrength = 0;

  if (absLumSpan >= 32) {
    const risingCorrs: number[] = [];
    const fallingCorrs: number[] = [];
    const edgeMinGrad = Math.max(22, absLumSpan * 0.3);

    for (let y = minInkY; y <= maxInkY; y++) {
      const row = y * W;
      for (let x = Math.max(1, minInkX); x <= Math.min(W - 2, maxInkX); x++) {
        const idx = row + x;
        if (!binMask[idx] && !binMask[idx - 1] && !binMask[idx + 1]) continue;

        const pL = (idx - 1) * 4;
        const pC = idx * 4;
        const pR = (idx + 1) * 4;
        const lumL = 0.299 * cropRgba[pL] + 0.587 * cropRgba[pL + 1] + 0.114 * cropRgba[pL + 2];
        const lumC = 0.299 * cropRgba[pC] + 0.587 * cropRgba[pC + 1] + 0.114 * cropRgba[pC + 2];
        const lumR = 0.299 * cropRgba[pR] + 0.587 * cropRgba[pR + 1] + 0.114 * cropRgba[pR + 2];
        const dLum = lumR - lumL;
        if (Math.abs(dLum) < edgeMinGrad) continue;

        const t = Math.max(0, Math.min(1, (lumC - bgLum255) / lumSpan));
        // Only inspect genuine anti-aliased transition pixels (exclude pure background t<0.12 and solid core t>0.88!)
        if (t < 0.12 || t > 0.88) continue;
        const expRB = (bgR + t * (inkR - bgR)) - (bgB + t * (inkB - bgB));
        const resRB = (cropRgba[pC] - cropRgba[pC + 2]) - expRB;

        // Universal RGB LCD law (both dark-on-light and light-on-dark):
        // rising luminance (dLum > 0) => B leads R (resRB < 0 => -resRB > 0)
        // falling luminance (dLum < 0) => R trails B (resRB > 0 => +resRB > 0)
        if (dLum > 0) {
          risingCorrs.push(-resRB);
        } else {
          fallingCorrs.push(resRB);
        }
      }
    }

    if (risingCorrs.length >= 6 && fallingCorrs.length >= 6) {
      const medRise = medianOf(risingCorrs);
      const medFall = medianOf(fallingCorrs);
      if (Math.abs(medRise) >= 6 && Math.abs(medFall) >= 6 && medRise * medFall > 0) {
        const signedAvg = (medRise + medFall) * 0.5;
        const normStrength = Math.abs(signedAvg) / Math.max(40, absLumSpan);
        if (normStrength >= 0.06) {
          subpixelOrder = signedAvg > 0 ? 'rgb' : 'bgr';
          subpixelStrength = Math.max(0, Math.min(1, Math.round((normStrength / 0.28) * 100) / 100));
        }
      }
    }
  }

  // 9. Measure optical edge-transition width (in pixels) across H & V background-to-core ramps
  //    to detect when a screenshot itself was upscaled/zoomed (e.g. 2.5x zoomed terminal snip).
  //    On native 1:1 screenshots, a 1px anti-aliased edge has median ramp ~1.0px -> effectiveUpscaleFactor = 1.0.
  const rampRuns: number[] = [];
  for (let y = 0; y < inkH; y++) {
    const row = y * inkW;
    let x = 0;
    while (x < inkW) {
      const a = tightAlphaMask[row + x];
      if (a >= 0.14 && a <= 0.78) {
        const start = x;
        while (x < inkW && tightAlphaMask[row + x] >= 0.14 && tightAlphaMask[row + x] <= 0.78) {
          x++;
        }
        const leftA = start > 0 ? tightAlphaMask[row + start - 1] : 0;
        const rightA = x < inkW ? tightAlphaMask[row + x] : 0;
        // Count only true monotonic edge ramps connecting background (<0.14) to solid core (>0.78)
        if ((leftA < 0.14 && rightA > 0.78) || (leftA > 0.78 && rightA < 0.14)) {
          const len = x - start;
          if (len >= 1 && len <= 8) rampRuns.push(len);
        }
      } else {
        x++;
      }
    }
  }
  for (let x = 0; x < inkW; x++) {
    let y = 0;
    while (y < inkH) {
      const a = tightAlphaMask[y * inkW + x];
      if (a >= 0.14 && a <= 0.78) {
        const start = y;
        while (y < inkH && tightAlphaMask[y * inkW + x] >= 0.14 && tightAlphaMask[y * inkW + x] <= 0.78) {
          y++;
        }
        const topA = start > 0 ? tightAlphaMask[(start - 1) * inkW + x] : 0;
        const botA = y < inkH ? tightAlphaMask[y * inkW + x] : 0;
        if ((topA < 0.14 && botA > 0.78) || (topA > 0.78 && botA < 0.14)) {
          const len = y - start;
          if (len >= 1 && len <= 8) rampRuns.push(len);
        }
      } else {
        y++;
      }
    }
  }
  const medianRampPx = rampRuns.length >= 12 ? medianOf(rampRuns) : 1;
  // Require a genuinely wide multi-pixel blur ramp (>= 2.6px) AND sufficient glyph height (>= 22px)
  // so normal 1-2px anti-aliasing on crisp native UI screenshots never triggers false resolution downscaling.
  const effectiveUpscaleFactor =
    inkH >= 22 && medianRampPx >= 2.6
      ? Math.max(1.0, Math.min(3.2, Math.round((medianRampPx / 1.15) * 100) / 100))
      : 1.0;

  return {
    inkColor,
    inkRgb: [inkR, inkG, inkB],
    backgroundColor,
    bgRgb: [bgR, bgG, bgB],
    hasGradientBackground,
    inkBoundsPx: { x: minInkX, y: minInkY, w: inkW, h: inkH },
    tightAlphaMask,
    inkColHasInk,
    italicSlantScore,
    inkDensity,
    strokeRatio,
    edgeSoftnessPx,
    bgGrainAmp,
    subpixelOrder,
    subpixelStrength,
    coreMedianContrastRatio,
    coreUpperContrastRatio,
    effectiveUpscaleFactor,
  };
}

/**
 * Downsamples a tight float32 alpha mask to a canonical matching height (e.g., 24-32px)
 * using clean bilinear interpolation so template comparisons take <0.15ms per font candidate.
 */
export function resampleAlphaMask(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Float32Array {
  const out = new Float32Array(dstW * dstH);
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return out;

  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = sx - x0;

      const v00 = src[y0 * srcW + x0];
      const v10 = src[y0 * srcW + x1];
      const v01 = src[y1 * srcW + x0];
      const v11 = src[y1 * srcW + x1];

      const top = v00 + (v10 - v00) * wx;
      const bot = v01 + (v11 - v01) * wx;
      out[y * dstW + x] = top + (bot - top) * wy;
    }
  }
  return out;
}

/**
 * Computes WhatTheFont-style visual pixel-template similarity between a cropped screenshot
 * glyph mask and a candidate rendered font mask using sub-pixel shift-tolerant Soft Cosine
 * overlap + aspect ratio match + stroke-density match.
 */
export function scoreFontTemplateMatch(params: {
  targetMask: Float32Array;
  targetW: number;
  targetH: number;
  targetOriginalAspect: number;
  candidateMask: Float32Array;
  candW: number;
  candH: number;
}): FontTemplateScore {
  const { targetMask, targetW, targetH, targetOriginalAspect, candidateMask, candW, candH } = params;

  if (targetW < 4 || targetH < 4 || candW < 4 || candH < 4) {
    return { score: 0, overlap: 0, aspectScore: 0, densityScore: 0 };
  }

  const candAspect = candW / Math.max(1, candH);
  const aspectRelDiff = Math.abs(candAspect - targetOriginalAspect) / Math.max(0.25, targetOriginalAspect);
  // Early reject extreme width mismatches (e.g., ultra-condensed vs ultra-wide)
  if (aspectRelDiff > 0.55) {
    return { score: 0.05, overlap: 0, aspectScore: 0, densityScore: 0 };
  }

  const resizedCand = resampleAlphaMask(candidateMask, candW, candH, targetW, targetH);

  // Measure BOTH total alpha fill AND scale-invariant 50%-contour core density (a >= 0.50).
  // Using 0.50 (instead of 0.68) preserves exact stroke thickness under bilinear upscaling
  // so low-res upscaled screenshots never falsely bias toward thinner 400-weight fonts!
  let tSum = 0;
  let cSum = 0;
  let tCore = 0;
  let cCore = 0;
  let tSq = 0;
  let cSq = 0;
  const totalPx = targetW * targetH;
  for (let i = 0; i < totalPx; i++) {
    const t = targetMask[i];
    const c = resizedCand[i];
    tSum += t;
    cSum += c;
    if (t >= 0.5) tCore++;
    if (c >= 0.5) cCore++;
    tSq += t * t;
    cSq += c * c;
  }

  if (tSq < 1e-4 || cSq < 1e-4) {
    return { score: 0, overlap: 0, aspectScore: 0, densityScore: 0 };
  }

  // Test small (-1, 0, +1) shifts in X and Y to absorb subpixel OCR/crop alignment jitter
  let bestOverlap = 0;
  const denom = Math.sqrt(tSq * cSq);

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      let dot = 0;
      const yStart = Math.max(0, -dy);
      const yEnd = Math.min(targetH, targetH - dy);
      const xStart = Math.max(0, -dx);
      const xEnd = Math.min(targetW, targetW - dx);

      for (let y = yStart; y < yEnd; y++) {
        const tRow = y * targetW;
        const cRow = (y + dy) * targetW + dx;
        for (let x = xStart; x < xEnd; x++) {
          dot += targetMask[tRow + x] * resizedCand[cRow + x];
        }
      }
      const cosine = dot / Math.max(1e-6, denom);
      if (cosine > bestOverlap) bestOverlap = cosine;
    }
  }

  const tDensity = tSum / totalPx;
  const cDensity = cSum / totalPx;
  const tCoreDensity = tCore / totalPx;
  const cCoreDensity = cCore / totalPx;
  const meanDensityDiff = Math.abs(cDensity - tDensity) / Math.max(0.08, tDensity);
  const coreDensityDiff = Math.abs(cCoreDensity - tCoreDensity) / Math.max(0.05, tCoreDensity);
  const densityScore = Math.max(0, 1 - (meanDensityDiff * 0.5 + coreDensityDiff * 0.55));
  const aspectScore = Math.max(0, 1 - aspectRelDiff * 1.55);

  // Weighted fusion: prioritize glyph shape overlap + scale-invariant stroke weight while
  // keeping moderate aspect sensitivity so stretched screenshots don't hand wins to wrong thin wide fonts!
  const score = Math.max(
    0,
    Math.min(1, bestOverlap * 0.64 + densityScore * 0.24 + aspectScore * 0.12)
  );

  return {
    score,
    overlap: bestOverlap,
    aspectScore,
    densityScore,
  };
}

/**
 * Estimates whether a cropped text line comes from a fixed-pitch monospace / terminal font
 * (Consolas, Lucida Console, Courier New, Roboto Mono, JetBrains Mono, Fixedsys) directly
 * from the horizontal character-cell pitch regularity of its pixel alpha mask.
 * Returns a confidence in [0, 1] (>= 0.62 indicates genuine fixed-pitch monospace).
 */
export function estimateMonospaceConfidence(params: {
  tightAlphaMask: Float32Array;
  inkW: number;
  inkH: number;
  text: string;
}): number {
  const { tightAlphaMask, inkW, inkH, text } = params;
  const clean = text.trim();
  // Require at least 7 characters so short 4-6 letter proportional names ("Rahul", "Sarah", "Priya")
  // with mostly equal-width letters can NEVER false-trigger monospace detection!
  if (clean.length < 7 || inkW < 36 || inkH < 8) return 0;

  // Almost every proportional UI font (Arial, Inter, Roboto, Helvetica, Segoe UI) uses tabular
  // fixed-width digits (0-9). Pure prices, amounts, dates, or numeric IDs ("$1,440.00", "2026-12-14")
  // MUST NOT false-trigger monospace detection — require >= 3 alphabetic letters to prove fixed-pitch!
  const alphaCount = (clean.match(/[A-Za-z]/g) ?? []).length;
  if (alphaCount < 3) return 0;

  const avgPitch = inkW / clean.length;
  // Standard monospace character cells sit in ~0.48..1.05x glyph height
  if (avgPitch < inkH * 0.44 || avgPitch > inkH * 1.15) return 0;

  // Build column ink energy profile
  const colE = new Float32Array(inkW);
  for (let x = 0; x < inkW; x++) {
    let s = 0;
    for (let y = 0; y < inkH; y++) {
      s += tightAlphaMask[y * inkW + x];
    }
    colE[x] = s;
  }

  // Extract character blobs from columns with meaningful ink (> 8% of inkH)
  const blobThresh = inkH * 0.08;
  const blobs: Array<{ x0: number; x1: number; cx: number; w: number }> = [];
  let inB = false;
  let bStart = 0;
  for (let x = 0; x <= inkW; x++) {
    const on = x < inkW && colE[x] > blobThresh;
    if (on && !inB) {
      inB = true;
      bStart = x;
    } else if (!on && inB) {
      inB = false;
      const bw = x - bStart;
      // Ignore tiny 1px noise specks
      if (bw >= 2 || inkH < 14) {
        blobs.push({ x0: bStart, x1: x - 1, cx: (bStart + x - 1) * 0.5, w: bw });
      }
    }
  }

  if (blobs.length < 6) return 0;

  const nonSpaceChars = clean.replace(/\s+/g, '').length;

  // Compute adjacent center-to-center spacings — include tight proportional pairs down to 0.22 * avgPitch
  // so narrow-next-to-narrow pairs (e.g. "il", "ti") are never hidden!
  const spacings: number[] = [];
  for (let i = 1; i < blobs.length; i++) {
    const dx = blobs[i].cx - blobs[i - 1].cx;
    if (dx >= avgPitch * 0.22 && dx <= avgPitch * 2.4) {
      spacings.push(dx);
    }
  }
  if (spacings.length < 5) return 0;

  // Measure 85th-percentile blob width to detect proportional wide glyphs ("W", "M", "m")
  // spilling beyond a single fixed-pitch cell width P.
  const sortedWidths = blobs.map((b) => b.w).sort((a, b) => a - b);
  const p85BlobW = sortedWidths[Math.min(sortedWidths.length - 1, Math.floor(sortedWidths.length * 0.85))];
  const hasOneBlobPerChar = blobs.length >= Math.round(nonSpaceChars * 0.85);
  const allowSplitGlyphs = blobs.length > nonSpaceChars;

  // Find candidate fundamental cell pitch P around avgPitch that maximizes joint grid score
  // (local spacing accuracy + global phase lock + single-cell containment + narrow-glyph cell proof)
  let bestCombined = 0;
  let bestP = avgPitch;
  let bestPhase = 0;
  let bestMedErr = 1;
  const minP = Math.max(4, avgPitch * 0.82);
  const maxP = avgPitch * 1.18;
  const steps = 24;

  for (let s = 0; s <= steps; s++) {
    const P = minP + ((maxP - minP) * s) / steps;
    const errs: number[] = [];
    let matched = 0;
    let subPitchCount = 0;
    for (let i = 0; i < spacings.length; i++) {
      const dx = spacings[i];
      if (!allowSplitGlyphs && dx < P * 0.72) {
        subPitchCount++;
      }
      const mult = Math.max(1, Math.min(2, Math.round(dx / P)));
      const relErr = Math.abs(dx - mult * P) / P;
      errs.push(relErr);
      if (relErr <= 0.11) matched++;
    }
    const medErr = medianOf(errs);
    const matchFrac = matched / spacings.length;

    // Global circular phase coherence R in [0, 1]: true monospace centers lock onto x0 + k * P
    // across the entire line, while proportional glyphs drift out of phase.
    let cosSum = 0;
    let sinSum = 0;
    for (let i = 0; i < blobs.length; i++) {
      const theta = (2 * Math.PI * blobs[i].cx) / P;
      cosSum += Math.cos(theta);
      sinSum += Math.sin(theta);
    }
    const phaseCoherence = Math.hypot(cosSum, sinSum) / blobs.length;

    // Cell containment: in a fixed-pitch font, individual glyphs fit inside <= 1.02 * P
    const overflowFactor = hasOneBlobPerChar
      ? Math.max(0, Math.min(1, 1 - Math.max(0, p85BlobW / P - 1.02) * 3.4))
      : 1;

    // Sub-pitch kerning penalty: narrow proportional pairs ("il", "ri") have dx < 0.72 * P
    const subPitchFactor = Math.max(0.15, 1 - (subPitchCount / spacings.length) * 3.0);

    const pitchScore = Math.max(0, Math.min(1, 1 - (medErr - 0.025) / 0.14));
    const phaseScore = Math.max(0, Math.min(1, (phaseCoherence - 0.45) / 0.45));
    const combined = (pitchScore * 0.42 + matchFrac * 0.28 + phaseScore * 0.3) * overflowFactor * subPitchFactor;

    if (combined > bestCombined) {
      bestCombined = combined;
      bestP = P;
      bestPhase = phaseCoherence;
      bestMedErr = medErr;
    }
  }

  // Verify genuine fixed-pitch cell behavior on narrow blobs: in true monospace, narrow glyphs
  // (i, l, :, \, 1) sit centered inside a full P-wide cell so their neighbor center spacing is >= 0.80 * P.
  let narrowFixedPitchCount = 0;
  let narrowTightKernedCount = 0;
  for (let i = 0; i < blobs.length; i++) {
    if (blobs[i].w <= bestP * 0.46) {
      const dxL = i > 0 ? blobs[i].cx - blobs[i - 1].cx : bestP;
      const dxR = i < blobs.length - 1 ? blobs[i + 1].cx - blobs[i].cx : bestP;
      const minDx = Math.min(dxL, dxR);
      if (minDx >= bestP * 0.82) narrowFixedPitchCount++;
      else if (minDx < bestP * 0.78) narrowTightKernedCount++;
    }
  }
  if (narrowTightKernedCount > 0 && narrowFixedPitchCount === 0) {
    bestCombined *= 0.45;
  }

  // Only high-confidence when the string mixes narrow & wide glyphs AND either shows narrow fixed-pitch
  // blobs in pixels or is a long (>= 10 char) ultra-tight phase-locked grid
  const hasNarrowGlyphs = /[il1I:.;,!|/\\()[\]rtfj<>-]/.test(clean);
  const hasWideGlyphs = /[mwMWoOaeuS023456789ABCDEFGHKNPQRUVXYZ]/.test(clean);
  const hasPixelProof =
    narrowFixedPitchCount >= 1 || (clean.length >= 10 && bestPhase >= 0.82 && bestMedErr <= 0.055);

  if (!hasNarrowGlyphs || !hasWideGlyphs || !hasPixelProof) {
    return Math.round(bestCombined * 0.52 * 100) / 100;
  }
  return Math.round(bestCombined * 100) / 100;
}

/**
 * Computes a safe partial-line pixel-preservation plan so when the user edits only the end
 * of a line (e.g., "INVOICE #9042" -> "INVOICE #9099" or "Agreement effective December 2026"
 * -> "Agreement effective January 2027"), the untouched prefix remains 100% original screenshot
 * pixels and only the changed suffix is seamlessly erased & redrawn.
 */
export function computeCommonPrefixEditPlan(params: {
  originalText: string;
  newText: string;
  prefixWidthRatio: number;
  inkColHasInk: Uint8Array;
}): CommonPrefixEditPlan {
  const { originalText, newText, prefixWidthRatio, inkColHasInk } = params;
  const inkW = inkColHasInk.length;

  // Multi-line edits or empty originals use full-box redraw
  if (
    !originalText ||
    !newText ||
    originalText.includes('\n') ||
    newText.includes('\n') ||
    originalText === newText ||
    inkW < 12
  ) {
    return {
      canPreservePrefix: false,
      preservedPrefix: '',
      replacementSuffix: newText,
      splitInkX: 0,
    };
  }

  // Find longest common character prefix
  let commonLen = 0;
  const minLen = Math.min(originalText.length, newText.length);
  while (commonLen < minLen && originalText[commonLen] === newText[commonLen]) {
    commonLen++;
  }

  // Must preserve at least 2 meaningful non-space characters to be worth splitting
  const rawPrefix = originalText.slice(0, commonLen);
  if (rawPrefix.trim().length < 2 || commonLen >= originalText.length) {
    return {
      canPreservePrefix: false,
      preservedPrefix: '',
      replacementSuffix: newText,
      splitInkX: 0,
    };
  }

  // Snap split coordinate to the nearest 0-ink gap around the estimated prefix width
  const estX = Math.max(2, Math.min(inkW - 2, Math.round(prefixWidthRatio * inkW)));
  const searchRadius = Math.max(4, Math.min(28, Math.round(inkW * 0.08)));

  let bestGapX = -1;
  let bestDist = Infinity;

  for (let x = Math.max(1, estX - searchRadius); x <= Math.min(inkW - 2, estX + searchRadius); x++) {
    if (inkColHasInk[x] === 0) {
      // Measure width of this zero-ink gap and pick its clean left-of-next-glyph edge
      const dist = Math.abs(x - estX);
      if (dist < bestDist) {
        bestDist = dist;
        bestGapX = x;
      }
    }
  }

  // If no zero-ink gap exists nearby (e.g. tightly kerned/touching letters), fall back cleanly to full-line redraw
  if (bestGapX < 2) {
    return {
      canPreservePrefix: false,
      preservedPrefix: '',
      replacementSuffix: newText,
      splitInkX: 0,
    };
  }

  const replacementSuffix = newText.slice(commonLen);
  let splitInkX = bestGapX;
  if (replacementSuffix.length === 0) {
    // Pure tail deletion: place split cleanly in the center-right of the zero-ink gap so
    // glyph-erasure dilation never clips the right edge of the last preserved letter.
    let gapStart = bestGapX;
    let gapEnd = bestGapX;
    while (gapStart > 1 && inkColHasInk[gapStart - 1] === 0) gapStart--;
    while (gapEnd < inkW - 2 && inkColHasInk[gapEnd + 1] === 0) gapEnd++;
    splitInkX = Math.min(gapEnd, Math.ceil((gapStart + gapEnd) / 2));
  }

  return {
    canPreservePrefix: true,
    preservedPrefix: rawPrefix,
    replacementSuffix,
    splitInkX,
  };
}

/**
 * Decides whether partial-line prefix pixel-preservation should be attempted.
 * - Pure tail deletion ("Sign-in options" -> "Sign-in optio", zero new glyphs drawn) has ZERO
 *   font-seam risk, so it is allowed whenever prefix matches cleanly (confidence >= 0.45).
 * - Suffix replacement ("INVOICE #9042" -> "INVOICE #9099") still requires high visual font
 *   confidence (>= 0.80) and >= 45% preserved length to prevent mid-line weight/kerning seams.
 */
export function shouldAttemptPrefixPreservation(params: {
  originalText: string;
  newText: string;
  matchedFontConfidence: number;
  isOriginAnchored: boolean;
  preserveUnchangedPrefix: boolean;
  inkColCount: number;
}): { shouldAttempt: boolean; commonLen: number; isPureTailDeletion: boolean } {
  const {
    originalText,
    newText,
    matchedFontConfidence,
    isOriginAnchored,
    preserveUnchangedPrefix,
    inkColCount,
  } = params;

  if (
    !preserveUnchangedPrefix ||
    !isOriginAnchored ||
    inkColCount < 12 ||
    !originalText ||
    !newText ||
    originalText === newText ||
    originalText.includes('\n') ||
    newText.includes('\n')
  ) {
    return { shouldAttempt: false, commonLen: 0, isPureTailDeletion: false };
  }

  let commonLen = 0;
  const minLen = Math.min(originalText.length, newText.length);
  while (commonLen < minLen && originalText[commonLen] === newText[commonLen]) {
    commonLen++;
  }

  if (commonLen < 2 || commonLen >= originalText.length || originalText.slice(0, commonLen).trim().length < 2) {
    return { shouldAttempt: false, commonLen, isPureTailDeletion: false };
  }

  const isPureTailDeletion = commonLen === newText.length;
  if (isPureTailDeletion) {
    return {
      shouldAttempt: matchedFontConfidence >= 0.45,
      commonLen,
      isPureTailDeletion: true,
    };
  }

  const shouldAttempt =
    matchedFontConfidence >= 0.8 && commonLen / originalText.length >= 0.45;
  return { shouldAttempt, commonLen, isPureTailDeletion: false };
}

/**
 * Separates true horizontal glyph scaling (fontScaleX — e.g. wide terminal fonts or
 * anisotropically stretched screen-share screenshots) from optical tracking (letterSpacingEm)
 * so stretched screenshots keep authentic tight proportional kerning instead of dumping
 * +20% width into typewriter-like inter-letter gaps!
 */
export function computeHorizontalWidthCalibration(params: {
  sourceCoreW: number;
  predictedW: number;
  text: string;
  exactFontSizePx: number;
  isMono: boolean;
}): { fontScaleX: number; letterSpacingEm: number } {
  const { sourceCoreW, predictedW, text, exactFontSizePx, isMono } = params;
  const fullText = text.trim();
  if (fullText.length < 4 || exactFontSizePx < 8 || predictedW < 4 || sourceCoreW < 4) {
    return { fontScaleX: 1, letterSpacingEm: 0 };
  }

  const widthRatio = sourceCoreW / predictedW;
  let fontScaleX = 1;
  let letterSpacingEm = 0;

  if (isMono) {
    if (Math.abs(widthRatio - 1) >= 0.045) {
      fontScaleX = Math.round(Math.max(0.84, Math.min(1.32, widthRatio)) * 1000) / 1000;
    }
    const residualDeltaPx = sourceCoreW - predictedW * fontScaleX;
    const rawTrackingEm = residualDeltaPx / ((fullText.length - 1) * exactFontSizePx * fontScaleX);
    if (Math.abs(rawTrackingEm) >= 0.008) {
      letterSpacingEm = Math.max(-0.03, Math.min(0.045, Math.round(rawTrackingEm * 1000) / 1000));
    }
  } else {
    const isAllCaps = fullText === fullText.toUpperCase() && /[A-Z]/.test(fullText);
    // Keep normal 1:1 screenshots (widthRatio within +-7.5%) completely unstretched (scaleX = 1),
    // while allowing stretched/squished screenshots (e.g. 1.25x wide remote desktop captures) to
    // scale glyphs smoothly in [0.84, 1.32] instead of capping at 1.08 and blowing out letter-spacing!
    if (Math.abs(widthRatio - 1) >= 0.075 && !(isAllCaps && widthRatio > 1 && widthRatio <= 1.18)) {
      fontScaleX = Math.round(Math.max(0.84, Math.min(1.32, widthRatio)) * 1000) / 1000;
    }
    const residualDeltaPx = sourceCoreW - predictedW * fontScaleX;
    const rawTrackingEm = residualDeltaPx / ((fullText.length - 1) * exactFontSizePx * fontScaleX);
    const maxPosTracking = isAllCaps ? 0.1 : 0.032;
    if (Math.abs(rawTrackingEm) >= 0.006) {
      letterSpacingEm = Math.max(-0.032, Math.min(maxPosTracking, Math.round(rawTrackingEm * 1000) / 1000));
    }
  }

  return { fontScaleX, letterSpacingEm };
}

/**
 * Paid-screenshot-editor-grade (Canva Grab Text / Photoshop Content-Aware Text Replace)
 * glyph-masked transparent erasure patch builder:
 *
 * 1. Masks ONLY the target line's actual glyph strokes (dilated 2-3px for anti-aliased fringes),
 *    strictly protecting any neighboring line right above/below.
 * 2. Reconstructs the background strictly inside those glyph strokes via 8-directional
 *    clean-background raycasting + SOR harmonic diffusion + local paper micro-grain matching.
 * 3. Outputs an RGBA patch where EVERY pixel outside the feathered glyph mask has alpha = 0
 *    (100% transparent), making visible rectangular seams and neighboring-line slicing impossible.
 */
export function buildGlyphMaskedErasePatchRgba(params: {
  winRgba: Uint8ClampedArray | Uint8Array;
  winW: number;
  winH: number;
  editBoxInWin: { x: number; y: number; w: number; h: number };
  inkBoxInWin: { x: number; y: number; w: number; h: number };
  tightAlphaMask: Float32Array;
  bgRgb: [number, number, number];
  dilateRadiusPx?: number;
  featherRadiusPx?: number;
  hasGradientBackground?: boolean;
  texturedBackground?: boolean;
}): { rgba: Uint8ClampedArray; width: number; height: number } {
  const {
    winRgba,
    winW,
    winH,
    editBoxInWin,
    inkBoxInWin,
    tightAlphaMask,
    bgRgb,
    dilateRadiusPx = 2,
    featherRadiusPx = 2,
    hasGradientBackground = true,
    texturedBackground = false,
  } = params;

  const hw = winW * winH;
  const inkSeed = new Uint8Array(hw);
  const hardMask = new Uint8Array(hw);
  const softAlpha = new Float32Array(hw);

  const ix0 = Math.max(0, Math.floor(inkBoxInWin.x));
  const iy0 = Math.max(0, Math.floor(inkBoxInWin.y));
  const iw = Math.max(1, Math.floor(inkBoxInWin.w));
  const ih = Math.max(1, Math.floor(inkBoxInWin.h));

  // 1. Seed exact target-line glyph pixels.
  //    On textured/noisy surfaces, use a noise-safe threshold (>= 0.16) so weave/grain between letters
  //    stays 100% untouched rather than fusing into a solid rectangular mask.
  const seedThreshold = texturedBackground ? 0.16 : 0.04;
  let seedCount = 0;
  for (let y = 0; y < ih; y++) {
    const wy = iy0 + y;
    if (wy < 0 || wy >= winH) continue;
    for (let x = 0; x < iw; x++) {
      const wx = ix0 + x;
      if (wx < 0 || wx >= winW) continue;
      if (tightAlphaMask[y * iw + x] >= seedThreshold) {
        inkSeed[wy * winW + wx] = 1;
        seedCount++;
      }
    }
  }

  const outW = Math.max(1, Math.floor(editBoxInWin.w));
  const outH = Math.max(1, Math.floor(editBoxInWin.h));

  if (seedCount === 0) {
    return { rgba: new Uint8ClampedArray(outW * outH * 4), width: outW, height: outH };
  }

  // 2. Dilate ONLY target-line glyph strokes by dilateRadiusPx to erase sub-pixel anti-alias halos,
  //    while strictly refusing to swallow foreign dark ink outside inkBoxInWin (adjacent lines!)
  const dRad = texturedBackground
    ? Math.max(1, Math.min(2, Math.round(dilateRadiusPx)))
    : Math.max(1, Math.min(4, Math.round(dilateRadiusPx)));
  const dRadSq = dRad * dRad + 1;
  const scanX0 = Math.max(0, ix0 - dRad - featherRadiusPx);
  const scanY0 = Math.max(0, iy0 - dRad - featherRadiusPx);
  const scanX1 = Math.min(winW - 1, ix0 + iw - 1 + dRad + featherRadiusPx);
  const scanY1 = Math.min(winH - 1, iy0 + ih - 1 + dRad + featherRadiusPx);

  for (let y = scanY0; y <= scanY1; y++) {
    // Allow erasing the target line's own 1px top/bottom anti-aliased fringe while protecting lines >= 2px away
    const outsideVertInk = y < iy0 - 1 || y >= iy0 + ih + 1;
    for (let x = scanX0; x <= scanX1; x++) {
      const idx = y * winW + x;
      if (inkSeed[idx]) {
        hardMask[idx] = 1;
        continue;
      }

      // Check if within dRad of any target-line inkSeed pixel
      let nearSeed = false;
      for (let dy = -dRad; dy <= dRad && !nearSeed; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= winH) continue;
        const row = ny * winW;
        for (let dx = -dRad; dx <= dRad; dx++) {
          if (dx * dx + dy * dy > dRadSq) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= winW) continue;
          if (inkSeed[row + nx]) {
            nearSeed = true;
            break;
          }
        }
      }

      if (!nearSeed) continue;

      // Neighbor-line safety guard: if pixel is strictly outside inkBoxInWin's vertical span
      // AND strongly contrasts with background, it may be a tight neighboring line's ascender/descender -> don't erase!
      if (outsideVertInk) {
        const p = idx * 4;
        const bgDist = Math.hypot(
          winRgba[p] - bgRgb[0],
          winRgba[p + 1] - bgRgb[1],
          winRgba[p + 2] - bgRgb[2]
        );
        if (bgDist > 52) continue;
      }

      hardMask[idx] = 1;
    }
  }

  // 3. Build smooth feathered alpha around hardMask (0 everywhere outside glyph strokes + feather!)
  const fRad = Math.max(1, Math.min(4, Math.round(featherRadiusPx)));
  for (let y = scanY0; y <= scanY1; y++) {
    for (let x = scanX0; x <= scanX1; x++) {
      const idx = y * winW + x;
      if (hardMask[idx]) {
        softAlpha[idx] = 1;
        continue;
      }
      let minDistSq = (fRad + 1) * (fRad + 1);
      for (let dy = -fRad; dy <= fRad; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= winH) continue;
        const row = ny * winW;
        for (let dx = -fRad; dx <= fRad; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= winW) continue;
          if (hardMask[row + nx]) {
            const d2 = dx * dx + dy * dy;
            if (d2 < minDistSq) minDistSq = d2;
          }
        }
      }
      const dist = Math.sqrt(minDistSq);
      if (dist <= fRad) {
        softAlpha[idx] = Math.max(0, 1 - dist / (fRad + 0.5));
      }
    }
  }

  // 4. Mark clean background pixels (unmasked AND not foreign dark ink from neighboring lines/UI borders)
  const isCleanBg = new Uint8Array(hw);
  const rBuf = new Float32Array(hw);
  const gBuf = new Float32Array(hw);
  const bBuf = new Float32Array(hw);
  const grainSamples: number[] = [];

  for (let y = 0; y < winH; y++) {
    for (let x = 0; x < winW; x++) {
      const idx = y * winW + x;
      const p = idx * 4;
      const r = winRgba[p];
      const g = winRgba[p + 1];
      const b = winRgba[p + 2];
      rBuf[idx] = r;
      gBuf[idx] = g;
      bBuf[idx] = b;

      if (!hardMask[idx] && softAlpha[idx] === 0) {
        const dBg = Math.hypot(r - bgRgb[0], g - bgRgb[1], b - bgRgb[2]);
        // On solid/flat UI backgrounds, reject faint anti-alias fringes (>18 RGB) so zero ghost smudges leak into erasure;
        // on real directional gradients, allow smooth shifts up to 54 RGB while still rejecting neighboring ink.
        const cleanBgMaxDist = hasGradientBackground ? 54 : 18;
        if (dBg <= cleanBgMaxDist) {
          isCleanBg[idx] = 1;
          if (x > 0 && isCleanBg[idx - 1]) {
            const pl = (idx - 1) * 4;
            const localDiff =
              (Math.abs(r - winRgba[pl]) +
                Math.abs(g - winRgba[pl + 1]) +
                Math.abs(b - winRgba[pl + 2])) /
              3;
            if (localDiff <= 8) grainSamples.push(localDiff);
          }
        }
      }
    }
  }

  // 5. Initialize every hardMask pixel via 8-directional clean-background raycast
  //    (immediately reconstructs gradients, radial sun glows, and local paper tones!)
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ];
  const maxRay = Math.max(18, Math.min(96, Math.ceil(ih * 1.15)));
  const maskedIndices: number[] = [];

  for (let y = scanY0; y <= scanY1; y++) {
    for (let x = scanX0; x <= scanX1; x++) {
      const idx = y * winW + x;
      if (!hardMask[idx]) continue;
      maskedIndices.push(idx);

      let wSum = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;

      for (let d = 0; d < dirs.length; d++) {
        const dx = dirs[d][0];
        const dy = dirs[d][1];
        const stepLen = dx !== 0 && dy !== 0 ? 1.4142 : 1;

        for (let step = 1; step <= maxRay; step++) {
          const nx = x + dx * step;
          const ny = y + dy * step;
          if (nx < 0 || nx >= winW || ny < 0 || ny >= winH) break;
          const nIdx = ny * winW + nx;
          if (isCleanBg[nIdx]) {
            // Step 1 extra pixel into clean bg if still clean to avoid any subtle 1px fringe tint
            const nx2 = nx + dx;
            const ny2 = ny + dy;
            const useIdx =
              nx2 >= 0 && nx2 < winW && ny2 >= 0 && ny2 < winH && isCleanBg[ny2 * winW + nx2]
                ? ny2 * winW + nx2
                : nIdx;
            const dist = step * stepLen;
            const w = 1 / (dist * dist + 0.5);
            const p = useIdx * 4;
            rSum += winRgba[p] * w;
            gSum += winRgba[p + 1] * w;
            bSum += winRgba[p + 2] * w;
            wSum += w;
            break;
          }
        }
      }

      if (wSum > 0) {
        rBuf[idx] = rSum / wSum;
        gBuf[idx] = gSum / wSum;
        bBuf[idx] = bSum / wSum;
      } else {
        rBuf[idx] = bgRgb[0];
        gBuf[idx] = bgRgb[1];
        bBuf[idx] = bgRgb[2];
      }
    }
  }

  // 6. Fast SOR harmonic relaxation strictly inside hardMask for silky C2 gradient continuity
  const omega = 1.32;
  for (let iter = 0; iter < 16; iter++) {
    for (let k = 0; k < maskedIndices.length; k++) {
      const idx = maskedIndices[k];
      const y = Math.floor(idx / winW);
      const x = idx - y * winW;
      if (x <= 0 || x >= winW - 1 || y <= 0 || y >= winH - 1) continue;

      // Only pull from masked pixels or clean background pixels (never foreign neighboring ink!)
      let cnt = 0;
      let sR = 0;
      let sG = 0;
      let sB = 0;
      const n1 = idx - 1;
      const n2 = idx + 1;
      const n3 = idx - winW;
      const n4 = idx + winW;
      if (hardMask[n1] || isCleanBg[n1]) { sR += rBuf[n1]; sG += gBuf[n1]; sB += bBuf[n1]; cnt++; }
      if (hardMask[n2] || isCleanBg[n2]) { sR += rBuf[n2]; sG += gBuf[n2]; sB += bBuf[n2]; cnt++; }
      if (hardMask[n3] || isCleanBg[n3]) { sR += rBuf[n3]; sG += gBuf[n3]; sB += bBuf[n3]; cnt++; }
      if (hardMask[n4] || isCleanBg[n4]) { sR += rBuf[n4]; sG += gBuf[n4]; sB += bBuf[n4]; cnt++; }

      if (cnt > 0) {
        rBuf[idx] += omega * (sR / cnt - rBuf[idx]);
        gBuf[idx] += omega * (sG / cnt - gBuf[idx]);
        bBuf[idx] += omega * (sB / cnt - bBuf[idx]);
      }
    }
  }

  // 7. Texture-preserving high-frequency cloning for textured/woven/photo backgrounds:
  //    When a screenshot has real surface texture (linen, fabric, paper, noise, subtle patterns),
  //    harmonic diffusion alone looks overly smooth. Clone phase-matched high-frequency texture residuals
  //    from clean rows immediately above/below the text line onto the C2 harmonic luminance base!
  let texDeltaR: Float32Array | null = null;
  let texDeltaG: Float32Array | null = null;
  let texDeltaB: Float32Array | null = null;

  if (texturedBackground) {
    const topBandY0 = 1;
    const topBandY1 = Math.max(1, iy0 - 3);
    const botBandY0 = Math.min(winH - 2, iy0 + ih + 3);
    const botBandY1 = winH - 2;
    const topBandH = Math.max(0, topBandY1 - topBandY0);
    const botBandH = Math.max(0, botBandY1 - botBandY0);

    // Helper: measure high-frequency residual (pixel - 5x5 local clean mean) at any clean window coordinate
    const sampleHighFreqAt = (cx: number, cy: number): [number, number, number] | null => {
      if (cx < 1 || cx >= winW - 1 || cy < 1 || cy >= winH - 1) return null;
      const cIdx = cy * winW + cx;
      if (hardMask[cIdx] || softAlpha[cIdx] > 0.05) return null;
      const cp = cIdx * 4;
      let mr = 0;
      let mg = 0;
      let mb = 0;
      let mCnt = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= winH) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= winW) continue;
          const nIdx = ny * winW + nx;
          if (hardMask[nIdx]) continue;
          const np = nIdx * 4;
          mr += winRgba[np];
          mg += winRgba[np + 1];
          mb += winRgba[np + 2];
          mCnt++;
        }
      }
      if (mCnt < 4) return null;
      return [
        winRgba[cp] - mr / mCnt,
        winRgba[cp + 1] - mg / mCnt,
        winRgba[cp + 2] - mb / mCnt,
      ];
    };

    // Find best periodic vertical phase shift (4..24px) matching clean border pixels above/below
    const periodCandidates: number[] = [];
    for (let p = 6; p <= Math.min(28, Math.max(topBandH, botBandH)); p++) {
      periodCandidates.push(p);
    }
    let bestPeriod = Math.max(6, Math.min(16, Math.max(topBandH, botBandH)));
    let bestPeriodErr = Number.POSITIVE_INFINITY;
    for (const period of periodCandidates) {
      let errSum = 0;
      let errCnt = 0;
      const checkXStep = Math.max(2, Math.floor(iw / 24));
      for (let x = ix0; x < ix0 + iw; x += checkXStep) {
        if (topBandH > period + 1) {
          const yA = topBandY1 - 1;
          const yB = yA - period;
          if (yB >= topBandY0) {
            const pA = (yA * winW + x) * 4;
            const pB = (yB * winW + x) * 4;
            errSum +=
              Math.abs(winRgba[pA] - winRgba[pB]) +
              Math.abs(winRgba[pA + 1] - winRgba[pB + 1]) +
              Math.abs(winRgba[pA + 2] - winRgba[pB + 2]);
            errCnt++;
          }
        }
        if (botBandH > period + 1) {
          const yA = botBandY0;
          const yB = yA + period;
          if (yB <= botBandY1) {
            const pA = (yA * winW + x) * 4;
            const pB = (yB * winW + x) * 4;
            errSum +=
              Math.abs(winRgba[pA] - winRgba[pB]) +
              Math.abs(winRgba[pA + 1] - winRgba[pB + 1]) +
              Math.abs(winRgba[pA + 2] - winRgba[pB + 2]);
            errCnt++;
          }
        }
      }
      if (errCnt >= 4) {
        const avgErr = errSum / errCnt;
        if (avgErr < bestPeriodErr) {
          bestPeriodErr = avgErr;
          bestPeriod = period;
        }
      }
    }

    if (topBandH >= 4 || botBandH >= 4) {
      texDeltaR = new Float32Array(hw);
      texDeltaG = new Float32Array(hw);
      texDeltaB = new Float32Array(hw);
      const midInkY = iy0 + ih * 0.5;
      for (let k = 0; k < maskedIndices.length; k++) {
        const wIdx = maskedIndices[k];
        const wy = Math.floor(wIdx / winW);
        const wx = wIdx - wy * winW;
        const preferTop = wy < midInkY ? topBandH >= 4 : botBandH < 4;
        let donorY = wy;
        if (preferTop && topBandH >= 4) {
          const stepsUp = Math.max(1, Math.ceil((wy - (topBandY1 - 1)) / bestPeriod));
          donorY = wy - stepsUp * bestPeriod;
          while (donorY < topBandY0) donorY += Math.max(1, Math.min(bestPeriod, topBandH - 1));
          donorY = Math.max(topBandY0, Math.min(topBandY1 - 1, donorY));
        } else if (botBandH >= 4) {
          const stepsDown = Math.max(1, Math.ceil((botBandY0 - wy) / bestPeriod));
          donorY = wy + stepsDown * bestPeriod;
          while (donorY > botBandY1) donorY -= Math.max(1, Math.min(bestPeriod, botBandH - 1));
          donorY = Math.max(botBandY0, Math.min(botBandY1, donorY));
        }
        const hf = sampleHighFreqAt(wx, donorY);
        if (hf) {
          texDeltaR[wIdx] = hf[0];
          texDeltaG[wIdx] = hf[1];
          texDeltaB[wIdx] = hf[2];
        }
      }
    }
  }

  // Subtle paper/screenshot micro-grain matching (clamped to <= 2.2 RGB so flat UI stays clean)
  const grainAmp = grainSamples.length >= 16 ? Math.min(2.2, medianOf(grainSamples) * 0.85) : 0;

  // 8. Pack strictly editBoxInWin into transparent RGBA patch
  const out = new Uint8ClampedArray(outW * outH * 4);
  const ex0 = Math.floor(editBoxInWin.x);
  const ey0 = Math.floor(editBoxInWin.y);

  for (let y = 0; y < outH; y++) {
    const wy = ey0 + y;
    if (wy < 0 || wy >= winH) continue;
    for (let x = 0; x < outW; x++) {
      const wx = ex0 + x;
      if (wx < 0 || wx >= winW) continue;
      const wIdx = wy * winW + wx;
      const a = softAlpha[wIdx];
      const oIdx = (y * outW + x) * 4;
      if (a <= 0.004) {
        out[oIdx + 3] = 0;
        continue;
      }

      let addR = 0;
      let addG = 0;
      let addB = 0;
      if (texDeltaR && texDeltaG && texDeltaB && hardMask[wIdx]) {
        addR = texDeltaR[wIdx];
        addG = texDeltaG[wIdx];
        addB = texDeltaB[wIdx];
      } else if (grainAmp >= 0.45 && hardMask[wIdx]) {
        // Deterministic spatial hash in [-1, 1]
        const h = Math.sin(wx * 12.9898 + wy * 78.233) * 43758.5453;
        const grain = ((h - Math.floor(h)) * 2 - 1) * grainAmp;
        addR = grain;
        addG = grain;
        addB = grain;
      }

      out[oIdx] = Math.max(0, Math.min(255, Math.round(rBuf[wIdx] + addR)));
      out[oIdx + 1] = Math.max(0, Math.min(255, Math.round(gBuf[wIdx] + addG)));
      out[oIdx + 2] = Math.max(0, Math.min(255, Math.round(bBuf[wIdx] + addB)));
      out[oIdx + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
    }
  }

  return { rgba: out, width: outW, height: outH };
}

export interface CoreAlphaBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
}

/**
 * Measures the exact core glyph bounds above an alpha threshold (default 0.50),
 * stripping 1-2px of soft anti-alias halo pixels so raster glyph height compares
 * apples-to-apples against vector/canvas candidate glyphs without inflating font size.
 */
export function computeCoreAlphaBounds(
  mask: Float32Array,
  w: number,
  h: number,
  alphaThreshold = 0.5
): CoreAlphaBounds {
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (mask[row + x] >= alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { minX: 0, maxX: Math.max(0, w - 1), minY: 0, maxY: Math.max(0, h - 1), w, h };
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
  };
}

/**
 * Computes exact calibrated font size using apples-to-apples core-alpha glyph height
 * (and width safeguard so a stray tall descender/artifact can never inflate a line's font size).
 */
export function computeCalibratedFontSizeFromCoreBounds(params: {
  sourceCoreH: number;
  sourceCoreW: number;
  candidateCoreH: number;
  candidateCoreW: number;
  calibPx: number;
}): number {
  const { sourceCoreH, sourceCoreW, candidateCoreH, candidateCoreW, calibPx } = params;
  const safeCandH = Math.max(4, candidateCoreH);
  const sizeFromHeight = (Math.max(4, sourceCoreH) / safeCandH) * calibPx;
  const sizeFromWidth =
    candidateCoreW > 8 && sourceCoreW > 4
      ? (sourceCoreW / candidateCoreW) * calibPx
      : sizeFromHeight;

  const widthRatio = sizeFromWidth / Math.max(1, sizeFromHeight);
  // If width says the font is noticeably smaller than height (e.g. a stray vertical artifact),
  // blend conservatively toward width so edited text never inflates wider/taller than original!
  if (widthRatio >= 0.82 && widthRatio <= 1.12) {
    return Math.max(6, sizeFromHeight * 0.72 + sizeFromWidth * 0.28);
  }
  if (widthRatio >= 0.65 && widthRatio < 0.82) {
    return Math.max(6, sizeFromHeight * 0.45 + sizeFromWidth * 0.55);
  }
  return Math.max(6, sizeFromHeight);
}

/**
 * Synthesizes authentic ClearType/LCD 3-channel horizontal subpixel anti-aliasing AND
 * closed-loop perceptual luminance/gamma matching from a 3x-horizontally-oversampled alpha mask.
 *
 * Uses the exact lossless single-alpha RGBA encoding:
 *   alpha = max(cR, cG, cB)
 *   P_ch  = bg_ch + (c_ch / alpha) * (ink_ch - bg_ch)
 * so compositing this transparent-margin PNG over background `bg` mathematically reproduces
 * true 3-channel LCD subpixel blending `bg_ch + c_ch * (ink_ch - bg_ch)` with zero halo seams!
 */
export function applySubpixelLcdAndLuminanceMatch(params: {
  /** 3x-horizontally-oversampled alpha buffer (length = outW * 3 * outH), values 0..255 */
  oversampledAlpha: Uint8Array | Uint8ClampedArray;
  outW: number;
  outH: number;
  inkRgb: [number, number, number];
  bgRgb: [number, number, number];
  subpixelOrder: 'none' | 'rgb' | 'bgr';
  subpixelStrength: number;
  targetMedianContrastRatio?: number;
  targetUpperContrastRatio?: number;
  matchSourceBrightness?: boolean;
  grainAmp?: number;
  /** Optional continuous sub-pixel horizontal stroke calibration delta in [-0.42, +0.52] */
  strokeDelta?: number;
}): Uint8ClampedArray {
  const {
    oversampledAlpha,
    outW,
    outH,
    inkRgb,
    bgRgb,
    subpixelOrder,
    subpixelStrength,
    targetMedianContrastRatio,
    targetUpperContrastRatio,
    matchSourceBrightness = true,
    grainAmp = 0,
    strokeDelta = 0,
  } = params;

  const W = Math.max(1, Math.floor(outW));
  const H = Math.max(1, Math.floor(outH));
  const subW = W * 3;
  const out = new Uint8ClampedArray(W * H * 4);
  const str = subpixelOrder === 'none' ? 0 : Math.max(0, Math.min(1, subpixelStrength));
  const useSubpixel = str >= 0.08;

  // Apply continuous sub-pixel horizontal stroke calibration BEFORE ClearType FIR filtering
  // so stem thickness matches the source font smoothly without losing LCD edge fidelity.
  const calibratedAlpha =
    Math.abs(strokeDelta) >= 0.03
      ? applyHorizontalSubpixelStrokeDelta(
          oversampledAlpha instanceof Uint8Array ? oversampledAlpha : new Uint8Array(oversampledAlpha),
          subW,
          H,
          strokeDelta
        )
      : oversampledAlpha;

  const rawR = new Float32Array(W * H);
  const rawG = new Float32Array(W * H);
  const rawB = new Float32Array(W * H);
  const fgCovs: number[] = [];

  // 1. 3-tap ClearType LCD FIR filter [0.20, 0.60, 0.20] across horizontal subpixels
  for (let y = 0; y < H; y++) {
    const srcRow = y * subW;
    const dstRow = y * W;
    for (let x = 0; x < W; x++) {
      const s0 = x * 3;
      const a0 = calibratedAlpha[srcRow + s0] / 255;
      const a1 = calibratedAlpha[srcRow + s0 + 1] / 255;
      const a2 = calibratedAlpha[srcRow + s0 + 2] / 255;
      const aGray = (a0 + a1 + a2) / 3;

      let cR = aGray;
      let cG = aGray;
      let cB = aGray;

      if (useSubpixel) {
        const aPrev = s0 > 0 ? calibratedAlpha[srcRow + s0 - 1] / 255 : 0;
        const aNext = s0 + 3 < subW ? calibratedAlpha[srcRow + s0 + 3] / 255 : 0;
        const f0 = 0.2 * aPrev + 0.6 * a0 + 0.2 * a1;
        const f1 = 0.2 * a0 + 0.6 * a1 + 0.2 * a2;
        const f2 = 0.2 * a1 + 0.6 * a2 + 0.2 * aNext;

        const lcdR = subpixelOrder === 'rgb' ? f0 : f2;
        const lcdG = f1;
        const lcdB = subpixelOrder === 'rgb' ? f2 : f0;

        cR = aGray + (lcdR - aGray) * str;
        cG = aGray + (lcdG - aGray) * str;
        cB = aGray + (lcdB - aGray) * str;
      }

      const idx = dstRow + x;
      rawR[idx] = cR;
      rawG[idx] = cG;
      rawB[idx] = cB;

      const meanCov = (cR + cG + cB) / 3;
      if (meanCov >= 0.22) {
        fgCovs.push(meanCov);
      }
    }
  }

  // 2. Closed-loop perceptual edge-gamma calibration across BOTH ClearType and grayscale/JPEG screenshots:
  //    Because Math.pow(1.0, aaGamma) === 1.0 ALWAYS, solid 100% core ink pixels NEVER dim (alpha stays 255,
  //    exact inkRgb preserved), while overly dense/shiny anti-aliased fringes calm down to match the exact
  //    perceptual stroke density (targetMedianContrastRatio) of untouched screenshot text!
  let aaGamma = 1.0;

  if (
    fgCovs.length >= 12 &&
    targetMedianContrastRatio != null &&
    targetMedianContrastRatio > 0.4 &&
    targetMedianContrastRatio < 0.99
  ) {
    fgCovs.sort((a, b) => a - b);
    const renP50 = fgCovs[Math.floor(fgCovs.length * 0.5)];

    if (renP50 > targetMedianContrastRatio + 0.025) {
      const maxGamma = useSubpixel
        ? (matchSourceBrightness ? 1.42 : 1.18)
        : (matchSourceBrightness ? 1.32 : 1.15);
      if (renP50 < 0.96) {
        aaGamma = Math.max(1.0, Math.min(maxGamma, Math.log(targetMedianContrastRatio) / Math.log(renP50)));
      } else {
        aaGamma = useSubpixel
          ? (matchSourceBrightness ? 1.24 : 1.1)
          : (matchSourceBrightness ? 1.18 : 1.08);
      }
    } else if (
      !useSubpixel &&
      matchSourceBrightness &&
      renP50 < targetMedianContrastRatio - 0.05 &&
      renP50 > 0.3 &&
      targetMedianContrastRatio <= 0.94
    ) {
      aaGamma = Math.max(0.86, Math.min(1.0, Math.log(targetMedianContrastRatio) / Math.log(renP50)));
    }
  }

  // 3. Encode exact 3-channel LCD coverage into transparent-margin RGBA pixels
  const [bgR, bgG, bgB] = bgRgb;
  const [inkR, inkG, inkB] = inkRgb;
  const dR = inkR - bgR;
  const dG = inkG - bgG;
  const dB = inkB - bgB;
  const applyGrain = grainAmp >= 0.55;
  const grainScale = Math.min(1.8, grainAmp * 0.7);

  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
      const cR = rawR[idx] > 0 ? Math.pow(rawR[idx], aaGamma) : 0;
      const cG = rawG[idx] > 0 ? Math.pow(rawG[idx], aaGamma) : 0;
      const cB = rawB[idx] > 0 ? Math.pow(rawB[idx], aaGamma) : 0;
      const alpha = Math.max(cR, cG, cB);
      if (alpha <= 0.004) continue;

      let pR = bgR + (cR / alpha) * dR;
      let pG = bgG + (cG / alpha) * dG;
      let pB = bgB + (cB / alpha) * dB;

      if (applyGrain && alpha >= 0.25) {
        const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const g = ((h - Math.floor(h)) * 2 - 1) * grainScale;
        pR += g;
        pG += g;
        pB += g;
      }

      const p = idx * 4;
      out[p] = Math.max(0, Math.min(255, Math.round(pR)));
      out[p + 1] = Math.max(0, Math.min(255, Math.round(pG)));
      out[p + 2] = Math.max(0, Math.min(255, Math.round(pB)));
      out[p + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    }
  }

  return out;
}

/**
 * Computes normalized edit-box bounds for an OCR screenshot text run while guaranteeing
 * full typographic ascender headroom (>=0.90em above baseline) and descender headroom
 * (>=0.32em below baseline). Because the glyph-masked erasure backdrop is 100% transparent
 * outside the old ink silhouette, expanding the edit box to full typographic line height
 * NEVER erases neighboring lines while preventing top/bottom clipping when replacing
 * x-height-only words ("soon" -> "Typing") or ALL-CAPS ("ADMIN" -> "gypsy pq").
 */
export function computeSafeOcrEditBoxBounds(params: {
  inkAbsX: number;
  inkAbsY: number;
  inkAbsW: number;
  inkAbsH: number;
  baselineAbsY: number;
  fontSizePx: number;
  canvasW: number;
  canvasH: number;
  pageWidthPt: number;
  pageHeightPt: number;
}): { x: number; y: number; w: number; h: number } {
  const {
    inkAbsX,
    inkAbsY,
    inkAbsW,
    inkAbsH,
    baselineAbsY,
    fontSizePx,
    canvasW,
    canvasH,
    pageWidthPt,
    pageHeightPt,
  } = params;
  const W = Math.max(1, canvasW);
  const H = Math.max(1, canvasH);
  const safeFontPx = Math.max(6, fontSizePx);

  const inkLeftNorm = inkAbsX / W;
  const inkWidthNorm = inkAbsW / W;
  const padLeftNorm = Math.min(0.006, 3 / Math.max(1, pageWidthPt));

  const topPadPx = Math.max(3, safeFontPx * 0.08);
  const bottomPadPx = Math.max(4, safeFontPx * 0.22);

  // Guarantee full capital/ascender headroom (>=0.90em) and deep descender headroom (>=0.32em)
  // anchored to the exact detected baselineAbsY.
  const minTopAbsY = baselineAbsY - safeFontPx * 0.9;
  const minBotAbsY = baselineAbsY + safeFontPx * 0.32;

  const coverTopPx = Math.max(0, Math.min(inkAbsY - topPadPx, minTopAbsY));
  const coverBotPx = Math.min(H * 0.995, Math.max(inkAbsY + inkAbsH + bottomPadPx, minBotAbsY));

  const coverLeft = Math.max(0, inkLeftNorm - padLeftNorm);
  const coverTop = coverTopPx / H;
  const coverRight = Math.min(0.992, inkLeftNorm + inkWidthNorm + 0.008);
  const desiredW = Math.min(0.995 - coverLeft, Math.max(coverRight - coverLeft + 0.012, 0.06));

  const minLineH = Math.max((safeFontPx * 1.18) / H, (safeFontPx * 1.12) / Math.max(1, pageHeightPt * (H / Math.max(1, pageHeightPt))));
  const coverBottom = coverBotPx / H;
  const desiredH = Math.min(1 - coverTop, Math.max(coverBottom - coverTop, minLineH, 0.014));

  return {
    x: coverLeft,
    y: coverTop,
    w: desiredW,
    h: desiredH,
  };
}
