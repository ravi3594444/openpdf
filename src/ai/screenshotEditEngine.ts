import type { ExtractedTextRun, NormalizedRect } from '../pdf/types';
import { measureBorderTextureComplexity, type PixelRect } from './inpaintPipeline';

export type ScreenshotTextAlign = 'left' | 'center' | 'right';

export interface EnclosingUiContainerResult {
  found: boolean;
  rectPx: PixelRect;
  rectNorm: NormalizedRect;
  leftGapPx: number;
  rightGapPx: number;
  topGapPx: number;
  bottomGapPx: number;
}

export interface ClipboardLikeData {
  items?: ArrayLike<{
    kind?: string;
    type?: string;
    getAsFile?: () => File | null;
  }>;
  files?: ArrayLike<File>;
}

const SUPPORTED_CLIPBOARD_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

/**
 * Extracts a single pasted screenshot image (PNG/JPEG/WebP) from a browser ClipboardEvent payload.
 * Returns null if the clipboard contains only text/HTML or unsupported binary types.
 */
export function extractImageFileFromClipboardData(
  clipboardData: ClipboardLikeData | null | undefined,
  now = new Date()
): File | null {
  if (!clipboardData) return null;

  let rawFile: File | null = null;

  if (clipboardData.items && clipboardData.items.length > 0) {
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      const mime = (item?.type || '').toLowerCase();
      if (item?.kind === 'file' && SUPPORTED_CLIPBOARD_IMAGE_TYPES.has(mime)) {
        const candidate = item.getAsFile?.() ?? null;
        if (candidate && candidate.size > 0) {
          rawFile = candidate;
          break;
        }
      }
    }
  }

  if (!rawFile && clipboardData.files && clipboardData.files.length > 0) {
    for (let i = 0; i < clipboardData.files.length; i++) {
      const file = clipboardData.files[i];
      const mime = (file?.type || '').toLowerCase();
      const lowerName = (file?.name || '').toLowerCase();
      if (
        file &&
        file.size > 0 &&
        (SUPPORTED_CLIPBOARD_IMAGE_TYPES.has(mime) || /\.(png|jpe?g|webp)$/i.test(lowerName))
      ) {
        rawFile = file;
        break;
      }
    }
  }

  if (!rawFile) return null;

  // Give unnamed OS clipboard screenshots (e.g. "image.png" or "") a clear timestamped name
  const hasGenericName = !rawFile.name || /^image\.(png|jpe?g|webp)$/i.test(rawFile.name.trim());
  if (!hasGenericName || typeof File === 'undefined') {
    return rawFile;
  }

  const ext =
    rawFile.type === 'image/jpeg' || rawFile.type === 'image/jpg'
      ? 'jpg'
      : rawFile.type === 'image/webp'
        ? 'webp'
        : 'png';
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}-${pad2(
    now.getHours()
  )}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  try {
    return new File([rawFile], `screenshot-${stamp}.${ext}`, {
      type: rawFile.type || `image/${ext === 'jpg' ? 'jpeg' : ext}`,
      lastModified: rawFile.lastModified || now.getTime(),
    });
  } catch {
    return rawFile;
  }
}

/**
 * Returns true if the event target is an editable text field where Ctrl+V should paste text normally.
 */
