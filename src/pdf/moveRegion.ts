import { clamp01 } from './coordinates';
import type { NormalizedPoint, NormalizedRect, PdfAnnotation } from './types';

export interface MoveRegionCaptureBounds {
  /** Exact integer source X pixel on the page canvas */
  sx: number;
  /** Exact integer source Y pixel on the page canvas */
  sy: number;
  /** Exact integer capture width in canvas pixels (>= minPx) */
  sw: number;
  /** Exact integer capture height in canvas pixels (>= minPx) */
  sh: number;
  /** Pixel-aligned normalized rectangle matching (sx, sy, sw, sh) with zero sub-pixel drift */
  alignedRect: NormalizedRect;
}

/**
 * Snaps a user's normalized drag marquee to exact integer canvas pixels so
 * both the lifted cutout PNG and its healed background patch align cleanly
 * without 1px sub-pixel seams. Returns null if the selection is too small or invalid.
 */
export function computeMoveRegionCapturePixels(
  rect: NormalizedRect,
  canvasWidth: number,
  canvasHeight: number,
  minSizePx = 4
): MoveRegionCaptureBounds | null {
  if (
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth < minSizePx ||
    canvasHeight < minSizePx
  ) {
    return null;
  }
  const cw = Math.floor(canvasWidth);
  const ch = Math.floor(canvasHeight);

  if (
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.w) ||
    !Number.isFinite(rect.h) ||
    rect.w <= 0 ||
    rect.h <= 0
  ) {
    return null;
  }

  const x0 = clamp01(rect.x);
  const y0 = clamp01(rect.y);
  const x1 = clamp01(rect.x + rect.w);
  const y1 = clamp01(rect.y + rect.h);

  const sx = Math.max(0, Math.min(cw - 1, Math.floor(x0 * cw)));
  const sy = Math.max(0, Math.min(ch - 1, Math.floor(y0 * ch)));
  const ex = Math.max(sx, Math.min(cw, Math.ceil(x1 * cw)));
  const ey = Math.max(sy, Math.min(ch, Math.ceil(y1 * ch)));

  const sw = ex - sx;
  const sh = ey - sy;

  if (sw < minSizePx || sh < minSizePx) {
    return null;
  }

  return {
    sx,
    sy,
    sw,
    sh,
    alignedRect: {
      x: sx / cw,
      y: sy / ch,
      w: sw / cw,
      h: sh / ch,
    },
  };
}

export interface TwoPassExportLayers {
  /** Pass 1: Background healing patches (move-region origin holes + moved OCR edit holes) */
  repairLayers: Array<{
    annotationId: string;
    backdropDataUrl: string;
    originRect: NormalizedRect;
  }>;
  /** Pass 1b: Solid cover patches for moved native PDF edit-text boxes so old glyphs stay hidden */
  solidRepairLayers: Array<{
    annotationId: string;
    backgroundColor: string;
    originRect: NormalizedRect;
  }>;
  /** Pass 2: All non-redaction foreground annotations in stable user stacking order */
  foregroundLayers: PdfAnnotation[];
  /** Pass 3: Permanent burn-in redaction blocks always rendered LAST on top */
  redactionLayers: PdfAnnotation[];
}

/**
 * Returns true if an OCR edit-text annotation has been dragged away from its
 * original capture coordinates and therefore needs a detached repair patch at originRect.
 */
export function isDetachedMovedOcrEdit(ann: PdfAnnotation): boolean {
  return Boolean(
    ann.kind === 'edit-text' &&
      ann.isOcrEdit &&
      ann.backdropDataUrl &&
      ann.originRect != null &&
      (Math.abs(ann.rect.x - ann.originRect.x) >= 0.004 ||
        Math.abs(ann.rect.y - ann.originRect.y) >= 0.004)
  );
}

/**
 * Returns true if a native PDF edit-text annotation has been dragged away from OR resized
 * smaller than its original PDF text bounds so its originRect stays masked by a solid cover box.
 */
export function isDetachedMovedNativeEdit(ann: PdfAnnotation): boolean {
  return Boolean(
    ann.kind === 'edit-text' &&
      !ann.isOcrEdit &&
      ann.originRect != null &&
      (Math.abs(ann.rect.x - ann.originRect.x) >= 0.004 ||
        Math.abs(ann.rect.y - ann.originRect.y) >= 0.004 ||
        ann.rect.x + ann.rect.w < ann.originRect.x + ann.originRect.w - 0.004 ||
        ann.rect.y + ann.rect.h < ann.originRect.y + ann.originRect.h - 0.004)
  );
}

/**
 * Computes a centered aspect-preserving ("object-contain") rectangle inside a bounding box
 * so signatures and inserted images export with the exact proportions previewed on screen.
 */
