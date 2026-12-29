import type { ExtractedTextRun } from '../pdf/types';
import { OCR_ENGLISH_CHARSET } from './ocrDictionary';

export interface DetectedTextBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

export interface RecognizedOcrLine extends DetectedTextBox {
  text: string;
  confidence: number;
  inkRgb?: [number, number, number];
  inkContrast?: number;
}

const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const;
const IMAGENET_STD = [0.229, 0.224, 0.225] as const;

/**
 * Computes DBNet detection input dimensions (multiples of 32, capped at maxSide).
 */
export function computeDetTargetSize(
  srcW: number,
  srcH: number,
  maxSide = 960
): { width: number; height: number } {
  const safeW = Math.max(32, Math.round(srcW));
  const safeH = Math.max(32, Math.round(srcH));
  const longest = Math.max(safeW, safeH);
  const scale = longest > maxSide ? maxSide / longest : 1;

  const rawW = safeW * scale;
  const rawH = safeH * scale;
  const width = Math.max(32, Math.round(rawW / 32) * 32);
  const height = Math.max(32, Math.round(rawH / 32) * 32);
  return { width, height };
}

/**
 * Pure bilinear RGBA image resizer (works identically in Worker, Browser, and Node tests).
 */
export function resizeRgbaBilinear(
  rgba: Uint8ClampedArray | Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  if (srcW === dstW && srcH === dstH) {
    return new Uint8ClampedArray(rgba);
  }
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const xScale = srcW / dstW;
  const yScale = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.max(0, (y + 0.5) * yScale - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.max(0, (x + 0.5) * xScale - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = sx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const dstIdx = (y * dstW + x) * 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      out[dstIdx] = Math.round(
        rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11
      );
      out[dstIdx + 1] = Math.round(
        rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11
      );
      out[dstIdx + 2] = Math.round(
        rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11
      );
      out[dstIdx + 3] = Math.round(
        rgba[i00 + 3] * w00 + rgba[i10 + 3] * w10 + rgba[i01 + 3] * w01 + rgba[i11 + 3] * w11
      );
    }
  }
  return out;
}

/**
 * Converts RGBA pixels to PaddleOCR DBNet float32 tensor [1, 3, H, W] (CHW, ImageNet normalized).
 */
