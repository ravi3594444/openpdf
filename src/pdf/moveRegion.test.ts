import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  computeContainedImageRect,
  computeMoveRegionCapturePixels,
  computeResizedNormalizedRect,
  isDetachedMovedNativeEdit,
  isTextRunOccludedByAnnotations,
  orderAnnotationsForTwoPassExport,
  rotateAnnotationGeometryClockwise,
  rotateNormalizedPointClockwise,
  rotateNormalizedRectClockwise,
  sanitizeMoveRegionForClone,
} from './moveRegion';
import { cloneAnnotationForPaste } from './batchOperations';
import { buildExportedPdf, createSampleContractPdf } from './pdfEngine';
import type { PdfAnnotation, PdfPageItem } from './types';

// Minimal valid 1x1 PNG data URLs (dark pixel and blue pixel) for real pdf-lib embed round-trip tests
const DARK_PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQERUDAABOAQBL4f/OAAAAAElFTkSuQmCC';
const BLUE_PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC';

/** Deterministic PRNG (Mulberry32) for repeatable hundreds-of-cases stress testing */
function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('computeMoveRegionCapturePixels: 300 deterministic randomized fuzz cases across canvas dimensions and edge bounds', () => {
  const rng = makeRng(20260401);
  const canvasDims: Array<[number, number]> = [
    [594, 795],   // Dark Threads screenshot natural pixels
    [1188, 1590], // 2x HiDPI dark screenshot
    [612, 792],   // US Letter 1x
    [1224, 1584], // US Letter 2x
    [1920, 1080], // 16:9 desktop screenshot
    [751, 1337],  // Odd prime dimensions
  ];

  let acceptedCount = 0;
  for (let i = 0; i < 300; i++) {
    const [cw, ch] = canvasDims[i % canvasDims.length];
    // Include deliberate out-of-bounds edges (negative x/y, x+w > 1)
    const x = rng() * 1.1 - 0.05;
    const y = rng() * 1.1 - 0.05;
    const w = rng() * 0.7 + 0.001;
    const h = rng() * 0.7 + 0.001;

    const res = computeMoveRegionCapturePixels({ x, y, w, h }, cw, ch, 4);
    if (!res) continue;

    acceptedCount++;
    assert.equal(Number.isInteger(res.sx), true, `sx must be integer (case ${i})`);
    assert.equal(Number.isInteger(res.sy), true, `sy must be integer (case ${i})`);
    assert.equal(Number.isInteger(res.sw), true, `sw must be integer (case ${i})`);
    assert.equal(Number.isInteger(res.sh), true, `sh must be integer (case ${i})`);

    assert.ok(res.sx >= 0 && res.sx < cw, `sx out of range: ${res.sx}`);
    assert.ok(res.sy >= 0 && res.sy < ch, `sy out of range: ${res.sy}`);
    assert.ok(res.sw >= 4 && res.sx + res.sw <= cw, `sw out of range: ${res.sx}+${res.sw} > ${cw}`);
    assert.ok(res.sh >= 4 && res.sy + res.sh <= ch, `sh out of range: ${res.sy}+${res.sh} > ${ch}`);

    // Zero sub-pixel drift invariant: multiplying alignedRect back by canvas dims recovers exact integers
    assert.ok(Math.abs(res.alignedRect.x * cw - res.sx) < 1e-9);
    assert.ok(Math.abs(res.alignedRect.y * ch - res.sy) < 1e-9);
    assert.ok(Math.abs(res.alignedRect.w * cw - res.sw) < 1e-9);
    assert.ok(Math.abs(res.alignedRect.h * ch - res.sh) < 1e-9);
    assert.ok(res.alignedRect.x >= 0 && res.alignedRect.x + res.alignedRect.w <= 1 + 1e-12);
    assert.ok(res.alignedRect.y >= 0 && res.alignedRect.y + res.alignedRect.h <= 1 + 1e-12);
  }
  assert.ok(acceptedCount > 240, `Expected >240 valid fuzz captures, got ${acceptedCount}`);
});

