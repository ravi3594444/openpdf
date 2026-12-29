import type { NormalizedRect } from '../pdf/types';
import type { PixelRect } from './inpaintPipeline';
import { buildGlyphMaskedErasePatchRgba } from './fontMatcher';

export type PillExpandAnchor = 'left' | 'center' | 'right';

export interface ExpandableUiPillAnalysis {
  qualifies: boolean;
  containerRectPx: PixelRect;
  containerRectNorm: NormalizedRect;
  expandAnchor: PillExpandAnchor;
  capPx: number;
  padLeftPx: number;
  padRightPx: number;
  outerBgRgb: [number, number, number];
  innerBgRgb: [number, number, number];
  hasVisibleBorder: boolean;
}

export interface SnappedElementResult {
  found: boolean;
  kind: 'filled-element' | 'bordered-card' | 'none';
  rectPx: PixelRect;
  rectNorm: NormalizedRect;
  outerBgRgb: [number, number, number];
  /** True when exterior surround pixels outside the element shape should be made transparent on lift */
  transparentExterior: boolean;
}

function rgbDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function medianChannel(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length * 0.5)];
}

/**
 * Samples the median RGB color of a 1-2px ring immediately outside `rectPx`.
 */
export function sampleOuterRingRgb(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  rectPx: PixelRect,
  offsetPx = 2
): { rgb: [number, number, number]; variance: number } {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const x0 = Math.max(0, Math.floor(rectPx.x) - offsetPx);
  const y0 = Math.max(0, Math.floor(rectPx.y) - offsetPx);
  const x1 = Math.min(width - 1, Math.ceil(rectPx.x + rectPx.w - 1) + offsetPx);
  const y1 = Math.min(height - 1, Math.ceil(rectPx.y + rectPx.h - 1) + offsetPx);

  const pushPx = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    rs.push(rgba[idx]);
    gs.push(rgba[idx + 1]);
    bs.push(rgba[idx + 2]);
  };

  const stepX = Math.max(1, Math.floor((x1 - x0) / 28));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 18));

  for (let x = x0; x <= x1; x += stepX) {
    pushPx(x, y0);
    pushPx(x, y1);
  }
  for (let y = y0 + stepY; y < y1; y += stepY) {
    pushPx(x0, y);
    pushPx(x1, y);
  }

  const r = medianChannel(rs, 255);
  const g = medianChannel(gs, 255);
  const b = medianChannel(bs, 255);

  let distSum = 0;
  for (let i = 0; i < rs.length; i++) {
    distSum += rgbDist(rs[i], gs[i], bs[i], r, g, b);
  }
  const variance = rs.length > 0 ? distSum / rs.length : 0;

  return { rgb: [r, g, b], variance };
}

/**
 * Determines whether a detected enclosing UI container around an OCR text run qualifies as
 * a compact, horizontally auto-expanding UI button, pill, badge, or chip (as opposed to a
 * full-page card, multi-line callout, or giant panel).
 */
