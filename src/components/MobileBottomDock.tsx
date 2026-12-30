import { useState } from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Eraser,
  FolderOpen,
  Highlighter,
  ImagePlus,
  Layers,
  Maximize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Move,
  PenTool,
  PencilLine,
  Plus,
  ShieldAlert,
  ShieldOff,
  Signature,
  Sparkles,
  Square,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import type { EditorTool, FormStampType, PdfAnnotation } from '../pdf/types';
import { getActiveToolHudMeta } from '../pdf/toolState';

interface MobileBottomDockProps {
  activeTool: EditorTool;
  onSelectTool: (tool: EditorTool) => void;
  onExitTool: () => void;
  activeFormStamp: FormStampType;
  onSelectFormStamp: (stamp: FormStampType) => void;
  onOpenSignatureModal: () => void;
  onTriggerImageUpload: () => void;
  hasActiveSignature: boolean;
  hasPendingImage?: boolean;
  activePageNeedsOcr?: boolean;
  onRunLocalOcr?: () => void;
  // Page navigation & zoom
  currentPageNumber: number;
  totalPages: number;
  onPrevPage: () => void;
  onNextPage: () => void;
  onOpenPagesSheet: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitWidth: () => void;
  // Selection bar on touch
  selectedAnnotation: PdfAnnotation | null;
  onCopySelected: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onDeselect: () => void;
  onOpenInspectorSheet: () => void;
  // Quick actions in More sheet
  onOpenPdfClick: () => void;
  onWipeSession: () => void;
}

const PRIMARY_MOBILE_TOOLS: Array<{
  id: EditorTool;
  label: string;
  icon: typeof MousePointer2;
}> = [
  { id: 'select', label: 'Select', icon: MousePointer2 },
  { id: 'edit-text', label: 'Edit', icon: PencilLine },
  { id: 'sign', label: 'Sign', icon: Signature },
  { id: 'form', label: 'Fill', icon: CheckSquare },
];

const EXTRA_MOBILE_TOOLS: Array<{
  id: EditorTool;
  label: string;
  icon: typeof MousePointer2;
  danger?: boolean;
}> = [
  { id: 'redact', label: 'Redact', icon: ShieldAlert, danger: true },
  { id: 'text', label: 'Add Text', icon: Type },
  { id: 'highlight', label: 'Highlight', icon: Highlighter },
  { id: 'draw', label: 'Draw', icon: PenTool },
  { id: 'rect', label: 'Box', icon: Square },
  { id: 'whiteout', label: 'Whiteout', icon: Eraser },
  { id: 'magic-erase', label: 'Magic Erase', icon: Sparkles },
  { id: 'move-region', label: 'Move Area', icon: Move },
  { id: 'crop', label: 'Crop', icon: Crop },
  { id: 'image', label: 'Image', icon: ImagePlus },
];

