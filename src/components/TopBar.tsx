import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileArchive,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileType,
  FolderOpen,
  ImageDown,
  LayoutGrid,
  Loader2,
  Lock,
  Maximize2,
  Minus,
  PanelLeft,
  PanelRight,
  PencilLine,
  Plus,
  Printer,
  Redo2,
  ShieldOff,
  Undo2,
} from 'lucide-react';
import type { CompressionPreset, ExportDocumentFormat } from '../pdf/types';
import { BrandLogo } from './BrandLogo';

export type WorkspaceView = 'editor' | 'tools';

interface TopBarProps {
  activeView: WorkspaceView | null;
  onChangeView: (view: WorkspaceView) => void;
  onNavigateRoute?: (route: 'editor' | 'tools' | 'guides' | 'privacy' | 'terms' | 'security') => void;
  fileName: string;
  onChangeFileName: (name: string) => void;
  currentPageNumber: number;
  totalPages: number;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onFitWidth: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  showLeftRail: boolean;
  onToggleLeftRail: () => void;
  showRightInspector: boolean;
  onToggleRightInspector: () => void;
  onNewBlankClick: () => void;
  onOpenFileClick: () => void;
  onExportPrimary: () => void;
  onExportFormat: (format: ExportDocumentFormat) => void;
  onProtectPdfClick: () => void;
  onPrintPdf: () => void;
  compressionPreset: CompressionPreset;
  onChangeCompressionPreset: (preset: CompressionPreset) => void;
  primaryExportLabel: string;
  primaryExportShortLabel: string;
  isImageExportMode: boolean;
  onWipeSession: () => void;
  isExporting: boolean;
}