export function isEditableKeyboardTarget(
  target: { tagName?: string; isContentEditable?: boolean } | null | undefined
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function rgbDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Scans outward along horizontal & vertical rays from a text run's tight ink bounds to detect
 * whether the text sits inside a distinct enclosing UI button, pill, badge, input box, or card.
 * Runs in < 1 ms on raw RGBA pixels with zero ML overhead.
 */
export function detectEnclosingUiContainer(params: {
  canvasRgba: Uint8ClampedArray | Uint8Array;
  canvasW: number;
  canvasH: number;
  inkRectPx: PixelRect;
  bgRgb: [number, number, number];
}): EnclosingUiContainerResult {
  const { canvasRgba, canvasW, canvasH, inkRectPx, bgRgb } = params;
  const empty: EnclosingUiContainerResult = {
    found: false,
    rectPx: { ...inkRectPx },
    rectNorm: {
      x: inkRectPx.x / Math.max(1, canvasW),
      y: inkRectPx.y / Math.max(1, canvasH),
      w: inkRectPx.w / Math.max(1, canvasW),
      h: inkRectPx.h / Math.max(1, canvasH),
    },
    leftGapPx: 0,
    rightGapPx: 0,
    topGapPx: 0,
    bottomGapPx: 0,
  };

  if (canvasW < 16 || canvasH < 16 || inkRectPx.w < 4 || inkRectPx.h < 4) {
    return empty;
  }

  const [bgR, bgG, bgB] = bgRgb;
  const edgeThreshold = 24;
  const maxHorizontalReach = Math.min(Math.round(canvasW * 0.45), Math.max(56, Math.round(inkRectPx.h * 9)));
  const maxVerticalReach = Math.min(Math.round(canvasH * 0.45), Math.max(28, Math.round(inkRectPx.h * 3)));

  const midY = Math.max(0, Math.min(canvasH - 1, Math.round(inkRectPx.y + inkRectPx.h * 0.5)));
  const topProbeY = Math.max(0, Math.min(canvasH - 1, Math.round(inkRectPx.y + inkRectPx.h * 0.25)));
  const botProbeY = Math.max(0, Math.min(canvasH - 1, Math.round(inkRectPx.y + inkRectPx.h * 0.75)));
  const horizontalProbeYs = [topProbeY, midY, botProbeY];

  const isEdgeAt = (x: number, y: number): boolean => {
    const idx = (y * canvasW + x) * 4;
    return rgbDist(canvasRgba[idx], canvasRgba[idx + 1], canvasRgba[idx + 2], bgR, bgG, bgB) > edgeThreshold;
  };

  // Scan left from ink left edge (skip 2px anti-aliasing halo)
  const startLeftX = Math.max(0, Math.floor(inkRectPx.x) - 2);
  let leftEdgeX: number | null = null;
  for (let d = 1; d <= maxHorizontalReach; d++) {
    const x = startLeftX - d;
    if (x < 0) break;
    let hits = 0;
    for (const py of horizontalProbeYs) {
      if (isEdgeAt(x, py)) hits++;
    }
    if (hits >= 2) {
      leftEdgeX = x + 1;
      break;
    }
  }

  // Scan right from ink right edge (skip 2px anti-aliasing halo)
  const startRightX = Math.min(canvasW - 1, Math.ceil(inkRectPx.x + inkRectPx.w) + 2);
  let rightEdgeX: number | null = null;
  for (let d = 1; d <= maxHorizontalReach; d++) {
    const x = startRightX + d;
    if (x >= canvasW) break;
    let hits = 0;
    for (const py of horizontalProbeYs) {
      if (isEdgeAt(x, py)) hits++;
    }
    if (hits >= 2) {
      rightEdgeX = x - 1;
      break;
    }
  }

  // Scan up & down along 3 horizontal probe points inside ink width
  const leftProbeX = Math.max(0, Math.min(canvasW - 1, Math.round(inkRectPx.x + inkRectPx.w * 0.2)));
  const midX = Math.max(0, Math.min(canvasW - 1, Math.round(inkRectPx.x + inkRectPx.w * 0.5)));
  const rightProbeX = Math.max(0, Math.min(canvasW - 1, Math.round(inkRectPx.x + inkRectPx.w * 0.8)));
  const verticalProbeXs = [leftProbeX, midX, rightProbeX];

  const startTopY = Math.max(0, Math.floor(inkRectPx.y) - 2);
  let topEdgeY: number | null = null;
  for (let d = 1; d <= maxVerticalReach; d++) {
    const y = startTopY - d;
    if (y < 0) break;
    let hits = 0;
    for (const px of verticalProbeXs) {
      if (isEdgeAt(px, y)) hits++;
    }
    if (hits >= 2) {
      topEdgeY = y + 1;
      break;
    }
  }

  const startBotY = Math.min(canvasH - 1, Math.ceil(inkRectPx.y + inkRectPx.h) + 2);
  let botEdgeY: number | null = null;
  for (let d = 1; d <= maxVerticalReach; d++) {
    const y = startBotY + d;
    if (y >= canvasH) break;
    let hits = 0;
    for (const px of verticalProbeXs) {
      if (isEdgeAt(px, y)) hits++;
    }
    if (hits >= 2) {
      botEdgeY = y - 1;
      break;
    }
  }

  // Require all 4 boundaries of a compact UI container (button/pill/badge/input/card cell)
  if (leftEdgeX === null || rightEdgeX === null || topEdgeY === null || botEdgeY === null) {
    return empty;
  }

  const boxW = rightEdgeX - leftEdgeX + 1;
  const boxH = botEdgeY - topEdgeY + 1;
  const leftGapPx = Math.max(0, inkRectPx.x - leftEdgeX);
  const rightGapPx = Math.max(0, rightEdgeX - (inkRectPx.x + inkRectPx.w));
  const topGapPx = Math.max(0, inkRectPx.y - topEdgeY);
  const bottomGapPx = Math.max(0, botEdgeY - (inkRectPx.y + inkRectPx.h));

  // Reject degenerate boxes that tightly hug a single letter (gap < 3px on both sides)
  if (boxW < inkRectPx.w + 6 || boxH < inkRectPx.h + 4) {
    return empty;
  }

  const rectPx: PixelRect = {
    x: leftEdgeX,
    y: topEdgeY,
    w: boxW,
    h: boxH,
  };

  return {
    found: true,
    rectPx,
    rectNorm: {
      x: rectPx.x / canvasW,
      y: rectPx.y / canvasH,
      w: rectPx.w / canvasW,
      h: rectPx.h / canvasH,
    },
    leftGapPx,
    rightGapPx,
    topGapPx,
    bottomGapPx,
  };
}

function isLikelyRightAlignedValueToken(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 24) return false;
  // Currency amounts, percentages, numeric table cells, dates/timestamps (e.g. "$1,240.00", "98.4%", "10:42 AM")
  return (
    /^[+-]?[$€£¥₹]?\s?\d[\d,.]*%?$/.test(clean) ||
    /^\d{1,2}:\d{2}(\s?[APap][Mm])?$/.test(clean)
  );
}

