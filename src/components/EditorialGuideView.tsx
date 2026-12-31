import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  FileCode2,
  Scale,
  ShieldCheck,
  GraduationCap,
} from 'lucide-react';
import {
  EDITORIAL_GUIDE_BY_SLUG,
  EDITORIAL_GUIDE_SPECS,
  type EditorialGuideCategory,
  type EditorialGuideSlug,
  type EditorialGuideSpec,
} from '../site/editorialGuides';
import { TOOL_LANDING_BY_SLUG, TOOL_LANDING_SPECS, type ToolLandingSlug } from '../site/seoCatalog';
import { SITE_ROUTE_PATHS, type NavigableSiteRoute } from '../site/siteRoutes';

interface EditorialGuideViewProps {
  guide?: EditorialGuideSpec;
  onNavigate: (route: NavigableSiteRoute) => void;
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

function getCategoryIcon(category: EditorialGuideCategory) {
  switch (category) {
    case 'Comparison':
      return Scale;
    case 'Buying & Safety Guide':
      return ShieldCheck;
    case 'Product Documentation':
      return BookOpen;
    case 'Student & Exam Playbook':
      return GraduationCap;
  }
}

export function EditorialGuideView({ guide, onNavigate }: EditorialGuideViewProps) {
  if (!guide) {
    return <GuidesHubView onNavigate={onNavigate} />;
  }

  const primaryTool = TOOL_LANDING_BY_SLUG[guide.primaryToolSlug];
  const CategoryIcon = getCategoryIcon(guide.category);

  return (
    <main
      data-testid={`editorial-guide-${guide.slug.replace(/\//g, '-')}`}
      aria-label={guide.navLabel}
      className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 sm:py-10"
      style={{ backgroundColor: 'var(--surface-canvas)' }}
    >
      <div className="max-w-4xl mx-auto space-y-8 pb-14">
        {/* Breadcrumb */}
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
            href={SITE_ROUTE_PATHS.guides}
            onClick={(e) => handleSpaLinkClick(e, 'guides', onNavigate)}
            className="hover:text-[#111827] hover:underline"
          >
            Guides
          </a>
          <span aria-hidden="true">/</span>
          <span className="text-[#111827] font-medium" aria-current="page">
            {guide.navLabel}
          </span>
        </nav>

        {/* Article Header */}
        <article className="space-y-8">
          <header className="space-y-3 max-w-3xl">
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#6B7280]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#C2410C]">
                <CategoryIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{guide.category}</span>
              </span>
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{guide.readTimeMinutes} min read</span>
              </span>
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <span>Updated {guide.updatedDate}</span>
            </div>

            <h1 className="font-display text-[28px] sm:text-[36px] leading-[1.16] font-bold tracking-tight text-[#111827]">
              {guide.h1}
            </h1>
            <p className="text-sm sm:text-[15px] text-[#4B5563] leading-relaxed">
              {guide.subtitle}
            </p>
          </header>

          {/* Quick Verdict Callout */}
          <section
            aria-labelledby="verdict-heading"
            className="bg-white border border-[#DCE0E6] border-l-4 border-l-[#EA580C] rounded-xl p-5 sm:p-6 shadow-xs space-y-3.5"
          >
            <h2
              id="verdict-heading"
              className="font-display text-base sm:text-lg font-semibold text-[#111827]"
            >
              {guide.verdictTitle}
            </h2>
            <p className="text-sm text-[#374151] leading-relaxed">
              {guide.verdictSummary}
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <a
                href={primaryTool.path}
                onClick={(e) => handleSpaLinkClick(e, guide.primaryToolSlug, onNavigate)}
                className="studio-btn-primary h-9 px-4 rounded-md inline-flex items-center gap-2 text-xs font-semibold"
              >
                <span>{guide.primaryCtaLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
              <a
                href={SITE_ROUTE_PATHS.editor}
                onClick={(e) => handleSpaLinkClick(e, 'editor', onNavigate)}
                className="studio-btn h-9 px-3.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium"
              >
                <span>Open Blank or Local File</span>
              </a>
            </div>
          </section>

          {/* Optional Comparison Matrix */}
          {guide.comparisonTable && (
            <section
              aria-labelledby="comparison-table-heading"
              className="bg-white border border-[#DCE0E6] rounded-xl shadow-xs overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-[#E5E7EB]">
                <h2
                  id="comparison-table-heading"
                  className="font-display text-base font-semibold text-[#111827]"
                >
                  {guide.comparisonTable.caption}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E5E7EB]">
                      <th
                        scope="col"
                        className="py-3 px-4 font-semibold text-[#111827] min-w-[170px]"
                      >
                        Capability
                      </th>
                      {guide.comparisonTable.columns.map((col) => (
                        <th
                          key={col.name}
                          scope="col"
                          className={`py-3 px-4 font-semibold min-w-[165px] ${
                            col.highlight
                              ? 'bg-[#FFF7ED] text-[#C2410C] border-x border-[#FED7AA]'
                              : 'text-[#374151]'
                          }`}
                        >
                          {col.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {guide.comparisonTable.rows.map((row) => (
                      <tr key={row.feature} className="align-top">
                        <th
                          scope="row"
                          className="py-3 px-4 font-medium text-[#111827] bg-white"
                        >
                          {row.feature}
                        </th>
                        {row.values.map((val, idx) => {
                          const isHighlighted = guide.comparisonTable?.columns[idx]?.highlight;
                          return (
                            <td
                              key={`${row.feature}-${idx}`}
                              className={`py-3 px-4 leading-relaxed ${
                                isHighlighted
                                  ? 'bg-[#FFFBF5] text-[#111827] font-medium border-x border-[#FED7AA]/70'
                                  : 'text-[#4B5563]'
                              }`}
                            >
                              {val}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Deep Editorial Sections */}
          <div className="bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-8 shadow-xs space-y-7">
            {guide.sections.map((section) => (
              <section key={section.heading} className="space-y-3">
                <h2 className="font-display text-lg sm:text-[20px] font-semibold tracking-tight text-[#111827]">
                  {section.heading}
                </h2>
                {section.paragraphs.map((paragraph, pIdx) => (
                  <p
                    key={pIdx}
                    className="text-sm sm:text-[15px] text-[#374151] leading-[1.72]"
                  >
                    {paragraph}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul className="space-y-2.5 pt-1">
                    {section.bullets.map((bullet, bIdx) => (
                      <li
                        key={bIdx}
                        className="flex items-start gap-2.5 text-sm text-[#374151] leading-relaxed"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-2 w-1.5 h-1.5 rounded-full bg-[#EA580C] shrink-0"
                        />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          {/* Optional Actionable Checklist */}
          {guide.checklist && (
            <section
              aria-labelledby="checklist-heading"
              className="bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-6 shadow-xs space-y-3.5"
            >
              <h2
                id="checklist-heading"
                className="font-display text-base font-semibold text-[#111827]"
              >
                {guide.checklist.heading}
              </h2>
              <ul className="space-y-2.5">
                {guide.checklist.items.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 text-sm text-[#374151] leading-relaxed"
                  >
                    <Check
                      className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Visible FAQ Section (100% Parity with FAQPage JSON-LD) */}
          <section
            aria-labelledby="guide-faq-heading"
            className="bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-6 shadow-xs space-y-3"
          >
            <h2
              id="guide-faq-heading"
              className="font-display text-base font-semibold text-[#111827]"
            >
              Frequently asked questions
            </h2>
            <div className="divide-y divide-[#E5E7EB]">
              {guide.faqs.map((faq, idx) => (
                <details
                  key={faq.question}
                  open={idx === 0}
                  className="group py-3 first:pt-1 last:pb-0"
                >
                  <summary className="flex items-center justify-between gap-3 cursor-pointer list-none text-[13px] sm:text-sm font-semibold text-[#111827] hover:text-[#C2410C]">
                    <span>{faq.question}</span>
                    <ChevronDown
                      className="w-4 h-4 text-[#6B7280] shrink-0 transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="mt-2 text-xs sm:text-[13px] text-[#4B5563] leading-relaxed pr-6">
                    {faq.answer}
                  </p>
                </details>
              ))}
            </div>
          </section>
        </article>

        {/* Related Guides */}
        <section aria-labelledby="related-guides-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="related-guides-heading"
              className="font-display text-base font-semibold text-[#111827]"
            >
              More guides &amp; comparisons
            </h2>
            <a
              href={SITE_ROUTE_PATHS.guides}
              onClick={(e) => handleSpaLinkClick(e, 'guides', onNavigate)}
              className="text-xs font-medium text-[#C2410C] hover:underline inline-flex items-center gap-1"
            >
              <span>All guides</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {guide.relatedGuideSlugs.map((slug: EditorialGuideSlug) => {
              const rel = EDITORIAL_GUIDE_BY_SLUG[slug];
              return (
                <a
                  key={slug}
                  href={rel.path}
                  onClick={(e) => handleSpaLinkClick(e, slug, onNavigate)}
                  className="bg-white border border-[#DCE0E6] hover:border-[#FDBA74] rounded-xl p-4 shadow-xs transition-colors flex flex-col justify-between gap-2 group"
                >
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-medium text-[#C2410C]">
                      {rel.category}
                    </span>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-display text-sm font-semibold text-[#111827] group-hover:text-[#C2410C] leading-snug">
                        {rel.navLabel}
                      </span>
                      <ArrowRight
                        className="w-3.5 h-3.5 text-[#6B7280] group-hover:text-[#C2410C] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                </a>
              );
            })}
          </div>
        </section>

        {/* Related Local PDF Tools */}
        <section aria-labelledby="guide-related-tools-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="guide-related-tools-heading"
              className="font-display text-base font-semibold text-[#111827]"
            >
              Try these zero-upload PDF tools
            </h2>
            <a
              href={SITE_ROUTE_PATHS.tools}
              onClick={(e) => handleSpaLinkClick(e, 'tools', onNavigate)}
              className="text-xs font-medium text-[#C2410C] hover:underline inline-flex items-center gap-1"
            >
              <span>All tools</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {guide.relatedToolSlugs.map((slug: ToolLandingSlug) => {
              const rel = TOOL_LANDING_BY_SLUG[slug];
              return (
                <a
                  key={slug}
                  href={rel.path}
                  onClick={(e) => handleSpaLinkClick(e, slug, onNavigate)}
                  className="bg-white border border-[#DCE0E6] hover:border-[#FDBA74] rounded-lg px-3.5 py-3 flex items-center justify-between gap-2 text-xs font-medium text-[#111827] group transition-colors"
                >
                  <span className="truncate group-hover:text-[#C2410C]">{rel.navLabel}</span>
                  <ArrowRight
                    className="w-3.5 h-3.5 text-[#9CA3AF] group-hover:text-[#C2410C] shrink-0"
                    aria-hidden="true"
                  />
                </a>
              );
            })}
          </div>
        </section>

        <GuidesFooter onNavigate={onNavigate} />
      </div>
    </main>
  );
}

function GuidesHubView({
  onNavigate,
}: {
  onNavigate: (route: NavigableSiteRoute) => void;
}) {
  return (
    <main
      data-testid="editorial-guides-hub"
      aria-label="FolioPDF Guides and Comparisons"
      className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 sm:py-10"
      style={{ backgroundColor: 'var(--surface-canvas)' }}
    >
      <div className="max-w-5xl mx-auto space-y-8 pb-14">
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
          <span className="text-[#111827] font-medium" aria-current="page">
            Guides &amp; Comparisons
          </span>
        </nav>

        <header className="space-y-2.5 max-w-3xl pb-5 border-b border-[#D5D9E0]">
          <h1 className="font-display text-[28px] sm:text-[36px] leading-[1.15] font-bold tracking-tight text-[#111827]">
            PDF Guides, Honest Comparisons &amp; Documentation
          </h1>
          <p className="text-sm sm:text-[15px] text-[#4B5563] leading-relaxed">
            Straightforward comparisons, privacy verification steps, permanent redaction docs, and
            student PDF playbooks—written to answer real questions honestly without fluff.
          </p>
        </header>

        {/* All 5 Editorial Guides & Comparisons */}
        <section aria-labelledby="all-guides-heading" className="space-y-4">
          <h2
            id="all-guides-heading"
            className="font-display text-base font-semibold text-[#111827]"
          >
            Featured Guides &amp; Comparisons
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {EDITORIAL_GUIDE_SPECS.map((item, idx) => {
              const Icon = getCategoryIcon(item.category);
              const isFeatured = idx === 0;
              return (
                <a
                  key={item.slug}
                  href={item.path}
                  onClick={(e) => handleSpaLinkClick(e, item.slug, onNavigate)}
                  className={`bg-white border border-[#DCE0E6] hover:border-[#FDBA74] rounded-xl p-5 sm:p-6 shadow-xs transition-colors flex flex-col justify-between gap-4 group ${
                    isFeatured ? 'md:col-span-2 border-l-4 border-l-[#EA580C]' : ''
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#C2410C]">
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{item.category}</span>
                      </span>
                      <span className="text-[#6B7280] tabular-nums">
                        {item.readTimeMinutes} min read
                      </span>
                    </div>
                    <h3 className="font-display text-base sm:text-lg font-semibold text-[#111827] group-hover:text-[#C2410C] leading-snug">
                      {item.h1}
                    </h3>
                    <p className="text-xs sm:text-[13px] text-[#4B5563] leading-relaxed">
                      {item.verdictSummary}
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C2410C]">
                    <span>Read guide</span>
                    <ArrowRight
                      className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </div>
                </a>
              );
            })}
          </div>
        </section>

        {/* Direct Tool Workflows */}
        <section
          aria-labelledby="guides-tools-heading"
          className="bg-white border border-[#DCE0E6] rounded-xl p-5 sm:p-6 shadow-xs space-y-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2
                id="guides-tools-heading"
                className="font-display text-sm font-semibold text-[#111827]"
              >
                Zero-Upload PDF &amp; Screenshot Tools
              </h2>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Jump straight into any local workflow—no account, no watermark, no server upload.
              </p>
            </div>
            <a
              href={SITE_ROUTE_PATHS.tools}
              onClick={(e) => handleSpaLinkClick(e, 'tools', onNavigate)}
              className="text-xs font-medium text-[#C2410C] hover:underline shrink-0"
            >
              Open Tools Hub
            </a>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {TOOL_LANDING_SPECS.map((spec) => (
              <a
                key={spec.slug}
                href={spec.path}
                onClick={(e) => handleSpaLinkClick(e, spec.slug, onNavigate)}
                className="group rounded-lg bg-[#F8FAFC] hover:bg-[#FFF7ED] border border-[#E5E7EB] hover:border-[#FDBA74] px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-[#1F2937]"
              >
                <span className="truncate group-hover:text-[#C2410C]">{spec.navLabel}</span>
                <ArrowRight
                  className="w-3.5 h-3.5 text-[#9CA3AF] group-hover:text-[#C2410C] shrink-0"
                  aria-hidden="true"
                />
              </a>
            ))}
          </div>
        </section>

        {/* Plain-Text AI / LLM Crawler Reference */}
        <section
          aria-labelledby="llms-reference-heading"
          className="bg-white border border-[#DCE0E6] rounded-xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3 min-w-0">
            <FileCode2 className="w-5 h-5 text-[#4B5563] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h2
                id="llms-reference-heading"
                className="font-display text-sm font-semibold text-[#111827]"
              >
                Machine-Readable Documentation (<code className="font-mono text-xs">/llms.txt</code>)
              </h2>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                Structured plain-text index and full Markdown documentation for AI search assistants,
                developer tools, and automated readers.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/llms.txt"
              className="studio-btn h-8 px-3 rounded-md inline-flex items-center text-xs font-mono font-medium"
            >
              /llms.txt
            </a>
            <a
              href="/llms-full.txt"
              className="studio-btn h-8 px-3 rounded-md inline-flex items-center text-xs font-mono font-medium"
            >
              /llms-full.txt
            </a>
          </div>
        </section>

        <GuidesFooter onNavigate={onNavigate} />
      </div>
    </main>
  );
}

function GuidesFooter({
  onNavigate,
}: {
  onNavigate: (route: NavigableSiteRoute) => void;
}) {
  return (
    <footer className="border-t border-[#DCE0E6] pt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B7280]">
      <span>© 2026 FolioPDF · 100% Local Processing</span>
      <nav aria-label="Footer links" className="flex flex-wrap items-center gap-4">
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
        <a href="/llms.txt" className="font-mono hover:text-[#111827] hover:underline">
          llms.txt
        </a>
      </nav>
    </footer>
  );
}
