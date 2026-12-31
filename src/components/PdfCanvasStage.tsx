import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScanText, Sparkles, Upload } from 'lucide-react';
import type {
  AcroFormFieldItem,
  EditorTool,
  ExtractedTextRun,
  FormStampType,
  NormalizedRect,
  PdfAnnotation,
  PdfPageItem,
  SavedSignature,
  SearchMatch,
} from '../pdf/types';
import { computeVisiblePageWindow } from '../pdf/textLayout';
import { getPageTextRunsCacheKey } from '../pdf/pageCanvas';
import { PdfPageSheet } from './PdfPageSheet';
import type { ToolStyleState } from './ToolRibbon';

const EMPTY_ANNOTATIONS: PdfAnnotation[] = [];
const EMPTY_RUNS: ExtractedTextRun[] = [];
const EMPTY_MATCHES: SearchMatch[] = [];

export interface ScrollToPageRequest {
  pageId: string;
  seq: number;
}

interface PdfCanvasStageProps {
  stageContainerRef: React.RefObject<HTMLElement | null>;
  pages: PdfPageItem[];
  activePageId: string | null;
  scrollRequest: ScrollToPageRequest | null;
  onVisiblePageChange: (pageId: string) => void;
  sourceFiles: Record<string, Uint8Array>;
  zoom: number;
  onWheelZoom: (deltaY: number) => void;
  onSetZoom?: (nextZoom: number) => void;
  activeTool: EditorTool;
  activeFormStamp: FormStampType;
  styleState: ToolStyleState;
  annotations: PdfAnnotation[];
  textRunsByPage: Record<string, ExtractedTextRun[]>;
  searchMatches: SearchMatch[];
  selectedAnnotationId: string | null;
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
  onDropPdfFile: (file: File) => void;
  onOpenPdfClick: () => void;
  onNewBlankClick: () => void;
  onImagesToPdfClick: () => void;
  onLoadSampleClick: () => void;
  formFields: AcroFormFieldItem[];
  formValues: Record<string, string | boolean>;
  onChangeFormValue: (name: string, value: string | boolean) => void;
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
  onRunLocalOcr: (pageId?: string) => void;
  aiTask: {
    kind: 'ocr' | 'magic-erase' | 'move-region';
    pageId: string;
    stage: string;
    percent: number;
    rect?: NormalizedRect;
  } | null;
  wasSessionWiped?: boolean;
  onOpenLegalRoute?: (route: 'tools' | 'guides' | 'privacy' | 'terms' | 'security') => void;
}