/**
 * Infers the natural horizontal alignment (`left`, `center`, `right`) of a screenshot OCR run
 * from its enclosing UI container (buttons/pills/badges), sibling column alignment (invoice
 * numbers/dashboard KPIs), and page-level centering (headings/modal titles).
 */
export function detectTextRunAlignment(params: {
  run: Pick<ExtractedTextRun, 'id' | 'text' | 'rect'>;
  allRuns?: ReadonlyArray<Pick<ExtractedTextRun, 'id' | 'text' | 'rect'>>;
  enclosingContainer?: EnclosingUiContainerResult | null;
}): ScreenshotTextAlign {
  const { run, allRuns = [], enclosingContainer } = params;
  const runLeft = run.rect.x;
  const runRight = run.rect.x + run.rect.w;
  const runCenter = runLeft + run.rect.w * 0.5;
  const runMidY = run.rect.y + run.rect.h * 0.5;

  // 1. Inside an enclosing UI pill / button / badge / card cell: check left vs right padding symmetry
  if (enclosingContainer?.found) {
    const totalPad = enclosingContainer.leftGapPx + enclosingContainer.rightGapPx;
    if (totalPad >= 10) {
      const asymRatio = Math.abs(enclosingContainer.leftGapPx - enclosingContainer.rightGapPx) / totalPad;
      if (asymRatio <= 0.24) {
        return 'center';
      }
      if (
        enclosingContainer.rightGapPx <= Math.max(12, enclosingContainer.leftGapPx * 0.35) &&
        enclosingContainer.leftGapPx >= 14 &&
        isLikelyRightAlignedValueToken(run.text)
      ) {
        return 'right';
      }
    }
  }

  // Check if any sibling run shares the same horizontal row (multi-column table / key-value row)
  const sameRowSiblings = allRuns.filter((other) => {
    if (other.id === run.id) return false;
    const otherMidY = other.rect.y + other.rect.h * 0.5;
    const rowTol = Math.max(run.rect.h, other.rect.h) * 0.65;
    return Math.abs(otherMidY - runMidY) <= rowTol;
  });

  // 2. Column-edge alignment check across vertically stacked neighbor runs
  const verticalNeighbors = allRuns.filter((other) => {
    if (other.id === run.id) return false;
    const otherMidY = other.rect.y + other.rect.h * 0.5;
    const dy = Math.abs(otherMidY - runMidY);
    return dy > Math.max(run.rect.h, other.rect.h) * 0.65 && dy <= 0.28;
  });

  let rightAlignedPeers = 0;
  let leftAlignedPeers = 0;
  let centerAlignedPeers = 0;

  for (const peer of verticalNeighbors) {
    const peerLeft = peer.rect.x;
    const peerRight = peer.rect.x + peer.rect.w;
    const peerCenter = peerLeft + peer.rect.w * 0.5;
    const widthDiff = Math.abs(peer.rect.w - run.rect.w);

    // Only treat edge matching as an alignment signal when widths actually differ enough to distinguish left vs right!
    if (widthDiff >= 0.012) {
      if (Math.abs(peerRight - runRight) <= 0.012 && Math.abs(peerLeft - runLeft) > 0.012) {
        rightAlignedPeers++;
      } else if (Math.abs(peerLeft - runLeft) <= 0.012 && Math.abs(peerRight - runRight) > 0.012) {
        leftAlignedPeers++;
      } else if (Math.abs(peerCenter - runCenter) <= 0.014) {
        centerAlignedPeers++;
      }
    }
  }

  if (rightAlignedPeers >= 1 && rightAlignedPeers > leftAlignedPeers) {
    return 'right';
  }
  if (centerAlignedPeers >= 1 && centerAlignedPeers > leftAlignedPeers && sameRowSiblings.length === 0) {
    return 'center';
  }

  // 3. Standalone numeric/currency/timestamp value on the right side of a key-value row (e.g. "Total   $1,240.00")
  if (
    sameRowSiblings.some((s) => s.rect.x + s.rect.w < runLeft - 0.02) &&
    runRight >= 0.55 &&
    isLikelyRightAlignedValueToken(run.text)
  ) {
    return 'right';
  }

  // 4. Standalone page-centered heading / modal title
  if (
    sameRowSiblings.length === 0 &&
    run.rect.w <= 0.72 &&
    Math.abs(runCenter - 0.5) <= 0.032 &&
    leftAlignedPeers === 0
  ) {
    return 'center';
  }

  return 'left';
}

