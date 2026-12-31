import { useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Upload,
} from 'lucide-react';
import {
  TOOL_LANDING_BY_SLUG,
  getToolAllFaqs,
  type ToolLandingSlug,
  type ToolLandingSpec,
} from '../site/seoCatalog';
import { TOOL_DEEP_GUIDES } from '../site/toolDeepGuides';
import { SITE_ROUTE_PATHS, type NavigableSiteRoute } from '../site/siteRoutes';

interface ToolLandingViewProps {
  spec: ToolLandingSpec;
  onNavigate: (route: NavigableSiteRoute) => void;
  onPickFiles: (files: File[], spec: ToolLandingSpec) => void;
  onTrySample: (spec: ToolLandingSpec) => void;
}

function handleSpaLinkClick(
  e: React.MouseEvent<HTMLAnchorElement>,
  route: NavigableSiteRoute,
  onNavigate: (route: NavigableSiteRoute) => void
) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
    return;
  }
  e.preventDefault();
  onNavigate(route);
}

export function ToolLandingView({
  spec,
  onNavigate,
  onPickFiles,
  onTrySample,
}: ToolLandingViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);
  const deepGuide = TOOL_DEEP_GUIDES[spec.slug];
  const allFaqs = getToolAllFaqs(spec);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    onPickFiles(spec.allowMultiple ? files : [files[0]], spec);
  };

  return (
    <main
      data-testid={`tool-landing-${spec.slug}`}
      aria-label={spec.navLabel}
      className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 sm:py-10"
      style={{ backgroundColor: 'var(--surface-canvas)' }}
    >
      <div className="max-w-4xl mx-auto space-y-8 pb-12">
        {/* Breadcrumb Navigation — Real crawlable <a> links */}
        <nav
          aria-label="Breadcrumb"
          className="flex items-center flex-wrap gap-1.5 text-xs text-[#6B7280]"
        >
          <a
            href={SITE_ROUTE_PATHS.editor}
            onClick={(e) => handleSpaLinkClick(e, 'editor', onNavigate)}
            className="hover:text-[#111827] hover:underline"
          >
            FolioPDF Editor
          </a>
          <span aria-hidden="true">/</span>
          <a
            href={SITE_ROUTE_PATHS.tools}
            onClick={(e) => handleSpaLinkClick(e, 'tools', onNavigate)}
            className="hover:text-[#111827] hover:underline"
          >
            Tools
          </a>
          <span aria-hidden="true">/</span>
          <span className="text-[#111827] font-medium" aria-current="page">
            {spec.navLabel}
          </span>
        </nav>

        {/* Above-the-Fold Hero + Single-Elevation Interactive Dropzone */}
        <section className="space-y-6">
          <header className="space-y-2.5 max-w-3xl">
            <h1 className="font-display text-[28px] sm:text-[36px] leading-[1.15] font-bold tracking-tight text-[#111827]">
              {spec.h1}
            </h1>
            <p className="text-sm sm:text-[15px] text-[#4B5563] leading-relaxed max-w-2xl">
              {spec.subtitle}
            </p>
          </header>

          {/* Primary Action Dropzone — crisp single-elevation sheet directly on studio canvas */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isDragActive) setIsDragActive(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setIsDragActive(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragActive(false);
              handleFiles(e.dataTransfer.files);
            }}
            className={`rounded-2xl border-2 border-dashed p-7 sm:p-10 text-center transition-colors ${
              isDragActive
                ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                : 'border-[#CBD5E1] bg-white hover:border-[#94A3B8]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={spec.acceptAttr}
              multiple={Boolean(spec.allowMultiple)}
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
              className="sr-only"
              aria-label={spec.ctaLabel}
            />

            <p className="font-display text-lg font-semibold text-[#111827]">
              {spec.dropzoneTitle}
            </p>
            <p className="text-xs text-[#6B7280] mt-1">{spec.dropzoneHint}</p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                data-testid="landing-select-file-btn"
                onClick={() => fileInputRef.current?.click()}
                className="studio-btn-primary h-10 px-5 rounded-lg inline-flex items-center gap-2 text-xs sm:text-[13px] font-semibold whitespace-nowrap"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>{spec.ctaLabel}</span>
              </button>

              {spec.secondaryCtaLabel && (
                <button
                  type="button"
                  data-testid="landing-try-sample-btn"
                  onClick={() => onTrySample(spec)}
                  className="studio-btn h-10 px-4 rounded-lg inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-medium whitespace-nowrap"
                >
                  <span>{spec.secondaryCtaLabel}</span>
                </button>
              )}

              <a
                href={SITE_ROUTE_PATHS.editor}
                onClick={(e) => handleSpaLinkClick(e, 'editor', onNavigate)}
                className="h-10 px-3.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-[#374151] hover:text-[#111827] hover:bg-[#F3F4F6] whitespace-nowrap"
              >
                <span>Open Full Editor</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>

            <div className="mt-6 pt-4 border-t border-[#E5E7EB] inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[#6B7280]">
              <span>Files never leave your browser</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <span>No sign-up or watermark</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <span>1-click Zero-Trace RAM Wipe</span>
            </div>
          </div>
        </section>

        {/* Key Capabilities (3 focused engineering cards) */}
        <section aria-labelledby="capabilities-heading" className="space-y-3">
          <h2
            id="capabilities-heading"
            className="font-display text-lg font-semibold text-[#111827]"
          >
            Built for precision and privacy
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {spec.highlights.map((item, idx) => (
              <div
                key={item.title}
                className="bg-white border border-[#DCE0E6] rounded-xl p-5 space-y-1.5"
              >
                <p className="font-mono text-[11px] text-[#6B7280] tabular-nums">0{idx + 1}</p>
                <h3 className="font-display text-sm font-semibold text-[#111827]">
                  {item.title}
                </h3>
                <p className="text-xs text-[#4B5563] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 3-Step Workflow + Local vs Cloud Comparison */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section
            aria-labelledby="steps-heading"
            className="bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-6 shadow-xs space-y-4"
          >
            <h2 id="steps-heading" className="font-display text-base font-semibold text-[#111827]">
              How it works in 3 steps
            </h2>
            <ol className="space-y-3.5">
              {spec.steps.map((step, idx) => (
                <li key={step.title} className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] font-mono text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="space-y-0.5">
                    <h3 className="text-[13px] font-semibold text-[#111827]">{step.title}</h3>
                    <p className="text-xs text-[#4B5563] leading-relaxed">{step.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section
            aria-labelledby="comparison-heading"
            className="bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-6 shadow-xs space-y-4"
          >
            <h2
              id="comparison-heading"
              className="font-display text-base font-semibold text-[#111827]"
            >
              Local FolioPDF vs. Cloud PDF Sites
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-[#6B7280]">
                    <th className="py-2 pr-3 font-medium">Difference</th>
                    <th className="py-2 pr-3 font-semibold text-[#111827]">FolioPDF</th>
                    <th className="py-2 font-medium">Cloud Tools</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {spec.comparisonRows.map((row) => (
                    <tr key={row.label}>
                      <td className="py-2.5 pr-3 text-[#4B5563] font-medium align-top">
                        {row.label}
                      </td>
                      <td className="py-2.5 pr-3 text-[#111827] font-medium align-top">
                        <span className="inline-flex items-start gap-1">
                          <Check
                            className="w-3.5 h-3.5 text-[#15803D] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{row.folio}</span>
                        </span>
                      </td>
                      <td className="py-2.5 text-[#6B7280] align-top">{row.cloud}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Technical Deep Dive — Genuine engineering depth below the fold */}
        <article
          aria-labelledby="technical-guide-heading"
          className="bg-white border border-[#DCE0E6] rounded-xl p-6 sm:p-8 shadow-xs space-y-6"
        >
          <header className="border-b border-[#E5E7EB] pb-4 space-y-1">
            <h2
              id="technical-guide-heading"
              className="font-display text-lg font-semibold text-[#111827]"
            >
              {deepGuide.technicalHeading}
            </h2>
            <p className="text-xs text-[#6B7280]">
              How FolioPDF handles {spec.navLabel.toLowerCase()} locally inside browser memory — verifiable in DevTools.
            </p>
          </header>

          <div className="space-y-5">
            {deepGuide.technicalSections.map((sec) => (
              <section key={sec.heading} className="space-y-1.5">
                <h3 className="font-display text-sm font-semibold text-[#111827]">
                  {sec.heading}
                </h3>
                <p className="text-[13px] text-[#374151] leading-relaxed">{sec.body}</p>
              </section>
            ))}
          </div>
        </article>

        {/* Real-World Use Cases + Keyboard Shortcuts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <section
            aria-labelledby="use-cases-heading"
            className="lg:col-span-2 bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-6 space-y-4"
          >
            <h2
              id="use-cases-heading"
              className="font-display text-base font-semibold text-[#111827]"
            >
              Common real-world workflows
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
              {deepGuide.useCases.map((uc) => (
                <div
                  key={uc.title}
                  className="pt-3 border-t border-[#E5E7EB] space-y-1"
                >
                  <h3 className="text-[13px] font-semibold text-[#111827]">{uc.title}</h3>
                  <p className="text-xs text-[#4B5563] leading-relaxed">{uc.detail}</p>
                </div>
              ))}
            </div>
          </section>

          <section
            aria-labelledby="shortcuts-heading"
            className="bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-6 shadow-xs space-y-4"
          >
            <h2
              id="shortcuts-heading"
              className="font-display text-base font-semibold text-[#111827]"
            >
              Keyboard shortcuts
            </h2>
            <dl className="divide-y divide-[#F1F5F9]">
              {deepGuide.shortcuts.map((sc) => (
                <div
                  key={sc.keys}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <dt className="text-xs text-[#4B5563]">{sc.action}</dt>
                  <dd className="shrink-0 font-mono text-[11px] font-medium text-[#111827] bg-[#F3F4F6] border border-[#DCE0E6] rounded px-2 py-0.5">
                    {sc.keys}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        {/* Practical Troubleshooting Guide */}
        <section
          aria-labelledby="troubleshooting-heading"
          className="bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-6 shadow-xs space-y-4"
        >
          <h2
            id="troubleshooting-heading"
            className="font-display text-base font-semibold text-[#111827]"
          >
            Troubleshooting common PDF issues
          </h2>
          <div className="divide-y divide-[#E5E7EB]">
            {deepGuide.troubleshooting.map((item) => (
              <div key={item.problem} className="py-3.5 first:pt-1 last:pb-0 space-y-1">
                <h3 className="text-[13px] font-semibold text-[#111827]">{item.problem}</h3>
                <p className="text-xs text-[#4B5563] leading-relaxed">{item.solution}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Visible FAQ Section (100% Parity with FAQPage JSON-LD) */}
        <section
          aria-labelledby="faq-heading"
          className="bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-6 shadow-xs space-y-3"
        >
          <h2 id="faq-heading" className="font-display text-base font-semibold text-[#111827]">
            Frequently asked questions
          </h2>
          <div className="divide-y divide-[#E5E7EB]">
            {allFaqs.map((faq, idx) => (
              <details key={faq.question} open={idx === 0} className="group py-3 first:pt-1 last:pb-0">
                <summary className="flex items-center justify-between gap-3 cursor-pointer list-none text-[13px] font-semibold text-[#111827] hover:text-[#1D4ED8]">
                  <span>{faq.question}</span>
                  <ChevronDown
                    className="w-4 h-4 text-[#6B7280] shrink-0 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="mt-2 text-xs text-[#4B5563] leading-relaxed pr-6">{faq.answer}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Related Local PDF Tools (Crawlable internal links) */}
        <section aria-labelledby="related-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="related-heading"
              className="font-display text-base font-semibold text-[#111827]"
            >
              Related local PDF tools
            </h2>
            <a
              href={SITE_ROUTE_PATHS.tools}
              onClick={(e) => handleSpaLinkClick(e, 'tools', onNavigate)}
              className="text-xs font-medium text-[#1D4ED8] hover:underline inline-flex items-center gap-1"
            >
              <span>All tools</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {spec.relatedSlugs.map((slug: ToolLandingSlug) => {
              const related = TOOL_LANDING_BY_SLUG[slug];
              return (
                <a
                  key={slug}
                  href={related.path}
                  onClick={(e) => handleSpaLinkClick(e, slug, onNavigate)}
                  className="bg-white border border-[#DCE0E6] hover:border-[#93C5FD] rounded-xl p-4 shadow-xs transition-colors flex flex-col justify-between gap-2 group"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-semibold text-[#111827] group-hover:text-[#1D4ED8]">
                        {related.navLabel}
                      </span>
                      <ArrowRight
                        className="w-3.5 h-3.5 text-[#6B7280] group-hover:text-[#1D4ED8] shrink-0"
                        aria-hidden="true"
                      />
                    </div>
                    <p className="text-xs text-[#4B5563] line-clamp-2 leading-relaxed">
                      {related.description}
                    </p>
                  </div>
                </a>
              );
            })}
          </div>
        </section>

        {/* Crawlable Trust & Legal Footer */}
        <footer className="border-t border-[#DCE0E6] pt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B7280]">
          <span>© 2026 FolioPDF · 100% Local Processing</span>
          <nav aria-label="Legal and security links" className="flex flex-wrap items-center gap-4">
            <a
              href={SITE_ROUTE_PATHS.guides}
              onClick={(e) => handleSpaLinkClick(e, 'guides', onNavigate)}
              className="hover:text-[#111827] hover:underline"
            >
              Guides
            </a>
            <a
              href={SITE_ROUTE_PATHS.privacy}
              onClick={(e) => handleSpaLinkClick(e, 'privacy', onNavigate)}
              className="hover:text-[#111827] hover:underline"
            >
              Privacy Policy
            </a>
            <a
              href={SITE_ROUTE_PATHS.terms}
              onClick={(e) => handleSpaLinkClick(e, 'terms', onNavigate)}
              className="hover:text-[#111827] hover:underline"
            >
              Terms &amp; Conditions
            </a>
            <a
              href={SITE_ROUTE_PATHS.security}
              onClick={(e) => handleSpaLinkClick(e, 'security', onNavigate)}
              className="hover:text-[#111827] hover:underline"
            >
              Security
            </a>
          </nav>
        </footer>
      </div>
    </main>
  );
}
