import { cropRgbaRegion, resizeRgbaBilinear } from './ocrPipeline';

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface InpaintCropWindow {
  cropRect: PixelRect;
  maskOffsetX: number;
  maskOffsetY: number;
  maskWidth: number;
  maskHeight: number;
  inferWidth: number;
  inferHeight: number;
}

/**
 * Computes a near-square, context-rich crop window around a masked box so MI-GAN v2
 * never suffers aspect-ratio distortion when resizing internally to 512x512.
 */
export function computeInpaintCropWindow(
  maskRectPx: PixelRect,
  imageW: number,
  imageH: number,
  maxCropSide = 512
): InpaintCropWindow {
  const safeImgW = Math.max(16, Math.round(imageW));
  const safeImgH = Math.max(16, Math.round(imageH));

  const mx0 = Math.max(0, Math.min(safeImgW - 2, Math.floor(maskRectPx.x)));
  const my0 = Math.max(0, Math.min(safeImgH - 2, Math.floor(maskRectPx.y)));
  const mx1 = Math.max(mx0 + 2, Math.min(safeImgW, Math.ceil(maskRectPx.x + maskRectPx.w)));
  const my1 = Math.max(my0 + 2, Math.min(safeImgH, Math.ceil(maskRectPx.y + maskRectPx.h)));
  const maskW = mx1 - mx0;
  const maskH = my1 - my0;

  // Target a square context window around the mask center to preserve 1:1 aspect ratio for MI-GAN
  const desiredSide = Math.min(
    Math.max(safeImgW, safeImgH),
    Math.max(256, Math.round(Math.max(maskW, maskH) * 2.2))
  );
  const targetW = Math.min(safeImgW, desiredSide);
  const targetH = Math.min(safeImgH, desiredSide);

  const centerX = (mx0 + mx1) * 0.5;
  const centerY = (my0 + my1) * 0.5;

  let cx0 = Math.round(centerX - targetW * 0.5);
  let cy0 = Math.round(centerY - targetH * 0.5);
  cx0 = Math.max(0, Math.min(safeImgW - targetW, cx0));
  cy0 = Math.max(0, Math.min(safeImgH - targetH, cy0));

  // Ensure the full mask box stays strictly inside the crop
  cx0 = Math.min(cx0, mx0);
  cy0 = Math.min(cy0, my0);
  const cx1 = Math.min(safeImgW, Math.max(cx0 + targetW, mx1));
  const cy1 = Math.min(safeImgH, Math.max(cy0 + targetH, my1));

  const cropW = Math.max(8, cx1 - cx0);
  const cropH = Math.max(8, cy1 - cy0);

  const longest = Math.max(cropW, cropH);
  const scale = longest > maxCropSide ? maxCropSide / longest : 1;
  const inferWidth = Math.max(32, Math.round((cropW * scale) / 8) * 8);
  const inferHeight = Math.max(32, Math.round((cropH * scale) / 8) * 8);

  return {
    cropRect: { x: cx0, y: cy0, w: cropW, h: cropH },
    maskOffsetX: mx0 - cx0,
    maskOffsetY: my0 - cy0,
    maskWidth: maskW,
    maskHeight: maskH,
    inferWidth,
    inferHeight,
  };
}

/**
 * Builds binary alpha mask (255 inside erase region, 0 outside) for a rectangular erase box.
 */
export function buildRectEraseMaskAlpha(
  width: number,
  height: number,
  rect: PixelRect
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(width, Math.ceil(rect.x + rect.w));
  const y1 = Math.min(height, Math.ceil(rect.y + rect.h));

  for (let y = y0; y < y1; y++) {
    const row = y * width;
    for (let x = x0; x < x1; x++) {
      mask[row + x] = 255;
    }
  }
  return mask;
}

/**
 * Measures local high-frequency texture complexity (second-order roughness) in the clean ring
 * immediately surrounding the erase box.
 * - Solid cards, paper, and smooth linear gradients score very low (~0..5).
 * - Rich photographic / patterned textures score high (>= 14).
 */
export function measureBorderTextureComplexity(
  cropRgba: Uint8ClampedArray | Uint8Array,
  cropW: number,
  cropH: number,
  maskRect: PixelRect
): number {
  const ring = 6;
  const rx0 = Math.max(1, Math.floor(maskRect.x) - ring);
  const ry0 = Math.max(1, Math.floor(maskRect.y) - ring);
  const rx1 = Math.min(cropW - 2, Math.ceil(maskRect.x + maskRect.w) + ring);
  const ry1 = Math.min(cropH - 2, Math.ceil(maskRect.y + maskRect.h) + ring);

  const mx0 = Math.floor(maskRect.x) - 1;
  const my0 = Math.floor(maskRect.y) - 1;
  const mx1 = Math.ceil(maskRect.x + maskRect.w) + 1;
  const my1 = Math.ceil(maskRect.y + maskRect.h) + 1;

  const laplacians: number[] = [];

  for (let y = ry0; y <= ry1; y++) {
    for (let x = rx0; x <= rx1; x++) {
      if (x >= mx0 && x <= mx1 && y >= my0 && y <= my1) continue;
      const p = (y * cropW + x) * 4;
      const pL = (y * cropW + (x - 1)) * 4;
      const pR = (y * cropW + (x + 1)) * 4;
      const pU = ((y - 1) * cropW + x) * 4;
      const pD = ((y + 1) * cropW + x) * 4;

      // Second-order discrete Laplacian cancels constant colors AND linear gradients!
      let diff = 0;
      for (let c = 0; c < 3; c++) {
        const lap = Math.abs(
          4 * cropRgba[p + c] -
            cropRgba[pL + c] -
            cropRgba[pR + c] -
            cropRgba[pU + c] -
            cropRgba[pD + c]
        );
        diff += lap / 4;
      }
      laplacians.push(diff / 3);
    }
  }

  if (laplacians.length === 0) return 0;
  // Use 35th-percentile roughness: even ultra-dense anti-aliased paragraphs (Latin/CJK/Hindi)
  // touching both top and bottom borders still expose >=35% smooth background pixels (Laplacian ~0),
  // whereas genuinely textured/photographic surfaces remain rough everywhere (>=14).
  laplacians.sort((a, b) => a - b);
  return laplacians[Math.floor(laplacians.length * 0.35)];
}

/**
 * Converts RGBA crop + erase mask (255 = erase, 0 = keep) into exact
 * migan_pipeline_v2.onnx inputs:
 * - image: uint8 [1, 3, H, W] RGB
 * - mask: uint8 [1, 1, H, W] where 255 = KEEP original, 0 = ERASE/INPAINT
 */
export function buildMiganInputTensors(
  cropRgba: Uint8ClampedArray | Uint8Array,
  cropW: number,
  cropH: number,
  eraseMaskAlpha: Uint8Array
): { image: Uint8Array; mask: Uint8Array } {
  const hw = cropW * cropH;
  const image = new Uint8Array(3 * hw);
  const mask = new Uint8Array(hw);

  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    image[i] = cropRgba[p];
    image[hw + i] = cropRgba[p + 1];
    image[2 * hw + i] = cropRgba[p + 2];
    // MI-GAN v2 convention: 255 = KEEP, 0 = ERASE/INPAINT
    mask[i] = eraseMaskAlpha[i] > 127 ? 0 : 255;
  }

  return { image, mask };
}

