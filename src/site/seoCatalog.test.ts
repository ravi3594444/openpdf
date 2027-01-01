import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SITE_ORIGIN,
  TOOL_LANDING_BY_SLUG,
  TOOL_LANDING_SPECS,
  buildAbsoluteUrl,
  buildStructuredDataJsonLd,
  getNormalizedSiteOrigin,
  isToolLandingSlug,
} from './seoCatalog';
import {
  ALL_INDEXABLE_ROUTES,
  SITE_ROUTE_PATHS,
  getSiteRouteMeta,
  parseSiteRoute,
} from './siteRoutes';
import {
  EDITORIAL_GUIDE_BY_SLUG,
  EDITORIAL_GUIDE_SPECS,
  isEditorialGuideSlug,
} from './editorialGuides';
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  renderPrerenderedRouteHtml,
} from './prerenderSeo';

const SAMPLE_TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Placeholder</title>
    <meta name="description" content="Placeholder" />
    <meta name="robots" content="index, follow" />
    <meta property="og:title" content="Placeholder" />
    <meta property="og:description" content="Placeholder" />
    <meta property="og:image" content="/og-card.jpg" />
    <meta name="twitter:title" content="Placeholder" />
    <meta name="twitter:description" content="Placeholder" />
    <meta name="twitter:image" content="/og-card.jpg" />
    <script id="foliopdf-jsonld" type="application/ld+json">{}</script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

test('all 12 tool landing routes parse cleanly and have unique SEO-bounded titles and descriptions', () => {
  assert.equal(TOOL_LANDING_SPECS.length, 12);
  const seenTitles = new Set<string>();
  const seenDescs = new Set<string>();

  for (const spec of TOOL_LANDING_SPECS) {
    assert.equal(isToolLandingSlug(spec.slug), true);
    assert.equal(parseSiteRoute(spec.path), spec.slug);
    assert.equal(parseSiteRoute(`${spec.path}/?utm_source=google#faq`), spec.slug);
    assert.equal(SITE_ROUTE_PATHS[spec.slug], spec.path);

    const meta = getSiteRouteMeta(spec.slug);
    assert.equal(meta.title, spec.title);
    assert.ok(
      meta.title.length >= 35 && meta.title.length <= 68,
      `Title length out of SEO range (${meta.title.length}) for ${spec.slug}: ${meta.title}`
    );
    assert.ok(
      meta.description.length >= 115 && meta.description.length <= 170,
      `Description length out of SEO range (${meta.description.length}) for ${spec.slug}`
    );
    assert.ok(spec.faqs.length >= 3, `Need >= 3 visible FAQs for ${spec.slug}`);
    assert.ok(spec.relatedSlugs.length >= 3, `Need >= 3 related internal links for ${spec.slug}`);

    seenTitles.add(meta.title);
    seenDescs.add(meta.description);
  }

  assert.equal(seenTitles.size, TOOL_LANDING_SPECS.length);
  assert.equal(seenDescs.size, TOOL_LANDING_SPECS.length);
});

test('origin normalization and absolute URL generation handle custom domains cleanly', () => {
  assert.equal(getNormalizedSiteOrigin('https://foliopdf.com///'), 'https://foliopdf.com');
  assert.equal(getNormalizedSiteOrigin('  '), '');
  assert.equal(getNormalizedSiteOrigin('not-a-url'), '');
  assert.equal(
    buildAbsoluteUrl('/redact-pdf', 'https://foliopdf.com/'),
    'https://foliopdf.com/redact-pdf'
  );
  assert.equal(buildAbsoluteUrl('/redact-pdf', ''), '/redact-pdf');
});

test('buildStructuredDataJsonLd outputs SoftwareApplication + WebApplication, BreadcrumbList, and FAQPage for tool routes', () => {
  const spec = TOOL_LANDING_BY_SLUG['redact-ssn-from-pdf'];
  const ld = buildStructuredDataJsonLd({
    routePath: spec.path,
    title: spec.title,
    description: spec.description,
    origin: 'https://foliopdf.com',
    toolSpec: spec,
  }) as { '@context': string; '@graph': Array<Record<string, unknown>> };

  assert.equal(ld['@context'], 'https://schema.org');
  const types = ld['@graph'].map((n) => n['@type']);
  assert.deepEqual(types, [['SoftwareApplication', 'WebApplication'], 'BreadcrumbList', 'FAQPage']);

  const webApp = ld['@graph'][0] as Record<string, unknown>;
  assert.equal(webApp.url, 'https://foliopdf.com/redact-ssn-from-pdf');
  assert.equal(webApp.image, 'https://foliopdf.com/og-card.jpg');
  assert.equal(webApp.applicationCategory, 'UtilitiesApplication');
  assert.equal(webApp.operatingSystem, 'Any');
  assert.equal((webApp.offers as { price: string }).price, '0');
  assert.equal(spec.targetPatternPreset, 'ssn');
  assert.equal(TOOL_LANDING_BY_SLUG['compress-pdf-under-200kb'].targetCompression, 'compact');
  assert.equal(TOOL_LANDING_BY_SLUG['images-to-pdf-under-2mb'].forcePdfOutput, true);

  const faqNode = ld['@graph'][2] as { mainEntity: Array<{ name: string }> };
  assert.equal(faqNode.mainEntity.length, 6);
  assert.equal(faqNode.mainEntity[0].name, spec.faqs[0].question);
});