test('computeMoveRegionCapturePixels: rejects tiny, zero, negative, NaN, and degenerate inputs cleanly', () => {
  assert.equal(computeMoveRegionCapturePixels({ x: 0.1, y: 0.1, w: 0.001, h: 0.2 }, 1000, 1000, 4), null);
  assert.equal(computeMoveRegionCapturePixels({ x: 0.1, y: 0.1, w: 0.2, h: 0.001 }, 1000, 1000, 4), null);
  assert.equal(computeMoveRegionCapturePixels({ x: 0.5, y: 0.5, w: 0, h: 0.2 }, 1000, 1000), null);
  assert.equal(computeMoveRegionCapturePixels({ x: 0.5, y: 0.5, w: -0.1, h: 0.2 }, 1000, 1000), null);
  assert.equal(computeMoveRegionCapturePixels({ x: Number.NaN, y: 0.1, w: 0.2, h: 0.2 }, 1000, 1000), null);
  assert.equal(computeMoveRegionCapturePixels({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, 2, 1000), null);
  assert.equal(computeMoveRegionCapturePixels({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, 1000, 0), null);
  assert.equal(computeMoveRegionCapturePixels({ x: 0.999, y: 0.999, w: 0.01, h: 0.01 }, 500, 500, 4), null);
});

test('orderAnnotationsForTwoPassExport: 80 randomized multi-region swap & mixed-layer Z-order permutations', () => {
  const rng = makeRng(998877);

  for (let trial = 0; trial < 80; trial++) {
    const anns: PdfAnnotation[] = [];
    const total = 4 + Math.floor(rng() * 10);
    for (let i = 0; i < total; i++) {
      const roll = rng();
      if (roll < 0.28) {
        // Swapped move-region
        anns.push({
          id: `mv-${trial}-${i}`,
          pageId: 'p1',
          kind: 'move-region',
          rect: { x: 0.1, y: 0.1 + i * 0.05, w: 0.4, h: 0.1 },
          originRect: { x: 0.1, y: 0.7 - i * 0.04, w: 0.4, h: 0.1 },
          color: '#111827',
          imageDataUrl: BLUE_PNG_1X1,
          backdropDataUrl: DARK_PNG_1X1,
        });
      } else if (roll < 0.45) {
        // Redaction (must ALWAYS land in Pass 3)
        anns.push({
          id: `red-${trial}-${i}`,
          pageId: 'p1',
          kind: 'redact',
          rect: { x: 0.2, y: 0.2, w: 0.2, h: 0.05 },
          color: '#000000',
        });
      } else if (roll < 0.65) {
        // Detached moved OCR edit-text (must contribute to Pass 1 repairLayers!)
        anns.push({
          id: `ocr-moved-${trial}-${i}`,
          pageId: 'p1',
          kind: 'edit-text',
          isOcrEdit: true,
          rect: { x: 0.35, y: 0.4, w: 0.2, h: 0.04 },
          originRect: { x: 0.1, y: 0.1, w: 0.2, h: 0.04 },
          backdropDataUrl: DARK_PNG_1X1,
          color: '#FFFFFF',
          text: 'Moved OCR',
        });
      } else if (roll < 0.8) {
        // In-place OCR edit-text (must NOT duplicate into Pass 1 repairLayers)
        anns.push({
          id: `ocr-inplace-${trial}-${i}`,
          pageId: 'p1',
          kind: 'edit-text',
          isOcrEdit: true,
          rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.04 },
          originRect: { x: 0.1, y: 0.1, w: 0.2, h: 0.04 },
          backdropDataUrl: DARK_PNG_1X1,
          color: '#FFFFFF',
          text: 'In-place OCR',
        });
      } else {
        anns.push({
          id: `hl-${trial}-${i}`,
          pageId: 'p1',
          kind: 'highlight',
          rect: { x: 0.1, y: 0.3, w: 0.3, h: 0.04 },
          color: '#FACC15',
        });
      }
    }

    const { repairLayers, foregroundLayers, redactionLayers } =
      orderAnnotationsForTwoPassExport(anns);

    // Every redaction is ONLY in redactionLayers, NEVER in foregroundLayers or repairLayers
    const expectedRedactions = anns.filter((a) => a.kind === 'redact');
    assert.equal(redactionLayers.length, expectedRedactions.length);
    assert.equal(
      foregroundLayers.some((a) => a.kind === 'redact'),
      false
    );

    // Every move-region + every detached OCR edit contributes to repairLayers
    const expectedMoveRegions = anns.filter((a) => a.kind === 'move-region');
    const expectedMovedOcr = anns.filter((a) => a.id.startsWith('ocr-moved-'));
    assert.equal(repairLayers.length, expectedMoveRegions.length + expectedMovedOcr.length);

    // In-place OCR edits never leak into repairLayers
    assert.equal(
      repairLayers.some((r) => r.annotationId.startsWith('ocr-inplace-')),
      false
    );

    // Foreground ordering preserves exact relative user stacking order
    const nonRedactIds = anns.filter((a) => a.kind !== 'redact').map((a) => a.id);
    assert.deepEqual(
      foregroundLayers.map((a) => a.id),
      nonRedactIds
    );
  }
});

test('sanitizeMoveRegionForClone & cloneAnnotationForPaste: duplicating or pasting across pages NEVER leaks phantom origin holes', () => {
  const moveAnn: PdfAnnotation = {
    id: 'mv-original',
    pageId: 'page-1',
    kind: 'move-region',
    rect: { x: 0.15, y: 0.55, w: 0.42, h: 0.14 },
    originRect: { x: 0.15, y: 0.22, w: 0.42, h: 0.14 },
    color: '#111827',
    imageDataUrl: BLUE_PNG_1X1,
    backdropDataUrl: DARK_PNG_1X1,
  };

  // Direct sanitize
  const sanitized = sanitizeMoveRegionForClone(moveAnn);
  assert.equal(sanitized.kind, 'image');
  assert.equal(sanitized.imageDataUrl, BLUE_PNG_1X1);
  assert.equal(sanitized.originRect, undefined);
  assert.equal(sanitized.backdropDataUrl, undefined);
  // Original untouched
  assert.equal(moveAnn.kind, 'move-region');
  assert.ok(moveAnn.originRect);
  assert.ok(moveAnn.backdropDataUrl);

  // Same-page paste
  const pastedSamePage = cloneAnnotationForPaste({
    source: moveAnn,
    targetPageId: 'page-1',
    newId: 'mv-paste-same',
  });
  assert.equal(pastedSamePage.kind, 'image');
  assert.equal(pastedSamePage.originRect, undefined);
  assert.equal(pastedSamePage.backdropDataUrl, undefined);
  assert.equal(pastedSamePage.imageDataUrl, BLUE_PNG_1X1);
  assert.ok(pastedSamePage.rect.x > moveAnn.rect.x, 'Same-page paste should offset cleanly');

  // Cross-page paste preserves exact coordinates and has zero phantom hole
  const pastedPage2 = cloneAnnotationForPaste({
    source: moveAnn,
    targetPageId: 'page-2',
    newId: 'mv-paste-p2',
  });
  assert.equal(pastedPage2.kind, 'image');
  assert.equal(pastedPage2.pageId, 'page-2');
  assert.equal(pastedPage2.originRect, undefined);
  assert.equal(pastedPage2.backdropDataUrl, undefined);
  assert.deepEqual(pastedPage2.rect, moveAnn.rect);

  // Cloning an edit-text converts it into a clean standalone text box without origin holes or stale patches
  const editTextAnn: PdfAnnotation = {
    id: 'edit-1',
    pageId: 'page-1',
    kind: 'edit-text',
    rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.04 },
    originRect: { x: 0.1, y: 0.1, w: 0.3, h: 0.04 },
    backdropDataUrl: DARK_PNG_1X1,
    renderedPatchDataUrl: BLUE_PNG_1X1,
    isOcrEdit: true,
    backgroundColor: '#FFFFFF',
    color: '#111827',
    text: 'Keep me',
    fontSize: 13,
    fontWeight: 'bold',
  };
  const sanitizedEdit = sanitizeMoveRegionForClone(editTextAnn);
  assert.equal(sanitizedEdit.kind, 'text');
  assert.equal(sanitizedEdit.text, 'Keep me');
  assert.equal(sanitizedEdit.fontSize, 13);
  assert.equal(sanitizedEdit.fontWeight, 'bold');
  assert.equal(sanitizedEdit.originRect, undefined);
  assert.equal(sanitizedEdit.backdropDataUrl, undefined);
  assert.equal(sanitizedEdit.renderedPatchDataUrl, undefined);
  assert.equal(sanitizedEdit.isOcrEdit, undefined);
  assert.equal(sanitizedEdit.backgroundColor, undefined);

  // Plain standalone text annotations pass through unchanged
  const plainTextAnn: PdfAnnotation = {
    id: 'txt-1',
    pageId: 'page-1',
    kind: 'text',
    rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.04 },
    color: '#111827',
    text: 'Plain note',
  };
  assert.equal(sanitizeMoveRegionForClone(plainTextAnn), plainTextAnn);
});

