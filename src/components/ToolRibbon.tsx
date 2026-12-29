import { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  Crop,
  Eraser,
  Highlighter,
  ImagePlus,
  MousePointer2,
  Move,
  PenTool,
  PencilLine,
  RotateCcw,
  ScanText,
  ShieldAlert,
  Signature,
  Sparkles,
  Square,
  Type,
  X,
} from 'lucide-react';
import type { EditorTool, FormStampType } from '../pdf/types';
import { getActiveToolHudMeta } from '../pdf/toolState';
import type { MarginDeltaPt, PageSizePresetId } from '../pdf/pageCanvas';

export interface ToolStyleState {
  color: string;
  fontSize: number;
  strokeWidth: number;
}

interface ToolRibbonProps {
  activeTool: EditorTool;
  onSelectTool: (tool: EditorTool) => void;
  onExitTool: () => void;
  styleState: ToolStyleState;
  onChangeStyle: (patch: Partial<ToolStyleState>) => void;
  activeFormStamp: FormStampType;
  onSelectFormStamp: (stamp: FormStampType) => void;
  onOpenSignatureModal: () => void;
  onTriggerImageUpload: () => void;
  hasActiveSignature: boolean;
  hasPendingImage?: boolean;
  activePageNeedsOcr?: boolean;
  onRunLocalOcr?: () => void;
  isAiBusy?: boolean;
  // Crop & Margins contextual actions
  activePageHasCanvasBox?: boolean;
  cropFillMode?: 'auto' | string;
  resolvedAutoFillColor?: string;
  onChangeCropFillMode?: (mode: 'auto' | string) => void;
  onApplyMargins?: (margins: MarginDeltaPt, applyToAll?: boolean) => void;
  onApplyPagePreset?: (preset: PageSizePresetId, applyToAll?: boolean) => void;
  onResetPageCanvas?: (applyToAll?: boolean) => void;
  totalPages?: number;
  // Whiteout contextual fill mode
  whiteoutFillMode?: 'auto' | string;
  onChangeWhiteoutFillMode?: (mode: 'auto' | string) => void;
  // Edit Text paragraph grouping mode (native PDFs)
  groupParagraphs?: boolean;
  onChangeGroupParagraphs?: (enabled: boolean) => void;
}

const CORE_TOOLS: Array<{
  id: EditorTool;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
}> = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
  { id: 'edit-text', label: 'Edit Text', shortcut: 'E', icon: PencilLine },
  { id: 'sign', label: 'Sign', shortcut: 'S', icon: Signature },
  { id: 'form', label: 'Fill', shortcut: 'F', icon: CheckSquare },
  { id: 'redact', label: 'Redact', shortcut: 'R', icon: ShieldAlert },
];

const SECONDARY_TOOLS: Array<{
  id: EditorTool;
  label: string;
  shortcut: string;
  desc: string;
  icon: typeof MousePointer2;
}> = [
  { id: 'text', label: 'Add Text', shortcut: 'T', desc: 'Place a new text box anywhere', icon: Type },
  { id: 'highlight', label: 'Highlight', shortcut: 'H', desc: 'Translucent marker highlight', icon: Highlighter },
  { id: 'draw', label: 'Draw', shortcut: 'D', desc: 'Freehand pen or markup', icon: PenTool },
  { id: 'rect', label: 'Box', shortcut: 'B', desc: 'Callout outline rectangle', icon: Square },
  { id: 'whiteout', label: 'Whiteout', shortcut: 'W', desc: 'Cover with solid patch', icon: Eraser },
  {
    id: 'magic-erase',
    label: 'Magic Erase',
    shortcut: 'M',
    desc: 'Erase ink & rebuild background locally',
    icon: Sparkles,
  },
  {
    id: 'move-region',
    label: 'Move Region',
    shortcut: 'K',
    desc: 'Cut & move any area with auto-heal',
    icon: Move,
  },
  {
    id: 'crop',
    label: 'Crop & Margins',
    shortcut: 'C',
    desc: 'Crop edges, add margins, or resize canvas',
    icon: Crop,
  },
  { id: 'image', label: 'Image', shortcut: 'I', desc: 'Insert local PNG or JPG', icon: ImagePlus },
];