test('every tool landing page prerenders >= 1000 substantive unique words with zero duplicate FAQs or sections', () => {
  const seenFaqQuestions = new Set<string>();
  const seenParagraphs = new Set<string>();

  for (const spec of TOOL_LANDING_SPECS) {
    const html = renderPrerenderedRouteHtml({
      templateHtml: SAMPLE_TEMPLATE,
      route: spec.slug,
      origin: 'https://foliopdf.com',
    });

    const mainMatch = html.match(/<main[\s\S]*?<\/main>/i);
    assert.ok(mainMatch, `Missing prerendered <main> for ${spec.slug}`);
    const visibleText = mainMatch[0]
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const wordCount = visibleText.split(' ').length;
    assert.ok(
      wordCount >= 1000,
      `Expected >= 1000 visible words for ${spec.slug}, got ${wordCount}`
    );

    const pMatches = [...mainMatch[0].matchAll(/<p>([\s\S]*?)<\/p>/gi)].map((m) => m[1].trim());
    for (const p of pMatches) {
      if (p.length < 40) continue;
      assert.ok(!seenParagraphs.has(p), `Duplicate paragraph detected across routes: ${p.slice(0, 60)}`);
      seenParagraphs.add(p);
    }

    const qMatches = [...mainMatch[0].matchAll(/<summary>([\s\S]*?)<\/summary>/gi)].map((m) =>
      m[1].trim()
    );
    assert.equal(qMatches.length, 6, `Expected 6 visible FAQs for ${spec.slug}`);
    for (const q of qMatches) {
      assert.ok(!seenFaqQuestions.has(q), `Duplicate FAQ question across routes: ${q}`);
      seenFaqQuestions.add(q);
    }
  }
});

test('renderPrerenderedRouteHtml injects canonical, OG image, FAQ JSON-LD, and crawlable semantic HTML', () => {
  const html = renderPrerenderedRouteHtml({
    templateHtml: SAMPLE_TEMPLATE,
    route: 'unlock-pdf',
    origin: 'https://foliopdf.com',
  });

  assert.ok(html.includes('<title>Unlock PDF &amp; Remove Password Free — Offline | FolioPDF</title>'));
  assert.ok(html.includes('<link rel="canonical" href="https://foliopdf.com/unlock-pdf" />'));
  assert.ok(html.includes('<meta property="og:image" content="https://foliopdf.com/og-card.jpg" />'));
  assert.ok(html.includes('"@type":"FAQPage"'));
  assert.ok(html.includes('<h1>Unlock PDF &amp; Remove Password — 100% Local &amp; Offline</h1>'));
  assert.ok(html.includes('<a href="/redact-pdf">Redact PDF</a>'));
});

test('renderPrerenderedRouteHtml marks 404 route as noindex and strips JSON-LD', () => {
  const html = renderPrerenderedRouteHtml({
    templateHtml: SAMPLE_TEMPLATE,
    route: 'not-found',
    origin: 'https://foliopdf.com',
  });

  assert.ok(html.includes('<meta name="robots" content="noindex, nofollow" />'));
  assert.ok(!html.includes('application/ld+json'));
  assert.ok(!html.includes('rel="canonical"'));
});

test('buildSitemapXml and buildRobotsTxt emit all indexable routes with configured custom domain', () => {
  const xml = buildSitemapXml({ origin: 'https://foliopdf.com', lastmod: '2026-12-28' });
  for (const route of ALL_INDEXABLE_ROUTES) {
    const expectedLoc = `https://foliopdf.com${SITE_ROUTE_PATHS[route]}`;
    assert.ok(xml.includes(`<loc>${expectedLoc}</loc>`), `Missing ${expectedLoc} in sitemap.xml`);
  }

  const robots = buildRobotsTxt('https://foliopdf.com/');
  assert.ok(robots.includes('User-agent: *'));
  assert.ok(robots.includes('Disallow: /404'));
  assert.ok(robots.includes('Sitemap: https://foliopdf.com/sitemap.xml'));
});