export function MobileBottomDock({
  activeTool,
  onSelectTool,
  onExitTool,
  activeFormStamp,
  onSelectFormStamp,
  onOpenSignatureModal,
  onTriggerImageUpload,
  hasActiveSignature,
  hasPendingImage = false,
  activePageNeedsOcr = false,
  onRunLocalOcr,
  currentPageNumber,
  totalPages,
  onPrevPage,
  onNextPage,
  onOpenPagesSheet,
  zoom,
  onZoomIn,
  onZoomOut,
  onFitWidth,
  selectedAnnotation,
  onCopySelected,
  onDuplicateSelected,
  onDeleteSelected,
  onDeselect,
  onOpenInspectorSheet,
  onOpenPdfClick,
  onWipeSession,
}: MobileBottomDockProps) {
  const [moreOpen, setMoreOpen] = useState(false);

  const isExtraToolActive = EXTRA_MOBILE_TOOLS.some((t) => t.id === activeTool);
  const hud = getActiveToolHudMeta(activeTool, {
    hasTextRuns: !activePageNeedsOcr,
    hasActiveSignature,
    hasPendingImage,
  });

  const handlePickTool = (toolId: EditorTool) => {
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
    <div className="md:hidden shrink-0 z-30 relative">
      {/* Contextual Strip right above bottom bar: Touch Selection Bar OR Fill Stamps OR Page/Zoom pill */}
      {selectedAnnotation ? (
        <div
          role="toolbar"
          aria-label="Selected item actions"
          className="px-3 py-2 bg-[#111827] text-white flex items-center justify-between gap-2 border-t border-white/10"
        >
          <span className="text-xs font-medium capitalize truncate">
            {selectedAnnotation.kind.replace('-', ' ')}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenInspectorSheet}
              className="h-8 px-2.5 rounded-md bg-white/15 text-xs font-medium"
            >
              Style
            </button>
            <button
              type="button"
              onClick={onCopySelected}
              aria-label="Copy selected item"
              className="h-8 w-8 rounded-md bg-white/15 inline-flex items-center justify-center"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onDuplicateSelected}
              className="h-8 px-2 rounded-md bg-white/15 text-xs font-medium"
            >
              +1
            </button>
            <button
              type="button"
              onClick={onDeleteSelected}
              aria-label="Delete selected item"
              className="h-8 w-8 rounded-md bg-red-600/90 inline-flex items-center justify-center"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onDeselect}
              className="h-8 px-2.5 rounded-md bg-white text-[#111827] text-xs font-semibold"
            >
              Done
            </button>
          </div>
        </div>
      ) : activeTool === 'form' && totalPages > 0 ? (
        <div className="px-3 py-1.5 bg-[#F8FAFC] border-t border-[#DCE0E6] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="Mobile form stamps">
            {(
              [
                { id: 'check', label: 'Check', icon: Check },
                { id: 'cross', label: 'Cross', icon: X },
                { id: 'date', label: 'Today', icon: Calendar },
              ] as const
            ).map((st) => {
              const Icon = st.icon;
              const active = activeFormStamp === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectFormStamp(st.id)}
                  aria-pressed={active}
                  className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 ${
                    active ? 'studio-tool-active' : 'studio-btn text-[#374151]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onExitTool}
            className="h-8 px-2.5 rounded-md bg-[#111827] text-white text-xs font-semibold shrink-0"
          >
            Done
          </button>
        </div>
      ) : hud.isEditingMode && totalPages > 0 ? (
        <div className="px-3 py-1 bg-[#F8FAFC] border-t border-[#DCE0E6] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-xs font-medium truncate ${
                hud.tone === 'danger' ? 'text-[#991B1B]' : 'text-[#111827]'
              }`}
            >
              {hud.label}: <span className="font-normal text-[#4B5563]">{hud.hint}</span>
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {activeTool === 'edit-text' && activePageNeedsOcr && onRunLocalOcr && (
              <button
                type="button"
                onClick={onRunLocalOcr}
                className="studio-btn-primary h-7 px-2.5 rounded-md text-xs font-medium"
              >
                Grab Text
              </button>
            )}
            <button
              type="button"
              onClick={onExitTool}
              className="h-7 px-2.5 rounded-md bg-[#111827] text-white text-xs font-semibold"
            >
              Done
            </button>
          </div>
        </div>
      ) : totalPages > 0 ? (
        <div className="px-3 py-1 bg-[#F8FAFC]/95 border-t border-[#DCE0E6] flex items-center justify-between gap-2">
          {/* Quick Page Stepper + Pages Sheet trigger */}
          <div className="inline-flex items-center rounded-md border border-[#D5D9E0] bg-white overflow-hidden">
            <button
              type="button"
              onClick={onPrevPage}
              disabled={currentPageNumber <= 1}
              aria-label="Previous page"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#374151] disabled:opacity-35"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenPagesSheet}
              aria-label="Open pages list"
              className="min-h-[40px] px-2.5 border-x border-[#E5E7EB] font-mono text-xs font-medium text-[#111827] inline-flex items-center gap-1 tabular-nums"
            >
              <Layers className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>
                {currentPageNumber}/{totalPages}
              </span>
            </button>
            <button
              type="button"
              onClick={onNextPage}
              disabled={currentPageNumber >= totalPages}
              aria-label="Next page"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#374151] disabled:opacity-35"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Thumb Zoom Strip */}
          <div className="inline-flex items-center rounded-md border border-[#D5D9E0] bg-white overflow-hidden">
            <button
              type="button"
              onClick={onZoomOut}
              aria-label="Mobile zoom out"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#374151]"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onFitWidth}
              aria-label="Fit page width"
              className="min-h-[40px] px-2.5 border-x border-[#E5E7EB] inline-flex items-center gap-1 font-mono text-xs font-medium text-[#111827] tabular-nums"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>{Math.round(zoom * 100)}%</span>
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              aria-label="Mobile zoom in"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#374151]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Expandable More Tools Bottom Sheet */}
      {moreOpen && (
        <>
          <div
            onClick={() => setMoreOpen(false)}
            className="fixed inset-0 bg-black/30 z-40"
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="More PDF tools"
            className="fixed inset-x-0 bottom-[62px] z-50 bg-white border-t border-[#DCE0E6] rounded-t-2xl shadow-2xl p-4 space-y-4"
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-semibold text-[#111827]">More Tools</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="text-xs font-medium text-[#1D4ED8] px-2 py-1"
              >
                Done
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {EXTRA_MOBILE_TOOLS.map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => handlePickTool(tool.id)}
                    aria-pressed={active}
                    className={`h-14 rounded-xl flex flex-col items-center justify-center gap-1 text-[11px] font-medium border ${
                      active
                        ? 'studio-tool-active border-transparent'
                        : 'studio-btn text-[#1F2937]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 ${
                        active ? 'text-white' : tool.danger ? 'text-[#B91C1C]' : 'text-[#4B5563]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{tool.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E5E7EB]">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenPdfClick();
                }}
                className="studio-btn h-10 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                <span>Open PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onWipeSession();
                }}
                className="studio-btn h-10 rounded-lg text-xs font-medium text-[#991B1B] inline-flex items-center justify-center gap-1.5"
              >
                <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Zero-Trace Wipe</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Primary Thumb-Zone Bottom Bar (5 Spacious 44px Touch Targets) */}
      <nav
        aria-label="Mobile editing tools"
        className="bg-white border-t border-[#DCE0E6] px-2 py-0.5 pb-[max(0.125rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1"
      >
        {PRIMARY_MOBILE_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => handlePickTool(tool.id)}
              aria-pressed={active}
              className={`min-h-[44px] rounded-lg flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active ? 'studio-tool-active' : 'text-[#374151] hover:bg-[#F3F4F6]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{tool.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          className={`min-h-[44px] rounded-lg flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            moreOpen || isExtraToolActive
              ? 'studio-tool-active'
              : 'text-[#374151] hover:bg-[#F3F4F6]'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
          <span>
            {EXTRA_MOBILE_TOOLS.find((t) => t.id === activeTool)?.label ?? 'More'}
          </span>
        </button>
      </nav>
    </div>
  );
}