export function analyzeExpandableUiPill(params: {
  canvasRgba: Uint8ClampedArray | Uint8Array;
  canvasW: number;
  canvasH: number;
  enclosingRectPx: PixelRect;
  inkRectPx: PixelRect;
  innerBgRgb: [number, number, number];
  /** Optional full page canvas dimensions & scan offset so expandAnchor & max-width use true page coordinates */
  fullCanvasW?: number;
  fullCanvasH?: number;
  scanOffsetX?: number;
  scanOffsetY?: number;
  /** Other detected text runs on the page (normalized) — a real pill/button NEVER encloses sibling text lines */
  siblingRunRectsNorm?: ReadonlyArray<NormalizedRect>;
}): ExpandableUiPillAnalysis {
  const {
    canvasRgba,
    canvasW,
    canvasH,
    enclosingRectPx,
    inkRectPx,
    innerBgRgb,
    fullCanvasW = canvasW,
    fullCanvasH = canvasH,
    scanOffsetX = 0,
    scanOffsetY = 0,
    siblingRunRectsNorm,
  } = params;
  const reject: ExpandableUiPillAnalysis = {
    qualifies: false,
    containerRectPx: { ...enclosingRectPx },
    containerRectNorm: {
      x: enclosingRectPx.x / Math.max(1, canvasW),
      y: enclosingRectPx.y / Math.max(1, canvasH),
      w: enclosingRectPx.w / Math.max(1, canvasW),
      h: enclosingRectPx.h / Math.max(1, canvasH),
    },
    expandAnchor: 'left',
    capPx: 6,
    padLeftPx: 8,
    padRightPx: 8,
    outerBgRgb: [255, 255, 255],
    innerBgRgb,
    hasVisibleBorder: false,
  };

  if (canvasW < 24 || canvasH < 24) return reject;

  // Expand by 1-2px outward if there is a crisp 1-2px contrasting border stroke hugging the interior box
  let bx0 = Math.max(0, Math.floor(enclosingRectPx.x));
  let by0 = Math.max(0, Math.floor(enclosingRectPx.y));
  let bx1 = Math.min(canvasW - 1, Math.ceil(enclosingRectPx.x + enclosingRectPx.w - 1));
  let by1 = Math.min(canvasH - 1, Math.ceil(enclosingRectPx.y + enclosingRectPx.h - 1));

  // Probe the surround cleanly beyond any 1..6px HiDPI border stroke to get the true page/card color first
  const initialH = Math.max(1, by1 - by0 + 1);
  const farOuterOffset = Math.max(7, Math.min(14, Math.round(initialH * 0.18)));
  const farOuterProbe = sampleOuterRingRgb(
    canvasRgba,
    canvasW,
    canvasH,
    { x: bx0, y: by0, w: bx1 - bx0 + 1, h: initialH },
    farOuterOffset
  );
  let outerBgRgb = farOuterProbe.rgb;

  // Check if a 1..8px border ring immediately outside [bx0..bx1, by0..by1] differs from outerBgRgb
  let hasVisibleBorder = false;
  const fillVsOuterDist = rgbDist(
    innerBgRgb[0],
    innerBgRgb[1],
    innerBgRgb[2],
    outerBgRgb[0],
    outerBgRgb[1],
    outerBgRgb[2]
  );
  const expandBorderSide = (
    coords: Array<[number, number]>
  ): boolean => {
    let borderHits = 0;
    for (const [cx, cy] of coords) {
      if (cx < 0 || cx >= canvasW || cy < 0 || cy >= canvasH) continue;
      const idx = (cy * canvasW + cx) * 4;
      const dOuter = rgbDist(
        canvasRgba[idx],
        canvasRgba[idx + 1],
        canvasRgba[idx + 2],
        outerBgRgb[0],
        outerBgRgb[1],
        outerBgRgb[2]
      );
      const dInner = rgbDist(
        canvasRgba[idx],
        canvasRgba[idx + 1],
        canvasRgba[idx + 2],
        innerBgRgb[0],
        innerBgRgb[1],
        innerBgRgb[2]
      );
      if (dOuter >= 16 && (dInner >= 14 || fillVsOuterDist >= 18)) {
        borderHits++;
      }
    }
    return coords.length > 0 && borderHits / coords.length >= 0.55;
  };

  const midX = Math.round((bx0 + bx1) * 0.5);
  const midY = Math.round((by0 + by1) * 0.5);
  const q1X = Math.round(bx0 + (bx1 - bx0) * 0.35);
  const q3X = Math.round(bx0 + (bx1 - bx0) * 0.65);
  // For left/right curved pill end-caps, probe right at the vertical apex (midY ± 2px) so semicircular curvature
  // doesn't prematurely stop border detection before reaching the outermost stroke pixel.
  const apexDelta = Math.max(1, Math.min(3, Math.floor(initialH * 0.06)));
  const a1Y = Math.max(by0, midY - apexDelta);
  const a3Y = Math.min(by1, midY + apexDelta);
  const maxBorderSteps = Math.max(4, Math.min(8, Math.round(initialH * 0.14)));

  for (let step = 0; step < maxBorderSteps; step++) {
    let grew = false;
    if (by0 > 0 && expandBorderSide([[q1X, by0 - 1], [midX, by0 - 1], [q3X, by0 - 1]])) {
      by0--;
      grew = true;
      hasVisibleBorder = true;
    }
    if (by1 < canvasH - 1 && expandBorderSide([[q1X, by1 + 1], [midX, by1 + 1], [q3X, by1 + 1]])) {
      by1++;
      grew = true;
      hasVisibleBorder = true;
    }
    if (bx0 > 0 && expandBorderSide([[bx0 - 1, a1Y], [bx0 - 1, midY], [bx0 - 1, a3Y]])) {
      bx0--;
      grew = true;
      hasVisibleBorder = true;
    }
    if (bx1 < canvasW - 1 && expandBorderSide([[bx1 + 1, a1Y], [bx1 + 1, midY], [bx1 + 1, a3Y]])) {
      bx1++;
      grew = true;
      hasVisibleBorder = true;
    }
    if (!grew) break;
  }

  // Add 1px AA margin around the outer border/fill edge so rounded corner anti-aliasing stays crisp
  bx0 = Math.max(0, bx0 - 1);
  by0 = Math.max(0, by0 - 1);
  bx1 = Math.min(canvasW - 1, bx1 + 1);
  by1 = Math.min(canvasH - 1, by1 + 1);

  const boxW = bx1 - bx0 + 1;
  const boxH = by1 - by0 + 1;

  // Re-sample the surround cleanly outside the finalized pill + border box
  const outerProbe = sampleOuterRingRgb(
    canvasRgba,
    canvasW,
    canvasH,
    { x: bx0, y: by0, w: boxW, h: boxH },
    3
  );
  outerBgRgb = outerProbe.rgb;

  // Compact UI button / pill / badge geometry checks (reject giant cards, panels, and tall callouts)
  if (boxW < inkRectPx.w + 8 || boxH < inkRectPx.h + 6) return reject;
  if (boxW > fullCanvasW * 0.58) return reject;
  if (boxH > Math.max(inkRectPx.h * 3.1, 78)) return reject;
  if (boxW / Math.max(1, boxH) < 1.12) return reject;

  const topGapPx = Math.max(0, inkRectPx.y - by0);
  const bottomGapPx = Math.max(0, by1 + 1 - (inkRectPx.y + inkRectPx.h));
  if (Math.abs(topGapPx - bottomGapPx) > Math.max(10, boxH * 0.34)) {
    return reject;
  }
  // A real button/pill hugs its single line of text vertically; large top/bottom gaps indicate a card/panel
  const maxVertPadPx = Math.max(26, inkRectPx.h * 1.25);
  if (topGapPx > maxVertPadPx || bottomGapPx > maxVertPadPx) {
    return reject;
  }

  // Must visually stand out from its outer surround (either distinct fill OR crisp border stroke)
  const fillContrast = rgbDist(
    innerBgRgb[0],
    innerBgRgb[1],
    innerBgRgb[2],
    outerBgRgb[0],
    outerBgRgb[1],
    outerBgRgb[2]
  );
  if (fillContrast < 18 && !hasVisibleBorder) {
    return reject;
  }

  // Require uniform-enough outer surround (avoid cutting through complex photo textures with 3-slice)
  if (outerProbe.variance > 34) {
    return reject;
  }

  const containerRectPx: PixelRect = { x: bx0, y: by0, w: boxW, h: boxH };
  const containerRectNorm: NormalizedRect = {
    x: (scanOffsetX + bx0) / Math.max(1, fullCanvasW),
    y: (scanOffsetY + by0) / Math.max(1, fullCanvasH),
    w: boxW / Math.max(1, fullCanvasW),
    h: boxH / Math.max(1, fullCanvasH),
  };

  // Multi-line card guard #1: if ANY other detected text run overlaps this container, it is a card/panel,
  // NEVER a single-line 3-slice button/pill!
  if (siblingRunRectsNorm && siblingRunRectsNorm.length > 0) {
    const cx0 = containerRectNorm.x;
    const cy0 = containerRectNorm.y;
    const cx1 = cx0 + containerRectNorm.w;
    const cy1 = cy0 + containerRectNorm.h;
    for (const sib of siblingRunRectsNorm) {
      const ix0 = Math.max(cx0, sib.x);
      const iy0 = Math.max(cy0, sib.y);
      const ix1 = Math.min(cx1, sib.x + sib.w);
      const iy1 = Math.min(cy1, sib.y + sib.h);
      if (ix1 > ix0 && iy1 > iy0) {
        const interArea = (ix1 - ix0) * (iy1 - iy0);
        const sibArea = Math.max(1e-6, sib.w * sib.h);
        if (interArea / sibArea >= 0.12) {
          return reject;
        }
      }
    }
  }

  // Multi-line card guard #2: inspect the flat interior bands strictly ABOVE and BELOW the text line
  // inside the container (inset past rounded end caps and top/bottom border strokes). A real button/pill
  // has clean uniform fill above/below its label; if >6% of interior pixels strongly contrast with
  // innerBgRgb (e.g. an undetected sub-label, heading, or divider inside a card), reject!
  const capInsetX = Math.min(Math.round(boxW * 0.28), Math.max(8, Math.round(boxH * 0.56)));
  const borderInsetY = Math.max(5, Math.min(12, Math.round(boxH * 0.18)));
  const checkBandDirty = (bandY0: number, bandY1: number): boolean => {
    const yStart = Math.max(by0 + borderInsetY, bandY0);
    const yEnd = Math.min(by1 - borderInsetY, bandY1);
    const xStart = bx0 + capInsetX;
    const xEnd = bx1 - capInsetX;
    if (yEnd - yStart < 4 || xEnd - xStart < 10) return false;
    let total = 0;
    let foreign = 0;
    const stepX = Math.max(1, Math.floor((xEnd - xStart) / 48));
    const stepY = Math.max(1, Math.floor((yEnd - yStart) / 14));
    for (let y = yStart; y <= yEnd; y += stepY) {
      const row = y * canvasW;
      for (let x = xStart; x <= xEnd; x += stepX) {
        const p = (row + x) * 4;
        const d = rgbDist(
          canvasRgba[p],
          canvasRgba[p + 1],
          canvasRgba[p + 2],
          innerBgRgb[0],
          innerBgRgb[1],
          innerBgRgb[2]
        );
        total++;
        if (d > 38) foreign++;
      }
    }
    return total >= 16 && foreign / total > 0.06;
  };
  if (
    checkBandDirty(by0 + borderInsetY, Math.floor(inkRectPx.y) - 4) ||
    checkBandDirty(Math.ceil(inkRectPx.y + inkRectPx.h) + 4, by1 - borderInsetY)
  ) {
    return reject;
  }

  const centerXNorm = containerRectNorm.x + containerRectNorm.w * 0.5;
  const rightNorm = containerRectNorm.x + containerRectNorm.w;
  let expandAnchor: PillExpandAnchor = 'left';
  if (Math.abs(centerXNorm - 0.5) <= 0.09) {
    expandAnchor = 'center';
  } else if (rightNorm >= 0.72 && containerRectNorm.x >= 0.42) {
    expandAnchor = 'right';
  }

  const padLeftPx = Math.max(6, Math.round(inkRectPx.x - bx0));
  const padRightPx = Math.max(6, Math.round(bx1 + 1 - (inkRectPx.x + inkRectPx.w)));
  // Cap width preserves semicircular pill ends (up to 0.52 * H) while leaving a clean middle strip to stretch
  const capPx = Math.max(
    4,
    Math.min(Math.round(boxH * 0.54), Math.floor(boxW * 0.34))
  );

  return {
    qualifies: true,
    containerRectPx,
    containerRectNorm,
    expandAnchor,
    capPx,
    padLeftPx,
    padRightPx,
    outerBgRgb,
    innerBgRgb,
    hasVisibleBorder,
  };
}

