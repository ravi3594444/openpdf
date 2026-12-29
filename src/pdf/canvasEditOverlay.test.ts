import assert from 'node:assert/strict';
import test from 'node:test';
import { computeNativeCanvasEditLayout } from './canvasEditOverlay';
import type { PdfAnnotation } from './types';

test('computeNativeCanvasEditLayout locks first line to exact PDF baseline and left origin even after box expands', () => {
  const baseAnn: PdfAnnotation = {
    id: 'edit-1',
    pageId: 'p1',
    kind: 'edit-text',
    rect: { x: 0.075, y: 0.16, w: 0.72, h: 0.02 },
    text: 'and Meridian Digital Group LLC ("Client")',
    fontSize: 10.5,
    fontFamily: 'sans',
    fontWeight: 'normal',
    fontWeightNumeric: 400,
    fontStyle: 'normal',
    fontScaleX: 1,
    matchedFontCss: 'Helvetica, Arial, "Liberation Sans", sans-serif',
    color: '#2E3645',
    backgroundColor: '#FFFFFF',
    isOcrEdit: false,
    nativeTextGeometry: {
      baselineOffsetPt: 9.8,
      textOffsetXPt: 1.5,
    },
  };

  const cssWidth = 612 * 1.1;
  const cssHeight = 792 * 1.1;
  const layout1 = computeNativeCanvasEditLayout({
    ann: baseAnn,
    cssWidth,
    cssHeight,
    zoom: 1.1,
  });

  // Exact 10.5pt * 1.1 zoom = 11.55px (no integer rounding or size jump!)
  assert.ok(Math.abs(layout1.fontSizePx - 11.55) < 0.001);
  assert.ok(Math.abs(layout1.firstBaselineY - (layout1.coverY + 9.8 * 1.1)) < 0.001);
  assert.ok(Math.abs(layout1.textX - (layout1.coverX + 1.5 * 1.1)) < 0.001);

  // Now widen and vertically expand the annotation box (simulating typing extra words + newline)
  const expandedAnn: PdfAnnotation = {
    ...baseAnn,
    rect: { ...baseAnn.rect, w: 0.88, h: 0.06 },
  };
  const layout2 = computeNativeCanvasEditLayout({
    ann: expandedAnn,
    cssWidth,
    cssHeight,
    zoom: 1.1,
  });

  // First line baseline and left start MUST remain 100% locked at the exact same sub-pixel coordinates!
  assert.equal(layout2.firstBaselineY, layout1.firstBaselineY);
  assert.equal(layout2.textX, layout1.textX);
  assert.equal(layout2.fontSizePx, layout1.fontSizePx);
});

test('computeNativeCanvasEditLayout preserves fontScaleX and adjusts maxTextWidthPx in unscaled space', () => {
  const ann: PdfAnnotation = {
    id: 'edit-2',
    pageId: 'p1',
    kind: 'edit-text',
    rect: { x: 0.1, y: 0.2, w: 0.5, h: 0.025 },
    text: 'Calibrated width line',
    fontSize: 9.5,
    fontScaleX: 0.92,
    color: '#111827',
    nativeTextGeometry: {
      baselineOffsetPt: 8.6,
      textOffsetXPt: 1.2,
    },
  };

  const layout = computeNativeCanvasEditLayout({
    ann,
    cssWidth: 612,
    cssHeight: 792,
    zoom: 1,
  });

  assert.equal(layout.fontScaleX, 0.92);
  assert.equal(layout.fontSizePx, 9.5);
  // With scaleX < 1, unscaled wrap width should be wider by 1/0.92 so line doesn't prematurely wrap
  assert.ok(layout.maxTextWidthPx > layout.coverW);
});

test('computeNativeCanvasEditLayout honors custom paragraph lineHeightRatio', () => {
  const ann: PdfAnnotation = {
    id: 'edit-para-1',
    pageId: 'p1',
    kind: 'edit-text',
    rect: { x: 0.08, y: 0.14, w: 0.78, h: 0.06 },
    text: 'First line of paragraph and second line wrapping inside column bounds.',
    fontSize: 10.5,
    fontScaleX: 1,
    color: '#2E3645',
    nativeTextGeometry: {
      baselineOffsetPt: 9.2,
      textOffsetXPt: 1.5,
      lineHeightRatio: 1.43,
      isParagraph: true,
    },
  };

  const layout = computeNativeCanvasEditLayout({
    ann,
    cssWidth: 612 * 1.1,
    cssHeight: 792 * 1.1,
    zoom: 1.1,
  });

  const expectedLineHeightPx = 10.5 * 1.1 * 1.43;
  assert.ok(Math.abs(layout.lineHeightPx - expectedLineHeightPx) < 0.001);
});
