import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Copy,
  Eye,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  AcroFormFieldItem,
  EditorTool,
  ExtractedTextRun,
  FormStampType,
  NormalizedPoint,
  NormalizedRect,
  PdfAnnotation,
  PdfPageItem,
  SavedSignature,
  SearchMatch,
} from '../pdf/types';
import {
  clamp01,
  computeInkBounds,
  normalizeRectFromDrag,
} from '../pdf/coordinates';
import {
  getEffectivePageDimensions,
  mapSourceRectToCanvasBox,
  serializeCanvasBoxKey,
} from '../pdf/pageCanvas';
import { PageCropOverlay } from './PageCropOverlay';
import {
  cancelCanvasRender,
  renderPageToCanvas,
  sampleCanvasRegionColors,
} from '../pdf/pdfRenderer';
import { formatTodayStamp } from '../pdf/privacyVault';
import {
  computeAspectFitNormalizedRect,
  computeSafeEditTextBoxWidth,
} from '../pdf/toolState';
import {
  computeResizedNormalizedRect,
  isTextRunOccludedByAnnotations,
  orderAnnotationsForTwoPassExport,
  rotateNormalizedRectClockwise,
} from '../pdf/moveRegion';
import {
  computeAutoExpandedTextRect,
  computeSnapPosition,
  wrapAnnotationTextLines,
  type SnapGuide,
} from '../pdf/textLayout';
import { groupAllEditableRunsIntoParagraphs } from '../pdf/paragraphGrouping';
import { renderNativeEditTextsToCanvas } from '../pdf/canvasEditOverlay';
import {
  analyzeCanvasTextRunForEdit,
  compositeSeamlessOcrEditPatch,
} from '../ai/canvasTypography';
import {
  computeExpandedUiContainerRect,
  detectElementBoundsAtPoint,
  type SnappedElementResult,
} from '../ai/screenshotElementEngine';
import {
  getActiveMatcherFontCatalog,
  preloadPredictedFontsForText,
} from '../ai/canvasFontMatcher';
import { EVERYDAY_FONT_INDEX, ensureFontsLoadedOnDemand } from '../ai/everydayFontIndex';
import { runLocalGlyphBackdropHealOnCanvas } from '../ai/localAiClient';
import { getOrBuildPageStyleProfile } from '../ai/pageStyleGraph';
import {
  computeAlignedOcrEditRect,
  type ScreenshotTextAlign,
} from '../ai/screenshotEditEngine';
import {
  areSnapRectsEquivalent,
  computeDragTranslatePx,
  shouldDebounceZoomRerender,
} from '../pdf/smoothInteraction';
import {
  computeCaretIndexFromClick,
  computeCaretXNormFromIndex,
  computeColumnReflowPlan,
  findNextEditableBlockTarget,
  getCaretVisualLineEdge,
  type EditableFlowBlock,
} from '../pdf/notepadFlowEngine';
import type { ToolStyleState } from './ToolRibbon';

export interface PdfPageSheetProps {
  page: PdfPageItem;
  pageNumber: number;
  totalPages: number;
  isActivePage: boolean;
  shouldRenderCanvas: boolean;
  sourceBytes?: Uint8Array;
  zoom: number;
  activeTool: EditorTool;
  activeFormStamp: FormStampType;
  styleState: ToolStyleState;
  annotations: PdfAnnotation[];
  textRuns: ExtractedTextRun[];
  searchMatchesOnPage: SearchMatch[];
  selectedAnnotationId: string | null;
  onActivatePage: (pageId: string) => void;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (ann: PdfAnnotation) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>, commitHistory?: boolean) => void;
  onApplyAnnotationBatch?: (
    mutation: {
      add?: PdfAnnotation[];
      update?: Array<{ id: string; patch: Partial<PdfAnnotation> }>;
      removeIds?: string[];
    },
    commitHistory?: boolean
  ) => void;
  onDuplicateAnnotation: (id: string) => void;
  onDeleteAnnotation: (id: string) => void;
  activeSignature: SavedSignature | null;
  onRequireSignature: () => void;
  pendingImageDataUrl: string | null;
  pendingImageAspectRatio?: number;
  onConsumePendingImage: () => void;
  onEditTextNeedsOcr?: () => void;
  formFields: AcroFormFieldItem[];
  formValues: Record<string, string | boolean>;
  onChangeFormValue: (name: string, value: string | boolean) => void;
  registerSheetElement: (pageId: string, el: HTMLDivElement | null) => void;
  registerPageCanvas: (pageId: string, canvas: HTMLCanvasElement | null) => void;
  whiteoutFillMode?: 'auto' | string;
  groupParagraphs?: boolean;
  comparingOriginalAnnotationId?: string | null;
  onSetComparingOriginalAnnotationId?: (id: string | null) => void;
  onMagicEraseRegion: (
    pageId: string,
    rect: NormalizedRect,
    canvas: HTMLCanvasElement | null,
    nativeEditCanvas: HTMLCanvasElement | null
  ) => void;
  onMoveRegion: (
    pageId: string,
    rect: NormalizedRect,
    canvas: HTMLCanvasElement | null,
    nativeEditCanvas: HTMLCanvasElement | null,
    snapOptions?: {
      transparentExterior?: boolean;
      outerBgRgb?: [number, number, number];
    }
  ) => void;
  onApplyCrop?: (pageId: string, cropRect: NormalizedRect, applyToAll: boolean) => void;
  onCancelCrop?: () => void;
  magicEraseBusyRect: NormalizedRect | null;
}

type DragAction =
  | { type: 'create-box'; start: NormalizedPoint; current: NormalizedPoint }
  | { type: 'create-ink'; points: NormalizedPoint[] }
  | {
      type: 'move';
      annId: string;
      startPointer: NormalizedPoint;
      initialRect: NormalizedRect;
      initialPoints?: NormalizedPoint[];
      hasCaptured?: boolean;
    }
  | {
      type: 'resize';
      annId: string;
      startPointer: NormalizedPoint;
      initialRect: NormalizedRect;
    };

interface LiveDragOverride {
  annId: string;
  mode: 'move' | 'resize';
  rect: NormalizedRect;
  points?: NormalizedPoint[];
  dxNorm: number;
  dyNorm: number;
}

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;
function measureTextWidthPt(
  text: string,
  fontSizePt: number,
  fontWeight: number | string,
  fontStyle: string,
  fontFamilyCss: string,
  scaleX: number,
  letterSpacingEm: number
): number {
  if (typeof document !== 'undefined') {
    if (!sharedMeasureCtx) {
      const c = document.createElement('canvas');
      sharedMeasureCtx = c.getContext('2d');
    }
    if (sharedMeasureCtx) {
      sharedMeasureCtx.font = `${fontStyle} ${fontWeight} ${fontSizePt}px ${fontFamilyCss}`;
      const baseW = sharedMeasureCtx.measureText(text).width;
      const trackPx = Math.max(0, text.length - 1) * fontSizePt * Math.max(0, letterSpacingEm);
      return (baseW + trackPx) * scaleX;
    }
  }
  return text.length * fontSizePt * scaleX * 0.52;
}

const QUICK_COLORS = ['#111827', '#1D4ED8', '#DC2626', '#15803D', '#FFFFFF'];