/**
 * Flood-fills from the 4 outer edges/corners of a cropped element RGBA buffer to turn exterior
 * surround pixels (`rgbDist <= threshold` from `outerBgRgb`) transparent (`alpha = 0`), with a
 * smooth 1px anti-aliased edge ramp. Interior pixels of the same color (e.g. a white checkmark
 * inside a teal circular badge) are NEVER touched because flood-fill cannot cross the badge edge.
 */
export function buildTransparentElementCutoutRgba(params: {
  rgba: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
  outerBgRgb: [number, number, number];
  colorThreshold?: number;
  /** Restrict exterior alpha removal strictly to the left/right end caps (for 3-slice pills) */
  capOnlyPx?: number;
}): Uint8ClampedArray {
  const { rgba, width, height, outerBgRgb, colorThreshold = 16, capOnlyPx } = params;
  const out = new Uint8ClampedArray(rgba.length);
  out.set(rgba);

  if (width < 4 || height < 4) return out;
  const [bgR, bgG, bgB] = outerBgRgb;
  const total = width * height;
  const visited = new Uint8Array(total);
  const exterior = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const inAllowedZone = (x: number) =>
    capOnlyPx == null || x < capOnlyPx || x >= width - capOnlyPx;

  const trySeed = (x: number, y: number) => {
    if (!inAllowedZone(x)) return;
    const p = y * width + x;
    if (visited[p]) return;
    const idx = p * 4;
    if (rgbDist(rgba[idx], rgba[idx + 1], rgba[idx + 2], bgR, bgG, bgB) <= colorThreshold) {
      visited[p] = 1;
      exterior[p] = 1;
      queue[tail++] = p;
    }
  };

  // Seed strictly along the outer perimeter
  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;

    const neighbors: Array<[number, number]> = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      if (!inAllowedZone(nx)) continue;
      const np = ny * width + nx;
      if (visited[np]) continue;
      const nIdx = np * 4;
      if (rgbDist(rgba[nIdx], rgba[nIdx + 1], rgba[nIdx + 2], bgR, bgG, bgB) <= colorThreshold) {
        visited[np] = 1;
        exterior[np] = 1;
        queue[tail++] = np;
      }
    }
  }

  // Apply alpha=0 to exterior pixels and gentle AA feather on 1px boundary pixels touching exterior
  const softMax = colorThreshold + 18;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (exterior[p]) {
        out[p * 4 + 3] = 0;
        continue;
      }
      if (!inAllowedZone(x)) continue;
      const touchesExterior =
        (x > 0 && exterior[p - 1] === 1) ||
        (x < width - 1 && exterior[p + 1] === 1) ||
        (y > 0 && exterior[p - width] === 1) ||
        (y < height - 1 && exterior[p + width] === 1);
      if (touchesExterior) {
        const idx = p * 4;
        const d = rgbDist(rgba[idx], rgba[idx + 1], rgba[idx + 2], bgR, bgG, bgB);
        if (d < softMax) {
          const frac = Math.max(0, Math.min(1, (d - colorThreshold * 0.65) / (softMax - colorThreshold * 0.65)));
          out[idx + 3] = Math.round(out[idx + 3] * frac);
        }
      }
    }
  }

  return out;
}