const SWATCHES = [
  { hex: '#111827', name: 'Ink Black' },
  { hex: '#1D4ED8', name: 'Cobalt Blue' },
  { hex: '#DC2626', name: 'Crimson Red' },
  { hex: '#15803D', name: 'Forest Green' },
  { hex: '#FACC15', name: 'Marker Yellow' },
];

export function ToolRibbon({
  activeTool,
  onSelectTool,
  onExitTool,
  styleState,
  onChangeStyle,
  activeFormStamp,
  onSelectFormStamp,
  onOpenSignatureModal,
  onTriggerImageUpload,
  hasActiveSignature,
  hasPendingImage = false,
  activePageNeedsOcr = false,
  onRunLocalOcr,
  isAiBusy = false,
  activePageHasCanvasBox = false,
  cropFillMode = 'auto',
  resolvedAutoFillColor = '#FFFFFF',
  onChangeCropFillMode,
  onApplyMargins,
  onApplyPagePreset,
  onResetPageCanvas,
  totalPages = 1,
  whiteoutFillMode = 'auto',
  onChangeWhiteoutFillMode,
  groupParagraphs = true,
  onChangeGroupParagraphs,
}: ToolRibbonProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [marginsPopoverOpen, setMarginsPopoverOpen] = useState(false);
  const [customMargins, setCustomMargins] = useState<MarginDeltaPt>({
    top: 36,
    right: 36,
    bottom: 36,
    left: 36,
  });
  const menuRef = useRef<HTMLDivElement | null>(null);
  const marginsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen && !marginsPopoverOpen) return;
    const onDown = (e: PointerEvent) => {
      if (moreOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
      if (
        marginsPopoverOpen &&
        marginsRef.current &&
        !marginsRef.current.contains(e.target as Node)
      ) {
        setMarginsPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        setMarginsPopoverOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen, marginsPopoverOpen]);

  useEffect(() => {
    if (activeTool !== 'crop') {
      setMarginsPopoverOpen(false);
    }
  }, [activeTool]);

  const activeSecondary = SECONDARY_TOOLS.find((t) => t.id === activeTool);
  const hud = getActiveToolHudMeta(activeTool, {
    hasTextRuns: !activePageNeedsOcr,
    hasActiveSignature,
    hasPendingImage,
  });

  const handleToolClick = (toolId: EditorTool) => {
    setMoreOpen(false);
    if (toolId === 'sign' && !hasActiveSignature) {
      onOpenSignatureModal();
      return;
    }
    if (toolId === 'image') {
      onTriggerImageUpload();
      return;
    }
    onSelectTool(toolId);
  };

  return (
    <div
      role="toolbar"
      aria-label="PDF editing tools"
      className="hidden md:flex min-h-[46px] bg-[#FAFAFB] border-b border-[#DCE0E6] px-4 py-1.5 items-center justify-between gap-4 shrink-0 z-40 relative"
    >
      {/* 5 Everyday Core Tools + Layered More Tools Menu */}
      <div className="flex items-center gap-1 shrink-0">
        {CORE_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => handleToolClick(tool.id)}
              aria-pressed={active}
              title={`${tool.label} (${tool.shortcut})`}
              className={`h-8 px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600 ${
                active
                  ? 'studio-tool-active'
                  : 'text-[#374151] hover:bg-[#ECEEF2] hover:text-[#111827]'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${
                  active
                    ? 'text-white'
                    : tool.id === 'redact'
                      ? 'text-[#B91C1C]'
                      : 'text-[#4B5563]'
                }`}
                aria-hidden="true"
              />
              <span>{tool.label}</span>
            </button>
          );
        })}

        <div ref={menuRef} className="relative ml-0.5">
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            className={`h-8 px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600 ${
              activeSecondary
                ? 'studio-tool-active'
                : 'text-[#374151] hover:bg-[#ECEEF2] hover:text-[#111827]'
            }`}
          >
            {activeSecondary ? (
              <>
                <activeSecondary.icon className="w-3.5 h-3.5 text-white" aria-hidden="true" />
                <span>{activeSecondary.label}</span>
              </>
            ) : (
              <span>More Tools</span>
            )}
            <ChevronDown className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
          </button>

          {moreOpen && (
            <div
              role="menu"
              aria-label="Additional editing tools"
              className="studio-popover-in absolute left-0 top-full mt-1.5 w-60 bg-white border border-[#D5D9E0] rounded-xl shadow-[0_14px_34px_rgba(15,23,42,0.14)] p-1.5 z-50 space-y-0.5"
            >
              {SECONDARY_TOOLS.map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    role="menuitem"
                    onClick={() => handleToolClick(tool.id)}
                    className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center gap-2.5 ${
                      active
                        ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'text-[#1F2937] hover:bg-[#F3F4F6]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium">{tool.label}</span>
                        <span className="font-mono text-[10px] text-[#6B7280]">{tool.shortcut}</span>
                      </div>
                      <p className="text-[10.5px] text-[#6B7280] truncate">{tool.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Contextual Controls + Active Mode Indicator & Done Exit Button */}
      <div
        className={`flex items-center gap-2.5 pl-3 border-l border-[#DCE0E6] min-w-0 ${
          marginsPopoverOpen ? 'overflow-visible' : 'overflow-x-auto'
        }`}
      >
        {(activeTool === 'text' ||
          activeTool === 'edit-text' ||
          activeTool === 'form' ||
          activeTool === 'highlight' ||
          activeTool === 'draw' ||
          activeTool === 'rect') && (
          <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label="Color swatches">
            {SWATCHES.map((swatch) => {
              const selected = styleState.color.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onChangeStyle({ color: swatch.hex })}
                  aria-label={`Color ${swatch.name}`}
                  aria-pressed={selected}
                  className={`w-5 h-5 rounded-full border transition-transform ${
                    selected
                      ? 'ring-2 ring-offset-1 ring-[#111827] scale-105 border-white'
                      : 'border-black/20 hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              );
            })}
            <label
              title={`Current color: ${styleState.color} (click for custom)`}
              className="relative w-5 h-5 rounded-full border border-black/30 cursor-pointer overflow-hidden shrink-0 ring-1 ring-inset ring-white/50 hover:scale-105 transition-transform"
              style={{ backgroundColor: styleState.color }}
            >
              <input
                type="color"
                aria-label="Custom color"
                value={/^#[0-9a-fA-F]{6}$/.test(styleState.color) ? styleState.color : '#111827'}
                onChange={(e) => onChangeStyle({ color: e.target.value.toUpperCase() })}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              />
            </label>
          </div>
        )}

        {(activeTool === 'text' || activeTool === 'edit-text') && (
          <label className="inline-flex items-center gap-1.5 text-xs text-[#4B5563] shrink-0">
            <span>Size</span>
            <select
              aria-label="Text font size"
              value={styleState.fontSize}
              onChange={(e) => onChangeStyle({ fontSize: Number(e.target.value) })}
              className="h-7 px-1.5 font-mono text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {[9, 10, 11, 12, 14, 16, 18, 22, 28, 36].map((pt) => (
                <option key={pt} value={pt}>
                  {pt}pt
                </option>
              ))}
            </select>
          </label>
        )}

        {(activeTool === 'draw' || activeTool === 'rect') && (
          <label className="inline-flex items-center gap-1.5 text-xs text-[#4B5563] shrink-0">
            <span>Stroke</span>
            <select
              aria-label="Stroke width"
              value={styleState.strokeWidth}
              onChange={(e) => onChangeStyle({ strokeWidth: Number(e.target.value) })}
              className="h-7 px-1.5 font-mono text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {[1, 2, 3, 4, 6].map((px) => (
                <option key={px} value={px}>
                  {px}px
                </option>
              ))}
            </select>
          </label>
        )}

        {activeTool === 'form' && (
          <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Form stamp type">
            <button
              type="button"
              onClick={() => onSelectFormStamp('check')}
              aria-pressed={activeFormStamp === 'check'}
              className={`h-7 px-2 rounded text-xs font-medium inline-flex items-center gap-1 ${
                activeFormStamp === 'check'
                  ? 'bg-[#111827] text-white'
                  : 'studio-btn text-[#374151]'
              }`}
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Check</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectFormStamp('cross')}
              aria-pressed={activeFormStamp === 'cross'}
              className={`h-7 px-2 rounded text-xs font-medium inline-flex items-center gap-1 ${
                activeFormStamp === 'cross'
                  ? 'bg-[#111827] text-white'
                  : 'studio-btn text-[#374151]'
              }`}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cross</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectFormStamp('date')}
              aria-pressed={activeFormStamp === 'date'}
              className={`h-7 px-2 rounded text-xs font-medium inline-flex items-center gap-1 ${
                activeFormStamp === 'date'
                  ? 'bg-[#111827] text-white'
                  : 'studio-btn text-[#374151]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Today</span>
            </button>
          </div>
        )}

        {activeTool === 'sign' && (
          <button
            type="button"
            onClick={onOpenSignatureModal}
            className="studio-btn h-7 px-2.5 rounded text-xs font-medium whitespace-nowrap shrink-0"
          >
            New Signature
          </button>
        )}

        {activeTool === 'image' && !hasPendingImage && (
          <button
            type="button"
            onClick={onTriggerImageUpload}
            className="studio-btn-primary h-7 px-2.5 rounded text-xs font-medium whitespace-nowrap shrink-0"
          >
            Choose Image
          </button>
        )}

        {activeTool === 'edit-text' && activePageNeedsOcr && onRunLocalOcr && (
          <button
            type="button"
            disabled={isAiBusy}
            onClick={onRunLocalOcr}
            className="studio-btn-primary h-7 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <ScanText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isAiBusy ? 'Scanning...' : 'Grab Text (Local OCR)'}</span>
          </button>
        )}

        {activeTool === 'edit-text' && !activePageNeedsOcr && onChangeGroupParagraphs && (
          <div
            data-testid="edit-text-grouping-toggle"
            className="flex items-center gap-0.5 p-0.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] shrink-0"
            role="group"
            aria-label="Edit Text grouping mode"
          >
            <button
              type="button"
              onClick={() => onChangeGroupParagraphs(true)}
              aria-pressed={groupParagraphs}
              title="Merge adjacent body lines into reflowable paragraphs (tables & headings stay single-line)"
              className={`h-6 px-2 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                groupParagraphs
                  ? 'bg-[#111827] text-white shadow-xs'
                  : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              Paragraphs
            </button>
            <button
              type="button"
              onClick={() => onChangeGroupParagraphs(false)}
              aria-pressed={!groupParagraphs}
              title="Edit each individual PDF line separately"
              className={`h-6 px-2 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                !groupParagraphs
                  ? 'bg-[#111827] text-white shadow-xs'
                  : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              Lines
            </button>
          </div>
        )}

        {activeTool === 'whiteout' && onChangeWhiteoutFillMode && (
          <div
            data-testid="whiteout-ribbon-controls"
            className="flex items-center gap-1.5 shrink-0"
            role="group"
            aria-label="Whiteout fill mode"
          >
            <button
              type="button"
              onClick={() => onChangeWhiteoutFillMode('auto')}
              aria-pressed={whiteoutFillMode === 'auto'}
              title="Auto-sample surrounding background color when dragging"
              className={`h-7 px-2 rounded text-[11px] font-medium whitespace-nowrap ${
                whiteoutFillMode === 'auto'
                  ? 'bg-[#111827] text-white'
                  : 'studio-btn text-[#374151]'
              }`}
            >
              Auto
            </button>
            <button
              type="button"
              onClick={() => onChangeWhiteoutFillMode('#FFFFFF')}
              aria-label="Whiteout solid white fill"
              aria-pressed={whiteoutFillMode === '#FFFFFF'}
              title="Force pure white (#FFFFFF)"
              className={`w-5 h-5 rounded-full border ${
                whiteoutFillMode === '#FFFFFF'
                  ? 'ring-2 ring-offset-1 ring-[#111827] border-slate-400'
                  : 'border-black/25 hover:scale-105'
              }`}
              style={{ backgroundColor: '#FFFFFF' }}
            />
            <button
              type="button"
              onClick={() => onChangeWhiteoutFillMode('#111827')}
              aria-label="Whiteout solid dark fill"
              aria-pressed={whiteoutFillMode === '#111827'}
              title="Force dark charcoal (#111827)"
              className={`w-5 h-5 rounded-full border ${
                whiteoutFillMode === '#111827'
                  ? 'ring-2 ring-offset-1 ring-[#111827] border-white'
                  : 'border-black/25 hover:scale-105'
              }`}
              style={{ backgroundColor: '#111827' }}
            />
            <label
              title={
                whiteoutFillMode === 'auto'
                  ? 'Pick custom whiteout color'
                  : `Custom whiteout color (${whiteoutFillMode})`
              }
              className="relative w-5 h-5 rounded-full border border-black/30 cursor-pointer overflow-hidden shrink-0 hover:scale-105 transition-transform"
              style={{
                backgroundColor: whiteoutFillMode === 'auto' ? '#E5E7EB' : whiteoutFillMode,
              }}
            >
              <input
                type="color"
                aria-label="Custom whiteout fill color"
                value={
                  whiteoutFillMode !== 'auto' && /^#[0-9a-fA-F]{6}$/.test(whiteoutFillMode)
                    ? whiteoutFillMode
                    : '#FFFFFF'
                }
                onChange={(e) => onChangeWhiteoutFillMode(e.target.value.toUpperCase())}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              />
            </label>
          </div>
        )}

        {activeTool === 'crop' && onApplyMargins && onApplyPagePreset && (
          <div className="flex items-center gap-1.5 shrink-0" data-testid="crop-ribbon-controls">
            <button
              type="button"
              onClick={() => onApplyMargins({ top: 24, right: 24, bottom: 24, left: 24 }, false)}
              title="Add 24pt margin on all 4 sides"
              className="studio-btn h-7 px-2 rounded text-[11px] font-medium whitespace-nowrap"
            >
              +24pt
            </button>
            <button
              type="button"
              onClick={() => onApplyMargins({ top: 48, right: 48, bottom: 48, left: 48 }, false)}
              title="Add 48pt margin on all 4 sides"
              className="studio-btn h-7 px-2 rounded text-[11px] font-medium whitespace-nowrap"
            >
              +48pt
            </button>
            <button
              type="button"
              onClick={() =>
                onApplyMargins({ top: -24, right: -24, bottom: -24, left: -24 }, false)
              }
              title="Trim 24pt from all 4 edges"
              className="studio-btn h-7 px-2 rounded text-[11px] font-medium whitespace-nowrap"
            >
              -24pt
            </button>

            <div ref={marginsRef} className="relative">
              <button
                type="button"
                onClick={() => setMarginsPopoverOpen((v) => !v)}
                aria-expanded={marginsPopoverOpen}
                className="studio-btn h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>Margins</span>
                <ChevronDown className="w-3 h-3 opacity-70" aria-hidden="true" />
              </button>
              {marginsPopoverOpen && (
                <div
                  role="dialog"
                  aria-label="Custom page margins"
                  className="studio-popover-in absolute right-0 top-full mt-1.5 w-60 bg-white border border-[#D5D9E0] rounded-xl shadow-[0_14px_34px_rgba(15,23,42,0.14)] p-3 z-50 space-y-2.5"
                >
                  <p className="text-[11px] font-semibold text-[#111827]">
                    Add (+) or Trim (−) Margins (pt)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                      <label key={side} className="flex flex-col gap-0.5 text-[10.5px] text-[#4B5563]">
                        <span className="capitalize">{side}</span>
                        <input
                          type="number"
                          aria-label={`${side} margin in points`}
                          value={customMargins[side]}
                          onChange={(e) =>
                            setCustomMargins((prev) => ({
                              ...prev,
                              [side]: Number(e.target.value) || 0,
                            }))
                          }
                          className="h-7 px-2 font-mono text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onApplyMargins(customMargins, false);
                        setMarginsPopoverOpen(false);
                      }}
                      className="studio-btn-primary flex-1 h-7 rounded text-xs font-semibold"
                    >
                      Apply Page
                    </button>
                    {totalPages > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyMargins(customMargins, true);
                          setMarginsPopoverOpen(false);
                        }}
                        className="studio-btn h-7 px-2 rounded text-xs font-medium"
                      >
                        All
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <select
              aria-label="Page size preset"
              value=""
              onChange={(e) => {
                const v = e.target.value as PageSizePresetId | '';
                if (v) {
                  onApplyPagePreset(v, false);
                }
              }}
              className="h-7 px-1.5 text-[11px] text-[#111827] bg-white border border-[#D5D9E0] rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Resize preset…</option>
              <option value="letter">Letter (8.5×11)</option>
              <option value="a4">A4 (ISO)</option>
              <option value="square">Square (1:1)</option>
              <option value="16:9">Widescreen (16:9)</option>
            </select>

            {onChangeCropFillMode && (
              <div className="flex items-center gap-1 pl-1 border-l border-[#DCE0E6]" role="group" aria-label="Margin fill color">
                <button
                  type="button"
                  onClick={() => onChangeCropFillMode('auto')}
                  aria-pressed={cropFillMode === 'auto'}
                  title={`Auto-match page edge (${resolvedAutoFillColor})`}
                  className={`h-7 px-1.5 rounded text-[11px] font-medium inline-flex items-center gap-1 ${
                    cropFillMode === 'auto'
                      ? 'bg-[#111827] text-white'
                      : 'studio-btn text-[#374151]'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-black/25 shrink-0"
                    style={{ backgroundColor: resolvedAutoFillColor }}
                    aria-hidden="true"
                  />
                  <span>Auto</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeCropFillMode('#FFFFFF')}
                  aria-label="White margin fill"
                  aria-pressed={cropFillMode === '#FFFFFF'}
                  title="White margin fill (#FFFFFF)"
                  className={`w-5 h-5 rounded-full border ${
                    cropFillMode === '#FFFFFF'
                      ? 'ring-2 ring-offset-1 ring-[#111827] border-slate-400'
                      : 'border-black/25'
                  }`}
                  style={{ backgroundColor: '#FFFFFF' }}
                />
                <button
                  type="button"
                  onClick={() => onChangeCropFillMode('#0B0F19')}
                  aria-label="Dark margin fill"
                  aria-pressed={cropFillMode === '#0B0F19'}
                  title="Dark margin fill (#0B0F19)"
                  className={`w-5 h-5 rounded-full border ${
                    cropFillMode === '#0B0F19'
                      ? 'ring-2 ring-offset-1 ring-[#111827] border-white'
                      : 'border-black/25'
                  }`}
                  style={{ backgroundColor: '#0B0F19' }}
                />
                <label
                  title="Custom margin fill color"
                  className="relative w-5 h-5 rounded-full border border-black/30 cursor-pointer overflow-hidden shrink-0"
                  style={{
                    backgroundColor:
                      cropFillMode === 'auto' ? resolvedAutoFillColor : cropFillMode,
                  }}
                >
                  <input
                    type="color"
                    aria-label="Custom margin fill color"
                    value={
                      cropFillMode === 'auto'
                        ? resolvedAutoFillColor
                        : /^#[0-9a-fA-F]{6}$/.test(cropFillMode)
                          ? cropFillMode
                          : '#FFFFFF'
                    }
                    onChange={(e) => onChangeCropFillMode(e.target.value.toUpperCase())}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                </label>
              </div>
            )}

            {activePageHasCanvasBox && onResetPageCanvas && (
              <button
                type="button"
                data-testid="reset-page-crop-button"
                onClick={() => onResetPageCanvas(false)}
                title="Restore original uncropped page dimensions"
                className="studio-btn h-7 px-2 rounded text-[11px] font-medium text-[#B91C1C] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        )}

        {/* Clear Active-Mode Clue + 1-Click Done (Esc) Exit */}
        <div
          data-testid="active-tool-status"
          className="flex items-center gap-2 min-w-0 shrink-0"
        >
          {activeTool !== 'crop' && (
            <span
              className={`text-xs whitespace-nowrap ${
                hud.tone === 'danger'
                  ? 'font-medium text-[#991B1B]'
                  : hud.isEditingMode
                    ? 'font-medium text-[#1F2937]'
                    : 'text-[#6B7280]'
              }`}
            >
              {hud.hint}
            </span>
          )}
          {hud.isEditingMode && (
            <button
              type="button"
              onClick={onExitTool}
              aria-label="Done editing tool"
              title="Finish using this tool and return to Select (Esc)"
              className="h-7 px-2.5 rounded-md bg-[#111827] hover:bg-[#1F2937] text-white text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              <Check className="w-3 h-3" aria-hidden="true" />
              <span>Done</span>
              <span className="font-mono text-[10px] text-white/65 ml-0.5">Esc</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

