import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExtractedTextRun } from './types';
import {
  groupAllEditableRunsIntoParagraphs,
  groupNativeRunsIntoParagraphs,
  groupOcrRunsIntoParagraphs,
  hasHorizontalSiblingOnSameRow,
  isLikelyListOrHeadingLine,
  joinParagraphLines,
} from './paragraphGrouping';
import { isDetachedMovedNativeEdit, orderAnnotationsForTwoPassExport } from './moveRegion';

const PAGE_W = 612;
const PAGE_H = 792;

function makeRun(
  id: string,
  text: string,
  xPt: number,
  yPt: number,
  wPt: number,
  fontSizePt = 10.5,
  overrides: Partial<ExtractedTextRun> = {}
): ExtractedTextRun {
  const hPt = fontSizePt * 1.15;
  return {
    id,
    text,
    rect: {
      x: xPt / PAGE_W,
      y: yPt / PAGE_H,
      w: wPt / PAGE_W,
      h: hPt / PAGE_H,
    },
    fontSizePt,
    fontFamily: 'sans',
    fontWeight: 'normal',
    fontStyle: 'normal',
    rawFontName: 'Helvetica',
    ascentRatio: 0.85,
    baselineY: (yPt + hPt * 0.85) / PAGE_H,
    color: '#1F2937',
    ...overrides,
  };
}

test('joinParagraphLines joins prose cleanly and removes soft word-break hyphens', () => {
  assert.equal(
    joinParagraphLines([
      'This Agreement is entered into as of December 21, 2026',
      'between Northwind Systems Inc. and Meridian Digital Group.',
    ]),
    'This Agreement is entered into as of December 21, 2026 between Northwind Systems Inc. and Meridian Digital Group.'
  );
  assert.equal(
    joinParagraphLines(['Deliver deterministic browser-based docu-', 'ment editing locally.']),
    'Deliver deterministic browser-based document editing locally.'
  );
  // Keep hyphen before uppercase/number (compound name)
  assert.equal(joinParagraphLines(['Ref: NW-', '2026-0842']), 'Ref: NW- 2026-0842');
});

test('groupNativeRunsIntoParagraphs merges a 3-line PDF body paragraph with exact measured lineHeightRatio', () => {
  const heading = makeRun('r0', '1. Scope of Consulting & Browser Tooling', 48, 120, 290, 13, {
    fontWeight: 'bold',
    rawFontName: 'Helvetica-Bold',
  });
  // 3 body lines spaced 15pt apart (lineHeightRatio = 15 / 10.5 = 1.429)
  const l1 = makeRun(
    'r1',
    'This Agreement is entered into as of December 21, 2026 between Northwind Systems Inc. ("Provider")',
    48,
    152,
    475,
    10.5
  );
  const l2 = makeRun(
    'r2',
    'and Meridian Digital Group LLC ("Client"). Provider shall deliver local-first document engineering',
    48,
    167,
    470,
    10.5
  );
  const l3 = makeRun(
    'r3',
    'services with zero third-party cloud uploads and deterministic PDF export verification.',
    48,
    182,
    405,
    10.5
  );

  const grouped = groupNativeRunsIntoParagraphs([heading, l1, l2, l3], PAGE_W, PAGE_H);
  assert.equal(grouped.length, 2, 'Heading stays separate; 3 body lines merge into 1 paragraph');

  const h = grouped[0];
  assert.equal(h.id, 'r0');
  assert.equal(h.lineCount, undefined);

  const p = grouped[1];
  assert.equal(p.lineCount, 3);
  assert.deepEqual(p.sourceRunIds, ['r1', 'r2', 'r3']);
  assert.equal(p.firstLineText, l1.text);
  assert.ok(Math.abs((p.firstLineWidthPt ?? 0) - 475) < 0.01);
  assert.ok(
    Math.abs((p.lineHeightRatio ?? 0) - 15 / 10.5) < 0.01,
    `Expected ~1.429 lineHeightRatio, got ${p.lineHeightRatio}`
  );
  assert.equal(p.baselineY, l1.baselineY, 'Paragraph preserves exact Line 0 PDF baseline');
  assert.ok(p.text.includes('("Provider") and Meridian Digital Group'));
  assert.ok(p.rect.h > l1.rect.h * 2.5, 'Union box covers all 3 lines');
});