/**
 * Computes the expanded normalized edit bounding box when replacement text is shorter or longer
 * than the original OCR text, preserving the chosen horizontal alignment anchor (`left`, `center`,
 * `right`) and respecting safe container/neighbor boundaries so adjacent elements are never clipped.
 */
export function computeAlignedOcrEditRect(params: {
  originRect: NormalizedRect;
  inkOffsetXFrac: number;
  inkWFrac: number;
  measuredNewTextWidthNorm: number;
  alignment: ScreenshotTextAlign;
  minSafeX?: number;
  maxSafeX?: number;
}): NormalizedRect {
  const {
    originRect,
    inkOffsetXFrac,
    inkWFrac,
    measuredNewTextWidthNorm,
    alignment,
    minSafeX = 0.004,
    maxSafeX = 0.996,
  } = params;

  const padSide = Math.max(0.004, Math.min(0.016, inkOffsetXFrac * originRect.w + 0.004));
  const originLeft = originRect.x;
  const originRight = originRect.x + originRect.w;
  const inkLeft = originLeft + inkOffsetXFrac * originRect.w;
  const inkRight = originLeft + (inkOffsetXFrac + inkWFrac) * originRect.w;
  const inkCenter = (inkLeft + inkRight) * 0.5;

  let desiredLeft = originLeft;
  let desiredRight = originRight;

  if (alignment === 'left') {
    desiredLeft = originLeft;
    desiredRight = Math.max(originRight, inkLeft + measuredNewTextWidthNorm + padSide);
  } else if (alignment === 'right') {
    desiredRight = originRight;
    desiredLeft = Math.min(originLeft, inkRight - measuredNewTextWidthNorm - padSide);
  } else {
    const halfSpan = measuredNewTextWidthNorm * 0.5 + padSide;
    desiredLeft = Math.min(originLeft, inkCenter - halfSpan);
    desiredRight = Math.max(originRight, inkCenter + halfSpan);
  }

  // Clamp cleanly within safe neighbor / UI container bounds without ever shrinking below originRect
  const clampedMinX = Math.max(0.002, Math.min(originLeft, minSafeX));
  const clampedMaxX = Math.min(0.998, Math.max(originRight, maxSafeX));
  const finalLeft = Math.max(clampedMinX, Math.min(originLeft, desiredLeft));
  const finalRight = Math.min(clampedMaxX, Math.max(originRight, desiredRight));

  return {
    x: finalLeft,
    y: originRect.y,
    w: Math.max(originRect.w, finalRight - finalLeft),
    h: originRect.h,
  };
}

/**
 * Computes exact pixel coordinates inside a composite OCR edit patch canvas for:
 * - `originDestX`: where the original-text erasure backdrop should sit inside `ann.rect`
 * - `textDrawX`: exact aligned start X for drawing the replacement text
 */
export function computeAlignedPatchLayoutPx(params: {
  rect: NormalizedRect;
  originRect: NormalizedRect;
  inkOffsetXFrac: number;
  inkWFrac: number;
  patchW: number;
  originPatchW: number;
  newTextWidthPx: number;
  alignment: ScreenshotTextAlign;
}): {
  originDestX: number;
  textDrawX: number;
} {
  const {
    rect,
    originRect,
    inkOffsetXFrac,
    inkWFrac,
    patchW,
    originPatchW,
    newTextWidthPx,
    alignment,
  } = params;

  const safeRectW = Math.max(1e-5, rect.w);
  const originDestX = Math.round(((originRect.x - rect.x) / safeRectW) * patchW);
  const inkStartX = originDestX + inkOffsetXFrac * originPatchW;
  const inkEndX = originDestX + (inkOffsetXFrac + inkWFrac) * originPatchW;
  const inkCenterX = (inkStartX + inkEndX) * 0.5;

  let textDrawX: number;
  if (alignment === 'right') {
    textDrawX = Math.round(inkEndX - newTextWidthPx);
  } else if (alignment === 'center') {
    textDrawX = Math.round(inkCenterX - newTextWidthPx * 0.5);
  } else {
    textDrawX = Math.round(inkStartX);
  }

  // Keep inside canvas padding bounds
  const maxAllowedX = Math.max(1, patchW - Math.min(patchW - 2, Math.ceil(newTextWidthPx)) - 1);
  textDrawX = Math.max(1, Math.min(maxAllowedX, textDrawX));

  return { originDestX, textDrawX };
}