/**
 * Converts MI-GAN v2 output tensor [1, 3, H, W] uint8 RGB back to RGBA,
 * feathering smoothly at mask boundaries so patches blend seamlessly over paper/gradients.
 */
export function miganOutputToFeatheredPatchRgba(
  outputChw: Uint8Array | Uint8ClampedArray,
  originalRgba: Uint8ClampedArray | Uint8Array,
  eraseMaskAlpha: Uint8Array,
  width: number,
  height: number,
  featherRadius = 2
): Uint8ClampedArray {
  const hw = width * height;
  const out = new Uint8ClampedArray(hw * 4);

  const blendMask = new Float32Array(hw);
  if (featherRadius <= 0) {
    for (let i = 0; i < hw; i++) {
      blendMask[i] = eraseMaskAlpha[i] > 127 ? 1 : 0;
    }
  } else {
    const r = Math.min(6, Math.max(1, Math.round(featherRadius)));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (eraseMaskAlpha[idx] > 127) {
          blendMask[idx] = 1;
          continue;
        }
        let minDistSq = (r + 1) * (r + 1);
        for (let dy = -r; dy <= r; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          const row = ny * width;
          for (let dx = -r; dx <= r; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            if (eraseMaskAlpha[row + nx] > 127) {
              const d2 = dx * dx + dy * dy;
              if (d2 < minDistSq) minDistSq = d2;
            }
          }
        }
        const dist = Math.sqrt(minDistSq);
        blendMask[idx] = dist <= r ? Math.max(0, 1 - dist / (r + 0.5)) : 0;
      }
    }
  }

  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    const a = blendMask[i];
    const inv = 1 - a;
    out[p] = Math.round(outputChw[i] * a + originalRgba[p] * inv);
    out[p + 1] = Math.round(outputChw[hw + i] * a + originalRgba[p + 1] * inv);
    out[p + 2] = Math.round(outputChw[2 * hw + i] * a + originalRgba[p + 2] * inv);
    out[p + 3] = 255;
  }

  return out;
}

/**
 * Solves a 3x3 linear system A * [a, b, c]^T = rhs using Gaussian elimination with pivoting.
 */
function solve3x3(
  m: [number, number, number, number, number, number, number, number, number],
  rhs: [number, number, number]
): [number, number, number] | null {
  const a = [
    [m[0], m[1], m[2], rhs[0]],
    [m[3], m[4], m[5], rhs[1]],
    [m[6], m[7], m[8], rhs[2]],
  ];

  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let row = col + 1; row < 3; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-9) return null;
    if (pivot !== col) {
      const tmp = a[col];
      a[col] = a[pivot];
      a[pivot] = tmp;
    }
    const div = a[col][col];
    for (let j = col; j < 4; j++) a[col][j] /= div;
    for (let row = 0; row < 3; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      for (let j = col; j < 4; j++) a[row][j] -= factor * a[col][j];
    }
  }
  return [a[0][3], a[1][3], a[2][3]];
}

export type PatchReconstructionMode =
  | 'plane'
  | 'horizontal-seam'
  | 'vertical-seam'
  | 'corner'
  | 'harmonic';

interface StripSample {
  r: number;
  g: number;
  b: number;
  spread: number;
  maxStep: number;
  valid: boolean;
}

function maxRgbDiff(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = Math.abs(r1 - r2);
  const dg = Math.abs(g1 - g2);
  const db = Math.abs(b1 - b2);
  return dr >= dg ? (dr >= db ? dr : db) : dg >= db ? dg : db;
}

function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

function computeStripMedoid(
  rgba: Uint8ClampedArray | Uint8Array,
  indices: number[]
): StripSample {
  const n = indices.length;
  if (n === 0) {
    return { r: 255, g: 255, b: 255, spread: 255, maxStep: 255, valid: false };
  }
  if (n === 1) {
    const p = indices[0] * 4;
    return { r: rgba[p], g: rgba[p + 1], b: rgba[p + 2], spread: 0, maxStep: 0, valid: true };
  }

  let bestIdx = 0;
  let bestSum = Infinity;
  let maxStep = 0;
  for (let i = 0; i < n; i++) {
    const pi = indices[i] * 4;
    const ri = rgba[pi];
    const gi = rgba[pi + 1];
    const bi = rgba[pi + 2];
    if (i > 0) {
      const prev = indices[i - 1] * 4;
      const step = maxRgbDiff(ri, gi, bi, rgba[prev], rgba[prev + 1], rgba[prev + 2]);
      if (step > maxStep) maxStep = step;
    }
    let sum = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const pj = indices[j] * 4;
      sum += maxRgbDiff(ri, gi, bi, rgba[pj], rgba[pj + 1], rgba[pj + 2]);
    }
    if (sum < bestSum) {
      bestSum = sum;
      bestIdx = i;
    }
  }

  const bp = indices[bestIdx] * 4;
  const br = rgba[bp];
  const bg = rgba[bp + 1];
  const bb = rgba[bp + 2];

  const dists: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const p = indices[i] * 4;
    dists[i] = maxRgbDiff(br, bg, bb, rgba[p], rgba[p + 1], rgba[p + 2]);
  }
  dists.sort((a, b) => a - b);
  const spread = percentileSorted(dists, 0.75);

  return { r: br, g: bg, b: bb, spread, maxStep, valid: true };
}

function sampleHorizontalStrip(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  y: number,
  xStart: number,
  xEnd: number
): StripSample {
  const indices: number[] = [];
  const row = y * width;
  for (let x = xStart; x <= xEnd; x++) {
    indices.push(row + x);
  }
  return computeStripMedoid(rgba, indices);
}

function sampleVerticalStrip(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  x: number,
  yStart: number,
  yEnd: number
): StripSample {
  const indices: number[] = [];
  for (let y = yStart; y <= yEnd; y++) {
    indices.push(y * width + x);
  }
  return computeStripMedoid(rgba, indices);
}

/**
 * Checks whether a horizontal pixel span of >=6px (ideally 14..18px) is genuinely flat &
 * continuous (like a table rule or banner edge) rather than oscillating text glyph strokes.
 */
function isFlatHorizontalRun(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  y: number,
  x0: number,
  x1: number,
  refR: number,
  refG: number,
  refB: number
): boolean {
  const len = x1 - x0 + 1;
  if (len < 6) return false;
  const row = y * width;
  let matching = 0;
  let highSteps = 0;
  for (let x = x0; x <= x1; x++) {
    const p = (row + x) * 4;
    if (maxRgbDiff(rgba[p], rgba[p + 1], rgba[p + 2], refR, refG, refB) <= 14) {
      matching++;
    }
    if (x > x0) {
      const prev = (row + x - 1) * 4;
      if (maxRgbDiff(rgba[p], rgba[p + 1], rgba[p + 2], rgba[prev], rgba[prev + 1], rgba[prev + 2]) > 14) {
        highSteps++;
      }
    }
  }
  return matching / len >= 0.85 && highSteps <= 1;
}