export function rgbaToDetFloatTensor(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Float32Array {
  const hw = width * height;
  const tensor = new Float32Array(3 * hw);
  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    const r = rgba[p] / 255;
    const g = rgba[p + 1] / 255;
    const b = rgba[p + 2] / 255;
    // Standard PaddleOCR DBNet expects BGR order with ImageNet mean/std
    tensor[i] = (b - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
    tensor[hw + i] = (g - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
    tensor[2 * hw + i] = (r - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
  }
  return tensor;
}

export interface DbBoxOptions {
  binarizeThresh?: number;
  boxScoreThresh?: number;
  unclipRatio?: number;
  minBoxSidePx?: number;
}

/**
 * Pure-TS DBNet probability map decoder (no OpenCV dependency):
 * thresholds map, runs fast iterative BFS connected-component labeling,
 * expands each detected line using PaddleOCR's unclip formula, and sorts in reading order.
 */
export function extractBoxesFromDbProbMap(
  probMap: Float32Array,
  mapW: number,
  mapH: number,
  srcW: number,
  srcH: number,
  options: DbBoxOptions = {}
): DetectedTextBox[] {
  const binarizeThresh = options.binarizeThresh ?? 0.3;
  const boxScoreThresh = options.boxScoreThresh ?? 0.48;
  const unclipRatio = options.unclipRatio ?? 1.55;
  const minBoxSidePx = options.minBoxSidePx ?? 4;

  const total = mapW * mapH;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const rawBoxes: DetectedTextBox[] = [];

  const scaleX = srcW / mapW;
  const scaleY = srcH / mapH;

  for (let idx = 0; idx < total; idx++) {
    if (visited[idx] || probMap[idx] < binarizeThresh) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = idx;
    visited[idx] = 1;

    let minX = mapW;
    let maxX = 0;
    let minY = mapH;
    let maxY = 0;
    let scoreSum = 0;
    let count = 0;

    while (head < tail) {
      const curr = queue[head++];
      const cy = Math.floor(curr / mapW);
      const cx = curr - cy * mapW;

      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      scoreSum += probMap[curr];
      count++;

      // 4-connected neighbors
      if (cx > 0) {
        const left = curr - 1;
        if (!visited[left] && probMap[left] >= binarizeThresh) {
          visited[left] = 1;
          queue[tail++] = left;
        }
      }
      if (cx + 1 < mapW) {
        const right = curr + 1;
        if (!visited[right] && probMap[right] >= binarizeThresh) {
          visited[right] = 1;
          queue[tail++] = right;
        }
      }
      if (cy > 0) {
        const up = curr - mapW;
        if (!visited[up] && probMap[up] >= binarizeThresh) {
          visited[up] = 1;
          queue[tail++] = up;
        }
      }
      if (cy + 1 < mapH) {
        const down = curr + mapW;
        if (!visited[down] && probMap[down] >= binarizeThresh) {
          visited[down] = 1;
          queue[tail++] = down;
        }
      }
    }

    if (count < 4) continue;
    const meanScore = scoreSum / count;
    if (meanScore < boxScoreThresh) continue;

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (bw < minBoxSidePx || bh < minBoxSidePx) continue;

    // DBNet unclip expansion: distance = (area * unclipRatio) / perimeter
    const area = bw * bh;
    const perimeter = 2 * (bw + bh);
    const padMap = Math.min(Math.max(bw, bh) * 0.45, (area * unclipRatio) / Math.max(1, perimeter));
    const padX = padMap * 0.98 + 0.5;
    const padY = padMap * 0.52;

    const x0 = Math.max(0, Math.floor((minX - padX) * scaleX));
    const y0 = Math.max(0, Math.floor((minY - padY) * scaleY));
    const x1 = Math.min(srcW, Math.ceil((maxX + 1 + padX) * scaleX) + 1);
    const y1 = Math.min(srcH, Math.ceil((maxY + 1 + padY) * scaleY));

    const finalW = x1 - x0;
    const finalH = y1 - y0;
    if (finalW < 6 || finalH < 6) continue;

    rawBoxes.push({
      x: x0,
      y: y0,
      w: finalW,
      h: finalH,
      score: meanScore,
    });
  }

  // Sort top-to-bottom, grouping lines that overlap vertically into left-to-right order
  rawBoxes.sort((a, b) => {
    const rowTol = Math.min(a.h, b.h) * 0.55;
    if (Math.abs(a.y - b.y) <= rowTol) {
      return a.x - b.x;
    }
    return a.y - b.y;
  });

  return rawBoxes;
}

/**
 * Crops a pixel rectangle out of an RGBA image buffer safely clamped to source dimensions.
 */
export function cropRgbaRegion(
  rgba: Uint8ClampedArray | Uint8Array,
  srcW: number,
  srcH: number,
  box: { x: number; y: number; w: number; h: number }
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(box.x)));
  const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(box.y)));
  const x1 = Math.max(x0 + 1, Math.min(srcW, Math.ceil(box.x + box.w)));
  const y1 = Math.max(y0 + 1, Math.min(srcH, Math.ceil(box.y + box.h)));
  const width = x1 - x0;
  const height = y1 - y0;
  const out = new Uint8ClampedArray(width * height * 4);

  for (let row = 0; row < height; row++) {
    const srcStart = ((y0 + row) * srcW + x0) * 4;
    const dstStart = row * width * 4;
    out.set(rgba.subarray(srcStart, srcStart + width * 4), dstStart);
  }
  return { rgba: out, width, height };
}

/**
 * Resizes a cropped text line to fixed height 48 (PP-OCRv4/v5) and normalizes to [-1, 1] CHW tensor.
 */
export function rgbaCropToRecFloatTensor(
  cropRgba: Uint8ClampedArray | Uint8Array,
  cropW: number,
  cropH: number,
  targetH = 48,
  maxTargetW = 1280
): { data: Float32Array; width: number; height: number } {
  const safeH = Math.max(1, cropH);
  const aspect = Math.max(1, cropW) / safeH;
  const targetW = Math.min(maxTargetW, Math.max(16, Math.ceil(targetH * aspect)));

  const resized = resizeRgbaBilinear(cropRgba, cropW, cropH, targetW, targetH);
  const hw = targetW * targetH;
  const data = new Float32Array(3 * hw);

  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    // Standard PaddleOCR SVTR rec normalization: (v / 255 - 0.5) / 0.5, BGR order
    data[i] = (resized[p + 2] / 255 - 0.5) / 0.5;
    data[hw + i] = (resized[p + 1] / 255 - 0.5) / 0.5;
    data[2 * hw + i] = (resized[p] / 255 - 0.5) / 0.5;
  }

  return { data, width: targetW, height: targetH };
}

