import { useEffect, useMemo, useState } from 'react';
import { FilePlus2, Loader2, Minus, Plus, X } from 'lucide-react';
import {
  BLANK_PAGE_PRESETS,
  BLANK_PAPER_STYLES,
  MAX_BLANK_PAGE_COUNT,
  MIN_BLANK_PAGE_COUNT,
  computeBlankPageDimensionsPt,
  type BlankDimensionUnit,
  type BlankOrientation,
  type BlankPagePresetId,
  type BlankPaperStyle,
  type CreateBlankPdfOptions,
} from '../pdf/blankDocument';

interface NewBlankDocumentModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (options: CreateBlankPdfOptions) => Promise<void> | void;
}

export function NewBlankDocumentModal({
  open,
  onClose,
  onCreate,
}: NewBlankDocumentModalProps) {
  const [preset, setPreset] = useState<BlankPagePresetId>('letter');
  const [orientation, setOrientation] = useState<BlankOrientation>('portrait');
  const [paperStyle, setPaperStyle] = useState<BlankPaperStyle>('plain');
  const [pageCount, setPageCount] = useState(1);
  const [fileName, setFileName] = useState('Untitled-Document');
  const [customWidth, setCustomWidth] = useState('8.5');
  const [customHeight, setCustomHeight] = useState('11');
  const [customUnit, setCustomUnit] = useState<BlankDimensionUnit>('in');
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isCreating) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCreating, onClose, open]);

  const activePresetMeta = useMemo(
    () => BLANK_PAGE_PRESETS.find((p) => p.id === preset) ?? BLANK_PAGE_PRESETS[0],
    [preset]
  );

  const resolvedDims = useMemo(
    () =>
      computeBlankPageDimensionsPt({
        preset,
        orientation,
        customWidth: parseFloat(customWidth) || 8.5,
        customHeight: parseFloat(customHeight) || 11,
        customUnit,
      }),
    [customHeight, customUnit, customWidth, orientation, preset]
  );

  if (!open) return null;

  const previewAspect = resolvedDims.widthPt / Math.max(1, resolvedDims.heightPt);
  const previewW = previewAspect >= 1 ? 116 : Math.max(66, Math.round(116 * previewAspect));
  const previewH = previewAspect >= 1 ? Math.max(66, Math.round(116 / previewAspect)) : 116;

  const handleSelectPreset = (nextPreset: BlankPagePresetId) => {
    setPreset(nextPreset);
    const meta = BLANK_PAGE_PRESETS.find((p) => p.id === nextPreset);
    if (meta && meta.supportsOrientation) {
      setOrientation(meta.defaultOrientation);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    setIsCreating(true);
    try {
      await onCreate({
        preset,
        orientation,
        paperStyle,
        pageCount,
        fileName,
        customWidth: parseFloat(customWidth) || 8.5,
        customHeight: parseFloat(customHeight) || 11,
        customUnit,
      });
      onClose();
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-blank-pdf-title"
      className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isCreating) {
          onClose();
        }
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="studio-modal-in w-full max-w-lg bg-white border border-[#DCE0E6] rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between gap-3">
          <div>
            <h2
              id="new-blank-pdf-title"
              className="font-display text-sm font-semibold text-[#111827]"
            >
              New Blank PDF
            </h2>
            <p className="text-[11px] text-[#6B7280]">
              Start from scratch with clean vector pages — 100% local
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isCreating}
            aria-label="Close new blank document dialog"
            className="h-7 w-7 rounded-md inline-flex items-center justify-center text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Top row: Live Miniature Paper Preview + Filename & Page Count */}
          <div className="flex flex-col sm:flex-row items-center sm:items-stretch gap-4 bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg p-3.5">
            <div className="w-[128px] h-[128px] flex items-center justify-center shrink-0">
              <div
                aria-hidden="true"
                className="relative rounded-[3px] border border-[#CBD5E1] shadow-sm transition-all duration-150 overflow-hidden"
                style={{
                  width: `${previewW}px`,
                  height: `${previewH}px`,
                  backgroundColor: paperStyle === 'cream' ? '#FCF9F1' : '#FFFFFF',
                }}
              >
                {paperStyle === 'lined' && (
                  <>
                    <div className="absolute inset-y-2 left-3 w-px bg-[#EEBDBD]" />
                    <div
                      className="absolute inset-x-1.5 top-3.5 bottom-2"
                      style={{
                        backgroundImage:
                          'repeating-linear-gradient(to bottom, transparent 0 7px, #D4DEEB 7px 8px)',
                      }}
                    />
                  </>
                )}
                {paperStyle === 'dot-grid' && (
                  <div
                    className="absolute inset-1.5"
                    style={{
                      backgroundImage: 'radial-gradient(#B8C2D1 1px, transparent 1px)',
                      backgroundSize: '8px 8px',
                    }}
                  />
                )}
                {paperStyle === 'graph-grid' && (
                  <div
                    className="absolute inset-1.5"
                    style={{
                      backgroundImage:
                        'linear-gradient(to right, #DCE5F0 1px, transparent 1px), linear-gradient(to bottom, #DCE5F0 1px, transparent 1px)',
                      backgroundSize: '8px 8px',
                    }}
                  />
                )}
              </div>
            </div>

            <div className="flex-1 w-full flex flex-col justify-between gap-2.5">
              <div>
                <label
                  htmlFor="blank-doc-filename"
                  className="block text-[11px] font-medium text-[#374151] mb-1"
                >
                  Document Name
                </label>
                <div className="flex items-center">
                  <input
                    id="blank-doc-filename"
                    type="text"
                    value={fileName}
                    onChange={(e) => setFileName(e.target.value)}
                    placeholder="Untitled-Document"
                    className="flex-1 h-8 px-2.5 text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded-l-md focus:outline-none focus:border-[#2563EB]"
                  />
                  <span className="h-8 px-2 inline-flex items-center font-mono text-[11px] text-[#6B7280] bg-[#F3F4F6] border border-l-0 border-[#D5D9E0] rounded-r-md">
                    .pdf
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="block text-[11px] font-medium text-[#374151]">Pages</span>
                  <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                    {Math.round(resolvedDims.widthPt)} × {Math.round(resolvedDims.heightPt)} pt
                  </span>
                </div>
                <div className="inline-flex items-center rounded-md border border-[#D5D9E0] bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setPageCount((c) => Math.max(MIN_BLANK_PAGE_COUNT, c - 1))}
                    disabled={pageCount <= MIN_BLANK_PAGE_COUNT}
                    aria-label="Decrease page count"
                    className="h-8 w-8 inline-flex items-center justify-center text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-35 border-r border-[#E5E7EB]"
                  >
                    <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <input
                    type="number"
                    aria-label="Number of blank pages"
                    min={MIN_BLANK_PAGE_COUNT}
                    max={MAX_BLANK_PAGE_COUNT}
                    value={pageCount}
                    onChange={(e) => {
                      const next = parseInt(e.target.value, 10);
                      if (!Number.isNaN(next)) {
                        setPageCount(
                          Math.max(MIN_BLANK_PAGE_COUNT, Math.min(MAX_BLANK_PAGE_COUNT, next))
                        );
                      }
                    }}
                    className="w-11 h-8 text-center font-mono text-xs font-medium text-[#111827] focus:outline-none tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setPageCount((c) => Math.min(MAX_BLANK_PAGE_COUNT, c + 1))}
                    disabled={pageCount >= MAX_BLANK_PAGE_COUNT}
                    aria-label="Increase page count"
                    className="h-8 w-8 inline-flex items-center justify-center text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-35 border-l border-[#E5E7EB]"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Page Size Presets */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#374151]">
              Page Size
            </span>
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Page size preset">
              {BLANK_PAGE_PRESETS.map((item) => {
                const selected = preset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleSelectPreset(item.id)}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                      selected
                        ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1E3A8A]'
                        : 'bg-white border-[#DCE0E6] text-[#1F2937] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <div className="text-xs font-medium leading-tight">{item.label}</div>
                    <div className="font-mono text-[10px] text-[#6B7280] mt-0.5">
                      {item.dimensionsLabel}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Orientation (for non-square standard presets) or Custom Dimensions */}
          {preset === 'custom' ? (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label
                  htmlFor="blank-custom-width"
                  className="block text-[11px] font-medium text-[#374151] mb-1"
                >
                  Width
                </label>
                <input
                  id="blank-custom-width"
                  type="number"
                  step="0.1"
                  min="1"
                  value={customWidth}
                  onChange={(e) => setCustomWidth(e.target.value)}
                  className="w-full h-8 px-2.5 font-mono text-xs bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label
                  htmlFor="blank-custom-height"
                  className="block text-[11px] font-medium text-[#374151] mb-1"
                >
                  Height
                </label>
                <input
                  id="blank-custom-height"
                  type="number"
                  step="0.1"
                  min="1"
                  value={customHeight}
                  onChange={(e) => setCustomHeight(e.target.value)}
                  className="w-full h-8 px-2.5 font-mono text-xs bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label
                  htmlFor="blank-custom-unit"
                  className="block text-[11px] font-medium text-[#374151] mb-1"
                >
                  Unit
                </label>
                <select
                  id="blank-custom-unit"
                  value={customUnit}
                  onChange={(e) => setCustomUnit(e.target.value as BlankDimensionUnit)}
                  className="w-full h-8 px-2 text-xs bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="in">Inches (in)</option>
                  <option value="mm">Millimeters (mm)</option>
                  <option value="pt">Points (pt)</option>
                </select>
              </div>
            </div>
          ) : activePresetMeta.supportsOrientation ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[#374151]">
                Orientation
              </span>
              <div
                role="radiogroup"
                aria-label="Page orientation"
                className="inline-flex items-center p-0.5 rounded-lg bg-[#ECEFF4] border border-[#DCE0E6]"
              >
                {(
                  [
                    { id: 'portrait', label: 'Portrait' },
                    { id: 'landscape', label: 'Landscape' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={orientation === opt.id}
                    onClick={() => setOrientation(opt.id)}
                    className={`h-7 px-3 rounded-md text-xs font-medium ${
                      orientation === opt.id
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Paper Background Style */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#374151]">
              Paper Background
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5" role="radiogroup" aria-label="Paper style">
              {BLANK_PAPER_STYLES.map((style) => {
                const selected = paperStyle === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    title={style.hint}
                    onClick={() => setPaperStyle(style.id)}
                    className={`px-2 py-2 rounded-lg border text-center text-[11px] font-medium transition-colors ${
                      selected
                        ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1E3A8A]'
                        : 'bg-white border-[#DCE0E6] text-[#374151] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    {style.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-[#F8FAFC] border-t border-[#E5E7EB] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isCreating}
            className="studio-btn h-8 px-3 rounded-md text-xs font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isCreating}
            className="studio-btn-primary h-8 px-4 rounded-md inline-flex items-center gap-1.5 text-xs font-semibold disabled:opacity-50"
          >
            {isCreating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Creating...</span>
              </>
            ) : (
              <>
                <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Create Blank PDF</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