function isFlatVerticalRun(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  x: number,
  y0: number,
  y1: number,
  refR: number,
  refG: number,
  refB: number
): boolean {
  const len = y1 - y0 + 1;
  if (len < 6) return false;
  let matching = 0;
  let highSteps = 0;
  for (let y = y0; y <= y1; y++) {
    const p = (y * width + x) * 4;
    if (maxRgbDiff(rgba[p], rgba[p + 1], rgba[p + 2], refR, refG, refB) <= 14) {
      matching++;
    }
    if (y > y0) {
      const prev = ((y - 1) * width + x) * 4;
      if (maxRgbDiff(rgba[p], rgba[p + 1], rgba[p + 2], rgba[prev], rgba[prev + 1], rgba[prev + 2]) > 14) {
        highSteps++;
      }
    }
  }
  return matching / len >= 0.85 && highSteps <= 1;
}

function neighborMedianRgb(
  strips: StripSample[],
  idx: number,
  offsets: number[]
): { r: number; g: number; b: number; agreement: number } | null {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (const off of offsets) {
    const ni = idx + off;
    if (ni < 0 || ni >= strips.length) continue;
    const s = strips[ni];
    if (!s.valid) continue;
    rs.push(s.r);
    gs.push(s.g);
    bs.push(s.b);
  }
  if (rs.length === 0) return null;
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  const mr = rs[mid];
  const mg = gs[mid];
  const mb = bs[mid];
  let maxDist = 0;
  for (let i = 0; i < rs.length; i++) {
    const d = maxRgbDiff(rs[i], gs[i], bs[i], mr, mg, mb);
    if (d > maxDist) maxDist = d;
  }
  return { r: mr, g: mg, b: mb, agreement: maxDist };
}

/**
 * Resolves clean opposing endpoints (A vs B) along a 1D strip of rows/columns,
 * rejecting isolated one-sided glyph/icon outliers so they never streak across the patch.
 */
function resolveStripPairEndpoints(
  sideA: StripSample[],
  sideB: StripSample[],
  hasA: boolean,
  hasB: boolean
): Array<{ rA: number; gA: number; bA: number; rB: number; gB: number; bB: number }> {
  const len = Math.max(sideA.length, sideB.length);
  const out: Array<{ rA: number; gA: number; bA: number; rB: number; gB: number; bB: number }> =
    new Array(len);

  for (let i = 0; i < len; i++) {
    const a = hasA ? sideA[i] : { r: 255, g: 255, b: 255, spread: 255, maxStep: 255, valid: false };
    const b = hasB ? sideB[i] : { r: 255, g: 255, b: 255, spread: 255, maxStep: 255, valid: false };

    if (a.valid && b.valid) {
      const aNoisy = a.spread > 14 || a.maxStep > 24;
      const bNoisy = b.spread > 14 || b.maxStep > 24;
      const diffAB = maxRgbDiff(a.r, a.g, a.b, b.r, b.g, b.b);
      if (aNoisy && bNoisy) {
        // Both sides sit on oscillating text strokes — pull clean background from nearby non-noisy rows!
        const cleanNeigh = (list: StripSample[]): { r: number; g: number; b: number } | null => {
          const rs: number[] = [];
          const gs: number[] = [];
          const bs: number[] = [];
          for (const off of [-16, -12, -8, -4, 4, 8, 12, 16]) {
            const ni = i + off;
            if (ni < 0 || ni >= list.length) continue;
            const s = list[ni];
            if (!s.valid || s.spread > 12 || s.maxStep > 20) continue;
            rs.push(s.r);
            gs.push(s.g);
            bs.push(s.b);
          }
          if (rs.length === 0) return null;
          rs.sort((x, y) => x - y);
          gs.sort((x, y) => x - y);
          bs.sort((x, y) => x - y);
          const m = Math.floor(rs.length / 2);
          return { r: rs[m], g: gs[m], b: bs[m] };
        };
        const ca = cleanNeigh(sideA);
        const cb = cleanNeigh(sideB);
        if (ca && cb) {
          out[i] = { rA: ca.r, gA: ca.g, bA: ca.b, rB: cb.r, gB: cb.g, bB: cb.b };
          continue;
        } else if (ca) {
          out[i] = { rA: ca.r, gA: ca.g, bA: ca.b, rB: ca.r, gB: ca.g, bB: ca.b };
          continue;
        } else if (cb) {
          out[i] = { rA: cb.r, gA: cb.g, bA: cb.b, rB: cb.r, gB: cb.g, bB: cb.b };
          continue;
        }
      }
      if (diffAB <= 18 && !aNoisy && !bNoisy) {
        out[i] = { rA: a.r, gA: a.g, bA: a.b, rB: b.r, gB: b.g, bB: b.b };
      } else {
        // Opposing edges disagree sharply at this row/col:
        // First check if one side is a bounded foreground island (word/logo protruding into one edge)
        // bracketed above AND below by the opposing side's color!
        const isBracketedBy = (
          list: StripSample[],
          idx: number,
          targetR: number,
          targetG: number,
          targetB: number
        ): boolean => {
          let foundAbove = false;
          for (let k = idx - 1; k >= 0; k--) {
            const s = list[k];
            if (s.valid && maxRgbDiff(s.r, s.g, s.b, targetR, targetG, targetB) <= 18) {
              foundAbove = true;
              break;
            }
          }
          if (!foundAbove) return false;
          for (let k = idx + 1; k < list.length; k++) {
            const s = list[k];
            if (s.valid && maxRgbDiff(s.r, s.g, s.b, targetR, targetG, targetB) <= 18) {
              return true;
            }
          }
          return false;
        };

        const aIsIsland = isBracketedBy(sideA, i, b.r, b.g, b.b);
        const bIsIsland = isBracketedBy(sideB, i, a.r, a.g, a.b);

        if (aIsIsland && !bIsIsland) {
          out[i] = { rA: b.r, gA: b.g, bA: b.b, rB: b.r, gB: b.g, bB: b.b };
        } else if (bIsIsland && !aIsIsland) {
          out[i] = { rA: a.r, gA: a.g, bA: a.b, rB: a.r, gB: a.g, bB: a.b };
        } else {
          // Otherwise check which side matches its local & wider neighbors and has lower strip spread
          const neighA = neighborMedianRgb(sideA, i, [-12, -8, -4, -2, 2, 4, 8, 12]);
          const neighB = neighborMedianRgb(sideB, i, [-12, -8, -4, -2, 2, 4, 8, 12]);
          const devA = neighA ? maxRgbDiff(a.r, a.g, a.b, neighA.r, neighA.g, neighA.b) : 0;
          const devB = neighB ? maxRgbDiff(b.r, b.g, b.b, neighB.r, neighB.g, neighB.b) : 0;
          const scoreA = devA + a.spread * 0.75;
          const scoreB = devB + b.spread * 0.75;

          if (scoreA + 10 < scoreB) {
            out[i] = { rA: a.r, gA: a.g, bA: a.b, rB: a.r, gB: a.g, bB: a.b };
          } else if (scoreB + 10 < scoreA) {
            out[i] = { rA: b.r, gA: b.g, bA: b.b, rB: b.r, gB: b.g, bB: b.b };
          } else {
            out[i] = { rA: a.r, gA: a.g, bA: a.b, rB: b.r, gB: b.g, bB: b.b };
          }
        }
      }
    } else if (a.valid || b.valid) {
      // Single-side (box touches page edge): reject noisy glyph spikes using surrounding neighbors,
      // while preserving crisp 1px lines (which have spread <= 12).
      const activeList = a.valid ? sideA : sideB;
      const s = a.valid ? a : b;
      let r = s.r;
      let g = s.g;
      let bl = s.b;
      if (s.spread > 18) {
        const before = neighborMedianRgb(activeList, i, [-4, -3, -2]);
        const after = neighborMedianRgb(activeList, i, [2, 3, 4]);
        if (
          before &&
          after &&
          maxRgbDiff(before.r, before.g, before.b, after.r, after.g, after.b) <= 14
        ) {
          const avgR = (before.r + after.r) * 0.5;
          const avgG = (before.g + after.g) * 0.5;
          const avgB = (before.b + after.b) * 0.5;
          if (maxRgbDiff(r, g, bl, avgR, avgG, avgB) > 20) {
            r = avgR;
            g = avgG;
            bl = avgB;
          }
        }
      }
      out[i] = { rA: r, gA: g, bA: bl, rB: r, gB: g, bB: bl };
    } else {
      out[i] = { rA: 255, gA: 255, bA: 255, rB: 255, gB: 255, bB: 255 };
    }
  }
  return out;
}