export function computeContainedImageRect(
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  imgW: number,
  imgH: number
): { x: number; y: number; width: number; height: number } {
  if (
    !Number.isFinite(imgW) ||
    !Number.isFinite(imgH) ||
    imgW <= 0 ||
    imgH <= 0 ||
    !Number.isFinite(boxW) ||
    !Number.isFinite(boxH) ||
    boxW <= 0 ||
    boxH <= 0
  ) {
    return { x: boxX, y: boxY, width: Math.max(0, boxW), height: Math.max(0, boxH) };
  }
  const scale = Math.min(boxW / imgW, boxH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  return {
    x: boxX + (boxW - drawW) / 2,
    y: boxY + (boxH - drawH) / 2,
    width: drawW,
    height: drawH,
  };
}

/**
 * Splits page annotations into an exact 3-pass Z-order shared across live canvas,
 * PDF vector export, and PNG/redaction raster export:
 *   Pass 1: All healed origin holes (so swapping Region A <-> Region B never paints B's hole over A's cutout)
 *   Pass 2: All non-redaction foreground layers (including move-region lifted cutouts)
 *   Pass 3: All burn-in redaction blocks on top of everything
 */
export function orderAnnotationsForTwoPassExport(
  pageAnnotations: PdfAnnotation[]
): TwoPassExportLayers {
  const repairLayers: TwoPassExportLayers['repairLayers'] = [];
  const solidRepairLayers: TwoPassExportLayers['solidRepairLayers'] = [];
  const foregroundLayers: PdfAnnotation[] = [];
  const redactionLayers: PdfAnnotation[] = [];

  for (const ann of pageAnnotations) {
    if (ann.kind === 'redact') {
      redactionLayers.push(ann);
      continue;
    }

    if (ann.kind === 'move-region' && ann.backdropDataUrl && ann.originRect) {
      repairLayers.push({
        annotationId: ann.id,
        backdropDataUrl: ann.backdropDataUrl,
        originRect: ann.originRect,
      });
    } else if (isDetachedMovedOcrEdit(ann) && ann.backdropDataUrl && ann.originRect) {
      repairLayers.push({
        annotationId: ann.id,
        backdropDataUrl: ann.backdropDataUrl,
        originRect: ann.originRect,
      });
    } else if (isDetachedMovedNativeEdit(ann) && ann.originRect) {
      solidRepairLayers.push({
        annotationId: ann.id,
        backgroundColor: ann.backgroundColor || '#FFFFFF',
        originRect: ann.originRect,
      });
    }

    foregroundLayers.push(ann);
  }

  return { repairLayers, solidRepairLayers, foregroundLayers, redactionLayers };
}

/**
 * Converts a duplicated or copy-pasted `move-region` into a clean floating `image`
 * and an `edit-text` into a clean standalone `text` annotation without `originRect`,
 * `backdropDataUrl`, or `renderedPatchDataUrl`, so duplicating or pasting across
 * pages NEVER stamps phantom origin holes or stale source-page pixels.
 */
export function sanitizeMoveRegionForClone(ann: PdfAnnotation): PdfAnnotation {
  if (ann.kind === 'move-region') {
    const cloned: PdfAnnotation = {
      ...ann,
      kind: 'image',
    };
    delete cloned.originRect;
    delete cloned.backdropDataUrl;
    return cloned;
  }
  if (ann.kind === 'edit-text') {
    const cloned: PdfAnnotation = {
      ...ann,
      kind: 'text',
    };
    delete cloned.originRect;
    delete cloned.backdropDataUrl;
    delete cloned.renderedPatchDataUrl;
    delete cloned.isOcrEdit;
    delete cloned.nativeTextGeometry;
    delete cloned.ocrInkGeometry;
    delete cloned.backgroundColor;
    return cloned;
  }
  return ann;
}

/**
 * Computes a clamped normalized rectangle during bottom-right corner resize,
 * supporting Shift-locked natural aspect ratio in real page coordinates (points).
 */
export function computeResizedNormalizedRect(params: {
  initialRect: NormalizedRect;
  startPointer: NormalizedPoint;
  currentPointer: NormalizedPoint;
  lockAspect: boolean;
  pageWidthPt: number;
  pageHeightPt: number;
  minW?: number;
  minH?: number;
}): NormalizedRect {
  const {
    initialRect,
    startPointer,
    currentPointer,
    lockAspect,
    pageWidthPt,
    pageHeightPt,
    minW = 0.025,
    minH = 0.016,
  } = params;

  const safePageW = Math.max(1, Number.isFinite(pageWidthPt) ? pageWidthPt : 612);
  const safePageH = Math.max(1, Number.isFinite(pageHeightPt) ? pageHeightPt : 792);

  const dx = currentPointer.x - startPointer.x;
  const dy = currentPointer.y - startPointer.y;
  const maxW = Math.max(minW, 1 - initialRect.x);
  const maxH = Math.max(minH, 1 - initialRect.y);

  let nextW = Math.max(minW, Math.min(maxW, initialRect.w + dx));
  let nextH = Math.max(minH, Math.min(maxH, initialRect.h + dy));

  if (lockAspect && initialRect.w > 1e-6 && initialRect.h > 1e-6) {
    const initialAspect = (initialRect.w * safePageW) / (initialRect.h * safePageH);
    const scaleX = (initialRect.w + dx) / initialRect.w;
    const scaleY = (initialRect.h + dy) / initialRect.h;
    // Follow whichever axis moved farther proportionally for smooth diagonal dragging
    const useX = Math.abs(scaleX - 1) >= Math.abs(scaleY - 1);

    let candidateW = useX
      ? initialRect.w + dx
      : ((initialRect.h + dy) * safePageH * initialAspect) / safePageW;
    let candidateH = (candidateW * safePageW) / initialAspect / safePageH;

    // Enforce minimum bounds while preserving exact aspect ratio
    if (candidateW < minW) {
      candidateW = minW;
      candidateH = (candidateW * safePageW) / initialAspect / safePageH;
    }
    if (candidateH < minH) {
      candidateH = minH;
      candidateW = (candidateH * safePageH * initialAspect) / safePageW;
    }

    // Clamp cleanly against right and bottom page boundaries while keeping aspect ratio intact
    if (candidateW > maxW) {
      candidateW = maxW;
      candidateH = (candidateW * safePageW) / initialAspect / safePageH;
    }
    if (candidateH > maxH) {
      candidateH = maxH;
      candidateW = (candidateH * safePageH * initialAspect) / safePageW;
    }

    nextW = Math.max(minW, Math.min(maxW, candidateW));
    nextH = Math.max(minH, Math.min(maxH, candidateH));
  }

  return {
    x: initialRect.x,
    y: initialRect.y,
    w: nextW,
    h: nextH,
  };
}

/**
 * Returns true when an underlying PDF/OCR text run has been visually removed or covered
 * (>= 45% area overlap) by a Move Region origin hole, Magic Erase patch, Whiteout, or Redaction,
 * so clicking or searching the empty healed area never resurrects ghost text.
 */
export function isTextRunOccludedByAnnotations(
  runRect: NormalizedRect,
  pageAnnotations: PdfAnnotation[],
  minCoverage = 0.45
): boolean {
  const runArea = runRect.w * runRect.h;
  if (!Number.isFinite(runArea) || runArea <= 1e-8) return false;

  for (const ann of pageAnnotations) {
    let coverRect: NormalizedRect | null = null;
    if (ann.kind === 'move-region' && ann.originRect) {
      coverRect = ann.originRect;
    } else if (ann.kind === 'edit-text') {
      coverRect = ann.originRect ?? ann.rect;
    } else if (ann.kind === 'whiteout' || ann.kind === 'redact') {
      coverRect = ann.rect;
    } else if (ann.kind === 'image' && (ann.isMagicErase || ann.id.startsWith('ann-erase-'))) {
      coverRect = ann.rect;
    }
    if (!coverRect) continue;

    const ix0 = Math.max(runRect.x, coverRect.x);
    const iy0 = Math.max(runRect.y, coverRect.y);
    const ix1 = Math.min(runRect.x + runRect.w, coverRect.x + coverRect.w);
    const iy1 = Math.min(runRect.y + runRect.h, coverRect.y + coverRect.h);
    if (ix1 <= ix0 || iy1 <= iy0) continue;

    const overlapRatio = ((ix1 - ix0) * (iy1 - iy0)) / runArea;
    if (overlapRatio >= minCoverage) {
      return true;
    }
  }
  return false;
}

/**
 * Rotates a normalized point (0..1) 90 degrees clockwise around the page center.
 */
export function rotateNormalizedPointClockwise(pt: NormalizedPoint): NormalizedPoint {
  return {
    x: clamp01(1 - pt.y),
    y: clamp01(pt.x),
  };
}

/**
 * Rotates a normalized rectangle (0..1) 90 degrees clockwise so annotations stay
 * pixel-aligned when the user rotates a page after placing edits, redactions, or moved regions.
 */
export function rotateNormalizedRectClockwise(rect: NormalizedRect): NormalizedRect {
  const x = clamp01(1 - (rect.y + rect.h));
  const y = clamp01(rect.x);
  const w = Math.max(0.001, Math.min(1 - x, rect.h));
  const h = Math.max(0.001, Math.min(1 - y, rect.w));
  return { x, y, w, h };
}

/**
 * Rotates all normalized geometry fields of an annotation 90 degrees clockwise.
 */
export function rotateAnnotationGeometryClockwise(ann: PdfAnnotation): PdfAnnotation {
  const nextRotationDeg =
    ann.kind === 'edit-text' || ann.kind === 'text'
      ? ((((ann.rotationDeg ?? 0) + 90) % 360) + 360) % 360
      : ann.rotationDeg;

  return {
    ...ann,
    rect: rotateNormalizedRectClockwise(ann.rect),
    originRect: ann.originRect ? rotateNormalizedRectClockwise(ann.originRect) : undefined,
    points: ann.points ? ann.points.map(rotateNormalizedPointClockwise) : undefined,
    ...(nextRotationDeg !== undefined ? { rotationDeg: nextRotationDeg } : {}),
  };
}
