import type { DetectedTextBox } from './ocrPipeline';
import { isRtlText } from './everydayFontIndex';

export type OcriaScriptGroup = 'latin' | 'cjk' | 'rtl' | 'world';

export const OCRIA_GROUPS: readonly OcriaScriptGroup[] = ['latin', 'cjk', 'rtl', 'world'];

export const OCRIA_ROUTER_H = 32;
export const OCRIA_ROUTER_W = 512;
export const OCRIA_REC_H = 48;
export const OCRIA_REC_BUCKET_W = 128;
export const OCRIA_REC_MAX_W = 1920;

const OCRIA_DET_SHRINK = 0.3;

/**
 * Computes OCRia-nano detector input size (multiples of 32, never upscaling beyond original image).
 * Matches `run-llama/liteparse` `det.rs::detect_at`.
 */
export function computeOcriaDetSize(
  srcW: number,
  srcH: number,
  longSide = 1280
): { width: number; height: number } {
  const safeW = Math.max(32, Math.round(srcW));
  const safeH = Math.max(32, Math.round(srcH));
  const s = Math.min(1, longSide / Math.max(safeW, safeH));
  const width = Math.max(32, Math.round((safeW * s) / 32) * 32);
  const height = Math.max(32, Math.round((safeH * s) / 32) * 32);
  return { width, height };
}

/**
 * Converts RGBA pixels into OCRia-nano `det.onnx` input tensor `[1, 3, H, W]` (RGB CHW, `v / 127.5 - 1.0`).
 * Matches `run-llama/liteparse` `det.rs::detect_at`.
 */
export function rgbaToOcriaDetTensor(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Float32Array {
  const hw = width * height;
  const out = new Float32Array(3 * hw);
  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    out[i] = rgba[p] / 127.5 - 1.0;
    out[hw + i] = rgba[p + 1] / 127.5 - 1.0;
    out[2 * hw + i] = rgba[p + 2] / 127.5 - 1.0;
  }
  return out;
}

/**
 * Decodes OCRia-nano `det.onnx` `"prob"` probability map (`[1, 1, ph, pw]`) into tight
 * reading-order text line boxes in source image pixels using the exact `SHRINK = 0.3`
 * kernel unclip formula from `run-llama/liteparse` `det.rs`.
 */
export function extractBoxesFromOcriaProbMap(
  probMap: Float32Array,
  mapW: number,
  mapH: number,
  detW: number,
  detH: number,
  srcW: number,
  srcH: number,
  options: { thresh?: number; minScore?: number } = {}
): DetectedTextBox[] {
  const thresh = options.thresh ?? 0.55;
  const minScore = options.minScore ?? 0.6;

  const total = mapW * mapH;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);

  const strideX = detW / Math.max(1, mapW);
  const strideY = detH / Math.max(1, mapH);
  const sx = detW / Math.max(1, srcW);
  const sy = detH / Math.max(1, srcH);

  const boxes: DetectedTextBox[] = [];

  for (let idx = 0; idx < total; idx++) {
    if (visited[idx] || probMap[idx] <= thresh) continue;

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

      if (cx > 0) {
        const left = curr - 1;
        if (!visited[left] && probMap[left] > thresh) {
          visited[left] = 1;
          queue[tail++] = left;
        }
      }
      if (cx + 1 < mapW) {
        const right = curr + 1;
        if (!visited[right] && probMap[right] > thresh) {
          visited[right] = 1;
          queue[tail++] = right;
        }
      }
      if (cy > 0) {
        const up = curr - mapW;
        if (!visited[up] && probMap[up] > thresh) {
          visited[up] = 1;
          queue[tail++] = up;
        }
      }
      if (cy + 1 < mapH) {
        const down = curr + mapW;
        if (!visited[down] && probMap[down] > thresh) {
          visited[down] = 1;
          queue[tail++] = down;
        }
      }
    }

    if (count < 2) continue;
    const meanScore = scoreSum / count;
    if (meanScore < minScore) continue;

    // Map component pixel cell extents to detector pixels, then expand by SHRINK=0.3 kernel unclip
    const detX0 = minX * strideX;
    const detY0 = minY * strideY;
    const detX1 = (maxX + 1) * strideX;
    const detY1 = (maxY + 1) * strideY;

    const kernelH = Math.max(1, detY1 - detY0);
    const lineH = kernelH / (1.0 - 2.0 * OCRIA_DET_SHRINK);
    const d = OCRIA_DET_SHRINK * lineH;

    // Add 1.5px horizontal safety margin so thin trailing glyphs (e.g. 'i', 'l', matras) never clip
    const x0 = Math.max(0, Math.floor((detX0 - d) / sx) - 1);
    const y0 = Math.max(0, Math.floor((detY0 - d) / sy));
    const x1 = Math.min(srcW, Math.ceil((detX1 + d) / sx) + 2);
    const y1 = Math.min(srcH, Math.ceil((detY1 + d) / sy));

    const finalW = x1 - x0;
    const finalH = y1 - y0;
    if (finalW < 6 || finalH < 6) continue;

    boxes.push({
      x: x0,
      y: y0,
      w: finalW,
      h: finalH,
      score: meanScore,
    });
  }

  // Sort in reading order (top-to-bottom, left-to-right within each row)
  boxes.sort((a, b) => {
    const rowTol = Math.min(a.h, b.h) * 0.55;
    if (Math.abs(a.y - b.y) <= rowTol) return a.x - b.x;
    return a.y - b.y;
  });

  return boxes;
}

