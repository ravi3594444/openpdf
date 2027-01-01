import {
  TOOL_LANDING_BY_SLUG,
  TOOL_LANDING_SPECS,
  buildAbsoluteUrl,
  buildStructuredDataJsonLd,
  getNormalizedSiteOrigin,
  getToolAllFaqs,
  isToolLandingSlug,
} from './seoCatalog';
import { TOOL_DEEP_GUIDES } from './toolDeepGuides';
import {
  EDITORIAL_GUIDE_BY_SLUG,
  EDITORIAL_GUIDE_SPECS,
  isEditorialGuideSlug,
} from './editorialGuides';
import {
  ALL_INDEXABLE_ROUTES,
  type SiteRoute,
  getSiteRouteMeta,
} from './siteRoutes';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeJsonForScript(json: string): string {
  return json.replace(/</g, '\\u003c');
}

function replaceMetaTag(
  html: string,
  attr: 'name' | 'property',
  key: string,
  content: string
): string {
  const escaped = escapeHtml(content);
  const pattern = new RegExp(
    `<meta\\s+[^>]*${attr}=["']${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`,
    'i'
  );
  const tag = `<meta ${attr}="${key}" content="${escaped}" />`;
  if (pattern.test(html)) {
    return html.replace(pattern, tag);
  }
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

function upsertLinkRel(html: string, rel: string, href: string): string {
  const escaped = escapeHtml(href);
  const pattern = new RegExp(`<link\\s+[^>]*rel=["']${rel}["'][^>]*>`, 'i');
  const tag = `<link rel="${rel}" href="${escaped}" />`;
  if (pattern.test(html)) {
    return html.replace(pattern, tag);
  }
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

function buildStaticSemanticFallbackHtml(route: SiteRoute): string {
  const meta = getSiteRouteMeta(route);
  const navLinks = TOOL_LANDING_SPECS.map(
    (s) => `<li><a href="${s.path}">${escapeHtml(s.navLabel)}</a></li>`
  ).join('');
  const guideLinks = EDITORIAL_GUIDE_SPECS.map(
    (g) => `<li><a href="${g.path}">${escapeHtml(g.navLabel)}</a> — ${escapeHtml(g.description)}</li>`
  ).join('');

  if (route === 'guides') {
    return `<main data-prerendered="guides" style="max-width:860px;margin:32px auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#111827;background:#fff;border:1px solid #dce0e6;border-radius:12px;">
      <nav aria-label="Breadcrumb"><a href="/">FolioPDF Editor</a> / <span>Guides &amp; Comparisons</span></nav>
      <h1>FolioPDF Guides, Comparisons &amp; Documentation</h1>
      <p>${escapeHtml(meta.description)}</p>
      <section><h2>Featured Guides &amp; Playbooks</h2><ul>${guideLinks}</ul></section>
      <section><h2>Local PDF Tools</h2><ul>${navLinks}</ul></section>
      <section><h2>AI Crawler Documentation</h2><p>Read <a href="/llms.txt">/llms.txt</a> or <a href="/llms-full.txt">/llms-full.txt</a> for structured plain-text documentation.</p></section>
      <footer><a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms</a> · <a href="/security">Security</a> · <a href="/llms.txt">llms.txt</a></footer>
    </main>`;
  }

  if (isEditorialGuideSlug(route)) {
    const guide = EDITORIAL_GUIDE_BY_SLUG[route];
    const primaryTool = TOOL_LANDING_BY_SLUG[guide.primaryToolSlug];

    const tableHtml = guide.comparisonTable
      ? `<section><h2>${escapeHtml(guide.comparisonTable.caption)}</h2><table><thead><tr><th>Feature</th>${guide.comparisonTable.columns
          .map((col) => `<th>${escapeHtml(col.name)}</th>`)
          .join('')}</tr></thead><tbody>${guide.comparisonTable.rows
          .map(
            (row) =>
              `<tr><td>${escapeHtml(row.feature)}</td>${row.values
                .map((v) => `<td>${escapeHtml(v)}</td>`)
                .join('')}</tr>`
          )
          .join('')}</tbody></table></section>`
      : '';

    const sectionsHtml = guide.sections
      .map((sec) => {
        const paras = sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
        const bullets = sec.bullets
          ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
          : '';
        return `<section><h2>${escapeHtml(sec.heading)}</h2>${paras}${bullets}</section>`;
      })
      .join('');

    const checklistHtml = guide.checklist
      ? `<section><h2>${escapeHtml(guide.checklist.heading)}</h2><ul>${guide.checklist.items
          .map((item) => `<li>${escapeHtml(item)}</li>`)
          .join('')}</ul></section>`
      : '';

    const faqHtml = guide.faqs
      .map(
        (f) =>
          `<details open><summary>${escapeHtml(f.question)}</summary><p>${escapeHtml(f.answer)}</p></details>`
      )
      .join('');

    const relatedToolsHtml = guide.relatedToolSlugs
      .map((slug) => {
        const rel = TOOL_LANDING_BY_SLUG[slug];
        return `<li><a href="${rel.path}">${escapeHtml(rel.navLabel)}</a></li>`;
      })
      .join('');

    const relatedGuidesHtml = guide.relatedGuideSlugs
      .map((slug) => {
        const rel = EDITORIAL_GUIDE_BY_SLUG[slug];
        return `<li><a href="${rel.path}">${escapeHtml(rel.navLabel)}</a></li>`;
      })
      .join('');

    return `<main data-prerendered="${escapeHtml(route)}" style="max-width:860px;margin:32px auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#111827;background:#fff;border:1px solid #dce0e6;border-radius:12px;">
      <nav aria-label="Breadcrumb"><a href="/">FolioPDF Editor</a> / <a href="/guides">Guides</a> / <span>${escapeHtml(guide.navLabel)}</span></nav>
      <article>
        <p>${escapeHtml(guide.category)} · Updated ${escapeHtml(guide.updatedDate)}</p>
        <h1>${escapeHtml(guide.h1)}</h1>
        <p>${escapeHtml(guide.subtitle)}</p>
        <section><h2>${escapeHtml(guide.verdictTitle)}</h2><p>${escapeHtml(guide.verdictSummary)}</p><p><a href="${primaryTool.path}">${escapeHtml(guide.primaryCtaLabel)}</a></p></section>
        ${tableHtml}
        ${sectionsHtml}
        ${checklistHtml}
        <section><h2>Frequently asked questions</h2>${faqHtml}</section>
      </article>
      <nav aria-label="Related guides"><h2>Related Guides</h2><ul>${relatedGuidesHtml}</ul></nav>
      <nav aria-label="Related PDF tools"><h2>Related Local PDF Tools</h2><ul>${relatedToolsHtml}</ul></nav>
      <footer><a href="/guides">All Guides</a> · <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms</a> · <a href="/security">Security</a> · <a href="/llms.txt">llms.txt</a></footer>
    </main>`;
  }

  if (isToolLandingSlug(route)) {
    const spec = TOOL_LANDING_BY_SLUG[route];
    const deepGuide = TOOL_DEEP_GUIDES[route];
    const allFaqs = getToolAllFaqs(spec);

    const highlightsHtml = spec.highlights
      .map(
        (h) =>
          `<li><h3>${escapeHtml(h.title)}</h3><p>${escapeHtml(h.detail)}</p></li>`
      )
      .join('');
    const stepsHtml = spec.steps
      .map(
        (step) =>
          `<li><strong>${escapeHtml(step.title)}</strong>: ${escapeHtml(step.detail)}</li>`
      )
      .join('');
    const comparisonHtml = spec.comparisonRows
      .map(
        (row) =>
          `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(row.folio)}</td><td>${escapeHtml(row.cloud)}</td></tr>`
      )
      .join('');
    const technicalHtml = deepGuide.technicalSections
      .map(
        (sec) =>
          `<section><h3>${escapeHtml(sec.heading)}</h3><p>${escapeHtml(sec.body)}</p></section>`
      )
      .join('');
    const useCasesHtml = deepGuide.useCases
      .map(
        (uc) =>
          `<li><h3>${escapeHtml(uc.title)}</h3><p>${escapeHtml(uc.detail)}</p></li>`
      )
      .join('');
    const troubleshootingHtml = deepGuide.troubleshooting
      .map(
        (item) =>
          `<li><h3>${escapeHtml(item.problem)}</h3><p>${escapeHtml(item.solution)}</p></li>`
      )
      .join('');
    const shortcutsHtml = deepGuide.shortcuts
      .map(
        (sc) =>
          `<li><kbd>${escapeHtml(sc.keys)}</kbd> — ${escapeHtml(sc.action)}</li>`
      )
      .join('');
    const faqHtml = allFaqs
      .map(
        (f) =>
          `<details open><summary>${escapeHtml(f.question)}</summary><p>${escapeHtml(f.answer)}</p></details>`
      )
      .join('');
    const relatedHtml = spec.relatedSlugs
      .map((slug) => {
        const rel = TOOL_LANDING_BY_SLUG[slug];
        return `<li><a href="${rel.path}">${escapeHtml(rel.navLabel)}</a></li>`;
      })
      .join('');

    return `<main data-prerendered="${escapeHtml(route)}" style="max-width:860px;margin:32px auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#111827;background:#fff;border:1px solid #dce0e6;border-radius:12px;">
      <nav aria-label="Breadcrumb"><a href="/">FolioPDF Editor</a> / <a href="/tools">Tools</a> / <span>${escapeHtml(spec.navLabel)}</span></nav>
      <h1>${escapeHtml(spec.h1)}</h1>
      <p>${escapeHtml(spec.subtitle)}</p>
      <p><a href="/">Open FolioPDF Editor</a></p>
      <section><h2>Built for precision and privacy</h2><ul>${highlightsHtml}</ul></section>
      <section><h2>How it works in 3 steps</h2><ol>${stepsHtml}</ol></section>
      <section><h2>Local FolioPDF vs. Cloud PDF Sites</h2><table><thead><tr><th>Difference</th><th>FolioPDF</th><th>Cloud Tools</th></tr></thead><tbody>${comparisonHtml}</tbody></table></section>
      <article><h2>${escapeHtml(deepGuide.technicalHeading)}</h2>${technicalHtml}</article>
      <section><h2>Common real-world workflows</h2><ul>${useCasesHtml}</ul></section>
      <section><h2>Keyboard shortcuts</h2><ul>${shortcutsHtml}</ul></section>
      <section><h2>Troubleshooting common PDF issues</h2><ul>${troubleshootingHtml}</ul></section>
      <section><h2>Frequently asked questions</h2>${faqHtml}</section>
      <nav aria-label="Related PDF tools"><h2>Related Local PDF Tools</h2><ul>${relatedHtml}</ul></nav>
      <footer><a href="/guides">Guides</a> · <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms</a> · <a href="/security">Security</a></footer>
    </main>`;
  }

  if (route === 'not-found') {
    return `<main data-prerendered="not-found" style="max-width:640px;margin:48px auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#111827;background:#fff;border:1px solid #dce0e6;border-radius:12px;">
      <h1>Page Not Found (404)</h1>
      <p>The address you opened does not exist on FolioPDF.</p>
      <p><a href="/">Return to FolioPDF Editor</a> · <a href="/tools">Browse Local PDF Tools</a> · <a href="/guides">Read Guides</a></p>
    </main>`;
  }

  if (route === 'editor') {
    return `<div data-prerendered="editor" style="min-height:100vh;display:flex;flex-direction:column;background:#E6E8EC;font-family:'Plus Jakarta Sans',system-ui,-apple-system,sans-serif;color:#111827;">
      <header style="height:50px;background:#FFFFFF;border-bottom:1px solid #DCE0E6;padding:0 16px;display:flex;align-items:center;justify-content:space-between;">
        <div style="display:flex;align-items:center;gap:12px;">
          <strong style="font-size:16px;letter-spacing:-0.02em;color:#111827;">FolioPDF</strong>
          <nav aria-label="Primary navigation" style="display:flex;align-items:center;gap:14px;font-size:12px;color:#4B5563;">
            <a href="/" style="color:#111827;font-weight:600;text-decoration:none;">Editor</a>
            <a href="/tools" style="color:#4B5563;text-decoration:none;">Tools</a>
            <a href="/guides" style="color:#4B5563;text-decoration:none;">Guides</a>
          </nav>
        </div>
        <span style="display:inline-flex;align-items:center;height:32px;padding:0 12px;border-radius:6px;background:#FE6502;color:#FFFFFF;font-size:12px;font-weight:600;">Open</span>
      </header>
      <main style="flex:1;display:flex;align-items:center;justify-content:center;padding:32px 16px;">
        <div style="max-width:576px;width:100%;background:#FFFFFF;border:2px dashed #CBD5E1;border-radius:16px;padding:40px 28px;text-align:center;">
          <h1 style="margin:0 0 8px;font-size:24px;line-height:1.2;font-weight:700;letter-spacing:-0.02em;color:#111827;">Edit PDFs, Forms &amp; Screenshots Locally</h1>
          <p style="margin:0 auto 20px;max-width:440px;font-size:14px;line-height:1.6;color:#4B5563;">Drop a PDF, Word (.docx), Excel (.xlsx), or screenshot here — or paste an image with Ctrl+V. Every file stays 100% in browser RAM with zero uploads and no watermarks.</p>
          <p style="margin:0 0 18px;font-size:11px;color:#6B7280;">Supports PDF, DOCX, XLSX, CSV, Markdown, HTML, TXT, PNG, JPG &amp; WebP · Up to 150 MB locally</p>
          <nav aria-label="Tools, guides, and trust pages" style="padding-top:16px;border-top:1px solid #E5E7EB;display:flex;flex-wrap:wrap;justify-content:center;gap:12px;font-size:12px;color:#6B7280;">
            <a href="/tools" style="color:#6B7280;text-decoration:none;">Tools</a>
            <a href="/guides" style="color:#6B7280;text-decoration:none;">Guides &amp; Comparisons</a>
            <a href="/security" style="color:#6B7280;text-decoration:none;">Security</a>
            <a href="/privacy" style="color:#6B7280;text-decoration:none;">Privacy</a>
            <a href="/terms" style="color:#6B7280;text-decoration:none;">Terms</a>
          </nav>
        </div>
      </main>
    </div>`;
  }

  return `<main data-prerendered="${escapeHtml(route)}" style="max-width:860px;margin:32px auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#111827;background:#fff;border:1px solid #dce0e6;border-radius:12px;">
    <h1>${escapeHtml(meta.title)}</h1>
    <p>${escapeHtml(meta.description)}</p>
    <nav aria-label="FolioPDF routes"><ul><li><a href="/">PDF &amp; Screenshot Editor</a></li><li><a href="/tools">Local PDF Tools</a></li><li><a href="/guides">Guides &amp; Comparisons</a></li>${navLinks}<li><a href="/privacy">Privacy Policy</a></li><li><a href="/terms">Terms &amp; Conditions</a></li><li><a href="/security">Security</a></li></ul></nav>
  </main>`;
}

/**
 * Transforms the built Vite index.html template into a route-specific static HTML document
 * for Wave-1 search crawling, rich social previews, and immediate semantic discovery before JS hydration.
 */
export function renderPrerenderedRouteHtml(params: {
  templateHtml: string;
  route: SiteRoute;
  origin?: string;
}): string {
  const { templateHtml, route, origin } = params;
  const meta = getSiteRouteMeta(route);
  const normalizedOrigin = getNormalizedSiteOrigin(origin);
  const canonicalUrl = buildAbsoluteUrl(meta.path, normalizedOrigin);
  const ogImageUrl = buildAbsoluteUrl('/og-card.jpg', normalizedOrigin);
  const robots = route === 'not-found' ? 'noindex, nofollow' : 'index, follow';

  let html = templateHtml.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(meta.title)}</title>`
  );

  html = replaceMetaTag(html, 'name', 'description', meta.description);
  html = replaceMetaTag(html, 'name', 'robots', robots);
  html = replaceMetaTag(html, 'property', 'og:title', meta.title);
  html = replaceMetaTag(html, 'property', 'og:description', meta.description);
  html = replaceMetaTag(html, 'property', 'og:image', ogImageUrl);
  if (isEditorialGuideSlug(route)) {
    html = replaceMetaTag(html, 'property', 'og:type', 'article');
  }
  html = replaceMetaTag(html, 'name', 'twitter:title', meta.title);
  html = replaceMetaTag(html, 'name', 'twitter:description', meta.description);
  html = replaceMetaTag(html, 'name', 'twitter:image', ogImageUrl);

  if (route !== 'not-found') {
    if (normalizedOrigin) {
      html = replaceMetaTag(html, 'property', 'og:url', canonicalUrl);
      html = upsertLinkRel(html, 'canonical', canonicalUrl);
    }
    const llmsHref = buildAbsoluteUrl('/llms.txt', normalizedOrigin);
    const llmsLinkTag = `<link rel="alternate" type="text/plain" title="LLMs.txt" href="${escapeHtml(llmsHref)}" />`;
    if (!/rel=["']alternate["'][^>]*llms\.txt/i.test(html)) {
      html = html.replace('</head>', `    ${llmsLinkTag}\n  </head>`);
    }

    const jsonLd = buildStructuredDataJsonLd({
      routePath: meta.path,
      title: meta.title,
      description: meta.description,
      origin: normalizedOrigin,
      toolSpec: isToolLandingSlug(route) ? TOOL_LANDING_BY_SLUG[route] : undefined,
      guideSpec: isEditorialGuideSlug(route) ? EDITORIAL_GUIDE_BY_SLUG[route] : undefined,
    });
    const scriptTag = `<script id="foliopdf-jsonld" type="application/ld+json">${escapeJsonForScript(JSON.stringify(jsonLd))}</script>`;
    if (/<script\s+[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i.test(html)) {
      html = html.replace(
        /<script\s+[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i,
        scriptTag
      );
    } else {
      html = html.replace('</head>', `    ${scriptTag}\n  </head>`);
    }
  } else {
    html = html.replace(
      /<script\s+[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i,
      ''
    );
  }

  const fallbackMarkup = buildStaticSemanticFallbackHtml(route);
  html = html.replace(/<div id="root"><\/div>/i, `<div id="root">${fallbackMarkup}</div>`);

  return html;
}

export function buildSitemapXml(params?: { origin?: string; lastmod?: string }): string {
  const origin = getNormalizedSiteOrigin(params?.origin);
  const lastmod = params?.lastmod || new Date().toISOString().slice(0, 10);

  const entries = ALL_INDEXABLE_ROUTES.map((route) => {
    const meta = getSiteRouteMeta(route);
    const loc = buildAbsoluteUrl(meta.path, origin);
    const priority =
      route === 'editor'
        ? '1.0'
        : route === 'tools'
          ? '0.9'
          : route === 'guides'
            ? '0.85'
            : isToolLandingSlug(route)
              ? TOOL_LANDING_BY_SLUG[route].priority
              : isEditorialGuideSlug(route)
                ? EDITORIAL_GUIDE_BY_SLUG[route].priority
                : route === 'security'
                  ? '0.7'
                  : '0.6';
    const changefreq =
      route === 'editor' ||
      route === 'tools' ||
      route === 'guides' ||
      isToolLandingSlug(route) ||
      isEditorialGuideSlug(route)
        ? 'weekly'
        : 'monthly';

    return [
      '  <url>',
      `    <loc>${escapeHtml(loc)}</loc>`,
      `    <lastmod>${escapeHtml(lastmod)}</lastmod>`,
      `    <changefreq>${changefreq}</changefreq>`,
      `    <priority>${priority}</priority>`,
      '  </url>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');
}

export function buildRobotsTxt(origin?: string): string {
  const normalized = getNormalizedSiteOrigin(origin);
  const lines = ['User-agent: *', 'Allow: /', 'Disallow: /404'];
  if (normalized) {
    lines.push('', `Sitemap: ${normalized}/sitemap.xml`);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * Generates /llms.txt following the llms.txt specification so AI crawlers
 * (ChatGPT Search, Perplexity, Claude, Gemini) can discover FolioPDF's
 * architecture, tools, honest comparisons, and documentation cleanly.
 */
export function buildLlmsTxt(origin?: string): string {
  const u = (path: string) => buildAbsoluteUrl(path, origin);

  const lines: string[] = [
    '# FolioPDF',
    '',
    '> Free, zero-upload browser PDF & screenshot editor. Processes every document 100% locally in browser RAM using PDF.js, pdf-lib, QPDF WebAssembly, OxiPNG/MozJPEG WebAssembly, and optional on-device ONNX OCR—with no accounts, no watermarks, and no daily file limits.',
    '',
    '## Key Architectural Facts',
    '- **100% Local Processing**: PDF bytes and document passwords never leave the user’s browser tab. Editing, redaction, form filling, signing, unlocking, merging, splitting, and compression work offline after page load.',
    '- **True Permanent Redaction**: Redacted pages are pixel-burned at 2x resolution, removing the underlying PDF text layer, form widgets, annotations, bookmarks, cross-page link targets, and hidden metadata.',
    '- **Full AcroForm & Unicode Support**: Interactive text fields, checkboxes, dropdowns, and radio buttons stay editable on-page; non-WinAnsi characters (accents, Hindi/Devanagari, ₹, etc.) render cleanly without "?" corruption on export.',
    '- **Honest Positioning**: Best for everyday editing, private redaction, students, forms, and zero-upload workflows. For enterprise Bates numbering, CMYK PDF/X prepress, PDF/UA accessibility tag remediation, or smart-card AATL signatures, Adobe Acrobat Pro desktop remains the right tool.',
    '',
    '## Core App & Tool Pages',
    `- [FolioPDF Editor](${u('/')}): Interactive inline PDF & screenshot editor with click-anywhere typing, redaction, forms, signatures, and instant export.`,
    `- [Local PDF Tools Hub](${u('/tools')}): Merge, split, compress, unlock, password-protect (AES-256), and convert Word/Excel/Images locally.`,
    ...TOOL_LANDING_SPECS.map(
      (spec) => `- [${spec.navLabel}](${u(spec.path)}): ${spec.description}`
    ),
    '',
    '## Guides, Comparisons & Documentation',
    `- [Guides & Comparisons Hub](${u('/guides')}): All FolioPDF buying guides, honest tool comparisons, redaction docs, and student workflow playbooks.`,
    ...EDITORIAL_GUIDE_SPECS.map(
      (guide) => `- [${guide.navLabel}](${u(guide.path)}): ${guide.description}`
    ),
    '',
    '## Trust & Policies',
    `- [Security & Local Processing](${u('/security')}): Technical breakdown of browser-RAM execution, 2x redaction burn-in, metadata scrubbing, and RAM zeroization.`,
    `- [Privacy Policy](${u('/privacy')}): Zero file uploads, zero tracking cookies, and client-side processing guarantees.`,
    `- [Terms & Conditions](${u('/terms')}): Usage terms and document verification guidance.`,
    '',
    '## Full Plain-Text Reference',
    `- [Complete FolioPDF Knowledge Base (llms-full.txt)](${u('/llms-full.txt')}): Full text of all FolioPDF tools, comparison tables, redaction documentation, and student workflows in a single Markdown document.`,
    '',
  ];

  return lines.join('\n');
}

/**
 * Generates /llms-full.txt containing complete, structured plain-text documentation,
 * comparison matrices, redaction technical docs, and FAQs for AI retrieval agents.
 */
export function buildLlmsFullTxt(origin?: string): string {
  const u = (path: string) => buildAbsoluteUrl(path, origin);
  const sections: string[] = [
    buildLlmsTxt(origin).trimEnd(),
    '',
    '---',
    '',
    '# Detailed Guides, Comparisons & Documentation',
  ];

  for (const guide of EDITORIAL_GUIDE_SPECS) {
    sections.push(
      '',
      `## ${guide.h1}`,
      `URL: ${u(guide.path)}`,
      `Category: ${guide.category} | Updated: ${guide.updatedDate}`,
      '',
      `### ${guide.verdictTitle}`,
      guide.verdictSummary
    );

    if (guide.comparisonTable) {
      sections.push('', `### ${guide.comparisonTable.caption}`);
      const headers = ['Feature', ...guide.comparisonTable.columns.map((c) => c.name)];
      sections.push(`| ${headers.join(' | ')} |`);
      sections.push(`| ${headers.map(() => '---').join(' | ')} |`);
      for (const row of guide.comparisonTable.rows) {
        sections.push(`| ${row.feature} | ${row.values.join(' | ')} |`);
      }
    }

    for (const sec of guide.sections) {
      sections.push('', `### ${sec.heading}`);
      for (const p of sec.paragraphs) {
        sections.push(p);
      }
      if (sec.bullets) {
        for (const b of sec.bullets) {
          sections.push(`- ${b}`);
        }
      }
    }

    if (guide.checklist) {
      sections.push('', `### ${guide.checklist.heading}`);
      for (const item of guide.checklist.items) {
        sections.push(`- [ ] ${item}`);
      }
    }

    if (guide.faqs.length > 0) {
      sections.push('', '### Frequently Asked Questions');
      for (const faq of guide.faqs) {
        sections.push(`**Q: ${faq.question}**`, `A: ${faq.answer}`, '');
      }
    }
  }

  sections.push('---', '', '# Tool Specifications & FAQs');
  for (const spec of TOOL_LANDING_SPECS) {
    sections.push(
      '',
      `## ${spec.navLabel} (${u(spec.path)})`,
      spec.subtitle,
      ...spec.highlights.map((h) => `- **${h.title}**: ${h.detail}`),
      ...spec.faqs.map((f) => `- **Q: ${f.question}** ${f.answer}`)
    );
  }

  sections.push('');
  return sections.join('\n');
}