test('groupNativeRunsIntoParagraphs NEVER merges table rows, key-value columns, or multi-column headers', () => {
  // Multi-column header banner
  const brand = makeRun('h1', 'NORTHWIND SYSTEMS INC.', 48, 30, 180, 12, { fontWeight: 'bold' });
  const ref = makeRun('h2', 'MASTER SERVICES AGREEMENT | REF: NW-2026-0842', 290, 30, 260, 9.5);

  // Two-column key-value table rows spaced tightly (16pt apart)
  const k1 = makeRun('k1', 'Primary Federal EIN / Tax ID:', 64, 300, 195, 10, { fontFamily: 'mono' });
  const v1 = makeRun('v1', '94-3829104', 280, 300, 75, 10, { fontFamily: 'mono' });
  const k2 = makeRun('k2', 'Authorized Signatory SSN (Last 4):', 64, 316, 205, 10, { fontFamily: 'mono' });
  const v2 = makeRun('v2', 'XXX-XX-4819', 280, 316, 80, 10, { fontFamily: 'mono' });
  const k3 = makeRun('k3', 'Wire Routing / Account Number:', 64, 332, 195, 10, { fontFamily: 'mono' });
  const v3 = makeRun('v3', '021000021 / 8849-2031-7742', 280, 332, 170, 10, { fontFamily: 'mono' });

  const all = [brand, ref, k1, v1, k2, v2, k3, v3];
  assert.equal(hasHorizontalSiblingOnSameRow(k1, all), true);
  assert.equal(hasHorizontalSiblingOnSameRow(v1, all), true);

  const grouped = groupNativeRunsIntoParagraphs(all, PAGE_W, PAGE_H);
  assert.equal(grouped.length, 8, 'All 8 tabular/multi-column cells must remain individual runs');
  assert.ok(grouped.every((r) => !r.lineCount));
});

test('groupNativeRunsIntoParagraphs splits consecutive paragraphs on short final lines, spacing jumps, and list bullets', () => {
  // Paragraph 1 (2 lines, line 2 ends short with period)
  const p1a = makeRun('p1a', 'First paragraph begins with a full width line extending to the margin.', 48, 100, 460, 10.5);
  const p1b = makeRun('p1b', 'Short ending line.', 48, 115, 120, 10.5);
  // Paragraph 2 right below at same 15pt step (must NOT merge into p1 because p1b ended short!)
  const p2a = makeRun('p2a', 'Second paragraph starts right after with another full line of body copy', 48, 130, 465, 10.5);
  const p2b = makeRun('p2b', 'that wraps smoothly onto a second line.', 48, 145, 240, 10.5);

  // Bullet items below (must NOT merge together)
  const b1 = makeRun('b1', '• First bullet item in the checklist', 48, 175, 220, 10.5);
  const b2 = makeRun('b2', '• Second bullet item in the checklist', 48, 190, 230, 10.5);

  assert.equal(isLikelyListOrHeadingLine(b1.text), true);
  assert.equal(isLikelyListOrHeadingLine('1. Scope of Consulting'), true);
  assert.equal(isLikelyListOrHeadingLine('Normal body sentence'), false);

  const grouped = groupNativeRunsIntoParagraphs([p1a, p1b, p2a, p2b, b1, b2], PAGE_W, PAGE_H);
  assert.equal(grouped.length, 4, 'Should produce Paragraph 1, Paragraph 2, Bullet 1, Bullet 2');
  assert.equal(grouped[0].lineCount, 2);
  assert.equal(grouped[1].lineCount, 2);
  assert.equal(grouped[2].id, 'b1');
  assert.equal(grouped[3].id, 'b2');
});

test('groupNativeRunsIntoParagraphs supports classic first-line indented paragraphs and leaves OCR runs untouched', () => {
  const indented0 = makeRun(
    'i0',
    'Indented first line of a classic legal contract paragraph reaching the right margin',
    72,
    200,
    440,
    10.5
  );
  const line1 = makeRun(
    'i1',
    'followed by flush-left continuation lines aligned cleanly at the left column edge',
    48,
    215,
    464,
    10.5
  );
  const line2 = makeRun('i2', 'and finishing the clause neatly.', 48, 230, 210, 10.5);
  const ocr1 = makeRun('ocr-run-0', 'OCR screenshot line one', 48, 300, 300, 11);
  const ocr2 = makeRun('ocr-run-1', 'OCR screenshot line two', 48, 315, 290, 11);

  const grouped = groupNativeRunsIntoParagraphs([indented0, line1, line2, ocr1, ocr2], PAGE_W, PAGE_H);
  assert.equal(grouped.length, 3, '3 indented native lines merge to 1; 2 OCR runs stay separate');
  assert.equal(grouped[0].lineCount, 3);
  assert.equal(grouped[1].id, 'ocr-run-0');
  assert.equal(grouped[2].id, 'ocr-run-1');
});

test('isDetachedMovedNativeEdit masks originRect when a paragraph box is resized narrower or shorter', () => {
  const paragraphAnn = {
    id: 'ann-para-1',
    pageId: 'p1',
    kind: 'edit-text' as const,
    rect: { x: 0.08, y: 0.2, w: 0.42, h: 0.09 }, // resized narrower than originRect w=0.76
    originRect: { x: 0.08, y: 0.2, w: 0.76, h: 0.09 },
    text: 'Reflowed narrow column paragraph',
    color: '#111827',
    backgroundColor: '#FFFFFF',
    isOcrEdit: false,
    nativeTextGeometry: {
      baselineOffsetPt: 9.2,
      textOffsetXPt: 1.5,
      lineHeightRatio: 1.429,
      isParagraph: true,
    },
  };

  assert.equal(isDetachedMovedNativeEdit(paragraphAnn), true);
  const layers = orderAnnotationsForTwoPassExport([paragraphAnn]);
  assert.equal(layers.solidRepairLayers.length, 1);
  assert.deepEqual(layers.solidRepairLayers[0].originRect, paragraphAnn.originRect);
});