test('computeResizedNormalizedRect: 150 randomized Shift-locked and free corner resize stress cases', () => {
  const rng = makeRng(424242);
  const pages: Array<[number, number]> = [
    [612, 792],
    [792, 612],
    [594, 795],
    [1000, 1000],
  ];

  for (let i = 0; i < 150; i++) {
    const [pageWidthPt, pageHeightPt] = pages[i % pages.length];
    const initX = rng() * 0.45 + 0.05;
    const initY = rng() * 0.45 + 0.05;
    const initW = rng() * 0.3 + 0.1;
    const initH = rng() * 0.3 + 0.1;
    const initialRect = { x: initX, y: initY, w: initW, h: initH };
    const startPointer = { x: initX + initW, y: initY + initH };
    const currentPointer = {
      x: startPointer.x + (rng() - 0.35) * 0.5,
      y: startPointer.y + (rng() - 0.35) * 0.5,
    };

    // Free resize
    const freeRes = computeResizedNormalizedRect({
      initialRect,
      startPointer,
      currentPointer,
      lockAspect: false,
      pageWidthPt,
      pageHeightPt,
    });
    assert.equal(freeRes.x, initialRect.x);
    assert.equal(freeRes.y, initialRect.y);
    assert.ok(freeRes.w >= 0.025 && freeRes.x + freeRes.w <= 1 + 1e-9);
    assert.ok(freeRes.h >= 0.016 && freeRes.y + freeRes.h <= 1 + 1e-9);

    // Shift-locked aspect ratio resize
    const lockedRes = computeResizedNormalizedRect({
      initialRect,
      startPointer,
      currentPointer,
      lockAspect: true,
      pageWidthPt,
      pageHeightPt,
    });
    assert.ok(lockedRes.w >= 0.025 - 1e-9 && lockedRes.x + lockedRes.w <= 1 + 1e-9);
    assert.ok(lockedRes.h >= 0.016 - 1e-9 && lockedRes.y + lockedRes.h <= 1 + 1e-9);

    // Unless clamped simultaneously by both minW and minH on an extreme aspect ratio,
    // real physical aspect ratio (w*pageW)/(h*pageH) must remain preserved!
    const initAspect = (initW * pageWidthPt) / (initH * pageHeightPt);
    const lockedAspect = (lockedRes.w * pageWidthPt) / (lockedRes.h * pageHeightPt);
    const hitMinW = Math.abs(lockedRes.w - 0.025) < 1e-6;
    const hitMinH = Math.abs(lockedRes.h - 0.016) < 1e-6;
    if (!(hitMinW && hitMinH)) {
      assert.ok(
        Math.abs(lockedAspect - initAspect) / initAspect < 0.015,
        `Aspect drifted on case ${i}: init=${initAspect.toFixed(4)} locked=${lockedAspect.toFixed(4)}`
      );
    }
  }
});

