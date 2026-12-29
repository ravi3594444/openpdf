import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  buildMarginDeltaBox,
  buildPresetCanvasDeltaBox,
  composeCanvasBox,
  computeDeltaBoxBetweenCanvasBoxes,
  computeEmbeddedPagePlacementPdf,
  computeUpdatedCropDraftRect,
  getEffectivePageDimensions,
  getPageTextRunsCacheKey,
  isIdentityCanvasBox,
  mapSourceRectToCanvasBox,
  remapAnnotationForDeltaBox,
  remapNormalizedPointForDeltaBox,
  remapTextRunsForDeltaBox,
  rotateCanvasBoxClockwise,
  type PageSizePresetId,
} from './pageCanvas';
import { buildExportedPdf, createSampleContractPdf } from './pdfEngine';
import { computeNativeCanvasEditLayout } from './canvasEditOverlay';
import { rotateAnnotationGeometryClockwise } from './moveRegion';
import type { ExtractedTextRun, PageCanvasBox, PdfAnnotation, PdfPageItem } from './types';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('identity canvasBox preserves backward-compatible cache keys and exact display dimensions', () => {
  const page: PdfPageItem = {
    id: 'p1',
    sourceId: 's1',
    sourcePageIndex: 0,
    rotation: 0,
    widthPt: 612,
    heightPt: 792,
  };
  assert.equal(isIdentityCanvasBox(page.canvasBox), true);
  assert.equal(getPageTextRunsCacheKey(page), 'p1:0');
  assert.deepEqual(getEffectivePageDimensions(page), { width: 612, height: 792 });

  const cropped: PdfPageItem = {
    ...page,
    canvasBox: { x: 0.1, y: 0.1, w: 0.8, h: 0.5, fillColor: '#FFFFFF' },
  };
  assert.equal(isIdentityCanvasBox(cropped.canvasBox), false);
  assert.notEqual(getPageTextRunsCacheKey(cropped), 'p1:0');
  const dims = getEffectivePageDimensions(cropped);
  assert.ok(Math.abs(dims.width - 489.6) < 0.05);
  assert.ok(Math.abs(dims.height - 396) < 0.05);
});

test('buildMarginDeltaBox expands outward for positive margins and trims inward for negative margins', () => {
  const expand = buildMarginDeltaBox(612, 792, { top: 48, right: 48, bottom: 48, left: 48 });
  assert.ok(expand);
  const composed = composeCanvasBox(undefined, expand, 612, 792, '#101010');
  assert.ok(composed);
  assert.equal(composed.fillColor, '#101010');
  const dims = getEffectivePageDimensions({
    widthPt: 612,
    heightPt: 792,
    rotation: 0,
    canvasBox: composed,
  });
  assert.ok(Math.abs(dims.width - 708) < 0.05);
  assert.ok(Math.abs(dims.height - 888) < 0.05);

  // Over-trimming past 36pt minimum rejects cleanly
  const impossible = buildMarginDeltaBox(100, 100, { top: -40, bottom: -40, left: 0, right: 0 });
  assert.equal(impossible, null);
});

test('buildPresetCanvasDeltaBox produces exact target aspect ratios without squishing content', () => {
  const presets: Array<{ id: PageSizePresetId; expectedAspect: number }> = [
    { id: 'letter', expectedAspect: 612 / 792 },
    { id: 'a4', expectedAspect: 595.28 / 841.89 },
    { id: 'square', expectedAspect: 1 },
    { id: '16:9', expectedAspect: 16 / 9 },
  ];

  for (const { id, expectedAspect } of presets) {
    const delta = buildPresetCanvasDeltaBox(612, 792, id);
    const box = composeCanvasBox(undefined, delta, 612, 792, '#FFFFFF');
    const dims = getEffectivePageDimensions({
      widthPt: 612,
      heightPt: 792,
      rotation: 0,
      canvasBox: box,
    });
    const actualAspect = dims.width / dims.height;
    assert.ok(
      Math.abs(actualAspect - expectedAspect) < 0.005,
      `Preset ${id}: expected aspect ${expectedAspect}, got ${actualAspect}`
    );
    // Centered symmetrically
    assert.ok(Math.abs(delta.x * 2 + (delta.w - 1)) < 1e-6);
    assert.ok(Math.abs(delta.y * 2 + (delta.h - 1)) < 1e-6);
  }
});

