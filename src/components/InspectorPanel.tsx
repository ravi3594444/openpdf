import { memo, useRef, useState, type RefObject } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  FileArchive,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileType,
  Highlighter,
  ImageDown,
  Lock,
  Minus,
  Plus,
  Printer,
  Replace,
  RotateCcw,
  ScanText,
  Search,
  ShieldAlert,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import type { CachedModelSummary } from '../ai/localAiClient';
import type { OcrEngineMode } from '../ai/modelRegistry';
import { getActiveMatcherFontCatalog } from '../ai/canvasFontMatcher';
import { EVERYDAY_FONT_INDEX, ensureFontsLoadedOnDemand } from '../ai/everydayFontIndex';
import {
  getUnlockedDesktopFonts,
  isLocalFontAccessSupported,
  requestBrowserLocalFonts,
} from '../ai/localFontDiscovery';
import type {
  AcroFormFieldItem,
  CompressionPreset,
  ExportDocumentFormat,
  InspectorTab,
  PageNumberFormat,
  PageNumberPosition,
  PdfAnnotation,
  PdfMetadataInfo,
  PdfPageItem,
  SavedSignature,
  SearchMatch,
  SensitivePatternPreset,
} from '../pdf/types';
import {
  BATCH_PAGE_NUMBER_PREFIX,
  BATCH_WATERMARK_PREFIX,
  SENSITIVE_PATTERN_DEFS,
} from '../pdf/batchOperations';
import { formatBytes } from '../pdf/coordinates';
import { computeSavingsPercent, formatCountdownMs } from '../pdf/privacyVault';

interface InspectorPanelProps {
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  selectedAnnotation: PdfAnnotation | null;
  onDeselectAnnotation: () => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>, commit?: boolean) => void;
  onCopySelectedAnnotation: () => void;
  onDeleteAnnotation: (id: string) => void;
  comparingOriginalAnnotationId?: string | null;
  onSetComparingOriginalAnnotationId?: (id: string | null) => void;
  pages: PdfPageItem[];
  annotations: PdfAnnotation[];
  onJumpToPage: (pageId: string) => void;
  // Find, Replace & Batch Redact
  searchInputRef?: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  activePatternPreset: SensitivePatternPreset | null;
  onSelectPatternPreset: (preset: SensitivePatternPreset | null) => void;
  searchMatches: SearchMatch[];
  onReplaceAllMatches: (replacement: string, caseSensitive: boolean) => void;
  onRedactAllMatches: () => void;
  onHighlightAllMatches: () => void;
  onClearAllRedactions: () => void;
  // Forms, Signatures & Batch Stamps
  formFields: AcroFormFieldItem[];
  formValues: Record<string, string | boolean>;
  onChangeFormValue: (name: string, value: string | boolean) => void;
  savedSignatures: SavedSignature[];
  activeSignatureId: string | null;
  onSelectSignature: (sigId: string) => void;
  onDeleteSignature: (sigId: string) => void;
  onOpenSignatureModal: () => void;
  onApplyPageNumbers: (format: PageNumberFormat, position: PageNumberPosition) => void;
  onRemovePageNumbers: () => void;
  onApplyWatermark: (text: string, color: string, opacity: number) => void;
  onRemoveWatermark: () => void;
  // Export, Print, Compression & Zero-Trace Privacy
  compressionPreset: CompressionPreset;
  onChangeCompressionPreset: (preset: CompressionPreset) => void;
  lastExportedBytes: number | null;
  isExporting: boolean;
  onExportFormat: (format: ExportDocumentFormat) => void;
  onProtectPdfClick: () => void;
  onPrintPdf: () => void;
  metadata: PdfMetadataInfo;
  onChangeMetadata: (patch: Partial<PdfMetadataInfo>) => void;
  scrubMetadata: boolean;
  onToggleScrubMetadata: (scrub: boolean) => void;
  autoWipeAfterExport: boolean;
  onToggleAutoWipeAfterExport: (wipe: boolean) => void;
  idleAutoWipeEnabled: boolean;
  onToggleIdleAutoWipe: (enabled: boolean) => void;
  idleRemainingMs: number;
  onWipeSessionNow: () => void;
  totalBytes: number;
  // Local AI (OCR + Magic Erase)
  activePageTextRunCount: number;
  isAiBusy: boolean;
  aiProgressStage: string | null;
  aiProgressPercent: number;
  ocrEngineMode: OcrEngineMode;
  onChangeOcrEngineMode: (mode: OcrEngineMode) => void;
  onRunLocalOcr: () => void;
  cachedAiSummary: CachedModelSummary;
  onClearCachedAiModels: () => void;
  onCloseMobile?: () => void;
}

const INSPECTOR_COLORS = ['#111827', '#1D4ED8', '#DC2626', '#15803D', '#FACC15', '#FFFFFF'];
const PATTERN_ORDER: SensitivePatternPreset[] = ['email', 'ssn', 'phone', 'account', 'currency'];

