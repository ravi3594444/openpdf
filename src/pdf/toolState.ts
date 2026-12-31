import type { EditorTool, NormalizedRect } from './types';
import { clamp01 } from './coordinates';

/**
 * Keeps tool colors intuitive without leaking Marker Yellow into Text/Pen/Box
 * or showing Ink Black as selected while Highlight actually paints Yellow.
 */
export function resolveColorForToolSwitch(
  prevTool: EditorTool,
  nextTool: EditorTool,
  currentColor: string
): string {
  const norm = currentColor.toUpperCase();
  if (nextTool === 'highlight' && prevTool !== 'highlight') {
    return '#FACC15';
  }
  if (prevTool === 'highlight' && nextTool !== 'highlight' && norm === '#FACC15') {
    return '#111827';
  }
  return currentColor;
}

/**
 * Computes a tight, column-safe normalized width for a single-line in-place text edit.
 * Never shrinks below originRect.w (so original ink stays covered), and never auto-expands
 * across an adjacent same-row text run (e.g. a right-aligned metric like "4.6K" or "REF: NW-2026-0842").
 */
export function computeSafeEditTextBoxWidth(params: {
  originRect: NormalizedRect;
  currentRect: NormalizedRect;
  measuredTextWidthPt: number;
  pageWidthPt: number;
  textRuns: Array<{ id?: string; rect: NormalizedRect }>;
  ignoreRunId?: string;
}): number {
  const safePageW = Math.max(1, params.pageWidthPt);
  const originRight = params.originRect.x + params.originRect.w;
  const originMidY = params.originRect.y + params.originRect.h * 0.5;

  // Find the nearest text run on the same horizontal row strictly to the right of this line
  let nearestRightNeighborX = 0.985;
  for (const run of params.textRuns) {
    if (params.ignoreRunId && run.id === params.ignoreRunId) continue;
    const r = run.rect;
    // Must sit to the right of the original text block (with tiny overlap tolerance)
    if (r.x < originRight - 0.005) continue;
    const yOverlap =
      Math.min(params.originRect.y + params.originRect.h, r.y + r.h) -
      Math.max(params.originRect.y, r.y);
    const minH = Math.max(0.004, Math.min(params.originRect.h, r.h));
    const sameRow =
      yOverlap >= minH * 0.35 ||
      Math.abs(r.y + r.h * 0.5 - originMidY) <= Math.max(params.originRect.h, r.h) * 0.6;
    if (sameRow && r.x < nearestRightNeighborX) {
      nearestRightNeighborX = r.x;
    }
  }

  const neighborGapPad = nearestRightNeighborX < 0.985 ? 0.008 : 0;
  const maxSafeW = Math.max(
    params.originRect.w,
    nearestRightNeighborX - neighborGapPad - params.currentRect.x
  );
  const desiredW = (Math.max(0, params.measuredTextWidthPt) + 8) / safePageW;
  return clamp01(Math.min(maxSafeW, Math.max(params.originRect.w, desiredW)));
}

/**
 * Computes an aspect-ratio-preserving normalized page rectangle for inserted
 * images and uploaded signatures so tall or wide graphics are never stretched.
 */
export function computeAspectFitNormalizedRect(params: {
  centerX: number;
  centerY: number;
  targetWidthRatio: number;
  maxHeightRatio: number;
  minHeightRatio?: number;
  imageAspectRatio: number;
  pageWidthPt: number;
  pageHeightPt: number;
}): NormalizedRect {
  const safePageW = Math.max(1, params.pageWidthPt);
  const safePageH = Math.max(1, params.pageHeightPt);
  const safeAspect = Number.isFinite(params.imageAspectRatio)
    ? Math.max(0.15, Math.min(8, params.imageAspectRatio))
    : 1.4;

  let w = Math.max(0.06, Math.min(0.8, params.targetWidthRatio));
  let h = (w * safePageW) / safeAspect / safePageH;

  if (h > params.maxHeightRatio) {
    h = params.maxHeightRatio;
    w = Math.min(0.8, (h * safePageH * safeAspect) / safePageW);
  }
  const minH = params.minHeightRatio ?? 0.03;
  if (h < minH) {
    h = minH;
  }

  return {
    x: clamp01(Math.min(Math.max(0, params.centerX - w / 2), 1 - w)),
    y: clamp01(Math.min(Math.max(0, params.centerY - h / 2), 1 - h)),
    w: clamp01(w),
    h: clamp01(h),
  };
}

export interface ActiveToolHudMeta {
  label: string;
  hint: string;
  isEditingMode: boolean;
  tone: 'neutral' | 'blue' | 'danger';
}

/**
 * Provides clear, honest mode status + next-action guidance for every editor tool
 * so users always know which mode they are in and how to finish or exit.
 */
export function getActiveToolHudMeta(
  tool: EditorTool,
  opts?: {
    hasTextRuns?: boolean;
    isBlankPage?: boolean;
    hasActiveSignature?: boolean;
    hasPendingImage?: boolean;
  }
): ActiveToolHudMeta {
  switch (tool) {
    case 'select':
      return {
        label: 'Select',
        hint: 'Double-click any text to edit · Drag items to move',
        isEditingMode: false,
        tone: 'neutral',
      };
    case 'edit-text':
      if (opts?.hasTextRuns === false && !opts?.isBlankPage) {
        return {
          label: 'Edit Text',
          hint: 'Scan this image first to edit text in place',
          isEditingMode: true,
          tone: 'blue',
        };
      }
      return {
        label: 'Edit Text',
        hint: 'Click any text to type · Arrow keys & Tab flow across lines',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'text':
      return {
        label: 'Add Text',
        hint: 'Click anywhere on the page to place a text box',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'sign':
      return {
        label: 'Sign',
        hint: opts?.hasActiveSignature
          ? 'Click anywhere on the page to stamp your signature'
          : 'Create or pick a signature to stamp',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'form':
      return {
        label: 'Fill',
        hint: 'Click anywhere on the page to stamp',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'redact':
      return {
        label: 'Redact',
        hint: 'Drag over sensitive areas · Permanently burned on export',
        isEditingMode: true,
        tone: 'danger',
      };
    case 'highlight':
      return {
        label: 'Highlight',
        hint: 'Drag across text to highlight',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'draw':
      return {
        label: 'Draw',
        hint: 'Drag freely to sketch or mark up',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'rect':
      return {
        label: 'Box',
        hint: 'Drag to draw a callout rectangle',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'whiteout':
      return {
        label: 'Whiteout',
        hint: 'Drag over any area · Auto-matches background color',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'magic-erase':
      return {
        label: 'Magic Erase',
        hint: 'Click any icon/badge to snap & remove, or drag over any area',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'move-region':
      return {
        label: 'Move Region',
        hint: 'Click any icon, badge, or card to snap & lift, or drag · Auto-heals background',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'crop':
      return {
        label: 'Crop & Margins',
        hint: 'Drag handles or adjust margins',
        isEditingMode: true,
        tone: 'blue',
      };
    case 'image':
      return {
        label: 'Image',
        hint: opts?.hasPendingImage
          ? 'Click anywhere on the page to place your image'
          : 'Choose a PNG or JPG image to insert',
        isEditingMode: true,
        tone: 'blue',
      };
  }
}
