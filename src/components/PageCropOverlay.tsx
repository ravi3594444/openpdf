import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Layers, X } from 'lucide-react';
import type { NormalizedRect } from '../pdf/types';
import {
  computeUpdatedCropDraftRect,
  isIdentityCanvasBox,
  type CropHandleId,
} from '../pdf/pageCanvas';

interface PageCropOverlayProps {
  pageWidthPt: number;
  pageHeightPt: number;
  totalPages: number;
  onApplyCrop: (cropRect: NormalizedRect, applyToAll: boolean) => void;
  onCancel: () => void;
}

const FULL_UNIT_RECT: NormalizedRect = { x: 0, y: 0, w: 1, h: 1 };

const HANDLE_DEFS: Array<{
  id: Exclude<CropHandleId, 'move'>;
  label: string;
  cursor: string;
  posClass: string;
  sizeClass: string;
}> = [
  {
    id: 'nw',
    label: 'Crop top-left corner',
    cursor: 'cursor-nwse-resize',
    posClass: '-left-1.5 -top-1.5',
    sizeClass: 'w-3.5 h-3.5 rounded-[3px]',
  },
  {
    id: 'n',
    label: 'Crop top edge',
    cursor: 'cursor-ns-resize',
    posClass: 'left-1/2 -top-1.5 -translate-x-1/2',
    sizeClass: 'w-7 h-2.5 rounded-full',
  },
  {
    id: 'ne',
    label: 'Crop top-right corner',
    cursor: 'cursor-nesw-resize',
    posClass: '-right-1.5 -top-1.5',
    sizeClass: 'w-3.5 h-3.5 rounded-[3px]',
  },
  {
    id: 'e',
    label: 'Crop right edge',
    cursor: 'cursor-ew-resize',
    posClass: '-right-1.5 top-1/2 -translate-y-1/2',
    sizeClass: 'w-2.5 h-7 rounded-full',
  },
  {
    id: 'se',
    label: 'Crop bottom-right corner',
    cursor: 'cursor-nwse-resize',
    posClass: '-right-1.5 -bottom-1.5',
    sizeClass: 'w-3.5 h-3.5 rounded-[3px]',
  },
  {
    id: 's',
    label: 'Crop bottom edge',
    cursor: 'cursor-ns-resize',
    posClass: 'left-1/2 -bottom-1.5 -translate-x-1/2',
    sizeClass: 'w-7 h-2.5 rounded-full',
  },
  {
    id: 'sw',
    label: 'Crop bottom-left corner',
    cursor: 'cursor-nesw-resize',
    posClass: '-left-1.5 -bottom-1.5',
    sizeClass: 'w-3.5 h-3.5 rounded-[3px]',
  },
  {
    id: 'w',
    label: 'Crop left edge',
    cursor: 'cursor-ew-resize',
    posClass: '-left-1.5 top-1/2 -translate-y-1/2',
    sizeClass: 'w-2.5 h-7 rounded-full',
  },
];

