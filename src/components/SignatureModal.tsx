import { useEffect, useRef, useState } from 'react';
import { Eraser, Upload, X } from 'lucide-react';
import type { SavedSignature } from '../pdf/types';

interface SignatureModalProps {
  open: boolean;
  onClose: () => void;
  onSaveSignature: (sig: SavedSignature) => void;
}

const INK_COLORS = [
  { hex: '#111827', label: 'Ink Black' },
  { hex: '#1E3A8A', label: 'Executive Navy' },
  { hex: '#1D4ED8', label: 'Fountain Blue' },
];

export function SignatureModal({ open, onClose, onSaveSignature }: SignatureModalProps) {
  const [mode, setMode] = useState<'type' | 'draw' | 'upload'>('type');
  const [typedName, setTypedName] = useState('Alex Morgan');
  const [inkColor, setInkColor] = useState('#111827');
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [uploadedAspectRatio, setUploadedAspectRatio] = useState<number>(3);
  const [hasDrawn, setHasDrawn] = useState(false);

  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const clearPad = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const getPadPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePadDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getPadPoint(e);
    isDrawingRef.current = true;
    setHasDrawn(true);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const handlePadMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = drawCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pt = getPadPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePadUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    isDrawingRef.current = false;
    const canvas = drawCanvasRef.current;
    if (canvas?.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setUploadedPreview(dataUrl);
        const probe = new Image();
        probe.onload = () => {
          if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
            setUploadedAspectRatio(probe.naturalWidth / probe.naturalHeight);
          }
        };
        probe.src = dataUrl;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    if (mode === 'type') {
      const clean = typedName.trim();
      if (!clean) return;
      const offscreen = document.createElement('canvas');
      offscreen.width = 640;
      offscreen.height = 180;
      const ctx = offscreen.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, offscreen.width, offscreen.height);
      ctx.fillStyle = inkColor;
      ctx.font = '700 88px "Caveat", cursive, Georgia, serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(clean, offscreen.width / 2, offscreen.height / 2);

      onSaveSignature({
        id: `sig-${Date.now()}`,
        label: clean,
        dataUrl: offscreen.toDataURL('image/png'),
        aspectRatio: offscreen.width / offscreen.height,
        createdAt: new Date().toISOString(),
      });
      onClose();
      return;
    }

    if (mode === 'draw') {
      const canvas = drawCanvasRef.current;
      if (!canvas || !hasDrawn) return;
      onSaveSignature({
        id: `sig-${Date.now()}`,
        label: 'Drawn Signature',
        dataUrl: canvas.toDataURL('image/png'),
        aspectRatio: canvas.width / canvas.height,
        createdAt: new Date().toISOString(),
      });
      onClose();
      return;
    }

    if (mode === 'upload' && uploadedPreview) {
      onSaveSignature({
        id: `sig-${Date.now()}`,
        label: 'Uploaded Signature',
        dataUrl: uploadedPreview,
        aspectRatio: uploadedAspectRatio,
        createdAt: new Date().toISOString(),
      });
      onClose();
    }
  };

  const canSubmit =
    (mode === 'type' && typedName.trim().length > 0) ||
    (mode === 'draw' && hasDrawn) ||
    (mode === 'upload' && Boolean(uploadedPreview));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Create e-Signature"
        className="studio-modal-in relative z-10 w-full max-w-lg bg-white border border-[#DCE0E6] rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Signature Studio
            </h2>
            <p className="text-xs text-[#6B7280]">
              Saved locally in your browser — click anywhere on the PDF to stamp.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature studio"
            className="p-1.5 text-[#6B7280] hover:text-[#111827] rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div
              role="tablist"
              className="inline-flex p-0.5 bg-[#ECEFF4] border border-[#DCE0E6] rounded-lg"
            >
              {(['type', 'draw', 'upload'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab}
                  onClick={() => setMode(tab)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    mode === tab
                      ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {mode !== 'upload' && (
              <div className="flex items-center gap-1.5">
                {INK_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={c.label}
                    onClick={() => setInkColor(c.hex)}
                    className={`w-5 h-5 rounded-full border ${
                      inkColor === c.hex
                        ? 'ring-2 ring-offset-1 ring-[#111827] border-white'
                        : 'border-black/20'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            )}
          </div>

          {mode === 'type' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="sig-type-input" className="block text-xs font-medium text-[#374151] mb-1">
                  Full Name
                </label>
                <input
                  id="sig-type-input"
                  type="text"
                  value={typedName}
                  onChange={(e) => setTypedName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full h-9 px-3 text-sm border border-[#D5D9E0] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="h-32 rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] flex items-center justify-center px-4">
                <span
                  className="text-5xl select-none"
                  style={{ fontFamily: 'var(--font-signature)', color: inkColor }}
                >
                  {typedName || 'Your Signature'}
                </span>
              </div>
            </div>
          )}

          {mode === 'draw' && (
            <div className="space-y-2">
              <div className="relative rounded-lg border border-[#D5D9E0] bg-[#FAFAFB] overflow-hidden">
                <canvas
                  ref={drawCanvasRef}
                  width={600}
                  height={200}
                  onPointerDown={handlePadDown}
                  onPointerMove={handlePadMove}
                  onPointerUp={handlePadUp}
                  className="w-full h-40 touch-none cursor-crosshair block"
                />
                <button
                  type="button"
                  onClick={clearPad}
                  className="studio-btn absolute top-2 right-2 h-7 px-2 rounded text-[11px] inline-flex items-center gap-1"
                >
                  <Eraser className="w-3 h-3" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              </div>
              <p className="text-[11px] text-[#6B7280]">
                Draw smoothly with mouse, trackpad, or touch pen.
              </p>
            </div>
          )}

          {mode === 'upload' && (
            <div className="space-y-3">
              <label className="flex flex-col items-center justify-center h-36 rounded-lg border-2 border-dashed border-[#D5D9E0] bg-[#FAFAFB] hover:border-blue-500 cursor-pointer p-4 text-center">
                {uploadedPreview ? (
                  <img
                    src={uploadedPreview}
                    alt="Uploaded signature preview"
                    referrerPolicy="no-referrer"
                    className="max-h-24 object-contain"
                  />
                ) : (
                  <>
                    <Upload className="w-5 h-5 text-[#6B7280]" aria-hidden="true" />
                    <span className="mt-2 text-xs font-medium text-[#374151]">
                      Click to select PNG or JPG signature
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={handleUploadFile}
                  className="sr-only"
                />
              </label>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-[#F8F9FA] border-t border-[#E5E7EB] flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="studio-btn h-8 px-3.5 rounded-md text-xs font-medium">
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSave}
            className="studio-btn-primary h-8 px-4 rounded-md text-xs font-semibold disabled:opacity-45"
          >
            Save &amp; Use Signature
          </button>
        </div>
      </div>
    </div>
  );
}
