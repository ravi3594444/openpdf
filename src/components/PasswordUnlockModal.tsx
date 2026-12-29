import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';

interface PasswordUnlockModalProps {
  isOpen: boolean;
  fileName: string;
  errorMessage: string | null;
  isUnlocking: boolean;
  progressText: string | null;
  onSubmitPassword: (password: string) => void;
  onCancel: () => void;
}

export function PasswordUnlockModal({
  isOpen,
  fileName,
  errorMessage,
  isUnlocking,
  progressText,
  onSubmitPassword,
  onCancel,
}: PasswordUnlockModalProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setPassword('');
      setShowPassword(false);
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
      if (e.key === 'Escape' && !isUnlocking) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isUnlocking, onCancel]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || isUnlocking) return;
    onSubmitPassword(password);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="unlock-pdf-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isUnlocking) onCancel();
      }}
    >
      <div className="studio-modal-in w-full max-w-[410px] rounded-xl bg-white border border-[#DCE0E6] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#E5E7EB]">
          <div className="min-w-0 pr-2">
            <h2
              id="unlock-pdf-modal-title"
              className="font-display text-sm font-semibold text-[#111827] truncate"
            >
              Unlock Password-Protected PDF
            </h2>
            <p className="text-[11px] text-[#6B7280] truncate">{fileName}</p>
          </div>
          <button
            type="button"
            disabled={isUnlocking}
            onClick={onCancel}
            aria-label="Cancel password unlock"
            className="h-7 w-7 rounded-md inline-flex items-center justify-center text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] disabled:opacity-40"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5">
          <p className="text-xs text-[#4B5563] leading-relaxed">
            Enter the document password to decrypt and open it for editing. Decryption happens
            strictly inside your browser&apos;s memory — neither the file nor your password ever
            leaves your device.
          </p>

          <div>
            <label
              htmlFor="pdf-unlock-password"
              className="block text-xs font-medium text-[#374151] mb-1"
            >
              Document Password
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="pdf-unlock-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="off"
                disabled={isUnlocking}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter PDF password..."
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

          {errorMessage && (
            <div
              role="alert"
              className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md px-3 py-2"
            >
              {errorMessage}
            </div>
          )}

          {isUnlocking && progressText && (
            <div className="text-xs text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] rounded-md px-3 py-2 font-mono">
              {progressText}
            </div>
          )}

          <div className="flex items-center justify-between pt-1 gap-2">
            <span className="text-[11px] text-[#6B7280]">100% local RAM decrypt</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isUnlocking}
                onClick={onCancel}
                className="studio-btn h-8 px-3 rounded-md text-xs font-medium disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!password || isUnlocking}
                className="studio-btn-primary h-8 px-3.5 rounded-md text-xs font-semibold disabled:opacity-45"
              >
                {isUnlocking ? 'Unlocking...' : 'Unlock Locally'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