test('100 randomized 4x clockwise rotations restore exact canvasBox (both crop and expanded margins)', () => {
  const rng = mulberry32(202604);
  for (let i = 0; i < 100; i++) {
    const isExpand = i % 2 === 0;
    const original: PageCanvasBox = isExpand
      ? {
          x: -0.05 - rng() * 0.3,
          y: -0.05 - rng() * 0.3,
          w: 1.15 + rng() * 0.6,
          h: 1.15 + rng() * 0.6,
          fillColor: '#111827',
        }
      : {
          x: rng() * 0.35,
          y: rng() * 0.35,
          w: 0.2 + rng() * 0.4,
          h: 0.2 + rng() * 0.4,
          fillColor: '#FFFFFF',
        };

    let cur: PageCanvasBox | undefined = original;
    for (let r = 0; r < 4; r++) {
      cur = rotateCanvasBoxClockwise(cur);
    }
    assert.ok(cur);
    assert.ok(Math.abs(cur.x - original.x) < 1e-9);
    assert.ok(Math.abs(cur.y - original.y) < 1e-9);
    assert.ok(Math.abs(cur.w - original.w) < 1e-9);
    assert.ok(Math.abs(cur.h - original.h) < 1e-9);
    assert.equal(cur.fillColor, original.fillColor);
  }
});

test('200 randomized crop -> expand -> reset cycles keep annotations & ink strokes pixel-locked', () => {
  const rng = mulberry32(998877);
  for (let trial = 0; trial < 200; trial++) {
    const srcW = 612;
    const srcH = 792;

    // A point inside the central region of the page
    const origAnn: PdfAnnotation = {
      id: `a-${trial}`,
      pageId: 'p1',
      kind: 'move-region',
      rect: { x: 0.32 + rng() * 0.1, y: 0.32 + rng() * 0.1, w: 0.14, h: 0.08 },
      originRect: { x: 0.25, y: 0.25, w: 0.14, h: 0.08 },
      points: [
        { x: 0.35, y: 0.35 },
        { x: 0.42, y: 0.4 },
      ],
      color: '#111827',
    };

    // Step 1: Crop inward (still covers central region [0.25..0.56])
    const d1 = {
      x: 0.05 + rng() * 0.12,
      y: 0.05 + rng() * 0.12,
      w: 0.65 + rng() * 0.15,
      h: 0.65 + rng() * 0.15,
    };
    const box1 = composeCanvasBox(undefined, d1, srcW, srcH, '#FFFFFF');
    assert.ok(box1);
    const actualD1 = computeDeltaBoxBetweenCanvasBoxes(undefined, box1);
    const ann1 = remapAnnotationForDeltaBox(origAnn, actualD1);
    assert.ok(ann1, `trial ${trial}: central annotation must survive crop`);

    // Step 2: Expand margins outward
    const d2 = buildMarginDeltaBox(srcW * box1.w, srcH * box1.h, {
      top: 24 + Math.round(rng() * 60),
      right: 16 + Math.round(rng() * 48),
      bottom: 24 + Math.round(rng() * 60),
      left: 16 + Math.round(rng() * 48),
    });
    assert.ok(d2);
    const box2 = composeCanvasBox(box1, d2, srcW, srcH, '#0B0F19');
    assert.ok(box2);
    const actualD2 = computeDeltaBoxBetweenCanvasBoxes(box1, box2);
    const ann2 = remapAnnotationForDeltaBox(ann1, actualD2);
    assert.ok(ann2);

    // Verify physical position in source coordinates is invariant after crop + expand!
    const physX = (box2.x + ann2.rect.x * box2.w) * srcW;
    const physY = (box2.y + ann2.rect.y * box2.h) * srcH;
    const physW = ann2.rect.w * box2.w * srcW;
    const physH = ann2.rect.h * box2.h * srcH;
    assert.ok(Math.abs(physX - origAnn.rect.x * srcW) < 1e-6);
    assert.ok(Math.abs(physY - origAnn.rect.y * srcH) < 1e-6);
    assert.ok(Math.abs(physW - origAnn.rect.w * srcW) < 1e-6);
    assert.ok(Math.abs(physH - origAnn.rect.h * srcH) < 1e-6);

    // Step 3: Reset back to full original page -> annotation returns to exact original normalized rect!
    const resetDelta = computeDeltaBoxBetweenCanvasBoxes(box2, undefined);
    const annReset = remapAnnotationForDeltaBox(ann2, resetDelta);
    assert.ok(annReset);
    assert.ok(Math.abs(annReset.rect.x - origAnn.rect.x) < 1e-6);
    assert.ok(Math.abs(annReset.rect.y - origAnn.rect.y) < 1e-6);
    assert.ok(Math.abs(annReset.rect.w - origAnn.rect.w) < 1e-6);
    assert.ok(Math.abs(annReset.rect.h - origAnn.rect.h) < 1e-6);
    assert.ok(annReset.points);
    assert.ok(Math.abs(annReset.points[0].x - origAnn.points![0].x) < 1e-6);
    assert.ok(Math.abs(annReset.points[1].y - origAnn.points![1].y) < 1e-6);
  }
});