test('buildExportedPdf round-trip: exports TWO swapped move-region layers + edit-text + highlight cleanly into a valid PDF', async () => {
  const sampleBytes = await createSampleContractPdf();
  const pageItem: PdfPageItem = {
    id: 'p1',
    sourceId: 'src-1',
    sourcePageIndex: 0,
    rotation: 0,
    widthPt: 612,
    heightPt: 792,
  };

  const swappedAnnotations: PdfAnnotation[] = [
    {
      id: 'mv-row-a',
      pageId: 'p1',
      kind: 'move-region',
      originRect: { x: 0.08, y: 0.2, w: 0.65, h: 0.12 },
      rect: { x: 0.08, y: 0.52, w: 0.65, h: 0.12 },
      color: '#111827',
      imageDataUrl: BLUE_PNG_1X1,
      backdropDataUrl: DARK_PNG_1X1,
    },
    {
      id: 'mv-row-b',
      pageId: 'p1',
      kind: 'move-region',
      originRect: { x: 0.08, y: 0.52, w: 0.65, h: 0.12 },
      rect: { x: 0.08, y: 0.2, w: 0.65, h: 0.12 },
      color: '#111827',
      imageDataUrl: BLUE_PNG_1X1,
      backdropDataUrl: DARK_PNG_1X1,
    },
    {
      id: 'hl-check',
      pageId: 'p1',
      kind: 'highlight',
      rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.03 },
      color: '#FACC15',
      opacity: 0.34,
    },
    {
      id: 'edit-check',
      pageId: 'p1',
      kind: 'edit-text',
      rect: { x: 0.1, y: 0.82, w: 0.4, h: 0.03 },
      color: '#111827',
      backgroundColor: '#FFFFFF',
      text: 'Verified Swapped Layout',
      fontSize: 11,
      fontFamily: 'sans',
    },
  ];

  const outBytes = await buildExportedPdf({
    pages: [pageItem],
    sourceFiles: { 'src-1': sampleBytes },
    annotations: swappedAnnotations,
    formValues: {},
    metadata: { title: 'Move Region Roundtrip', author: '', subject: '', creator: '', producer: '', keywords: '' },
    scrubMetadata: false,
  });

  assert.ok(outBytes.byteLength > 1000, 'Exported PDF should contain valid content');
  const reloaded = await PDFDocument.load(outBytes);
  assert.equal(reloaded.getPageCount(), 1);
  assert.equal(reloaded.getTitle(), 'Move Region Roundtrip');
});

