import { ArrowLeft, LayoutGrid } from 'lucide-react';
import type { SiteRoute } from '../site/siteRoutes';
import { BrandLogo } from './BrandLogo';

interface NotFoundScreenProps {
  attemptedPath: string;
  onNavigate: (route: Exclude<SiteRoute, 'not-found'>) => void;
}

export function NotFoundScreen({ attemptedPath, onNavigate }: NotFoundScreenProps) {
  const safePath = (attemptedPath || '/').slice(0, 120);

  return (
    <main
      data-testid="not-found-screen"
      aria-label="Page not found"
      className="flex-1 min-h-0 overflow-y-auto flex items-center justify-center px-4 py-10"
      style={{ backgroundColor: 'var(--surface-canvas)' }}
    >
      <div className="max-w-lg w-full bg-white border border-[#DCE0E6] rounded-xl p-7 sm:p-9 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-6 text-center">
        <div className="space-y-2">
          <div className="flex justify-center pb-2">
            <BrandLogo className="h-7 w-auto" />
          </div>
          <p className="font-mono text-xs font-medium text-[#6B7280] tabular-nums">404</p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#111827]">
            Page not found
          </h1>
          <p className="text-sm text-[#4B5563] leading-relaxed">
            The address you opened does not exist on FolioPDF, or the link may have moved. Your
            local workspace is unaffected.
          </p>
        </div>

        <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded-lg px-3 py-2 font-mono text-xs text-[#4B5563] break-all">
          {safePath}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onNavigate('editor')}
            className="studio-btn-primary h-9 px-4 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Return to Editor</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('tools')}
            className="studio-btn h-9 px-3.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
            <span>Open PDF Tools</span>
          </button>
        </div>

        <footer className="border-t border-[#E5E7EB] pt-4 flex flex-wrap items-center justify-center gap-2.5 text-xs text-[#6B7280]">
          <button
            type="button"
            onClick={() => onNavigate('privacy')}
            className="hover:text-[#111827] hover:underline"
          >
            Privacy Policy
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('terms')}
            className="hover:text-[#111827] hover:underline"
          >
            Terms &amp; Conditions
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('security')}
            className="hover:text-[#111827] hover:underline"
          >
            Security
          </button>
        </footer>
      </div>
    </main>
  );
}