test('annotations completely outside crop area are pruned while text runs map baselineY accurately', () => {
  const topHeaderAnn: PdfAnnotation = {
    id: 'hdr',
    pageId: 'p1',
    kind: 'text',
    rect: { x: 0.1, y: 0.01, w: 0.3, h: 0.04 },
    color: '#111827',
    text: 'Header',
  };
  const cropOutTop = { x: 0, y: 0.15, w: 1, h: 0.7 };
  assert.equal(remapAnnotationForDeltaBox(topHeaderAnn, cropOutTop), null);

  const runs: ExtractedTextRun[] = [
    {
      id: 'r-top',
      text: 'TOP BANNER',
      rect: { x: 0.05, y: 0.02, w: 0.4, h: 0.03 },
      fontSizePt: 13,
      baselineY: 0.045,
    },
    {
      id: 'r-mid',
      text: '1. Scope of Consulting',
      rect: { x: 0.08, y: 0.25, w: 0.5, h: 0.03 },
      fontSizePt: 15,
      baselineY: 0.275,
    },
  ];
  const mappedRuns = remapTextRunsForDeltaBox(runs, cropOutTop);
  assert.equal(mappedRuns.length, 1);
  assert.equal(mappedRuns[0].id, 'r-mid');
  // Physical font size stays 15pt (never distorted by crop!)
  assert.equal(mappedRuns[0].fontSizePt, 15);
  assert.ok(Math.abs(mappedRuns[0].rect.y - (0.25 - 0.15) / 0.7) < 1e-6);
  assert.ok(Math.abs((mappedRuns[0].baselineY ?? 0) - (0.275 - 0.15) / 0.7) < 1e-6);

  // AcroForm hitbox mapping drops cropped-out field
  assert.equal(mapSourceRectToCanvasBox({ x: 0.1, y: 0.01, w: 0.2, h: 0.03 }, cropOutTop), null);
});

test('interactive crop handles clamp safely to page bounds and minimum 36pt size', () => {
  const initial = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  const draggedTooFar = computeUpdatedCropDraftRect({
    initialRect: initial,
    handle: 'nw',
    dx: 0.95,
    dy: 0.95,
    pageWidthPt: 612,
    pageHeightPt: 792,
  });
  assert.ok(draggedTooFar.w * 612 >= 35.9);
  assert.ok(draggedTooFar.h * 792 >= 35.9);

  const panned = computeUpdatedCropDraftRect({
    initialRect: { x: 0.2, y: 0.2, w: 0.4, h: 0.4 },
    handle: 'move',
    dx: 0.9,
    dy: -0.9,
    pageWidthPt: 612,
    pageHeightPt: 792,
  });
  assert.ok(Math.abs(panned.x - 0.6) < 1e-6);
  assert.ok(Math.abs(panned.y - 0) < 1e-6);
  assert.ok(Math.abs(panned.w - 0.4) < 1e-6);
  assert.ok(Math.abs(panned.h - 0.4) < 1e-6);
});

