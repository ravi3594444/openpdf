import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';

interface ProtectPdfModalProps {
  isOpen: boolean;
  fileName: string;
  isExporting: boolean;
  onExportProtected: (password: string) => Promise<void> | void;
  onClose: () => void;
}

export function ProtectPdfModal({
  isOpen,
  fileName,
  isExporting,
  onExportProtected,
  onClose,
}: ProtectPdfModalProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setErrorMessage(null);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isExporting, onClose]);

  if (!isOpen) return null;

  const trimmed = password.trim();
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isExporting) return;
    if (trimmed.length < 4) {
      setErrorMessage('Use at least 4 characters for your PDF password.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }
    setErrorMessage(null);
    const secret = trimmed;
    setPassword('');
    setConfirmPassword('');
    await onExportProtected(secret);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="protect-pdf-modal-title"
      data-testid="protect-pdf-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isExporting) onClose();
      }}
    >
      <div className="studio-modal-in w-full max-w-[420px] rounded-xl bg-white border border-[#DCE0E6] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#E5E7EB]">
          <div className="min-w-0 pr-2">
            <h2
              id="protect-pdf-modal-title"
              className="font-display text-sm font-semibold text-[#111827] truncate"
            >
              Protect PDF with Password
            </h2>
            <p className="text-[11px] text-[#6B7280] truncate">{fileName}</p>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            aria-label="Close password protection dialog"
            className="h-7 w-7 rounded-md inline-flex items-center justify-center text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] disabled:opacity-40"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-4 space-y-3.5">
          <p className="text-xs text-[#4B5563] leading-relaxed">
            Encrypts your exported PDF with AES-256 directly inside your browser via QPDF
            WebAssembly. Neither your document nor your password is ever sent to a server or saved.
          </p>

          <div>
            <label
              htmlFor="pdf-protect-password"
              className="block text-xs font-medium text-[#374151] mb-1"
            >
              Open Password
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="pdf-protect-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                disabled={isExporting}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="Enter password (min. 4 characters)"
                className="w-full h-9 pl-3 pr-9 text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-[#F9FAFB]"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#6B7280] hover:text-[#111827]"
              >
                {showPassword ? (
                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="pdf-protect-confirm"
              className="block text-xs font-medium text-[#374151] mb-1"
            >
              Confirm Password
            </label>
            <input
              id="pdf-protect-confirm"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              disabled={isExporting}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="Re-enter password"
              className="w-full h-9 px-3 text-xs text-[#111827] bg-white border border-[#D5D9E0] rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-[#F9FAFB]"
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md px-3 py-2"
            >
              {errorMessage}
            </div>
          )}

          <div className="flex items-center justify-between pt-1 gap-2">
            <span className="font-mono text-[11px] text-[#6B7280]">AES-256 · 100% local</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isExporting}
                onClick={onClose}
                className="studio-btn h-8 px-3 rounded-md text-xs font-medium disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="protect-pdf-submit"
                disabled={trimmed.length < 4 || !confirmPassword || isExporting}
                className="studio-btn-primary h-8 px-3.5 rounded-md text-xs font-semibold disabled:opacity-45"
              >
                {isExporting ? 'Encrypting...' : 'Encrypt & Export PDF'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
