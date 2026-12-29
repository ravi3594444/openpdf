import { ArrowLeft, ShieldCheck } from 'lucide-react';
import type { SiteRoute } from '../site/siteRoutes';

export type LegalPageKind = 'privacy' | 'terms' | 'security';

interface LegalPagesViewProps {
  page: LegalPageKind;
  onNavigate: (route: Exclude<SiteRoute, 'not-found'>) => void;
  hasOpenDocument: boolean;
  onWipeSession: () => void;
}

const LEGAL_TABS: Array<{ id: LegalPageKind; label: string }> = [
  { id: 'privacy', label: 'Privacy Policy' },
  { id: 'terms', label: 'Terms & Conditions' },
  { id: 'security', label: 'Security & Local Processing' },
];

export function LegalPagesView({
  page,
  onNavigate,
  hasOpenDocument,
  onWipeSession,
}: LegalPagesViewProps) {
  return (
    <main
      data-testid={`legal-page-${page}`}
      aria-label={
        page === 'privacy'
          ? 'Privacy Policy'
          : page === 'terms'
            ? 'Terms and Conditions'
            : 'Security and Local Processing'
      }
      className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 sm:py-10"
      style={{ backgroundColor: 'var(--surface-canvas)' }}
    >
      <div className="max-w-3xl mx-auto space-y-6 pb-12">
        {/* Top Action & Section Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('editor')}
            className="studio-btn h-9 px-3.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium self-start"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
            <span>{hasOpenDocument ? 'Back to Open Document' : 'Return to Editor'}</span>
          </button>

          <nav
            aria-label="Legal documentation sections"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#F1F3F7] border border-[#DCE0E6] self-start sm:self-auto"
          >
            {LEGAL_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onNavigate(tab.id)}
                aria-current={page === tab.id ? 'page' : undefined}
                className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  page === tab.id
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Single-Elevation Document Sheet */}
        <article className="bg-white border border-[#DCE0E6] rounded-xl p-6 sm:p-10 shadow-sm space-y-8">
          {page === 'privacy' && (
            <>
              <header className="space-y-2 border-b border-[#E5E7EB] pb-6">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]">
                  Privacy Policy
                </h1>
                <p className="text-xs text-[#6B7280]">
                  Effective December 2026 <span aria-hidden="true">·</span> 100% Client-Side
                  Processing <span aria-hidden="true">·</span> Zero Document Uploads
                </p>
              </header>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  1. Zero Server Uploads for Your Documents
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  FolioPDF is engineered as a strictly client-side web application. Every PDF,
                  Word document, spreadsheet, text file, image, redaction, annotation, form value,
                  and exported download is processed exclusively inside your own browser&apos;s
                  memory (RAM). Your files are never transmitted to, stored on, or inspected by any
                  application server.
                </p>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  2. Local Browser Storage &amp; Optional Downloads
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  FolioPDF does not create user accounts, run third-party advertising trackers, or
                  set behavioral tracking cookies. The only data stored locally on your device is:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#374151] leading-relaxed">
                  <li>
                    <strong className="font-semibold text-[#111827]">Saved Signatures:</strong> If
                    you create a signature in the Signature modal, it is stored locally in your
                    browser&apos;s <span className="font-mono text-xs">localStorage</span> so you
                    can reuse it across documents. You can delete individual signatures at any time
                    or erase all of them immediately using Zero-Trace Wipe.
                  </li>
                  <li>
                    <strong className="font-semibold text-[#111827]">
                      Optional Local OCR Models:
                    </strong>{' '}
                    If you choose to run Local OCR on a scanned PDF or screenshot, your browser
                    downloads public open-source ONNX model files directly from public model
                    distribution CDNs and caches them in browser Cache Storage so future scans work
                    offline. No document images or text are sent during model download.
                  </li>
                  <li>
                    <strong className="font-semibold text-[#111827]">Web Fonts &amp; Hosting:</strong>{' '}
                    Standard web hosting and Google Fonts stylesheet requests may log routine HTTP
                    metadata (such as IP address and browser user-agent) at the network layer,
                    without any access to your document contents.
                  </li>
                </ul>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  3. Instant Zero-Trace Session Wipe
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  Clicking <strong className="font-semibold text-[#111827]">Wipe</strong> in the
                  header (or enabling Idle Auto-Wipe in the Export panel) immediately overwrites
                  in-memory PDF byte buffers with zeros, clears rendered page caches, and purges
                  saved signatures and session storage from your browser.
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onWipeSession();
                      onNavigate('editor');
                    }}
                    className="studio-btn h-8 px-3 rounded-md text-xs font-medium text-[#991B1B]"
                  >
                    Run Zero-Trace Wipe Now
                  </button>
                </div>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  4. Children&apos;s Privacy &amp; Policy Updates
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  Because FolioPDF collects no personal accounts or uploaded user data, we do not
                  knowingly collect personal information from children or adults. Any updates to
                  this policy will be reflected on this page with an updated effective date.
                </p>
              </section>
            </>
          )}

          {page === 'terms' && (
            <>
              <header className="space-y-2 border-b border-[#E5E7EB] pb-6">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]">
                  Terms &amp; Conditions
                </h1>
                <p className="text-xs text-[#6B7280]">
                  Effective December 2026 <span aria-hidden="true">·</span> Applies to All Public
                  Web Usage
                </p>
              </header>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  1. Acceptance &amp; Permitted Use
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  By accessing or using FolioPDF, you agree to these Terms &amp; Conditions. You
                  may use FolioPDF for lawful personal, academic, or commercial document editing.
                  You agree not to use the software to forge official records, infringe third-party
                  intellectual property rights, or violate applicable laws.
                </p>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  2. Full Ownership of Your Files
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  You retain 100% ownership and copyright over every document, image, signature,
                  and exported file you open or create in FolioPDF. Because files never leave your
                  device, FolioPDF claims no license or rights over your content.
                </p>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  3. Verification of Redactions &amp; Exported Files
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  While FolioPDF permanently rasterizes pages containing redaction blocks and scrubs
                  standard PDF metadata fields upon export, you remain solely responsible for
                  opening and verifying your final exported document before submitting it to courts,
                  regulators, clients, or public channels. Always keep an unmodified backup of
                  irreplaceable original files.
                </p>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  4. Electronic Signatures Notice
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  FolioPDF places visual drawn, typed, or uploaded signature images onto PDF pages.
                  It does not issue cryptographic PKI certificates, third-party audit trails, or
                  qualified electronic signatures (QES). Confirm whether your jurisdiction or
                  counterparty requires a certified digital signature authority for specific legal
                  instruments.
                </p>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  5. As-Is Disclaimer &amp; Limitation of Liability
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  FolioPDF is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without
                  warranties of any kind, express or implied, including merchantability, fitness for
                  a particular purpose, or uninterrupted browser compatibility. To the maximum
                  extent permitted by law, the operators and contributors of FolioPDF shall not be
                  liable for any indirect, incidental, special, or consequential damages resulting
                  from document formatting differences, browser crashes, or data loss.
                </p>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  6. Open-Source Components
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  FolioPDF incorporates open-source client-side and WebAssembly libraries including{' '}
                  <span className="font-mono text-xs">pdf.js</span>,{' '}
                  <span className="font-mono text-xs">pdf-lib</span>,{' '}
                  <span className="font-mono text-xs">qpdf-wasm</span>,{' '}
                  <span className="font-mono text-xs">oxipng</span>,{' '}
                  <span className="font-mono text-xs">mozjpeg</span>,{' '}
                  <span className="font-mono text-xs">onnxruntime-web</span>, and{' '}
                  <span className="font-mono text-xs">lucide-react</span> under their respective
                  permissive open-source licenses.
                </p>
              </section>
            </>
          )}

          {page === 'security' && (
            <>
              <header className="space-y-2 border-b border-[#E5E7EB] pb-6">
                <div className="flex items-center gap-2 text-[#15803D]">
                  <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                  <span className="text-xs font-medium">Local-First Architecture</span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]">
                  Security &amp; Local Processing
                </h1>
                <p className="text-xs text-[#6B7280]">
                  Technical overview of how FolioPDF protects sensitive documents on your device
                </p>
              </header>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  1. True Pixel Burn-In Redaction
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  Drawing a simple black rectangle over PDF text is not real redaction—underlying
                  text streams can still be selected or copied. Whenever a page contains one or more
                  Redaction blocks, FolioPDF rasterizes that page at high resolution onto an
                  offscreen canvas, burns the opaque black redaction blocks directly into the image
                  pixels, and embeds a brand-new flattened page with the original hidden text layer
                  completely removed.
                </p>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  2. Metadata Scrubbing
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  By default, exported PDFs have standard document info fields (Title, Author,
                  Subject, Creator, Producer, and Keywords) cleared before saving so hidden author
                  identities and software footprints are stripped from outgoing files.
                </p>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  3. Local WebAssembly Decryption &amp; Optimization
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  Password-protected PDFs are decrypted locally inside an isolated WebAssembly
                  sandbox using <span className="font-mono text-xs">QPDF</span>, preserving native
                  vector text, fonts, and form fields without uploading passwords or files. PNG and
                  JPEG exports are encoded locally via <span className="font-mono text-xs">Rust OxiPNG</span>{' '}
                  and <span className="font-mono text-xs">MozJPEG</span> WebAssembly modules loaded
                  strictly on demand.
                </p>
              </section>

              <section className="space-y-2.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  4. RAM Buffer Zeroization &amp; Browser Boundaries
                </h2>
                <p className="text-sm text-[#374151] leading-relaxed">
                  When you open a new document, click Wipe, or trigger Idle Auto-Wipe, FolioPDF
                  overwrites active <span className="font-mono text-xs">Uint8Array</span> source
                  buffers with zeroes and clears offscreen canvases. Please note that no web
                  application can control operating-system swap memory, browser download folders, or
                  malicious browser extensions installed on your device. For highly regulated
                  workflows, use a clean browser profile and delete temporary downloads when done.
                </p>
              </section>
            </>
          )}

          <footer className="border-t border-[#E5E7EB] pt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B7280]">
            <span>© {new Date().getFullYear()} FolioPDF · Local-First Document Studio</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('editor')}
                className="hover:text-[#111827] hover:underline"
              >
                Editor
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('tools')}
                className="hover:text-[#111827] hover:underline"
              >
                Tools
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('privacy')}
                className="hover:text-[#111827] hover:underline"
              >
                Privacy
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('terms')}
                className="hover:text-[#111827] hover:underline"
              >
                Terms
              </button>
            </div>
          </footer>
        </article>
      </div>
    </main>
  );
}