test('computeEmbeddedPagePlacementPdf maps crop & expand exact PDF bottom-left coordinates', () => {
  // Crop top half: y=0, h=0.5 -> drawY = -0.5 * srcH
  const topHalf = computeEmbeddedPagePlacementPdf(612, 792, { x: 0, y: 0, w: 1, h: 0.5 });
  assert.equal(topHalf.outWidthPt, 612);
  assert.equal(topHalf.outHeightPt, 396);
  assert.equal(topHalf.drawX, 0);
  assert.equal(topHalf.drawY, -396);

  // Expand 10% all sides: x=-0.1, y=-0.1, w=1.2, h=1.2 -> centered at (+61.2, +79.2)
  const padded = computeEmbeddedPagePlacementPdf(612, 792, { x: -0.1, y: -0.1, w: 1.2, h: 1.2 });
  assert.ok(Math.abs(padded.outWidthPt - 734.4) < 1e-4);
  assert.ok(Math.abs(padded.outHeightPt - 950.4) < 1e-4);
  assert.ok(Math.abs(padded.drawX - 61.2) < 1e-4);
  assert.ok(Math.abs(padded.drawY - 79.2) < 1e-4);

  // Point remap sanity
  const p = remapNormalizedPointForDeltaBox({ x: 0.5, y: 0.5 }, { x: -0.1, y: -0.1, w: 1.2, h: 1.2 });
  assert.ok(Math.abs(p.x - 0.5) < 1e-6);
  assert.ok(Math.abs(p.y - 0.5) < 1e-6);
});

test('buildExportedPdf round-trip preserves exact vector page sizes for cropped and margin-expanded pages', async () => {
  const sampleBytes = await createSampleContractPdf();
  const cropBox: PageCanvasBox = { x: 0.05, y: 0.1, w: 0.85, h: 0.6, fillColor: '#FFFFFF' };
  const expandBox: PageCanvasBox = { x: -0.1, y: -0.1, w: 1.2, h: 1.2, fillColor: '#0B0F19' };

  const pages: PdfPageItem[] = [
    {
      id: 'p1',
      sourceId: 'src-1',
      sourcePageIndex: 0,
      rotation: 0,
      widthPt: 612,
      heightPt: 792,
      canvasBox: cropBox,
    },
    {
      id: 'p2',
      sourceId: 'src-1',
      sourcePageIndex: 1,
      rotation: 0,
      widthPt: 612,
      heightPt: 792,
      canvasBox: expandBox,
    },
    {
      id: 'p3',
      sourceId: 'src-1',
      sourcePageIndex: -1,
      rotation: 0,
      widthPt: 612,
      heightPt: 792,
      canvasBox: expandBox,
    },
  ];

  const outBytes = await buildExportedPdf({
    pages,
    sourceFiles: { 'src-1': sampleBytes },
    annotations: [
      {
        id: 'ann-1',
        pageId: 'p1',
        kind: 'text',
        rect: { x: 0.2, y: 0.2, w: 0.3, h: 0.08 },
        text: 'Cropped note',
        fontSize: 12,
        color: '#111827',
      },
    ],
    metadata: {
      title: 'Cropped Test',
      author: '',
      subject: '',
      creator: '',
      producer: '',
      keywords: '',
    },
    scrubMetadata: true,
  });

  const outDoc = await PDFDocument.load(outBytes);
  assert.equal(outDoc.getPageCount(), 3);

  const s1 = outDoc.getPage(0).getSize();
  assert.ok(Math.abs(s1.width - 612 * 0.85) < 0.5, `Page 1 width ${s1.width}`);
  assert.ok(Math.abs(s1.height - 792 * 0.6) < 0.5, `Page 1 height ${s1.height}`);

  const s2 = outDoc.getPage(1).getSize();
  assert.ok(Math.abs(s2.width - 612 * 1.2) < 0.5, `Page 2 width ${s2.width}`);
  assert.ok(Math.abs(s2.height - 792 * 1.2) < 0.5, `Page 2 height ${s2.height}`);

  const s3 = outDoc.getPage(2).getSize();
  assert.ok(Math.abs(s3.width - 612 * 1.2) < 0.5, `Blank padded page width ${s3.width}`);
  assert.ok(Math.abs(s3.height - 792 * 1.2) < 0.5, `Blank padded page height ${s3.height}`);
});