test('all 5 editorial guides and /guides hub parse cleanly, prerender Article + FAQPage JSON-LD, and stay unique', () => {
  assert.equal(EDITORIAL_GUIDE_SPECS.length, 5);
  assert.equal(parseSiteRoute('/guides'), 'guides');
  assert.equal(parseSiteRoute('/compare/'), 'guides');
  assert.equal(parseSiteRoute('/docs'), 'guides');

  const seenTitles = new Set<string>();
  for (const guide of EDITORIAL_GUIDE_SPECS) {
    assert.equal(isEditorialGuideSlug(guide.slug), true);
    assert.equal(parseSiteRoute(guide.path), guide.slug);
    assert.equal(SITE_ROUTE_PATHS[guide.slug], guide.path);

    const meta = getSiteRouteMeta(guide.slug);
    assert.equal(meta.title, guide.title);
    assert.ok(
      meta.title.length >= 35 && meta.title.length <= 72,
      `Guide title out of range (${meta.title.length}) for ${guide.slug}: ${meta.title}`
    );
    assert.ok(
      meta.description.length >= 115 && meta.description.length <= 175,
      `Guide description out of range (${meta.description.length}) for ${guide.slug}`
    );
    assert.ok(guide.faqs.length >= 3, `Expected >= 3 FAQs for ${guide.slug}`);
    assert.ok(guide.relatedToolSlugs.length >= 3, `Expected >= 3 related tools for ${guide.slug}`);
    assert.ok(guide.relatedGuideSlugs.length >= 3, `Expected >= 3 related guides for ${guide.slug}`);
    seenTitles.add(meta.title);

    const ld = buildStructuredDataJsonLd({
      routePath: guide.path,
      title: guide.title,
      description: guide.description,
      origin: 'https://pdf.example.edu',
      guideSpec: guide,
    }) as { '@context': string; '@graph': Array<Record<string, unknown>> };
    assert.deepEqual(
      ld['@graph'].map((n) => n['@type']),
      ['Article', 'BreadcrumbList', 'FAQPage']
    );

    const html = renderPrerenderedRouteHtml({
      templateHtml: SAMPLE_TEMPLATE,
      route: guide.slug,
      origin: 'https://pdf.example.edu',
    });
    assert.ok(html.includes(`<link rel="canonical" href="https://pdf.example.edu${guide.path}" />`));
    assert.ok(html.includes('<meta property="og:type" content="article" />'));
    assert.ok(html.includes('"@type":"Article"'));
    assert.ok(html.includes('"@type":"FAQPage"'));
    assert.ok(html.includes('<a href="/llms.txt">llms.txt</a>'));
  }

  assert.equal(seenTitles.size, EDITORIAL_GUIDE_SPECS.length);

  const hubHtml = renderPrerenderedRouteHtml({
    templateHtml: SAMPLE_TEMPLATE,
    route: 'guides',
    origin: 'https://pdf.example.edu',
  });
  assert.ok(hubHtml.includes('data-prerendered="guides"'));
  assert.ok(hubHtml.includes('/compare/foliopdf-vs-adobe-smallpdf-ilovepdf'));
  assert.ok(hubHtml.includes('/guides/student-pdf-toolkit'));
});

test('buildLlmsTxt and buildLlmsFullTxt emit structured Markdown with absolute URLs, comparison tables, and honest facts', () => {
  assert.equal(DEFAULT_SITE_ORIGIN, 'https://fpdf.studyguide.net');
  const origin = DEFAULT_SITE_ORIGIN;
  const llms = buildLlmsTxt(origin);
  assert.ok(llms.startsWith('# FolioPDF\n'));
  assert.ok(llms.includes(`${origin}/llms-full.txt`));
  assert.ok(llms.includes(`${origin}/compare/foliopdf-vs-adobe-smallpdf-ilovepdf`));
  assert.ok(llms.includes(`${origin}/guides/student-pdf-toolkit`));
  assert.ok(llms.includes(`${origin}/redact-pdf`));
  assert.ok(llms.includes('Adobe Acrobat Pro'));

  const full = buildLlmsFullTxt(origin);
  assert.ok(full.length > llms.length + 5000);
  const compare = EDITORIAL_GUIDE_BY_SLUG['compare/foliopdf-vs-adobe-smallpdf-ilovepdf'];
  assert.ok(full.includes(`## ${compare.h1}`));
  assert.ok(full.includes('| Feature | FolioPDF | Adobe Acrobat Pro | Smallpdf (Web) | iLovePDF (Web) |'));
  assert.ok(full.includes('Student & Exam PDF Toolkit'));
});

test('prerendered homepage shell matches clean dropzone without raw link list or visible llms.txt flash', () => {
  const html = renderPrerenderedRouteHtml({
    templateHtml: SAMPLE_TEMPLATE,
    route: 'editor',
    origin: DEFAULT_SITE_ORIGIN,
  });

  assert.ok(
    html.includes(
      '<link rel="alternate" type="text/plain" title="LLMs.txt" href="https://fpdf.studyguide.net/llms.txt" />'
    )
  );
  const rootMatch = html.match(/<div id="root">([\s\S]*?)<\/div>\s*<\/body>/i);
  assert.ok(rootMatch, 'Missing prerendered root markup');
  assert.ok(rootMatch[1].includes('Edit PDFs, Forms &amp; Screenshots Locally'));
  assert.ok(!rootMatch[1].includes('llms.txt'), 'Homepage prerender shell must not flash llms.txt text');
  assert.ok(!rootMatch[1].includes('<ul>'), 'Homepage prerender shell must not flash raw bullet list');
});

