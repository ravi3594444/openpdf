import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FileArchive,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileType,
  FolderOpen,
  ImageDown,
  Images,
  Lock,
  ShieldOff,
} from 'lucide-react';
import type { CompressionPreset, ExportDocumentFormat, PdfPageItem } from '../pdf/types';
import { formatBytes } from '../pdf/coordinates';
import { parsePageRange } from '../pdf/privacyVault';
import { TOOL_LANDING_SPECS } from '../site/seoCatalog';
import { EDITORIAL_GUIDE_SPECS } from '../site/editorialGuides';
import { SITE_ROUTE_PATHS, type NavigableSiteRoute } from '../site/siteRoutes';

interface PdfToolsHubProps {
  fileName: string;
  pages: PdfPageItem[];
  activePageNumber: number;
  totalBytes: number;
  compressionPreset: CompressionPreset;
  onChangeCompressionPreset: (preset: CompressionPreset) => void;
  lastExportedBytes: number | null;
  isExporting: boolean;
  onBackToEditor: () => void;
  onNewBlankClick: () => void;
  onOpenPdfClick: () => void;
  onMergePdfClick: () => void;
  onImagesToPdfClick: () => void;
  onSplitRange: (rangeText: string) => void;
  onExportFormat: (format: ExportDocumentFormat) => void;
  onCompressAndExport: (preset: CompressionPreset) => void;
  onProtectPdfClick: () => void;
  onWipeSession: () => void;
  onOpenLegalRoute?: (route: 'privacy' | 'terms' | 'security') => void;
  onNavigateRoute?: (route: NavigableSiteRoute) => void;
}