test('crop then expand margins locks sourceClip so cropped-out banner/taskbar never resurrects', () => {
  // Crop out top 15% banner and bottom 15% taskbar
  const cropped = composeCanvasBox(
    undefined,
    { x: 0, y: 0.15, w: 1, h: 0.7 },
    612,
    792,
    '#101010'
  );
  assert.ok(cropped);
  assert.ok(cropped.sourceClip);
  assert.ok(Math.abs(cropped.sourceClip.y - 0.15) < 1e-6);
  assert.ok(Math.abs(cropped.sourceClip.h - 0.7) < 1e-6);

  // Now expand margins +60pt on all 4 sides — box expands beyond [0.15..0.85], but sourceClip stays locked!
  const expandDelta = buildMarginDeltaBox(612, 792 * 0.7, {
    top: 60,
    right: 60,
    bottom: 60,
    left: 60,
  });
  assert.ok(expandDelta);
  const expanded = composeCanvasBox(cropped, expandDelta, 612, 792, '#101010');
  assert.ok(expanded);
  assert.ok(expanded.sourceClip);
  assert.ok(Math.abs(expanded.sourceClip.y - 0.15) < 1e-6);
  assert.ok(Math.abs(expanded.sourceClip.h - 0.7) < 1e-6);

  // Cropped-out top header text run at y=0.04 MUST remain pruned even though expanded box covers y=0.04!
  assert.ok(expanded.y < 0.1);
  const runs: ExtractedTextRun[] = [
    {
      id: 'cropped-banner',
      text: 'CROPPED HEADER',
      rect: { x: 0.1, y: 0.04, w: 0.5, h: 0.03 },
      fontSizePt: 13,
      baselineY: 0.065,
    },
    {
      id: 'visible-body',
      text: 'VISIBLE BODY',
      rect: { x: 0.1, y: 0.4, w: 0.5, h: 0.03 },
      fontSizePt: 11,
      baselineY: 0.425,
    },
  ];
  const mapped = remapTextRunsForDeltaBox(runs, expanded);
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].id, 'visible-body');

  // 4x clockwise rotation preserves sourceClip identically
  let cur: PageCanvasBox | undefined = expanded;
  for (let i = 0; i < 4; i++) {
    cur = rotateCanvasBoxClockwise(cur);
  }
  assert.ok(cur?.sourceClip);
  assert.ok(Math.abs(cur.sourceClip.y - 0.15) < 1e-9);
  assert.ok(Math.abs(cur.sourceClip.h - 0.7) < 1e-9);
});

test('rotated edit-text annotations track rotationDeg 0->90->180->270->0 and keep full line width in localW', () => {
  let ann: PdfAnnotation = {
    id: 'ed-1',
    pageId: 'p1',
    kind: 'edit-text',
    rect: { x: 0.08, y: 0.12, w: 0.56, h: 0.03 },
    text: '1. Scope of Cropped & Padded Tooling',
    fontSize: 15,
    color: '#111827',
  };

  ann = rotateAnnotationGeometryClockwise(ann);
  assert.equal(ann.rotationDeg, 90);
  // After 90° CW rotation, rect becomes vertical strip (narrow w, tall h), so localW must equal coverH!
  const layout90 = computeNativeCanvasEditLayout({
    ann,
    cssWidth: 800,
    cssHeight: 600,
    zoom: 1,
  });
  assert.equal(layout90.rotDeg, 90);
  assert.ok(layout90.localW > 300, `Expected full rotated line width > 300px, got ${layout90.localW}`);
  assert.ok(layout90.maxTextWidthPx > 300);

  ann = rotateAnnotationGeometryClockwise(ann);
  assert.equal(ann.rotationDeg, 180);
  ann = rotateAnnotationGeometryClockwise(ann);
  assert.equal(ann.rotationDeg, 270);
  ann = rotateAnnotationGeometryClockwise(ann);
  assert.equal(ann.rotationDeg, 0);
});


