import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Copy,
  FilePlus,
  FilePlus2,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type { PdfAnnotation, PdfPageItem } from '../pdf/types';
import { cancelCanvasRender, renderPageToCanvas } from '../pdf/pdfRenderer';
import { serializeCanvasBoxKey } from '../pdf/pageCanvas';

interface PageThumbCardProps {
  page: PdfPageItem;
  index: number;
  pageNumber: number;
  isActive: boolean;
  sourceBytes?: Uint8Array;
  annotationCount: number;
  redactionCount: number;
  canDelete: boolean;
  onSelectPageId: (pageId: string) => void;
  onRotatePageId: (pageId: string) => void;
  onDuplicatePageId: (pageId: string) => void;
  onDeletePageId: (pageId: string) => void;
  onDragStartIndex: (index: number) => void;
  onDragOverIndex: (index: number, e: React.DragEvent) => void;
  onDropIndex: (index: number) => void;
  isDragTarget: boolean;
}

const PageThumbCard = memo(function PageThumbCard({
  page,
  index,
  pageNumber,
  isActive,
  sourceBytes,
  annotationCount,
  redactionCount,
  canDelete,
  onSelectPageId,
  onRotatePageId,
  onDuplicatePageId,
  onDeletePageId,
  onDragStartIndex,
  onDragOverIndex,
  onDropIndex,
  isDragTarget,
}: PageThumbCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isVisible, setIsVisible] = useState(pageNumber <= 8);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || isVisible) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '220px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isVisible]);

  const canvasBoxKey = serializeCanvasBoxKey(page.canvasBox);

  useEffect(() => {
    if (!isVisible) return;
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;

    void renderPageToCanvas({
      pageItem: page,
      sourceBytes,
      scale: 0.22,
      canvas,
      dpr: 1.5,
    }).catch(() => {
      if (!cancelled && canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      }
    });

    return () => {
      cancelled = true;
      cancelCanvasRender(canvas);
    };
  }, [
    isVisible,
    page.id,
    page.sourceId,
    page.sourcePageIndex,
    page.rotation,
    canvasBoxKey,
    sourceBytes,
  ]);

  return (
    <div
      ref={cardRef}
      draggable
      onDragStart={() => onDragStartIndex(index)}
      onDragOver={(e) => onDragOverIndex(index, e)}
      onDrop={() => onDropIndex(index)}
      style={{ contentVisibility: 'auto', containIntrinsicSize: '180px 210px' }}
      className={`group rounded-md p-2 transition-colors ${
        isDragTarget
          ? 'bg-blue-50 ring-2 ring-blue-500'
          : isActive
            ? 'bg-[#E9EEF9]'
            : 'hover:bg-[#ECEEF2]'
      }`}
    >
      <button
        type="button"
        onClick={() => onSelectPageId(page.id)}
        aria-label={`Select page ${pageNumber}`}
        aria-current={isActive ? 'page' : undefined}
        className="w-full flex flex-col items-center focus-visible:outline-2 focus-visible:outline-[#EA580C] rounded"
      >
        <div
          className={`bg-white overflow-hidden rounded-[2px] transition-shadow ${
            isActive
              ? 'ring-2 ring-[#EA580C] shadow-sm'
              : 'ring-1 ring-black/10 shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
          }`}
        >
          <canvas ref={canvasRef} className="block max-w-full h-auto" />
        </div>
      </button>

      <div className="mt-2 flex items-center justify-between gap-1 px-0.5">
        <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#4B5563]">
          <span className={isActive ? 'font-semibold text-[#EA580C]' : ''}>{pageNumber}</span>
          {redactionCount > 0 && (
            <span className="text-[#B91C1C]" title={`${redactionCount} redaction(s)`}>
              · {redactionCount}R
            </span>
          )}
          {annotationCount > 0 && redactionCount === 0 && (
            <span className="text-[#6B7280]" title={`${annotationCount} edit(s)`}>
              · {annotationCount}
            </span>
          )}
        </div>

        <div
          className={`flex items-center gap-0.5 transition-opacity ${
            isActive
              ? 'opacity-100'
              : 'opacity-85 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100'
          }`}
        >
          <button
            type="button"
            onClick={() => onRotatePageId(page.id)}
            title={`Rotate page ${pageNumber} clockwise`}
            aria-label={`Rotate page ${pageNumber}`}
            className="p-1 rounded text-[#4B5563] hover:bg-white hover:text-[#111827]"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onDuplicatePageId(page.id)}
            title={`Duplicate page ${pageNumber}`}
            aria-label={`Duplicate page ${pageNumber}`}
            className="p-1 rounded text-[#4B5563] hover:bg-white hover:text-[#111827]"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onDeletePageId(page.id)}
            disabled={!canDelete}
            title={`Delete page ${pageNumber}`}
            aria-label={`Delete page ${pageNumber}`}
            className="p-1 rounded text-[#4B5563] hover:bg-white hover:text-[#DC2626] disabled:opacity-30"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
});

