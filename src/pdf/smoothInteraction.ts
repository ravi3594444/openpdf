import type { NormalizedRect } from './types';

export const MIN_EDITOR_ZOOM = 0.25;
export const MAX_EDITOR_ZOOM = 4.0;

/**
 * Computes the next zoom level smoothly from a wheel or trackpad pinch deltaY.
 * Small trackpad pinch deltas produce fine continuous zoom steps (1-4%), while
 * discrete mouse wheel notches step cleanly (~8-10%) without feeling jerky.
 */
export function computeSmoothWheelZoom(
  currentZoom: number,
  deltaY: number,
  minZoom = MIN_EDITOR_ZOOM,
  maxZoom = MAX_EDITOR_ZOOM
): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return currentZoom;
  // Clamp extreme wheel spikes and use exponential scaling so zoom feels perceptually linear
  const clampedDelta = Math.max(-140, Math.min(140, deltaY));
  const factor = Math.exp(-clampedDelta * 0.00115);
  const next = currentZoom * factor;
  const clamped = Math.max(minZoom, Math.min(maxZoom, next));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * Computes a comfortable initial zoom when opening any PDF or image so pages
 * fill the desktop workspace cleanly instead of appearing tiny or staying stuck
 * at a previous wide document's zoom level.
 */
export function computeInitialDocumentZoom(params: {
  pageWidthPt: number;
  containerWidthPx: number;
  isMobile: boolean;
}): number {
  const { pageWidthPt, containerWidthPx, isMobile } = params;
  const paddingPx = isMobile ? 24 : 56;
  const available = Math.max(240, containerWidthPx - paddingPx);
  const raw = available / Math.max(120, pageWidthPt);
  const maxInitial = isMobile ? 2.0 : 1.65;
  const minInitial = isMobile ? 0.35 : 0.4;
  return Math.max(minInitial, Math.min(maxInitial, Math.round(raw * 100) / 100));
}

/**
 * Computes an updated auto-fit zoom when the canvas container resizes (e.g. an iframe
 * expanding from a collapsed/narrow mount width to full desktop width, or dragging a
 * split pane wider). Ignores collapsed/hidden containers (< 220px) so a 0px iframe mount
 * can NEVER trap the desktop editor at 39% zoom.
 */
export function computeAutoFitZoomForContainer(params: {
  pageWidthPt: number;
  containerWidthPx: number;
  viewportWidthPx: number;
  isAutoZoomEnabled: boolean;
  currentZoom: number;
}): number | null {
  const { pageWidthPt, containerWidthPx, viewportWidthPx, isAutoZoomEnabled, currentZoom } = params;
  if (
    !isAutoZoomEnabled ||
    !Number.isFinite(containerWidthPx) ||
    !Number.isFinite(viewportWidthPx) ||
    containerWidthPx < 220 ||
    viewportWidthPx < 240
  ) {
    return null;
  }
  const target = computeInitialDocumentZoom({
    pageWidthPt,
    containerWidthPx,
    isMobile: viewportWidthPx < 768,
  });
  if (Math.abs(target - currentZoom) < 0.015) {
    return null;
  }
  return target;
}

/**
 * Determines whether two detected snap-to-element hover previews represent the
 * exact same visual target so hover probes do not trigger redundant React re-renders.
 */
export function areSnapRectsEquivalent(
  a: { kind: string; rectNorm: NormalizedRect } | null,
  b: { kind: string; rectNorm: NormalizedRect } | null,
  tolerance = 0.0015
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  return (
    Math.abs(a.rectNorm.x - b.rectNorm.x) <= tolerance &&
    Math.abs(a.rectNorm.y - b.rectNorm.y) <= tolerance &&
    Math.abs(a.rectNorm.w - b.rectNorm.w) <= tolerance &&
    Math.abs(a.rectNorm.h - b.rectNorm.h) <= tolerance
  );
}

/**
 * Decides whether a PDF canvas re-render should be debounced (zoom-only change on an
 * already-painted page) vs executed immediately (first paint, rotation, crop, or source change).
 */
export function shouldDebounceZoomRerender(params: {
  prevStructuralKey: string | null;
  nextStructuralKey: string;
  hasPaintedCanvas: boolean;
}): boolean {
  const { prevStructuralKey, nextStructuralKey, hasPaintedCanvas } = params;
  return hasPaintedCanvas && prevStructuralKey !== null && prevStructuralKey === nextStructuralKey;
}

/**
 * Computes GPU translate3d pixel offsets for moving an annotation without mutating
 * layout left/top or triggering full App re-renders on every pointermove frame.
 */
export function computeDragTranslatePx(params: {
  initialRect: NormalizedRect;
  liveRect: NormalizedRect;
  pageWidthPx: number;
  pageHeightPx: number;
}): { dxPx: number; dyPx: number } {
  const { initialRect, liveRect, pageWidthPx, pageHeightPx } = params;
  return {
    dxPx: (liveRect.x - initialRect.x) * pageWidthPx,
    dyPx: (liveRect.y - initialRect.y) * pageHeightPx,
  };
}
