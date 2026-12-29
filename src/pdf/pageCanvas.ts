import type {
  ExtractedTextRun,
  NormalizedPoint,
  NormalizedRect,
  PageCanvasBox,
  PdfAnnotation,
  PdfPageItem,
} from './types';
import { clamp01, getDisplayDimensions } from './coordinates';

export const IDENTITY_CANVAS_BOX: PageCanvasBox = {
  x: 0,
  y: 0,
  w: 1,
  h: 1,
};

export const MIN_EFFECTIVE_PAGE_PT = 36;
export const MAX_CANVAS_EXPANSION_FACTOR = 4.0;
const IDENTITY_EPS = 1e-4;

export type PageSizePresetId = 'letter' | 'a4' | 'square' | '16:9';

export interface MarginDeltaPt {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const FULL_SOURCE_CLIP: NormalizedRect = {
  x: 0,
  y: 0,
  w: 1,
  h: 1,
};

export function getEffectiveSourceClip(box?: PageCanvasBox | null): NormalizedRect {
  const clip = box?.sourceClip;
  if (
    !clip ||
    !Number.isFinite(clip.x) ||
    !Number.isFinite(clip.y) ||
    !Number.isFinite(clip.w) ||
    !Number.isFinite(clip.h)
  ) {
    return FULL_SOURCE_CLIP;
  }
  const x0 = clamp01(clip.x);
  const y0 = clamp01(clip.y);
  const x1 = clamp01(clip.x + Math.max(0, clip.w));
  const y1 = clamp01(clip.y + Math.max(0, clip.h));
  return {
    x: x0,
    y: y0,
    w: Math.max(0, x1 - x0),
    h: Math.max(0, y1 - y0),
  };
}

export function isFullSourceClip(clip?: NormalizedRect | null): boolean {
  if (!clip) return true;
  if (
    !Number.isFinite(clip.x) ||
    !Number.isFinite(clip.y) ||
    !Number.isFinite(clip.w) ||
    !Number.isFinite(clip.h)
  ) {
    return true;
  }
  return (
    Math.abs(clip.x) <= IDENTITY_EPS &&
    Math.abs(clip.y) <= IDENTITY_EPS &&
    Math.abs(clip.w - 1) <= IDENTITY_EPS &&
    Math.abs(clip.h - 1) <= IDENTITY_EPS
  );
}

function intersectNormalizedRects(a: NormalizedRect, b: NormalizedRect): NormalizedRect {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return {
    x: clamp01(x0),
    y: clamp01(y0),
    w: Math.max(0, clamp01(x1) - clamp01(x0)),
    h: Math.max(0, clamp01(y1) - clamp01(y0)),
  };
}

/**
 * Returns true when `box` represents the full untouched source page [0,0,1,1] with no source clip.
 */
export function isIdentityCanvasBox(box?: PageCanvasBox | null): boolean {
  if (!box) return true;
  if (
    !Number.isFinite(box.x) ||
    !Number.isFinite(box.y) ||
    !Number.isFinite(box.w) ||
    !Number.isFinite(box.h)
  ) {
    return true;
  }
  return (
    Math.abs(box.x) <= IDENTITY_EPS &&
    Math.abs(box.y) <= IDENTITY_EPS &&
    Math.abs(box.w - 1) <= IDENTITY_EPS &&
    Math.abs(box.h - 1) <= IDENTITY_EPS &&
    isFullSourceClip(box.sourceClip)
  );
}

/**
 * Canonical, stable cache key suffix for a canvas box (empty string for identity so
 * untouched pages share exact backward-compatible keys like `${page.id}:${page.rotation}`).
 */
export function serializeCanvasBoxKey(box?: PageCanvasBox | null): string {
  if (isIdentityCanvasBox(box) || !box) return '';
  const r = (n: number) => Math.round(n * 10000) / 10000;
  const fill = (box.fillColor || '#FFFFFF').toUpperCase();
  const clipPart =
    box.sourceClip && !isFullSourceClip(box.sourceClip)
      ? `:sc:${r(box.sourceClip.x)},${r(box.sourceClip.y)},${r(box.sourceClip.w)},${r(box.sourceClip.h)}`
      : '';
  return `cb:${r(box.x)},${r(box.y)},${r(box.w)},${r(box.h)},${fill}${clipPart}`;
}

/**
 * Stable text-run cache key for a page (backward compatible when `canvasBox` is unset/identity).
 */
export function getPageTextRunsCacheKey(
  page: Pick<PdfPageItem, 'id' | 'rotation' | 'canvasBox'>
): string {
  const base = `${page.id}:${page.rotation}`;
  const suffix = serializeCanvasBoxKey(page.canvasBox);
  return suffix ? `${base}:${suffix}` : base;
}

/**
 * Computes the effective displayed page dimensions (in PDF points) after both user rotation
 * and any non-destructive crop / margin expansion (`canvasBox`).
 */
export function getEffectivePageDimensions(
  page: Pick<PdfPageItem, 'widthPt' | 'heightPt' | 'rotation' | 'canvasBox'>
): { width: number; height: number } {
  const base = getDisplayDimensions(page.widthPt, page.heightPt, page.rotation);
  if (isIdentityCanvasBox(page.canvasBox) || !page.canvasBox) {
    return base;
  }
  return {
    width: Math.max(MIN_EFFECTIVE_PAGE_PT, Math.round(base.width * page.canvasBox.w * 100) / 100),
    height: Math.max(MIN_EFFECTIVE_PAGE_PT, Math.round(base.height * page.canvasBox.h * 100) / 100),
  };
}

/**
 * Returns true if `box` extends outside the retained source clip on any side
 * (meaning margin fill background is visible).
 */
export function canvasBoxHasExpandedMargins(box?: PageCanvasBox | null): boolean {
  if (isIdentityCanvasBox(box) || !box) return false;
  const clip = getEffectiveSourceClip(box);
  return (
    box.x < clip.x - IDENTITY_EPS ||
    box.y < clip.y - IDENTITY_EPS ||
    box.x + box.w > clip.x + clip.w + IDENTITY_EPS ||
    box.y + box.h > clip.y + clip.h + IDENTITY_EPS
  );
}

/**
 * Composes an incremental crop/margin-expansion `deltaBox` (expressed in the CURRENT visible
 * page's [0..1] frame) onto `prevBox` (expressed in the post-rotation source-page frame).
 *
 * Enforces physical minimum (36pt) and maximum (4x source) page bounds and intersects
 * `sourceClip` monotonically so cropping away a banner/taskbar and then expanding margins
 * fills the expanded margin cleanly instead of resurrecting cropped-out source pixels.
 */
export function composeCanvasBox(
  prevBox: PageCanvasBox | undefined,
  deltaBox: NormalizedRect,
  sourceDisplayWidthPt: number,
  sourceDisplayHeightPt: number,
  fillColor?: string
): PageCanvasBox | undefined {
  const prev = isIdentityCanvasBox(prevBox) || !prevBox ? IDENTITY_CANVAS_BOX : prevBox;
  const prevClip = getEffectiveSourceClip(prevBox);
  const safeSrcW = Math.max(MIN_EFFECTIVE_PAGE_PT, sourceDisplayWidthPt);
  const safeSrcH = Math.max(MIN_EFFECTIVE_PAGE_PT, sourceDisplayHeightPt);

  if (
    !Number.isFinite(deltaBox.x) ||
    !Number.isFinite(deltaBox.y) ||
    !Number.isFinite(deltaBox.w) ||
    !Number.isFinite(deltaBox.h) ||
    deltaBox.w <= 1e-4 ||
    deltaBox.h <= 1e-4
  ) {
    return isIdentityCanvasBox(prevBox) ? undefined : prevBox;
  }

  let nextX = prev.x + deltaBox.x * prev.w;
  let nextY = prev.y + deltaBox.y * prev.h;
  let nextW = prev.w * deltaBox.w;
  let nextH = prev.h * deltaBox.h;

  const minW = Math.min(1, MIN_EFFECTIVE_PAGE_PT / safeSrcW);
  const minH = Math.min(1, MIN_EFFECTIVE_PAGE_PT / safeSrcH);

  if (nextW < minW) {
    const cx = nextX + nextW * 0.5;
    nextW = minW;
    nextX = cx - nextW * 0.5;
  }
  if (nextH < minH) {
    const cy = nextY + nextH * 0.5;
    nextH = minH;
    nextY = cy - nextH * 0.5;
  }
  if (nextW > MAX_CANVAS_EXPANSION_FACTOR) {
    const cx = nextX + nextW * 0.5;
    nextW = MAX_CANVAS_EXPANSION_FACTOR;
    nextX = cx - nextW * 0.5;
  }
  if (nextH > MAX_CANVAS_EXPANSION_FACTOR) {
    const cy = nextY + nextH * 0.5;
    nextH = MAX_CANVAS_EXPANSION_FACTOR;
    nextY = cy - nextH * 0.5;
  }

  const nextClip = intersectNormalizedRects(prevClip, {
    x: nextX,
    y: nextY,
    w: nextW,
    h: nextH,
  });

  const composed: PageCanvasBox = {
    x: nextX,
    y: nextY,
    w: nextW,
    h: nextH,
    fillColor: fillColor ?? prevBox?.fillColor ?? '#FFFFFF',
    ...(isFullSourceClip(nextClip) ? {} : { sourceClip: nextClip }),
  };

  if (isIdentityCanvasBox(composed)) {
    return undefined;
  }
  return composed;
}

/**
 * Computes the EXACT incremental `deltaBox` (in `prevBox` frame) that transforms `prevBox`
 * into `nextBox`. Useful when clamping/snapping changed `nextBox` or when resetting back
 * to the original full page (`nextBox = IDENTITY_CANVAS_BOX`) so existing annotations
 * remap losslessly!
 */
export function computeDeltaBoxBetweenCanvasBoxes(
  prevBox: PageCanvasBox | undefined,
  nextBox: PageCanvasBox | undefined
): NormalizedRect {
  const prev = isIdentityCanvasBox(prevBox) || !prevBox ? IDENTITY_CANVAS_BOX : prevBox;
  const next = isIdentityCanvasBox(nextBox) || !nextBox ? IDENTITY_CANVAS_BOX : nextBox;
  return {
    x: (next.x - prev.x) / prev.w,
    y: (next.y - prev.y) / prev.h,
    w: next.w / prev.w,
    h: next.h / prev.h,
  };
}

/**
 * Converts per-side margin adjustments (in PDF points) into a `deltaBox` relative to the
 * current visible page dimensions:
 * - Positive values expand the canvas outward (adding margins/padding).
 * - Negative values trim inward (cropping margins off).
 * Returns `null` if the resulting page would be smaller than `MIN_EFFECTIVE_PAGE_PT`.
 */
export function buildMarginDeltaBox(
  currentWidthPt: number,
  currentHeightPt: number,
  margins: MarginDeltaPt
): NormalizedRect | null {
  const safeW = Math.max(MIN_EFFECTIVE_PAGE_PT, currentWidthPt);
  const safeH = Math.max(MIN_EFFECTIVE_PAGE_PT, currentHeightPt);
  const top = Number.isFinite(margins.top) ? margins.top : 0;
  const right = Number.isFinite(margins.right) ? margins.right : 0;
  const bottom = Number.isFinite(margins.bottom) ? margins.bottom : 0;
  const left = Number.isFinite(margins.left) ? margins.left : 0;

  const nextW = safeW + left + right;
  const nextH = safeH + top + bottom;
  if (nextW < MIN_EFFECTIVE_PAGE_PT || nextH < MIN_EFFECTIVE_PAGE_PT) {
    return null;
  }

  return {
    x: -left / safeW,
    y: -top / safeH,
    w: nextW / safeW,
    h: nextH / safeH,
  };
}

/**
 * Builds a centered, zero-distortion `deltaBox` that frames the current page cleanly into
 * a target aspect ratio or standard page size preset (`Letter`, `A4`, `Square 1:1`, `16:9`)
 * by expanding the shorter axis symmetrically with margin fill (never squishing content!).
 */
export function buildPresetCanvasDeltaBox(
  currentWidthPt: number,
  currentHeightPt: number,
  preset: PageSizePresetId
): NormalizedRect {
  const safeW = Math.max(MIN_EFFECTIVE_PAGE_PT, currentWidthPt);
  const safeH = Math.max(MIN_EFFECTIVE_PAGE_PT, currentHeightPt);

  let targetAspect: number;
  if (preset === 'letter') {
    targetAspect = 612 / 792;
  } else if (preset === 'a4') {
    targetAspect = 595.28 / 841.89;
  } else if (preset === 'square') {
    targetAspect = 1;
  } else {
    targetAspect = 16 / 9;
  }

  const currentAspect = safeW / safeH;
  if (Math.abs(currentAspect - targetAspect) <= 1e-3) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }

