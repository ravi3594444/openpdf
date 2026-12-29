import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_EDITOR_ZOOM,
  MIN_EDITOR_ZOOM,
  areSnapRectsEquivalent,
  computeAutoFitZoomForContainer,
  computeDragTranslatePx,
  computeInitialDocumentZoom,
  computeSmoothWheelZoom,
  shouldDebounceZoomRerender,
} from './smoothInteraction';

test('computeSmoothWheelZoom scales finely for trackpad pinch and smoothly for mouse wheel within bounds', () => {
  const fineIn = computeSmoothWheelZoom(1.0, -12);
  assert.ok(fineIn > 1.0 && fineIn < 1.025, `expected fine pinch step, got ${fineIn}`);

  const notchIn = computeSmoothWheelZoom(1.0, -100);
  assert.ok(notchIn >= 1.1 && notchIn <= 1.14, `expected ~12% wheel notch, got ${notchIn}`);

  const notchOut = computeSmoothWheelZoom(1.0, 100);
  assert.ok(notchOut >= 0.87 && notchOut <= 0.91, `expected smooth zoom out, got ${notchOut}`);

  assert.equal(computeSmoothWheelZoom(3.95, -500), MAX_EDITOR_ZOOM);
  assert.equal(computeSmoothWheelZoom(0.26, 500), MIN_EDITOR_ZOOM);
  assert.equal(computeSmoothWheelZoom(1.1, 0), 1.1);
});

test('computeInitialDocumentZoom fills desktop canvas comfortably without clipping wide documents', () => {
  const desktopLetter = computeInitialDocumentZoom({
    pageWidthPt: 612,
    containerWidthPx: 940,
    isMobile: false,
  });
  assert.ok(desktopLetter >= 1.35 && desktopLetter <= 1.5, `expected comfortable desktop fill, got ${desktopLetter}`);

  const ultrawideLetter = computeInitialDocumentZoom({
    pageWidthPt: 612,
    containerWidthPx: 1800,
    isMobile: false,
  });
  assert.equal(ultrawideLetter, 1.65);

  const wideScreenshot = computeInitialDocumentZoom({
    pageWidthPt: 1440,
    containerWidthPx: 940,
    isMobile: false,
  });
  assert.ok(wideScreenshot >= 0.55 && wideScreenshot <= 0.65);
});

test('computeAutoFitZoomForContainer ignores collapsed 0px iframes and refits cleanly when expanded to desktop', () => {
  // Collapsed iframe mount (0px / 180px) must NEVER produce a 39% zoom override
  assert.equal(
    computeAutoFitZoomForContainer({
      pageWidthPt: 612,
      containerWidthPx: 0,
      viewportWidthPx: 0,
      isAutoZoomEnabled: true,
      currentZoom: 1.35,
    }),
    null
  );
  assert.equal(
    computeAutoFitZoomForContainer({
      pageWidthPt: 612,
      containerWidthPx: 180,
      viewportWidthPx: 200,
      isAutoZoomEnabled: true,
      currentZoom: 1.35,
    }),
    null
  );

  // Expanding from narrow preview (0.39) to desktop 1440px refits comfortably
  const expanded = computeAutoFitZoomForContainer({
    pageWidthPt: 612,
    containerWidthPx: 940,
    viewportWidthPx: 1440,
    isAutoZoomEnabled: true,
    currentZoom: 0.39,
  });
  assert.ok(expanded !== null && expanded >= 1.35 && expanded <= 1.5, `expected desktop refit, got ${expanded}`);

  // Manual zoom disables automatic overrides
  assert.equal(
    computeAutoFitZoomForContainer({
      pageWidthPt: 612,
      containerWidthPx: 940,
      viewportWidthPx: 1440,
      isAutoZoomEnabled: false,
      currentZoom: 0.85,
    }),
    null
  );
});

test('areSnapRectsEquivalent prevents redundant hover re-renders when cursor stays on same element', () => {
  const a = { kind: 'filled-element', rectNorm: { x: 0.14, y: 0.38, w: 0.06, h: 0.08 } };
  const jitter = { kind: 'filled-element', rectNorm: { x: 0.1408, y: 0.3795, w: 0.0604, h: 0.0802 } };
  const moved = { kind: 'filled-element', rectNorm: { x: 0.22, y: 0.38, w: 0.06, h: 0.08 } };
  const diffKind = { kind: 'bordered-card', rectNorm: { x: 0.14, y: 0.38, w: 0.06, h: 0.08 } };

  assert.equal(areSnapRectsEquivalent(null, null), true);
  assert.equal(areSnapRectsEquivalent(a, null), false);
  assert.equal(areSnapRectsEquivalent(a, jitter), true);
  assert.equal(areSnapRectsEquivalent(a, moved), false);
  assert.equal(areSnapRectsEquivalent(a, diffKind), false);
});

test('shouldDebounceZoomRerender debounces only zoom changes on already-painted pages', () => {
  assert.equal(
    shouldDebounceZoomRerender({
      prevStructuralKey: 'p1:src:0:0:none',
      nextStructuralKey: 'p1:src:0:0:none',
      hasPaintedCanvas: true,
    }),
    true
  );
  // First paint or structural change (rotation/crop/new source) renders immediately
  assert.equal(
    shouldDebounceZoomRerender({
      prevStructuralKey: null,
      nextStructuralKey: 'p1:src:0:0:none',
      hasPaintedCanvas: false,
    }),
    false
  );
  assert.equal(
    shouldDebounceZoomRerender({
      prevStructuralKey: 'p1:src:0:0:none',
      nextStructuralKey: 'p1:src:0:90:none',
      hasPaintedCanvas: true,
    }),
    false
  );
});

test('computeDragTranslatePx computes exact GPU translate3d pixel deltas', () => {
  const { dxPx, dyPx } = computeDragTranslatePx({
    initialRect: { x: 0.2, y: 0.3, w: 0.1, h: 0.1 },
    liveRect: { x: 0.45, y: 0.2, w: 0.1, h: 0.1 },
    pageWidthPx: 800,
    pageHeightPx: 1000,
  });
  assert.ok(Math.abs(dxPx - 200) < 1e-6);
  assert.ok(Math.abs(dyPx - -100) < 1e-6);
});