/**
 * Erases original text glyphs inside a detected UI button/pill crop while preserving the pill's
 * exact interior gradient, rounded corners, and border stroke, then strips exterior corner surround
 * to alpha = 0 so the 3-slice expanded pill composites cleanly over any background.
 */
export function buildErasedUiPillBackdropRgba(params: {
  containerRgba: Uint8ClampedArray | Uint8Array;
  containerW: number;
  containerH: number;
  inkRectInContainer: PixelRect;
  tightAlphaMask: Float32Array;
  innerBgRgb: [number, number, number];
  outerBgRgb: [number, number, number];
  capPx: number;
}): Uint8ClampedArray {
  const {
    containerRgba,
    containerW,
    containerH,
    inkRectInContainer,
    tightAlphaMask,
    innerBgRgb,
    outerBgRgb,
    capPx,
  } = params;

  const erased = buildGlyphMaskedErasePatchRgba({
    winRgba: containerRgba,
    winW: containerW,
    winH: containerH,
    editBoxInWin: { x: 0, y: 0, w: containerW, h: containerH },
    inkBoxInWin: {
      x: Math.round(inkRectInContainer.x),
      y: Math.round(inkRectInContainer.y),
      w: Math.max(1, Math.round(inkRectInContainer.w)),
      h: Math.max(1, Math.round(inkRectInContainer.h)),
    },
    tightAlphaMask,
    bgRgb: innerBgRgb,
    dilateRadiusPx: 2,
    featherRadiusPx: 2,
    hasGradientBackground: true,
    texturedBackground: false,
  });

  // Composite the glyph-erasure overlay onto the full opaque container pixels so the entire pill body,
  // rounded end caps, and border strokes stay 100% opaque while ONLY the original text glyphs are erased!
  const composited = new Uint8ClampedArray(containerW * containerH * 4);
  for (let i = 0; i < containerW * containerH; i++) {
    const p = i * 4;
    const ea = (erased.rgba[p + 3] ?? 0) / 255;
    const inv = 1 - ea;
    composited[p] = Math.round(containerRgba[p] * inv + erased.rgba[p] * ea);
    composited[p + 1] = Math.round(containerRgba[p + 1] * inv + erased.rgba[p + 1] * ea);
    composited[p + 2] = Math.round(containerRgba[p + 2] * inv + erased.rgba[p + 2] * ea);
    composited[p + 3] = 255;
  }

  // Make ONLY exterior pixels outside the rounded pill end-caps transparent so expansion never paints corner halos
  return buildTransparentElementCutoutRgba({
    rgba: composited,
    width: containerW,
    height: containerH,
    outerBgRgb,
    colorThreshold: 15,
    capOnlyPx: Math.min(containerW, capPx + 2),
  });
}