  if (currentAspect < targetAspect) {
    // Current page is narrower than target: expand width symmetrically to match target aspect
    const targetW = safeH * targetAspect;
    const scaleW = targetW / safeW;
    return {
      x: -(scaleW - 1) * 0.5,
      y: 0,
      w: scaleW,
      h: 1,
    };
  }

  // Current page is wider than target: expand height symmetrically to match target aspect
  const targetH = safeW / targetAspect;
  const scaleH = targetH / safeH;
  return {
    x: 0,
    y: -(scaleH - 1) * 0.5,
    w: 1,
    h: scaleH,
  };
}

/**
 * Rotates a `PageCanvasBox` 90° clockwise in source-page space so rotating a cropped/padded
 * page keeps the exact same crop/margin frame locked to the rotated page.
 * Four consecutive calls return the exact original `PageCanvasBox`.
 */
export function rotateCanvasBoxClockwise(
  box?: PageCanvasBox | null
): PageCanvasBox | undefined {
  if (isIdentityCanvasBox(box) || !box) return undefined;
  const rotatedClip =
    box.sourceClip && !isFullSourceClip(box.sourceClip)
      ? {
          x: 1 - (box.sourceClip.y + box.sourceClip.h),
          y: box.sourceClip.x,
          w: box.sourceClip.h,
          h: box.sourceClip.w,
        }
      : undefined;
  return {
    x: 1 - (box.y + box.h),
    y: box.x,
    w: box.h,
    h: box.w,
    ...(box.fillColor ? { fillColor: box.fillColor } : {}),
    ...(rotatedClip ? { sourceClip: rotatedClip } : {}),
  };
}

