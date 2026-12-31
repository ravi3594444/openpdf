import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Check, Copy, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  crashCount: number;
  copied: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    crashCount: 0,
    copied: false,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
      copied: false,
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    this.setState((prev) => ({ crashCount: prev.crashCount + 1 }));
  }

  handleRecover = () => {
    this.setState({ hasError: false, message: '', copied: false });
  };

  handleHardReload = () => {
    try {
      window.location.assign('/');
    } catch {
      window.location.reload();
    }
  };

  handleCopyDiagnostic = () => {
    const diagnostic = [
      'FolioPDF Error Diagnostic (No document contents included)',
      `Path: ${typeof window !== 'undefined' ? window.location.pathname : '/'}`,
      `Message: ${this.state.message || 'Unknown error'}`,
      `Time: ${new Date().toISOString()}`,
    ].join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(diagnostic).then(() => {
        this.setState({ copied: true });
      });
    }
  };

  render() {
    if (this.state.hasError) {
      const repeatedCrash = this.state.crashCount >= 2;

      return (
        <div
          data-testid="error-boundary-screen"
          role="alert"
          className="h-screen w-screen bg-[#E6E8EC] flex items-center justify-center p-6 overflow-y-auto"
        >
          <div className="max-w-lg w-full bg-white border border-[#DCE0E6] rounded-xl p-6 sm:p-8 shadow-lg space-y-5">
            <div className="flex items-start gap-3 text-[#B91C1C]">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h1 className="font-display text-lg font-semibold text-[#111827]">
                  Something interrupted the workspace
                </h1>
                <p className="text-xs text-[#4B5563] leading-relaxed">
                  {repeatedCrash
                    ? 'The current document state caused repeated rendering errors. Start a clean session below to recover safely.'
                    : 'An unexpected browser error occurred while rendering this view. No files were uploaded, and you can recover immediately.'}
                </p>
              </div>
            </div>

            {this.state.message && (
              <div className="space-y-1.5">
                <p className="font-mono text-[11px] text-[#4B5563] bg-[#F6F7F9] border border-[#E5E7EB] rounded-lg px-3 py-2.5 break-words">
                  {this.state.message}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {!repeatedCrash && (
                <button
                  type="button"
                  onClick={this.handleRecover}
                  className="studio-btn-primary h-9 px-4 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Recover Editor</span>
                </button>
              )}
              <button
                type="button"
                onClick={this.handleHardReload}
                className={`${
                  repeatedCrash ? 'studio-btn-primary font-semibold' : 'studio-btn font-medium'
                } h-9 px-3.5 rounded-lg inline-flex items-center gap-1.5 text-xs`}
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reload Fresh Session</span>
              </button>
              <button
                type="button"
                onClick={this.handleCopyDiagnostic}
                className="studio-btn h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium"
              >
                {this.state.copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                    <span>Copy Details</span>
                  </>
                )}
              </button>
            </div>

            <div className="border-t border-[#E5E7EB] pt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
              <span className="inline-flex items-center gap-1.5">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 54 68" fill="none" aria-hidden="true" className="h-4 w-auto">
                  <path
                    d="M 52.8 0.4 C 29.2 1.6 1.5 7.4 0.3 22.6 C -0.5 33.8 11.8 50.8 26.8 67.4 C 21.9 52.4 24.4 40.2 42.6 31.3 C 34.0 28.0 23.4 29.6 17.2 34.9 C 17.7 24.6 28.6 21.3 39.2 17.3 C 47.6 13.9 51.6 8.0 52.8 0.4 Z"
                    fill="#FE6502"
                  />
                </svg>
                <span>FolioPDF · 100% Local Browser Processing</span>
              </span>
              <div className="flex items-center gap-2.5">
                <a href="/privacy" className="hover:text-[#111827] hover:underline">
                  Privacy Policy
                </a>
                <span aria-hidden="true">·</span>
                <a href="/terms" className="hover:text-[#111827] hover:underline">
                  Terms
                </a>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export function UnsupportedBrowserScreen({ missing }: { missing: string[] }) {
  return (
    <div
      data-testid="unsupported-browser-screen"
      className="h-screen w-screen bg-[#E6E8EC] flex items-center justify-center p-6"
    >
      <div className="max-w-md w-full bg-white border border-[#DCE0E6] rounded-xl p-6 sm:p-8 shadow-sm space-y-4">
        <div className="flex items-center gap-2.5 text-[#B91C1C]">
          <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <h1 className="font-display text-lg font-semibold text-[#111827]">
            Browser update required
          </h1>
        </div>
        <p className="text-sm text-[#374151] leading-relaxed">
          FolioPDF edits and redacts documents locally inside your browser and requires modern web
          capabilities that are disabled or unavailable here:
        </p>
        <ul className="list-disc pl-5 text-xs font-mono text-[#4B5563] space-y-1">
          {missing.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="text-xs text-[#6B7280]">
          Please open FolioPDF in a recent version of Chrome, Edge, Firefox, or Safari.
        </p>
      </div>
    </div>
  );
}
