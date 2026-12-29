import { useEffect, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, FileText, FolderOpen, X } from 'lucide-react';
import type { DocumentLoadErrorInfo } from '../site/siteRoutes';

interface DocumentErrorModalProps {
  errorInfo: DocumentLoadErrorInfo | null;
  onDismiss: () => void;
  onOpenAnotherFile: () => void;
  onLoadSample: () => void;
}

export function DocumentErrorModal({
  errorInfo,
  onDismiss,
  onOpenAnotherFile,
  onLoadSample,
}: DocumentErrorModalProps) {
  const [showDetail, setShowDetail] = useState(false);

  useEffect(() => {
    setShowDetail(false);
  }, [errorInfo]);

  useEffect(() => {
    if (!errorInfo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [errorInfo, onDismiss]);

  if (!errorInfo) return null;

  return (
    <div
      data-testid="document-error-modal"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="doc-error-title"
      aria-describedby="doc-error-summary"
      className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="studio-modal-in max-w-md w-full bg-white border border-[#DCE0E6] rounded-xl p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[#B91C1C]">
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <h2
              id="doc-error-title"
              className="font-display text-base font-semibold text-[#111827]"
            >
              {errorInfo.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close error message"
            className="h-7 w-7 rounded-md inline-flex items-center justify-center text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2">
          <p id="doc-error-summary" className="text-sm text-[#374151] leading-relaxed">
            {errorInfo.summary}
          </p>
          <p className="text-xs text-[#4B5563] leading-relaxed">{errorInfo.suggestion}</p>
        </div>

        {errorInfo.technicalDetail && (
          <div className="border-t border-[#E5E7EB] pt-2.5">
            <button
              type="button"
              onClick={() => setShowDetail((v) => !v)}
              aria-expanded={showDetail}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#4B5563] hover:text-[#111827]"
            >
              {showDetail ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{showDetail ? 'Hide technical details' : 'Show technical details'}</span>
            </button>
            {showDetail && (
              <p className="mt-2 font-mono text-[11px] text-[#6B7280] bg-[#F6F7F9] border border-[#E5E7EB] rounded-md px-2.5 py-2 break-words">
                [{errorInfo.code}] {errorInfo.technicalDetail}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              onDismiss();
              onLoadSample();
            }}
            className="studio-btn h-8 px-3 rounded-md inline-flex items-center gap-1.5 text-xs font-medium"
          >
            <FileText className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
            <span>Load Sample</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onDismiss();
              onOpenAnotherFile();
            }}
            className="studio-btn-primary h-8 px-3.5 rounded-md inline-flex items-center gap-1.5 text-xs font-semibold"
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open Another File</span>
          </button>
        </div>
      </div>
    </div>
  );
}