export function PageCropOverlay({
  pageWidthPt,
  pageHeightPt,
  totalPages,
  onApplyCrop,
  onCancel,
}: PageCropOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [draftRect, setDraftRect] = useState<NormalizedRect>(FULL_UNIT_RECT);
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    handle: CropHandleId;
    startClientX: number;
    startClientY: number;
    initialRect: NormalizedRect;
    boxWidthPx: number;
    boxHeightPx: number;
  } | null>(null);

  // Reset draft whenever page dimensions change (after applying crop/margins/reset)
  useEffect(() => {
    setDraftRect(FULL_UNIT_RECT);
  }, [pageWidthPt, pageHeightPt]);

  const hasCropChange = !isIdentityCanvasBox(draftRect);

  const commitCrop = useCallback(
    (applyToAll: boolean) => {
      if (isIdentityCanvasBox(draftRect)) {
        onCancel();
        return;
      }
      onApplyCrop(draftRect, applyToAll);
      setDraftRect(FULL_UNIT_RECT);
    },
    [draftRect, onApplyCrop, onCancel]
  );

  // Enter applies active crop immediately
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (isInput) return;

      if (e.key === 'Enter' && hasCropChange) {
        e.preventDefault();
        commitCrop(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitCrop, hasCropChange]);

  const beginDrag = (e: React.PointerEvent, handle: CropHandleId) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    const bounds = container.getBoundingClientRect();
    dragStateRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialRect: draftRect,
      boxWidthPx: Math.max(1, bounds.width),
      boxHeightPx: Math.max(1, bounds.height),
    };
    setIsDragging(true);

    const onMove = (ev: PointerEvent) => {
      const st = dragStateRef.current;
      if (!st) return;
      const dx = (ev.clientX - st.startClientX) / st.boxWidthPx;
      const dy = (ev.clientY - st.startClientY) / st.boxHeightPx;
      setDraftRect(
        computeUpdatedCropDraftRect({
          initialRect: st.initialRect,
          handle: st.handle,
          dx,
          dy,
          pageWidthPt,
          pageHeightPt,
        })
      );
    };

    const onUp = () => {
      dragStateRef.current = null;
      setIsDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const outW = Math.max(1, Math.round(draftRect.w * pageWidthPt));
  const outH = Math.max(1, Math.round(draftRect.h * pageHeightPt));

  return (
    <div
      ref={containerRef}
      data-testid="page-crop-overlay"
      aria-label="Interactive page crop frame"
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute inset-0 z-30 select-none"
    >
      {/* 4 Dimmed Outer Crop Masks */}
      {hasCropChange && (
        <>
          <div
            aria-hidden="true"
            className="absolute left-0 right-0 top-0 bg-[#0F172A]/45 pointer-events-none"
            style={{ height: `${draftRect.y * 100}%` }}
          />
          <div
            aria-hidden="true"
            className="absolute left-0 right-0 bottom-0 bg-[#0F172A]/45 pointer-events-none"
            style={{ top: `${(draftRect.y + draftRect.h) * 100}%` }}
          />
          <div
            aria-hidden="true"
            className="absolute left-0 bg-[#0F172A]/45 pointer-events-none"
            style={{
              top: `${draftRect.y * 100}%`,
              height: `${draftRect.h * 100}%`,
              width: `${draftRect.x * 100}%`,
            }}
          />
          <div
            aria-hidden="true"
            className="absolute right-0 bg-[#0F172A]/45 pointer-events-none"
            style={{
              top: `${draftRect.y * 100}%`,
              height: `${draftRect.h * 100}%`,
              left: `${(draftRect.x + draftRect.w) * 100}%`,
            }}
          />
        </>
      )}

      {/* Active Crop Frame */}
      <div
        data-testid="crop-selection-frame"
        onPointerDown={(e) => beginDrag(e, 'move')}
        className={`absolute border-2 border-[#1D4ED8] shadow-[0_0_0_1px_rgba(255,255,255,0.85)] ${
          hasCropChange ? 'cursor-move' : 'cursor-default'
        }`}
        style={{
          left: `${draftRect.x * 100}%`,
          top: `${draftRect.y * 100}%`,
          width: `${draftRect.w * 100}%`,
          height: `${draftRect.h * 100}%`,
        }}
      >
        {/* Rule-of-thirds guides */}
        <div
          aria-hidden="true"
          className={`absolute inset-0 pointer-events-none transition-opacity ${
            isDragging || hasCropChange ? 'opacity-100' : 'opacity-35'
          }`}
        >
          <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/60 shadow-[0_0_1px_rgba(15,23,42,0.5)]" />
          <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/60 shadow-[0_0_1px_rgba(15,23,42,0.5)]" />
          <div className="absolute top-1/3 left-0 right-0 h-px bg-white/60 shadow-[0_0_1px_rgba(15,23,42,0.5)]" />
          <div className="absolute top-2/3 left-0 right-0 h-px bg-white/60 shadow-[0_0_1px_rgba(15,23,42,0.5)]" />
        </div>

        {/* Sticky Header Bar inside Crop Frame: always visible when dragging top OR bottom handles */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="sticky top-2 z-40 px-2 pt-2 flex flex-wrap items-center justify-between gap-2 pointer-events-none"
        >
          <div
            data-testid="crop-dimensions-badge"
            className="px-2 py-0.5 rounded bg-[#111827]/90 text-white font-mono text-[10.5px] tabular-nums shadow"
          >
            {outW} × {outH} pt
          </div>

          {hasCropChange && (
            <div className="pointer-events-auto flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#111827]/95 text-white shadow-xl border border-white/15 whitespace-nowrap">
              <button
                type="button"
                data-testid="apply-crop-button"
                onClick={() => commitCrop(false)}
                className="h-6 px-2.5 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold inline-flex items-center gap-1"
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>Apply Crop</span>
              </button>
              {totalPages > 1 && (
                <button
                  type="button"
                  data-testid="apply-crop-all-button"
                  onClick={() => commitCrop(true)}
                  className="h-6 px-2 rounded bg-white/12 hover:bg-white/20 text-white text-[11px] font-medium inline-flex items-center gap-1"
                >
                  <Layers className="w-3 h-3" aria-hidden="true" />
                  <span>All</span>
                </button>
              )}
              <button
                type="button"
                data-testid="cancel-crop-button"
                onClick={() => setDraftRect(FULL_UNIT_RECT)}
                aria-label="Reset crop frame"
                className="h-6 px-1.5 rounded hover:bg-white/15 text-slate-200 text-[11px] font-medium inline-flex items-center gap-0.5"
              >
                <X className="w-3 h-3" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>
          )}
        </div>

        {/* 8 Interactive Drag Handles */}
        {HANDLE_DEFS.map((h) => (
          <button
            key={h.id}
            type="button"
            data-testid={`crop-handle-${h.id}`}
            aria-label={h.label}
            onPointerDown={(e) => beginDrag(e, h.id)}
            className={`absolute ${h.posClass} ${h.sizeClass} ${h.cursor} bg-white border-2 border-[#1D4ED8] shadow-md hover:bg-[#EFF6FF] focus-visible:outline-2 focus-visible:outline-blue-600 touch-none z-40`}
          />
        ))}
      </div>
    </div>
  );
}