/**
 * Reconstructs a masked patch locally using a 4-tier geometric solver:
 * 1. Robust IRLS 2D linear plane (exact for solid surfaces, paper, and smooth gradients).
 * 2. Horizontal row-continuity (propagates crisp banner edges, horizontal dividers & zebra stripes).
 * 3. Vertical column-continuity (propagates crisp sidebars & vertical column boundaries).
 * 4. Rectangular L-corner solver (restores card/panel corners including 1px borders).
 */
export function reconstructMaskedPatchDetailed(
  cropRgba: Uint8ClampedArray | Uint8Array,
  eraseMaskAlpha: Uint8Array,
  width: number,
  height: number,
  iterations = 28
): { rgba: Uint8ClampedArray; mode: PatchReconstructionMode } {
  const hw = width * height;
  const rBuf = new Float32Array(hw);
  const gBuf = new Float32Array(hw);
  const bBuf = new Float32Array(hw);
  const isMasked = new Uint8Array(hw);

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      rBuf[idx] = cropRgba[p];
      gBuf[idx] = cropRgba[p + 1];
      bBuf[idx] = cropRgba[p + 2];
      if (eraseMaskAlpha[idx] > 127) {
        isMasked[idx] = 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { rgba: new Uint8ClampedArray(cropRgba), mode: 'plane' };
  }

  const maskW = maxX - minX + 1;
  const maskH = maxY - minY + 1;

  // Collect clean perimeter samples in a 5px band outside the mask box
  const band = 5;
  const rx0 = Math.max(0, minX - band);
  const ry0 = Math.max(0, minY - band);
  const rx1 = Math.min(width - 1, maxX + band);
  const ry1 = Math.min(height - 1, maxY + band);

  const samples: Array<{
    x: number;
    y: number;
    px: number;
    py: number;
    r: number;
    g: number;
    b: number;
  }> = [];
  for (let y = ry0; y <= ry1; y++) {
    for (let x = rx0; x <= rx1; x++) {
      const idx = y * width + x;
      if (isMasked[idx]) continue;
      // Skip 1px halo right against mask in case user dragged tightly across anti-aliased ink
      if (x >= minX - 1 && x <= maxX + 1 && y >= minY - 1 && y <= maxY + 1) continue;
      const p = idx * 4;
      samples.push({
        x: x / Math.max(1, width),
        y: y / Math.max(1, height),
        px: x,
        py: y,
        r: cropRgba[p],
        g: cropRgba[p + 1],
        b: cropRgba[p + 2],
      });
    }
  }

  // Fit robust RGB gradient planes (5 IRLS passes reject even dense 30%+ surrounding text ink!)
  const fitPlane = (channel: 'r' | 'g' | 'b'): [number, number, number] => {
    const weights = new Float32Array(samples.length).fill(1);
    let coeffs: [number, number, number] = [0, 0, 255];

    for (let pass = 0; pass < 5; pass++) {
      let sxx = 0,
        sxy = 0,
        sx = 0,
        syy = 0,
        sy = 0,
        sw = 0;
      let sxz = 0,
        syz = 0,
        sz = 0;

      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const w = weights[i];
        const z = s[channel];
        sxx += w * s.x * s.x;
        sxy += w * s.x * s.y;
        sx += w * s.x;
        syy += w * s.y * s.y;
        sy += w * s.y;
        sw += w;
        sxz += w * s.x * z;
        syz += w * s.y * z;
        sz += w * z;
      }

      const solved = solve3x3(
        [sxx + 1e-5, sxy, sx, sxy, syy + 1e-5, sy, sx, sy, sw + 1e-5],
        [sxz, syz, sz]
      );
      if (solved) {
        coeffs = solved;
      } else if (sw > 0) {
        coeffs = [0, 0, sz / sw];
      }

      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const pred = coeffs[0] * s.x + coeffs[1] * s.y + coeffs[2];
        const err = Math.abs(s[channel] - pred);
        weights[i] = err <= 8 ? 1 : 8 / (err * err);
      }
    }
    return coeffs;
  };

  let chosenMode: PatchReconstructionMode = 'harmonic';

  if (samples.length >= 8) {
    const planeR = fitPlane('r');
    const planeG = fitPlane('g');
    const planeB = fitPlane('b');

    const evalPlane = (x: number, y: number): [number, number, number] => {
      const nx = x / Math.max(1, width);
      const ny = y / Math.max(1, height);
      return [
        planeR[0] * nx + planeR[1] * ny + planeR[2],
        planeG[0] * nx + planeG[1] * ny + planeG[2],
        planeB[0] * nx + planeB[1] * ny + planeB[2],
      ];
    };

    // Prepare clean directional border strips (depth 2..9px outside mask, fallback to 1px if near edge)
    const stripDepth = 9;
    const leftX1 = minX >= 2 ? minX - 2 : minX - 1;
    const leftX0 = Math.max(0, minX - stripDepth);
    const hasLeft = leftX1 >= leftX0 && minX > 0;

    const rightX0 = maxX <= width - 3 ? maxX + 2 : maxX + 1;
    const rightX1 = Math.min(width - 1, maxX + stripDepth);
    const hasRight = rightX1 >= rightX0 && maxX < width - 1;

    const topY1 = minY >= 2 ? minY - 2 : minY - 1;
    const topY0 = Math.max(0, minY - stripDepth);
    const hasTop = topY1 >= topY0 && minY > 0;

    const botY0 = maxY <= height - 3 ? maxY + 2 : maxY + 1;
    const botY1 = Math.min(height - 1, maxY + stripDepth);
    const hasBot = botY1 >= botY0 && maxY < height - 1;

    const leftStrip: StripSample[] = new Array(maskH);
    const rightStrip: StripSample[] = new Array(maskH);
    let matchedHorizBands = 0;
    const wideLeftX0 = Math.max(0, minX - 18);
    const wideRightX1 = Math.min(width - 1, maxX + 18);

    const cleanAllErrs: number[] = [];
    const cleanLeftErrs: number[] = [];
    const cleanRightErrs: number[] = [];
    const cleanTopErrs: number[] = [];
    const cleanBotErrs: number[] = [];

    for (let dy = 0; dy < maskH; dy++) {
      const y = minY + dy;
      const ls = hasLeft
        ? sampleHorizontalStrip(cropRgba, width, y, leftX0, leftX1)
        : { r: 255, g: 255, b: 255, spread: 255, maxStep: 255, valid: false };
      const rs = hasRight
        ? sampleHorizontalStrip(cropRgba, width, y, rightX0, rightX1)
        : { r: 255, g: 255, b: 255, spread: 255, maxStep: 255, valid: false };
      leftStrip[dy] = ls;
      rightStrip[dy] = rs;

      if (ls.valid && ls.spread <= 14 && ls.maxStep <= 16) {
        const [pr, pg, pb] = evalPlane((leftX0 + leftX1) * 0.5, y);
        const err = maxRgbDiff(ls.r, ls.g, ls.b, pr, pg, pb);
        cleanLeftErrs.push(err);
        cleanAllErrs.push(err);
      }
      if (rs.valid && rs.spread <= 14 && rs.maxStep <= 16) {
        const [pr, pg, pb] = evalPlane((rightX0 + rightX1) * 0.5, y);
        const err = maxRgbDiff(rs.r, rs.g, rs.b, pr, pg, pb);
        cleanRightErrs.push(err);
        cleanAllErrs.push(err);
      }

      // Detect crisp continuous horizontal divider lines or stripes crossing BOTH left & right borders
      // Require genuine wider flat continuity so aligned text letters on left/right NEVER trigger streaks!
      if (
        ls.valid &&
        rs.valid &&
        leftX1 - leftX0 >= 3 &&
        rightX1 - rightX0 >= 3 &&
        ls.spread <= 10 &&
        rs.spread <= 10 &&
        ls.maxStep <= 12 &&
        rs.maxStep <= 12 &&
        maxRgbDiff(ls.r, ls.g, ls.b, rs.r, rs.g, rs.b) <= 14
      ) {
        const [pr, pg, pb] = evalPlane(minX + maskW * 0.5, y);
        if (
          maxRgbDiff(ls.r, ls.g, ls.b, pr, pg, pb) > 22 &&
          isFlatHorizontalRun(cropRgba, width, y, wideLeftX0, leftX1, ls.r, ls.g, ls.b) &&
          isFlatHorizontalRun(cropRgba, width, y, rightX0, wideRightX1, rs.r, rs.g, rs.b)
        ) {
          matchedHorizBands++;
        }
      }
    }

    const topStrip: StripSample[] = new Array(maskW);
    const botStrip: StripSample[] = new Array(maskW);
    let matchedVertBands = 0;
    const wideTopY0 = Math.max(0, minY - 18);
    const wideBotY1 = Math.min(height - 1, maxY + 18);

    for (let dx = 0; dx < maskW; dx++) {
      const x = minX + dx;
      const ts = hasTop
        ? sampleVerticalStrip(cropRgba, width, x, topY0, topY1)
        : { r: 255, g: 255, b: 255, spread: 255, maxStep: 255, valid: false };
      const bs = hasBot
        ? sampleVerticalStrip(cropRgba, width, x, botY0, botY1)
        : { r: 255, g: 255, b: 255, spread: 255, maxStep: 255, valid: false };
      topStrip[dx] = ts;
      botStrip[dx] = bs;

      if (ts.valid && ts.spread <= 14 && ts.maxStep <= 16) {
        const [pr, pg, pb] = evalPlane(x, (topY0 + topY1) * 0.5);
        const err = maxRgbDiff(ts.r, ts.g, ts.b, pr, pg, pb);
        cleanTopErrs.push(err);
        cleanAllErrs.push(err);
      }
      if (bs.valid && bs.spread <= 14 && bs.maxStep <= 16) {
        const [pr, pg, pb] = evalPlane(x, (botY0 + botY1) * 0.5);
        const err = maxRgbDiff(bs.r, bs.g, bs.b, pr, pg, pb);
        cleanBotErrs.push(err);
        cleanAllErrs.push(err);
      }

      // Detect crisp continuous vertical divider lines or stripes crossing BOTH top & bottom borders
      if (
        ts.valid &&
        bs.valid &&
        topY1 - topY0 >= 3 &&
        botY1 - botY0 >= 3 &&
        ts.spread <= 10 &&
        bs.spread <= 10 &&
        ts.maxStep <= 12 &&
        bs.maxStep <= 12 &&
        maxRgbDiff(ts.r, ts.g, ts.b, bs.r, bs.g, bs.b) <= 14
      ) {
        const [pr, pg, pb] = evalPlane(x, minY + maskH * 0.5);
        if (
          maxRgbDiff(ts.r, ts.g, ts.b, pr, pg, pb) > 22 &&
          isFlatVerticalRun(cropRgba, width, x, wideTopY0, topY1, ts.r, ts.g, ts.b) &&
          isFlatVerticalRun(cropRgba, width, x, botY0, wideBotY1, bs.r, bs.g, bs.b)
        ) {
          matchedVertBands++;
        }
      }
    }

    // Measure how well the single global plane explains CLEAN (low-spread) border strips.
    // Excluding noisy oscillating text strokes prevents dense paragraphs from falsely triggering seam smears!
    cleanAllErrs.sort((a, b) => a - b);
    cleanTopErrs.sort((a, b) => a - b);
    cleanBotErrs.sort((a, b) => a - b);
    cleanLeftErrs.sort((a, b) => a - b);
    cleanRightErrs.sort((a, b) => a - b);

    const planeP85 = percentileSorted(cleanAllErrs, 0.85);
    const maxSideMedErr = Math.max(
      percentileSorted(cleanTopErrs, 0.5),
      percentileSorted(cleanBotErrs, 0.5),
      percentileSorted(cleanLeftErrs, 0.5),
      percentileSorted(cleanRightErrs, 0.5)
    );
    const planeFailure = Math.max(planeP85, maxSideMedErr);

    const needsStructuralSeam =
      planeFailure > 14 || matchedHorizBands > 0 || matchedVertBands > 0;

    let appliedStructural = false;

    if (needsStructuralSeam) {
      // Score Model 1: Horizontal Row-Continuity (banners, horizontal dividers, zebra table rows)
      let horizErr = Infinity;
      if (hasLeft || hasRight) {
        const lrDiffs: number[] = [];
        if (hasLeft && hasRight) {
          for (let dy = 0; dy < maskH; dy++) {
            const l = leftStrip[dy];
            const r = rightStrip[dy];
            if (l.spread <= 24 && r.spread <= 24) {
              lrDiffs.push(maxRgbDiff(l.r, l.g, l.b, r.r, r.g, r.b));
            }
          }
          if (lrDiffs.length === 0) {
            for (let dy = 0; dy < maskH; dy++) {
              lrDiffs.push(
                maxRgbDiff(
                  leftStrip[dy].r,
                  leftStrip[dy].g,
                  leftStrip[dy].b,
                  rightStrip[dy].r,
                  rightStrip[dy].g,
                  rightStrip[dy].b
                )
              );
            }
          }
          lrDiffs.sort((a, b) => a - b);
        }
        const lrP60 = hasLeft && hasRight ? percentileSorted(lrDiffs, 0.6) : 0;

        // Helper: distinguish a genuine contiguous perpendicular structural boundary (L-corner/sidebar)
        // from narrow oscillating typography strokes (e.g. a bold heading sitting right below a banner).
        const measurePerpStepErr = (
          strip: StripSample[],
          refA: StripSample,
          refB: StripSample,
          hasA: boolean,
          hasB: boolean
        ): number => {
          const n = strip.length;
          if (n === 0) return 0;
          // If one corner endpoint sits directly on noisy typography (spread > 18) while the other
          // is clean uniform background, anchor on the clean endpoint instead of smearing ink across.
          const useA = hasA && (!hasB || refA.spread <= 18 || refB.spread > 18);
          const useB = hasB && (!hasA || refB.spread <= 18 || refA.spread > 18);
          const diffs: number[] = new Array(n);
          let maxContiguousBad = 0;
          let curBad = 0;
          let transitions = 0;
          let prevBad = false;

          for (let i = 0; i < n; i++) {
            const t = (i + 1) / (n + 1);
            const pr = useA && useB ? refA.r * (1 - t) + refB.r * t : useA ? refA.r : refB.r;
            const pg = useA && useB ? refA.g * (1 - t) + refB.g * t : useA ? refA.g : refB.g;
            const pb = useA && useB ? refA.b * (1 - t) + refB.b * t : useA ? refA.b : refB.b;
            const d = maxRgbDiff(strip[i].r, strip[i].g, strip[i].b, pr, pg, pb);
            diffs[i] = d;
            const isBad = d > 20;
            if (isBad) {
              curBad++;
              if (curBad > maxContiguousBad) maxContiguousBad = curBad;
            } else {
              curBad = 0;
            }
            if (i > 0 && isBad !== prevBad) {
              transitions++;
            }
            prevBad = isBad;
          }

          // Narrow strokes or high-frequency letter oscillation (>= 5 transitions) are adjacent text,
          // NOT a solid structural boundary/card corner.
          const minBlockLen = Math.max(10, Math.floor(n * 0.22));
          if (maxContiguousBad < minBlockLen || transitions >= 5) {
            return 0;
          }
          diffs.sort((a, b) => a - b);
          return percentileSorted(diffs, 0.72);
        };

        let topConsistencyErr = 0;
        if (hasTop) {
          const refY = topY1;
          const refL = hasLeft
            ? sampleHorizontalStrip(cropRgba, width, refY, leftX0, leftX1)
            : leftStrip[0];
          const refR = hasRight
            ? sampleHorizontalStrip(cropRgba, width, refY, rightX0, rightX1)
            : rightStrip[0];
          topConsistencyErr = measurePerpStepErr(topStrip, refL, refR, hasLeft, hasRight);
        }

        let botConsistencyErr = 0;
        if (hasBot) {
          const refY = botY0;
          const refL = hasLeft
            ? sampleHorizontalStrip(cropRgba, width, refY, leftX0, leftX1)
            : leftStrip[maskH - 1];
          const refR = hasRight
            ? sampleHorizontalStrip(cropRgba, width, refY, rightX0, rightX1)
            : rightStrip[maskH - 1];
          botConsistencyErr = measurePerpStepErr(botStrip, refL, refR, hasLeft, hasRight);
        }

        horizErr = Math.max(lrP60, topConsistencyErr, botConsistencyErr);
      }

      // Score Model 2: Vertical Column-Continuity (sidebars, vertical dividers, multi-column splits)
      let vertErr = Infinity;
      if (hasTop || hasBot) {
        const tbDiffs: number[] = [];
        if (hasTop && hasBot) {
          for (let dx = 0; dx < maskW; dx++) {
            const t = topStrip[dx];
            const b = botStrip[dx];
            if (t.spread <= 24 && b.spread <= 24) {
              tbDiffs.push(maxRgbDiff(t.r, t.g, t.b, b.r, b.g, b.b));
            }
          }
          if (tbDiffs.length === 0) {
            for (let dx = 0; dx < maskW; dx++) {
              tbDiffs.push(
                maxRgbDiff(
                  topStrip[dx].r,
                  topStrip[dx].g,
                  topStrip[dx].b,
                  botStrip[dx].r,
                  botStrip[dx].g,
                  botStrip[dx].b
                )
              );
            }
          }
          tbDiffs.sort((a, b) => a - b);
        }
        const tbP60 = hasTop && hasBot ? percentileSorted(tbDiffs, 0.6) : 0;

        const measureVertPerpStepErr = (
          strip: StripSample[],
          refT: StripSample,
          refB: StripSample
        ): number => {
          const n = strip.length;
          if (n === 0) return 0;
          const useT = hasTop && (!hasBot || refT.spread <= 18 || refB.spread > 18);
          const useB = hasBot && (!hasTop || refB.spread <= 18 || refT.spread > 18);
          const diffs: number[] = new Array(n);
          let maxContiguousBad = 0;
          let curBad = 0;
          let transitions = 0;
          let prevBad = false;
          for (let i = 0; i < n; i++) {
            const t = (i + 1) / (n + 1);
            const pr = useT && useB ? refT.r * (1 - t) + refB.r * t : useT ? refT.r : refB.r;
            const pg = useT && useB ? refT.g * (1 - t) + refB.g * t : useT ? refT.g : refB.g;
            const pb = useT && useB ? refT.b * (1 - t) + refB.b * t : useT ? refT.b : refB.b;
            const d = maxRgbDiff(strip[i].r, strip[i].g, strip[i].b, pr, pg, pb);
            diffs[i] = d;
            const isBad = d > 20;
            if (isBad) {
              curBad++;
              if (curBad > maxContiguousBad) maxContiguousBad = curBad;
            } else {
              curBad = 0;
            }
            if (i > 0 && isBad !== prevBad) {
              transitions++;
            }
            prevBad = isBad;
          }
          const minBlockLen = Math.max(10, Math.floor(n * 0.22));
          if (maxContiguousBad < minBlockLen || transitions >= 5) {
            return 0;
          }
          diffs.sort((a, b) => a - b);
          return percentileSorted(diffs, 0.72);
        };

        let leftConsistencyErr = 0;
        if (hasLeft) {
          const refX = leftX1;
          const refT = hasTop
            ? sampleVerticalStrip(cropRgba, width, refX, topY0, topY1)
            : topStrip[0];
          const refB = hasBot
            ? sampleVerticalStrip(cropRgba, width, refX, botY0, botY1)
            : botStrip[0];
          leftConsistencyErr = measureVertPerpStepErr(leftStrip, refT, refB);
        }

        let rightConsistencyErr = 0;
        if (hasRight) {
          const refX = rightX0;
          const refT = hasTop
            ? sampleVerticalStrip(cropRgba, width, refX, topY0, topY1)
            : topStrip[maskW - 1];
          const refB = hasBot
            ? sampleVerticalStrip(cropRgba, width, refX, botY0, botY1)
            : botStrip[maskW - 1];
          rightConsistencyErr = measureVertPerpStepErr(rightStrip, refT, refB);
        }

        vertErr = Math.max(tbP60, leftConsistencyErr, rightConsistencyErr);
      }

      // Decide between Horizontal Seam, Vertical Seam, and L-Corner
      const horizWins =
        horizErr <= 22 &&
        horizErr <= vertErr &&
        (planeFailure > 14 ? horizErr < planeFailure * 0.65 : matchedHorizBands > 0);
      const vertWins =
        !horizWins &&
        vertErr <= 22 &&
        (planeFailure > 14 ? vertErr < planeFailure * 0.65 : matchedVertBands > 0);

      if (horizWins) {
        const resolved = resolveStripPairEndpoints(leftStrip, rightStrip, hasLeft, hasRight);
        for (let dy = 0; dy < maskH; dy++) {
          const y = minY + dy;
          const rowOffset = y * width;
          const ep = resolved[dy];
          for (let dx = 0; dx < maskW; dx++) {
            const x = minX + dx;
            const idx = rowOffset + x;
            if (!isMasked[idx]) continue;
            const t = (dx + 1) / (maskW + 1);
            rBuf[idx] = ep.rA * (1 - t) + ep.rB * t;
            gBuf[idx] = ep.gA * (1 - t) + ep.gB * t;
            bBuf[idx] = ep.bA * (1 - t) + ep.bB * t;
          }
        }
        chosenMode = 'horizontal-seam';
        appliedStructural = true;
      } else if (vertWins) {
        const resolved = resolveStripPairEndpoints(topStrip, botStrip, hasTop, hasBot);
        for (let dx = 0; dx < maskW; dx++) {
          const x = minX + dx;
          const ep = resolved[dx];
          for (let dy = 0; dy < maskH; dy++) {
            const y = minY + dy;
            const idx = y * width + x;
            if (!isMasked[idx]) continue;
            const t = (dy + 1) / (maskH + 1);
            rBuf[idx] = ep.rA * (1 - t) + ep.rB * t;
            gBuf[idx] = ep.gA * (1 - t) + ep.gB * t;
            bBuf[idx] = ep.bA * (1 - t) + ep.bB * t;
          }
        }
        chosenMode = 'vertical-seam';
        appliedStructural = true;
      } else if (planeFailure > 14 && hasLeft && hasRight && hasTop && hasBot) {
        // Model 3: Rectangular L-corner solver (card/panel corner crossing both X and Y seams).
        // Strictly validates that BOTH outer background sides are individually uniform AND that
        // both card sides form clean single-step contiguous regions (never oscillating text strokes!).
        const cornerCandidates: Array<{
          bgX: StripSample[];
          bgY: StripSample[];
          cardX: StripSample[];
          cardY: StripSample[];
        }> = [
          { bgX: leftStrip, bgY: topStrip, cardX: rightStrip, cardY: botStrip }, // card enters bottom-right
          { bgX: rightStrip, bgY: topStrip, cardX: leftStrip, cardY: botStrip }, // card enters bottom-left
          { bgX: leftStrip, bgY: botStrip, cardX: rightStrip, cardY: topStrip }, // card enters top-right
          { bgX: rightStrip, bgY: botStrip, cardX: leftStrip, cardY: topStrip }, // card enters top-left
        ];

        const countBgCardTransitions = (
          strip: StripSample[],
          bgR: number,
          bgG: number,
          bgB: number
        ): number => {
          let transitions = 0;
          let prevInCard = maxRgbDiff(strip[0].r, strip[0].g, strip[0].b, bgR, bgG, bgB) > 16;
          for (let i = 1; i < strip.length; i++) {
            const inCard = maxRgbDiff(strip[i].r, strip[i].g, strip[i].b, bgR, bgG, bgB) > 16;
            if (inCard !== prevInCard) {
              transitions++;
              prevInCard = inCard;
            }
          }
          return transitions;
        };

        let bestCorner: {
          score: number;
          bgR: number;
          bgG: number;
          bgB: number;
          cardX: StripSample[];
          cardY: StripSample[];
        } | null = null;

        for (const cand of cornerCandidates) {
          const medStrip = (arr: StripSample[]) => {
            const rs = arr.map((s) => s.r).sort((a, b) => a - b);
            const gs = arr.map((s) => s.g).sort((a, b) => a - b);
            const bs = arr.map((s) => s.b).sort((a, b) => a - b);
            return [
              percentileSorted(rs, 0.5),
              percentileSorted(gs, 0.5),
              percentileSorted(bs, 0.5),
            ] as const;
          };

          const [bxR, bxG, bxB] = medStrip(cand.bgX);
          const [byR, byG, byB] = medStrip(cand.bgY);
          // Outer two sides must match each other closely
          if (maxRgbDiff(bxR, bxG, bxB, byR, byG, byB) > 16) continue;

          const bgR = (bxR + byR) * 0.5;
          const bgG = (bxG + byG) * 0.5;
          const bgB = (bxB + byB) * 0.5;

          // Validate EACH outer background side individually (prevents horizontal banners from
          // masquerading as L-corners when one side is much shorter than the other!)
          const bgXDevs = cand.bgX.map((s) => maxRgbDiff(s.r, s.g, s.b, bgR, bgG, bgB)).sort((a, b) => a - b);
          const bgYDevs = cand.bgY.map((s) => maxRgbDiff(s.r, s.g, s.b, bgR, bgG, bgB)).sort((a, b) => a - b);
          const bgXErr = percentileSorted(bgXDevs, 0.9);
          const bgYErr = percentileSorted(bgYDevs, 0.9);
          const bgErr = Math.max(bgXErr, bgYErr);
          if (bgErr > 18) continue;

          // Reject oscillating text strokes along either card edge (a true rectangular corner has <= 2 transitions!)
          const transX = countBgCardTransitions(cand.cardX, bgR, bgG, bgB);
          const transY = countBgCardTransitions(cand.cardY, bgR, bgG, bgB);
          if (transX === 0 || transY === 0 || transX > 3 || transY > 3) continue;

          // Collect clean interior (non-background, low-spread) pixels on cardX and cardY
          const cXNonBg = cand.cardX.filter(
            (s) => s.spread <= 20 && maxRgbDiff(s.r, s.g, s.b, bgR, bgG, bgB) > 16
          );
          const cYNonBg = cand.cardY.filter(
            (s) => s.spread <= 20 && maxRgbDiff(s.r, s.g, s.b, bgR, bgG, bgB) > 16
          );
          if (cXNonBg.length < 2 || cYNonBg.length < 2) continue;

          const [cxR, cxG, cxB] = medStrip(cXNonBg);
          const [cyR, cyG, cyB] = medStrip(cYNonBg);
          const cardMatchErr = maxRgbDiff(cxR, cxG, cxB, cyR, cyG, cyB);
          const totalScore = Math.max(bgErr, cardMatchErr);

          if (totalScore <= 22 && (!bestCorner || totalScore < bestCorner.score)) {
            bestCorner = {
              score: totalScore,
              bgR,
              bgG,
              bgB,
              cardX: cand.cardX,
              cardY: cand.cardY,
            };
          }
        }

        if (bestCorner) {
          const { bgR, bgG, bgB, cardX, cardY } = bestCorner;
          for (let dy = 0; dy < maskH; dy++) {
            const y = minY + dy;
            const rowOffset = y * width;
            const sx = cardX[dy];
            const distX = maxRgbDiff(sx.r, sx.g, sx.b, bgR, bgG, bgB);
            for (let dx = 0; dx < maskW; dx++) {
              const x = minX + dx;
              const idx = rowOffset + x;
              if (!isMasked[idx]) continue;
              const sy = cardY[dx];
              const distY = maxRgbDiff(sy.r, sy.g, sy.b, bgR, bgG, bgB);

              if (distX <= 14 || distY <= 14) {
                rBuf[idx] = bgR;
                gBuf[idx] = bgG;
                bBuf[idx] = bgB;
              } else if (maxRgbDiff(sx.r, sx.g, sx.b, sy.r, sy.g, sy.b) <= 16) {
                rBuf[idx] = (sx.r + sy.r) * 0.5;
                gBuf[idx] = (sx.g + sy.g) * 0.5;
                bBuf[idx] = (sx.b + sy.b) * 0.5;
              } else if (distX >= distY) {
                // Preserves crisp 1px horizontal card border along the top/bottom edge of the corner
                rBuf[idx] = sx.r;
                gBuf[idx] = sx.g;
                bBuf[idx] = sx.b;
              } else {
                // Preserves crisp 1px vertical card border along the left/right edge of the corner
                rBuf[idx] = sy.r;
                gBuf[idx] = sy.g;
                bBuf[idx] = sy.b;
              }
            }
          }
          chosenMode = 'corner';
          appliedStructural = true;
        }
      }
    }

    if (!appliedStructural) {
      // Model 0: Fill masked region + 1px anti-aliased edge halo with exact fitted background plane
      const padX0 = Math.max(0, minX - 1);
      const padY0 = Math.max(0, minY - 1);
      const padX1 = Math.min(width - 1, maxX + 1);
      const padY1 = Math.min(height - 1, maxY + 1);

      for (let y = padY0; y <= padY1; y++) {
        const ny = y / Math.max(1, height);
        for (let x = padX0; x <= padX1; x++) {
          const idx = y * width + x;
          const nx = x / Math.max(1, width);
          const pr = planeR[0] * nx + planeR[1] * ny + planeR[2];
          const pg = planeG[0] * nx + planeG[1] * ny + planeG[2];
          const pb = planeB[0] * nx + planeB[1] * ny + planeB[2];

          if (isMasked[idx]) {
            rBuf[idx] = pr;
            gBuf[idx] = pg;
            bBuf[idx] = pb;
          } else {
            // Gently blend 1px anti-aliased ink fringe
            rBuf[idx] = rBuf[idx] * 0.5 + pr * 0.5;
            gBuf[idx] = gBuf[idx] * 0.5 + pg * 0.5;
            bBuf[idx] = bBuf[idx] * 0.5 + pb * 0.5;
          }
        }
      }
      chosenMode = 'plane';
    }
  }

  // Light harmonic relaxation only when too few perimeter samples exist for planar/structural fit
  if (iterations > 0 && samples.length < 8) {
    const omega = 1.4;
    for (let iter = 0; iter < iterations; iter++) {
      for (let y = Math.max(1, minY); y <= Math.min(height - 2, maxY); y++) {
        const row = y * width;
        for (let x = Math.max(1, minX); x <= Math.min(width - 2, maxX); x++) {
          const idx = row + x;
          if (!isMasked[idx]) continue;
          const avgR =
            0.25 * (rBuf[idx - 1] + rBuf[idx + 1] + rBuf[idx - width] + rBuf[idx + width]);
          const avgG =
            0.25 * (gBuf[idx - 1] + gBuf[idx + 1] + gBuf[idx - width] + gBuf[idx + width]);
          const avgB =
            0.25 * (bBuf[idx - 1] + bBuf[idx + 1] + bBuf[idx - width] + bBuf[idx + width]);
          rBuf[idx] += omega * (avgR - rBuf[idx]);
          gBuf[idx] += omega * (avgG - gBuf[idx]);
          bBuf[idx] += omega * (avgB - bBuf[idx]);
        }
      }
    }
    chosenMode = 'harmonic';
  }

  const out = new Uint8ClampedArray(hw * 4);
  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    out[p] = Math.max(0, Math.min(255, Math.round(rBuf[i])));
    out[p + 1] = Math.max(0, Math.min(255, Math.round(gBuf[i])));
    out[p + 2] = Math.max(0, Math.min(255, Math.round(bBuf[i])));
    out[p + 3] = 255;
  }

  return { rgba: out, mode: chosenMode };
}