/**
 * Converts RGBA pixels into 8-bit grayscale (`0.299 R + 0.587 G + 0.114 B`).
 */
export function rgbaToGrayscale(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const n = width * height;
  const gray = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    gray[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
  }
  return gray;
}

/**
 * Resizes a single-channel grayscale image using bilinear interpolation (or area-box averaging when shrinking).
 */
export function resizeGrayscale(
  gray: Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8Array {
  if (srcW === dstW && srcH === dstH) {
    return new Uint8Array(gray);
  }
  const out = new Uint8Array(dstW * dstH);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  if (scaleX >= 1 && scaleY >= 1) {
    // Box-area averaging prevents aliasing on thin Devanagari matras and small UI stems
    for (let dy = 0; dy < dstH; dy++) {
      const sy0 = dy * scaleY;
      const sy1 = Math.min(srcH, sy0 + scaleY);
      const iy0 = Math.floor(sy0);
      const iy1 = Math.min(srcH - 1, Math.ceil(sy1) - 1);
      for (let dx = 0; dx < dstW; dx++) {
        const sx0 = dx * scaleX;
        const sx1 = Math.min(srcW, sx0 + scaleX);
        const ix0 = Math.floor(sx0);
        const ix1 = Math.min(srcW - 1, Math.ceil(sx1) - 1);
        let sum = 0;
        let wSum = 0;
        for (let y = iy0; y <= iy1; y++) {
          const wy = Math.min(y + 1, sy1) - Math.max(y, sy0);
          if (wy <= 0) continue;
          const row = y * srcW;
          for (let x = ix0; x <= ix1; x++) {
            const wx = Math.min(x + 1, sx1) - Math.max(x, sx0);
            if (wx <= 0) continue;
            const w = wx * wy;
            sum += gray[row + x] * w;
            wSum += w;
          }
        }
        out[dy * dstW + dx] = wSum > 0 ? Math.max(0, Math.min(255, Math.round(sum / wSum))) : 255;
      }
    }
    return out;
  }

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = sx - x0;
      const v00 = gray[y0 * srcW + x0];
      const v10 = gray[y0 * srcW + x1];
      const v01 = gray[y1 * srcW + x0];
      const v11 = gray[y1 * srcW + x1];
      const val =
        v00 * (1 - fx) * (1 - fy) +
        v10 * fx * (1 - fy) +
        v01 * (1 - fx) * fy +
        v11 * fx * fy;
      out[y * dstW + x] = Math.max(0, Math.min(255, Math.round(val)));
    }
  }
  return out;
}

/**
 * Prepares a single line crop for OCRia-nano `router.onnx` (`[1, 1, 32, 512]`):
 * grayscale resized to height 32, tiled horizontally across 512 px, normalized `v / 127.5 - 1.0`.
 * Matches `run-llama/liteparse` `rec.rs::Router::prep`.
 */
export function rgbaCropToOcriaRouterTensor(
  cropRgba: Uint8ClampedArray | Uint8Array,
  cropW: number,
  cropH: number
): Float32Array {
  const safeW = Math.max(1, cropW);
  const safeH = Math.max(1, cropH);
  const gray = rgbaToGrayscale(cropRgba, safeW, safeH);
  const nw = Math.max(8, Math.round((safeW * OCRIA_ROUTER_H) / safeH));
  const resized = resizeGrayscale(gray, safeW, safeH, nw, OCRIA_ROUTER_H);

  const out = new Float32Array(OCRIA_ROUTER_H * OCRIA_ROUTER_W);
  for (let y = 0; y < OCRIA_ROUTER_H; y++) {
    const srcRow = y * nw;
    const dstRow = y * OCRIA_ROUTER_W;
    for (let x = 0; x < OCRIA_ROUTER_W; x++) {
      out[dstRow + x] = resized[srcRow + (x % nw)] / 127.5 - 1.0;
    }
  }
  return out;
}