export function PdfToolsHub({
  fileName,
  pages,
  activePageNumber,
  totalBytes,
  compressionPreset,
  onChangeCompressionPreset,
  lastExportedBytes,
  isExporting,
  onBackToEditor,
  onNewBlankClick,
  onOpenPdfClick,
  onMergePdfClick,
  onImagesToPdfClick,
  onSplitRange,
  onExportFormat,
  onCompressAndExport,
  onProtectPdfClick,
  onWipeSession,
  onOpenLegalRoute,
  onNavigateRoute,
}: PdfToolsHubProps) {
  const [rangeInput, setRangeInput] = useState('');
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [shakeTick, setShakeTick] = useState(0);

  const handleSplitSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = rangeInput.trim() || String(activePageNumber);
    const check = parsePageRange(raw, pages.length);
    if (check.error) {
      setRangeError(check.error);
      setShakeTick((n) => n + 1);
      return;
    }
    setRangeError(null);
    onSplitRange(raw);
  };

  return (
    <main
      aria-label="Local PDF tools hub"
      className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 sm:py-9"
      style={{ backgroundColor: 'var(--surface-canvas)' }}
    >
      <div className="max-w-5xl mx-auto space-y-7 pb-10">
        {/* Clean Architectural Header — no redundant card wrapper or competing primary blue button */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#D5D9E0]">
          <div className="min-w-0 space-y-1">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#111827]">
              Local Document &amp; PDF Tools
            </h1>
            <p className="text-xs text-[#4B5563] truncate tabular-nums">
              {pages.length > 0 ? (
                <>
                  <span className="font-medium text-[#1F2937]">{fileName}</span>
                  <span aria-hidden="true" className="mx-1.5 text-[#9CA3AF]">
                    ·
                  </span>
                  <span>
                    {pages.length} {pages.length === 1 ? 'page' : 'pages'}
                  </span>
                  <span aria-hidden="true" className="mx-1.5 text-[#9CA3AF]">
                    ·
                  </span>
                  <span className="font-mono">{formatBytes(totalBytes)}</span>
                  <span aria-hidden="true" className="mx-1.5 text-[#9CA3AF]">
                    ·
                  </span>
                  <span>100% local in browser RAM</span>
                </>
              ) : (
                'Open any PDF, Word (.docx), Excel (.xlsx/.csv), Markdown, HTML, RTF, TXT, or Image locally.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onNewBlankClick}
              className="studio-btn h-8 px-3 rounded-md inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>New Blank PDF</span>
            </button>
            <button
              type="button"
              onClick={onOpenPdfClick}
              className="studio-btn h-8 px-3 rounded-md inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>Open Any Doc</span>
            </button>
            <button
              type="button"
              onClick={onBackToEditor}
              className="h-8 px-3 rounded-md bg-[#111827] hover:bg-[#1F2937] text-white inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Editor</span>
            </button>
          </div>
        </header>

        {/* Focused 6-Card Single-Elevation Utility Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Card 1: Merge Documents */}
          <section className="bg-white border border-[#DCE0E6] rounded-xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-1.5">
              <p className="font-mono text-[11px] text-[#6B7280] tabular-nums">01</p>
              <h2 className="font-display text-[15px] font-semibold text-[#111827]">
                Merge Any Documents
              </h2>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                Append another PDF, Word (.docx), Excel (.xlsx/.csv), Markdown, or image onto your
                current document and reorder pages freely.
              </p>
            </div>
            <button
              type="button"
              onClick={onMergePdfClick}
              className="studio-btn w-full h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>Add Document to Merge</span>
            </button>
          </section>

          {/* Card 2: Split / Extract Pages */}
          <section className="bg-white border border-[#DCE0E6] rounded-xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-1.5">
              <p className="font-mono text-[11px] text-[#6B7280] tabular-nums">02</p>
              <h2 className="font-display text-[15px] font-semibold text-[#111827]">
                Split &amp; Extract Pages
              </h2>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                Pull out specific pages or ranges (like <span className="font-mono">1-2</span> or{' '}
                <span className="font-mono">1, 3</span>) as a clean standalone PDF.
              </p>
            </div>
            <form onSubmit={handleSplitSubmit} className="space-y-2">
              <div key={shakeTick} className={rangeError ? 'studio-shake' : ''}>
                <input
                  type="text"
                  aria-label="Tools hub split page range"
                  aria-invalid={Boolean(rangeError)}
                  value={rangeInput}
                  onChange={(e) => {
                    setRangeInput(e.target.value);
                    if (rangeError) setRangeError(null);
                  }}
                  placeholder={`e.g. 1-${Math.min(2, Math.max(1, pages.length))}`}
                  className={`w-full h-9 px-3 font-mono text-xs bg-[#F8FAFC] border rounded-lg focus:outline-none focus:ring-2 focus:bg-white ${
                    rangeError
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-[#D5D9E0] focus:ring-blue-600'
                  }`}
                />
              </div>
              {rangeError && (
                <p role="alert" className="text-[11px] text-red-600">
                  {rangeError}
                </p>
              )}
              <button
                type="submit"
                disabled={pages.length === 0 || isExporting}
                className="studio-btn w-full h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-40"
              >
                Extract &amp; Download PDF
              </button>
            </form>
          </section>

          {/* Card 3: Compress PDF */}
          <section className="bg-white border border-[#DCE0E6] rounded-xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-1.5">
              <p className="font-mono text-[11px] text-[#6B7280] tabular-nums">03</p>
              <h2 className="font-display text-[15px] font-semibold text-[#111827]">Compress PDF</h2>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                {compressionPreset === 'original'
                  ? 'Lossless QPDF stream optimization — preserves native vector text and forms.'
                  : compressionPreset === 'balanced'
                    ? 'Vector-smart: 150 DPI MozJPEG on heavy scans/photos while keeping text pages crisp.'
                    : 'Vector-smart compact: 110 DPI MozJPEG on scans + lossless QPDF on vector text.'}
              </p>
            </div>
            <div className="space-y-2.5">
              <div
                className="p-0.5 rounded-lg bg-[#ECEFF4] border border-[#DCE0E6] grid grid-cols-3 gap-0.5"
                role="group"
                aria-label="Hub compression level"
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
                    className={`h-7 rounded-md text-[11px] font-medium ${
                      compressionPreset === opt.id
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {lastExportedBytes !== null && (
                <p className="font-mono text-[11px] text-[#15803D] tabular-nums">
                  Last saved: {formatBytes(lastExportedBytes)}
                </p>
              )}
              <button
                type="button"
                disabled={pages.length === 0 || isExporting}
                onClick={() => onCompressAndExport(compressionPreset)}
                className="studio-btn w-full h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                <span>Save Compressed PDF</span>
              </button>
            </div>
          </section>

          {/* Card 4: Images -> PDF */}
          <section className="bg-white border border-[#DCE0E6] rounded-xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-1.5">
              <p className="font-mono text-[11px] text-[#6B7280] tabular-nums">04</p>
              <h2 className="font-display text-[15px] font-semibold text-[#111827]">
                Photos &amp; Images → PDF
              </h2>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                Combine receipts, ID scans, or camera photos into a clean multi-page PDF locally in
                browser memory.
              </p>
            </div>
            <button
              type="button"
              onClick={onImagesToPdfClick}
              className="studio-btn w-full h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <Images className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>Pick JPG / PNG Photos</span>
            </button>
          </section>

          {/* Card 5: Release / Convert to Any Format */}
          <section className="bg-white border border-[#DCE0E6] rounded-xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <p className="font-mono text-[11px] text-[#6B7280] tabular-nums">05</p>
              <h2 className="font-display text-[15px] font-semibold text-[#111827]">
                Release / Convert Format
              </h2>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                Export page {activePageNumber} or all pages with redactions scrubbed — powered by
                Rust OxiPNG and MozJPEG.
              </p>
            </div>
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'png', label: `Page ${activePageNumber} PNG`, Icon: ImageDown },
                    { id: 'jpg', label: `Page ${activePageNumber} JPG`, Icon: ImageDown },
                    { id: 'png-zip', label: 'All PNGs .zip', Icon: FileArchive },
                    { id: 'docx', label: 'Word .docx', Icon: FileText },
                    { id: 'xlsx', label: 'Excel .xlsx', Icon: FileSpreadsheet },
                    { id: 'html', label: 'HTML', Icon: FileCode2 },
                    { id: 'md', label: 'Markdown', Icon: FileText },
                    { id: 'txt', label: 'Text .txt', Icon: FileType },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    disabled={pages.length === 0 || isExporting}
                    onClick={() => onExportFormat(id)}
                    className="h-8 px-2.5 rounded-md bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#E2E8F0] hover:border-[#93C5FD] text-[11px] font-medium text-[#1F2937] inline-flex items-center justify-start gap-1.5 disabled:opacity-40"
                  >
                    <Icon className="w-3.5 h-3.5 text-[#4B5563] shrink-0" aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={pages.length === 0 || isExporting}
                onClick={onProtectPdfClick}
                className="studio-btn w-full h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <Lock className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                <span>Protect PDF with Password (AES-256)</span>
              </button>
            </div>
          </section>

          {/* Card 6: Zero-Trace Privacy Wipe */}
          <section className="bg-white border border-[#FECACA] rounded-xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-1.5">
              <p className="font-mono text-[11px] text-[#B91C1C] tabular-nums">06</p>
              <h2 className="font-display text-[15px] font-semibold text-[#111827]">
                Zero-Trace Privacy Wipe
              </h2>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                Overwrite every PDF byte in RAM with zeros and purge all saved signatures and
                session data immediately — keeping public OCR weights cached.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onWipeSession();
                onBackToEditor();
              }}
              className="studio-btn w-full h-9 px-3 rounded-lg text-xs font-medium text-[#991B1B] inline-flex items-center justify-center gap-1.5"
            >
              <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Wipe Document RAM &amp; Session</span>
            </button>
          </section>
        </div>

        {/* Dedicated Task Workflows — Real crawlable internal links for search & direct sharing */}
        <section
          aria-labelledby="dedicated-workflows-heading"
          className="bg-white border border-[#DCE0E6] rounded-xl p-5 space-y-3.5"
        >
          <div>
            <h2
              id="dedicated-workflows-heading"
              className="font-display text-sm font-semibold text-[#111827]"
            >
              Dedicated Local PDF &amp; Screenshot Workflows
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Bookmark or share direct zero-upload pages tailored for specific document tasks.
            </p>
          </div>
          <nav aria-label="Dedicated PDF workflow pages" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {TOOL_LANDING_SPECS.map((spec) => (
              <a
                key={spec.slug}
                href={spec.path}
                onClick={(e) => {
                  if (
                    onNavigateRoute &&
                    !e.metaKey &&
                    !e.ctrlKey &&
                    !e.shiftKey &&
                    !e.altKey &&
                    e.button === 0
                  ) {
                    e.preventDefault();
                    onNavigateRoute(spec.slug);
                  }
                }}
                className="group rounded-lg bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#E5E7EB] hover:border-[#93C5FD] px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-[#1F2937]"
              >
                <span className="truncate group-hover:text-[#1D4ED8]">{spec.navLabel}</span>
                <ArrowRight
                  className="w-3.5 h-3.5 text-[#9CA3AF] group-hover:text-[#1D4ED8] shrink-0 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </a>
            ))}
          </nav>
        </section>

        <section
          aria-labelledby="guides-comparisons-heading"
          className="bg-white border border-[#DCE0E6] rounded-xl p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2
                id="guides-comparisons-heading"
                className="font-display text-sm font-semibold text-[#111827]"
              >
                Guides, Honest Comparisons &amp; Student Playbooks
              </h2>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Compare FolioPDF with Adobe &amp; cloud sites, verify redaction safety, or read the student PDF toolkit.
              </p>
            </div>
            <a
              href={SITE_ROUTE_PATHS.guides}
              onClick={(e) => {
                if (
                  onNavigateRoute &&
                  !e.metaKey &&
                  !e.ctrlKey &&
                  !e.shiftKey &&
                  !e.altKey &&
                  e.button === 0
                ) {
                  e.preventDefault();
                  onNavigateRoute('guides');
                }
              }}
              className="text-xs font-medium text-[#C2410C] hover:underline shrink-0"
            >
              All guides
            </a>
          </div>
          <nav aria-label="Guides and comparisons" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {EDITORIAL_GUIDE_SPECS.map((guide) => (
              <a
                key={guide.slug}
                href={guide.path}
                onClick={(e) => {
                  if (
                    onNavigateRoute &&
                    !e.metaKey &&
                    !e.ctrlKey &&
                    !e.shiftKey &&
                    !e.altKey &&
                    e.button === 0
                  ) {
                    e.preventDefault();
                    onNavigateRoute(guide.slug);
                  }
                }}
                className="group rounded-lg bg-[#F8FAFC] hover:bg-[#FFF7ED] border border-[#E5E7EB] hover:border-[#FDBA74] px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-[#1F2937]"
              >
                <span className="truncate group-hover:text-[#C2410C]">{guide.navLabel}</span>
                <ArrowRight
                  className="w-3.5 h-3.5 text-[#9CA3AF] group-hover:text-[#C2410C] shrink-0 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </a>
            ))}
          </nav>
        </section>

        {(onOpenLegalRoute || onNavigateRoute) && (
          <footer className="border-t border-[#DCE0E6] pt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B7280]">
            <span>© 2026 FolioPDF · 100% Local Processing</span>
            <nav aria-label="Legal and security links" className="flex flex-wrap items-center gap-4">
              {onNavigateRoute && (
                <a
                  href={SITE_ROUTE_PATHS.guides}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                      e.preventDefault();
                      onNavigateRoute('guides');
                    }
                  }}
                  className="hover:text-[#111827] hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 rounded-xs"
                >
                  Guides
                </a>
              )}
              {(['privacy', 'terms', 'security'] as const).map((route) => {
                const label =
                  route === 'privacy'
                    ? 'Privacy Policy'
                    : route === 'terms'
                      ? 'Terms & Conditions'
                      : 'Security';
                return (
                  <a
                    key={route}
                    href={SITE_ROUTE_PATHS[route]}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                        e.preventDefault();
                        if (onNavigateRoute) onNavigateRoute(route);
                        else onOpenLegalRoute?.(route);
                      }
                    }}
                    className="hover:text-[#111827] hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 rounded-xs"
                  >
                    {label}
                  </a>
                );
              })}
              <a href="/llms.txt" className="font-mono hover:text-[#111827] hover:underline">
                llms.txt
              </a>
            </nav>
          </footer>
        )}
      </div>
    </main>
  );
}