export const PdfCanvasStage = memo(function PdfCanvasStage({
  stageContainerRef,
  pages,
  activePageId,
  scrollRequest,
  onVisiblePageChange,
  sourceFiles,
  zoom,
  onWheelZoom,
  onSetZoom,
  activeTool,
  activeFormStamp,
  styleState,
  annotations,
  textRunsByPage,
  searchMatches,
  selectedAnnotationId,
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
  onDropPdfFile,
  onOpenPdfClick,
  onNewBlankClick,
  onImagesToPdfClick,
  onLoadSampleClick,
  formFields,
  formValues,
  onChangeFormValue,
  registerPageCanvas,
  whiteoutFillMode = 'auto',
  groupParagraphs = true,
  comparingOriginalAnnotationId = null,
  onSetComparingOriginalAnnotationId,
  onMagicEraseRegion,
  onMoveRegion,
  onApplyCrop,
  onCancelCrop,
  onRunLocalOcr,
  aiTask,
  wasSessionWiped = false,
  onOpenLegalRoute,
}: PdfCanvasStageProps) {
  const [isFileDragging, setIsFileDragging] = useState(false);
  const [observedPageIds, setObservedPageIds] = useState<Set<string>>(() => new Set());
  const sheetElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const pinchStateRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const programmaticScrollUntilRef = useRef<number>(0);
  const scrollRafRef = useRef<number | null>(null);
  const onWheelZoomRef = useRef(onWheelZoom);
  onWheelZoomRef.current = onWheelZoom;

  // Use a native non-passive wheel listener so Ctrl+Wheel and trackpad pinch zoom cleanly
  // without browser chrome zoom fights or passive event listener warnings.
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const handleNativeWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        onWheelZoomRef.current(e.deltaY);
      }
    };
    el.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleNativeWheel);
  }, [stageContainerRef]);

  const registerSheetElement = useCallback((pageId: string, el: HTMLDivElement | null) => {
    if (el) {
      sheetElementsRef.current.set(pageId, el);
    } else {
      sheetElementsRef.current.delete(pageId);
    }
  }, []);

  // Scroll smoothly when user clicks a thumbnail, search match, or Prev/Next page button
  useEffect(() => {
    if (!scrollRequest) return;
    const targetEl = sheetElementsRef.current.get(scrollRequest.pageId);
    if (!targetEl) return;
    programmaticScrollUntilRef.current = Date.now() + 500;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [scrollRequest]);

  // Observe which pages are near the viewport so distant sheets free canvas RAM cleanly
  useEffect(() => {
    const root = stageContainerRef.current;
    if (!root || pages.length === 0 || typeof IntersectionObserver === 'undefined') return;

    const io = new IntersectionObserver(
      (entries) => {
        setObservedPageIds((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const pid = (entry.target as HTMLElement).dataset.pageWrapper;
            if (!pid) continue;
            if (entry.isIntersecting) {
              if (!next.has(pid)) {
                next.add(pid);
                changed = true;
              }
            } else if (next.has(pid)) {
              next.delete(pid);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { root, rootMargin: '520px 0px', threshold: 0.01 }
    );

    for (const p of pages) {
      const el = sheetElementsRef.current.get(p.id);
      if (el) io.observe(el);
    }

    return () => io.disconnect();
  }, [pages, stageContainerRef, zoom]);

  // Keep active page synchronized smoothly as the user scrolls vertically through the document
  const handleStageScroll = useCallback(() => {
    if (Date.now() < programmaticScrollUntilRef.current) return;
    if (scrollRafRef.current !== null) return;

    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = stageContainerRef.current;
      if (!container || pages.length <= 1) return;

      const containerRect = container.getBoundingClientRect();
      const viewportCenterY = containerRect.top + containerRect.height * 0.42;

      let bestPageId: string | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;

      for (const p of pages) {
        const el = sheetElementsRef.current.get(p.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        // If viewport center lies directly inside this page, pick it immediately
        if (r.top <= viewportCenterY && r.bottom >= viewportCenterY) {
          bestPageId = p.id;
          break;
        }
        const sheetCenter = (r.top + r.bottom) * 0.5;
        const dist = Math.abs(sheetCenter - viewportCenterY);
        if (dist < bestDistance) {
          bestDistance = dist;
          bestPageId = p.id;
        }
      }

      if (bestPageId && bestPageId !== activePageId) {
        onVisiblePageChange(bestPageId);
      }
    });
  }, [activePageId, onVisiblePageChange, pages, stageContainerRef]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const activeIndex = useMemo(() => {
    const idx = pages.findIndex((p) => p.id === activePageId);
    return idx === -1 ? 0 : idx;
  }, [activePageId, pages]);

  const renderWindow = useMemo(
    () => computeVisiblePageWindow(activeIndex, pages.length, 2),
    [activeIndex, pages.length]
  );

  // Pre-group annotations and search matches per page for O(1) lookup without re-filtering on every render
  const annotationsByPage = useMemo(() => {
    const map = new Map<string, PdfAnnotation[]>();
    for (const ann of annotations) {
      const list = map.get(ann.pageId);
      if (list) list.push(ann);
      else map.set(ann.pageId, [ann]);
    }
    return map;
  }, [annotations]);

  const matchesByPage = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const m of searchMatches) {
      const list = map.get(m.pageId);
      if (list) list.push(m);
      else map.set(m.pageId, [m]);
    }
    return map;
  }, [searchMatches]);

  return (
    <main
      ref={stageContainerRef}
      aria-label="PDF document canvas"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement | null;
        // Clicking empty gray canvas area outside any page sheet, button, or banner commits & deselects!
        if (
          target &&
          !target.closest('[data-testid="pdf-page-sheet"]') &&
          !target.closest('button, input, textarea, select, [data-testid="scanned-page-ocr-banner"]')
        ) {
          if (document.activeElement instanceof HTMLTextAreaElement) {
            document.activeElement.blur();
          }
          onSelectAnnotation(null);
        }
      }}
      onScroll={handleStageScroll}
      onTouchStart={(e) => {
        if (e.touches.length === 2 && onSetZoom) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          pinchStateRef.current = { dist: Math.hypot(dx, dy), startZoom: zoom };
        }
      }}
      onTouchMove={(e) => {
        if (e.touches.length === 2 && pinchStateRef.current && onSetZoom) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          if (pinchStateRef.current.dist > 10) {
            const ratio = dist / pinchStateRef.current.dist;
            const next = Math.max(
              0.25,
              Math.min(4, Math.round(pinchStateRef.current.startZoom * ratio * 100) / 100)
            );
            onSetZoom(next);
          }
        }
      }}
      onTouchEnd={() => {
        pinchStateRef.current = null;
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsFileDragging(true);
        }
      }}
      onDragLeave={() => setIsFileDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsFileDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) {
          onDropPdfFile(file);
        }
      }}
      className="relative flex-1 min-w-0 h-full overflow-auto bg-[#E6E8EC] py-3 px-2.5 sm:py-6 sm:px-8"
    >
      {isFileDragging && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-6 pointer-events-none">
          <div className="bg-white border-2 border-dashed border-blue-600 rounded-xl px-10 py-8 text-center shadow-xl">
            <Upload className="w-8 h-8 text-blue-700 mx-auto" aria-hidden="true" />
            <p className="mt-3 font-display text-lg font-semibold text-slate-950">
              Drop any document to open locally
            </p>
            <p className="mt-1 text-xs text-slate-600">
              PDF, Word (.docx), Excel (.xlsx/.csv), Markdown, HTML, RTF, TXT, or Images — never
              uploaded to a server.
            </p>
          </div>
        </div>
      )}

      {pages.length === 0 ? (
        <div className="min-h-full flex items-center justify-center px-3 py-8">
          <div
            data-testid="empty-workspace-start"
            className="max-w-xl w-full bg-white border-2 border-dashed border-[#CBD5E1] hover:border-[#EA580C]/60 rounded-2xl p-7 sm:p-10 text-center shadow-xs transition-colors space-y-5"
          >
            <div className="mx-auto w-11 h-11 rounded-xl bg-[#FFF7ED] border border-[#FED7AA] flex items-center justify-center">
              <Upload className="w-5 h-5 text-[#EA580C]" aria-hidden="true" />
            </div>

            <div className="space-y-1.5">
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
                {wasSessionWiped
                  ? 'Workspace Cleared — Zero Local Trace'
                  : 'Edit PDFs, Forms & Screenshots Locally'}
              </h1>
              <p className="text-xs sm:text-sm text-[#4B5563] leading-relaxed max-w-md mx-auto">
                {wasSessionWiped
                  ? 'Document memory buffers and browser session storage have been wiped. Drop any PDF, Office file, or screenshot here to start fresh.'
                  : 'Drop a PDF, Word (.docx), Excel (.xlsx), or screenshot here — or paste an image with Ctrl+V. Every file stays 100% in browser RAM with zero uploads and no watermarks.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                data-testid="start-open-document-btn"
                onClick={onOpenPdfClick}
                className="studio-btn-primary h-10 px-5 rounded-lg text-xs sm:text-[13px] font-semibold"
              >
                Open Document
              </button>
              <button
                type="button"
                data-testid="start-new-blank-btn"
                onClick={onNewBlankClick}
                className="studio-btn h-10 px-4 rounded-lg text-xs sm:text-[13px] font-medium"
              >
                New Blank PDF
              </button>
              <button
                type="button"
                data-testid="start-images-to-pdf-btn"
                onClick={onImagesToPdfClick}
                className="studio-btn h-10 px-4 rounded-lg text-xs sm:text-[13px] font-medium"
              >
                Images → PDF
              </button>
            </div>

            <p className="text-[11px] text-[#6B7280]">
              Supports PDF, DOCX, XLSX, CSV, Markdown, HTML, TXT, PNG, JPG &amp; WebP · Up to 150 MB locally
            </p>

            {onOpenLegalRoute && (
              <nav
                aria-label="Tools, guides, and trust pages"
                className="pt-4 border-t border-[#E5E7EB] flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs text-[#6B7280]"
              >
                {(
                  [
                    { route: 'tools', href: '/tools', label: 'Tools' },
                    { route: 'guides', href: '/guides', label: 'Guides & Comparisons' },
                    { route: 'security', href: '/security', label: 'Security' },
                    { route: 'privacy', href: '/privacy', label: 'Privacy' },
                    { route: 'terms', href: '/terms', label: 'Terms' },
                  ] as const
                ).map((item, idx) => (
                  <span key={item.route} className="inline-flex items-center gap-3">
                    {idx > 0 && (
                      <span aria-hidden="true" className="text-[#CBD5E1]">
                        ·
                      </span>
                    )}
                    <a
                      href={item.href}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                          e.preventDefault();
                          onOpenLegalRoute(item.route);
                        }
                      }}
                      className="hover:text-[#111827] hover:underline rounded-xs"
                    >
                      {item.label}
                    </a>
                  </span>
                ))}
              </nav>
            )}
          </div>
        </div>
      ) : (
        <div
          data-testid="continuous-document-stream"
          className="flex flex-col items-center gap-6 sm:gap-8 pb-20 md:pb-10 min-w-full w-max mx-auto"
        >
          {/* Live Local AI Progress Banner (OCR or MI-GAN v2 Magic Erase) */}
          {aiTask && (
            <div
              role="status"
              aria-live="polite"
              data-testid="local-ai-progress"
              className="sticky top-2 z-30 w-full max-w-md bg-white/95 backdrop-blur border border-[#BFDBFE] rounded-xl px-3.5 py-2.5 shadow-md space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#1E3A8A] inline-flex items-center gap-1.5 truncate">
                  {aiTask.kind === 'ocr' ? (
                    <ScanText className="w-3.5 h-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
                  )}
                  <span className="truncate">{aiTask.stage}</span>
                </span>
                <span className="font-mono text-[11px] font-semibold text-[#1D4ED8] tabular-nums shrink-0">
                  {aiTask.percent}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#E5E7EB] overflow-hidden">
                <div
                  className="h-full bg-[#2563EB] transition-all duration-200"
                  style={{ width: `${Math.max(4, Math.min(100, aiTask.percent))}%` }}
                />
              </div>
            </div>
          )}

          {/* Contextual Scanned / Screenshot Page Prompt (only when active page has 0 text runs) */}
          {!aiTask &&
            (() => {
              const current = pages[activeIndex];
              if (!current) return null;
              const key = getPageTextRunsCacheKey(current);
              const runs = textRunsByPage[key] ?? textRunsByPage[`${current.id}:${current.rotation}`];
              if (
                !Array.isArray(runs) ||
                runs.length > 0 ||
                current.sourcePageIndex === -1 ||
                current.isBlankOrigin
              ) {
                return null;
              }
              return (
                <div
                  data-testid="scanned-page-ocr-banner"
                  className="w-full max-w-2xl bg-white border border-[#DCE0E6] rounded-xl px-3.5 py-2 shadow-sm flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ScanText className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                    <p className="text-xs text-[#374151]">
                      Screenshot / image detected — grab text locally to edit words, match fonts, or
                      move text cleanly.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRunLocalOcr(current.id)}
                    className="studio-btn-primary h-7 px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    Grab Text (Local OCR)
                  </button>
                </div>
              );
            })()}

          {pages.map((pageItem, idx) => {
            const inActiveWindow = idx >= renderWindow.start && idx <= renderWindow.end;
            const shouldRenderCanvas = inActiveWindow || observedPageIds.has(pageItem.id);
            const pageAnns = annotationsByPage.get(pageItem.id) ?? EMPTY_ANNOTATIONS;
            const pageRuns =
              textRunsByPage[getPageTextRunsCacheKey(pageItem)] ??
              textRunsByPage[`${pageItem.id}:${pageItem.rotation}`] ??
              EMPTY_RUNS;
            const pageMatches = matchesByPage.get(pageItem.id) ?? EMPTY_MATCHES;

            return (
              <PdfPageSheet
                key={pageItem.id}
                page={pageItem}
                pageNumber={idx + 1}
                totalPages={pages.length}
                isActivePage={pageItem.id === (activePageId ?? pages[0]?.id)}
                shouldRenderCanvas={shouldRenderCanvas}
                sourceBytes={sourceFiles[pageItem.sourceId]}
                zoom={zoom}
                activeTool={activeTool}
                activeFormStamp={activeFormStamp}
                styleState={styleState}
                annotations={pageAnns}
                textRuns={pageRuns}
                searchMatchesOnPage={pageMatches}
                selectedAnnotationId={selectedAnnotationId}
                onActivatePage={onVisiblePageChange}
                onSelectAnnotation={onSelectAnnotation}
                onAddAnnotation={onAddAnnotation}
                onUpdateAnnotation={onUpdateAnnotation}
                onApplyAnnotationBatch={onApplyAnnotationBatch}
                onDuplicateAnnotation={onDuplicateAnnotation}
                onDeleteAnnotation={onDeleteAnnotation}
                activeSignature={activeSignature}
                onRequireSignature={onRequireSignature}
                pendingImageDataUrl={pendingImageDataUrl}
                pendingImageAspectRatio={pendingImageAspectRatio}
                onConsumePendingImage={onConsumePendingImage}
                onEditTextNeedsOcr={onEditTextNeedsOcr}
                formFields={formFields}
                formValues={formValues}
                onChangeFormValue={onChangeFormValue}
                registerSheetElement={registerSheetElement}
                registerPageCanvas={registerPageCanvas}
                whiteoutFillMode={whiteoutFillMode}
                groupParagraphs={groupParagraphs}
                comparingOriginalAnnotationId={comparingOriginalAnnotationId}
                onSetComparingOriginalAnnotationId={onSetComparingOriginalAnnotationId}
                onMagicEraseRegion={onMagicEraseRegion}
                onMoveRegion={onMoveRegion}
                onApplyCrop={onApplyCrop}
                onCancelCrop={onCancelCrop}
                magicEraseBusyRect={
                  (aiTask?.kind === 'magic-erase' || aiTask?.kind === 'move-region') &&
                  aiTask.pageId === pageItem.id
                    ? (aiTask.rect ?? null)
                    : null
                }
              />
            );
          })}
        </div>
      )}
    </main>
  );
});