export function softmaxSlice(logits: ArrayLike<number>, offset: number, length: number): number[] {
  let maxVal = -Infinity;
  for (let i = 0; i < length; i++) {
    const v = logits[offset + i];
    if (v > maxVal) maxVal = v;
  }
  const exps = new Array<number>(length);
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const e = Math.exp(logits[offset + i] - maxVal);
    exps[i] = e;
    sum += e;
  }
  const denom = sum > 0 ? sum : 1;
  for (let i = 0; i < length; i++) {
    exps[i] /= denom;
  }
  return exps;
}

/**
 * Decodes OCRia-nano `router.onnx` `"group"` and `"flip"` logits for a batch of detected lines,
 * supporting mixed bilingual pages (e.g. Hindi + English or Arabic + English on the same screenshot)
 * as well as single-script pages.
 */
export function decodeOcriaRouterBatch(params: {
  groupLogits: Float32Array | number[];
  flipLogits?: Float32Array | number[];
  crops: ReadonlyArray<{ w: number; h: number }>;
}): {
  groups: OcriaScriptGroup[];
  flipPage180: boolean;
  groupShares: Record<OcriaScriptGroup, number>;
} {
  const { groupLogits, flipLogits, crops } = params;
  const n = crops.length;
  if (n === 0) {
    return {
      groups: [],
      flipPage180: false,
      groupShares: { latin: 0, cjk: 0, rtl: 0, world: 0 },
    };
  }

  const probs: Array<[number, number, number, number]> = [];
  const share = [0, 0, 0, 0];
  let wSum = 0;

  let orient180Share = 0;
  const flipDim = flipLogits ? Math.max(2, Math.floor(flipLogits.length / n)) : 0;

  for (let i = 0; i < n; i++) {
    const p = softmaxSlice(groupLogits, i * 4, 4);
    probs.push([p[0], p[1], p[2], p[3]]);
    const w = Math.max(1, crops[i].w);
    wSum += w;
    for (let k = 0; k < 4; k++) {
      share[k] += p[k] * w;
    }

    if (flipLogits && flipDim >= 2) {
      const fp = softmaxSlice(flipLogits, i * flipDim, flipDim);
      const p180 = flipDim === 4 ? fp[2] : fp[1];
      orient180Share += p180 * w;
    }
  }

  for (let k = 0; k < 4; k++) {
    share[k] /= Math.max(1, wSum);
  }
  orient180Share /= Math.max(1, wSum);

  let domIdx = 0;
  for (let k = 1; k < 4; k++) {
    if (share[k] > share[domIdx]) domIdx = k;
  }
  if (domIdx !== 0 && share[domIdx] <= 0.65) {
    domIdx = 0;
  }

  // Per-line routing with bilingual override so mixed Hindi/Arabic/CJK + English pages route EVERY line cleanly,
  // while ignoring tiny square UI icons (aspect < 1.35) so an icon never triggers an extra recognizer download.
  const groups: OcriaScriptGroup[] = probs.map((p, i) => {
    let own = 0;
    for (let k = 1; k < 4; k++) {
      if (p[k] > p[own]) own = k;
    }
    const pMax = p[own];
    const aspect = crops[i].w / Math.max(1, crops[i].h);
    if (own !== domIdx && aspect >= 1.35 && (pMax > 0.88 || (pMax > 0.72 && aspect >= 2.0))) {
      return OCRIA_GROUPS[own];
    }
    return OCRIA_GROUPS[domIdx];
  });

  const flipPage180 = n >= 3 && orient180Share > 0.7;

  return {
    groups,
    flipPage180,
    groupShares: {
      latin: share[0],
      cjk: share[1],
      rtl: share[2],
      world: share[3],
    },
  };
}

/**
 * Prepares a cropped text line for OCRia-nano `rec_<group>.u8.onnx` (`[1, 1, 48, paddedW]`):
 * 1-channel grayscale resized to `inputH = 48`, padded right with `+1.0` (white) to a multiple of `bucketW = 128`,
 * normalized `gray / 127.5 - 1.0`. Matches `run-llama/liteparse` `rec.rs::Recognizer::read_run`.
 */
export function rgbaCropToOcriaRecTensor(
  cropRgba: Uint8ClampedArray | Uint8Array,
  cropW: number,
  cropH: number,
  inputH = OCRIA_REC_H,
  bucketW = OCRIA_REC_BUCKET_W,
  maxW = OCRIA_REC_MAX_W
): { data: Float32Array; validW: number; paddedW: number; height: number } {
  const safeW = Math.max(1, cropW);
  const safeH = Math.max(1, cropH);
  const gray = rgbaToGrayscale(cropRgba, safeW, safeH);
  const validW = Math.max(8, Math.min(maxW, Math.round((safeW * inputH) / safeH)));
  const paddedW = Math.max(bucketW, Math.ceil(validW / bucketW) * bucketW);
  const resized = resizeGrayscale(gray, safeW, safeH, validW, inputH);

  // Fill with +1.0 (white background padding, exact match to `vec![1f32; ...]` in rec.rs)
  const data = new Float32Array(inputH * paddedW);
  data.fill(1.0);

  for (let y = 0; y < inputH; y++) {
    const srcRow = y * validW;
    const dstRow = y * paddedW;
    for (let x = 0; x < validW; x++) {
      data[dstRow + x] = resized[srcRow + x] / 127.5 - 1.0;
    }
  }

  return { data, validW, paddedW, height: inputH };
}