export const InspectorPanel = memo(function InspectorPanel({
  activeTab,
  onChangeTab,
  selectedAnnotation,
  onDeselectAnnotation,
  onUpdateAnnotation,
  onCopySelectedAnnotation,
  onDeleteAnnotation,
  comparingOriginalAnnotationId = null,
  onSetComparingOriginalAnnotationId,
  pages,
  annotations,
  onJumpToPage,
  searchInputRef,
  searchQuery,
  onChangeSearchQuery,
  activePatternPreset,
  onSelectPatternPreset,
  searchMatches,
  onReplaceAllMatches,
  onRedactAllMatches,
  onHighlightAllMatches,
  onClearAllRedactions,
  formFields,
  formValues,
  onChangeFormValue,
  savedSignatures,
  activeSignatureId,
  onSelectSignature,
  onDeleteSignature,
  onOpenSignatureModal,
  onApplyPageNumbers,
  onRemovePageNumbers,
  onApplyWatermark,
  onRemoveWatermark,
  compressionPreset,
  onChangeCompressionPreset,
  lastExportedBytes,
  isExporting,
  onExportFormat,
  onProtectPdfClick,
  onPrintPdf,
  metadata,
  onChangeMetadata,
  scrubMetadata,
  onToggleScrubMetadata,
  autoWipeAfterExport,
  onToggleAutoWipeAfterExport,
  idleAutoWipeEnabled,
  onToggleIdleAutoWipe,
  idleRemainingMs,
  onWipeSessionNow,
  totalBytes,
  activePageTextRunCount,
  isAiBusy,
  aiProgressStage,
  aiProgressPercent,
  ocrEngineMode,
  onChangeOcrEngineMode,
  onRunLocalOcr,
  cachedAiSummary,
  onClearCachedAiModels,
  onCloseMobile,
}: InspectorPanelProps) {
  const [pageNumFormat, setPageNumFormat] = useState<PageNumberFormat>('page-of');
  const [pageNumPos, setPageNumPos] = useState<PageNumberPosition>('bottom-right');
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [watermarkColor, setWatermarkColor] = useState('#B91C1C');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.16);
  const [replaceText, setReplaceText] = useState('');
  const [replaceCaseSensitive, setReplaceCaseSensitive] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [desktopFontCount, setDesktopFontCount] = useState<number>(() => getUnlockedDesktopFonts().length);
  const [isUnlockingDesktopFonts, setIsUnlockingDesktopFonts] = useState(false);
  const committedInspectorTextIdRef = useRef<string | null>(null);

  const clampedMatchIdx =
    searchMatches.length > 0 ? Math.min(activeMatchIdx, searchMatches.length - 1) : 0;

  const stepSearchMatch = (delta: number) => {
    if (searchMatches.length === 0) return;
    const nextIdx = (clampedMatchIdx + delta + searchMatches.length) % searchMatches.length;
    setActiveMatchIdx(nextIdx);
    onJumpToPage(searchMatches[nextIdx].pageId);
  };

  const activeFontCatalog = getActiveMatcherFontCatalog();
  const canUnlockDesktopFonts = isLocalFontAccessSupported();
  const redactions = annotations.filter((a) => a.kind === 'redact');
  const redactedPageIds = Array.from(new Set(redactions.map((r) => r.pageId)));
  const hasBatchPageNums = annotations.some((a) => a.id.startsWith(BATCH_PAGE_NUMBER_PREFIX));
  const hasBatchWatermark = annotations.some((a) => a.id.startsWith(BATCH_WATERMARK_PREFIX));

  const tabs: Array<{ id: InspectorTab; label: string; badge?: number }> = [
    { id: 'find', label: 'Find', badge: redactions.length > 0 ? redactions.length : undefined },
    { id: 'forms', label: 'Forms', badge: formFields.length > 0 ? formFields.length : undefined },
    { id: 'export', label: 'Export' },
  ];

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
        aria-label="Document and selection inspector"
        className="w-[284px] shrink-0 bg-white border-l border-[#DCE0E6] flex flex-col h-full md:max-lg:absolute md:max-lg:right-0 md:max-lg:inset-y-0 md:max-lg:z-30 md:max-lg:shadow-xl max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:w-full max-md:h-[74vh] max-md:rounded-t-2xl max-md:z-50 max-md:shadow-2xl max-md:border-l-0 max-md:border-t"
      >
        {/* Mobile Bottom Sheet Handle & Close Header */}
        {onCloseMobile && (
          <div className="md:hidden shrink-0 border-b border-[#E5E7EB] px-4 pt-2 pb-2 flex flex-col gap-1.5">
            <span className="w-10 h-1 rounded-full bg-[#CBD5E1] mx-auto" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <span className="font-display text-xs font-semibold text-[#111827]">
                {selectedAnnotation ? 'Edit Selection' : 'Inspector'}
              </span>
              <button
                type="button"
                onClick={onCloseMobile}
                className="text-xs font-semibold text-[#1D4ED8] px-2 py-0.5 rounded"
              >
                Done
              </button>
            </div>
          </div>
        )}
      {selectedAnnotation ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
            <div>
              <button
                type="button"
                onClick={onDeselectAnnotation}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline mb-0.5"
              >
                <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                <span>Document</span>
              </button>
              <h2 className="font-display text-sm font-semibold text-[#111827] capitalize">
                {selectedAnnotation.kind === 'rect'
                  ? 'Box'
                  : selectedAnnotation.kind === 'ink'
                    ? 'Drawing'
                    : selectedAnnotation.kind === 'move-region'
                      ? 'Move Region'
                      : selectedAnnotation.kind.replace('-', ' ')}
              </h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onCopySelectedAnnotation}
                title="Copy to paste onto another page (Ctrl+C)"
                aria-label="Copy selected annotation"
                className="studio-btn h-8 px-2 rounded-md inline-flex items-center gap-1 text-xs font-medium text-[#374151]"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteAnnotation(selectedAnnotation.id)}
                aria-label="Delete selected annotation"
                className="studio-btn h-8 px-2.5 rounded-md inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C]"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          </div>

          {/* Exact normalized geometry readout */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
              <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded px-2.5 py-1.5 flex justify-between">
                <span className="text-[#6B7280]">X</span>
                <span className="text-[#111827]">{Math.round(selectedAnnotation.rect.x * 100)}%</span>
              </div>
              <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded px-2.5 py-1.5 flex justify-between">
                <span className="text-[#6B7280]">Y</span>
                <span className="text-[#111827]">{Math.round(selectedAnnotation.rect.y * 100)}%</span>
              </div>
              <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded px-2.5 py-1.5 flex justify-between">
                <span className="text-[#6B7280]">W</span>
                <span className="text-[#111827]">{Math.round(selectedAnnotation.rect.w * 100)}%</span>
              </div>
              <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded px-2.5 py-1.5 flex justify-between">
                <span className="text-[#6B7280]">H</span>
                <span className="text-[#111827]">{Math.round(selectedAnnotation.rect.h * 100)}%</span>
              </div>
            </div>
            <p className="text-[10.5px] text-[#6B7280]">
              Arrow keys nudge 1pt (Shift+Arrows 10pt) · Ctrl+C / Ctrl+V across pages.
            </p>
          </div>

          {(selectedAnnotation.kind === 'text' || selectedAnnotation.kind === 'edit-text') && (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="inspector-text-content"
                  className="block text-xs font-medium text-[#374151] mb-1"
                >
                  Text Content
                </label>
                <textarea
                  id="inspector-text-content"
                  rows={3}
                  value={selectedAnnotation.text ?? ''}
                  onChange={(e) => {
                    const shouldCommit = committedInspectorTextIdRef.current !== selectedAnnotation.id;
                    if (shouldCommit) {
                      committedInspectorTextIdRef.current = selectedAnnotation.id;
                    }
                    onUpdateAnnotation(
                      selectedAnnotation.id,
                      { text: e.target.value, renderedPatchDataUrl: undefined },
                      shouldCommit
                    );
                  }}
                  onBlur={() => {
                    committedInspectorTextIdRef.current = null;
                  }}
                  className="w-full px-2.5 py-2 text-xs text-[#111827] border border-[#D5D9E0] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="inspector-font-family"
                    className="block text-xs font-medium text-[#374151] mb-1"
                  >
                    Font
                    {selectedAnnotation.matchedFontConfidence != null &&
                      selectedAnnotation.matchedFontConfidence > 0 && (
                        <span className="ml-1 text-[10px] font-normal text-[#2563EB]">
                          ({Math.round(selectedAnnotation.matchedFontConfidence * 100)}% match)
                        </span>
                      )}
                  </label>
                  <select
                    id="inspector-font-family"
                    value={
                      selectedAnnotation.matchedFontCss ??
                      (selectedAnnotation.fontFamily === 'serif'
                        ? activeFontCatalog.find((f) => f.id === 'georgia')?.cssFamily ?? activeFontCatalog[0].cssFamily
                        : selectedAnnotation.fontFamily === 'mono'
                          ? activeFontCatalog.find((f) => f.id === 'courier')?.cssFamily ?? activeFontCatalog[0].cssFamily
                          : activeFontCatalog.find((f) => f.id === 'arial')?.cssFamily ?? activeFontCatalog[0].cssFamily)
                    }
                    onChange={(e) => {
                      const css = e.target.value;
                      const cat = activeFontCatalog.find((f) => f.cssFamily === css);
                      const alt = selectedAnnotation.matchedFontAlternatives?.find(
                        (a) => a.cssFamily === css
                      );
                      const patch = {
                        matchedFontCss: css,
                        matchedFontLabel: alt?.label ?? cat?.label ?? 'Custom',
                        fontFamily: alt?.pdfFallback ?? cat?.pdfFallback ?? 'sans',
                        ocrInkGeometry: selectedAnnotation.ocrInkGeometry
                          ? { ...selectedAnnotation.ocrInkGeometry, strokeDelta: 0 }
                          : undefined,
                        renderedPatchDataUrl: undefined,
                      };
                      const onDemandEntry = cat
                        ? EVERYDAY_FONT_INDEX.find((f) => f.id === cat.id && f.googleFamilySpec && !f.preloaded)
                        : undefined;
                      if (onDemandEntry) {
                        void ensureFontsLoadedOnDemand(
                          [onDemandEntry],
                          selectedAnnotation.text || 'Ag',
                          1400
                        ).then(() => {
                          onUpdateAnnotation(selectedAnnotation.id, patch, true);
                        });
                      } else {
                        onUpdateAnnotation(selectedAnnotation.id, patch, true);
                      }
                    }}
                    className="w-full h-8 px-2 text-xs border border-[#D5D9E0] rounded-md bg-white"
                  >
                    {selectedAnnotation.matchedFontCss &&
                      !activeFontCatalog.some(
                        (f) => f.cssFamily === selectedAnnotation.matchedFontCss
                      ) &&
                      !(selectedAnnotation.matchedFontAlternatives ?? []).some(
                        (a) => a.cssFamily === selectedAnnotation.matchedFontCss
                      ) && (
                        <optgroup label="Document Font">
                          <option value={selectedAnnotation.matchedFontCss}>
                            {selectedAnnotation.matchedFontLabel || 'Document Font'}
                          </option>
                        </optgroup>
                      )}
                    {selectedAnnotation.matchedFontAlternatives &&
                      selectedAnnotation.matchedFontAlternatives.length > 0 && (
                        <optgroup label="Best Visual Matches">
                          {selectedAnnotation.matchedFontAlternatives.map((alt, idx) => (
                            <option key={`insp-match-${alt.label}-${idx}`} value={alt.cssFamily}>
                              {alt.label} ({Math.round(alt.score * 100)}%)
                            </option>
                          ))}
                        </optgroup>
                      )}
                    <optgroup label="All Fonts">
                      {activeFontCatalog.map((f) => (
                        <option key={`insp-all-${f.id}`} value={f.cssFamily}>
                          {f.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="inspector-font-size"
                    className="block text-xs font-medium text-[#374151] mb-1"
                  >
                    Size (pt)
                  </label>
                  <input
                    id="inspector-font-size"
                    type="number"
                    min={4}
                    max={144}
                    step={0.5}
                    value={selectedAnnotation.fontSize ?? 12}
                    onChange={(e) =>
                      onUpdateAnnotation(
                        selectedAnnotation.id,
                        {
                          fontSize: Math.max(4, Math.min(144, Number(e.target.value) || 12)),
                          renderedPatchDataUrl: undefined,
                        },
                        true
                      )
                    }
                    className="w-full h-8 px-2 font-mono text-xs tabular-nums border border-[#D5D9E0] rounded-md"
                  />
                </div>
              </div>

              {selectedAnnotation.isOcrEdit &&
                selectedAnnotation.matchedFontAlternatives &&
                selectedAnnotation.matchedFontAlternatives.length > 1 && (
                  <div
                    role="group"
                    aria-label="Top matched fonts"
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {selectedAnnotation.matchedFontAlternatives.slice(0, 3).map((alt, idx) => {
                      const isCurrent =
                        selectedAnnotation.matchedFontCss === alt.cssFamily &&
                        selectedAnnotation.matchedFontLabel === alt.label;
                      const shortLabel = alt.label
                        .split('/')[0]
                        .trim()
                        .replace(/\s+(Bold|Regular|Medium|SemiBold|Italic)$/i, '');
                      return (
                        <button
                          key={`quick-font-${alt.label}-${idx}`}
                          type="button"
                          aria-pressed={isCurrent}
                          title={`${alt.label} (${Math.round(alt.score * 100)}% visual match)`}
                          onClick={() =>
                            onUpdateAnnotation(
                              selectedAnnotation.id,
                              {
                                matchedFontCss: alt.cssFamily,
                                matchedFontLabel: alt.label,
                                fontFamily: alt.pdfFallback,
                                fontWeightNumeric: alt.weight,
                                fontWeight: alt.weight >= 600 ? 'bold' : 'normal',
                                fontStyle: alt.style,
                                ocrInkGeometry: selectedAnnotation.ocrInkGeometry
                                  ? { ...selectedAnnotation.ocrInkGeometry, strokeDelta: 0 }
                                  : undefined,
                                renderedPatchDataUrl: undefined,
                              },
                              true
                            )
                          }
                          className={`h-7 px-2 rounded text-[11px] font-medium truncate border transition-colors ${
                            isCurrent
                              ? 'bg-[#111827] text-white border-[#111827]'
                              : 'bg-white text-[#374151] border-[#D5D9E0] hover:bg-[#F3F4F6]'
                          }`}
                        >
                          {shortLabel}
                        </button>
                      );
                    })}
                  </div>
                )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-[#374151]">Alignment</span>
                  {selectedAnnotation.isOcrEdit && (
                    <span className="text-[10px] text-[#6B7280]">
                      {selectedAnnotation.miganBackdropApplied
                        ? 'MI-GAN textured heal active'
                        : 'Auto-matched'}
                    </span>
                  )}
                </div>
                <div
                  role="group"
                  aria-label="Text alignment"
                  className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#F3F4F6] border border-[#DCE0E6]"
                >
                  {(
                    [
                      { id: 'left', label: 'Left', Icon: AlignLeft },
                      { id: 'center', label: 'Center', Icon: AlignCenter },
                      { id: 'right', label: 'Right', Icon: AlignRight },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = (selectedAnnotation.textAlign ?? 'left') === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          onUpdateAnnotation(
                            selectedAnnotation.id,
                            { textAlign: id, renderedPatchDataUrl: undefined },
                            true
                          )
                        }
                        className={`h-7 rounded inline-flex items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-white text-[#111827] shadow-xs'
                            : 'text-[#4B5563] hover:text-[#111827]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedAnnotation.kind === 'edit-text' && canUnlockDesktopFonts && (
                <button
                  type="button"
                  disabled={isUnlockingDesktopFonts}
                  onClick={async () => {
                    setIsUnlockingDesktopFonts(true);
                    try {
                      const res = await requestBrowserLocalFonts();
                      setDesktopFontCount(res.count);
                    } catch {
                      // User dismissed browser permission dialog
                    } finally {
                      setIsUnlockingDesktopFonts(false);
                    }
                  }}
                  className="studio-btn w-full h-7 px-2.5 rounded-md text-[11px] font-medium text-[#374151] inline-flex items-center justify-center gap-1.5"
                >
                  <span>
                    {isUnlockingDesktopFonts
                      ? 'Loading Desktop Fonts...'
                      : desktopFontCount > 0
                        ? `Desktop Fonts Ready (+${desktopFontCount})`
                        : 'Use Installed Desktop Fonts'}
                  </span>
                </button>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const nextBold = selectedAnnotation.fontWeight !== 'bold';
                    onUpdateAnnotation(
                      selectedAnnotation.id,
                      {
                        fontWeight: nextBold ? 'bold' : 'normal',
                        fontWeightNumeric: nextBold ? 700 : 400,
                        ocrInkGeometry: selectedAnnotation.ocrInkGeometry
                          ? { ...selectedAnnotation.ocrInkGeometry, strokeDelta: 0 }
                          : undefined,
                        renderedPatchDataUrl: undefined,
                      },
                      true
                    );
                  }}
                  className={`h-8 px-3 rounded-md text-xs font-semibold border ${
                    selectedAnnotation.fontWeight === 'bold'
                      ? 'bg-[#111827] text-white border-[#111827]'
                      : 'studio-btn'
                  }`}
                >
                  Bold
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const nextItalic = selectedAnnotation.fontStyle !== 'italic';
                    onUpdateAnnotation(
                      selectedAnnotation.id,
                      {
                        fontStyle: nextItalic ? 'italic' : 'normal',
                        renderedPatchDataUrl: undefined,
                      },
                      true
                    );
                  }}
                  className={`h-8 px-3 rounded-md text-xs italic font-serif border ${
                    selectedAnnotation.fontStyle === 'italic'
                      ? 'bg-[#111827] text-white border-[#111827]'
                      : 'studio-btn'
                  }`}
                >
                  Italic
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateAnnotation(
                      selectedAnnotation.id,
                      {
                        backgroundColor: selectedAnnotation.backgroundColor ? undefined : '#FFFFFF',
                        renderedPatchDataUrl: undefined,
                      },
                      true
                    )
                  }
                  className={`h-8 px-3 rounded-md text-xs font-medium border ${
                    selectedAnnotation.backgroundColor
                      ? 'bg-[#E9EEF9] text-[#1D4ED8] border-[#BFDBFE]'
                      : 'studio-btn'
                  }`}
                >
                  Whiteout Backing
                </button>
              </div>

              {selectedAnnotation.isOcrEdit && selectedAnnotation.ocrInkGeometry && (() => {
                const geom = selectedAnnotation.ocrInkGeometry;
                const trackingVal = selectedAnnotation.letterSpacingEm ?? 0;
                const strokeVal = geom.strokeDelta ?? 0;
                const baselineVal = geom.baselineNudgePx ?? 0;
                const autoTracking = geom.autoLetterSpacingEm ?? 0;
                const autoStroke = geom.autoStrokeDelta ?? 0;
                const isModified =
                  Math.abs(trackingVal - autoTracking) >= 0.002 ||
                  Math.abs(strokeVal - autoStroke) >= 0.015 ||
                  Math.abs(baselineVal) >= 0.1;
                const isComparing = comparingOriginalAnnotationId === selectedAnnotation.id;

                return (
                  <div className="pt-2.5 mt-1 border-t border-[#E5E7EB] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#111827]">Match Polish</span>
                      <div className="flex items-center gap-1.5">
                        {isModified && (
                          <button
                            type="button"
                            aria-label="Reset Match Polish to auto-matched defaults"
                            onClick={() =>
                              onUpdateAnnotation(
                                selectedAnnotation.id,
                                {
                                  letterSpacingEm: autoTracking,
                                  ocrInkGeometry: {
                                    ...geom,
                                    strokeDelta: autoStroke,
                                    baselineNudgePx: 0,
                                  },
                                  renderedPatchDataUrl: undefined,
                                },
                                true
                              )
                            }
                            className="h-6 px-1.5 rounded text-[10px] font-medium text-[#4B5563] hover:text-[#111827] hover:bg-[#EFF2F7] inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                            <span>Reset</span>
                          </button>
                        )}
                        {selectedAnnotation.sourceCropDataUrl && onSetComparingOriginalAnnotationId && (
                          <button
                            type="button"
                            aria-label="Hold to compare with original screenshot"
                            aria-pressed={isComparing}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSetComparingOriginalAnnotationId(selectedAnnotation.id);
                            }}
                            onPointerUp={() => onSetComparingOriginalAnnotationId(null)}
                            onPointerLeave={() => {
                              if (isComparing) onSetComparingOriginalAnnotationId(null);
                            }}
                            onPointerCancel={() => onSetComparingOriginalAnnotationId(null)}
                            onKeyDown={(e) => {
                              if (e.key === ' ' || e.key === 'Enter') {
                                e.preventDefault();
                                onSetComparingOriginalAnnotationId(isComparing ? null : selectedAnnotation.id);
                              }
                            }}
                            className={`h-6 px-2 rounded text-[10px] font-medium border inline-flex items-center gap-1 transition-colors select-none ${
                              isComparing
                                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                                : 'bg-white text-[#374151] border-[#D5D9E0] hover:bg-[#F3F4F6]'
                            }`}
                          >
                            <Eye className="w-3 h-3" aria-hidden="true" />
                            <span>{isComparing ? 'Original' : 'Compare'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div>
                        <div className="flex items-center justify-between text-[11px] mb-0.5">
                          <label htmlFor="polish-tracking" className="text-[#4B5563]">
                            Tracking
                          </label>
                          <span className="font-mono text-[10px] text-[#374151] tabular-nums">
                            {trackingVal >= 0 ? `+${trackingVal.toFixed(3)}` : trackingVal.toFixed(3)}em
                          </span>
                        </div>
                        <input
                          id="polish-tracking"
                          type="range"
                          min={-0.06}
                          max={0.1}
                          step={0.005}
                          value={trackingVal}
                          onChange={(e) =>
                            onUpdateAnnotation(
                              selectedAnnotation.id,
                              {
                                letterSpacingEm: Number(e.target.value),
                                renderedPatchDataUrl: undefined,
                              },
                              false
                            )
                          }
                          className="w-full h-1.5 accent-[#1D4ED8] cursor-pointer"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px] mb-0.5">
                          <label htmlFor="polish-stroke" className="text-[#4B5563]">
                            Stroke Weight
                          </label>
                          <span className="font-mono text-[10px] text-[#374151] tabular-nums">
                            {strokeVal >= 0 ? `+${Math.round(strokeVal * 100)}` : Math.round(strokeVal * 100)}%
                          </span>
                        </div>
                        <input
                          id="polish-stroke"
                          type="range"
                          min={-0.4}
                          max={0.45}
                          step={0.05}
                          value={strokeVal}
                          onChange={(e) =>
                            onUpdateAnnotation(
                              selectedAnnotation.id,
                              {
                                ocrInkGeometry: {
                                  ...geom,
                                  strokeDelta: Number(e.target.value),
                                },
                                renderedPatchDataUrl: undefined,
                              },
                              false
                            )
                          }
                          className="w-full h-1.5 accent-[#1D4ED8] cursor-pointer"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-[#4B5563]">Baseline Nudge</span>
                        <div className="inline-flex items-center border border-[#D5D9E0] rounded-md bg-white overflow-hidden">
                          <button
                            type="button"
                            aria-label="Nudge baseline up"
                            onClick={() =>
                              onUpdateAnnotation(
                                selectedAnnotation.id,
                                {
                                  ocrInkGeometry: {
                                    ...geom,
                                    baselineNudgePx: Math.max(-3, Math.round((baselineVal - 0.5) * 10) / 10),
                                  },
                                  renderedPatchDataUrl: undefined,
                                },
                                true
                              )
                            }
                            className="h-6 w-6 inline-flex items-center justify-center text-[#374151] hover:bg-[#F3F4F6]"
                          >
                            <Minus className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <span className="px-2 font-mono text-[10px] text-[#111827] tabular-nums min-w-[44px] text-center">
                            {baselineVal >= 0 ? `+${baselineVal.toFixed(1)}` : baselineVal.toFixed(1)}pt
                          </span>
                          <button
                            type="button"
                            aria-label="Nudge baseline down"
                            onClick={() =>
                              onUpdateAnnotation(
                                selectedAnnotation.id,
                                {
                                  ocrInkGeometry: {
                                    ...geom,
                                    baselineNudgePx: Math.min(3, Math.round((baselineVal + 0.5) * 10) / 10),
                                  },
                                  renderedPatchDataUrl: undefined,
                                },
                                true
                              )
                            }
                            className="h-6 w-6 inline-flex items-center justify-center text-[#374151] hover:bg-[#F3F4F6]"
                          >
                            <Plus className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {selectedAnnotation.kind !== 'redact' &&
            selectedAnnotation.kind !== 'signature' &&
            selectedAnnotation.kind !== 'image' &&
            selectedAnnotation.kind !== 'move-region' && (() => {
              const isWhiteout = selectedAnnotation.kind === 'whiteout';
              const activeHex = isWhiteout
                ? selectedAnnotation.backgroundColor || '#FFFFFF'
                : selectedAnnotation.color;
              const applyColor = (hex: string) =>
                onUpdateAnnotation(
                  selectedAnnotation.id,
                  isWhiteout
                    ? { color: hex, backgroundColor: hex }
                    : { color: hex, renderedPatchDataUrl: undefined },
                  true
                );
              const swatches = isWhiteout
                ? Array.from(new Set(['#FFFFFF', '#111827', '#000000', ...INSPECTOR_COLORS]))
                : INSPECTOR_COLORS;
              return (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#374151]">
                    {isWhiteout ? 'Patch Fill Color' : 'Color'}
                  </p>
                  <span className="font-mono text-[10.5px] text-[#6B7280] uppercase">
                    {activeHex}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {swatches.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Set color ${hex}`}
                      onClick={() => applyColor(hex)}
                      className={`w-6 h-6 rounded-full border ${
                        activeHex.toLowerCase() === hex.toLowerCase()
                          ? 'ring-2 ring-offset-1 ring-[#111827] border-white'
                          : 'border-black/20'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <label
                    title={`Pick custom color (${activeHex})`}
                    className="relative w-6 h-6 rounded-full border border-black/30 cursor-pointer overflow-hidden ring-1 ring-inset ring-white/50"
                    style={{ backgroundColor: activeHex }}
                  >
                    <input
                      type="color"
                      aria-label="Custom inspector color"
                      value={/^#[0-9a-fA-F]{6}$/.test(activeHex) ? activeHex : '#111827'}
                      onChange={(e) => applyColor(e.target.value.toUpperCase())}
                      className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                    />
                  </label>
                  {selectedAnnotation.originalColor &&
                    selectedAnnotation.originalColor.toLowerCase() !==
                      activeHex.toLowerCase() && (
                      <button
                        type="button"
                        onClick={() => applyColor(selectedAnnotation.originalColor!)}
                        className="studio-btn h-6 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1.5"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                          style={{ backgroundColor: selectedAnnotation.originalColor }}
                        />
                        <span>Original</span>
                      </button>
                    )}
                </div>
              </div>
              );
            })()}

          {selectedAnnotation.kind === 'move-region' && (
            <div className="p-3 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1E3A8A] leading-relaxed">
              <strong>Cut &amp; Auto-Heal Active:</strong> Drag anywhere to reposition. Hold{' '}
              <kbd className="font-mono px-1 py-0.5 bg-white/80 rounded border border-[#BFDBFE] text-[10px]">
                Shift
              </kbd>{' '}
              while resizing to lock proportions, or press <strong>Delete</strong> to restore the
              original spot.
            </div>
          )}

          {selectedAnnotation.kind === 'redact' && (
            <div className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] leading-relaxed">
              <strong>True Burn-In Redaction:</strong> On export, this page is rasterized at 2×
              resolution with solid black permanently replacing these pixels so hidden text cannot
              be selected or extracted.
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Recessed Segmented 3-Tab Strip: Find | Forms | Export */}
          <div className="p-2.5 border-b border-[#E5E7EB] bg-[#FAFAFB] shrink-0">
            <div
              role="tablist"
              aria-label="Inspector sections"
              className="p-0.5 rounded-lg bg-[#ECEFF4] border border-[#DCE0E6] grid grid-cols-3 gap-0.5"
            >
              {tabs.map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => onChangeTab(tab.id)}
                    className={`h-7 px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                      selected
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.badge !== undefined && (
                      <span
                        className={`font-mono text-[10.5px] tabular-nums ${
                          selected ? 'text-[#1D4ED8] font-semibold' : 'text-[#6B7280]'
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#E5E7EB]">
            {/* TAB 1: FIND, REPLACE & BATCH REDACT */}
            {activeTab === 'find' && (
              <>
                <section className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">
                      Find, Replace &amp; Redact
                    </h2>
                    {searchMatches.length > 0 ? (
                      <div className="inline-flex items-center gap-1">
                        <span className="font-mono text-[11px] text-[#4B5563] tabular-nums">
                          {clampedMatchIdx + 1}/{searchMatches.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => stepSearchMatch(-1)}
                          aria-label="Previous search match"
                          title="Previous match (Shift+Enter)"
                          className="h-5 w-5 inline-flex items-center justify-center rounded border border-[#D5D9E0] bg-white text-[#374151] hover:bg-[#F3F4F6]"
                        >
                          <ChevronUp className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => stepSearchMatch(1)}
                          aria-label="Next search match"
                          title="Next match (Enter)"
                          className="h-5 w-5 inline-flex items-center justify-center rounded border border-[#D5D9E0] bg-white text-[#374151] hover:bg-[#F3F4F6]"
                        >
                          <ChevronDown className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (searchQuery.trim() || activePatternPreset) ? (
                      <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                        0 matches
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] text-[#9CA3AF]">Ctrl+F</span>
                    )}
                  </div>

                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      ref={searchInputRef}
                      type="search"
                      aria-label="Search text inside PDF"
                      value={searchQuery}
                      onChange={(e) => {
                        setActiveMatchIdx(0);
                        onChangeSearchQuery(e.target.value);
                        if (activePatternPreset) onSelectPatternPreset(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && searchMatches.length > 0) {
                          e.preventDefault();
                          stepSearchMatch(e.shiftKey ? -1 : 1);
                        }
                      }}
                      placeholder="Find word, name, or ID..."
                      className="w-full h-8 pl-8 pr-2.5 text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  {/* Batch Find & Replace (free-text search mode) */}
                  {searchQuery.trim().length > 0 && !activePatternPreset && (
                    <div className="space-y-1.5 pt-0.5">
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1 min-w-0">
                          <Replace
                            className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            aria-label="Replace matched text with"
                            value={replaceText}
                            onChange={(e) => setReplaceText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && searchMatches.length > 0) {
                                e.preventDefault();
                                onReplaceAllMatches(replaceText, replaceCaseSensitive);
                              }
                            }}
                            placeholder="Replace with..."
                            className="w-full h-8 pl-8 pr-2 text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={searchMatches.length === 0}
                          onClick={() => onReplaceAllMatches(replaceText, replaceCaseSensitive)}
                          className="h-8 px-2.5 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium shrink-0 disabled:opacity-40"
                        >
                          Replace All
                        </button>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#4B5563] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={replaceCaseSensitive}
                          onChange={(e) => setReplaceCaseSensitive(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#1D4ED8] focus:ring-blue-600"
                        />
                        <span>Match exact case</span>
                      </label>
                    </div>
                  )}

                  {/* Sensitive Data Auto-Detectors (100% Local Regex) */}
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-[#4B5563]">
                      Detect sensitive patterns
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {PATTERN_ORDER.map((presetId) => {
                        const def = SENSITIVE_PATTERN_DEFS[presetId];
                        const isActive = activePatternPreset === presetId;
                        return (
                          <button
                            key={presetId}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => {
                              setActiveMatchIdx(0);
                              onChangeSearchQuery('');
                              onSelectPatternPreset(isActive ? null : presetId);
                            }}
                            className={`h-7 px-2.5 rounded-md text-[11px] font-medium border ${
                              isActive
                                ? 'bg-[#1D4ED8] text-white border-[#1E40AF]'
                                : 'bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[#374151] border-[#E2E8F0] hover:border-[#93C5FD]'
                            }`}
                          >
                            {def.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Batch Action Controls */}
                  {searchMatches.length > 0 && (
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={onRedactAllMatches}
                        className="h-8 px-2.5 rounded-md bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 shadow-sm"
                      >
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Redact All ({searchMatches.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={onHighlightAllMatches}
                        className="studio-btn h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5"
                      >
                        <Highlighter
                          className="w-3.5 h-3.5 text-[#CA8A04] shrink-0"
                          aria-hidden="true"
                        />
                        <span>Highlight All</span>
                      </button>
                    </div>
                  )}

                  {(searchQuery.trim() || activePatternPreset) && searchMatches.length === 0 && (
                    <p className="text-[11px] text-[#6B7280] bg-[#F8FAFC] border border-[#E5E7EB] rounded px-2.5 py-2">
                      No matches found across {pages.length}{' '}
                      {pages.length === 1 ? 'page' : 'pages'}.
                    </p>
                  )}

                  {searchMatches.length > 0 && (
                    <div className="max-h-44 overflow-y-auto divide-y divide-[#F3F4F6] border border-[#E5E7EB] rounded-md">
                      {searchMatches.slice(0, 30).map((match, idx) => (
                        <button
                          key={match.runId}
                          type="button"
                          onClick={() => {
                            setActiveMatchIdx(idx);
                            onJumpToPage(match.pageId);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 ${
                            idx === clampedMatchIdx
                              ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                              : 'hover:bg-[#F3F4F6]'
                          }`}
                        >
                          <span className="truncate font-mono text-[#1F2937]">{match.text}</span>
                          <span className="font-mono text-[#6B7280] tabular-nums shrink-0">
                            p.{match.pageNumber}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Redaction Security Audit */}
                <section className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">Redaction Security</h2>
                    <span className="font-mono text-[11px] tabular-nums text-[#6B7280]">
                      {redactions.length} marked
                    </span>
                  </div>

                  <p className="text-[11px] text-[#4B5563] leading-relaxed">
                    {redactions.length > 0
                      ? `${redactions.length} region(s) across ${redactedPageIds.length} page(s) will be permanently pixel-burned at 2× on export — zero underlying text survives.`
                      : 'Search any sensitive value above and click Redact All, or draw boxes with the Redact tool (R).'}
                  </p>

                  {redactedPageIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {redactedPageIds.map((pid) => {
                        const idx = pages.findIndex((p) => p.id === pid);
                        if (idx === -1) return null;
                        return (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => onJumpToPage(pid)}
                            className="h-6 px-2 rounded-md bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] text-[11px] font-mono tabular-nums text-[#B91C1C]"
                          >
                            Page {idx + 1}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={onClearAllRedactions}
                        className="ml-auto text-[11px] font-medium text-[#6B7280] hover:text-[#B91C1C]"
                      >
                        Clear all
                      </button>
                    </div>
                  )}
                </section>

                {/* Local OCR for Scanned PDFs & Screenshots (OCRia-nano 1.5 Multilingual / PP-OCRv5 English) */}
                <section className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">Local OCR</h2>
                    <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                      {activePageTextRunCount}{' '}
                      {activePageTextRunCount === 1 ? 'line' : 'lines'}
                    </span>
                  </div>

                  <div>
                    <label
                      htmlFor="inspector-ocr-engine"
                      className="block text-[11px] font-medium text-[#374151] mb-1"
                    >
                      OCR Engine (100% Local)
                    </label>
                    <select
                      id="inspector-ocr-engine"
                      value={ocrEngineMode}
                      disabled={isAiBusy}
                      onChange={(e) => onChangeOcrEngineMode(e.target.value as OcrEngineMode)}
                      className="w-full h-8 px-2 text-xs border border-[#D5D9E0] rounded-md bg-white text-[#111827] disabled:opacity-50"
                    >
                      <option value="ocria-multilingual">
                        Multilingual Auto (OCRia-nano 1.5)
                      </option>
                      <option value="ppocr-english">Fast English (PP-OCRv5)</option>
                    </select>
                  </div>

                  <p className="text-[11px] text-[#4B5563] leading-relaxed">
                    {ocrEngineMode === 'ocria-multilingual'
                      ? 'Auto-detects English, Hindi, Arabic, CJK, Tamil, Cyrillic & more — downloading only the language pack on this page.'
                      : activePageTextRunCount === 0
                        ? 'No selectable text on this page. Run local PP-OCRv5 (~10 MB on first use) for fast English scans & screenshots.'
                        : 'Re-scan this page locally with PP-OCRv5 English.'}
                  </p>

                  {isAiBusy && aiProgressStage && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-[#1D4ED8]">
                        <span className="truncate">{aiProgressStage}</span>
                        <span className="font-mono tabular-nums">{aiProgressPercent}%</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#E5E7EB] overflow-hidden">
                        <div
                          className="h-full bg-[#2563EB] transition-all duration-200"
                          style={{ width: `${Math.max(4, Math.min(100, aiProgressPercent))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={pages.length === 0 || isAiBusy}
                    onClick={onRunLocalOcr}
                    className="studio-btn w-full h-8 px-3 rounded-md inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#1D4ED8] disabled:opacity-45"
                  >
                    <ScanText className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isAiBusy ? 'Scanning Locally...' : 'Scan Page (Local OCR)'}</span>
                  </button>
                </section>
              </>
            )}

            {/* TAB 2: FORMS, SIGNATURES & BATCH STAMPS */}
            {activeTab === 'forms' && (
              <>
                <section className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">PDF Form Fields</h2>
                    <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                      {formFields.length} detected
                    </span>
                  </div>

                  {formFields.length === 0 ? (
                    <p className="text-[11px] text-[#6B7280] leading-relaxed">
                      No interactive AcroForm fields in this PDF. Use the <strong>Fill (F)</strong>{' '}
                      tool to stamp crisp ✓ checks, ✗ marks, or today&apos;s date on scanned forms.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {formFields.map((field) => {
                        const val = formValues[field.name] ?? field.value;
                        if (field.type === 'checkbox') {
                          return (
                            <label
                              key={field.name}
                              className="flex items-center gap-2 cursor-pointer text-xs text-[#1F2937]"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(val)}
                                onChange={(e) => onChangeFormValue(field.name, e.target.checked)}
                                className="h-4 w-4 rounded border-[#D1D5DB] text-[#1D4ED8] focus:ring-blue-600"
                              />
                              <span>{field.label}</span>
                            </label>
                          );
                        }
                        if (field.type === 'dropdown') {
                          return (
                            <div key={field.name}>
                              <label
                                htmlFor={`acro-${field.name}`}
                                className="block text-[11px] font-medium text-[#4B5563] mb-1"
                              >
                                {field.label}
                              </label>
                              <select
                                id={`acro-${field.name}`}
                                value={typeof val === 'string' ? val : ''}
                                onChange={(e) => onChangeFormValue(field.name, e.target.value)}
                                className="w-full h-8 px-2 text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                              >
                                <option value="">Select {field.label.toLowerCase()}...</option>
                                {(field.options ?? []).map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        }
                        if (field.type === 'radio') {
                          return (
                            <fieldset key={field.name} className="space-y-1">
                              <legend className="text-[11px] font-medium text-[#4B5563] mb-1">
                                {field.label}
                              </legend>
                              <div className="space-y-1">
                                {(field.options ?? []).map((opt) => (
                                  <label
                                    key={opt}
                                    className="flex items-center gap-2 cursor-pointer text-xs text-[#1F2937]"
                                  >
                                    <input
                                      type="radio"
                                      name={`acro-radio-${field.name}`}
                                      value={opt}
                                      checked={String(val ?? '') === opt}
                                      onChange={() => onChangeFormValue(field.name, opt)}
                                      className="h-3.5 w-3.5 border-[#D1D5DB] text-[#1D4ED8] focus:ring-blue-600"
                                    />
                                    <span>{opt}</span>
                                  </label>
                                ))}
                              </div>
                            </fieldset>
                          );
                        }
                        return (
                          <div key={field.name}>
                            <label
                              htmlFor={`acro-${field.name}`}
                              className="block text-[11px] font-medium text-[#4B5563] mb-1"
                            >
                              {field.label}
                            </label>
                            <input
                              id={`acro-${field.name}`}
                              type="text"
                              value={typeof val === 'string' ? val : ''}
                              onChange={(e) => onChangeFormValue(field.name, e.target.value)}
                              placeholder={`Fill ${field.label.toLowerCase()}...`}
                              className="w-full h-8 px-2.5 text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Saved Signatures */}
                <section className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">Saved Signatures</h2>
                    <button
                      type="button"
                      onClick={onOpenSignatureModal}
                      className="text-xs font-medium text-[#1D4ED8] hover:underline inline-flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      <span>Create</span>
                    </button>
                  </div>

                  {savedSignatures.length === 0 ? (
                    <p className="text-[11px] text-[#6B7280] leading-relaxed">
                      Draw, type, or upload a signature to stamp cleanly across pages.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {savedSignatures.map((sig) => {
                        const active = sig.id === activeSignatureId;
                        return (
                          <div
                            key={sig.id}
                            className={`flex items-center justify-between gap-2 p-2 rounded-md border ${
                              active
                                ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                                : 'border-[#E5E7EB] bg-[#FAFAFB]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => onSelectSignature(sig.id)}
                              className="flex-1 min-w-0 text-left flex items-center gap-2"
                            >
                              <img
                                src={sig.dataUrl}
                                alt={sig.label}
                                referrerPolicy="no-referrer"
                                className="h-7 max-w-[120px] object-contain"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteSignature(sig.id)}
                              aria-label={`Delete signature ${sig.label}`}
                              className="p-1 text-[#6B7280] hover:text-[#DC2626] rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Batch Page Numbers across ALL pages */}
                <section className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">Batch Page Numbers</h2>
                    {hasBatchPageNums && (
                      <button
                        type="button"
                        onClick={onRemovePageNumbers}
                        className="text-[11px] font-medium text-[#B91C1C] hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      aria-label="Page number format"
                      value={pageNumFormat}
                      onChange={(e) => setPageNumFormat(e.target.value as PageNumberFormat)}
                      className="h-8 px-2 text-xs border border-[#D5D9E0] rounded-md bg-white"
                    >
                      <option value="page-of">Page 1 of N</option>
                      <option value="slash">1 / N</option>
                      <option value="number">1, 2, 3</option>
                    </select>
                    <select
                      aria-label="Page number position"
                      value={pageNumPos}
                      onChange={(e) => setPageNumPos(e.target.value as PageNumberPosition)}
                      className="h-8 px-2 text-xs border border-[#D5D9E0] rounded-md bg-white"
                    >
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-center">Bottom Center</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={pages.length === 0}
                    onClick={() => onApplyPageNumbers(pageNumFormat, pageNumPos)}
                    className="studio-btn w-full h-8 px-3 rounded-md text-xs font-medium disabled:opacity-40"
                  >
                    {hasBatchPageNums ? 'Update Page Numbers' : 'Stamp All Pages'}
                  </button>
                </section>

                {/* Batch Diagonal Watermark across ALL pages */}
                <section className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">Batch Watermark</h2>
                    {hasBatchWatermark && (
                      <button
                        type="button"
                        onClick={onRemoveWatermark}
                        className="text-[11px] font-medium text-[#B91C1C] hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    aria-label="Watermark text"
                    value={watermarkText}
                    onChange={(e) => setWatermarkText(e.target.value)}
                    placeholder="CONFIDENTIAL, DRAFT..."
                    className="w-full h-8 px-2.5 text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {['#B91C1C', '#1E3A8A', '#374151'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Watermark color ${hex}`}
                          onClick={() => setWatermarkColor(hex)}
                          className={`w-5 h-5 rounded-full border ${
                            watermarkColor === hex
                              ? 'ring-2 ring-offset-1 ring-[#111827] border-white'
                              : 'border-black/20'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] text-[#4B5563]">
                      <span>Opacity</span>
                      <input
                        type="range"
                        min={0.08}
                        max={0.35}
                        step={0.02}
                        value={watermarkOpacity}
                        onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
                        className="w-16 accent-[#1D4ED8]"
                      />
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={pages.length === 0 || !watermarkText.trim()}
                    onClick={() =>
                      onApplyWatermark(watermarkText, watermarkColor, watermarkOpacity)
                    }
                    className="studio-btn w-full h-8 px-3 rounded-md text-xs font-medium disabled:opacity-40"
                  >
                    {hasBatchWatermark ? 'Update Watermark' : 'Apply Watermark to All Pages'}
                  </button>
                </section>
              </>
            )}

            {/* TAB 3: RELEASE FORMATS, COMPRESS EXPORT & ZERO-TRACE PRIVACY */}
            {activeTab === 'export' && (
              <>
                <section className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">Release / Export Format</h2>
                    <span className="font-mono text-[10.5px] text-[#6B7280] tabular-nums">
                      10 formats
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'pdf', label: 'PDF (.pdf)', Icon: FileText },
                        { id: 'png', label: 'Page PNG', Icon: ImageDown },
                        { id: 'jpg', label: 'Page JPG', Icon: ImageDown },
                        { id: 'png-zip', label: 'All PNGs (.zip)', Icon: FileArchive },
                        { id: 'docx', label: 'Word (.docx)', Icon: FileText },
                        { id: 'xlsx', label: 'Excel (.xlsx)', Icon: FileSpreadsheet },
                        { id: 'html', label: 'HTML (.html)', Icon: FileCode2 },
                        { id: 'md', label: 'Markdown (.md)', Icon: FileText },
                        { id: 'txt', label: 'Text (.txt)', Icon: FileType },
                        { id: 'csv', label: 'CSV (.csv)', Icon: FileSpreadsheet },
                      ] as const
                    ).map(({ id, label, Icon }) => (
                      <button
                        key={id}
                        type="button"
                        disabled={pages.length === 0 || isExporting}
                        onClick={() => onExportFormat(id)}
                        className="h-8 px-2 rounded-md bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#E2E8F0] hover:border-[#93C5FD] inline-flex items-center justify-start gap-1.5 text-[11px] font-medium text-[#1F2937] disabled:opacity-40"
                      >
                        <Icon className="w-3.5 h-3.5 text-[#4B5563] shrink-0" aria-hidden="true" />
                        <span className="truncate">{label}</span>
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <button
                      type="button"
                      disabled={pages.length === 0 || isExporting}
                      onClick={onProtectPdfClick}
                      className="studio-btn w-full h-8 px-3 rounded-md inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#111827] disabled:opacity-40"
                    >
                      <Lock className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                      <span>Protect PDF with Password (AES-256)</span>
                    </button>
                    <button
                      type="button"
                      disabled={pages.length === 0 || isExporting}
                      onClick={onPrintPdf}
                      className="studio-btn w-full h-8 px-3 rounded-md inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#111827] disabled:opacity-40"
                    >
                      <Printer className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                      <span>Print Edited PDF (Ctrl+P)</span>
                    </button>
                  </div>

                  <p className="text-[11px] text-[#6B7280] leading-relaxed">
                    Edits &amp; forms are preserved and any redactions are scrubbed to{' '}
                    <span className="font-mono text-[#111827]">[REDACTED]</span> in every format.
                  </p>
                </section>

                <section className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">Compress PDF Export</h2>
                    <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                      {formatBytes(totalBytes)}
                    </span>
                  </div>

                  <div
                    className="p-0.5 rounded-lg bg-[#ECEFF4] border border-[#DCE0E6] grid grid-cols-3 gap-0.5"
                    role="group"
                    aria-label="PDF compression preset"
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

                  <p className="text-[11px] text-[#6B7280] leading-relaxed">
                    {compressionPreset === 'original'
                      ? 'Lossless vector PDF with QPDF stream optimization (redactions burn at 2× OxiPNG).'
                      : compressionPreset === 'balanced'
                        ? 'Vector-smart: re-encodes heavy scans/photos at 150 DPI MozJPEG while preserving crisp text pages.'
                        : 'Vector-smart compact: 110 DPI MozJPEG on image-heavy pages + QPDF lossless compression on vector text.'}
                  </p>

                  {lastExportedBytes !== null && (
                    <div className="font-mono text-[11px] text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded px-2.5 py-1.5 tabular-nums">
                      Last export: {formatBytes(lastExportedBytes)}
                      {totalBytes > 0 && lastExportedBytes < totalBytes
                        ? ` (-${computeSavingsPercent(totalBytes, lastExportedBytes)}%)`
                        : ''}
                    </div>
                  )}
                </section>

                <section className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#111827]">Zero-Trace Privacy</h2>
                    <span className="font-mono text-[10.5px] font-medium text-[#15803D]">
                      100% Local
                    </span>
                  </div>

                  <p className="text-[11px] text-[#4B5563] leading-relaxed">
                    Files never leave your device or touch any server. Sensitive RAM buffers are
                    zeroed automatically when you close this tab.
                  </p>

                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scrubMetadata}
                      onChange={(e) => onToggleScrubMetadata(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] text-[#1D4ED8] focus:ring-blue-600"
                    />
                    <span className="text-xs text-[#374151] leading-snug">
                      Strip Author, Title, Creator &amp; Producer metadata on plain export (redacted exports always strip metadata automatically)
                    </span>
                  </label>

                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={idleAutoWipeEnabled}
                      onChange={(e) => onToggleIdleAutoWipe(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] text-[#1D4ED8] focus:ring-blue-600"
                    />
                    <span className="text-xs text-[#374151] leading-snug flex-1">
                      Auto-wipe after 10 min of inactivity
                      {idleAutoWipeEnabled && pages.length > 0 && (
                        <span className="ml-1.5 inline-flex items-center gap-1 font-mono text-[11px] text-[#1D4ED8] tabular-nums">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {formatCountdownMs(idleRemainingMs)}
                        </span>
                      )}
                    </span>
                  </label>

                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoWipeAfterExport}
                      onChange={(e) => onToggleAutoWipeAfterExport(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] text-[#1D4ED8] focus:ring-blue-600"
                    />
                    <span className="text-xs text-[#374151] leading-snug">
                      Auto-wipe document RAM &amp; session data right after export
                    </span>
                  </label>

                  {!scrubMetadata && (
                    <div className="space-y-2 pt-1">
                      <div>
                        <label
                          htmlFor="meta-title"
                          className="block text-[11px] text-[#6B7280] mb-0.5"
                        >
                          Title
                        </label>
                        <input
                          id="meta-title"
                          type="text"
                          value={metadata.title}
                          onChange={(e) => onChangeMetadata({ title: e.target.value })}
                          className="w-full h-7 px-2 text-xs border border-[#D5D9E0] rounded"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="meta-author"
                          className="block text-[11px] text-[#6B7280] mb-0.5"
                        >
                          Author
                        </label>
                        <input
                          id="meta-author"
                          type="text"
                          value={metadata.author}
                          onChange={(e) => onChangeMetadata({ author: e.target.value })}
                          className="w-full h-7 px-2 text-xs border border-[#D5D9E0] rounded"
                        />
                      </div>
                    </div>
                  )}

                  {scrubMetadata && (metadata.author || metadata.title) && (
                    <div className="text-[11px] text-[#6B7280] bg-[#F6F7F9] border border-[#E5E7EB] rounded px-2.5 py-2 space-y-0.5">
                      <p className="font-medium text-[#374151]">Detected metadata to wipe:</p>
                      {metadata.author && <p className="truncate">Author: {metadata.author}</p>}
                      {metadata.creator && <p className="truncate">Creator: {metadata.creator}</p>}
                    </div>
                  )}

                  <div className="p-2.5 rounded-md bg-[#F8FAFC] border border-[#E5E7EB] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#374151]">Local AI Model Cache</span>
                      <span className="font-mono text-[#6B7280] tabular-nums">
                        {cachedAiSummary.cachedCount > 0
                          ? formatBytes(cachedAiSummary.estimatedBytes)
                          : '0 MB'}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-[#6B7280] leading-snug">
                      {cachedAiSummary.cachedCount > 0
                        ? `${cachedAiSummary.cachedCount} public ONNX model file(s) cached locally for instant offline reuse — preserved across document wipes (zero document data stored).`
                        : 'Pinned open-source ONNX models download once from Hugging Face to browser cache when you run OCR or Magic Erase. Your images never leave your device.'}
                    </p>
                    {cachedAiSummary.cachedCount > 0 && (
                      <button
                        type="button"
                        onClick={onClearCachedAiModels}
                        className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
                      >
                        Clear cached AI weights
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={onWipeSessionNow}
                    className="studio-btn w-full h-8 px-3 rounded-md inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#991B1B]"
                  >
                    <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Wipe Document RAM &amp; Session</span>
                  </button>
                </section>
              </>
            )}
          </div>
        </>
      )}
      </aside>
    </>
  );
});