/**
 * Decodes PaddleOCR CTC output tensor [1, T, V] using greedy argmax.
 * Index 0 is CTC blank; indices 1..charset.length map to dictionary chars;
 * index charset.length + 1 maps to space (' ') per PaddleOCR use_space_char=True.
 */
export function decodeCtcGreedy(
  logits: Float32Array | number[],
  timesteps: number,
  vocabSize: number,
  charset: readonly string[] = OCR_ENGLISH_CHARSET
): { text: string; confidence: number } {
  let prevIdx = -1;
  const chars: string[] = [];
  let confSum = 0;
  let confCount = 0;

  for (let t = 0; t < timesteps; t++) {
    const rowOffset = t * vocabSize;
    let bestIdx = 0;
    let bestVal = -Infinity;
    let maxLogit = -Infinity;

    for (let v = 0; v < vocabSize; v++) {
      const val = logits[rowOffset + v];
      if (val > bestVal) {
        bestVal = val;
        bestIdx = v;
      }
      if (val > maxLogit) {
        maxLogit = val;
      }
    }

    if (bestIdx !== 0 && bestIdx !== prevIdx) {
      let ch = '';
      if (bestIdx >= 1 && bestIdx <= charset.length) {
        ch = charset[bestIdx - 1];
      } else if (bestIdx === charset.length + 1) {
        ch = ' ';
      }

      if (ch) {
        chars.push(ch);
        // Compute probability whether output is already softmaxed [0..1] or raw logits
        let prob = bestVal;
        if (bestVal < 0 || bestVal > 1.0001) {
          let expSum = 0;
          for (let v = 0; v < vocabSize; v++) {
            expSum += Math.exp(logits[rowOffset + v] - maxLogit);
          }
          prob = expSum > 0 ? 1 / expSum : 0;
        }
        confSum += Math.max(0, Math.min(1, prob));
        confCount++;
      }
    }
    prevIdx = bestIdx;
  }

  const text = chars.join('').replace(/\s+/g, ' ').trim();
  const confidence = confCount > 0 ? confSum / confCount : 0;
  return { text, confidence };
}