/**
 * Horizontal 3-slice renderer for rounded UI buttons, pills, and outlined badges:
 * - Preserves left cap [0 .. capPx] and right cap [srcW - capPx .. srcW] 1:1 (exact rounded corners & borders)
 * - Smoothly stretches the clean middle slice horizontally to fill [dstCapPx .. dstW - dstCapPx]
 *   (preserving exact vertical gradients, top/bottom borders, and subtle bottom shadows).
 */
export function renderThreeSliceContainerRgba(params: {
  srcRgba: Uint8ClampedArray | Uint8Array;
  srcW: number;
  srcH: number;
  dstW: number;
  dstH: number;
  capPx: number;
}): Uint8ClampedArray {
  const { srcRgba, srcW, srcH, dstW, dstH, capPx } = params;
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  if (srcW < 4 || srcH < 2 || dstW < 4 || dstH < 2) return out;

  const scaleY = srcH / dstH;
  // Scale cap proportionally with vertical scale so circular ends stay perfectly circular (1:1 aspect)!
  const safeSrcCap = Math.max(2, Math.min(Math.floor(srcW * 0.42), Math.round(capPx)));
  const dstCap = Math.max(2, Math.min(Math.floor(dstW * 0.45), Math.round(safeSrcCap * (dstH / srcH))));

  const srcMidStart = safeSrcCap;
  const srcMidSpan = Math.max(1, srcW - safeSrcCap * 2);
  const dstMidStart = dstCap;
  const dstMidEnd = Math.max(dstCap, dstW - dstCap);
  const dstMidSpan = Math.max(1, dstMidEnd - dstMidStart);

  const sampleBilinear = (fx: number, fy: number, outIdx: number) => {
    const cx = Math.max(0, Math.min(srcW - 1, fx));
    const cy = Math.max(0, Math.min(srcH - 1, fy));
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(srcW - 1, x0 + 1);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const tx = cx - x0;
    const ty = cy - y0;

    const i00 = (y0 * srcW + x0) * 4;
    const i10 = (y0 * srcW + x1) * 4;
    const i01 = (y1 * srcW + x0) * 4;
    const i11 = (y1 * srcW + x1) * 4;

    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;

    out[outIdx] = Math.round(srcRgba[i00] * w00 + srcRgba[i10] * w10 + srcRgba[i01] * w01 + srcRgba[i11] * w11);
    out[outIdx + 1] = Math.round(srcRgba[i00 + 1] * w00 + srcRgba[i10 + 1] * w10 + srcRgba[i01 + 1] * w01 + srcRgba[i11 + 1] * w11);
    out[outIdx + 2] = Math.round(srcRgba[i00 + 2] * w00 + srcRgba[i10 + 2] * w10 + srcRgba[i01 + 2] * w01 + srcRgba[i11 + 2] * w11);
    out[outIdx + 3] = Math.round(srcRgba[i00 + 3] * w00 + srcRgba[i10 + 3] * w10 + srcRgba[i01 + 3] * w01 + srcRgba[i11 + 3] * w11);
  };

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, (y + 0.5) * scaleY - 0.5);
    const rowOff = y * dstW;
    for (let x = 0; x < dstW; x++) {
      let sx: number;
      if (x < dstMidStart) {
        sx = (x / Math.max(1, dstCap)) * safeSrcCap;
      } else if (x >= dstMidEnd) {
        const rightFrac = (x - dstMidEnd) / Math.max(1, dstW - dstMidEnd);
        sx = srcW - safeSrcCap + rightFrac * safeSrcCap;
      } else {
        const midFrac = (x - dstMidStart) / dstMidSpan;
        sx = srcMidStart + midFrac * Math.max(0, srcMidSpan - 1);
      }
      sampleBilinear(sx, sy, (rowOff + x) * 4);
    }
  }

  return out;
}