export const PdfPageSheet = memo(function PdfPageSheet({
  page,
  pageNumber,
  totalPages,
  isActivePage,
  shouldRenderCanvas,
  sourceBytes,
  zoom,
  activeTool,
  activeFormStamp,
  styleState,
  annotations,
  textRuns,
  searchMatchesOnPage,
  selectedAnnotationId,
  onActivatePage,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onApplyAnnotationBatch,
  onDuplicateAnnotation,
  onDeleteAnnotation,
  activeSignature,
  onRequireSignature,
  pendingImageDataUrl,
  pendingImageAspectRatio,
  onConsumePendingImage,
  onEditTextNeedsOcr,
  formFields,
  formValues,
  onChangeFormValue,
  registerSheetElement,
  registerPageCanvas,
  whiteoutFillMode = 'auto',
  groupParagraphs = true,
  comparingOriginalAnnotationId = null,
  onSetComparingOriginalAnnotationId,
  onMagicEraseRegion,
  onMoveRegion,
  onApplyCrop,
  onCancelCrop,
  magicEraseBusyRect,
}: PdfPageSheetProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const editOverlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    registerPageCanvas(page.id, canvasRef.current);
    return () => registerPageCanvas(page.id, null);
  }, [page.id, registerPageCanvas]);

  const canvasBoxKey = serializeCanvasBoxKey(page.canvasBox);
  const displayDims = getEffectivePageDimensions(page);
  const expectedWidth = Math.max(1, Math.round(displayDims.width * zoom));
  const expectedHeight = Math.max(1, Math.round(displayDims.height * zoom));

  const currentRenderKey = `${page.sourceId}:${page.sourcePageIndex}:${page.rotation}:${canvasBoxKey}`;
  const sizeKey = `${currentRenderKey}@${zoom}`;
  const [renderedCssSize, setRenderedCssSize] = useState<{
    key: string;
    width: number;
    height: number;
  } | null>(null);
  // Derive pageSizePx synchronously so zoom changes resize the sheet and GPU-scaled canvas in 0 extra frames
  const pageSizePx = useMemo(
    () =>
      renderedCssSize && renderedCssSize.key === sizeKey
        ? { width: renderedCssSize.width, height: renderedCssSize.height }
        : { width: expectedWidth, height: expectedHeight },
    [expectedHeight, expectedWidth, renderedCssSize, sizeKey]
  );

  const [renderedKey, setRenderedKey] = useState<string | null>(null);
  const canvasRendered = shouldRenderCanvas && renderedKey === currentRenderKey;
  const [backdropRevision, setBackdropRevision] = useState(0);
  const [dragAction, setDragAction] = useState<DragAction | null>(null);
  const [liveDragOverride, setLiveDragOverride] = useState<LiveDragOverride | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [snapHoverElement, setSnapHoverElement] = useState<SnappedElementResult | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [localDraft, setLocalDraft] = useState<{
    id: string;
    text: string;
    rect: NormalizedRect;
  } | null>(null);
  const localDraftRef = useRef<{
    id: string;
    text: string;
    rect: NormalizedRect;
  } | null>(null);
  const draftFlushTimerRef = useRef<number | null>(null);
  const pendingCaretRef = useRef<{ id: string; index: number } | null>(null);
  const activeTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const historyCommittedForEditRef = useRef<string | null>(null);
  const annotationsRef = useRef<PdfAnnotation[]>(annotations);
  const recompositeSeqRef = useRef<Map<string, number>>(new Map());
  const nativeImagePxPerPtRef = useRef<number | undefined>(undefined);
  const prevStructuralKeyRef = useRef<string | null>(null);
  const overlayRectRef = useRef<DOMRect | null>(null);
  const dragActionRef = useRef<DragAction | null>(null);
  const liveDragOverrideRef = useRef<LiveDragOverride | null>(null);
  const inkPointsRef = useRef<NormalizedPoint[]>([]);
  const pendingMoveRef = useRef<{
    clientX: number;
    clientY: number;
    shiftKey: boolean;
    altKey: boolean;
    pointerId: number;
  } | null>(null);
  const moveRafIdRef = useRef<number | null>(null);
  const cachedCanvasRgbaRef = useRef<{
    key: string;
    width: number;
    height: number;
    data: Uint8ClampedArray;
  } | null>(null);
  const lastSnapProbeAtRef = useRef<number>(0);
  annotationsRef.current = annotations;

  const cancelPendingMoveRaf = () => {
    if (moveRafIdRef.current !== null) {
      window.cancelAnimationFrame(moveRafIdRef.current);
      moveRafIdRef.current = null;
    }
    pendingMoveRef.current = null;
  };

  const resetInteractionState = () => {
    cancelPendingMoveRaf();
    dragActionRef.current = null;
    liveDragOverrideRef.current = null;
    overlayRectRef.current = null;
    inkPointsRef.current = [];
    setDragAction(null);
    setLiveDragOverride(null);
    setSnapGuides([]);
  };

  useEffect(() => {
    return () => {
      cancelPendingMoveRaf();
    };
  }, []);

  const getCachedBaseCanvasRgba = () => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width < 24 || canvas.height < 24) return null;
    const key = `${canvas.dataset.renderedKey ?? ''}:${canvas.width}x${canvas.height}`;
    const existing = cachedCanvasRgbaRef.current;
    if (existing && existing.key === key) {
      return existing;
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    try {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const next = { key, width: canvas.width, height: canvas.height, data: img.data };
      cachedCanvasRgbaRef.current = next;
      return next;
    } catch {
      return null;
    }
  };

  // Filter occluded runs BEFORE paragraph grouping so redacting/whiting-out a middle line never merges it!
  const editableRuns = useMemo(() => {
    const visible = textRuns.filter((run) => !isTextRunOccludedByAnnotations(run.rect, annotations));
    if (!groupParagraphs) return visible;
    return groupAllEditableRunsIntoParagraphs(visible, displayDims.width, displayDims.height);
  }, [annotations, displayDims.height, displayDims.width, groupParagraphs, textRuns]);

  const computeParagraphRequiredHeight = (
    ann: PdfAnnotation,
    text: string,
    targetWidthNorm: number,
    minFloorH: number
  ): number => {
    const fontSizePt = Math.max(4, Math.min(144, ann.fontSize ?? 12));
    const lineHeightRatio =
      ann.ocrInkGeometry?.lineHeightRatio ?? ann.nativeTextGeometry?.lineHeightRatio ?? 1.2;
    const textOffsetXPt = ann.isOcrEdit && ann.ocrInkGeometry
      ? Math.max(1, ann.ocrInkGeometry.inkOffsetXFrac * (ann.originRect?.w ?? ann.rect.w) * displayDims.width)
      : (ann.nativeTextGeometry?.textOffsetXPt ?? 1);
    const baselineOffsetPt =
      ann.isOcrEdit && ann.ocrInkGeometry
        ? Math.max(
            fontSizePt * 0.75,
            ann.ocrInkGeometry.baselineYFrac * (ann.originRect?.h ?? ann.rect.h) * displayDims.height
          )
        : (ann.nativeTextGeometry?.baselineOffsetPt ?? fontSizePt * 0.85);
    const scaleX =
      ann.fontScaleX && Math.abs(ann.fontScaleX - 1) >= 0.01 ? ann.fontScaleX : 1;
    const fontWeight = ann.fontWeightNumeric ?? (ann.fontWeight === 'bold' ? 700 : 400);
    const fontStyle = ann.fontStyle ?? 'normal';
    const fontCss =
      ann.matchedFontCss ||
      (ann.fontFamily === 'serif'
        ? 'Georgia, serif'
        : ann.fontFamily === 'mono'
          ? 'var(--font-mono)'
          : 'var(--font-sans)');
    const maxLineW = Math.max(
      24,
      (targetWidthNorm * displayDims.width - textOffsetXPt * 2) / scaleX
    );
    const wrapped = wrapAnnotationTextLines(text, maxLineW, (seg) =>
      measureTextWidthPt(seg, fontSizePt, fontWeight, fontStyle, fontCss, 1, ann.letterSpacingEm ?? 0)
    );
    const lineCount = Math.max(1, wrapped.length);
    const contentHeightPt =
      baselineOffsetPt + (lineCount - 1) * fontSizePt * lineHeightRatio + fontSizePt * 0.36 + 2;
    return Math.max(minFloorH, contentHeightPt / Math.max(1, displayDims.height));
  };

  // If selection is cleared externally (clicking gray backdrop, switching tool, Escape),
  // immediately commit and close any open inline text editor on this page.
  useEffect(() => {
    if (editingTextId && selectedAnnotationId !== editingTextId) {
      const latest = annotationsRef.current.find((a) => a.id === editingTextId);
      if (latest) {
        if (
          latest.kind === 'text' &&
          (latest.text ?? '').trim() === '' &&
          !latest.backgroundColor
        ) {
          onDeleteAnnotation(latest.id);
        } else {
          updateAnnotationWithOcrRecomposite(latest, { text: latest.text ?? '' }, true, true);
        }
      }
      setEditingTextId(null);
    }
  }, [editingTextId, selectedAnnotationId]);

  // Auto-recomposite any OCR edit whose renderedPatchDataUrl was invalidated by InspectorPanel controls
  // (Match Polish tracking/stroke/baseline sliders, top-3 font buttons, alignment, size, or color).
  useEffect(() => {
    const pending = annotations.filter(
      (a) =>
        a.kind === 'edit-text' &&
        a.isOcrEdit &&
        a.backdropDataUrl &&
        !a.renderedPatchDataUrl &&
        editingTextId !== a.id
    );
    if (pending.length === 0) return;
    const pageStyleProfile = getOrBuildPageStyleProfile({
      canvas: canvasRef.current,
      runs: textRuns,
    });
    for (const ann of pending) {
      const nextSeq = (recompositeSeqRef.current.get(ann.id) ?? 0) + 1;
      recompositeSeqRef.current.set(ann.id, nextSeq);
      void compositeSeamlessOcrEditPatch({
        ann,
        pageWidthPt: displayDims.width,
        pageHeightPt: displayDims.height,
        preserveUnchangedPrefix: true,
        pageGlyphAtlas: pageStyleProfile?.glyphAtlas,
      }).then((patchUrl) => {
        if (patchUrl && recompositeSeqRef.current.get(ann.id) === nextSeq) {
          onUpdateAnnotation(ann.id, { renderedPatchDataUrl: patchUrl }, false);
        }
      });
    }
  }, [annotations, displayDims.height, displayDims.width, editingTextId, onUpdateAnnotation, textRuns]);

  // Clear any in-progress marquee/drag/snap hover when switching active tools so overlays never freeze stuck on screen.
  useEffect(() => {
    resetInteractionState();
    setSnapHoverElement(null);
  }, [activeTool]);

  useEffect(() => {
    let cancelled = false;
    let debounceTimer: number | null = null;
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!shouldRenderCanvas) {
      cancelCanvasRender(canvas);
      delete canvas.dataset.renderedKey;
      prevStructuralKeyRef.current = null;
      // Release backing-store GPU/RAM pixels for far-offscreen sheets while keeping exact CSS height
      if (canvas.width > 0 || canvas.height > 0) {
        canvas.width = 0;
        canvas.height = 0;
      }
      setRenderedKey(null);
      return;
    }

    const hasPaintedCanvas = canvas.width > 0 && canvas.height > 0 && canvas.dataset.renderedKey === currentRenderKey;
    const debounceZoom = shouldDebounceZoomRerender({
      prevStructuralKey: prevStructuralKeyRef.current,
      nextStructuralKey: currentRenderKey,
      hasPaintedCanvas,
    });
    prevStructuralKeyRef.current = currentRenderKey;

    if (!debounceZoom && canvas.dataset.renderedKey !== currentRenderKey) {
      delete canvas.dataset.renderedKey;
    }

    const executeRender = () => {
      if (cancelled) return;
      void renderPageToCanvas({
        pageItem: page,
        sourceBytes,
        scale: zoom,
        canvas,
      })
        .then((dims) => {
          if (!cancelled) {
            nativeImagePxPerPtRef.current = dims.nativeImagePxPerPt;
            if (dims.nativeImagePxPerPt != null) {
              canvas.dataset.nativePxPerPt = String(dims.nativeImagePxPerPt);
            } else {
              delete canvas.dataset.nativePxPerPt;
            }
            canvas.dataset.renderedKey = currentRenderKey;
            setRenderedCssSize((prev) =>
              prev && prev.key === sizeKey && prev.width === dims.cssWidth && prev.height === dims.cssHeight
                ? prev
                : { key: sizeKey, width: dims.cssWidth, height: dims.cssHeight }
            );
            setRenderedKey(currentRenderKey);
          }
        })
        .catch(() => {});
    };

    if (debounceZoom) {
      // Keep the already-painted HiDPI bitmap visible and GPU-scaled while zooming rapidly,
      // then atomically swap in the crisp double-buffered raster once zoom settles.
      debounceTimer = window.setTimeout(executeRender, 130);
    } else {
      executeRender();
    }

    return () => {
      cancelled = true;
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      cancelCanvasRender(canvas);
    };
  }, [
    currentRenderKey,
    sizeKey,
    page.id,
    page.sourceId,
    page.sourcePageIndex,
    page.rotation,
    canvasBoxKey,
    sourceBytes,
    zoom,
    shouldRenderCanvas,
  ]);

  // Only pass live drag overrides into the native PDF Canvas2D overlay when the dragged item
  // is itself a native PDF edit-text (keeps dragging images/text/OCR/move-regions 100% zero-canvas-work).
  const effectiveNativeEditAnnotations = useMemo(() => {
    if (!liveDragOverride) return annotations;
    const target = annotations.find((a) => a.id === liveDragOverride.annId);
    if (!target || target.kind !== 'edit-text' || target.isOcrEdit) {
      return annotations;
    }
    return annotations.map((a) =>
      a.id === liveDragOverride.annId ? { ...a, rect: liveDragOverride.rect } : a
    );
  }, [annotations, liveDragOverride]);

  // Synchronously paint all committed native PDF `edit-text` annotations onto the matched-DPR
  // Canvas2D overlay so edited lines share the EXACT same grayscale anti-aliasing & baseline
  // pipeline as pdf.js (eliminating Windows ClearType subpixel fringing & vertical/size shift).
  useEffect(() => {
    const overlayCanvas = editOverlayCanvasRef.current;
    if (!overlayCanvas) return;
    if (!shouldRenderCanvas) {
      if (overlayCanvas.width > 0 || overlayCanvas.height > 0) {
        overlayCanvas.width = 0;
        overlayCanvas.height = 0;
      }
      return;
    }
    renderNativeEditTextsToCanvas({
      overlayCanvas,
      sourcePdfCanvas: canvasRef.current,
      cssWidth: pageSizePx.width,
      cssHeight: pageSizePx.height,
      zoom,
      annotations: effectiveNativeEditAnnotations,
      editingTextId,
      onBackdropLoaded: () => setBackdropRevision((v) => v + 1),
    });
  }, [
    effectiveNativeEditAnnotations,
    editingTextId,
    zoom,
    pageSizePx.width,
    pageSizePx.height,
    canvasRendered,
    shouldRenderCanvas,
    backdropRevision,
  ]);

  const getNormalizedPointer = (
    clientX: number,
    clientY: number,
    useCachedRect = false
  ): NormalizedPoint => {
    const rect =
      (useCachedRect && overlayRectRef.current) ||
      overlayRef.current?.getBoundingClientRect() ||
      null;
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clamp01((clientX - rect.left) / Math.max(1, rect.width)),
      y: clamp01((clientY - rect.top) / Math.max(1, rect.height)),
    };
  };

  // Apply exact clicked or arrow-navigated caret offset on frame 1 when entering inline edit
  useEffect(() => {
    if (!editingTextId) {
      historyCommittedForEditRef.current = null;
      return;
    }
    const el = activeTextareaRef.current;
    if (!el) return;
    const pending = pendingCaretRef.current;
    if (pending && pending.id === editingTextId) {
      pendingCaretRef.current = null;
      const clamped = Math.max(0, Math.min(el.value.length, pending.index));
      el.focus();
      try {
        el.setSelectionRange(clamped, clamped);
      } catch {
        // Ignore non-selectable input edge cases
      }
    }
  }, [editingTextId]);

  useEffect(() => {
    return () => {
      if (draftFlushTimerRef.current !== null) {
        window.clearTimeout(draftFlushTimerRef.current);
        draftFlushTimerRef.current = null;
      }
    };
  }, []);

  const buildReflowPromotedAnnotation = (
    run: ExtractedTextRun,
    targetY: number,
    reflowedByAnnotationId: string
  ): PdfAnnotation => {
    const isOcrRun = run.id.startsWith('ocr-run-');
    const pageStyleProfile = isOcrRun
      ? getOrBuildPageStyleProfile({ canvas: canvasRef.current, runs: textRuns })
      : undefined;
    const matched = analyzeCanvasTextRunForEdit({
      canvas: canvasRef.current,
      run,
      allRuns: textRuns,
      pageWidthPt: displayDims.width,
      pageHeightPt: displayDims.height,
      nativeImagePxPerPt: nativeImagePxPerPtRef.current,
      pageStyleProfile,
    });
    return {
      id: `ann-reflow-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      pageId: page.id,
      kind: 'edit-text',
      rect: { ...matched.rect, y: targetY },
      text: run.text,
      originalText: run.text,
      fontSize: matched.fontSize,
      fontFamily: matched.fontFamily,
      fontWeight: matched.fontWeight,
      fontWeightNumeric: matched.fontWeightNumeric,
      fontStyle: matched.fontStyle,
      letterSpacingEm: matched.letterSpacingEm,
      fontScaleX: matched.fontScaleX,
      matchedFontCss: matched.matchedFontCss,
      matchedFontLabel: matched.matchedFontLabel,
      matchedFontConfidence: matched.matchedFontConfidence,
      matchedFontAlternatives: matched.matchedFontAlternatives,
      color: matched.color,
      originalColor: matched.color,
      backgroundColor: matched.backgroundColor,
      backdropDataUrl: matched.backdropDataUrl,
      isOcrEdit: matched.isOcrEdit,
      textAlign: matched.textAlign,
      enclosingContainerNorm: matched.enclosingContainerNorm,
      needsMiganBackdrop: matched.needsMiganBackdrop,
      originRect: matched.originRect,
      reflowedByAnnotationId,
      sourceCropDataUrl: matched.sourceCropDataUrl,
      deblendedSourceDataUrl: matched.deblendedSourceDataUrl,
      ocrInkGeometry: matched.ocrInkGeometry,
      nativeTextGeometry: matched.nativeTextGeometry,
    };
  };

  const flushLocalDraftNow = (opts?: {
    commitHistory?: boolean;
    recompositeOcr?: boolean;
    clearDraft?: boolean;
  }) => {
    if (draftFlushTimerRef.current !== null) {
      window.clearTimeout(draftFlushTimerRef.current);
      draftFlushTimerRef.current = null;
    }
    const draft = localDraftRef.current;
    if (!draft) return;

    const latest = annotationsRef.current.find((a) => a.id === draft.id);
    if (opts?.clearDraft) {
      localDraftRef.current = null;
      setLocalDraft(null);
    }
    if (!latest) return;

    const textChanged = (latest.text ?? '') !== draft.text;
    const rectChanged =
      Math.abs(draft.rect.x - latest.rect.x) > 0.001 ||
      Math.abs(draft.rect.y - latest.rect.y) > 0.001 ||
      Math.abs(draft.rect.w - latest.rect.w) > 0.002 ||
      Math.abs(draft.rect.h - latest.rect.h) > 0.002;

    const shouldCommitHistory =
      Boolean(opts?.commitHistory) && historyCommittedForEditRef.current !== draft.id;
    if (shouldCommitHistory && (textChanged || rectChanged)) {
      historyCommittedForEditRef.current = draft.id;
    }

    // Level 2 Smart Same-Column Paragraph Reflow:
    // Smoothly push plain body siblings downward when a paragraph grows taller,
    // and reversibly pull them back when lines are deleted (stopping at tables & footers).
    let reflowUpdates: Array<{ id: string; patch: Partial<PdfAnnotation> }> = [];
    let reflowAdds: PdfAnnotation[] = [];
    let reflowRemoveIds: string[] = [];

    if (
      latest.kind === 'edit-text' &&
      !latest.isOcrEdit &&
      latest.originRect &&
      onApplyAnnotationBatch &&
      (rectChanged || textChanged)
    ) {
      const reflowPlan = computeColumnReflowPlan({
        sourceId: latest.id,
        sourceOriginRect: latest.originRect,
        sourceNextRect: draft.rect,
        pageAnnotations: annotationsRef.current,
        pageTextRuns: editableRuns,
      });
      reflowUpdates = reflowPlan.updates;
      reflowRemoveIds = reflowPlan.removeIds;
      if (reflowPlan.promoteRuns.length > 0) {
        reflowAdds = reflowPlan.promoteRuns.map((entry) =>
          buildReflowPromotedAnnotation(
            entry.run,
            entry.targetY,
            entry.reflowedByAnnotationId
          )
        );
      }
    }

    const patch: Partial<PdfAnnotation> = rectChanged
      ? { text: draft.text, rect: draft.rect }
      : { text: draft.text };

    if (
      onApplyAnnotationBatch &&
      (reflowUpdates.length > 0 || reflowAdds.length > 0 || reflowRemoveIds.length > 0)
    ) {
      onApplyAnnotationBatch(
        {
          update: [{ id: draft.id, patch }, ...reflowUpdates],
          add: reflowAdds,
          removeIds: reflowRemoveIds,
        },
        shouldCommitHistory
      );
      if (opts?.recompositeOcr && latest.isOcrEdit) {
        updateAnnotationWithOcrRecomposite(
          { ...latest, ...patch },
          { text: draft.text },
          false,
          true
        );
      }
    } else if (textChanged || rectChanged || opts?.recompositeOcr) {
      if (opts?.recompositeOcr) {
        updateAnnotationWithOcrRecomposite(latest, patch, shouldCommitHistory, true);
      } else {
        onUpdateAnnotation(draft.id, patch, shouldCommitHistory);
      }
    }
  };

  const scheduleDraftFlush = (delayMs = 160) => {
    if (draftFlushTimerRef.current !== null) {
      window.clearTimeout(draftFlushTimerRef.current);
    }
    draftFlushTimerRef.current = window.setTimeout(() => {
      draftFlushTimerRef.current = null;
      flushLocalDraftNow({ commitHistory: false, recompositeOcr: false, clearDraft: false });
    }, delayMs);
  };

  const commitAndCloseInlineEdit = (clearSelection = true) => {
    if (editingTextId) {
      const activeId = editingTextId;
      const draft = localDraftRef.current?.id === activeId ? localDraftRef.current : null;
      const latest = annotationsRef.current.find((a) => a.id === activeId);
      const finalText = draft ? draft.text : (latest?.text ?? '');
      if (latest) {
        if (latest.kind === 'text' && finalText.trim() === '' && !latest.backgroundColor) {
          if (draftFlushTimerRef.current !== null) {
            window.clearTimeout(draftFlushTimerRef.current);
            draftFlushTimerRef.current = null;
          }
          localDraftRef.current = null;
          setLocalDraft(null);
          onDeleteAnnotation(latest.id);
        } else if (draft) {
          flushLocalDraftNow({
            commitHistory: true,
            recompositeOcr: true,
            clearDraft: true,
          });
        } else {
          updateAnnotationWithOcrRecomposite(latest, { text: finalText }, true, true);
        }
      } else {
        localDraftRef.current = null;
        setLocalDraft(null);
      }
      setEditingTextId(null);
    }
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLTextAreaElement
    ) {
      document.activeElement.blur();
    }
    if (clearSelection) {
      onSelectAnnotation(null);
    }
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    onActivatePage(page.id);
    if (activeTool === 'crop') return;

    const pt = getNormalizedPointer(e.clientX, e.clientY);

    // Clicking anywhere on empty page space in Select OR Edit Text mode immediately
    // saves any active text edit and dismisses the blue edit ring & floating toolbar!
    if (activeTool === 'select' || activeTool === 'edit-text') {
      const hadActiveEditOrSelection = Boolean(editingTextId || selectedAnnotationId);
      commitAndCloseInlineEdit(true);
      if (
        activeTool === 'edit-text' &&
        !hadActiveEditOrSelection &&
        textRuns.length === 0 &&
        page.sourcePageIndex !== -1
      ) {
        onEditTextNeedsOcr?.();
      }
      return;
    }

    // If user starts drawing/stamping with another tool while an inline editor was open, save it first
    if (editingTextId) {
      commitAndCloseInlineEdit(false);
    }

    if (activeTool === 'text') {
      // Prevent browser mousedown focus-steal from immediately blurring the newly mounted textarea
      e.preventDefault();
      const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const boxW = Math.min(0.38, Math.max(0.2, 1 - pt.x));
      const boxH = 0.044;
      onAddAnnotation({
        id,
        pageId: page.id,
        kind: 'text',
        rect: {
          x: Math.min(pt.x, 1 - boxW),
          y: Math.min(pt.y, 1 - boxH),
          w: boxW,
          h: boxH,
        },
        text: 'New text',
        fontSize: styleState.fontSize,
        fontFamily: 'sans',
        fontWeight: 'normal',
        color: styleState.color,
      });
      onSelectAnnotation(id);
      setEditingTextId(id);
      return;
    }

    if (activeTool === 'form') {
      const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (activeFormStamp === 'date') {
        const boxW = 0.17;
        const boxH = 0.032;
        onAddAnnotation({
          id,
          pageId: page.id,
          kind: 'text',
          rect: {
            x: clamp01(Math.min(pt.x - boxW * 0.25, 1 - boxW)),
            y: clamp01(Math.min(pt.y - boxH * 0.5, 1 - boxH)),
            w: boxW,
            h: boxH,
          },
          text: formatTodayStamp(),
          fontSize: 11,
          fontFamily: 'sans',
          fontWeight: 'normal',
          color: styleState.color,
        });
      } else {
        const sizeW = 0.032;
        const sizeH = (sizeW * pageSizePx.width) / Math.max(1, pageSizePx.height);
        onAddAnnotation({
          id,
          pageId: page.id,
          kind: activeFormStamp,
          rect: {
            x: clamp01(Math.min(pt.x - sizeW * 0.5, 1 - sizeW)),
            y: clamp01(Math.min(pt.y - sizeH * 0.5, 1 - sizeH)),
            w: sizeW,
            h: sizeH,
          },
          color: styleState.color === '#FACC15' ? '#111827' : styleState.color,
        });
      }
      onSelectAnnotation(id);
      return;
    }

    if (activeTool === 'sign') {
      if (!activeSignature) {
        onRequireSignature();
        return;
      }
      const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const sigRect = computeAspectFitNormalizedRect({
        centerX: pt.x,
        centerY: pt.y,
        targetWidthRatio: 0.24,
        maxHeightRatio: 0.22,
        minHeightRatio: 0.04,
        imageAspectRatio: activeSignature.aspectRatio,
        pageWidthPt: displayDims.width,
        pageHeightPt: displayDims.height,
      });
      onAddAnnotation({
        id,
        pageId: page.id,
        kind: 'signature',
        rect: sigRect,
        color: '#111827',
        imageDataUrl: activeSignature.dataUrl,
      });
      onSelectAnnotation(id);
      return;
    }

    if (activeTool === 'image' && pendingImageDataUrl) {
      const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const imgRect = computeAspectFitNormalizedRect({
        centerX: pt.x,
        centerY: pt.y,
        targetWidthRatio: 0.3,
        maxHeightRatio: 0.38,
        minHeightRatio: 0.06,
        imageAspectRatio: pendingImageAspectRatio ?? 1.4,
        pageWidthPt: displayDims.width,
        pageHeightPt: displayDims.height,
      });
      onAddAnnotation({
        id,
        pageId: page.id,
        kind: 'image',
        rect: imgRect,
        color: '#111827',
        imageDataUrl: pendingImageDataUrl,
      });
      onSelectAnnotation(id);
      onConsumePendingImage();
      return;
    }

    if (
      activeTool === 'highlight' ||
      activeTool === 'redact' ||
      activeTool === 'whiteout' ||
      activeTool === 'magic-erase' ||
      activeTool === 'move-region' ||
      activeTool === 'rect'
    ) {
      if (selectedAnnotationId) {
        onSelectAnnotation(null);
      }
      overlayRectRef.current = overlayRef.current?.getBoundingClientRect() ?? null;
      e.currentTarget.setPointerCapture(e.pointerId);
      setSnapHoverElement(null);
      const nextAction: DragAction = { type: 'create-box', start: pt, current: pt };
      dragActionRef.current = nextAction;
      setDragAction(nextAction);
      return;
    }

    if (activeTool === 'draw') {
      if (selectedAnnotationId) {
        onSelectAnnotation(null);
      }
      overlayRectRef.current = overlayRef.current?.getBoundingClientRect() ?? null;
      e.currentTarget.setPointerCapture(e.pointerId);
      inkPointsRef.current = [pt];
      const nextAction: DragAction = { type: 'create-ink', points: [pt] };
      dragActionRef.current = nextAction;
      setDragAction(nextAction);
    }
  };

  const applyPendingPointerMove = (evt: {
    clientX: number;
    clientY: number;
    shiftKey: boolean;
    altKey: boolean;
    pointerId: number;
  }) => {
    const action = dragActionRef.current;
    if (!action) return;
    const pt = getNormalizedPointer(evt.clientX, evt.clientY, true);

    if (action.type === 'create-box') {
      const nextAction: DragAction = { ...action, current: pt };
      dragActionRef.current = nextAction;
      setDragAction(nextAction);
      return;
    }

    if (action.type === 'create-ink') {
      const pts = inkPointsRef.current;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.0022) {
        pts.push(pt);
      }
      const nextAction: DragAction = { type: 'create-ink', points: pts.slice() };
      dragActionRef.current = nextAction;
      setDragAction(nextAction);
      return;
    }

    if (action.type === 'move') {
      const dx = pt.x - action.startPointer.x;
      const dy = pt.y - action.startPointer.y;
      if (!action.hasCaptured) {
        const distPx = Math.hypot(dx * pageSizePx.width, dy * pageSizePx.height);
        if (distPx < 3) return;
        try {
          overlayRef.current?.setPointerCapture(evt.pointerId);
        } catch {
          // ignore if pointer already released before RAF flush
        }
        const capturedAction: DragAction = { ...action, hasCaptured: true };
        dragActionRef.current = capturedAction;
        setDragAction(capturedAction);
      }
      const rawX = clamp01(Math.min(1 - action.initialRect.w, action.initialRect.x + dx));
      const rawY = clamp01(Math.min(1 - action.initialRect.h, action.initialRect.y + dy));

      const siblingRects = annotationsRef.current
        .filter((a) => a.id !== action.annId)
        .map((a) => a.rect);
      const snapped = evt.altKey
        ? { x: rawX, y: rawY, guides: [] as SnapGuide[] }
        : computeSnapPosition({ ...action.initialRect, x: rawX, y: rawY }, siblingRects, 0.008);

      setSnapGuides((prev) => {
        if (
          prev.length === snapped.guides.length &&
          prev.every(
            (g, i) =>
              g.axis === snapped.guides[i].axis &&
              Math.abs(g.position - snapped.guides[i].position) < 1e-4
          )
        ) {
          return prev;
        }
        return snapped.guides;
      });
      const appliedDx = snapped.x - action.initialRect.x;
      const appliedDy = snapped.y - action.initialRect.y;

      const nextOverride: LiveDragOverride = {
        annId: action.annId,
        mode: 'move',
        rect: {
          ...action.initialRect,
          x: snapped.x,
          y: snapped.y,
        },
        points: action.initialPoints
          ? action.initialPoints.map((p) => ({
              x: clamp01(p.x + appliedDx),
              y: clamp01(p.y + appliedDy),
            }))
          : undefined,
        dxNorm: appliedDx,
        dyNorm: appliedDy,
      };
      liveDragOverrideRef.current = nextOverride;
      setLiveDragOverride(nextOverride);
      return;
    }

    if (action.type === 'resize') {
      let nextRect = computeResizedNormalizedRect({
        initialRect: action.initialRect,
        startPointer: action.startPointer,
        currentPointer: pt,
        lockAspect: evt.shiftKey,
        pageWidthPt: displayDims.width,
        pageHeightPt: displayDims.height,
      });
      const targetAnn = annotationsRef.current.find((a) => a.id === action.annId);
      if (
        targetAnn?.kind === 'edit-text' &&
        (targetAnn.nativeTextGeometry?.isParagraph || targetAnn.ocrInkGeometry?.isParagraph)
      ) {
        const minWrappedH = computeParagraphRequiredHeight(
          targetAnn,
          targetAnn.text ?? '',
          nextRect.w,
          nextRect.h
        );
        if (minWrappedH > nextRect.h) {
          nextRect = {
            ...nextRect,
            h: Math.min(1 - nextRect.y, minWrappedH),
          };
        }
      }
      const nextOverride: LiveDragOverride = {
        annId: action.annId,
        mode: 'resize',
        rect: nextRect,
        dxNorm: 0,
        dyNorm: 0,
      };
      liveDragOverrideRef.current = nextOverride;
      setLiveDragOverride(nextOverride);
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const action = dragActionRef.current;

    if (!action) {
      if ((activeTool === 'move-region' || activeTool === 'magic-erase') && !e.altKey) {
        const now = performance.now();
        if (now - lastSnapProbeAtRef.current >= 45) {
          lastSnapProbeAtRef.current = now;
          const snapBuf = getCachedBaseCanvasRgba();
          if (snapBuf) {
            const pt = getNormalizedPointer(e.clientX, e.clientY, false);
            const detected = detectElementBoundsAtPoint({
              rgba: snapBuf.data,
              width: snapBuf.width,
              height: snapBuf.height,
              pointNorm: pt,
            });
            const nextHover = detected.found ? detected : null;
            setSnapHoverElement((prev) =>
              areSnapRectsEquivalent(prev, nextHover) ? prev : nextHover
            );
          }
        }
      } else if (snapHoverElement) {
        setSnapHoverElement(null);
      }
      return;
    }

    // Preserve every ink vertex even on 1000Hz styluses/mice while capping React paints to 1 per RAF
    if (action.type === 'create-ink') {
      const pt = getNormalizedPointer(e.clientX, e.clientY, true);
      const pts = inkPointsRef.current;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.0022) {
        pts.push(pt);
      }
    }

    pendingMoveRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      pointerId: e.pointerId,
    };

    if (moveRafIdRef.current === null) {
      moveRafIdRef.current = window.requestAnimationFrame(() => {
        moveRafIdRef.current = null;
        const evt = pendingMoveRef.current;
        pendingMoveRef.current = null;
        if (evt) {
          applyPendingPointerMove(evt);
        }
      });
    }
  };

  const handleOverlayPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const action = dragActionRef.current;
    if (!action) return;

    // Flush the exact release pointer position synchronously so fast strokes/drags never drop the last point
    cancelPendingMoveRaf();
    applyPendingPointerMove({
      clientX: e.clientX,
      clientY: e.clientY,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      pointerId: e.pointerId,
    });
    const finalAction = dragActionRef.current ?? action;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (finalAction.type === 'create-box') {
      const rect = normalizeRectFromDrag(finalAction.start, finalAction.current, 0.012);
      if (rect.w > 0.015 || rect.h > 0.012) {
        const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        if (activeTool === 'highlight') {
          onAddAnnotation({
            id,
            pageId: page.id,
            kind: 'highlight',
            rect,
            color: styleState.color === '#111827' ? '#FACC15' : styleState.color,
            opacity: 0.34,
          });
          onSelectAnnotation(id);
        } else if (activeTool === 'redact') {
          onAddAnnotation({
            id,
            pageId: page.id,
            kind: 'redact',
            rect,
            color: '#000000',
          });
          onSelectAnnotation(id);
        } else if (activeTool === 'whiteout') {
          const fillHex =
            whiteoutFillMode && whiteoutFillMode !== 'auto'
              ? whiteoutFillMode
              : sampleCanvasRegionColors(canvasRef.current, rect).backgroundColor;
          onAddAnnotation({
            id,
            pageId: page.id,
            kind: 'whiteout',
            rect,
            color: fillHex,
            originalColor: fillHex,
            backgroundColor: fillHex,
          });
          onSelectAnnotation(id);
        } else if (activeTool === 'magic-erase') {
          onMagicEraseRegion(page.id, rect, canvasRef.current, editOverlayCanvasRef.current);
        } else if (activeTool === 'move-region') {
          onMoveRegion(page.id, rect, canvasRef.current, editOverlayCanvasRef.current);
        } else if (activeTool === 'rect') {
          onAddAnnotation({
            id,
            pageId: page.id,
            kind: 'rect',
            rect,
            color: styleState.color,
            strokeWidth: styleState.strokeWidth,
          });
          onSelectAnnotation(id);
        }
      } else if ((activeTool === 'move-region' || activeTool === 'magic-erase') && !e.altKey) {
        // 1-click Smart Snap-to-Element: instantly detects the tight bounds of an icon, badge, avatar,
        // button, or bordered card under the cursor without requiring manual marquee dragging!
        const snapBuf = getCachedBaseCanvasRgba();
        const snapped = snapBuf
          ? detectElementBoundsAtPoint({
              rgba: snapBuf.data,
              width: snapBuf.width,
              height: snapBuf.height,
              pointNorm: finalAction.start,
            })
          : null;
        if (snapped?.found) {
          setSnapHoverElement(null);
          if (activeTool === 'magic-erase') {
            onMagicEraseRegion(
              page.id,
              snapped.rectNorm,
              canvasRef.current,
              editOverlayCanvasRef.current
            );
          } else {
            onMoveRegion(
              page.id,
              snapped.rectNorm,
              canvasRef.current,
              editOverlayCanvasRef.current,
              {
                transparentExterior: snapped.transparentExterior,
                outerBgRgb: snapped.outerBgRgb,
              }
            );
          }
        } else if (selectedAnnotationId) {
          onSelectAnnotation(null);
        }
      } else if (selectedAnnotationId) {
        // Plain click on empty page while a box tool is active cleanly deselects the current layer
        onSelectAnnotation(null);
      }
    } else if (finalAction.type === 'create-ink') {
      const pts = inkPointsRef.current.length > 0 ? inkPointsRef.current.slice() : finalAction.points;
      if (pts.length > 2) {
        const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        onAddAnnotation({
          id,
          pageId: page.id,
          kind: 'ink',
          rect: computeInkBounds(pts),
          points: pts,
          color: styleState.color,
          strokeWidth: styleState.strokeWidth,
        });
        onSelectAnnotation(id);
      } else if (selectedAnnotationId) {
        onSelectAnnotation(null);
      }
    } else if (finalAction.type === 'move' || finalAction.type === 'resize') {
      const finalOverride = liveDragOverrideRef.current;
      if (finalOverride && finalOverride.annId === finalAction.annId) {
        const patch: Partial<PdfAnnotation> = { rect: finalOverride.rect };
        if (finalOverride.points) {
          patch.points = finalOverride.points;
        }
        const current = annotationsRef.current.find((a) => a.id === finalAction.annId);
        if (current) {
          updateAnnotationWithOcrRecomposite(current, patch, true, false);
        } else {
          onUpdateAnnotation(finalAction.annId, patch, true);
        }
      }
    }

    resetInteractionState();
  };

  const updateAnnotationWithOcrRecomposite = (
    baseAnn: PdfAnnotation,
    patch: Partial<PdfAnnotation>,
    commitHistory: boolean,
    preserveUnchangedPrefix: boolean
  ) => {
    const merged: PdfAnnotation = { ...baseAnn, ...patch };
    onUpdateAnnotation(baseAnn.id, patch, commitHistory);
    if (merged.kind === 'edit-text' && merged.isOcrEdit && merged.backdropDataUrl) {
      const nextSeq = (recompositeSeqRef.current.get(baseAnn.id) ?? 0) + 1;
      recompositeSeqRef.current.set(baseAnn.id, nextSeq);
      const pageStyleProfile = getOrBuildPageStyleProfile({
        canvas: canvasRef.current,
        runs: textRuns,
      });
      void compositeSeamlessOcrEditPatch({
        ann: merged,
        pageWidthPt: displayDims.width,
        pageHeightPt: displayDims.height,
        preserveUnchangedPrefix,
        pageGlyphAtlas: pageStyleProfile?.glyphAtlas,
      }).then((patchUrl) => {
        // Ignore stale async patches so an earlier onBlur can never overwrite a newer color/font/text edit!
        if (patchUrl && recompositeSeqRef.current.get(baseAnn.id) === nextSeq) {
          onUpdateAnnotation(baseAnn.id, { renderedPatchDataUrl: patchUrl }, false);
        }
      });
    }
  };

  interface CaretOpenHint {
    clientX?: number;
    clientY?: number;
    caretXNorm?: number;
    edge?: 'start' | 'end' | 'first-line-x' | 'last-line-x';
  }

  const computeInitialCaretIndexForText = (
    params: {
      text: string;
      rect: NormalizedRect;
      fontSizePt: number;
      fontWeight: number;
      fontStyle: 'normal' | 'italic';
      fontCss: string;
      scaleX: number;
      letterSpacingEm: number;
      textAlign?: 'left' | 'center' | 'right';
      lineHeightRatio?: number;
      isMultiline?: boolean;
    },
    hint?: CaretOpenHint
  ): number => {
    const { text, rect } = params;
    if (!text) return 0;
    if (!hint) return text.length;
    if (hint.edge === 'start') return 0;
    if (hint.edge === 'end') return text.length;

    let clickNorm: { x: number; y: number } | null = null;
    if (typeof hint.clientX === 'number' && typeof hint.clientY === 'number') {
      clickNorm = getNormalizedPointer(hint.clientX, hint.clientY, false);
    } else if (typeof hint.caretXNorm === 'number') {
      clickNorm = {
        x: hint.caretXNorm,
        y:
          hint.edge === 'last-line-x'
            ? rect.y + Math.max(0.001, rect.h - 0.001)
            : rect.y + 0.001,
      };
    }

    if (!clickNorm) return text.length;

    return computeCaretIndexFromClick({
      text,
      rect,
      clickNorm,
      fontSizePt: params.fontSizePt,
      pageWidthPt: displayDims.width,
      pageHeightPt: displayDims.height,
      lineHeightRatio: params.lineHeightRatio ?? 1.2,
      textAlign: params.textAlign ?? 'left',
      isMultiline: params.isMultiline,
      measureWidthPt: (str) =>
        measureTextWidthPt(
          str,
          params.fontSizePt,
          params.fontWeight,
          params.fontStyle,
          params.fontCss,
          params.scaleX,
          params.letterSpacingEm
        ),
    });
  };

  const openExistingAnnotationForEdit = (ann: PdfAnnotation, hint?: CaretOpenHint) => {
    onActivatePage(page.id);
    if (editingTextId && editingTextId !== ann.id) {
      flushLocalDraftNow({ commitHistory: true, recompositeOcr: true, clearDraft: true });
    }
    const fontCss =
      ann.matchedFontCss ||
      (ann.fontFamily === 'serif'
        ? 'Georgia, serif'
        : ann.fontFamily === 'mono'
          ? 'var(--font-mono)'
          : 'var(--font-sans)');
    const fontWeight = ann.fontWeightNumeric ?? (ann.fontWeight === 'bold' ? 700 : 400);
    const fontStyle = ann.fontStyle ?? 'normal';
    const scaleX = ann.fontScaleX && Math.abs(ann.fontScaleX - 1) >= 0.01 ? ann.fontScaleX : 1;
    const caretIndex = computeInitialCaretIndexForText(
      {
        text: ann.text ?? '',
        rect: ann.rect,
        fontSizePt: ann.fontSize ?? 12,
        fontWeight,
        fontStyle,
        fontCss,
        scaleX,
        letterSpacingEm: ann.letterSpacingEm ?? 0,
        textAlign: ann.textAlign,
        lineHeightRatio:
          ann.ocrInkGeometry?.lineHeightRatio ?? ann.nativeTextGeometry?.lineHeightRatio ?? 1.2,
        isMultiline: Boolean(
          ann.nativeTextGeometry?.isParagraph ||
            ann.ocrInkGeometry?.isParagraph ||
            (ann.text ?? '').includes('\n') ||
            ann.kind === 'text'
        ),
      },
      hint
    );

    const nextDraft = { id: ann.id, text: ann.text ?? '', rect: { ...ann.rect } };
    localDraftRef.current = nextDraft;
    setLocalDraft(nextDraft);
    pendingCaretRef.current = { id: ann.id, index: caretIndex };
    onSelectAnnotation(ann.id);
    setEditingTextId(ann.id);
  };

  const handleOpenTextRunEditor = async (run: ExtractedTextRun, hint?: CaretOpenHint) => {
    onActivatePage(page.id);
    // Commit any currently active edit before opening another line
    if (editingTextId) {
      flushLocalDraftNow({ commitHistory: true, recompositeOcr: true, clearDraft: true });
    }

    // If an edit-text annotation already covers this exact run, reopen it instead of stacking a duplicate!
    const existing = annotationsRef.current.find((a) => {
      if (a.kind !== 'edit-text') return false;
      const refRect = a.originRect ?? a.rect;
      const ix0 = Math.max(refRect.x, run.rect.x);
      const iy0 = Math.max(refRect.y, run.rect.y);
      const ix1 = Math.min(refRect.x + refRect.w, run.rect.x + run.rect.w);
      const iy1 = Math.min(refRect.y + refRect.h, run.rect.y + run.rect.h);
      if (ix1 <= ix0 || iy1 <= iy0) return false;
      const interArea = (ix1 - ix0) * (iy1 - iy0);
      const runArea = Math.max(1e-6, run.rect.w * run.rect.h);
      return interArea / runArea >= 0.55;
    });

    if (existing) {
      openExistingAnnotationForEdit(existing, hint);
      return;
    }

    const isOcrRun = run.id.startsWith('ocr-run-');
    if (isOcrRun) {
      // Lazily fetch ONLY the top predicted script/everyday fonts if not yet cached in browser
      await preloadPredictedFontsForText(run.text, 1200).catch(() => 0);
    }

    const pageStyleProfile = isOcrRun
      ? getOrBuildPageStyleProfile({ canvas: canvasRef.current, runs: textRuns })
      : undefined;

    const matched = analyzeCanvasTextRunForEdit({
      canvas: canvasRef.current,
      run,
      allRuns: textRuns,
      pageWidthPt: displayDims.width,
      pageHeightPt: displayDims.height,
      nativeImagePxPerPt: nativeImagePxPerPtRef.current,
      pageStyleProfile,
    });
    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const fontCss =
      matched.matchedFontCss ||
      (matched.fontFamily === 'serif'
        ? 'Georgia, serif'
        : matched.fontFamily === 'mono'
          ? 'var(--font-mono)'
          : 'var(--font-sans)');
    const fontWeight = matched.fontWeightNumeric ?? (matched.fontWeight === 'bold' ? 700 : 400);
    const fontStyle = matched.fontStyle ?? 'normal';
    const scaleX =
      matched.fontScaleX && Math.abs(matched.fontScaleX - 1) >= 0.01 ? matched.fontScaleX : 1;
    const caretIndex = computeInitialCaretIndexForText(
      {
        text: run.text,
        rect: matched.rect,
        fontSizePt: matched.fontSize ?? 12,
        fontWeight,
        fontStyle,
        fontCss,
        scaleX,
        letterSpacingEm: matched.letterSpacingEm ?? 0,
        textAlign: matched.textAlign,
        lineHeightRatio:
          matched.ocrInkGeometry?.lineHeightRatio ?? matched.nativeTextGeometry?.lineHeightRatio ?? 1.2,
        isMultiline: Boolean(
          matched.nativeTextGeometry?.isParagraph ||
            matched.ocrInkGeometry?.isParagraph ||
            run.text.includes('\n')
        ),
      },
      hint
    );

    const newAnn: PdfAnnotation = {
      id,
      pageId: page.id,
      kind: 'edit-text',
      rect: matched.rect,
      text: run.text,
      originalText: run.text,
      fontSize: matched.fontSize,
      fontFamily: matched.fontFamily,
      fontWeight: matched.fontWeight,
      fontWeightNumeric: matched.fontWeightNumeric,
      fontStyle: matched.fontStyle,
      letterSpacingEm: matched.letterSpacingEm,
      fontScaleX: matched.fontScaleX,
      matchedFontCss: matched.matchedFontCss,
      matchedFontLabel: matched.matchedFontLabel,
      matchedFontConfidence: matched.matchedFontConfidence,
      matchedFontAlternatives: matched.matchedFontAlternatives,
      color: matched.color,
      originalColor: matched.color,
      backgroundColor: matched.backgroundColor,
      backdropDataUrl: matched.backdropDataUrl,
      isOcrEdit: matched.isOcrEdit,
      textAlign: matched.textAlign,
      enclosingContainerNorm: matched.enclosingContainerNorm,
      needsMiganBackdrop: matched.needsMiganBackdrop,
      originRect: matched.originRect,
      sourceCropDataUrl: matched.sourceCropDataUrl,
      deblendedSourceDataUrl: matched.deblendedSourceDataUrl,
      ocrInkGeometry: matched.ocrInkGeometry,
      nativeTextGeometry: matched.nativeTextGeometry,
    };
    const nextDraft = { id, text: run.text, rect: { ...matched.rect } };
    localDraftRef.current = nextDraft;
    setLocalDraft(nextDraft);
    pendingCaretRef.current = { id, index: caretIndex };
    onAddAnnotation(newAnn);
    onSelectAnnotation(id);
    setEditingTextId(id);

    // If this screenshot line sits over a textured/photo background, silently upgrade its backdrop
    // in the background using tight glyph-masked MI-GAN v2 inpainting with zero typing delay!
    if (matched.needsMiganBackdrop && matched.glyphInpaintMask && canvasRef.current) {
      const targetCanvas = canvasRef.current;
      const glyphMaskPayload = matched.glyphInpaintMask;
      void runLocalGlyphBackdropHealOnCanvas({
        canvas: targetCanvas,
        originRect: matched.originRect,
        glyphMask: glyphMaskPayload.mask,
        maskWidth: glyphMaskPayload.width,
        maskHeight: glyphMaskPayload.height,
      })
        .then((healed) => {
          if (!healed?.backdropDataUrl) return;
          const latest = annotationsRef.current.find((a) => a.id === id);
          if (!latest) return;
          updateAnnotationWithOcrRecomposite(
            latest,
            {
              backdropDataUrl: healed.backdropDataUrl,
              miganBackdropApplied: true,
            },
            false,
            false
          );
        })
        .catch(() => {
          // Keep instant gradient backdrop cleanly on fallback
        });
    }
  };

  const navigateFromActiveTextEditor = (
    currentAnn: PdfAnnotation,
    currentRect: NormalizedRect,
    direction: 'up' | 'down' | 'next' | 'prev',
    caretXNorm?: number
  ): boolean => {
    const blocks: EditableFlowBlock[] = [];
    for (const ann of annotationsRef.current) {
      if (ann.kind === 'text' || ann.kind === 'edit-text') {
        blocks.push({
          id: ann.id,
          rect: ann.id === currentAnn.id ? currentRect : ann.rect,
          text: ann.text ?? '',
          source: 'annotation',
          annotation: ann,
        });
      }
    }
    for (const run of editableRuns) {
      blocks.push({
        id: run.id,
        rect: run.rect,
        text: run.text,
        source: 'run',
        run,
      });
    }

    const target = findNextEditableBlockTarget({
      currentId: currentAnn.id,
      currentRect,
      direction,
      caretXNorm,
      blocks,
    });
    if (!target) return false;

    const targetHint: CaretOpenHint =
      direction === 'down'
        ? { caretXNorm, edge: 'first-line-x' }
        : direction === 'up'
          ? { caretXNorm, edge: 'last-line-x' }
          : direction === 'next'
            ? { edge: 'start' }
            : { edge: 'end' };

    if (target.source === 'annotation' && target.annotation) {
      openExistingAnnotationForEdit(target.annotation, targetHint);
    } else if (target.source === 'run' && target.run) {
      void handleOpenTextRunEditor(target.run, targetHint);
    }
    return true;
  };

  const cursorClass =
    activeTool === 'select'
      ? 'cursor-default'
      : activeTool === 'text' || activeTool === 'edit-text'
        ? 'cursor-text'
        : 'cursor-crosshair';

  const previewBox =
    dragAction?.type === 'create-box'
      ? normalizeRectFromDrag(dragAction.start, dragAction.current, 0.004)
      : null;

  const selectedAnn = annotations.find((a) => a.id === selectedAnnotationId) ?? null;
  const twoPassLayers = useMemo(() => orderAnnotationsForTwoPassExport(annotations), [annotations]);

  return (
    <div
      ref={(el) => registerSheetElement(page.id, el)}
      data-page-wrapper={page.id}
      data-page-number={pageNumber}
      className="flex flex-col items-center shrink-0 scroll-mt-4"
      style={{ contain: 'layout style' }}
    >
      <div
        data-testid="pdf-page-sheet"
        data-page-number={pageNumber}
        data-source-id={page.sourceId}
        data-canvas-rendered={canvasRendered ? 'true' : 'false'}
        className={`relative bg-white pdf-paper-shadow shrink-0 transition-shadow ${
          isActivePage && totalPages > 1 ? 'ring-1 ring-[#2563EB]/30' : ''
        }`}
        style={{ width: `${pageSizePx.width}px`, height: `${pageSizePx.height}px` }}
      >
        <canvas
          ref={canvasRef}
          className="block select-none pointer-events-none"
          style={{ width: `${pageSizePx.width}px`, height: `${pageSizePx.height}px` }}
        />
        {/* Pass 1 Solid Origin Repair Layer for moved/narrowed native PDF edits — sits BELOW native edit canvas so reflowed text paints cleanly on top */}
        {twoPassLayers.solidRepairLayers.map((solid) => (
          <div
            key={`solid-repair-${solid.annotationId}`}
            aria-hidden="true"
            data-solid-repair-for={solid.annotationId}
            className="absolute pointer-events-none select-none"
            style={{
              left: `${solid.originRect.x * 100}%`,
              top: `${solid.originRect.y * 100}%`,
              width: `${solid.originRect.w * 100}%`,
              height: `${solid.originRect.h * 100}%`,
              backgroundColor: solid.backgroundColor,
            }}
          />
        ))}
        <canvas
          ref={editOverlayCanvasRef}
          aria-hidden="true"
          data-testid="native-edit-overlay-canvas"
          className="absolute inset-0 block select-none pointer-events-none"
          style={{ width: `${pageSizePx.width}px`, height: `${pageSizePx.height}px` }}
        />

        {!canvasRendered && (
          <div
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center bg-white/95 pointer-events-none"
          >
            <span className="font-mono text-xs text-[#9CA3AF]">Page {pageNumber}</span>
          </div>
        )}

        {/* Interactive Annotation & Tool Overlay */}
        <div
          ref={overlayRef}
          onPointerDown={handleOverlayPointerDown}
          onPointerMove={handleOverlayPointerMove}
          onPointerUp={handleOverlayPointerUp}
          onPointerLeave={() => {
            if (!dragActionRef.current && snapHoverElement) {
              setSnapHoverElement(null);
            }
          }}
          onPointerCancel={() => {
            resetInteractionState();
          }}
          className={`absolute inset-0 select-none ${cursorClass}`}
        >
          {/* Magnetic Alignment Snap Guides */}
          {snapGuides.map((guide, idx) =>
            guide.axis === 'x' ? (
              <div
                key={`snap-x-${idx}`}
                aria-hidden="true"
                className="absolute top-0 bottom-0 w-px bg-[#2563EB]/80 pointer-events-none z-30"
                style={{ left: `${guide.position * 100}%` }}
              />
            ) : (
              <div
                key={`snap-y-${idx}`}
                aria-hidden="true"
                className="absolute left-0 right-0 h-px bg-[#2563EB]/80 pointer-events-none z-30"
                style={{ top: `${guide.position * 100}%` }}
              />
            )
          )}

          {/* Search Match Highlights */}
          {searchMatchesOnPage.map((match) => (
            <div
              key={match.runId}
              aria-hidden="true"
              className="absolute pointer-events-none bg-amber-300/45 ring-1 ring-amber-500/70 rounded-[1px]"
              style={{
                left: `${match.rect.x * 100}%`,
                top: `${match.rect.y * 100}%`,
                width: `${match.rect.w * 100}%`,
                height: `${match.rect.h * 100}%`,
              }}
            />
          ))}

          {/* Real PDF Text Blocks: single-click in Edit Text mode, double-click in Select mode (only mounted on visible pages) */}
          {shouldRenderCanvas &&
            (activeTool === 'edit-text' || activeTool === 'select') &&
            editableRuns.map((run) => (
              <button
                key={run.id}
                type="button"
                data-paragraph-lines={(run.lineCount ?? 1) > 1 ? run.lineCount : undefined}
                onPointerDown={(e) => {
                  if (activeTool === 'edit-text') {
                    e.stopPropagation();
                  }
                }}
                onClick={(e) => {
                  if (activeTool === 'edit-text') {
                    void handleOpenTextRunEditor(run, {
                      clientX: e.clientX,
                      clientY: e.clientY,
                    });
                  }
                }}
                onDoubleClick={(e) => {
                  if (activeTool === 'select') {
                    e.stopPropagation();
                    void handleOpenTextRunEditor(run, {
                      clientX: e.clientX,
                      clientY: e.clientY,
                    });
                  }
                }}
                title={
                  activeTool === 'edit-text'
                    ? (run.lineCount ?? 1) > 1
                      ? `Click anywhere to type (${run.lineCount} lines)`
                      : `Click anywhere to edit: "${run.text}"`
                    : (run.lineCount ?? 1) > 1
                      ? `Double-click to edit paragraph (${run.lineCount} lines)`
                      : `Double-click to edit: "${run.text}"`
                }
                aria-label={
                  (run.lineCount ?? 1) > 1
                    ? `Edit paragraph (${run.lineCount} lines): ${run.text}`
                    : `Edit text: ${run.text}`
                }
                className={`absolute text-left rounded-[2px] transition-colors focus-visible:outline-2 focus-visible:outline-[#EA580C] ${
                  activeTool === 'edit-text'
                    ? 'border border-transparent hover:border-[#EA580C]/45 hover:bg-[#FE6502]/[0.05] cursor-text'
                    : 'border border-transparent hover:border-[#EA580C]/35 hover:bg-[#FE6502]/[0.035] cursor-text'
                }`}
                style={{
                  left: `${run.rect.x * 100}%`,
                  top: `${run.rect.y * 100}%`,
                  width: `${run.rect.w * 100}%`,
                  height: `${run.rect.h * 100}%`,
                }}
              />
            ))}

          {/* Live Interactive AcroForm Fields rendered directly in their PDF widget bounds.
              Only intercept pointer events in Select or Fill mode so Redact/Whiteout/Erase/Move/Draw
              and other overlay tools can freely operate right over form fields! */}
          {page.rotation === 0 &&
            activeTool !== 'crop' && (() => {
              const isFormInteractive = activeTool === 'select' || activeTool === 'form';
              return formFields.flatMap((field) => {
                const val = formValues[field.name] ?? field.value;
                if (field.type === 'radio' && field.optionWidgets && field.optionWidgets.length > 0) {
                  return field.optionWidgets
                    .filter((ow) => ow.pageIndex === page.sourcePageIndex)
                    .map((ow, oIdx) => {
                      const r = mapSourceRectToCanvasBox(ow.rect, page.canvasBox);
                      if (!r) return null;
                      const selected = String(val ?? '') === ow.value;
                      return (
                        <button
                          key={`live-form-radio-${field.name}-${oIdx}`}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={`${field.label}: ${ow.value}`}
                          title={`${field.label} — ${ow.value}`}
                          tabIndex={isFormInteractive ? 0 : -1}
                          onPointerDown={
                            isFormInteractive
                              ? (e) => {
                                  e.stopPropagation();
                                  onActivatePage(page.id);
                                }
                              : undefined
                          }
                          onClick={
                            isFormInteractive
                              ? (e) => {
                                  e.stopPropagation();
                                  onChangeFormValue(field.name, ow.value);
                                }
                              : undefined
                          }
                          className={`absolute flex items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 z-10 ${
                            isFormInteractive ? '' : 'pointer-events-none'
                          } ${
                            selected
                              ? 'bg-[#2563EB] border-[#1D4ED8] text-white'
                              : 'bg-blue-50/50 border-[#2563EB]/55 hover:bg-blue-100/70'
                          }`}
                          style={{
                            left: `${r.x * 100}%`,
                            top: `${r.y * 100}%`,
                            width: `${r.w * 100}%`,
                            height: `${r.h * 100}%`,
                          }}
                        >
                          {selected && <span className="w-[46%] h-[46%] rounded-full bg-white" />}
                        </button>
                      );
                    });
                }

                if (!field.rect || field.pageIndex !== page.sourcePageIndex) return [];
                const r = mapSourceRectToCanvasBox(field.rect, page.canvasBox);
                if (!r) return [];

                if (field.type === 'checkbox') {
                  const checked = Boolean(val);
                  return [
                    <button
                      key={`live-form-${field.name}`}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      aria-label={`Page form field: ${field.label}`}
                      title={field.label}
                      tabIndex={isFormInteractive ? 0 : -1}
                      onPointerDown={
                        isFormInteractive
                          ? (e) => {
                              e.stopPropagation();
                              onActivatePage(page.id);
                            }
                          : undefined
                      }
                      onClick={
                        isFormInteractive
                          ? (e) => {
                              e.stopPropagation();
                              onChangeFormValue(field.name, !checked);
                            }
                          : undefined
                      }
                      className={`absolute flex items-center justify-center rounded-[2px] border transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 z-10 ${
                        isFormInteractive ? '' : 'pointer-events-none'
                      } ${
                        checked
                          ? 'bg-[#2563EB] border-[#1D4ED8] text-white'
                          : 'bg-blue-50/45 border-[#2563EB]/45 hover:bg-blue-100/60'
                      }`}
                      style={{
                        left: `${r.x * 100}%`,
                        top: `${r.y * 100}%`,
                        width: `${r.w * 100}%`,
                        height: `${r.h * 100}%`,
                      }}
                    >
                      {checked && (
                        <svg viewBox="0 0 16 16" className="w-[82%] h-[82%]" aria-hidden="true">
                          <path
                            d="M3 8.5L6.5 12L13 4.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </button>,
                  ];
                }

                if (field.type === 'dropdown') {
                  return [
                    <select
                      key={`live-form-${field.name}`}
                      aria-label={`Page form dropdown: ${field.label}`}
                      value={String(val ?? '')}
                      disabled={!isFormInteractive}
                      tabIndex={isFormInteractive ? 0 : -1}
                      onPointerDown={
                        isFormInteractive
                          ? (e) => {
                              e.stopPropagation();
                              onActivatePage(page.id);
                            }
                          : undefined
                      }
                      onChange={(e) => onChangeFormValue(field.name, e.target.value)}
                      className={`absolute px-1.5 bg-[#F8FAFF]/92 hover:bg-[#EFF6FF]/95 focus:bg-white text-[#111827] border border-[#2563EB]/40 focus:border-[#2563EB] rounded-[2px] focus:outline-none focus:ring-2 focus:ring-blue-500/30 z-10 ${
                        isFormInteractive ? '' : 'pointer-events-none'
                      }`}
                      style={{
                        left: `${r.x * 100}%`,
                        top: `${r.y * 100}%`,
                        width: `${r.w * 100}%`,
                        height: `${r.h * 100}%`,
                        fontSize: `${Math.max(10, Math.round(11.5 * zoom))}px`,
                      }}
                    >
                      <option value="">Select {field.label}...</option>
                      {(field.options ?? []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>,
                  ];
                }

                return [
                  <input
                    key={`live-form-${field.name}`}
                    type="text"
                    aria-label={`Page form field: ${field.label}`}
                    title={field.label}
                    value={String(val ?? '')}
                    tabIndex={isFormInteractive ? 0 : -1}
                    readOnly={!isFormInteractive}
                    onPointerDown={
                      isFormInteractive
                        ? (e) => {
                            e.stopPropagation();
                            onActivatePage(page.id);
                          }
                        : undefined
                    }
                    onChange={(e) => onChangeFormValue(field.name, e.target.value)}
                    className={`absolute px-2 bg-[#F8FAFF]/90 hover:bg-[#EFF6FF]/95 focus:bg-white text-[#111827] border border-[#2563EB]/35 focus:border-[#2563EB] rounded-[2px] focus:outline-none focus:ring-2 focus:ring-blue-500/30 z-10 ${
                      isFormInteractive ? '' : 'pointer-events-none'
                    }`}
                    style={{
                      left: `${r.x * 100}%`,
                      top: `${r.y * 100}%`,
                      width: `${r.w * 100}%`,
                      height: `${r.h * 100}%`,
                      fontSize: `${Math.max(10, Math.round(11.5 * zoom))}px`,
                    }}
                  />,
                ];
              });
            })()}

          {/* Read-only rotated WYSIWYG preview for filled AcroForm fields when page.rotation !== 0 */}
          {page.rotation !== 0 &&
            (() => {
              const steps = (((page.rotation / 90) % 4) + 4) % 4;
              const isRotated90Or270 = steps === 1 || steps === 3;
              return formFields
                .filter((f) => f.rect && f.pageIndex === page.sourcePageIndex)
                .map((field) => {
                  const val = formValues[field.name] ?? field.value;
                  let rotRect = field.rect!;
                  for (let s = 0; s < steps; s += 1) {
                    rotRect = rotateNormalizedRectClockwise(rotRect);
                  }
                  const r = mapSourceRectToCanvasBox(rotRect, page.canvasBox);
                  if (!r) return null;
                  if (field.type === 'checkbox') {
                    if (!Boolean(val)) return null;
                    return (
                      <div
                        key={`live-form-rot-${field.name}`}
                        aria-hidden="true"
                        className="absolute pointer-events-none flex items-center justify-center rounded-[2px] bg-[#2563EB] text-white z-[9]"
                        style={{
                          left: `${r.x * 100}%`,
                          top: `${r.y * 100}%`,
                          width: `${r.w * 100}%`,
                          height: `${r.h * 100}%`,
                        }}
                      >
                        <svg
                          viewBox="0 0 16 16"
                          className="w-[82%] h-[82%]"
                          style={{ transform: `rotate(${page.rotation}deg)` }}
                        >
                          <path
                            d="M3 8.5L6.5 12L13 4.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>
                    );
                  }
                  const textStr = String(val ?? '');
                  if (!textStr.trim()) return null;
                  const boxW = r.w * pageSizePx.width;
                  const boxH = r.h * pageSizePx.height;
                  const localW = isRotated90Or270 ? boxH : boxW;
                  const localH = isRotated90Or270 ? boxW : boxH;
                  return (
                    <div
                      key={`live-form-rot-${field.name}`}
                      aria-hidden="true"
                      className="absolute pointer-events-none overflow-hidden z-[9]"
                      style={{
                        left: `${r.x * 100}%`,
                        top: `${r.y * 100}%`,
                        width: `${r.w * 100}%`,
                        height: `${r.h * 100}%`,
                      }}
                    >
                      <div
                        className="absolute left-1/2 top-1/2 flex items-center px-2 text-[#111827] whitespace-nowrap"
                        style={{
                          width: `${localW}px`,
                          height: `${localH}px`,
                          transform: `translate(-50%, -50%) rotate(${page.rotation}deg)`,
                          fontSize: `${Math.max(10, Math.round(11.5 * zoom))}px`,
                        }}
                      >
                        {textStr}
                      </div>
                    </div>
                  );
                });
            })()}

          {/* Freehand Ink SVG Layer */}
          <svg
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {annotations
              .filter((a) => a.kind === 'ink' && a.points && a.points.length > 1)
              .map((ann) => {
                const isMovingInk =
                  liveDragOverride?.annId === ann.id && liveDragOverride.mode === 'move';
                const d = ann
                  .points!.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x * 1000} ${p.y * 1000}`)
                  .join(' ');
                return (
                  <path
                    key={ann.id}
                    d={d}
                    transform={
                      isMovingInk
                        ? `translate(${liveDragOverride.dxNorm * 1000} ${liveDragOverride.dyNorm * 1000})`
                        : undefined
                    }
                    fill="none"
                    stroke={ann.color}
                    strokeWidth={(ann.strokeWidth ?? 2.2) * 1.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}

            {dragAction?.type === 'create-ink' && dragAction.points.length > 1 && (
              <path
                d={dragAction.points
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x * 1000} ${p.y * 1000}`)
                  .join(' ')}
                fill="none"
                stroke={styleState.color}
                strokeWidth={styleState.strokeWidth * 1.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>

          {/* Pass 1 Image Repair Layer: healed origin patches for Move Region & moved OCR text */}
          {twoPassLayers.repairLayers.map((repair) => (
            <img
              key={`repair-${repair.annotationId}`}
              src={repair.backdropDataUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-repair-for={repair.annotationId}
              className="absolute pointer-events-none select-none object-fill z-[4]"
              style={{
                left: `${repair.originRect.x * 100}%`,
                top: `${repair.originRect.y * 100}%`,
                width: `${repair.originRect.w * 100}%`,
                height: `${repair.originRect.h * 100}%`,
              }}
            />
          ))}

          {/* Rendered Annotation Layers */}
          {annotations.map((ann) => {
            if (ann.kind === 'watermark' && ann.text) {
              return (
                <div
                  key={ann.id}
                  data-annotation-id={ann.id}
                  data-annotation-kind="watermark"
                  aria-hidden="true"
                  className="absolute pointer-events-none select-none flex items-center justify-center overflow-visible z-[5]"
                  style={{
                    left: `${ann.rect.x * 100}%`,
                    top: `${ann.rect.y * 100}%`,
                    width: `${ann.rect.w * 100}%`,
                    height: `${ann.rect.h * 100}%`,
                  }}
                >
                  <span
                    className="font-bold tracking-wider whitespace-nowrap"
                    style={{
                      color: ann.color,
                      opacity: ann.opacity ?? 0.16,
                      fontSize: `${Math.round((ann.fontSize ?? 52) * zoom)}px`,
                      transform: `rotate(${ann.rotationDeg ?? -32}deg)`,
                      fontFamily: 'var(--font-sans)',
                    }}
                  >
                    {ann.text}
                  </span>
                </div>
              );
            }

            const isSelected = ann.id === selectedAnnotationId;
            const isEditing = ann.id === editingTextId;

            const fontCss =
              ann.matchedFontCss ||
              (ann.fontFamily === 'serif'
                ? 'Georgia, serif'
                : ann.fontFamily === 'mono'
                  ? 'var(--font-mono)'
                  : 'var(--font-sans)');
            const resolvedFontWeight = ann.fontWeightNumeric ?? (ann.fontWeight === 'bold' ? 700 : 400);
            const resolvedFontStyle = ann.fontStyle ?? 'normal';
            const resolvedLetterSpacing =
              ann.letterSpacingEm && Math.abs(ann.letterSpacingEm) >= 0.005
                ? `${ann.letterSpacingEm}em`
                : undefined;
            const resolvedScaleX =
              ann.fontScaleX && Math.abs(ann.fontScaleX - 1) >= 0.01 ? ann.fontScaleX : 1;

            const activeOverride =
              liveDragOverride && liveDragOverride.annId === ann.id ? liveDragOverride : null;
            const activeLocalDraft = isEditing && localDraft?.id === ann.id ? localDraft : null;
            const displayRect =
              activeOverride?.mode === 'resize'
                ? activeOverride.rect
                : activeLocalDraft
                  ? activeLocalDraft.rect
                  : ann.rect;
            const dragTranslate =
              activeOverride?.mode === 'move'
                ? computeDragTranslatePx({
                    initialRect: ann.rect,
                    liveRect: activeOverride.rect,
                    pageWidthPx: pageSizePx.width,
                    pageHeightPx: pageSizePx.height,
                  })
                : null;

            return (
              <div
                key={ann.id}
                data-annotation-id={ann.id}
                data-annotation-kind={ann.kind}
                data-matched-font={ann.matchedFontLabel ?? ''}
                data-has-patch={ann.renderedPatchDataUrl ? 'true' : 'false'}
                data-expandable-pill={ann.ocrInkGeometry?.expandableContainer ? 'true' : undefined}
                onPointerDown={(e) => {
                  // In Edit Text mode, stop propagation on pointerdown so overlay doesn't dismiss;
                  // reopen the inline editor on onClick once mousedown/mouseup completes so focus stays inside textarea.
                  if (activeTool === 'edit-text' && (ann.kind === 'text' || ann.kind === 'edit-text')) {
                    e.stopPropagation();
                    onActivatePage(page.id);
                    if (editingTextId && editingTextId !== ann.id) {
                      flushLocalDraftNow({ commitHistory: true, recompositeOcr: true, clearDraft: true });
                    }
                    return;
                  }
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  onActivatePage(page.id);
                  if (editingTextId && editingTextId !== ann.id) {
                    commitAndCloseInlineEdit(false);
                  }
                  onSelectAnnotation(ann.id);
                  if (!isEditing) {
                    overlayRectRef.current = overlayRef.current?.getBoundingClientRect() ?? null;
                    const startPointer = getNormalizedPointer(e.clientX, e.clientY, true);
                    const nextAction: DragAction = {
                      type: 'move',
                      annId: ann.id,
                      startPointer,
                      initialRect: { ...ann.rect },
                      initialPoints: ann.points ? ann.points.map((p) => ({ ...p })) : undefined,
                      hasCaptured: false,
                    };
                    dragActionRef.current = nextAction;
                    setDragAction(nextAction);
                  }
                }}
                onClick={(e) => {
                  if (activeTool === 'edit-text' && (ann.kind === 'text' || ann.kind === 'edit-text')) {
                    e.stopPropagation();
                    if (!isEditing) {
                      openExistingAnnotationForEdit(ann, {
                        clientX: e.clientX,
                        clientY: e.clientY,
                      });
                    }
                  }
                }}
                onDoubleClick={(e) => {
                  if (ann.kind === 'text' || ann.kind === 'edit-text') {
                    e.stopPropagation();
                    openExistingAnnotationForEdit(ann, {
                      clientX: e.clientX,
                      clientY: e.clientY,
                    });
                  }
                }}
                className={`absolute ${
                  isEditing
                    ? 'ring-1 ring-[#EA580C]/55 rounded-[2px] z-20'
                    : isSelected
                      ? `ring-2 ring-[#EA580C] z-20${ann.kind === 'move-region' ? ' shadow-lg' : ''}`
                      : ann.kind === 'redact'
                        ? 'z-[18]'
                        : 'z-10'
                } ${
                  activeTool === 'select'
                    ? 'cursor-move'
                    : activeTool === 'edit-text' && (ann.kind === 'text' || ann.kind === 'edit-text')
                      ? 'cursor-text'
                      : ''
                }`}
                style={{
                  left: `${displayRect.x * 100}%`,
                  top: `${displayRect.y * 100}%`,
                  width: `${displayRect.w * 100}%`,
                  height: `${displayRect.h * 100}%`,
                  transform: dragTranslate
                    ? `translate3d(${dragTranslate.dxPx}px, ${dragTranslate.dyPx}px, 0)`
                    : undefined,
                  willChange: activeOverride ? 'transform' : undefined,
                }}
              >
                {ann.kind === 'redact' && (
                  <div className="w-full h-full redaction-hatch flex items-center justify-center overflow-hidden">
                    <span className="font-mono text-[9px] font-semibold tracking-wider text-red-200 uppercase select-none pointer-events-none px-1 truncate">
                      Burn-In Redact
                    </span>
                  </div>
                )}

                {ann.kind === 'whiteout' && (
                  <div
                    className={`w-full h-full transition-colors ${
                      isSelected ? '' : 'border border-transparent hover:border-blue-400/50'
                    }`}
                    style={{ backgroundColor: ann.backgroundColor || '#FFFFFF' }}
                  />
                )}

                {ann.kind === 'highlight' && (
                  <div
                    className="w-full h-full mix-blend-multiply"
                    style={{
                      backgroundColor: ann.color,
                      opacity: ann.opacity ?? 0.34,
                    }}
                  />
                )}

                {ann.kind === 'rect' && (
                  <div
                    className="w-full h-full"
                    style={{
                      border: `${(ann.strokeWidth ?? 2) * zoom}px solid ${ann.color}`,
                    }}
                  />
                )}

                {(ann.kind === 'text' || ann.kind === 'edit-text') && (() => {
                  const isComparingOriginal =
                    Boolean(ann.isOcrEdit) && comparingOriginalAnnotationId === ann.id;
                  return (
                  <div
                    className={`relative w-full h-full overflow-hidden ${
                      isComparingOriginal ? 'outline-1 outline-dashed outline-[#2563EB]' : ''
                    }`}
                    data-comparing-original={isComparingOriginal ? 'true' : undefined}
                    style={{
                      backgroundColor: isComparingOriginal
                        ? 'transparent'
                        : !isEditing && ann.kind === 'edit-text' && !ann.isOcrEdit
                          ? 'transparent'
                          : ann.kind === 'edit-text' && (ann.backdropDataUrl || ann.renderedPatchDataUrl)
                            ? 'transparent'
                            : ann.kind === 'edit-text'
                              ? ann.backgroundColor || '#FFFFFF'
                              : ann.backgroundColor || 'transparent',
                    }}
                  >
                    {isComparingOriginal ? (
                      <span className="sr-only">Showing original screenshot pixels</span>
                    ) : !isEditing && ann.kind === 'edit-text' && !ann.isOcrEdit ? (
                      <span className="sr-only">{ann.text}</span>
                    ) : !isEditing && ann.kind === 'edit-text' && ann.renderedPatchDataUrl ? (
                      <>
                        <img
                          src={ann.renderedPatchDataUrl}
                          alt=""
                          aria-hidden="true"
                          draggable={false}
                          className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                        />
                        <span className="sr-only">{ann.text}</span>
                      </>
                    ) : (
                      <>
                        {ann.kind === 'edit-text' &&
                          ann.backdropDataUrl &&
                          (!ann.originRect ||
                            (Math.abs(ann.rect.y - ann.originRect.y) < 0.012 &&
                              ann.rect.x <= ann.originRect.x + ann.originRect.w + 0.01 &&
                              ann.rect.x + ann.rect.w >= ann.originRect.x - 0.01)) && (
                            <img
                              src={ann.backdropDataUrl}
                              alt=""
                              aria-hidden="true"
                              draggable={false}
                              className="absolute top-0 object-fill pointer-events-none select-none"
                              style={
                                ann.ocrInkGeometry?.expandableContainer
                                  ? { left: '0%', width: '100%', height: '100%' }
                                  : {
                                      left:
                                        ann.originRect && ann.rect.w > 0
                                          ? `${((ann.originRect.x - ann.rect.x) / ann.rect.w) * 100}%`
                                          : '0%',
                                      width:
                                        ann.originRect && ann.rect.w > 0
                                          ? `${(ann.originRect.w / ann.rect.w) * 100}%`
                                          : '100%',
                                      height:
                                        ann.originRect && ann.rect.h > 0
                                          ? `${(ann.originRect.h / ann.rect.h) * 100}%`
                                          : '100%',
                                    }
                              }
                            />
                          )}
                        {isEditing ? (
                          <textarea
                            autoFocus
                            ref={(el) => {
                              activeTextareaRef.current = el;
                              if (el) {
                                const pending = pendingCaretRef.current;
                                if (pending && pending.id === ann.id) {
                                  pendingCaretRef.current = null;
                                  const clamped = Math.max(0, Math.min(el.value.length, pending.index));
                                  el.focus();
                                  try {
                                    el.setSelectionRange(clamped, clamped);
                                  } catch {
                                    // Ignore non-selectable edge cases
                                  }
                                } else if (
                                  ann.kind === 'text' &&
                                  ann.text === 'New text' &&
                                  document.activeElement !== el
                                ) {
                                  el.focus();
                                  el.select();
                                }
                              }
                            }}
                            aria-label="Edit PDF text content"
                            value={activeLocalDraft ? activeLocalDraft.text : (ann.text ?? '')}
                            onPointerDown={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const nextText = e.target.value;
                              const baseRect = activeLocalDraft ? activeLocalDraft.rect : ann.rect;
                              let workingRect = baseRect;
                              const isParagraphEdit = Boolean(
                                ann.nativeTextGeometry?.isParagraph || ann.ocrInkGeometry?.isParagraph
                              );
                              if (ann.kind === 'edit-text' && isParagraphEdit) {
                                // Lock paragraph column width so typing wraps naturally inside the block's bounds,
                                // growing downward when lines increase and shrinking back to originRect.h when text is removed.
                                const neededH = computeParagraphRequiredHeight(
                                  ann,
                                  nextText,
                                  workingRect.w,
                                  ann.originRect?.h ?? workingRect.h
                                );
                                const clampedH = Math.min(1 - workingRect.y, neededH);
                                if (Math.abs(clampedH - workingRect.h) > 0.002) {
                                  workingRect = {
                                    ...workingRect,
                                    h: clampedH,
                                  };
                                }
                              } else if (ann.kind === 'edit-text') {
                                // Measure real glyph width via Canvas 2D and expand cleanly along the
                                // line's natural alignment (left/center/right) without colliding into
                                // neighboring columns or enclosing UI button/pill borders!
                                if (!nextText.includes('\n')) {
                                  const measuredWidthPt = measureTextWidthPt(
                                    nextText,
                                    ann.fontSize ?? 12,
                                    resolvedFontWeight,
                                    resolvedFontStyle,
                                    fontCss,
                                    resolvedScaleX,
                                    ann.letterSpacingEm ?? 0
                                  );
                                  if (ann.isOcrEdit && ann.ocrInkGeometry) {
                                    const origin = ann.originRect ?? baseRect;
                                    const originMidY = origin.y + origin.h * 0.5;
                                    const expandable = ann.ocrInkGeometry.expandableContainer;
                                    let minSafeX =
                                      !expandable && ann.enclosingContainerNorm
                                        ? ann.enclosingContainerNorm.x + 0.004
                                        : 0.012;
                                    let maxSafeX =
                                      !expandable && ann.enclosingContainerNorm
                                        ? ann.enclosingContainerNorm.x + ann.enclosingContainerNorm.w - 0.004
                                        : 0.988;
                                    for (const peer of textRuns) {
                                      const peerMidY = peer.rect.y + peer.rect.h * 0.5;
                                      if (Math.abs(peerMidY - originMidY) > Math.max(origin.h, peer.rect.h) * 0.65) {
                                        continue;
                                      }
                                      if (peer.rect.x + peer.rect.w <= origin.x + 0.004) {
                                        minSafeX = Math.max(minSafeX, peer.rect.x + peer.rect.w + 0.008);
                                      } else if (peer.rect.x >= origin.x + origin.w - 0.004) {
                                        maxSafeX = Math.min(maxSafeX, peer.rect.x - 0.008);
                                      }
                                    }
                                    workingRect = expandable
                                      ? computeExpandedUiContainerRect({
                                          origContainerNorm: expandable.origContainerNorm,
                                          padLeftNorm: expandable.padLeftNorm,
                                          padRightNorm: expandable.padRightNorm,
                                          measuredNewTextWidthNorm:
                                            measuredWidthPt / Math.max(1, displayDims.width),
                                          expandAnchor: expandable.expandAnchor,
                                          minSafeX,
                                          maxSafeX,
                                        })
                                      : computeAlignedOcrEditRect({
                                          originRect: origin,
                                          inkOffsetXFrac: ann.ocrInkGeometry.inkOffsetXFrac,
                                          inkWFrac: ann.ocrInkGeometry.inkWFrac,
                                          measuredNewTextWidthNorm:
                                            measuredWidthPt / Math.max(1, displayDims.width),
                                          alignment: ann.textAlign ?? 'left',
                                          minSafeX,
                                          maxSafeX,
                                        });
                                  } else {
                                    const safeW = computeSafeEditTextBoxWidth({
                                      originRect: ann.originRect ?? baseRect,
                                      currentRect: baseRect,
                                      measuredTextWidthPt: measuredWidthPt,
                                      pageWidthPt: displayDims.width,
                                      textRuns,
                                    });
                                    if (Math.abs(safeW - baseRect.w) > 0.002) {
                                      workingRect = {
                                        ...baseRect,
                                        w: safeW,
                                      };
                                    }
                                  }
                                }
                                // Grow height cleanly if the user typed a newline OR the box hit a sibling column /
                                // page right margin and genuinely wrapped onto 2+ lines; shrink back to origin height when shortened!
                                const explicitLines = nextText.split('\n').length;
                                const isExpandablePill = Boolean(ann.ocrInkGeometry?.expandableContainer);
                                const measuredLineWidthPt = !nextText.includes('\n')
                                  ? measureTextWidthPt(
                                      nextText,
                                      ann.fontSize ?? 12,
                                      resolvedFontWeight,
                                      resolvedFontStyle,
                                      fontCss,
                                      resolvedScaleX,
                                      ann.letterSpacingEm ?? 0
                                    )
                                  : 0;
                                const boxAvailWidthPt = Math.max(24, workingRect.w * displayDims.width - 4);
                                const wrappedAtBoundary =
                                  !isExpandablePill &&
                                  (workingRect.x + workingRect.w >= 0.955 ||
                                    measuredLineWidthPt > boxAvailWidthPt * 1.02);
                                const domWrapped =
                                  wrappedAtBoundary &&
                                  e.target.scrollHeight > e.target.clientHeight + 4;
                                if (explicitLines > 1 || wrappedAtBoundary || domWrapped) {
                                  const baseMinH = ann.originRect?.h ?? workingRect.h;
                                  const wrappedCalcH = computeParagraphRequiredHeight(
                                    ann,
                                    nextText,
                                    workingRect.w,
                                    baseMinH
                                  );
                                  const neededH = domWrapped
                                    ? Math.max(
                                        wrappedCalcH,
                                        (e.target.scrollHeight + 2) /
                                          Math.max(1, displayDims.height * zoom)
                                      )
                                    : wrappedCalcH;
                                  workingRect = {
                                    ...workingRect,
                                    h: Math.min(1 - workingRect.y, neededH),
                                  };
                                } else if (
                                  !isExpandablePill &&
                                  ann.originRect &&
                                  workingRect.h > ann.originRect.h + 0.004
                                ) {
                                  workingRect = {
                                    ...workingRect,
                                    h: ann.originRect.h,
                                  };
                                }
                              } else {
                                workingRect = computeAutoExpandedTextRect({
                                  rect: workingRect,
                                  text: nextText,
                                  fontSizePt: ann.fontSize ?? 12,
                                  pageWidthPt: displayDims.width,
                                  pageHeightPt: displayDims.height,
                                });
                              }

                              const heightChanged = Math.abs(workingRect.h - baseRect.h) > 0.002;
                              // Zero-lag Notepad typing: update local draft synchronously without re-rendering App.tsx!
                              const nextDraft = { id: ann.id, text: nextText, rect: workingRect };
                              localDraftRef.current = nextDraft;
                              setLocalDraft(nextDraft);
                              // Flush faster (45ms) when paragraph height grows/shrinks so Level 2 column reflow feels instantaneous
                              scheduleDraftFlush(heightChanged ? 45 : 160);
                            }}
                            onBlur={() => {
                              // Always read the freshest draft & annotation snapshot so concurrent toolbar edits are never lost
                              const activeDraft =
                                localDraftRef.current?.id === ann.id ? localDraftRef.current : null;
                              const latest = annotationsRef.current.find((a) => a.id === ann.id) ?? ann;
                              const finalText = activeDraft ? activeDraft.text : (latest.text ?? '');
                              if (
                                latest.kind === 'text' &&
                                finalText.trim() === '' &&
                                !latest.backgroundColor
                              ) {
                                if (draftFlushTimerRef.current !== null) {
                                  window.clearTimeout(draftFlushTimerRef.current);
                                  draftFlushTimerRef.current = null;
                                }
                                localDraftRef.current = null;
                                setLocalDraft(null);
                                onDeleteAnnotation(latest.id);
                              } else if (activeDraft) {
                                flushLocalDraftNow({
                                  commitHistory: true,
                                  recompositeOcr: true,
                                  clearDraft: true,
                                });
                              } else {
                                updateAnnotationWithOcrRecomposite(
                                  latest,
                                  { text: finalText },
                                  true,
                                  true
                                );
                              }
                              setEditingTextId((prev) => (prev === ann.id ? null : prev));
                            }}
                            onKeyDown={(e) => {
                              const ta = e.currentTarget;
                              const curText = ta.value;
                              const curRect = activeLocalDraft ? activeLocalDraft.rect : ann.rect;
                              const isMultilineBlock = Boolean(
                                ann.nativeTextGeometry?.isParagraph ||
                                  ann.ocrInkGeometry?.isParagraph ||
                                  curText.includes('\n') ||
                                  ann.kind === 'text'
                              );
                              const measureLocal = (str: string) =>
                                measureTextWidthPt(
                                  str,
                                  ann.fontSize ?? 12,
                                  resolvedFontWeight,
                                  resolvedFontStyle,
                                  fontCss,
                                  resolvedScaleX,
                                  ann.letterSpacingEm ?? 0
                                );

                              if (e.key === 'Tab') {
                                e.preventDefault();
                                e.stopPropagation();
                                const moved = navigateFromActiveTextEditor(
                                  ann,
                                  curRect,
                                  e.shiftKey ? 'prev' : 'next'
                                );
                                if (!moved) {
                                  commitAndCloseInlineEdit(false);
                                }
                                return;
                              }

                              if (
                                (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
                                !e.shiftKey &&
                                !e.altKey &&
                                !e.ctrlKey &&
                                !e.metaKey
                              ) {
                                const caretPos = ta.selectionStart ?? curText.length;
                                const edge = getCaretVisualLineEdge({
                                  text: curText,
                                  caretIndex: caretPos,
                                  boxWidthPt: Math.max(12, curRect.w * displayDims.width),
                                  fontSizePt: ann.fontSize ?? 12,
                                  isMultiline: isMultilineBlock,
                                  measureWidthPt: measureLocal,
                                });
                                if (
                                  (e.key === 'ArrowDown' && edge.onLastLine) ||
                                  (e.key === 'ArrowUp' && edge.onFirstLine)
                                ) {
                                  const caretXNorm = computeCaretXNormFromIndex({
                                    text: curText,
                                    caretIndex: caretPos,
                                    rect: curRect,
                                    fontSizePt: ann.fontSize ?? 12,
                                    pageWidthPt: displayDims.width,
                                    textAlign: ann.textAlign,
                                    isMultiline: isMultilineBlock,
                                    measureWidthPt: measureLocal,
                                  });
                                  const moved = navigateFromActiveTextEditor(
                                    ann,
                                    curRect,
                                    e.key === 'ArrowDown' ? 'down' : 'up',
                                    caretXNorm
                                  );
                                  if (moved) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    return;
                                  }
                                }
                              }

                              if (
                                e.key === 'Backspace' &&
                                curText.length === 0 &&
                                (ta.selectionStart ?? 0) === 0 &&
                                (ta.selectionEnd ?? 0) === 0
                              ) {
                                const moved = navigateFromActiveTextEditor(ann, curRect, 'prev');
                                if (moved) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (ann.kind === 'text' && !ann.backgroundColor) {
                                    onDeleteAnnotation(ann.id);
                                  }
                                  return;
                                }
                              }

                              if (
                                e.key === 'Escape' ||
                                (e.key === 'Enter' && (e.ctrlKey || e.metaKey))
                              ) {
                                e.preventDefault();
                                e.stopPropagation();
                                commitAndCloseInlineEdit(e.key === 'Escape' || !ann.isOcrEdit);
                                return;
                              }

                              if (
                                e.key === 'Enter' &&
                                !e.shiftKey &&
                                ann.kind === 'edit-text' &&
                                !ann.nativeTextGeometry?.isParagraph &&
                                !ann.ocrInkGeometry?.isParagraph
                              ) {
                                e.preventDefault();
                                e.stopPropagation();
                                const moved = navigateFromActiveTextEditor(
                                  ann,
                                  curRect,
                                  'down',
                                  curRect.x + 0.002
                                );
                                if (!moved) {
                                  commitAndCloseInlineEdit(!ann.isOcrEdit);
                                }
                              }
                            }}
                            className={`relative z-[1] h-full resize-none bg-transparent focus:outline-none ${
                              ann.kind === 'edit-text'
                                ? 'py-0 antialiased'
                                : 'px-1 py-0.5 leading-snug'
                            }`}
                            style={{
                              width: resolvedScaleX !== 1 ? `${100 / resolvedScaleX}%` : '100%',
                              caretColor: '#EA580C',
                              paddingTop:
                                ann.kind === 'edit-text' && ann.ocrInkGeometry?.expandableContainer
                                  ? `${Math.max(
                                      0,
                                      Math.round(
                                        ann.ocrInkGeometry.inkOffsetYFrac *
                                          displayRect.h *
                                          pageSizePx.height
                                      ) - 2
                                    )}px`
                                  : undefined,
                              paddingLeft:
                                ann.kind === 'edit-text' && (ann.textAlign ?? 'left') === 'left'
                                  ? `${(ann.nativeTextGeometry?.textOffsetXPt ?? 1) * zoom}px`
                                  : undefined,
                              textAlign: ann.textAlign ?? 'left',
                              fontSize: `${(ann.fontSize ?? 12) * zoom}px`,
                              lineHeight:
                                ann.kind === 'edit-text'
                                  ? (ann.ocrInkGeometry?.lineHeightRatio ??
                                    ann.nativeTextGeometry?.lineHeightRatio ??
                                    1.16)
                                  : undefined,
                              fontFamily: fontCss,
                              fontWeight: resolvedFontWeight,
                              fontStyle: resolvedFontStyle,
                              letterSpacing: resolvedLetterSpacing,
                              transform: resolvedScaleX !== 1 ? `scaleX(${resolvedScaleX})` : undefined,
                              transformOrigin:
                                resolvedScaleX !== 1
                                  ? ann.textAlign === 'right'
                                    ? 'right top'
                                    : ann.textAlign === 'center'
                                      ? 'center top'
                                      : 'left top'
                                  : undefined,
                              color: ann.color,
                            }}
                          />
                        ) : (() => {
                          const textRotDeg = ((((ann.rotationDeg ?? 0) % 360) + 360) % 360) as
                            | 0
                            | 90
                            | 180
                            | 270;
                          const boxWpx = ann.rect.w * pageSizePx.width;
                          const boxHpx = ann.rect.h * pageSizePx.height;
                          const rotStyle: React.CSSProperties =
                            textRotDeg === 90
                              ? {
                                  position: 'absolute',
                                  left: '100%',
                                  top: 0,
                                  width: `${boxHpx}px`,
                                  height: `${boxWpx}px`,
                                  transform: `rotate(90deg)${resolvedScaleX !== 1 ? ` scaleX(${resolvedScaleX})` : ''}`,
                                  transformOrigin: '0 0',
                                }
                              : textRotDeg === 180
                                ? {
                                    width: resolvedScaleX !== 1 ? `${100 / resolvedScaleX}%` : '100%',
                                    height: '100%',
                                    transform: `rotate(180deg)${resolvedScaleX !== 1 ? ` scaleX(${resolvedScaleX})` : ''}`,
                                    transformOrigin: 'center center',
                                  }
                                : textRotDeg === 270
                                  ? {
                                      position: 'absolute',
                                      left: 0,
                                      top: '100%',
                                      width: `${boxHpx}px`,
                                      height: `${boxWpx}px`,
                                      transform: `rotate(-90deg)${resolvedScaleX !== 1 ? ` scaleX(${resolvedScaleX})` : ''}`,
                                      transformOrigin: '0 0',
                                    }
                                  : {
                                      width: resolvedScaleX !== 1 ? `${100 / resolvedScaleX}%` : '100%',
                                      transform:
                                        resolvedScaleX !== 1 ? `scaleX(${resolvedScaleX})` : undefined,
                                      transformOrigin: resolvedScaleX !== 1 ? 'left top' : undefined,
                                    };
                          return (
                            <div
                              className={`relative z-[1] h-full whitespace-pre-wrap break-words overflow-hidden ${
                                ann.kind === 'edit-text'
                                  ? 'px-[1px] py-0 leading-[1.14]'
                                  : 'px-1 py-0.5 leading-snug'
                              }`}
                              style={{
                                ...rotStyle,
                                textAlign: ann.textAlign ?? 'left',
                                fontSize: `${(ann.fontSize ?? 12) * zoom}px`,
                                fontFamily: fontCss,
                                fontWeight: resolvedFontWeight,
                                fontStyle: resolvedFontStyle,
                                letterSpacing: resolvedLetterSpacing,
                                color: ann.color,
                              }}
                            >
                              {ann.text}
                            </div>
                          );
                        })()}
                      </>
                    )}
                  </div>
                  );
                })()}

                {ann.kind === 'check' && (
                  <svg viewBox="0 0 24 24" className="w-full h-full pointer-events-none">
                    <path
                      d="M4 12.5 L10 19 L20.5 4.5"
                      fill="none"
                      stroke={ann.color}
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}

                {ann.kind === 'cross' && (
                  <svg viewBox="0 0 24 24" className="w-full h-full pointer-events-none">
                    <path
                      d="M5 5 L19 19 M19 5 L5 19"
                      fill="none"
                      stroke={ann.color}
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  </svg>
                )}

                {(ann.kind === 'signature' || ann.kind === 'image') && ann.imageDataUrl && (
                  <img
                    src={ann.imageDataUrl}
                    alt={ann.kind === 'signature' ? 'Placed PDF signature' : 'Inserted image'}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className={`w-full h-full pointer-events-none ${
                      ann.id.startsWith('ann-erase-') ? 'object-fill select-none' : 'object-contain'
                    }`}
                  />
                )}

                {ann.kind === 'move-region' && ann.imageDataUrl && (
                  <img
                    src={ann.imageDataUrl}
                    alt="Moved document region"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="w-full h-full object-fill pointer-events-none select-none"
                  />
                )}

                {/* Bottom-Right Resize Handle */}
                {isSelected && ann.kind !== 'ink' && (
                  <button
                    type="button"
                    aria-label="Resize annotation"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      overlayRectRef.current = overlayRef.current?.getBoundingClientRect() ?? null;
                      const startPointer = getNormalizedPointer(e.clientX, e.clientY, true);
                      overlayRef.current?.setPointerCapture(e.pointerId);
                      const nextAction: DragAction = {
                        type: 'resize',
                        annId: ann.id,
                        startPointer,
                        initialRect: { ...ann.rect },
                      };
                      dragActionRef.current = nextAction;
                      setDragAction(nextAction);
                    }}
                    className="w-5 h-5 -right-2.5 -bottom-2.5 md:w-3 md:h-3 md:-right-1.5 md:-bottom-1.5 bg-white border-2 border-[#EA580C] rounded-[3px] md:rounded-[2px] absolute cursor-nwse-resize"
                  />
                )}
              </div>
            );
          })}

          {/* Floating Quick-Action Toolbar right above selected item (desktop) */}
          {selectedAnn && !dragAction && (() => {
            const topPx = selectedAnn.rect.y * pageSizePx.height;
            const bottomPx = (selectedAnn.rect.y + selectedAnn.rect.h) * pageSizePx.height;
            const toolbarTopPx =
              topPx >= 44
                ? topPx - 40
                : bottomPx + 44 <= pageSizePx.height
                  ? bottomPx + 8
                  : 8;
            const estToolbarWidth =
              selectedAnn.kind === 'edit-text'
                ? 600
                : selectedAnn.kind === 'text'
                  ? 480
                  : selectedAnn.kind === 'move-region'
                    ? 240
                    : 185;
            const maxLeftPx = Math.max(6, pageSizePx.width - estToolbarWidth - 6);
            const clampedLeftPx = Math.max(
              6,
              Math.min(maxLeftPx, selectedAnn.rect.x * pageSizePx.width)
            );
            return (
            <div
              role="toolbar"
              aria-label="Quick edit selected layer"
              onPointerDown={(e) => e.stopPropagation()}
              className="hidden md:flex absolute z-30 bg-[#111827] text-white rounded-md shadow-xl border border-white/25 ring-1 ring-black/40 px-1.5 py-1 items-center gap-1 whitespace-nowrap overflow-x-auto"
              style={{
                left: `${Math.round(clampedLeftPx)}px`,
                top: `${Math.round(toolbarTopPx)}px`,
                maxWidth: 'calc(100% - 12px)',
              }}
            >
              {selectedAnn.kind === 'whiteout' && (
                <>
                  <label
                    title={`Patch fill color: ${selectedAnn.backgroundColor || '#FFFFFF'} (click to customize)`}
                    className="relative w-4 h-4 rounded-full border border-white/75 overflow-hidden cursor-pointer shrink-0 ring-1 ring-white/25 mx-0.5"
                    style={{ backgroundColor: selectedAnn.backgroundColor || '#FFFFFF' }}
                  >
                    <input
                      type="color"
                      aria-label="Whiteout patch fill color"
                      value={
                        /^#[0-9a-fA-F]{6}$/.test(selectedAnn.backgroundColor || '')
                          ? selectedAnn.backgroundColor!
                          : '#FFFFFF'
                      }
                      onChange={(e) => {
                        const hex = e.target.value.toUpperCase();
                        onUpdateAnnotation(
                          selectedAnn.id,
                          { color: hex, backgroundColor: hex },
                          true
                        );
                      }}
                      className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                    />
                  </label>
                  <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />
                </>
              )}

              {(selectedAnn.kind === 'highlight' ||
                selectedAnn.kind === 'rect' ||
                selectedAnn.kind === 'ink' ||
                selectedAnn.kind === 'check' ||
                selectedAnn.kind === 'cross') && (
                <>
                  <label
                    title={`Color: ${selectedAnn.color} (click to change)`}
                    className="relative w-4 h-4 rounded-full border border-white/75 overflow-hidden cursor-pointer shrink-0 ring-1 ring-white/25 mx-0.5"
                    style={{ backgroundColor: selectedAnn.color }}
                  >
                    <input
                      type="color"
                      aria-label="Selected layer color"
                      value={
                        /^#[0-9a-fA-F]{6}$/.test(selectedAnn.color)
                          ? selectedAnn.color
                          : '#111827'
                      }
                      onChange={(e) => {
                        onUpdateAnnotation(
                          selectedAnn.id,
                          { color: e.target.value.toUpperCase() },
                          true
                        );
                      }}
                      className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                    />
                  </label>
                  <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />
                </>
              )}

              {(selectedAnn.kind === 'text' || selectedAnn.kind === 'edit-text') && (
                <>
                  {selectedAnn.kind === 'edit-text' && (() => {
                    const activeFontCatalog = getActiveMatcherFontCatalog();
                    return (
                    <>
                      <select
                        aria-label="Matched font family"
                        title={
                          selectedAnn.matchedFontConfidence
                            ? `Auto-matched ${selectedAnn.matchedFontLabel ?? 'font'} (${Math.round(selectedAnn.matchedFontConfidence * 100)}% visual match)`
                            : 'Select font family'
                        }
                        value={selectedAnn.matchedFontCss ?? activeFontCatalog[0].cssFamily}
                        onChange={(e) => {
                          const css = e.target.value;
                          const alt = selectedAnn.matchedFontAlternatives?.find(
                            (a) => a.cssFamily === css
                          );
                          const cat = activeFontCatalog.find((c) => c.cssFamily === css);
                          const patch: Partial<PdfAnnotation> = {
                            matchedFontCss: css,
                            matchedFontLabel: alt?.label ?? cat?.label ?? 'Custom',
                            fontFamily: alt?.pdfFallback ?? cat?.pdfFallback ?? 'sans',
                            ocrInkGeometry: selectedAnn.ocrInkGeometry
                              ? { ...selectedAnn.ocrInkGeometry, strokeDelta: 0 }
                              : undefined,
                          };
                          const onDemandEntry = cat
                            ? EVERYDAY_FONT_INDEX.find(
                                (f) => f.id === cat.id && f.googleFamilySpec && !f.preloaded
                              )
                            : undefined;
                          if (onDemandEntry) {
                            void ensureFontsLoadedOnDemand(
                              [onDemandEntry],
                              selectedAnn.text || 'Ag',
                              1400
                            ).then(() => {
                              updateAnnotationWithOcrRecomposite(selectedAnn, patch, true, false);
                            });
                          } else {
                            updateAnnotationWithOcrRecomposite(selectedAnn, patch, true, false);
                          }
                        }}
                        className="h-6 max-w-[138px] bg-white/10 text-slate-100 text-[11px] rounded px-1.5 pr-1 border border-white/15 focus:outline-none focus:border-blue-400 cursor-pointer"
                      >
                        {selectedAnn.matchedFontCss &&
                          !activeFontCatalog.some((c) => c.cssFamily === selectedAnn.matchedFontCss) &&
                          !(selectedAnn.matchedFontAlternatives ?? []).some(
                            (a) => a.cssFamily === selectedAnn.matchedFontCss
                          ) && (
                            <optgroup label="Document Font" className="bg-[#111827] text-slate-200">
                              <option
                                value={selectedAnn.matchedFontCss}
                                className="bg-[#111827] text-white"
                              >
                                {selectedAnn.matchedFontLabel || 'Document Font'}
                              </option>
                            </optgroup>
                          )}
                        {selectedAnn.matchedFontAlternatives &&
                          selectedAnn.matchedFontAlternatives.length > 0 && (
                            <optgroup label="Best Visual Matches" className="bg-[#111827] text-slate-200">
                              {selectedAnn.matchedFontAlternatives.map((alt) => (
                                <option
                                  key={`alt-${alt.cssFamily}-${alt.weight}-${alt.style}`}
                                  value={alt.cssFamily}
                                  className="bg-[#111827] text-white"
                                >
                                  {alt.label} ({Math.round(alt.score * 100)}%)
                                </option>
                              ))}
                            </optgroup>
                          )}
                        <optgroup label="All Fonts" className="bg-[#111827] text-slate-200">
                          {activeFontCatalog.map((cat) => (
                            <option
                              key={`cat-${cat.id}`}
                              value={cat.cssFamily}
                              className="bg-[#111827] text-white"
                            >
                              {cat.label}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />
                    </>
                    );
                  })()}

                  <button
                    type="button"
                    aria-label="Decrease font size"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const curr = selectedAnn.fontSize ?? 12;
                      const step = curr <= 14 ? 0.5 : 1;
                      const nextSize = Math.max(4, Math.round((curr - step) * 10) / 10);
                      updateAnnotationWithOcrRecomposite(
                        selectedAnn,
                        { fontSize: nextSize },
                        true,
                        false
                      );
                    }}
                    className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-white/15"
                  >
                    <Minus className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <span className="font-mono text-[11px] tabular-nums px-0.5 text-slate-200">
                    {Number((selectedAnn.fontSize ?? 12).toFixed(1))}pt
                  </span>
                  <button
                    type="button"
                    aria-label="Increase font size"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const curr = selectedAnn.fontSize ?? 12;
                      const step = curr < 14 ? 0.5 : 1;
                      const nextSize = Math.min(144, Math.round((curr + step) * 10) / 10);
                      updateAnnotationWithOcrRecomposite(
                        selectedAnn,
                        { fontSize: nextSize },
                        true,
                        false
                      );
                    }}
                    className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-white/15"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                  </button>

                  <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />

                  <button
                    type="button"
                    aria-label="Toggle bold text"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const nextBold = selectedAnn.fontWeight !== 'bold';
                      updateAnnotationWithOcrRecomposite(
                        selectedAnn,
                        {
                          fontWeight: nextBold ? 'bold' : 'normal',
                          fontWeightNumeric: nextBold ? 700 : 400,
                        },
                        true,
                        false
                      );
                    }}
                    className={`h-6 px-1.5 rounded text-[11px] font-bold ${
                      selectedAnn.fontWeight === 'bold'
                        ? 'bg-[#EA580C] text-white'
                        : 'hover:bg-white/15 text-slate-200'
                    }`}
                  >
                    B
                  </button>

                  <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />

                  {(['left', 'center', 'right'] as ScreenshotTextAlign[]).map((alignOpt) => {
                    const isActiveAlign = (selectedAnn.textAlign ?? 'left') === alignOpt;
                    const Icon =
                      alignOpt === 'left'
                        ? AlignLeft
                        : alignOpt === 'center'
                          ? AlignCenter
                          : AlignRight;
                    return (
                      <button
                        key={alignOpt}
                        type="button"
                        aria-label={`Align text ${alignOpt}`}
                        aria-pressed={isActiveAlign}
                        title={`Align ${alignOpt}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          let nextRect = selectedAnn.rect;
                          if (selectedAnn.isOcrEdit && selectedAnn.ocrInkGeometry && selectedAnn.originRect) {
                            const mw = measureTextWidthPt(
                              selectedAnn.text ?? '',
                              selectedAnn.fontSize ?? 12,
                              selectedAnn.fontWeightNumeric ?? (selectedAnn.fontWeight === 'bold' ? 700 : 400),
                              selectedAnn.fontStyle ?? 'normal',
                              selectedAnn.matchedFontCss ?? 'Arial, sans-serif',
                              selectedAnn.fontScaleX ?? 1,
                              selectedAnn.letterSpacingEm ?? 0
                            );
                            nextRect = computeAlignedOcrEditRect({
                              originRect: selectedAnn.originRect,
                              inkOffsetXFrac: selectedAnn.ocrInkGeometry.inkOffsetXFrac,
                              inkWFrac: selectedAnn.ocrInkGeometry.inkWFrac,
                              measuredNewTextWidthNorm: mw / Math.max(1, displayDims.width),
                              alignment: alignOpt,
                              minSafeX: selectedAnn.enclosingContainerNorm
                                ? selectedAnn.enclosingContainerNorm.x + 0.004
                                : 0.008,
                              maxSafeX: selectedAnn.enclosingContainerNorm
                                ? selectedAnn.enclosingContainerNorm.x +
                                  selectedAnn.enclosingContainerNorm.w -
                                  0.004
                                : 0.992,
                            });
                          }
                          updateAnnotationWithOcrRecomposite(
                            selectedAnn,
                            { textAlign: alignOpt, rect: nextRect },
                            true,
                            false
                          );
                        }}
                        className={`h-6 w-6 inline-flex items-center justify-center rounded ${
                          isActiveAlign
                            ? 'bg-[#EA580C] text-white'
                            : 'hover:bg-white/15 text-slate-200'
                        }`}
                      >
                        <Icon className="w-3 h-3" aria-hidden="true" />
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    aria-label="Toggle italic text"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const nextItalic = selectedAnn.fontStyle !== 'italic';
                      updateAnnotationWithOcrRecomposite(
                        selectedAnn,
                        {
                          fontStyle: nextItalic ? 'italic' : 'normal',
                        },
                        true,
                        false
                      );
                    }}
                    className={`h-6 px-1.5 rounded text-[11px] italic font-serif ${
                      selectedAnn.fontStyle === 'italic'
                        ? 'bg-[#EA580C] text-white'
                        : 'hover:bg-white/15 text-slate-200'
                    }`}
                  >
                    I
                  </button>

                  <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />

                  <div className="flex items-center gap-1 px-0.5">
                    {QUICK_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Quick color ${hex}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          updateAnnotationWithOcrRecomposite(
                            selectedAnn,
                            { color: hex },
                            true,
                            false
                          )
                        }
                        className={`w-3.5 h-3.5 rounded-full border ${
                          selectedAnn.color.toLowerCase() === hex.toLowerCase()
                            ? 'border-white ring-1 ring-[#FB923C]'
                            : 'border-white/40'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <label
                      title={`Current color: ${selectedAnn.color} (click to pick custom)`}
                      className="relative w-4 h-4 rounded-full border border-white/70 overflow-hidden cursor-pointer shrink-0 ring-1 ring-white/25"
                      style={{ backgroundColor: selectedAnn.color }}
                    >
                      <input
                        type="color"
                        aria-label="Pick custom text color"
                        value={/^#[0-9a-fA-F]{6}$/.test(selectedAnn.color) ? selectedAnn.color : '#111827'}
                        onChange={(e) =>
                          updateAnnotationWithOcrRecomposite(
                            selectedAnn,
                            { color: e.target.value.toUpperCase() },
                            true,
                            false
                          )
                        }
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                      />
                    </label>
                    {selectedAnn.originalColor &&
                      selectedAnn.originalColor.toLowerCase() !== selectedAnn.color.toLowerCase() && (
                        <button
                          type="button"
                          aria-label="Restore original text color"
                          title={`Restore original color (${selectedAnn.originalColor})`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() =>
                            updateAnnotationWithOcrRecomposite(
                              selectedAnn,
                              { color: selectedAnn.originalColor! },
                              true,
                              false
                            )
                          }
                          className="h-5 px-1 rounded hover:bg-white/15 text-slate-200 inline-flex items-center gap-0.5 text-[10px]"
                        >
                          <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                        </button>
                      )}
                  </div>

                  {editingTextId === selectedAnn.id && (
                    <>
                      <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />
                      <button
                        type="button"
                        aria-label="Save text edit"
                        title={
                          selectedAnn.isOcrEdit
                            ? 'Apply text & preview matched pixels (click outside or Esc to deselect)'
                            : 'Save & close (Enter or click anywhere outside)'
                        }
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => commitAndCloseInlineEdit(!selectedAnn.isOcrEdit)}
                        className="h-6 px-2 rounded bg-[#EA580C] hover:bg-[#F97316] text-white text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                        <span>Done</span>
                      </button>
                    </>
                  )}

                  {selectedAnn.isOcrEdit &&
                    selectedAnn.sourceCropDataUrl &&
                    onSetComparingOriginalAnnotationId && (
                      <>
                        <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />
                        <button
                          type="button"
                          aria-label="Hold to compare original screenshot pixels"
                          aria-pressed={comparingOriginalAnnotationId === selectedAnn.id}
                          title="Hold to compare with original screenshot"
                          onMouseDown={(e) => e.preventDefault()}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onSetComparingOriginalAnnotationId(selectedAnn.id);
                          }}
                          onPointerUp={() => onSetComparingOriginalAnnotationId(null)}
                          onPointerLeave={() => {
                            if (comparingOriginalAnnotationId === selectedAnn.id) {
                              onSetComparingOriginalAnnotationId(null);
                            }
                          }}
                          onPointerCancel={() => onSetComparingOriginalAnnotationId(null)}
                          onKeyDown={(e) => {
                            if (e.key === ' ' || e.key === 'Enter') {
                              e.preventDefault();
                              onSetComparingOriginalAnnotationId(
                                comparingOriginalAnnotationId === selectedAnn.id ? null : selectedAnn.id
                              );
                            }
                          }}
                          className={`h-6 px-1.5 inline-flex items-center justify-center gap-1 rounded text-[10px] font-medium transition-colors ${
                            comparingOriginalAnnotationId === selectedAnn.id
                              ? 'bg-[#EA580C] text-white'
                              : 'hover:bg-white/15 text-slate-200'
                          }`}
                        >
                          <Eye className="w-3 h-3" aria-hidden="true" />
                          <span>Orig</span>
                        </button>
                      </>
                    )}

                  <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />
                </>
              )}

              <button
                type="button"
                aria-label="Duplicate selected item"
                title="Duplicate (Ctrl+D)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onDuplicateAnnotation(selectedAnn.id)}
                className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-white/15 text-slate-200"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-label="Delete selected item"
                title="Delete"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onDeleteAnnotation(selectedAnn.id)}
                className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-red-500/30 text-red-300"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
              </button>

              {editingTextId !== selectedAnn.id && (
                <>
                  <span className="w-px h-3.5 bg-white/20 mx-0.5" aria-hidden="true" />
                  <button
                    type="button"
                    aria-label="Finish editing selection"
                    title="Close & deselect (Esc)"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitAndCloseInlineEdit(true)}
                    className="h-6 px-2 rounded bg-white/15 hover:bg-white/25 text-white text-[11px] font-medium inline-flex items-center gap-1"
                  >
                    <Check className="w-3 h-3" aria-hidden="true" />
                    <span>Done</span>
                  </button>
                </>
              )}
            </div>
            );
          })()}

          {/* Live Smart Snap-to-Element Hover Preview (Move Area & Magic Erase) */}
          {!dragAction &&
            snapHoverElement?.found &&
            (activeTool === 'move-region' || activeTool === 'magic-erase') && (
              <div
                data-snap-element-preview="true"
                data-snap-kind={snapHoverElement.kind}
                aria-hidden="true"
                className="absolute pointer-events-none z-[26] border-2 border-dashed border-[#2563EB] bg-[#2563EB]/10 rounded-[3px] transition-[left,top,width,height] duration-75"
                style={{
                  left: `${snapHoverElement.rectNorm.x * 100}%`,
                  top: `${snapHoverElement.rectNorm.y * 100}%`,
                  width: `${snapHoverElement.rectNorm.w * 100}%`,
                  height: `${snapHoverElement.rectNorm.h * 100}%`,
                }}
              >
                <span className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-[#111827]/90 text-white text-[10px] font-medium whitespace-nowrap shadow-xs">
                  {activeTool === 'magic-erase' ? 'Click to remove' : 'Click to lift'}
                </span>
              </div>
            )}

          {/* Active Box Marquee Preview */}
          {previewBox && (
            <div
              data-testid="active-drag-marquee"
              aria-hidden="true"
              className={`absolute pointer-events-none z-[28] ${
                activeTool === 'redact'
                  ? 'redaction-hatch border border-red-500'
                  : activeTool === 'whiteout'
                    ? 'bg-blue-500/12 border-2 border-dashed border-blue-500 rounded-[2px]'
                    : activeTool === 'magic-erase' || activeTool === 'move-region'
                      ? 'bg-[#2563EB]/15 border-2 border-dashed border-[#2563EB] rounded-[2px]'
                      : activeTool === 'highlight'
                        ? 'mix-blend-multiply'
                        : 'border-2'
              }`}
              style={{
                left: `${previewBox.x * 100}%`,
                top: `${previewBox.y * 100}%`,
                width: `${previewBox.w * 100}%`,
                height: `${previewBox.h * 100}%`,
                backgroundColor:
                  activeTool === 'highlight'
                    ? styleState.color === '#111827'
                      ? '#FACC15'
                      : styleState.color
                    : undefined,
                opacity: activeTool === 'highlight' ? 0.34 : undefined,
                borderColor: activeTool === 'rect' ? styleState.color : undefined,
              }}
            />
          )}

          {/* Live Magic Erase Processing Pulse */}
          {magicEraseBusyRect && (
            <div
              aria-live="polite"
              className="absolute pointer-events-none z-30 bg-[#2563EB]/20 border-2 border-[#2563EB] rounded-[2px] animate-pulse flex items-center justify-center"
              style={{
                left: `${magicEraseBusyRect.x * 100}%`,
                top: `${magicEraseBusyRect.y * 100}%`,
                width: `${magicEraseBusyRect.w * 100}%`,
                height: `${magicEraseBusyRect.h * 100}%`,
              }}
            >
              <span className="px-1.5 py-0.5 rounded bg-[#111827]/90 text-white text-[10px] font-medium whitespace-nowrap">
                Rebuilding...
              </span>
            </div>
          )}

          {/* Interactive 8-Handle Crop Frame (rendered above annotations on the active page) */}
          {activeTool === 'crop' && isActivePage && onApplyCrop && onCancelCrop && (
            <PageCropOverlay
              pageWidthPt={displayDims.width}
              pageHeightPt={displayDims.height}
              totalPages={totalPages}
              onApplyCrop={(cropRect, applyToAll) => onApplyCrop(page.id, cropRect, applyToAll)}
              onCancel={onCancelCrop}
            />
          )}
        </div>
      </div>

      <p className="mt-2 font-mono text-[10px] sm:text-[11px] text-[#6B7280] tabular-nums text-center select-none">
        Page {pageNumber} of {totalPages} · {Math.round(displayDims.width)} ×{' '}
        {Math.round(displayDims.height)} pt
        {canvasBoxKey && (
          <span className="text-[#1D4ED8] font-medium"> · Cropped / Resized</span>
        )}
        {pageNumber === 1 && (
          <>
            <span className="hidden md:inline">
              {' '}
              · Double-click any text to edit · Ctrl+Scroll to zoom
            </span>
            <span className="md:hidden"> · Pinch to zoom</span>
          </>
        )}
      </p>
    </div>
  );
});
