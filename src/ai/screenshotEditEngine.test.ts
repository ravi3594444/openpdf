import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGlyphDilatedInpaintMask,
  computeAlignedOcrEditRect,
  computeAlignedPatchLayoutPx,
  detectEnclosingUiContainer,
  detectTextRunAlignment,
  extractImageFileFromClipboardData,
  isEditableKeyboardTarget,
  shouldUpgradeBackdropWithMigan,
} from './screenshotEditEngine';

test('extractImageFileFromClipboardData extracts PNG screenshot and ignores text-only clipboard', () => {
  const fakePng = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'image.png', {
    type: 'image/png',
  });
  const extracted = extractImageFileFromClipboardData(
    {
      items: [
        { kind: 'string', type: 'text/plain', getAsFile: () => null },
        { kind: 'file', type: 'image/png', getAsFile: () => fakePng },
      ],
    },
    new Date(2026, 11, 27, 9, 15, 30)
  );
  assert.ok(extracted);
  assert.equal(extracted.name, 'screenshot-2026-12-27-091530.png');
  assert.equal(extracted.type, 'image/png');

  const textOnly = extractImageFileFromClipboardData({
    items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
  });
  assert.equal(textOnly, null);
  assert.equal(isEditableKeyboardTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableKeyboardTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableKeyboardTarget({ tagName: 'DIV', isContentEditable: false }), false);
});

test('detectEnclosingUiContainer finds blue pill button boundaries and classifies centered button text', () => {
  const W = 200;
  const H = 80;
  const rgba = new Uint8ClampedArray(W * H * 4);
  // White page background
  for (let i = 0; i < W * H; i++) {
    rgba[i * 4] = 255;
    rgba[i * 4 + 1] = 255;
    rgba[i * 4 + 2] = 255;
    rgba[i * 4 + 3] = 255;
  }
  // Blue button at x=[30..130], y=[20..60] (intentionally off-center on page to test container centering!)
  for (let y = 20; y <= 60; y++) {
    for (let x = 30; x <= 130; x++) {
      const p = (y * W + x) * 4;
      rgba[p] = 37;
      rgba[p + 1] = 99;
      rgba[p + 2] = 235;
      rgba[p + 3] = 255;
    }
  }
  // Centered white label "Save" inside button at x=[60..100], y=[34..46]
  const container = detectEnclosingUiContainer({
    canvasRgba: rgba,
    canvasW: W,
    canvasH: H,
    inkRectPx: { x: 60, y: 34, w: 40, h: 12 },
    bgRgb: [37, 99, 235],
  });

  assert.equal(container.found, true);
  assert.ok(Math.abs(container.rectPx.x - 30) <= 2);
  assert.ok(Math.abs(container.rectPx.w - 101) <= 3);
  assert.ok(Math.abs(container.leftGapPx - container.rightGapPx) <= 2);

  const align = detectTextRunAlignment({
    run: { id: 'btn-1', text: 'Save', rect: { x: 60 / W, y: 34 / H, w: 40 / W, h: 12 / H } },
    allRuns: [],
    enclosingContainer: container,
  });
  assert.equal(align, 'center');
});

test('detectTextRunAlignment identifies right-aligned invoice column, centered heading, and left body', () => {
  const runs = [
    // Centered title
    { id: 'h1', text: 'INVOICE SUMMARY', rect: { x: 0.35, y: 0.08, w: 0.30, h: 0.03 } },
    // Left column labels
    { id: 'l1', text: 'Subtotal', rect: { x: 0.12, y: 0.24, w: 0.12, h: 0.02 } },
    { id: 'l2', text: 'Sales Tax (8%)', rect: { x: 0.12, y: 0.29, w: 0.18, h: 0.02 } },
    // Right column flush-right numbers (shared right edge 0.88, different widths)
    { id: 'r1', text: '$1,240.00', rect: { x: 0.76, y: 0.24, w: 0.12, h: 0.02 } },
    { id: 'r2', text: '$99.20', rect: { x: 0.80, y: 0.29, w: 0.08, h: 0.02 } },
  ];

  assert.equal(detectTextRunAlignment({ run: runs[0], allRuns: runs }), 'center');
  assert.equal(detectTextRunAlignment({ run: runs[1], allRuns: runs }), 'left');
  assert.equal(detectTextRunAlignment({ run: runs[3], allRuns: runs }), 'right');
  assert.equal(detectTextRunAlignment({ run: runs[4], allRuns: runs }), 'right');
});