/**
 * Maps a normalized point from the OLD page frame into the NEW page frame after applying `deltaBox`.
 */
export function remapNormalizedPointForDeltaBox(
  pt: NormalizedPoint,
  deltaBox: NormalizedRect
): NormalizedPoint {
  return {
    x: (pt.x - deltaBox.x) / deltaBox.w,
    y: (pt.y - deltaBox.y) / deltaBox.h,
  };
}

/**
 * Maps a normalized rectangle from the OLD page frame into the NEW page frame after applying `deltaBox`.
 * Preserves exact un-squished dimensions (never distorts text/bitmaps that partially cross the edge).
 */
export function remapNormalizedRectForDeltaBox(
  rect: NormalizedRect,
  deltaBox: NormalizedRect
): NormalizedRect {
  return {
    x: (rect.x - deltaBox.x) / deltaBox.w,
    y: (rect.y - deltaBox.y) / deltaBox.h,
    w: rect.w / deltaBox.w,
    h: rect.h / deltaBox.h,
  };
}

/**
 * Returns the fraction [0..1] of `rect`'s area that lies inside the visible unit page [0..1]×[0..1].
 */
export function computeVisibleAreaRatioInUnitFrame(rect: NormalizedRect): number {
  const area = rect.w * rect.h;
  if (area <= 1e-9) return 0;
  const ix0 = Math.max(0, rect.x);
  const iy0 = Math.max(0, rect.y);
  const ix1 = Math.min(1, rect.x + rect.w);
  const iy1 = Math.min(1, rect.y + rect.h);
  const iw = Math.max(0, ix1 - ix0);
  const ih = Math.max(0, iy1 - iy0);
  return (iw * ih) / area;
}