/**
 * Seam-aware background reconstructor for Magic Erase & Move Region:
 * automatically chooses between IRLS linear planes, horizontal/vertical seam continuity,
 * and rectangular L-corner restoration so banners, dividers, sidebars, and gradients heal cleanly.
 */
export function reconstructMaskedPatchFallback(
  cropRgba: Uint8ClampedArray | Uint8Array,
  eraseMaskAlpha: Uint8Array,
  width: number,
  height: number,
  iterations = 28
): Uint8ClampedArray {
  return reconstructMaskedPatchDetailed(cropRgba, eraseMaskAlpha, width, height, iterations).rgba;
}

/**
 * Extracts only the tight mask patch (with small 2px feather margin) from the reconstructed crop,
 * keeping placed annotation patches crisp and compact.
 */
export function extractTightPatchedRegion(
  reconstructedCropRgba: Uint8ClampedArray,
  cropW: number,
  cropH: number,
  maskOffsetX: number,
  maskOffsetY: number,
  maskW: number,
  maskH: number,
  marginPx = 2
): { rgba: Uint8ClampedArray; width: number; height: number; offsetX: number; offsetY: number } {
  const x0 = Math.max(0, maskOffsetX - marginPx);
  const y0 = Math.max(0, maskOffsetY - marginPx);
  const x1 = Math.min(cropW, maskOffsetX + maskW + marginPx);
  const y1 = Math.min(cropH, maskOffsetY + maskH + marginPx);

  const cropped = cropRgbaRegion(reconstructedCropRgba, cropW, cropH, {
    x: x0,
    y: y0,
    w: x1 - x0,
    h: y1 - y0,
  });

  return {
    rgba: cropped.rgba,
    width: cropped.width,
    height: cropped.height,
    offsetX: x0,
    offsetY: y0,
  };
}

export { resizeRgbaBilinear, cropRgbaRegion };