test('computeAlignedOcrEditRect & computeAlignedPatchLayoutPx preserve left, right, and center anchors cleanly', () => {
  const originRect = { x: 0.4, y: 0.2, w: 0.2, h: 0.04 };

  // Right-aligned longer text grows leftward while keeping right edge fixed at 0.60
  const rightExpanded = computeAlignedOcrEditRect({
    originRect,
    inkOffsetXFrac: 0.05,
    inkWFrac: 0.9,
    measuredNewTextWidthNorm: 0.28,
    alignment: 'right',
  });
  assert.ok(rightExpanded.x < originRect.x);
  assert.ok(Math.abs(rightExpanded.x + rightExpanded.w - (originRect.x + originRect.w)) < 1e-6);

  const rightLayout = computeAlignedPatchLayoutPx({
    rect: rightExpanded,
    originRect,
    inkOffsetXFrac: 0.05,
    inkWFrac: 0.9,
    patchW: 300,
    originPatchW: 200,
    newTextWidthPx: 270,
    alignment: 'right',
  });
  // Origin backdrop sits on the right side of the expanded patch (originDestX > 0)
  assert.ok(rightLayout.originDestX > 50);
  // Text right edge lands cleanly on the original ink right edge
  const expectedRightEdge = rightLayout.originDestX + 0.95 * 200;
  assert.ok(Math.abs(rightLayout.textDrawX + 270 - expectedRightEdge) <= 2);

  // Center-aligned longer text grows symmetrically left & right
  const centerExpanded = computeAlignedOcrEditRect({
    originRect,
    inkOffsetXFrac: 0.05,
    inkWFrac: 0.9,
    measuredNewTextWidthNorm: 0.30,
    alignment: 'center',
  });
  const originCenter = originRect.x + originRect.w * 0.5;
  const newCenter = centerExpanded.x + centerExpanded.w * 0.5;
  assert.ok(Math.abs(newCenter - originCenter) < 0.005);
  assert.ok(centerExpanded.w > originRect.w);
});

test('shouldUpgradeBackdropWithMigan distinguishes smooth gradient UI from noisy textured photo', () => {
  const W = 64;
  const H = 40;
  // Smooth linear gradient card -> should NOT trigger MI-GAN
  const smooth = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      smooth[p] = 220 + Math.round((x / W) * 20);
      smooth[p + 1] = 228;
      smooth[p + 2] = 240;
      smooth[p + 3] = 255;
    }
  }
  const smoothRes = shouldUpgradeBackdropWithMigan({
    cropRgba: smooth,
    cropW: W,
    cropH: H,
    inkRectInCrop: { x: 16, y: 12, w: 32, h: 14 },
  });
  assert.equal(smoothRes.shouldUpgrade, false);

  // High-frequency textured photo pattern -> SHOULD trigger MI-GAN
  const textured = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      const checker = ((x + y) % 2 === 0 ? 55 : 195) + ((x * 7 + y * 13) % 40);
      textured[p] = checker;
      textured[p + 1] = (checker + 40) % 255;
      textured[p + 2] = (checker + 90) % 255;
      textured[p + 3] = 255;
    }
  }
  const texRes = shouldUpgradeBackdropWithMigan({
    cropRgba: textured,
    cropW: W,
    cropH: H,
    inkRectInCrop: { x: 16, y: 12, w: 32, h: 14 },
  });
  assert.equal(texRes.shouldUpgrade, true);
  assert.ok(texRes.complexityScore >= 11.5);
});

test('buildGlyphDilatedInpaintMask masks dilated glyph strokes while preserving clean gaps between letters', () => {
  const inkW = 24;
  const inkH = 12;
  const alpha = new Float32Array(inkW * inkH);
  // Two separated vertical glyph strokes at x=3 and x=20
  for (let y = 2; y <= 9; y++) {
    alpha[y * inkW + 3] = 0.9;
    alpha[y * inkW + 20] = 0.9;
  }

  const mask = buildGlyphDilatedInpaintMask({
    boxW: 32,
    boxH: 20,
    inkOffsetX: 4,
    inkOffsetY: 4,
    inkW,
    inkH,
    tightAlphaMask: alpha,
    dilatePx: 2,
  });

  // Stroke centers and 2px neighborhood are masked (255)
  assert.equal(mask[9 * 32 + 7], 255);
  assert.equal(mask[9 * 32 + 9], 255);
  assert.equal(mask[9 * 32 + 24], 255);
  // Clean space midway between the two letters (x=15) remains UNMASKED (0) to preserve texture!
  assert.equal(mask[9 * 32 + 15], 0);
});