/**
 * Remaps an existing annotation on a page after a crop / margin-expansion / reset `deltaBox`.
 * Returns `null` if the annotation was completely cropped outside the new page frame.
 */
export function remapAnnotationForDeltaBox(
  ann: PdfAnnotation,
  deltaBox: NormalizedRect
): PdfAnnotation | null {
  const nextRect = remapNormalizedRectForDeltaBox(ann.rect, deltaBox);
  const nextOrigin = ann.originRect
    ? remapNormalizedRectForDeltaBox(ann.originRect, deltaBox)
    : undefined;
  const nextPoints = ann.points
    ? ann.points.map((pt) => remapNormalizedPointForDeltaBox(pt, deltaBox))
    : undefined;

  // Keep if either the primary rect OR (for move-region/detached edits) originRect intersects [0..1]
  const rectVisible = computeVisibleAreaRatioInUnitFrame(nextRect) > 1e-4;
  const originVisible = nextOrigin
    ? computeVisibleAreaRatioInUnitFrame(nextOrigin) > 1e-4
    : false;

  if (!rectVisible && !originVisible) {
    return null;
  }

  return {
    ...ann,
    rect: nextRect,
    ...(nextOrigin ? { originRect: nextOrigin } : {}),
    ...(nextPoints ? { points: nextPoints } : {}),
  };
}

