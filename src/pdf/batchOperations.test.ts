import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BATCH_PAGE_NUMBER_PREFIX,
  BATCH_WATERMARK_PREFIX,
  buildBatchAnnotationsFromMatches,
  buildBatchPageNumberAnnotations,
  buildBatchWatermarkAnnotations,
  cloneAnnotationForPaste,
  computeSubRectForMatch,
  findBatchMatches,
  nudgeAnnotationByPoints,
} from './batchOperations';
import type { ExtractedTextRun, PdfAnnotation, PdfPageItem } from './types';

const samplePages: PdfPageItem[] = [
  { id: 'p-1', sourceId: 's1', sourcePageIndex: 0, rotation: 0, widthPt: 612, heightPt: 792 },
  { id: 'p-2', sourceId: 's1', sourcePageIndex: 1, rotation: 0, widthPt: 612, heightPt: 792 },
];

const sampleRuns: Record<string, ExtractedTextRun[]> = {
  'p-1:0': [
    {
      id: 'r1',
      text: 'Contact legal@northwind.io or SSN 123-45-6789 immediately.',
      rect: { x: 0.1, y: 0.2, w: 0.7, h: 0.025 },
      fontSizePt: 11,
    },
  ],
  'p-2:0': [
    {
      id: 'r2',
      text: 'Invoice #INV-2026-119 total due: $16,920.00 (acct 4912-8834-0019)',
      rect: { x: 0.1, y: 0.3, w: 0.75, h: 0.025 },
      fontSizePt: 11,
    },
    {
      id: 'r3',
      text: 'Billing email: billing@northwind.io',
      rect: { x: 0.1, y: 0.4, w: 0.5, h: 0.025 },
      fontSizePt: 11,
    },
  ],
};

test('computeSubRectForMatch slices tightly around matched substring inside a wider line', () => {
  const full = 'Account ID: 4912-8834-0019 (Active)';
  const runRect = { x: 0.1, y: 0.2, w: 0.6, h: 0.02 };
  const sub = computeSubRectForMatch(runRect, full, 12, 14);
  assert.ok(sub.x > 0.25 && sub.x < 0.34);
  assert.ok(sub.w < 0.3);
  assert.ok(sub.y <= runRect.y && sub.h >= runRect.h);
});

test('findBatchMatches finds emails, SSNs, dollar amounts, and custom text across all pages', () => {
  const emails = findBatchMatches({
    pages: samplePages,
    textRunsByPage: sampleRuns,
    query: '',
    patternPreset: 'email',
  });
  assert.equal(emails.length, 2);
  assert.equal(emails[0].pageId, 'p-1');
  assert.equal(emails[0].text, 'legal@northwind.io');
  assert.equal(emails[1].pageId, 'p-2');
  assert.equal(emails[1].text, 'billing@northwind.io');

  const ssns = findBatchMatches({
    pages: samplePages,
    textRunsByPage: sampleRuns,
    query: '',
    patternPreset: 'ssn',
  });
  assert.equal(ssns.length, 1);
  assert.equal(ssns[0].text, '123-45-6789');

  const custom = findBatchMatches({
    pages: samplePages,
    textRunsByPage: sampleRuns,
    query: 'northwind.io',
    patternPreset: null,
  });
  assert.equal(custom.length, 2);
});

test('buildBatchAnnotationsFromMatches deduplicates overlapping redactions on repeat click', () => {
  const matches = findBatchMatches({
    pages: samplePages,
    textRunsByPage: sampleRuns,
    query: 'northwind.io',
    patternPreset: null,
  });
  const firstPass = buildBatchAnnotationsFromMatches({
    matches,
    existingAnnotations: [],
    kind: 'redact',
    nowSeed: 100,
  });
  assert.equal(firstPass.length, 2);
  assert.equal(firstPass[0].kind, 'redact');

  const secondPass = buildBatchAnnotationsFromMatches({
    matches,
    existingAnnotations: firstPass,
    kind: 'redact',
    nowSeed: 200,
  });
  assert.equal(secondPass.length, 0);
});

test('buildBatchPageNumberAnnotations and buildBatchWatermarkAnnotations stamp all pages cleanly', () => {
  const nums = buildBatchPageNumberAnnotations({
    pages: samplePages,
    format: 'page-of',
    position: 'bottom-right',
  });
  assert.equal(nums.length, 2);
  assert.equal(nums[0].id, `${BATCH_PAGE_NUMBER_PREFIX}p-1`);
  assert.equal(nums[0].text, 'Page 1 of 2');
  assert.equal(nums[1].text, 'Page 2 of 2');

  const marks = buildBatchWatermarkAnnotations({
    pages: samplePages,
    text: 'confidential',
    color: '#DC2626',
    opacity: 0.16,
  });
  assert.equal(marks.length, 2);
  assert.equal(marks[0].id, `${BATCH_WATERMARK_PREFIX}p-1`);
  assert.equal(marks[0].kind, 'watermark');
  assert.equal(marks[0].text, 'CONFIDENTIAL');
  assert.equal(marks[0].rotationDeg, -32);
});

test('nudgeAnnotationByPoints and cloneAnnotationForPaste preserve precision across pages', () => {
  const base: PdfAnnotation = {
    id: 'a-1',
    pageId: 'p-1',
    kind: 'text',
    rect: { x: 0.2, y: 0.2, w: 0.15, h: 0.04 },
    text: 'Approved',
    color: '#111827',
  };

  const nudged = nudgeAnnotationByPoints({
    annotation: base,
    dxPt: 10,
    dyPt: -10,
    pageWidthPt: 612,
    pageHeightPt: 792,
  });
  assert.ok(nudged.rect.x > base.rect.x);
  assert.ok(nudged.rect.y < base.rect.y);

  const pastedOtherPage = cloneAnnotationForPaste({
    source: base,
    targetPageId: 'p-2',
    newId: 'a-2',
  });
  assert.equal(pastedOtherPage.pageId, 'p-2');
  assert.equal(pastedOtherPage.rect.x, base.rect.x);
  assert.equal(pastedOtherPage.rect.y, base.rect.y);

  const pastedSamePage = cloneAnnotationForPaste({
    source: base,
    targetPageId: 'p-1',
    newId: 'a-3',
  });
  assert.ok(pastedSamePage.rect.x > base.rect.x);
});