const RTL_MIRROR_MAP: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '<': '>',
  '>': '<',
};

function isStrongLtrOrDigitChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 0x0030 && code <= 0x0039) || // 0-9
    (code >= 0x0041 && code <= 0x005a) || // A-Z
    (code >= 0x0061 && code <= 0x007a)    // a-z
  );
}

/**
 * Converts a visual-order (left-to-right rasterized) RTL reading from `rec_rtl.u8.onnx`
 * (`visual_rtl: true`) back into logical Unicode reading order while keeping embedded
 * LTR numbers & Latin tokens (e.g. `2025`, `USD`) un-reversed.
 */
export function visualToLogicalRtl(visualText: string): string {
  if (!visualText || !isRtlText(visualText)) return visualText;

  // Segment visual string into LTR-digit/Latin runs vs RTL/neutral runs
  const tokens: Array<{ text: string; isLtrRun: boolean }> = [];
  let i = 0;
  while (i < visualText.length) {
    if (isStrongLtrOrDigitChar(visualText[i])) {
      let j = i + 1;
      while (
        j < visualText.length &&
        (isStrongLtrOrDigitChar(visualText[j]) ||
          ((visualText[j] === '.' || visualText[j] === ',' || visualText[j] === ':' || visualText[j] === '-' || visualText[j] === '/') &&
            j + 1 < visualText.length &&
            isStrongLtrOrDigitChar(visualText[j + 1])))
      ) {
        j++;
      }
      tokens.push({ text: visualText.slice(i, j), isLtrRun: true });
      i = j;
    } else {
      let j = i + 1;
      while (j < visualText.length && !isStrongLtrOrDigitChar(visualText[j])) {
        j++;
      }
      tokens.push({ text: visualText.slice(i, j), isLtrRun: false });
      i = j;
    }
  }

  // Reverse visual token order to logical RTL order; reverse characters inside RTL runs and mirror brackets
  const out: string[] = [];
  for (let k = tokens.length - 1; k >= 0; k--) {
    const tok = tokens[k];
    if (tok.isLtrRun) {
      out.push(tok.text);
    } else {
      const chars = Array.from(tok.text);
      chars.reverse();
      out.push(chars.map((c) => RTL_MIRROR_MAP[c] ?? c).join(''));
    }
  }

  return out.join('').replace(/\s+/g, ' ').trim();
}

/**
 * Decodes OCRia-nano `rec_<group>.u8.onnx` in-graph CTC `"ids"` (`int64`) and `"conf"` (`float32`) outputs.
 * Matches `run-llama/liteparse` `rec.rs::Recognizer::read_run`:
 * - Blank token is `0`; `c >= 1` maps to `charset[c - 1]`.
 * - Truncates timesteps to `Math.min(Math.floor(validW / stride), tAll)` so right-padding never hallucinates chars.
 * - Applies `visualToLogicalRtl` when `visualRtl` is true and RTL characters are present.
 */
export function decodeOcriaRecIds(params: {
  ids: BigInt64Array | Int32Array | ArrayLike<number | bigint>;
  conf: Float32Array | ArrayLike<number>;
  tAll: number;
  validW: number;
  stride: number;
  charset: readonly string[];
  visualRtl?: boolean;
}): { text: string; confidence: number } {
  const { ids, conf, tAll, validW, stride, charset, visualRtl = false } = params;
  const safeStride = Math.max(1, stride);
  const t = Math.max(0, Math.min(Math.floor(validW / safeStride), tAll));

  const outChars: string[] = [];
  let prev = 0;
  let confSum = 0;
  let confCount = 0;

  for (let k = 0; k < t; k++) {
    const c = Number(ids[k]);
    if (c !== 0 && c !== prev) {
      const s = charset[c - 1];
      if (s !== undefined) {
        outChars.push(s);
        const cf = Number(conf[k]);
        confSum += Number.isFinite(cf) ? Math.max(0, Math.min(1, cf)) : 0;
        confCount++;
      }
    }
    prev = c;
  }

  let text = outChars.join('').replace(/\s+/g, ' ').trim();
  if (visualRtl && text.length > 0 && isRtlText(text)) {
    text = visualToLogicalRtl(text);
  }
  const confidence = confCount > 0 ? confSum / confCount : 0;
  return { text, confidence };
}
