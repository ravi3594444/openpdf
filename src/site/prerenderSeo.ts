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
      <footer><a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms</a> · <a href="/security">Security</a></footer>
    </main>`;
  }

  if (route === 'not-found') {
    return `<main data-prerendered="not-found" style="max-width:640px;margin:48px auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#111827;background:#fff;border:1px solid #dce0e6;border-radius:12px;">
      <h1>Page Not Found (404)</h1>
      <p>The address you opened does not exist on FolioPDF.</p>
      <p><a href="/">Return to FolioPDF Editor</a> · <a href="/tools">Browse Local PDF Tools</a></p>
    </main>`;
  }

  return `<main data-prerendered="${escapeHtml(route)}" style="max-width:860px;margin:32px auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#111827;background:#fff;border:1px solid #dce0e6;border-radius:12px;">
    <h1>${escapeHtml(meta.title)}</h1>
    <p>${escapeHtml(meta.description)}</p>
    <nav aria-label="FolioPDF routes"><ul><li><a href="/">PDF &amp; Screenshot Editor</a></li><li><a href="/tools">Local PDF Tools</a></li>${navLinks}<li><a href="/privacy">Privacy Policy</a></li><li><a href="/terms">Terms &amp; Conditions</a></li><li><a href="/security">Security</a></li></ul></nav>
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
  html = replaceMetaTag(html, 'name', 'twitter:title', meta.title);
  html = replaceMetaTag(html, 'name', 'twitter:description', meta.description);
  html = replaceMetaTag(html, 'name', 'twitter:image', ogImageUrl);

  if (route !== 'not-found') {
    if (normalizedOrigin) {
      html = replaceMetaTag(html, 'property', 'og:url', canonicalUrl);
      html = upsertLinkRel(html, 'canonical', canonicalUrl);
    }

    const jsonLd = buildStructuredDataJsonLd({
      routePath: meta.path,
      title: meta.title,
      description: meta.description,
      origin: normalizedOrigin,
      toolSpec: isToolLandingSlug(route) ? TOOL_LANDING_BY_SLUG[route] : undefined,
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
          : isToolLandingSlug(route)
            ? TOOL_LANDING_BY_SLUG[route].priority
            : route === 'security'
              ? '0.7'
              : '0.6';
    const changefreq =
      route === 'editor' || route === 'tools' || isToolLandingSlug(route) ? 'weekly' : 'monthly';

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