test('isTextRunOccludedByAnnotations: hides vacated text under move-region origin, whiteout, redact, and magic-erase, while keeping untouched & regular image overlaps clickable', () => {
  const headingRun = { x: 0.08, y: 0.04, w: 0.34, h: 0.03 };
  const bodyRun = { x: 0.08, y: 0.25, w: 0.4, h: 0.025 };

  // Move region lifted headingRun away from originRect to bottom of page
  const moveAnn: PdfAnnotation = {
    id: 'ann-move-1',
    pageId: 'p1',
    kind: 'move-region',
    originRect: { x: 0.05, y: 0.02, w: 0.42, h: 0.07 },
    rect: { x: 0.5, y: 0.7, w: 0.42, h: 0.07 },
    color: '#111827',
    imageDataUrl: BLUE_PNG_1X1,
    backdropDataUrl: DARK_PNG_1X1,
  };
  assert.equal(isTextRunOccludedByAnnotations(headingRun, [moveAnn]), true);
  assert.equal(isTextRunOccludedByAnnotations(bodyRun, [moveAnn]), false);

  // Whiteout, redact, and magic-erase each occlude covered text
  const whiteoutAnn: PdfAnnotation = {
    id: 'ann-wo-1',
    pageId: 'p1',
    kind: 'whiteout',
    rect: { x: 0.07, y: 0.24, w: 0.42, h: 0.04 },
    color: '#FFFFFF',
  };
  assert.equal(isTextRunOccludedByAnnotations(bodyRun, [whiteoutAnn]), true);

  const redactAnn: PdfAnnotation = {
    id: 'ann-red-1',
    pageId: 'p1',
    kind: 'redact',
    rect: { x: 0.07, y: 0.24, w: 0.42, h: 0.04 },
    color: '#000000',
  };
  assert.equal(isTextRunOccludedByAnnotations(bodyRun, [redactAnn]), true);

  const eraseAnn: PdfAnnotation = {
    id: 'ann-erase-1',
    pageId: 'p1',
    kind: 'image',
    rect: { x: 0.07, y: 0.24, w: 0.42, h: 0.04 },
    color: '#111827',
    imageDataUrl: DARK_PNG_1X1,
  };
  assert.equal(isTextRunOccludedByAnnotations(bodyRun, [eraseAnn]), true);

  // Regular inserted image (not ann-erase-) and highlight do NOT hide text
  const regularImg: PdfAnnotation = {
    id: 'ann-img-1',
    pageId: 'p1',
    kind: 'image',
    rect: { x: 0.07, y: 0.24, w: 0.42, h: 0.04 },
    color: '#111827',
    imageDataUrl: BLUE_PNG_1X1,
  };
  const highlightAnn: PdfAnnotation = {
    id: 'ann-hl-1',
    pageId: 'p1',
    kind: 'highlight',
    rect: { x: 0.07, y: 0.24, w: 0.42, h: 0.04 },
    color: '#FACC15',
  };
  assert.equal(isTextRunOccludedByAnnotations(bodyRun, [regularImg, highlightAnn]), false);

  // Minor grazing overlap (< 45%) does NOT hide the text run
  const grazingWhiteout: PdfAnnotation = {
    id: 'ann-wo-graze',
    pageId: 'p1',
    kind: 'whiteout',
    rect: { x: 0.07, y: 0.24, w: 0.08, h: 0.04 },
    color: '#FFFFFF',
  };
  assert.equal(isTextRunOccludedByAnnotations(bodyRun, [grazingWhiteout]), false);
});