/**
 * Decides whether a screenshot text run sits over a genuinely textured, photographic, or
 * patterned background where local MI-GAN v2 should upgrade the fast gradient backdrop.
 * Flat paper, solid UI cards, and clean linear gradients return `false` (< 2 ms fast path).
 */
export function shouldUpgradeBackdropWithMigan(params: {
  cropRgba: Uint8ClampedArray | Uint8Array;
  cropW: number;
  cropH: number;
  inkRectInCrop: PixelRect;
}): { shouldUpgrade: boolean; complexityScore: number } {
  const { cropRgba, cropW, cropH, inkRectInCrop } = params;
  if (cropW < 12 || cropH < 12) {
    return { shouldUpgrade: false, complexityScore: 0 };
  }
  const complexityScore = measureBorderTextureComplexity(cropRgba, cropW, cropH, inkRectInCrop);
  return {
    shouldUpgrade: complexityScore >= 11.5,
    complexityScore: Math.round(complexityScore * 100) / 100,
  };
}

/**
 * Builds a tight glyph-shaped binary inpaint mask (255 = erase old text stroke, 0 = keep real
 * background pixels intact) inside the edit backdrop box, dilated by `dilatePx` pixels to cover
 * anti-aliasing fringes while preserving maximum authentic texture between letters and words.
 */
export function buildGlyphDilatedInpaintMask(params: {
  boxW: number;
  boxH: number;
  inkOffsetX: number;
  inkOffsetY: number;
  inkW: number;
  inkH: number;
  tightAlphaMask: Float32Array;
  dilatePx?: number;
  alphaThreshold?: number;
}): Uint8Array {
  const {
    boxW,
    boxH,
    inkOffsetX,
    inkOffsetY,
    inkW,
    inkH,
    tightAlphaMask,
    dilatePx = 3,
    alphaThreshold = 0.14,
  } = params;

  const mask = new Uint8Array(boxW * boxH);
  const seed = new Uint8Array(boxW * boxH);
  let seedCount = 0;

  for (let iy = 0; iy < inkH; iy++) {
    const by = Math.round(inkOffsetY + iy);
    if (by < 0 || by >= boxH) continue;
    const srcRow = iy * inkW;
    const dstRow = by * boxW;
    for (let ix = 0; ix < inkW; ix++) {
      const bx = Math.round(inkOffsetX + ix);
      if (bx < 0 || bx >= boxW) continue;
      if ((tightAlphaMask[srcRow + ix] ?? 0) >= alphaThreshold) {
        seed[dstRow + bx] = 1;
        seedCount++;
      }
    }
  }

  // Fallback if mask was empty: cover the tight ink box only
  if (seedCount === 0) {
    const x0 = Math.max(0, Math.floor(inkOffsetX));
    const y0 = Math.max(0, Math.floor(inkOffsetY));
    const x1 = Math.min(boxW, Math.ceil(inkOffsetX + inkW));
    const y1 = Math.min(boxH, Math.ceil(inkOffsetY + inkH));
    for (let y = y0; y < y1; y++) {
      const row = y * boxW;
      for (let x = x0; x < x1; x++) {
        mask[row + x] = 255;
      }
    }
    return mask;
  }

  const r = Math.max(1, Math.min(6, Math.round(dilatePx)));
  const r2 = r * r;
  for (let y = 0; y < boxH; y++) {
    const row = y * boxW;
    for (let x = 0; x < boxW; x++) {
      if (seed[row + x] === 0) continue;
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(boxH - 1, y + r);
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(boxW - 1, x + r);
      for (let ny = y0; ny <= y1; ny++) {
        const dy = ny - y;
        const nRow = ny * boxW;
        for (let nx = x0; nx <= x1; nx++) {
          const dx = nx - x;
          if (dx * dx + dy * dy <= r2) {
            mask[nRow + nx] = 255;
          }
        }
      }
    }
  }

  return mask;
}