/**
 * Maps a source-page normalized rectangle (e.g. extracted PDF text run or AcroForm field)
 * into the active `canvasBox` coordinate frame, clipping hitboxes cleanly to [0..1] and
 * returning `null` if cropped out (< 20% visible).
 */
export function mapSourceRectToCanvasBox(
  sourceRect: NormalizedRect,
  canvasBox?: PageCanvasBox | null,
  minVisibleRatio = 0.2
): NormalizedRect | null {
  if (isIdentityCanvasBox(canvasBox) || !canvasBox) {
    return sourceRect;
  }
  if (canvasBox.sourceClip && !isFullSourceClip(canvasBox.sourceClip)) {
    const srcArea = sourceRect.w * sourceRect.h;
    if (srcArea <= 1e-9) return null;
    const clipped = intersectNormalizedRects(sourceRect, canvasBox.sourceClip);
    if ((clipped.w * clipped.h) / srcArea < minVisibleRatio) {
      return null;
    }
  }
  const mapped = remapNormalizedRectForDeltaBox(sourceRect, canvasBox);
  if (computeVisibleAreaRatioInUnitFrame(mapped) < minVisibleRatio) {
    return null;
  }
  const x0 = clamp01(mapped.x);
  const y0 = clamp01(mapped.y);
  const x1 = clamp01(mapped.x + mapped.w);
  const y1 = clamp01(mapped.y + mapped.h);
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0.002 || h <= 0.002) return null;
  return { x: x0, y: y0, w, h };
}

/**
 * Maps an array of extracted/OCR text runs through a `deltaBox` (or from source space via `canvasBox`),
 * preserving exact physical `fontSizePt` and transforming `baselineY` cleanly.
 */