/**
 * Computes the auto-expanded normalized bounding box for a UI button/pill/badge as replacement
 * text grows longer than the original button label, honoring its natural page anchor (`left`,
 * `center`, `right`) and clamping cleanly against sibling runs and page margins.
 */
export function computeExpandedUiContainerRect(params: {
  origContainerNorm: NormalizedRect;
  padLeftNorm: number;
  padRightNorm: number;
  measuredNewTextWidthNorm: number;
  expandAnchor: PillExpandAnchor;
  minSafeX?: number;
  maxSafeX?: number;
}): NormalizedRect {
  const {
    origContainerNorm,
    padLeftNorm,
    padRightNorm,
    measuredNewTextWidthNorm,
    expandAnchor,
    minSafeX = 0.012,
    maxSafeX = 0.988,
  } = params;

  const origLeft = origContainerNorm.x;
  const origRight = origContainerNorm.x + origContainerNorm.w;
  const origCenter = (origLeft + origRight) * 0.5;
  const neededW = Math.max(
    origContainerNorm.w,
    measuredNewTextWidthNorm + padLeftNorm + padRightNorm
  );

  if (neededW <= origContainerNorm.w + 1e-6) {
    return { ...origContainerNorm };
  }

  let desiredLeft = origLeft;
  let desiredRight = origRight;

  if (expandAnchor === 'center') {
    desiredLeft = Math.min(origLeft, origCenter - neededW * 0.5);
    desiredRight = Math.max(origRight, origCenter + neededW * 0.5);
  } else if (expandAnchor === 'right') {
    desiredRight = origRight;
    desiredLeft = Math.min(origLeft, origRight - neededW);
  } else {
    desiredLeft = origLeft;
    desiredRight = Math.max(origRight, origLeft + neededW);
  }

  const clampedMinX = Math.max(0.004, Math.min(origLeft, minSafeX));
  const clampedMaxX = Math.min(0.996, Math.max(origRight, maxSafeX));

  let finalLeft = Math.max(clampedMinX, Math.min(origLeft, desiredLeft));
  let finalRight = Math.min(clampedMaxX, Math.max(origRight, desiredRight));

  // If centered pill hit one edge, borrow remaining needed width from the opposite free side cleanly
  if (expandAnchor === 'center' && finalRight - finalLeft < neededW) {
    const deficit = neededW - (finalRight - finalLeft);
    if (finalLeft <= clampedMinX + 1e-4) {
      finalRight = Math.min(clampedMaxX, finalRight + deficit);
    } else if (finalRight >= clampedMaxX - 1e-4) {
      finalLeft = Math.max(clampedMinX, finalLeft - deficit);
    }
  }

  return {
    x: finalLeft,
    y: origContainerNorm.y,
    w: Math.max(origContainerNorm.w, finalRight - finalLeft),
    h: origContainerNorm.h,
  };
}

/**
 * Estimates the local page/card surround color around a clicked point `(px, py)` by sampling
 * expanding square rings until a low-variance surround ring is found (or falling back to a wide
 * page-level sample).
 */
