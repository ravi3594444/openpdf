import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCaretIndexFromClick,
  computeCaretXNormFromIndex,
  computeColumnReflowPlan,
  findNextEditableBlockTarget,
  getCaretVisualLineEdge,
  type EditableFlowBlock,
} from './notepadFlowEngine';
import type { ExtractedTextRun, PdfAnnotation } from './types';

test('Notepad Caret: 1-click places caret on exact clicked character for single-line, aligned, and multi-line text', () => {
  const mono10 = (s: string) => s.length * 10; // exact 10pt per char for deterministic assertion

  // Single-line left-aligned: "Hello World" (11 chars = 110pt inside 200pt box at x=0.1 on 1000pt page)
  const rect = { x: 0.1, y: 0.2, w: 0.2, h: 0.03 };
  // Click at char index 6 ('W'): xPt = 100 + 60 = 160 -> normX = 0.16
  const idxW = computeCaretIndexFromClick({
    text: 'Hello World',
    rect,
    clickNorm: { x: 0.162, y: 0.215 },
    fontSizePt: 12,
    pageWidthPt: 1000,
    pageHeightPt: 1000,
    measureWidthPt: mono10,
  });
  assert.equal(idxW, 6);

  // Clicking before start clamps to 0; clicking past end clamps to length
  assert.equal(
    computeCaretIndexFromClick({
      text: 'Hello World',
      rect,
      clickNorm: { x: 0.05, y: 0.215 },
      fontSizePt: 12,
      pageWidthPt: 1000,
      pageHeightPt: 1000,
      measureWidthPt: mono10,
    }),
    0
  );
  assert.equal(
    computeCaretIndexFromClick({
      text: 'Hello World',
      rect,
      clickNorm: { x: 0.29, y: 0.215 },
      fontSizePt: 12,
      pageWidthPt: 1000,
      pageHeightPt: 1000,
      measureWidthPt: mono10,
    }),
    11
  );

  // Multi-line paragraph: click on 2nd line ("Second line") at character 3 ('o')
  const multiRect = { x: 0.1, y: 0.2, w: 0.2, h: 0.06 };
  const idxMulti = computeCaretIndexFromClick({
    text: 'First line\nSecond line',
    rect: multiRect,
    clickNorm: { x: 0.132, y: 0.245 },
    fontSizePt: 12,
    pageWidthPt: 1000,
    pageHeightPt: 1000,
    isMultiline: true,
    measureWidthPt: mono10,
  });
  // "First line\n" has length 11; char 3 of "Second line" is index 14
  assert.equal(idxMulti, 14);

  // Round-trip X coordinate for preserving vertical column across blocks
  const xNorm = computeCaretXNormFromIndex({
    text: 'First line\nSecond line',
    caretIndex: 14,
    rect: multiRect,
    fontSizePt: 12,
    pageWidthPt: 1000,
    isMultiline: true,
    measureWidthPt: mono10,
  });
  assert.ok(Math.abs(xNorm - 0.13) < 0.002, `Expected xNorm ~0.13, got ${xNorm}`);
});

test('Notepad Visual Line Edge: detects first/middle/last lines accurately for soft-wrapped paragraphs', () => {
  const mono10 = (s: string) => s.length * 10;
  // Box width 100pt -> "alpha beta" (100pt), "gamma delta" -> wraps into 3 lines:
  // line 0: "alpha beta" [0..10], line 1: "gamma" [11..16], line 2: "delta" [17..22]
  const text = 'alpha beta gamma delta';

  const startEdge = getCaretVisualLineEdge({
    text,
    caretIndex: 3,
    boxWidthPt: 100,
    fontSizePt: 12,
    isMultiline: true,
    measureWidthPt: mono10,
  });
  assert.equal(startEdge.onFirstLine, true);
  assert.equal(startEdge.onLastLine, false);
  assert.equal(startEdge.totalLines, 3);

  const midEdge = getCaretVisualLineEdge({
    text,
    caretIndex: 13,
    boxWidthPt: 100,
    fontSizePt: 12,
    isMultiline: true,
    measureWidthPt: mono10,
  });
  assert.equal(midEdge.onFirstLine, false);
  assert.equal(midEdge.onLastLine, false);

  const endEdge = getCaretVisualLineEdge({
    text,
    caretIndex: 20,
    boxWidthPt: 100,
    fontSizePt: 12,
    isMultiline: true,
    measureWidthPt: mono10,
  });
  assert.equal(endEdge.onFirstLine, false);
  assert.equal(endEdge.onLastLine, true);
});