test('rotateNormalizedRectClockwise & rotateAnnotationGeometryClockwise: exact 90-degree CW mapping + 100 randomized 4x rotation identity checks', () => {
  // Top-left banner rect (x=0.05, y=0.02, w=0.40, h=0.08) -> rotates to top-right vertical strip (x=0.90, y=0.05, w=0.08, h=0.40)
  const r90 = rotateNormalizedRectClockwise({ x: 0.05, y: 0.02, w: 0.4, h: 0.08 });
  assert.ok(Math.abs(r90.x - 0.9) < 1e-9);
  assert.ok(Math.abs(r90.y - 0.05) < 1e-9);
  assert.ok(Math.abs(r90.w - 0.08) < 1e-9);
  assert.ok(Math.abs(r90.h - 0.4) < 1e-9);

  // Point (0.2, 0.1) -> (0.9, 0.2)
  const p90 = rotateNormalizedPointClockwise({ x: 0.2, y: 0.1 });
  assert.ok(Math.abs(p90.x - 0.9) < 1e-9);
  assert.ok(Math.abs(p90.y - 0.2) < 1e-9);

  // 100 randomized annotations: 4 clockwise 90-degree rotations return exact original rect, originRect, and ink points
  const rng = makeRng(314159);
  for (let i = 0; i < 100; i++) {
    const ann: PdfAnnotation = {
      id: `rot-${i}`,
      pageId: 'p1',
      kind: 'move-region',
      rect: {
        x: rng() * 0.5 + 0.02,
        y: rng() * 0.5 + 0.02,
        w: rng() * 0.35 + 0.05,
        h: rng() * 0.35 + 0.05,
      },
      originRect: {
        x: rng() * 0.5 + 0.02,
        y: rng() * 0.5 + 0.02,
        w: rng() * 0.35 + 0.05,
        h: rng() * 0.35 + 0.05,
      },
      points: [
        { x: rng(), y: rng() },
        { x: rng(), y: rng() },
      ],
      color: '#111827',
    };

    let cur = ann;
    for (let step = 0; step < 4; step++) {
      cur = rotateAnnotationGeometryClockwise(cur);
      assert.ok(cur.rect.x >= 0 && cur.rect.x + cur.rect.w <= 1 + 1e-9);
      assert.ok(cur.rect.y >= 0 && cur.rect.y + cur.rect.h <= 1 + 1e-9);
    }

    assert.ok(Math.abs(cur.rect.x - ann.rect.x) < 1e-9);
    assert.ok(Math.abs(cur.rect.y - ann.rect.y) < 1e-9);
    assert.ok(Math.abs(cur.rect.w - ann.rect.w) < 1e-9);
    assert.ok(Math.abs(cur.rect.h - ann.rect.h) < 1e-9);
    assert.ok(Math.abs(cur.originRect!.x - ann.originRect!.x) < 1e-9);
    assert.ok(Math.abs(cur.originRect!.y - ann.originRect!.y) < 1e-9);
    assert.ok(Math.abs(cur.points![0].x - ann.points![0].x) < 1e-9);
    assert.ok(Math.abs(cur.points![0].y - ann.points![0].y) < 1e-9);
  }
});