function estimateLocalSurroundRgb(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  px: number,
  py: number
): [number, number, number] {
  const seedIdx = (py * width + px) * 4;
  const seedR = rgba[seedIdx];
  const seedG = rgba[seedIdx + 1];
  const seedB = rgba[seedIdx + 2];

  const radii = [18, 34, 58, 96, 150];
  let bestRgb: [number, number, number] = [255, 255, 255];
  let bestScore = -1;

  for (const r of radii) {
    const x0 = Math.max(0, px - r);
    const y0 = Math.max(0, py - r);
    const x1 = Math.min(width - 1, px + r);
    const y1 = Math.min(height - 1, py + r);
    const sample = sampleOuterRingRgb(rgba, width, height, { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, 0);
    const distFromSeed = rgbDist(sample.rgb[0], sample.rgb[1], sample.rgb[2], seedR, seedG, seedB);
    // Prefer a uniform ring that genuinely differs from the clicked foreground color
    if (distFromSeed >= 18 && sample.variance <= 28) {
      return sample.rgb;
    }
    const score = distFromSeed - sample.variance * 0.7;
    if (score > bestScore) {
      bestScore = score;
      bestRgb = sample.rgb;
    }
  }

  return bestRgb;
}

/**
 * Smart Snap-to-Element Detector (< 4 ms, 100% local RGBA pixel math):
 * Given a single click or hover point `(pointNorm)` on a screenshot canvas, detects the tight
 * bounding box of the visual UI element underneath:
 * 1. Filled icons, circular avatars, colored badges, buttons, logos, or widgets (via bounded
 *    foreground connected-component flood-fill with 2px bridge so multi-part icons stay unified!).
 * 2. Bordered UI cards / white metric boxes / inputs (via 4-way ray-cast to crisp border strokes
 *    verified along parallel rays).
 * Cleanly returns `{ found: false }` when clicking empty page background.
 */
export function detectElementBoundsAtPoint(params: {
  rgba: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
  pointNorm: { x: number; y: number };
}): SnappedElementResult {
  const { rgba, width, height, pointNorm } = params;
  const none: SnappedElementResult = {
    found: false,
    kind: 'none',
    rectPx: { x: 0, y: 0, w: 0, h: 0 },
    rectNorm: { x: 0, y: 0, w: 0, h: 0 },
    outerBgRgb: [255, 255, 255],
    transparentExterior: false,
  };

  if (width < 24 || height < 24) return none;
  const px = Math.max(1, Math.min(width - 2, Math.round(pointNorm.x * width)));
  const py = Math.max(1, Math.min(height - 2, Math.round(pointNorm.y * height)));

  const seedIdx = (py * width + px) * 4;
  const seedRgb: [number, number, number] = [rgba[seedIdx], rgba[seedIdx + 1], rgba[seedIdx + 2]];
  const localBgRgb = estimateLocalSurroundRgb(rgba, width, height, px, py);
  const contrastFromLocalBg = rgbDist(
    seedRgb[0],
    seedRgb[1],
    seedRgb[2],
    localBgRgb[0],
    localBgRgb[1],
    localBgRgb[2]
  );

  // Path A helper: bounded foreground connected-component flood-fill against a target background RGB
  const runForegroundFloodFill = (
    startPxX: number,
    startPxY: number,
    bgRgb: [number, number, number]
  ): { x0: number; y0: number; bw: number; bh: number } | null => {
    const stride = width * height > 900_000 ? 2 : 1;
    const gw = Math.ceil(width / stride);
    const gh = Math.ceil(height / stride);
    const visited = new Uint8Array(gw * gh);
    const maxVisit = Math.floor(gw * gh * 0.42);
    const queue = new Int32Array(Math.min(gw * gh, maxVisit + 64));
    let head = 0;
    let tail = 0;

    const sx = Math.min(gw - 1, Math.floor(startPxX / stride));
    const sy = Math.min(gh - 1, Math.floor(startPxY / stride));
    const startP = sy * gw + sx;
    visited[startP] = 1;
    queue[tail++] = startP;

    let minGx = sx;
    let maxGx = sx;
    let minGy = sy;
    let maxGy = sy;
    let count = 0;

    const fgThreshold = 17;
    const isFgCell = (gx: number, gy: number): boolean => {
      const cx = Math.min(width - 1, gx * stride);
      const cy = Math.min(height - 1, gy * stride);
      const idx = (cy * width + cx) * 4;
      return rgbDist(rgba[idx], rgba[idx + 1], rgba[idx + 2], bgRgb[0], bgRgb[1], bgRgb[2]) >= fgThreshold;
    };

    // 8-neighbor + 2-cell bridge lets anti-aliased multi-part icons (e.g. white glyph inside colored badge) stay unified!
    const offsets: Array<[number, number]> = [
      [-1, 0], [1, 0], [0, -1], [0, 1],
      [-1, -1], [1, -1], [-1, 1], [1, 1],
      [-2, 0], [2, 0], [0, -2], [0, 2],
    ];

    let overflowed = false;
    while (head < tail) {
      const p = queue[head++];
      const gx = p % gw;
      const gy = (p - gx) / gw;
      count++;
      if (count > maxVisit) {
        overflowed = true;
        break;
      }
      if (gx < minGx) minGx = gx;
      if (gx > maxGx) maxGx = gx;
      if (gy < minGy) minGy = gy;
      if (gy > maxGy) maxGy = gy;

      for (const [dx, dy] of offsets) {
        const nx = gx + dx;
        const ny = gy + dy;
        if (nx < 0 || nx >= gw || ny < 0 || ny >= gh) continue;
        const np = ny * gw + nx;
        if (visited[np]) continue;
        if (isFgCell(nx, ny)) {
          visited[np] = 1;
          if (tail < queue.length) {
            queue[tail++] = np;
          }
        }
      }
    }

    if (overflowed || count < 4) return null;
    const padPx = Math.max(2, stride + 1);
    const x0 = Math.max(0, minGx * stride - padPx);
    const y0 = Math.max(0, minGy * stride - padPx);
    const x1 = Math.min(width - 1, (maxGx + 1) * stride - 1 + padPx);
    const y1 = Math.min(height - 1, (maxGy + 1) * stride - 1 + padPx);
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const tooSmall = bw < 12 || bh < 12;
    const tooHuge = bw > width * 0.78 && bh > height * 0.72;
    if (tooSmall || tooHuge) return null;
    return { x0, y0, bw, bh };
  };

  // Path A: Clicked pixel contrasts clearly with its surrounding background -> bounded foreground component flood-fill
  // (Handles circular avatars, colored icons, status pills, buttons, charts, badges, logos!)
  if (contrastFromLocalBg >= 18) {
    let comp = runForegroundFloodFill(px, py, localBgRgb);

    // Nested inner-glyph awareness: if the user clicked a small inner symbol (e.g. white checkmark
    // or white dot inside a colored circular icon/badge), step outward 1 level to snap the WHOLE badge!
    if (comp && comp.bw <= width * 0.16 && comp.bh <= height * 0.16) {
      const immediateRing = sampleOuterRingRgb(
        rgba,
        width,
        height,
        { x: comp.x0, y: comp.y0, w: comp.bw, h: comp.bh },
        2
      );
      const widePad = Math.max(22, Math.round(Math.max(comp.bw, comp.bh) * 1.45));
      const wideRing = sampleOuterRingRgb(
        rgba,
        width,
        height,
        { x: comp.x0, y: comp.y0, w: comp.bw, h: comp.bh },
        widePad
      );
      const badgeContrastsWithPage = rgbDist(
        immediateRing.rgb[0],
        immediateRing.rgb[1],
        immediateRing.rgb[2],
        wideRing.rgb[0],
        wideRing.rgb[1],
        wideRing.rgb[2]
      );
      if (badgeContrastsWithPage >= 20 && wideRing.variance <= 30) {
        // Seed on the enclosing colored badge just outside the inner glyph!
        const badgeSeedX = Math.max(1, Math.min(width - 2, comp.x0 - 2));
        const badgeSeedY = Math.max(1, Math.min(height - 2, Math.round(comp.y0 + comp.bh * 0.5)));
        const outerComp = runForegroundFloodFill(badgeSeedX, badgeSeedY, wideRing.rgb);
        if (outerComp && outerComp.bw >= comp.bw && outerComp.bh >= comp.bh) {
          comp = outerComp;
        }
      }
    }

    if (comp) {
      const outerCheck = sampleOuterRingRgb(
        rgba,
        width,
        height,
        { x: comp.x0, y: comp.y0, w: comp.bw, h: comp.bh },
        2
      );
      return {
        found: true,
        kind: 'filled-element',
        rectPx: { x: comp.x0, y: comp.y0, w: comp.bw, h: comp.bh },
        rectNorm: {
          x: comp.x0 / width,
          y: comp.y0 / height,
          w: comp.bw / width,
          h: comp.bh / height,
        },
        outerBgRgb: outerCheck.rgb,
        // Lift with transparent exterior corners when the surround ring is cleanly uniform!
        transparentExterior: outerCheck.variance <= 26,
      };
    }
  }

  // Path B: Clicked inside a light/white interior of a bordered UI card, modal box, or input field!
  // Ray-cast outward in 4 directions to find crisp border edges that differ from seedRgb,
  // then verify border continuity so empty page space never false-triggers.
  const borderThreshold = 14;
  const maxCardW = Math.round(width * 0.72);
  const maxCardH = Math.round(height * 0.68);

  const isBorderOrOutside = (x: number, y: number): boolean => {
    const idx = (y * width + x) * 4;
    return rgbDist(rgba[idx], rgba[idx + 1], rgba[idx + 2], seedRgb[0], seedRgb[1], seedRgb[2]) >= borderThreshold;
  };

  // Scan along 3 parallel probe lines per direction to jump over small text/icons inside a card
  const findWall = (dirX: number, dirY: number, maxSteps: number): number | null => {
    const perpOffset = 10;
    for (let d = 6; d <= maxSteps; d++) {
      const cx = px + dirX * d;
      const cy = py + dirY * d;
      if (cx <= 1 || cx >= width - 2 || cy <= 1 || cy >= height - 2) return null;

      // Require a continuous edge across 3 parallel probes (-10, 0, +10) so we hit a real card edge, not a single letter!
      let hits = 0;
      for (const off of [-perpOffset, 0, perpOffset]) {
        const tx = Math.max(0, Math.min(width - 1, cx + (dirY !== 0 ? off : 0)));
        const ty = Math.max(0, Math.min(height - 1, cy + (dirX !== 0 ? off : 0)));
        if (isBorderOrOutside(tx, ty)) hits++;
      }
      if (hits === 3) {
        // Confirm the edge continues slightly wider (±22px) so it's a real horizontal/vertical card edge
        let wideHits = 0;
        for (const off of [-22, -12, 12, 22]) {
          const tx = Math.max(0, Math.min(width - 1, cx + (dirY !== 0 ? off : 0)));
          const ty = Math.max(0, Math.min(height - 1, cy + (dirX !== 0 ? off : 0)));
          if (isBorderOrOutside(tx, ty)) wideHits++;
        }
        if (wideHits >= 3) {
          return dirX !== 0 ? cx : cy;
        }
      }
    }
    return null;
  };

  const leftWall = findWall(-1, 0, maxCardW);
  const rightWall = findWall(1, 0, maxCardW);
  const topWall = findWall(0, -1, maxCardH);
  const botWall = findWall(0, 1, maxCardH);

  if (leftWall !== null && rightWall !== null && topWall !== null && botWall !== null) {
    // Include 2px outer border stroke
    const x0 = Math.max(0, leftWall - 2);
    const y0 = Math.max(0, topWall - 2);
    const x1 = Math.min(width - 1, rightWall + 2);
    const y1 = Math.min(height - 1, botWall + 2);
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;

    if (bw >= 28 && bh >= 22 && !(bw > width * 0.72 && bh > height * 0.68)) {
      const outerCheck = sampleOuterRingRgb(rgba, width, height, { x: x0, y: y0, w: bw, h: bh }, 3);
      return {
        found: true,
        kind: 'bordered-card',
        rectPx: { x: x0, y: y0, w: bw, h: bh },
        rectNorm: {
          x: x0 / width,
          y: y0 / height,
          w: bw / width,
          h: bh / height,
        },
        outerBgRgb: outerCheck.rgb,
        transparentExterior: outerCheck.variance <= 24,
      };
    }
  }

  return none;
}