test('Notepad Navigation: ArrowUp/ArrowDown stay in column while Tab/Shift+Tab traverse table cells in reading order', () => {
  const blocks: EditableFlowBlock[] = [
    { id: 'r1-left', rect: { x: 0.1, y: 0.1, w: 0.35, h: 0.03 }, text: 'Item', source: 'run' },
    { id: 'r1-right', rect: { x: 0.6, y: 0.1, w: 0.25, h: 0.03 }, text: '$100', source: 'run' },
    { id: 'r2-left', rect: { x: 0.1, y: 0.18, w: 0.35, h: 0.03 }, text: 'Tax', source: 'run' },
    { id: 'r2-right', rect: { x: 0.6, y: 0.18, w: 0.25, h: 0.03 }, text: '$10', source: 'run' },
  ];

  // ArrowDown from right column stays in right column!
  const downRight = findNextEditableBlockTarget({
    currentId: 'r1-right',
    currentRect: blocks[1].rect,
    direction: 'down',
    caretXNorm: 0.65,
    blocks,
  });
  assert.equal(downRight?.id, 'r2-right');

  // ArrowUp from left column stays in left column!
  const upLeft = findNextEditableBlockTarget({
    currentId: 'r2-left',
    currentRect: blocks[2].rect,
    direction: 'up',
    caretXNorm: 0.15,
    blocks,
  });
  assert.equal(upLeft?.id, 'r1-left');

  // Tab walks left->right across row 1, then wraps to row 2 left
  const tab1 = findNextEditableBlockTarget({
    currentId: 'r1-left',
    currentRect: blocks[0].rect,
    direction: 'next',
    blocks,
  });
  assert.equal(tab1?.id, 'r1-right');

  const tab2 = findNextEditableBlockTarget({
    currentId: 'r1-right',
    currentRect: blocks[1].rect,
    direction: 'next',
    blocks,
  });
  assert.equal(tab2?.id, 'r2-left');

  // Shift+Tab walks backward cleanly
  const shiftTab = findNextEditableBlockTarget({
    currentId: 'r2-left',
    currentRect: blocks[2].rect,
    direction: 'prev',
    blocks,
  });
  assert.equal(shiftTab?.id, 'r1-right');
});