export function TopBar({
  activeView,
  onChangeView,
  onNavigateRoute,
  fileName,
  onChangeFileName,
  currentPageNumber,
  totalPages,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFitWidth,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  showLeftRail,
  onToggleLeftRail,
  showRightInspector,
  onToggleRightInspector,
  onNewBlankClick,
  onOpenFileClick,
  onExportPrimary,
  onExportFormat,
  onProtectPdfClick,
  onPrintPdf,
  compressionPreset,
  onChangeCompressionPreset,
  primaryExportLabel,
  primaryExportShortLabel,
  isImageExportMode,
  onWipeSession,
  isExporting,
}: TopBarProps) {
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [exportMenuOpen]);

  const chooseExport = (action: () => void) => {
    setExportMenuOpen(false);
    action();
  };

  const handleRouteLink = (
    e: React.MouseEvent<HTMLAnchorElement>,
    route: 'editor' | 'tools' | 'guides' | 'privacy' | 'terms' | 'security'
  ) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      e.preventDefault();
      if (onNavigateRoute) {
        onNavigateRoute(route);
      } else if (route === 'editor' || route === 'tools') {
        onChangeView(route);
      }
    }
  };

  // Marketing, Tool Landing & Legal views: strict 3-zone top bar contract
  if (activeView === null) {
    return (
      <header className="relative h-[48px] sm:h-[52px] bg-white border-b border-[#DCE0E6] px-4 sm:px-6 flex items-center justify-between gap-8 shrink-0 z-[45]">
        <a
          href="/"
          onClick={(e) => handleRouteLink(e, 'editor')}
          aria-label="FolioPDF — Return to Editor"
          className="inline-flex items-center shrink-0 rounded py-0.5 hover:opacity-85 transition-opacity"
        >
          <BrandLogo className="h-[24px] sm:h-[26px] w-auto" />
        </a>

        <nav
          aria-label="Primary navigation"
          className="hidden sm:flex items-center gap-6 text-[13px] font-medium text-[#4B5563]"
        >
          <a
            href="/"
            onClick={(e) => handleRouteLink(e, 'editor')}
            className="hover:text-[#111827] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Editor
          </a>
          <a
            href="/tools"
            onClick={(e) => handleRouteLink(e, 'tools')}
            className="hover:text-[#111827] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Tools
          </a>
          <a
            href="/guides"
            onClick={(e) => handleRouteLink(e, 'guides')}
            className="hover:text-[#111827] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Guides
          </a>
          <a
            href="/security"
            onClick={(e) => handleRouteLink(e, 'security')}
            className="hover:text-[#111827] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Security
          </a>
          <a
            href="/privacy"
            onClick={(e) => handleRouteLink(e, 'privacy')}
            className="hover:text-[#111827] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Privacy
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <a
            href="/"
            onClick={(e) => handleRouteLink(e, 'editor')}
            className="studio-btn-primary h-8 px-3.5 rounded-md inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <PencilLine className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open Editor</span>
          </a>
        </div>
      </header>
    );
  }

  return (
    <header className="relative h-[44px] sm:h-[50px] bg-white border-b border-[#DCE0E6] px-2.5 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-3 shrink-0 z-[45]">
      {/* Zone 1: Brand + Editor/Tools Mode Switch + Filename */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
        {activeView === 'editor' && totalPages > 0 && (
          <button
            type="button"
            onClick={onToggleLeftRail}
            aria-label={showLeftRail ? 'Hide pages sidebar' : 'Show pages sidebar'}
            aria-pressed={showLeftRail}
            className={`hidden md:inline-flex h-8 w-8 items-center justify-center rounded-md border shrink-0 ${
              showLeftRail
                ? 'bg-[#F3F4F6] border-[#D5D9E0] text-[#111827]'
                : 'bg-white border-transparent text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]'
            }`}
          >
            <PanelLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        <a
          href="/"
          onClick={(e) => handleRouteLink(e, 'editor')}
          aria-label="FolioPDF — Return to Editor"
          className="inline-flex items-center shrink-0 rounded py-0.5 hover:opacity-85 transition-opacity"
        >
          <BrandLogo className="h-[21px] sm:h-[24px] w-auto" />
        </a>

        {/* Clean 2-View Switcher: Editor | Tools */}
        <nav
          aria-label="Workspace view"
          className="inline-flex items-center p-0.5 rounded-lg bg-[#ECEFF4] border border-[#DCE0E6] shrink-0"
        >
          <a
            href="/"
            onClick={(e) => handleRouteLink(e, 'editor')}
            aria-current={activeView === 'editor' ? 'page' : undefined}
            className={`h-7 px-2 sm:px-2.5 rounded-md inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${
              activeView === 'editor'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            <PencilLine className="w-3 h-3 hidden sm:inline" aria-hidden="true" />
            <span>Editor</span>
          </a>
          <a
            href="/tools"
            onClick={(e) => handleRouteLink(e, 'tools')}
            aria-current={activeView === 'tools' ? 'page' : undefined}
            className={`h-7 px-2 sm:px-2.5 rounded-md inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${
              activeView === 'tools'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            <LayoutGrid className="w-3 h-3 hidden sm:inline" aria-hidden="true" />
            <span>Tools</span>
          </a>
        </nav>

        {activeView === 'editor' && totalPages === 0 && (
          <a
            href="/guides"
            onClick={(e) => handleRouteLink(e, 'guides')}
            className="hidden sm:inline-flex text-xs font-medium text-[#4B5563] hover:text-[#111827] hover:underline underline-offset-4 px-1.5 whitespace-nowrap shrink-0"
          >
            Guides
          </a>
        )}

        {activeView === 'editor' && totalPages > 0 && (
          <>
            <input
              type="text"
              aria-label="Document filename"
              value={fileName}
              onChange={(e) => onChangeFileName(e.target.value)}
              className="hidden lg:block w-60 xl:w-72 h-7 px-2 text-[13px] font-medium text-[#1F2937] bg-transparent hover:bg-[#F3F4F6] hover:border-[#E5E7EB] focus:bg-white border border-transparent focus:border-[#EA580C] rounded-md truncate focus:outline-none"
            />

            <span className="hidden xl:inline font-mono text-[11px] text-[#6B7280] tabular-nums whitespace-nowrap shrink-0">
              {`Page ${currentPageNumber} of ${totalPages}`}
            </span>
          </>
        )}
      </div>

      {/* Zone 2: Undo/Redo & Desktop Zoom (Editor View Only when document loaded) */}
      {activeView === 'editor' && totalPages > 0 && (
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="inline-flex items-center rounded-md border border-[#D5D9E0] bg-white overflow-hidden">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo last edit"
              className="h-8 w-8 inline-flex items-center justify-center text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-35 border-r border-[#E5E7EB]"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo last edit"
              className="hidden sm:inline-flex h-8 w-8 items-center justify-center text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-35"
            >
              <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="hidden md:inline-flex items-center rounded-md border border-[#D5D9E0] bg-white overflow-hidden">
            <button
              type="button"
              onClick={onZoomOut}
              disabled={zoom <= 0.25}
              title="Zoom out (Ctrl+- or Ctrl+Scroll)"
              aria-label="Zoom out"
              className="h-8 w-7 inline-flex items-center justify-center text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-35 border-r border-[#E5E7EB]"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onZoomReset}
              title="Reset zoom to 100% (Ctrl+0)"
              aria-label="Reset zoom to 100%"
              className="h-8 px-2 font-mono text-xs font-medium text-[#1F2937] hover:bg-[#F3F4F6] tabular-nums whitespace-nowrap"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              disabled={zoom >= 4}
              title="Zoom in (Ctrl++ or Ctrl+Scroll)"
              aria-label="Zoom in"
              className="h-8 w-7 inline-flex items-center justify-center text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-35 border-l border-[#E5E7EB]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onFitWidth}
              title="Fit page to canvas width (Ctrl+Shift+0)"
              aria-label="Fit page to width"
              className="h-8 px-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#374151] hover:bg-[#F3F4F6] border-l border-[#E5E7EB]"
            >
              <Maximize2 className="w-3 h-3" aria-hidden="true" />
              <span className="hidden lg:inline">Fit</span>
            </button>
          </div>
        </div>
      )}

      {/* Zone 3: File Actions & Primary Export CTA */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {activeView === 'editor' && (
          <>
            <button
              type="button"
              onClick={onNewBlankClick}
              title="Start a new blank PDF document (Letter, A4, Lined, Dot Grid, Graph, or Custom)"
              aria-label="New blank PDF"
              className="studio-btn hidden sm:inline-flex h-8 px-2.5 rounded-md items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>New</span>
            </button>

            <button
              type="button"
              onClick={onOpenFileClick}
              title="Open PDF, Word (.docx), Excel (.xlsx/.csv), Markdown, HTML, RTF, TXT, or Images"
              aria-label="Open local document"
              className={`${
                totalPages === 0 ? 'studio-btn-primary inline-flex' : 'studio-btn hidden sm:inline-flex'
              } h-8 px-2.5 sm:px-3 rounded-md items-center gap-1.5 text-xs ${
                totalPages === 0 ? 'font-semibold' : 'font-medium'
              } whitespace-nowrap shrink-0`}
            >
              <FolderOpen
                className={`w-3.5 h-3.5 ${totalPages === 0 ? '' : 'text-[#4B5563]'}`}
                aria-hidden="true"
              />
              <span>Open</span>
            </button>

            {totalPages > 0 && (
              <button
                type="button"
                onClick={onWipeSession}
                title="Zero-Trace Wipe: overwrite PDF buffers in RAM & clear session data (keeps cached local OCR models)"
                aria-label="Zero-trace wipe session and document RAM"
                className="studio-btn hidden lg:inline-flex h-8 px-2.5 rounded-md items-center gap-1.5 text-xs font-medium text-[#991B1B] whitespace-nowrap shrink-0"
              >
                <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Wipe</span>
              </button>
            )}
          </>
        )}

        {totalPages > 0 && (
        <div ref={exportMenuRef} className="relative shrink-0">
          <button
            type="button"
            data-testid="topbar-export-btn"
            onClick={() => setExportMenuOpen((v) => !v)}
            disabled={isExporting || totalPages === 0}
            aria-haspopup="menu"
            aria-expanded={exportMenuOpen}
            aria-label="Export document — choose format"
            className="studio-btn-primary h-7 sm:h-8 px-2.5 sm:px-3 rounded-md inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
          >
                {isExporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span className="hidden sm:inline">Saving...</span>
                  </>
                ) : (
                  <>
                    {isImageExportMode ? (
                      <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">Export</span>
                    <span className="sm:hidden">{primaryExportShortLabel}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 opacity-85 transition-transform ${
                        exportMenuOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </>
                )}
              </button>

              {exportMenuOpen && (
                <div
                  role="menu"
                  data-testid="export-format-popover"
                  aria-label="Choose export format"
                  className="studio-popover-in absolute right-0 top-[calc(100%+6px)] w-[308px] max-w-[calc(100vw-20px)] bg-white border border-[#DCE0E6] rounded-xl shadow-[0_14px_34px_rgba(15,23,42,0.16)] p-3 z-50 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#F1F5F9]">
                    <span className="font-display text-xs font-semibold text-[#111827]">
                      Choose Export Format
                    </span>
                    <span className="font-mono text-[10px] text-[#6B7280]">Ctrl+S quick save</span>
                  </div>

                  {/* Primary Recommended Export */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="export-option-primary"
                      onClick={() => chooseExport(onExportPrimary)}
                      className="studio-btn-primary w-full h-9 px-3 rounded-lg inline-flex items-center justify-between text-xs font-semibold"
                    >
                      <span className="inline-flex items-center gap-2">
                        {isImageExportMode ? (
                          <ImageDown className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Download className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span>{primaryExportLabel}</span>
                      </span>
                      <span className="font-mono text-[10px] opacity-85">
                        {isImageExportMode ? '.png' : '.pdf'}
                      </span>
                    </button>

                    {/* Quick PDF Quality Preset Selector */}
                    {!isImageExportMode ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#6B7280]">PDF size:</span>
                        <div
                          className="inline-flex items-center p-0.5 rounded-md bg-[#F3F4F6] border border-[#E5E7EB]"
                          role="group"
                          aria-label="PDF compression quality"
                        >
                          {(
                            [
                              { id: 'original', label: 'Original' },
                              { id: 'balanced', label: 'Balanced' },
                              { id: 'compact', label: 'Compact' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => onChangeCompressionPreset(opt.id)}
                              aria-pressed={compressionPreset === opt.id}
                              className={`h-6 px-2 rounded text-[10px] font-medium transition-colors ${
                                compressionPreset === opt.id
                                  ? 'bg-white text-[#111827] shadow-xs'
                                  : 'text-[#4B5563] hover:text-[#111827]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="export-option-pdf"
                        onClick={() => chooseExport(() => onExportFormat('pdf'))}
                        className="studio-btn w-full h-8 px-3 rounded-lg inline-flex items-center justify-between text-xs font-medium"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-[#EA580C]" aria-hidden="true" />
                          <span>Export as PDF</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#6B7280]">.pdf</span>
                      </button>
                    )}
                  </div>

                  {/* Image Formats */}
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-[#6B7280]">Images</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {!isImageExportMode && (
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="export-option-png"
                          onClick={() => chooseExport(() => onExportFormat('png'))}
                          className="h-8 px-2.5 rounded-md bg-[#F8FAFC] hover:bg-[#FFF7ED] border border-[#E2E8F0] hover:border-[#FDBA74] text-[11px] font-medium text-[#1F2937] inline-flex items-center justify-between gap-1"
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <ImageDown className="w-3.5 h-3.5 text-[#4B5563] shrink-0" aria-hidden="true" />
                            <span className="truncate">Page {currentPageNumber} PNG</span>
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="export-option-jpg"
                        onClick={() => chooseExport(() => onExportFormat('jpg'))}
                        className="h-8 px-2.5 rounded-md bg-[#F8FAFC] hover:bg-[#FFF7ED] border border-[#E2E8F0] hover:border-[#FDBA74] text-[11px] font-medium text-[#1F2937] inline-flex items-center justify-between gap-1"
                      >
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <ImageDown className="w-3.5 h-3.5 text-[#4B5563] shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {isImageExportMode ? 'Image JPG' : `Page ${currentPageNumber} JPG`}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="export-option-png-zip"
                        onClick={() => chooseExport(() => onExportFormat('png-zip'))}
                        className={`h-8 px-2.5 rounded-md bg-[#F8FAFC] hover:bg-[#FFF7ED] border border-[#E2E8F0] hover:border-[#FDBA74] text-[11px] font-medium text-[#1F2937] inline-flex items-center justify-between gap-1 ${
                          isImageExportMode ? '' : 'col-span-2'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <FileArchive className="w-3.5 h-3.5 text-[#4B5563] shrink-0" aria-hidden="true" />
                          <span className="truncate">All Pages PNG (.zip)</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#6B7280] tabular-nums">
                          {totalPages}p
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Document & Text Formats */}
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-[#6B7280]">Documents &amp; data</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'docx', label: 'Word .docx', Icon: FileText },
                          { id: 'xlsx', label: 'Excel .xlsx', Icon: FileSpreadsheet },
                          { id: 'html', label: 'HTML .html', Icon: FileCode2 },
                          { id: 'md', label: 'Markdown .md', Icon: FileText },
                          { id: 'txt', label: 'Plain Text .txt', Icon: FileType },
                          { id: 'csv', label: 'Table .csv', Icon: FileSpreadsheet },
                        ] as const
                      ).map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          role="menuitem"
                          data-testid={`export-option-${id}`}
                          onClick={() => chooseExport(() => onExportFormat(id))}
                          className="h-8 px-2.5 rounded-md bg-[#F8FAFC] hover:bg-[#FFF7ED] border border-[#E2E8F0] hover:border-[#FDBA74] text-[11px] font-medium text-[#1F2937] inline-flex items-center gap-1.5 text-left"
                        >
                          <Icon className="w-3.5 h-3.5 text-[#4B5563] shrink-0" aria-hidden="true" />
                          <span className="truncate">{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Protect & Print Actions */}
                  <div className="pt-2 border-t border-[#F1F5F9] space-y-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="export-option-protect"
                      onClick={() => chooseExport(onProtectPdfClick)}
                      className="w-full h-8 px-2.5 rounded-md bg-[#F8FAFC] hover:bg-[#FFF7ED] border border-[#E2E8F0] hover:border-[#FDBA74] text-[11px] font-medium text-[#1F2937] inline-flex items-center justify-between"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                        <span>Protect PDF with Password</span>
                      </span>
                      <span className="font-mono text-[10px] text-[#6B7280]">AES-256</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="export-option-print"
                      onClick={() => chooseExport(onPrintPdf)}
                      className="w-full h-8 px-2.5 rounded-md bg-[#F8FAFC] hover:bg-[#FFF7ED] border border-[#E2E8F0] hover:border-[#FDBA74] text-[11px] font-medium text-[#1F2937] inline-flex items-center justify-between"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Printer className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                        <span>Print Edited PDF</span>
                      </span>
                      <span className="font-mono text-[10px] text-[#6B7280]">Ctrl+P</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
        )}

        {activeView === 'editor' && totalPages > 0 && (
          <button
            type="button"
            onClick={onToggleRightInspector}
            aria-label={showRightInspector ? 'Hide inspector panel' : 'Show inspector panel'}
            aria-pressed={showRightInspector}
            className={`h-8 w-8 inline-flex items-center justify-center rounded-md border shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600 ${
              showRightInspector
                ? 'bg-[#F3F4F6] border-[#D5D9E0] text-[#111827]'
                : 'bg-white border-transparent text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]'
            }`}
          >
            <PanelRight className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </header>
  );
}