function medianSorted(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Determines whether two horizontal text/icon clusters share compatible ink color
 * (same run) vs. represent genuinely distinct UI color segments (e.g., muted gray
 * breadcrumb "Accounts" vs. black "Sign-in options", gray body text vs. blue
 * "Learn more" link, or a colored status badge/icon next to dark text).
 */
export function areInkColorsCompatibleForSameRun(
  rgbA: [number, number, number],
  contrastA: number,
  rgbB: [number, number, number],
  contrastB: number
): boolean {
  const dist = Math.hypot(rgbA[0] - rgbB[0], rgbA[1] - rgbB[1], rgbA[2] - rgbB[2]);
  if (dist < 44) return true;

  const chromaA = Math.max(rgbA[0], rgbA[1], rgbA[2]) - Math.min(rgbA[0], rgbA[1], rgbA[2]);
  const chromaB = Math.max(rgbB[0], rgbB[1], rgbB[2]) - Math.min(rgbB[0], rgbB[1], rgbB[2]);
  const maxChroma = Math.max(chromaA, chromaB);

  // 1. Chromatic color boundary (e.g. gray/black text vs. blue link, green/red/orange badge, colored icon)
  if (maxChroma >= 30) {
    const normA = Math.hypot(rgbA[0], rgbA[1], rgbA[2]);
    const normB = Math.hypot(rgbB[0], rgbB[1], rgbB[2]);
    const cos =
      normA >= 16 && normB >= 16
        ? (rgbA[0] * rgbB[0] + rgbA[1] * rgbB[1] + rgbA[2] * rgbB[2]) / (normA * normB)
        : 0;
    if (dist >= 46 && (cos < 0.965 || Math.abs(chromaA - chromaB) >= 28)) {
      return false;
    }
  }

  // 2. Achromatic luminance boundary (e.g. muted gray #57585A "Accounts" vs. deep black #121212 "Sign-in options")
  const maxContrast = Math.max(contrastA, contrastB, 1);
  const relContrastDiff = Math.abs(contrastA - contrastB) / maxContrast;
  if (dist >= 62 && relContrastDiff >= 0.22) {
    return false;
  }

  return true;
}

/**
 * Samples the tight perimeter background and top-contrast core ink RGB inside a detected text box.
 */
export function sampleBoxCoreInkRgb(
  rgba: Uint8ClampedArray | Uint8Array,
  imgW: number,
  imgH: number,
  box: { x: number; y: number; w: number; h: number }
): { rgb: [number, number, number]; contrast: number } | null {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(imgW - 1, Math.ceil(box.x + box.w) - 1);
  const y1 = Math.min(imgH - 1, Math.ceil(box.y + box.h) - 1);
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  if (w < 4 || h < 4) return null;

  const br: number[] = [];
  const bg: number[] = [];
  const bb: number[] = [];
  const pX0 = Math.max(0, x0 - 2);
  const pY0 = Math.max(0, y0 - 2);
  const pX1 = Math.min(imgW - 1, x1 + 2);
  const pY1 = Math.min(imgH - 1, y1 + 2);

  for (let x = pX0; x <= pX1; x++) {
    for (const y of [pY0, pY1]) {
      const p = (y * imgW + x) * 4;
      if (rgba[p + 3] >= 180) {
        br.push(rgba[p]);
        bg.push(rgba[p + 1]);
        bb.push(rgba[p + 2]);
      }
    }
  }
  for (let y = pY0 + 1; y < pY1; y++) {
    for (const x of [pX0, pX1]) {
      const p = (y * imgW + x) * 4;
      if (rgba[p + 3] >= 180) {
        br.push(rgba[p]);
        bg.push(rgba[p + 1]);
        bb.push(rgba[p + 2]);
      }
    }
  }
  if (br.length < 4) return null;

  const bgR = medianSorted(br);
  const bgG = medianSorted(bg);
  const bgB = medianSorted(bb);

  const fg: Array<{ d: number; r: number; g: number; b: number }> = [];
  for (let y = y0; y <= y1; y++) {
    const row = y * imgW;
    for (let x = x0; x <= x1; x++) {
      const p = (row + x) * 4;
      const d = Math.hypot(rgba[p] - bgR, rgba[p + 1] - bgG, rgba[p + 2] - bgB);
      if (d >= 26) {
        fg.push({ d, r: rgba[p], g: rgba[p + 1], b: rgba[p + 2] });
      }
    }
  }
  if (fg.length < 4) return null;

  fg.sort((a, b) => b.d - a.d);
  const coreEnd = Math.max(3, Math.min(fg.length, Math.floor(fg.length * 0.2)));
  const core = fg.slice(0, coreEnd);
  const r = Math.round(medianSorted(core.map((c) => c.r)));
  const g = Math.round(medianSorted(core.map((c) => c.g)));
  const b = Math.round(medianSorted(core.map((c) => c.b)));
  const contrast = Math.round(medianSorted(core.map((c) => c.d)));
  return { rgb: [r, g, b], contrast };
}

/**
 * Inspects a DBNet-detected text line box directly on the source RGBA image and splits it
 * into separate tight sub-boxes ONLY when the line contains multiple genuinely distinct
 * ink-color segments (e.g., gray breadcrumb "Accounts" > black "Sign-in options",
 * gray description + blue "Learn more" link, or a colored leading icon next to dark text).
 *
 * Single-color sentences, ClearType subpixel-fringed lines, gradient-background lines,
 * and narrow punctuation bridges between same-color words (e.g. "10.4 / 167.1 GB")
 * remain intact as a single box.
 */
export function splitDetectedBoxByColorSegments(
  rgba: Uint8ClampedArray | Uint8Array,
  imgW: number,
  imgH: number,
  box: DetectedTextBox
): DetectedTextBox[] {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(imgW - 1, Math.ceil(box.x + box.w) - 1);
  const y1 = Math.min(imgH - 1, Math.ceil(box.y + box.h) - 1);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;

  // Only inspect horizontal multi-word lines wide enough to contain 2+ distinct spans
  if (bw < 28 || bh < 6 || bw < bh * 1.9) {
    return [box];
  }

  // 1. Sample top/bottom perimeter strip (1px outside box when available) with left/right
  //    gradient interpolation so single-color text on a horizontal gradient NEVER false-splits.
  const pY0 = Math.max(0, y0 - 1);
  const pY1 = Math.min(imgH - 1, y1 + 1);
  const leftBg: Array<[number, number, number]> = [];
  const rightBg: Array<[number, number, number]> = [];
  const allBg: Array<[number, number, number]> = [];

  for (let x = x0; x <= x1; x++) {
    for (const y of [pY0, pY1]) {
      const p = (y * imgW + x) * 4;
      if (rgba[p + 3] < 180) continue;
      const rgb: [number, number, number] = [rgba[p], rgba[p + 1], rgba[p + 2]];
      allBg.push(rgb);
      if (x <= x0 + bw * 0.25) leftBg.push(rgb);
      if (x >= x0 + bw * 0.75) rightBg.push(rgb);
    }
  }
  if (allBg.length < 8) return [box];

  const medBgR = medianSorted(allBg.map((c) => c[0]));
  const medBgG = medianSorted(allBg.map((c) => c[1]));
  const medBgB = medianSorted(allBg.map((c) => c[2]));

  // Keep inlier perimeter pixels to reject any touching border/icon
  const filterInliers = (arr: Array<[number, number, number]>) => {
    const kept = arr.filter((c) => Math.hypot(c[0] - medBgR, c[1] - medBgG, c[2] - medBgB) <= 58);
    return kept.length >= 3 ? kept : arr;
  };
  const lIn = filterInliers(leftBg);
  const rIn = filterInliers(rightBg);
  const lR = lIn.length >= 3 ? medianSorted(lIn.map((c) => c[0])) : medBgR;
  const lG = lIn.length >= 3 ? medianSorted(lIn.map((c) => c[1])) : medBgG;
  const lB = lIn.length >= 3 ? medianSorted(lIn.map((c) => c[2])) : medBgB;
  const rR = rIn.length >= 3 ? medianSorted(rIn.map((c) => c[0])) : medBgR;
  const rG = rIn.length >= 3 ? medianSorted(rIn.map((c) => c[1])) : medBgG;
  const rB = rIn.length >= 3 ? medianSorted(rIn.map((c) => c[2])) : medBgB;
  const hasHorizBgRamp = Math.hypot(rR - lR, rG - lG, rB - lB) >= 10;

  // 2. Compute per-column peak foreground contrast and active ink vertical span
  const colMaxD = new Float32Array(bw);
  let globalPeakD = 0;
  let inkMinY = bh;
  let inkMaxY = -1;

  for (let lx = 0; lx < bw; lx++) {
    const tx = bw > 1 ? lx / (bw - 1) : 0;
    const bgR = hasHorizBgRamp ? lR + (rR - lR) * tx : medBgR;
    const bgG = hasHorizBgRamp ? lG + (rG - lG) * tx : medBgG;
    const bgB = hasHorizBgRamp ? lB + (rB - lB) * tx : medBgB;
    let maxD = 0;
    for (let ly = 0; ly < bh; ly++) {
      const p = ((y0 + ly) * imgW + (x0 + lx)) * 4;
      const d = Math.hypot(rgba[p] - bgR, rgba[p + 1] - bgG, rgba[p + 2] - bgB);
      if (d > maxD) maxD = d;
      if (d >= 36) {
        if (ly < inkMinY) inkMinY = ly;
        if (ly > inkMaxY) inkMaxY = ly;
      }
    }
    colMaxD[lx] = maxD;
    if (maxD > globalPeakD) globalPeakD = maxD;
  }

  if (globalPeakD < 48 || inkMaxY <= inkMinY) {
    return [box];
  }

  const inkH = Math.max(6, inkMaxY - inkMinY + 1);
  // Threshold low enough to keep muted gray words (e.g. #666666 next to #111111) intact while rejecting background noise
  const colInkThresh = Math.max(28, Math.min(48, globalPeakD * 0.14));

  // 3. Extract contiguous horizontal ink blobs, then group into word clusters across inter-letter gaps
  const rawBlobs: Array<{ x0: number; x1: number }> = [];
  let bStart = -1;
  for (let lx = 0; lx <= bw; lx++) {
    const on = lx < bw && colMaxD[lx] >= colInkThresh;
    if (on && bStart < 0) {
      bStart = lx;
    } else if (!on && bStart >= 0) {
      rawBlobs.push({ x0: bStart, x1: lx - 1 });
      bStart = -1;
    }
  }
  if (rawBlobs.length < 2) return [box];

  // Inter-letter gaps (even on stretched/tracked fonts) sit <= ~0.25 * inkH; inter-word spaces are >= ~0.28 * inkH
  const wordGapMinPx = Math.max(3, Math.round(inkH * 0.28));
  const wordClusters: Array<{
    x0: number;
    x1: number;
    w: number;
    activeH: number;
    rgb: [number, number, number];
    contrast: number;
    chroma: number;
    isSubstantive: boolean;
    isChromaticIcon: boolean;
  }> = [];

  let curX0 = rawBlobs[0].x0;
  let curX1 = rawBlobs[0].x1;
  const rawWordSpans: Array<{ x0: number; x1: number }> = [];
  for (let i = 1; i < rawBlobs.length; i++) {
    const gap = rawBlobs[i].x0 - curX1 - 1;
    if (gap < wordGapMinPx) {
      curX1 = rawBlobs[i].x1;
    } else {
      rawWordSpans.push({ x0: curX0, x1: curX1 });
      curX0 = rawBlobs[i].x0;
      curX1 = rawBlobs[i].x1;
    }
  }
  rawWordSpans.push({ x0: curX0, x1: curX1 });

  if (rawWordSpans.length < 2) return [box];

  // Sample each word cluster's core ink RGB (top 22% highest-contrast pixels so 1px ClearType fringes never skew color!)
  for (const span of rawWordSpans) {
    const fg: Array<{ d: number; r: number; g: number; b: number }> = [];
    let cMinY = inkMaxY;
    let cMaxY = inkMinY;
    for (let lx = span.x0; lx <= span.x1; lx++) {
      const tx = bw > 1 ? lx / (bw - 1) : 0;
      const bgR = hasHorizBgRamp ? lR + (rR - lR) * tx : medBgR;
      const bgG = hasHorizBgRamp ? lG + (rG - lG) * tx : medBgG;
      const bgB = hasHorizBgRamp ? lB + (rB - lB) * tx : medBgB;
      for (let ly = inkMinY; ly <= inkMaxY; ly++) {
        const p = ((y0 + ly) * imgW + (x0 + lx)) * 4;
        const d = Math.hypot(rgba[p] - bgR, rgba[p + 1] - bgG, rgba[p + 2] - bgB);
        if (d >= colInkThresh) {
          fg.push({ d, r: rgba[p], g: rgba[p + 1], b: rgba[p + 2] });
          if (ly < cMinY) cMinY = ly;
          if (ly > cMaxY) cMaxY = ly;
        }
      }
    }
    if (fg.length < 3) continue;
    fg.sort((a, b) => b.d - a.d);
    const coreEnd = Math.max(3, Math.min(fg.length, Math.floor(fg.length * 0.22)));
    const core = fg.slice(0, coreEnd);
    const r = Math.round(medianSorted(core.map((c) => c.r)));
    const g = Math.round(medianSorted(core.map((c) => c.g)));
    const b = Math.round(medianSorted(core.map((c) => c.b)));
    const contrast = Math.round(medianSorted(core.map((c) => c.d)));
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const spanW = span.x1 - span.x0 + 1;
    const activeH = Math.max(4, cMaxY - cMinY + 1);

    // A tiny narrow glyph (e.g. ">", "/", "-", ":", "i", "a") is treated as a neutral bridge
    // unless it is a distinctly saturated UI icon (e.g. blue info circle "(i)").
    const isChromaticIcon = chroma >= 45 && spanW >= Math.max(5, Math.round(inkH * 0.45));
    const isSubstantive = spanW >= Math.max(8, Math.round(inkH * 0.55)) || isChromaticIcon;

    wordClusters.push({
      x0: span.x0,
      x1: span.x1,
      w: spanW,
      activeH,
      rgb: [r, g, b],
      contrast,
      chroma,
      isSubstantive,
      isChromaticIcon,
    });
  }

  const substantiveIndices: number[] = [];
  for (let i = 0; i < wordClusters.length; i++) {
    if (wordClusters[i].isSubstantive) substantiveIndices.push(i);
  }
  if (substantiveIndices.length < 2) return [box];

  // 4. Walk substantive clusters left-to-right and partition ONLY at genuine color boundaries
  //    or genuine font-size jumps (e.g. large KPI figure "$1,299" next to tiny "/mo" label).
  //    Narrow neutral bridges (like ">" between gray "Accounts" and black "Sign-in options")
  //    are excluded from both segments when flanking colors disagree, and kept inside when they agree!
  const segments: Array<{ x0: number; x1: number; isIconOnly: boolean }> = [];
  let segFirstIdx = substantiveIndices[0];
  let segLastIdx = substantiveIndices[0];
  let segRgb = wordClusters[segFirstIdx].rgb;
  let segContrast = wordClusters[segFirstIdx].contrast;
  let segMaxH = wordClusters[segFirstIdx].activeH;
  let segClusterCount = 1;

  // Include any leading non-substantive text token (e.g., "A" or "I") if it sits close to the first substantive word
  if (segFirstIdx > 0) {
    const lead = wordClusters[0];
    const gapToFirst = wordClusters[segFirstIdx].x0 - wordClusters[segFirstIdx - 1].x1;
    if (gapToFirst <= inkH * 0.85 && areInkColorsCompatibleForSameRun(lead.rgb, lead.contrast, segRgb, segContrast)) {
      segFirstIdx = 0;
    }
  }

  for (let s = 1; s < substantiveIndices.length; s++) {
    const currIdx = substantiveIndices[s];
    const curr = wordClusters[currIdx];

    const colorsOk = areInkColorsCompatibleForSameRun(segRgb, segContrast, curr.rgb, curr.contrast);
    // Split on genuine mixed font-size inline spans (e.g. 28px number + 12px unit) while tolerating
    // normal lowercase-only vs ascender+descender words (which differ by at most ~1.45x on tall fonts).
    const hMax = Math.max(segMaxH, curr.activeH);
    const hMin = Math.max(4, Math.min(segMaxH, curr.activeH));
    const hasHeightJump = hMax >= 16 && hMax / hMin >= 1.62 && curr.w >= Math.max(10, Math.round(hMin * 1.1));

    if (colorsOk && !hasHeightJump) {
      segLastIdx = currIdx;
      segClusterCount++;
      if (curr.activeH > segMaxH) segMaxH = curr.activeH;
      // Keep representative color anchored to the stronger/wider non-icon word in the segment
      if (curr.w > wordClusters[segFirstIdx].w) {
        segRgb = curr.rgb;
        segContrast = curr.contrast;
      }
    } else {
      const firstC = wordClusters[segFirstIdx];
      const isIconOnly =
        segClusterCount === 1 &&
        firstC.isChromaticIcon &&
        firstC.w <= Math.round(inkH * 1.45);
      segments.push({
        x0: firstC.x0,
        x1: wordClusters[segLastIdx].x1,
        isIconOnly,
      });

      segFirstIdx = currIdx;
      segLastIdx = currIdx;
      segRgb = curr.rgb;
      segContrast = curr.contrast;
      segMaxH = curr.activeH;
      segClusterCount = 1;
    }
  }

  // Include trailing short punctuation/token if it belongs to the last segment
  if (segLastIdx < wordClusters.length - 1) {
    const tail = wordClusters[wordClusters.length - 1];
    const gapFromLast = wordClusters[segLastIdx + 1].x0 - wordClusters[segLastIdx].x1;
    if (gapFromLast <= inkH * 0.85 && areInkColorsCompatibleForSameRun(segRgb, segContrast, tail.rgb, tail.contrast)) {
      segLastIdx = wordClusters.length - 1;
    }
  }

  const lastFirstC = wordClusters[segFirstIdx];
  const lastIsIconOnly =
    segClusterCount === 1 &&
    lastFirstC.isChromaticIcon &&
    lastFirstC.w <= Math.round(inkH * 1.45);
  segments.push({
    x0: lastFirstC.x0,
    x1: wordClusters[segLastIdx].x1,
    isIconOnly: lastIsIconOnly,
  });

  if (segments.length <= 1) {
    return [box];
  }

  // Filter out standalone chromatic UI icons (e.g. blue info circle "(i)") that were fused onto the start/end of a text line
  const textSegments = segments.filter((seg) => !seg.isIconOnly);
  const keptSegments = textSegments.length > 0 ? textSegments : segments;

  const padX = Math.max(2, Math.min(5, Math.round(inkH * 0.14)));
  const outBoxes: DetectedTextBox[] = [];
  for (const seg of keptSegments) {
    const sx0 = Math.max(x0, x0 + seg.x0 - padX);
    const sx1 = Math.min(x1, x0 + seg.x1 + padX);
    const sw = sx1 - sx0 + 1;
    if (sw < 6) continue;
    outBoxes.push({
      x: sx0,
      y: box.y,
      w: sw,
      h: box.h,
      score: box.score,
    });
  }

  return outBoxes.length > 0 ? outBoxes : [box];
}

const STANDALONE_SEPARATOR_RE = /^[>›»|•·\/\\]$/;

/**
 * Converts recognized OCR lines into native FolioPDF ExtractedTextRun objects so
 * Find, Batch Redact All, Double-Click Edit Text, and Structured Export all work seamlessly.
 */
export function ocrLinesToExtractedRuns(
  lines: RecognizedOcrLine[],
  pageWidthPx: number,
  pageHeightPx: number,
  pageHeightPt: number,
  minConfidence = 0.42
): ExtractedTextRun[] {
  const safeW = Math.max(1, pageWidthPx);
  const safeH = Math.max(1, pageHeightPx);

  const valid = lines
    .filter((line) => line.text.trim().length > 0 && line.confidence >= minConfidence)
    .sort((a, b) => {
      const rowTol = Math.min(a.h, b.h) * 0.55;
      if (Math.abs(a.y - b.y) <= rowTol) return a.x - b.x;
      return a.y - b.y;
    });

  // Merge adjacent words on the same horizontal line (e.g. "TOKEN:" + "8849-X12")
  // while keeping wide multi-column gaps (> 1.65x line height), distinct ink-color segments
  // (e.g., gray breadcrumb + black title or gray text + blue link), and breadcrumb separators apart!
  const merged: RecognizedOcrLine[] = [];
  for (const curr of valid) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const yOverlap =
        Math.min(prev.y + prev.h, curr.y + curr.h) - Math.max(prev.y, curr.y);
      const minH = Math.max(1, Math.min(prev.h, curr.h));
      const maxH = Math.max(prev.h, curr.h);
      const horizGap = curr.x - (prev.x + prev.w);

      const colorsCompatible =
        prev.inkRgb && curr.inkRgb
          ? areInkColorsCompatibleForSameRun(
              prev.inkRgb,
              prev.inkContrast ?? 120,
              curr.inkRgb,
              curr.inkContrast ?? 120
            )
          : true;

      const isSeparatedBreadcrumbToken =
        horizGap > minH * 0.45 &&
        (STANDALONE_SEPARATOR_RE.test(prev.text.trim()) ||
          STANDALONE_SEPARATOR_RE.test(curr.text.trim()));

      if (
        colorsCompatible &&
        !isSeparatedBreadcrumbToken &&
        yOverlap >= minH * 0.55 &&
        maxH / minH <= 1.45 &&
        horizGap >= -minH * 0.4 &&
        horizGap <= minH * 1.05
      ) {
        const nextX = Math.min(prev.x, curr.x);
        const nextY = Math.min(prev.y, curr.y);
        const nextRight = Math.max(prev.x + prev.w, curr.x + curr.w);
        const nextBottom = Math.max(prev.y + prev.h, curr.y + curr.h);
        prev.x = nextX;
        prev.y = nextY;
        prev.w = nextRight - nextX;
        prev.h = nextBottom - nextY;
        prev.text = `${prev.text.trim()} ${curr.text.trim()}`;
        prev.confidence = Math.min(prev.confidence, curr.confidence);
        continue;
      }
    }
    merged.push({ ...curr, text: curr.text.trim() });
  }

  return merged.map((line, idx) => {
    const x = Math.max(0, Math.min(0.99, line.x / safeW));
    const y = Math.max(0, Math.min(0.99, line.y / safeH));
    const w = Math.max(0.012, Math.min(1 - x, line.w / safeW));
    const h = Math.max(0.012, Math.min(1 - y, line.h / safeH));
    const fontSizePt = Math.max(8, Math.min(48, Math.round(h * pageHeightPt * 0.78)));

    return {
      id: `ocr-run-${idx}-${Math.round(x * 1000)}-${Math.round(y * 1000)}`,
      text: line.text.trim(),
      rect: { x, y, w, h },
      fontSizePt,
      fontFamily: 'sans',
      fontWeight: fontSizePt >= 16 ? 'bold' : 'normal',
    };
  });
}