test('groupOcrRunsIntoParagraphs merges wrapped 3-line screenshot body paragraphs with slight OCR jitter', () => {
  const l0 = makeRun('ocr-run-0', 'All document edits stay completely inside your', 72, 160, 380, 14, { color: '#1E293B' });
  const l1 = makeRun('ocr-run-1', 'local browser memory with zero remote uploads', 73, 182, 376, 13.5, { color: '#212B3E' });
  const l2 = makeRun('ocr-run-2', 'or third-party server processing.', 72, 204, 210, 14.5, { color: '#1E293B' });

  const grouped = groupOcrRunsIntoParagraphs([l0, l1, l2], PAGE_W, PAGE_H);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].lineCount, 3);
  assert.equal(grouped[0].detectedTextAlign, 'left');
  assert.equal(grouped[0].sourceLineRects?.length, 3);
  assert.equal(grouped[0].firstLineText, l0.text);
  assert.ok(grouped[0].text.includes('local browser memory'));
  assert.ok((grouped[0].lineHeightRatio ?? 0) >= 1.2 && (grouped[0].lineHeightRatio ?? 0) <= 1.8);
});

test('groupOcrRunsIntoParagraphs merges centered modal description lines and marks center alignment', () => {
  // Both lines centered around xPt = 306
  const c0 = makeRun('ocr-run-10', 'Confirm your workspace billing preferences before', 116, 200, 380, 14, { color: '#334155' });
  const c1 = makeRun('ocr-run-11', 'continuing to the next setup step.', 176, 222, 260, 14, { color: '#334155' });

  const grouped = groupOcrRunsIntoParagraphs([c0, c1], PAGE_W, PAGE_H);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].lineCount, 2);
  assert.equal(grouped[0].detectedTextAlign, 'center');
  assert.equal(grouped[0].sourceLineRects?.length, 2);
});

test('groupOcrRunsIntoParagraphs refuses to merge stacked UI nav links, differently colored captions, or invoice tables', () => {
  // Stacked narrow sidebar items
  const nav0 = makeRun('ocr-run-20', 'Dashboard', 24, 100, 88, 13, { color: '#111827' });
  const nav1 = makeRun('ocr-run-21', 'Settings', 24, 122, 76, 13, { color: '#111827' });
  // Dark heading + muted gray caption
  const title = makeRun('ocr-run-22', 'Automatic local backups enabled for workspace', 180, 100, 340, 14, { color: '#0F172A' });
  const sub = makeRun('ocr-run-23', 'Snapshots refresh every five minutes automatically', 180, 122, 340, 14, { color: '#94A3B8' });
  // Invoice rows with horizontal siblings
  const row0L = makeRun('ocr-run-24', 'Enterprise Plan Subscription', 72, 260, 220, 13, { color: '#111827' });
  const row0R = makeRun('ocr-run-25', '$1,240.00', 460, 260, 80, 13, { color: '#111827' });
  const row1L = makeRun('ocr-run-26', 'Dedicated Support Package', 72, 282, 215, 13, { color: '#111827' });
  const row1R = makeRun('ocr-run-27', '$280.00', 470, 282, 70, 13, { color: '#111827' });

  const grouped = groupOcrRunsIntoParagraphs(
    [nav0, nav1, title, sub, row0L, row0R, row1L, row1R],
    PAGE_W,
    PAGE_H
  );
  assert.equal(grouped.length, 8, 'None of the UI nav links, distinct-color lines, or table rows should merge');
  assert.ok(grouped.every((r) => !r.lineCount));
});

test('groupAllEditableRunsIntoParagraphs groups both native PDF and screenshot OCR paragraphs cleanly', () => {
  const n0 = makeRun('n-0', 'Native PDF paragraph opening line that wraps', 48, 80, 420, 11);
  const n1 = makeRun('n-1', 'cleanly to a second body line below.', 48, 96, 260, 11);
  const o0 = makeRun('ocr-run-0', 'Screenshot chat message line one wrapping across', 48, 220, 360, 14, { color: '#1E293B' });
  const o1 = makeRun('ocr-run-1', 'the bubble onto a second line cleanly.', 48, 242, 270, 14, { color: '#1E293B' });

  const grouped = groupAllEditableRunsIntoParagraphs([n0, n1, o0, o1], PAGE_W, PAGE_H);
  assert.equal(grouped.length, 2);
  assert.equal(grouped.filter((r) => r.lineCount === 2).length, 2);
});