test('isDetachedMovedNativeEdit & solidRepairLayers: dragged native edit-text covers originRect without resurrecting old glyphs', () => {
  const inPlaceNative: PdfAnnotation = {
    id: 'native-inplace',
    pageId: 'p1',
    kind: 'edit-text',
    rect: { x: 0.1, y: 0.2, w: 0.4, h: 0.03 },
    originRect: { x: 0.1, y: 0.2, w: 0.4, h: 0.03 },
    backgroundColor: '#FFFFFF',
    color: '#111827',
    text: 'Edited in place',
  };
  const movedNative: PdfAnnotation = {
    id: 'native-moved',
    pageId: 'p1',
    kind: 'edit-text',
    rect: { x: 0.1, y: 0.55, w: 0.4, h: 0.03 },
    originRect: { x: 0.1, y: 0.2, w: 0.4, h: 0.03 },
    backgroundColor: '#F8FAFC',
    color: '#111827',
    text: 'Dragged down',
  };

  assert.equal(isDetachedMovedNativeEdit(inPlaceNative), false);
  assert.equal(isDetachedMovedNativeEdit(movedNative), true);

  const layers = orderAnnotationsForTwoPassExport([inPlaceNative, movedNative]);
  assert.equal(layers.solidRepairLayers.length, 1);
  assert.equal(layers.solidRepairLayers[0].annotationId, 'native-moved');
  assert.equal(layers.solidRepairLayers[0].backgroundColor, '#F8FAFC');
  assert.deepEqual(layers.solidRepairLayers[0].originRect, movedNative.originRect);
});

test('isTextRunOccludedByAnnotations: edit-text occludes its origin run so duplicate ghost edit boxes cannot stack, and deleting restores it', () => {
  const originalRun = { x: 0.08, y: 0.18, w: 0.42, h: 0.03 };
  const movedEdit: PdfAnnotation = {
    id: 'edit-moved-1',
    pageId: 'p1',
    kind: 'edit-text',
    originRect: { x: 0.08, y: 0.18, w: 0.42, h: 0.03 },
    rect: { x: 0.08, y: 0.5, w: 0.42, h: 0.03 },
    color: '#111827',
    text: 'Moved heading',
  };

  assert.equal(isTextRunOccludedByAnnotations(originalRun, [movedEdit]), true);
  assert.equal(isTextRunOccludedByAnnotations(originalRun, []), false);
});

test('rotateAnnotationGeometryClockwise: rotates rotationDeg cleanly through 90/180/270/0 for both text and edit-text', () => {
  let note: PdfAnnotation = {
    id: 'note-rot',
    pageId: 'p1',
    kind: 'text',
    rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.05 },
    color: '#111827',
    text: 'Rotated note',
  };
  const seenAngles: number[] = [];
  for (let i = 0; i < 4; i++) {
    note = rotateAnnotationGeometryClockwise(note);
    seenAngles.push(note.rotationDeg ?? -1);
  }
  assert.deepEqual(seenAngles, [90, 180, 270, 0]);
});

test('computeContainedImageRect: preserves aspect ratio and centers signatures/images inside arbitrary boxes', () => {
  const wide = computeContainedImageRect(10, 20, 100, 100, 400, 100);
  assert.equal(wide.x, 10);
  assert.equal(wide.y, 57.5);
  assert.equal(wide.width, 100);
  assert.equal(wide.height, 25);

  const tall = computeContainedImageRect(0, 0, 200, 100, 50, 100);
  assert.equal(tall.x, 75);
  assert.equal(tall.y, 0);
  assert.equal(tall.width, 50);
  assert.equal(tall.height, 100);
});


