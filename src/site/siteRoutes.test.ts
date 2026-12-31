import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_LOCAL_FILE_BYTES,
  checkBrowserCapabilities,
  classifyDocumentLoadError,
  getSiteRouteMeta,
  parseSiteRoute,
} from './siteRoutes';

test('parseSiteRoute resolves all known routes and routes unknown paths to not-found', () => {
  assert.equal(parseSiteRoute('/'), 'editor');
  assert.equal(parseSiteRoute(''), 'editor');
  assert.equal(parseSiteRoute('/index.html'), 'editor');
  assert.equal(parseSiteRoute('/tools/'), 'tools');
  assert.equal(parseSiteRoute('/guides'), 'guides');
  assert.equal(parseSiteRoute('/guides/'), 'guides');
  assert.equal(
    parseSiteRoute('/compare/foliopdf-vs-adobe-smallpdf-ilovepdf'),
    'compare/foliopdf-vs-adobe-smallpdf-ilovepdf'
  );
  assert.equal(parseSiteRoute('/guides/student-pdf-toolkit'), 'guides/student-pdf-toolkit');
  assert.equal(parseSiteRoute('/privacy'), 'privacy');
  assert.equal(parseSiteRoute('/privacy-policy/'), 'privacy');
  assert.equal(parseSiteRoute('/terms'), 'terms');
  assert.equal(parseSiteRoute('/conditions'), 'terms');
  assert.equal(parseSiteRoute('/security'), 'security');
  assert.equal(parseSiteRoute('/PRIVACY?ref=footer#top'), 'privacy');
  assert.equal(parseSiteRoute('/this-route-does-not-exist'), 'not-found');
  assert.equal(parseSiteRoute('/docs/404/broken'), 'not-found');
});

test('getSiteRouteMeta provides distinct non-empty titles and descriptions for every route', () => {
  const routes = ['editor', 'tools', 'guides', 'privacy', 'terms', 'security', 'not-found'] as const;
  const titles = new Set<string>();
  for (const r of routes) {
    const meta = getSiteRouteMeta(r);
    assert.ok(meta.title.includes('FolioPDF'), `Missing brand in title for ${r}`);
    assert.ok(meta.description.length >= 40, `Description too short for ${r}`);
    titles.add(meta.title);
  }
  assert.equal(titles.size, routes.length);
});

test('classifyDocumentLoadError categorizes empty, oversized, encrypted, corrupted, and unsupported files cleanly', () => {
  const emptyErr = classifyDocumentLoadError({
    error: new Error('Empty file'),
    fileName: 'blank.pdf',
    fileSizeBytes: 0,
  });
  assert.equal(emptyErr.code, 'empty');

  const hugeErr = classifyDocumentLoadError({
    error: new Error('Too big'),
    fileName: 'blueprint.pdf',
    fileSizeBytes: MAX_LOCAL_FILE_BYTES + 1024,
  });
  assert.equal(hugeErr.code, 'oversized');

  const encErr = classifyDocumentLoadError({
    error: new Error('PDFDocument is encrypted and requires a password'),
    fileName: 'tax-return.pdf',
    fileSizeBytes: 50_000,
  });
  assert.equal(encErr.code, 'encrypted');

  const corruptErr = classifyDocumentLoadError({
    error: new Error('Failed to parse PDF document (No PDF header found)'),
    fileName: 'broken.pdf',
    fileSizeBytes: 1200,
  });
  assert.equal(corruptErr.code, 'corrupted');

  const unsupErr = classifyDocumentLoadError({
    error: new Error('Unsupported file format: .exe'),
    fileName: 'installer.exe',
    fileSizeBytes: 4000,
  });
  assert.equal(unsupErr.code, 'unsupported');
});

test('checkBrowserCapabilities reports missing required browser features accurately', () => {
  const ok = checkBrowserCapabilities({
    hasCanvas: true,
    hasWasm: true,
    hasBlob: true,
    hasFileReader: true,
  });
  assert.equal(ok.supported, true);
  assert.deepEqual(ok.missing, []);

  const bad = checkBrowserCapabilities({
    hasCanvas: false,
    hasWasm: false,
    hasBlob: true,
    hasFileReader: true,
  });
  assert.equal(bad.supported, false);
  assert.deepEqual(bad.missing, ['HTML5 Canvas 2D', 'WebAssembly']);
});