test('Level 2 Column Reflow: pushes sibling body paragraphs down, stops at tables & footers, and pulls back cleanly when shortened', () => {
  const sourceOrigin = { x: 0.1, y: 0.15, w: 0.78, h: 0.06 };
  const sourceExpanded = { x: 0.1, y: 0.15, w: 0.78, h: 0.13 }; // grew +0.07 downward!

  const sourceAnn: PdfAnnotation = {
    id: 'src-p1',
    pageId: 'p1',
    kind: 'edit-text',
    rect: sourceExpanded,
    originRect: sourceOrigin,
    text: 'Paragraph 1 expanded with three extra lines of prose',
    originalText: 'Paragraph 1 original',
    color: '#111827',
  };

  const runs: ExtractedTextRun[] = [
    { id: 'run-p1', text: 'Paragraph 1 original', rect: sourceOrigin, fontSizePt: 11 },
    { id: 'run-p2', text: 'Paragraph 2 body text below', rect: { x: 0.1, y: 0.23, w: 0.78, h: 0.05 }, fontSizePt: 11 },
    { id: 'run-p3', text: 'Paragraph 3 body text below', rect: { x: 0.1, y: 0.30, w: 0.78, h: 0.05 }, fontSizePt: 11 },
    // Table row (2 horizontally separated cells on same Y band -> MUST stop reflow!)
    { id: 'tbl-left', text: 'Subtotal', rect: { x: 0.1, y: 0.48, w: 0.3, h: 0.025 }, fontSizePt: 11 },
    { id: 'tbl-right', text: '$4,250.00', rect: { x: 0.7, y: 0.48, w: 0.18, h: 0.025 }, fontSizePt: 11 },
    // Footer -> MUST never move!
    { id: 'footer', text: 'Page 1 of 3', rect: { x: 0.1, y: 0.93, w: 0.2, h: 0.02 }, fontSizePt: 9 },
  ];

  // 1. Expand Paragraph 1 -> Paragraph 2 & 3 should be promoted & pushed down; table & footer untouched!
  const expandPlan = computeColumnReflowPlan({
    sourceId: 'src-p1',
    sourceOriginRect: sourceOrigin,
    sourceNextRect: sourceExpanded,
    pageAnnotations: [sourceAnn],
    pageTextRuns: runs,
  });

  assert.equal(expandPlan.promoteRuns.length, 2, 'Only body paragraphs p2 and p3 should reflow');
  assert.equal(expandPlan.promoteRuns[0].run.id, 'run-p2');
  assert.equal(expandPlan.promoteRuns[1].run.id, 'run-p3');
  assert.ok(
    expandPlan.promoteRuns[0].targetY >= sourceExpanded.y + sourceExpanded.h + 0.008 - 1e-6,
    'Paragraph 2 must clear expanded Paragraph 1 cleanly'
  );
  assert.ok(
    expandPlan.promoteRuns[1].targetY >=
      expandPlan.promoteRuns[0].targetY + runs[1].rect.h + 0.008 - 1e-6,
    'Paragraph 3 must cascade below shifted Paragraph 2'
  );
  assert.ok(
    expandPlan.promoteRuns.every((p) => p.run.id !== 'tbl-left' && p.run.id !== 'footer'),
    'Tables and footers must never be reflowed'
  );

  // 2. Now simulate Paragraph 2 & 3 having been promoted, then user deletes extra lines so Paragraph 1 shrinks back!
  const promotedP2: PdfAnnotation = {
    id: 'reflow-p2',
    pageId: 'p1',
    kind: 'edit-text',
    rect: { ...runs[1].rect, y: expandPlan.promoteRuns[0].targetY },
    originRect: runs[1].rect,
    text: runs[1].text,
    originalText: runs[1].text,
    reflowedByAnnotationId: 'src-p1',
    color: '#111827',
  };
  const promotedP3Edited: PdfAnnotation = {
    id: 'reflow-p3',
    pageId: 'p1',
    kind: 'edit-text',
    rect: { ...runs[2].rect, y: expandPlan.promoteRuns[1].targetY },
    originRect: runs[2].rect,
    text: 'Paragraph 3 user also edited this line',
    originalText: runs[2].text,
    reflowedByAnnotationId: 'src-p1',
    color: '#111827',
  };

  const shrinkPlan = computeColumnReflowPlan({
    sourceId: 'src-p1',
    sourceOriginRect: sourceOrigin,
    sourceNextRect: sourceOrigin, // back to original height!
    pageAnnotations: [{ ...sourceAnn, rect: sourceOrigin }, promotedP2, promotedP3Edited],
    pageTextRuns: runs,
  });

  // Untouched reflow-p2 should be cleanly removed so pure vector text is restored!
  assert.deepEqual(shrinkPlan.removeIds, ['reflow-p2']);
  // Edited reflow-p3 should glide back to its original Y while preserving its edited text!
  assert.equal(shrinkPlan.updates.length, 1);
  assert.equal(shrinkPlan.updates[0].id, 'reflow-p3');
  assert.equal(shrinkPlan.updates[0].patch.rect?.y, runs[2].rect.y);
  assert.equal(shrinkPlan.updates[0].patch.reflowedByAnnotationId, undefined);
});