export function remapTextRunsForDeltaBox(
  runs: ExtractedTextRun[],
  deltaBox?: PageCanvasBox | NormalizedRect | null
): ExtractedTextRun[] {
  if (!deltaBox || isIdentityCanvasBox(deltaBox)) {
    return runs;
  }
  const out: ExtractedTextRun[] = [];
  for (const run of runs) {
    const mappedRect = mapSourceRectToCanvasBox(run.rect, deltaBox, 0.2);
    if (!mappedRect) continue;
    const mappedBaselineY =
      typeof run.baselineY === 'number'
        ? clamp01((run.baselineY - deltaBox.y) / deltaBox.h)
        : undefined;
    out.push({
      ...run,
      rect: mappedRect,
      ...(mappedBaselineY !== undefined ? { baselineY: mappedBaselineY } : {}),
    });
  }
  return out;
}

export type CropHandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

/**
 * Computes the updated normalized crop rectangle [0..1] when the user drags one of the
 * 8 crop handles or pans the crop frame interior.
 */
export function computeUpdatedCropDraftRect(params: {
  initialRect: NormalizedRect;
  handle: CropHandleId;
  dx: number;
  dy: number;
  pageWidthPt: number;
  pageHeightPt: number;
}): NormalizedRect {
  const { initialRect, handle, dx, dy, pageWidthPt, pageHeightPt } = params;
  const minW = Math.min(0.5, MIN_EFFECTIVE_PAGE_PT / Math.max(MIN_EFFECTIVE_PAGE_PT, pageWidthPt));
  const minH = Math.min(0.5, MIN_EFFECTIVE_PAGE_PT / Math.max(MIN_EFFECTIVE_PAGE_PT, pageHeightPt));

  let x0 = initialRect.x;
  let y0 = initialRect.y;
  let x1 = initialRect.x + initialRect.w;
  let y1 = initialRect.y + initialRect.h;

  if (handle === 'move') {
    const w = x1 - x0;
    const h = y1 - y0;
    const nx = Math.max(0, Math.min(1 - w, x0 + dx));
    const ny = Math.max(0, Math.min(1 - h, y0 + dy));
    return { x: nx, y: ny, w, h };
  }

  if (handle.includes('w')) {
    x0 = Math.max(0, Math.min(x1 - minW, x0 + dx));
  }
  if (handle.includes('e')) {
    x1 = Math.min(1, Math.max(x0 + minW, x1 + dx));
  }
  if (handle.includes('n')) {
    y0 = Math.max(0, Math.min(y1 - minH, y0 + dy));
  }
  if (handle.includes('s')) {
    y1 = Math.min(1, Math.max(y0 + minH, y1 + dy));
  }

  return {
    x: clamp01(x0),
    y: clamp01(y0),
    w: Math.max(minW, clamp01(x1) - clamp01(x0)),
    h: Math.max(minH, clamp01(y1) - clamp01(y0)),
  };
}

/**
 * Computes exact PDF-space placement of an embedded source page (`srcW × srcH`) inside
 * a new output page sized `(srcW * box.w) × (srcH * box.h)` using PDF bottom-left Y-up coordinates.
 */
export function computeEmbeddedPagePlacementPdf(
  srcWidthPt: number,
  srcHeightPt: number,
  box: PageCanvasBox
): {
  outWidthPt: number;
  outHeightPt: number;
  drawX: number;
  drawY: number;
} {
  return {
    outWidthPt: Math.max(MIN_EFFECTIVE_PAGE_PT, srcWidthPt * box.w),
    outHeightPt: Math.max(MIN_EFFECTIVE_PAGE_PT, srcHeightPt * box.h),
    drawX: -box.x * srcWidthPt + 0,
    drawY: (box.y + box.h - 1) * srcHeightPt + 0,
  };
}