interface PageThumbnailRailProps {
  pages: PdfPageItem[];
  activePageId: string | null;
  sourceFiles: Record<string, Uint8Array>;
  annotations: PdfAnnotation[];
  onSelectPage: (pageId: string) => void;
  onRotatePage: (pageId: string) => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onReorderPages: (fromIndex: number, toIndex: number) => void;
  onInsertBlankPage: () => void;
  onMergePdf: () => void;
  onOpenToolsHub: () => void;
  onOpenLegalRoute?: (route: 'guides' | 'privacy' | 'terms' | 'security') => void;
  onCloseMobile?: () => void;
}

export const PageThumbnailRail = memo(function PageThumbnailRail({
  pages,
  activePageId,
  sourceFiles,
  annotations,
  onSelectPage,
  onRotatePage,
  onDuplicatePage,
  onDeletePage,
  onReorderPages,
  onInsertBlankPage,
  onMergePdf,
  onOpenToolsHub,
  onOpenLegalRoute,
  onCloseMobile,
}: PageThumbnailRailProps) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const dragFromRef = useRef<number | null>(null);
  dragFromRef.current = dragFrom;

  const countsByPage = useMemo(() => {
    const map = new Map<string, { total: number; redacts: number }>();
    for (const ann of annotations) {
      const curr = map.get(ann.pageId);
      const isRedact = ann.kind === 'redact' ? 1 : 0;
      if (curr) {
        curr.total += 1;
        curr.redacts += isRedact;
      } else {
        map.set(ann.pageId, { total: 1, redacts: isRedact });
      }
    }
    return map;
  }, [annotations]);

  const handleSelectPageId = useCallback(
    (pageId: string) => {
      onSelectPage(pageId);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        onCloseMobile?.();
      }
    },
    [onCloseMobile, onSelectPage]
  );

  const handleDragStartIndex = useCallback((idx: number) => {
    setDragFrom(idx);
  }, []);

  const handleDragOverIndex = useCallback((idx: number, e: React.DragEvent) => {
    e.preventDefault();
    setDragOver((prev) => (prev === idx ? prev : idx));
  }, []);

  const handleDropIndex = useCallback(
    (idx: number) => {
      const from = dragFromRef.current;
      if (from !== null && from !== idx) {
        onReorderPages(from, idx);
      }
      setDragFrom(null);
      setDragOver(null);
    },
    [onReorderPages]
  );

  return (
    <>
      {onCloseMobile && (
        <div
          onClick={onCloseMobile}
          aria-hidden="true"
          className="md:hidden fixed inset-0 bg-black/35 z-40"
        />
      )}

      <aside
        aria-label="Document pages"
        className="w-[216px] shrink-0 bg-[#F6F7F9] border-r border-[#DCE0E6] flex flex-col h-full select-none max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:w-full max-md:h-[68vh] max-md:rounded-t-2xl max-md:z-50 max-md:shadow-2xl max-md:border-r-0 max-md:border-t"
      >
        <div className="md:hidden flex justify-center pt-2 pb-1">
          <span className="w-10 h-1 rounded-full bg-[#CBD5E1]" aria-hidden="true" />
        </div>

        <div className="px-3.5 md:px-3 py-2.5 border-b border-[#E5E7EB] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#374151]">Pages</span>
            <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
              {pages.length} {pages.length === 1 ? 'sheet' : 'sheets'}
            </span>
          </div>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="md:hidden text-xs font-semibold text-[#EA580C] px-2 py-0.5 rounded"
            >
              Done
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3 md:p-2.5 grid grid-cols-2 gap-2.5 content-start md:block md:space-y-2">
          {pages.map((page, index) => {
            const counts = countsByPage.get(page.id);
            return (
              <PageThumbCard
                key={page.id}
                page={page}
                index={index}
                pageNumber={index + 1}
                isActive={page.id === activePageId}
                sourceBytes={sourceFiles[page.sourceId]}
                annotationCount={counts?.total ?? 0}
                redactionCount={counts?.redacts ?? 0}
                canDelete={pages.length > 1}
                onSelectPageId={handleSelectPageId}
                onRotatePageId={onRotatePage}
                onDuplicatePageId={onDuplicatePage}
                onDeletePageId={onDeletePage}
                onDragStartIndex={handleDragStartIndex}
                onDragOverIndex={handleDragOverIndex}
                onDropIndex={handleDropIndex}
                isDragTarget={dragOver === index && dragFrom !== index}
              />
            );
          })}
        </div>

        <div className="p-2.5 border-t border-[#DCE0E6] bg-white space-y-1.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:pb-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onInsertBlankPage}
              className="studio-btn h-8 md:h-7 px-2 rounded-md inline-flex items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap"
            >
              <FilePlus className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>Add Blank</span>
            </button>
            <button
              type="button"
              onClick={onMergePdf}
              className="studio-btn h-8 md:h-7 px-2 rounded-md inline-flex items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>Merge PDF</span>
            </button>
          </div>

          <a
            href="/tools"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                if (typeof window !== 'undefined' && window.innerWidth < 768) {
                  onCloseMobile?.();
                }
                onOpenToolsHub();
              }
            }}
            className="w-full h-8 md:h-7 px-2.5 rounded-md bg-[#F6F7F9] hover:bg-[#FFF7ED] text-[#EA580C] text-[11px] font-medium inline-flex items-center justify-between transition-colors"
          >
            <span>Split, Compress &amp; Tools</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </a>

          {onOpenLegalRoute && (
            <nav
              aria-label="Legal and security pages"
              className="pt-1 flex items-center justify-center gap-2 text-[11px] text-[#6B7280]"
            >
              <a
                href="/guides"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    if (typeof window !== 'undefined' && window.innerWidth < 768) {
                      onCloseMobile?.();
                    }
                    onOpenLegalRoute('guides');
                  }
                }}
                className="hover:text-[#111827] hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 rounded-xs"
              >
                Guides
              </a>
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <a
                href="/privacy"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    if (typeof window !== 'undefined' && window.innerWidth < 768) {
                      onCloseMobile?.();
                    }
                    onOpenLegalRoute('privacy');
                  }
                }}
                className="hover:text-[#111827] hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 rounded-xs"
              >
                Privacy
              </a>
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <a
                href="/terms"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    if (typeof window !== 'undefined' && window.innerWidth < 768) {
                      onCloseMobile?.();
                    }
                    onOpenLegalRoute('terms');
                  }
                }}
                className="hover:text-[#111827] hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 rounded-xs"
              >
                Terms
              </a>
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <a
                href="/security"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    if (typeof window !== 'undefined' && window.innerWidth < 768) {
                      onCloseMobile?.();
                    }
                    onOpenLegalRoute('security');
                  }
                }}
                className="hover:text-[#111827] hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 rounded-xs"
              >
                Security
              </a>
            </nav>
          )}
        </div>
      </aside>
    </>
  );
});
