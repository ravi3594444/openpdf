import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeExpandableUiPill,
  buildErasedUiPillBackdropRgba,
  buildTransparentElementCutoutRgba,
  computeExpandedUiContainerRect,
  detectElementBoundsAtPoint,
  renderThreeSliceContainerRgba,
} from './screenshotElementEngine';

function createSolidCanvas(
  width: number,
  height: number,
  rgb: [number, number, number]
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    buf[i * 4] = rgb[0];
    buf[i * 4 + 1] = rgb[1];
    buf[i * 4 + 2] = rgb[2];
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function drawRoundedRect(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  rect: { x: number; y: number; w: number; h: number },
  radius: number,
  fillRgb: [number, number, number],
  borderRgb?: [number, number, number],
  borderWidth = 1
): void {
  const r = Math.min(radius, rect.w / 2, rect.h / 2);
  for (let y = Math.max(0, rect.y); y < Math.min(height, rect.y + rect.h); y++) {
    for (let x = Math.max(0, rect.x); x < Math.min(width, rect.x + rect.w); x++) {
      const lx = x - rect.x;
      const ly = y - rect.y;
      let dx = 0;
      let dy = 0;
      if (lx < r) dx = r - lx;
      else if (lx > rect.w - 1 - r) dx = lx - (rect.w - 1 - r);
      if (ly < r) dy = r - ly;
      else if (ly > rect.h - 1 - r) dy = ly - (rect.h - 1 - r);
      const dist = Math.hypot(dx, dy);
      if (dist <= r + 0.25) {
        const onBorder =
          borderRgb != null &&
          (dist >= r - borderWidth ||
            lx < borderWidth ||
            lx >= rect.w - borderWidth ||
            ly < borderWidth ||
            ly >= rect.h - borderWidth);
        const c = onBorder ? borderRgb! : fillRgb;
        const idx = (y * width + x) * 4;
        buf[idx] = c[0];
        buf[idx + 1] = c[1];
        buf[idx + 2] = c[2];
        buf[idx + 3] = 255;
      }
    }
  }
}

function drawCircle(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  rgb: [number, number, number]
): void {
  for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(height - 1, Math.ceil(cy + radius)); y++) {
    for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(width - 1, Math.ceil(cx + radius)); x++) {
      if (Math.hypot(x - cx, y - cy) <= radius) {
        const idx = (y * width + x) * 4;
        buf[idx] = rgb[0];
        buf[idx + 1] = rgb[1];
        buf[idx + 2] = rgb[2];
        buf[idx + 3] = 255;
      }
    }
  }
}

test('analyzeExpandableUiPill qualifies a centered blue pill button and detects center anchor', () => {
  const W = 400;
  const H = 200;
  const rgba = createSolidCanvas(W, H, [255, 255, 255]);
  // Centered blue pill button at x=150..250, y=80..120
  drawRoundedRect(rgba, W, H, { x: 150, y: 80, w: 100, h: 40 }, 20, [37, 99, 235]);

  const res = analyzeExpandableUiPill({
    canvasRgba: rgba,
    canvasW: W,
    canvasH: H,
    enclosingRectPx: { x: 150, y: 80, w: 100, h: 40 },
    inkRectPx: { x: 180, y: 92, w: 40, h: 16 },
    innerBgRgb: [37, 99, 235],
  });

  assert.equal(res.qualifies, true);
  assert.equal(res.expandAnchor, 'center');
  assert.ok(res.capPx >= 14 && res.capPx <= 26);
  assert.deepEqual(res.outerBgRgb, [255, 255, 255]);
});

test('analyzeExpandableUiPill qualifies an outlined white-on-white secondary button via visible border', () => {
  const W = 400;
  const H = 200;
  const rgba = createSolidCanvas(W, H, [255, 255, 255]);
  // Left-anchored outlined button at x=30..130, y=70..106 with crisp #CBD5E1 border
  drawRoundedRect(
    rgba,
    W,
    H,
    { x: 30, y: 70, w: 100, h: 36 },
    10,
    [255, 255, 255],
    [148, 163, 184],
    2
  );

  const res = analyzeExpandableUiPill({
    canvasRgba: rgba,
    canvasW: W,
    canvasH: H,
    enclosingRectPx: { x: 32, y: 72, w: 96, h: 32 },
    inkRectPx: { x: 52, y: 82, w: 56, h: 14 },
    innerBgRgb: [255, 255, 255],
  });

  assert.equal(res.qualifies, true);
  assert.equal(res.hasVisibleBorder, true);
  assert.equal(res.expandAnchor, 'left');
});

test('computeExpandedUiContainerRect respects left, center, and right anchors and never shrinks below original width', () => {
  const centered = computeExpandedUiContainerRect({
    origContainerNorm: { x: 0.4, y: 0.5, w: 0.2, h: 0.06 },
    padLeftNorm: 0.03,
    padRightNorm: 0.03,
    measuredNewTextWidthNorm: 0.24,
    expandAnchor: 'center',
  });
  assert.ok(Math.abs(centered.w - 0.3) < 0.002);
  assert.ok(Math.abs(centered.x + centered.w * 0.5 - 0.5) < 0.002);

  const leftAnchored = computeExpandedUiContainerRect({
    origContainerNorm: { x: 0.1, y: 0.5, w: 0.12, h: 0.05 },
    padLeftNorm: 0.02,
    padRightNorm: 0.02,
    measuredNewTextWidthNorm: 0.2,
    expandAnchor: 'left',
  });
  assert.ok(Math.abs(leftAnchored.x - 0.1) < 0.001);
  assert.ok(Math.abs(leftAnchored.w - 0.24) < 0.002);

  const rightAnchored = computeExpandedUiContainerRect({
    origContainerNorm: { x: 0.75, y: 0.5, w: 0.15, h: 0.05 },
    padLeftNorm: 0.02,
    padRightNorm: 0.02,
    measuredNewTextWidthNorm: 0.22,
    expandAnchor: 'right',
  });
  assert.ok(Math.abs(rightAnchored.x + rightAnchored.w - 0.9) < 0.002);
  assert.ok(rightAnchored.w >= 0.259);

  // Shorter text must never shrink below original pill width
  const shorter = computeExpandedUiContainerRect({
    origContainerNorm: { x: 0.4, y: 0.5, w: 0.2, h: 0.06 },
    padLeftNorm: 0.03,
    padRightNorm: 0.03,
    measuredNewTextWidthNorm: 0.04,
    expandAnchor: 'center',
  });
  assert.equal(shorter.w, 0.2);
  assert.equal(shorter.x, 0.4);
});

test('renderThreeSliceContainerRgba preserves rounded transparent corners and stretches pill middle cleanly', () => {
  const srcW = 80;
  const srcH = 36;
  const raw = createSolidCanvas(srcW, srcH, [255, 255, 255]);
  drawRoundedRect(raw, srcW, srcH, { x: 1, y: 1, w: 78, h: 34 }, 17, [37, 99, 235]);
  const transparentPill = buildTransparentElementCutoutRgba({
    rgba: raw,
    width: srcW,
    height: srcH,
    outerBgRgb: [255, 255, 255],
    capOnlyPx: 20,
  });

  const expanded = renderThreeSliceContainerRgba({
    srcRgba: transparentPill,
    srcW,
    srcH,
    dstW: 180,
    dstH: 36,
    capPx: 18,
  });

  // Top-left & top-right outer corners must remain transparent (alpha = 0)
  assert.equal(expanded[3], 0);
  assert.equal(expanded[(180 - 1) * 4 + 3], 0);
  // Center of stretched pill must remain opaque blue (#2563EB)
  const centerIdx = (18 * 180 + 90) * 4;
  assert.equal(expanded[centerIdx + 3], 255);
  assert.ok(Math.abs(expanded[centerIdx] - 37) <= 3);
  assert.ok(Math.abs(expanded[centerIdx + 2] - 235) <= 3);
});

test('detectElementBoundsAtPoint snaps cleanly to circular badge with inner white glyph and keeps interior opaque', () => {
  const W = 320;
  const H = 220;
  const rgba = createSolidCanvas(W, H, [255, 255, 255]);
  // Circular teal badge at center (80, 90), radius 24, with a white inner dot (simulating white icon glyph)
  drawCircle(rgba, W, H, 80, 90, 24, [13, 148, 136]);
  drawCircle(rgba, W, H, 80, 90, 7, [255, 255, 255]);

  const snap = detectElementBoundsAtPoint({
    rgba,
    width: W,
    height: H,
    pointNorm: { x: 92 / W, y: 90 / H },
  });

  assert.equal(snap.found, true);
  assert.equal(snap.kind, 'filled-element');
  assert.equal(snap.transparentExterior, true);
  assert.ok(snap.rectPx.w >= 46 && snap.rectPx.w <= 60);
  assert.ok(snap.rectPx.h >= 46 && snap.rectPx.h <= 60);

  // Extract crop & apply transparent cutout: outer corner must be alpha=0, inner white glyph must stay alpha=255!
  const cropW = snap.rectPx.w;
  const cropH = snap.rectPx.h;
  const crop = new Uint8ClampedArray(cropW * cropH * 4);
  for (let y = 0; y < cropH; y++) {
    for (let x = 0; x < cropW; x++) {
      const si = ((snap.rectPx.y + y) * W + (snap.rectPx.x + x)) * 4;
      const di = (y * cropW + x) * 4;
      crop[di] = rgba[si];
      crop[di + 1] = rgba[si + 1];
      crop[di + 2] = rgba[si + 2];
      crop[di + 3] = 255;
    }
  }
  const cutout = buildTransparentElementCutoutRgba({
    rgba: crop,
    width: cropW,
    height: cropH,
    outerBgRgb: snap.outerBgRgb,
  });

  assert.equal(cutout[3], 0); // outer corner transparent
  const midIdx = (Math.floor(cropH / 2) * cropW + Math.floor(cropW / 2)) * 4;
  assert.equal(cutout[midIdx + 3], 255); // interior white icon glyph stays 100% opaque!
});

test('detectElementBoundsAtPoint snaps to a bordered white KPI card and ignores empty page background', () => {
  const W = 400;
  const H = 260;
  const rgba = createSolidCanvas(W, H, [241, 245, 249]);
  // Bordered white KPI card at x=40..180, y=50..140
  drawRoundedRect(
    rgba,
    W,
    H,
    { x: 40, y: 50, w: 140, h: 90 },
    10,
    [255, 255, 255],
    [148, 163, 184],
    2
  );

  const cardSnap = detectElementBoundsAtPoint({
    rgba,
    width: W,
    height: H,
    pointNorm: { x: 110 / W, y: 95 / H },
  });
  assert.equal(cardSnap.found, true);
  assert.ok(cardSnap.rectPx.x >= 35 && cardSnap.rectPx.x <= 45);
  assert.ok(cardSnap.rectPx.w >= 134 && cardSnap.rectPx.w <= 150);
  assert.ok(cardSnap.rectPx.h >= 84 && cardSnap.rectPx.h <= 100);

  // Clicking empty background far outside card returns found: false
  const bgSnap = detectElementBoundsAtPoint({
    rgba,
    width: W,
    height: H,
    pointNorm: { x: 320 / W, y: 200 / H },
  });
  assert.equal(bgSnap.found, false);
});

test('buildErasedUiPillBackdropRgba keeps pill fill and border 100% opaque while erasing glyphs and making only outer corners transparent', () => {
  const W = 104;
  const H = 38;
  const pill = createSolidCanvas(W, H, [255, 255, 255]);
  drawRoundedRect(pill, W, H, { x: 1, y: 1, w: 102, h: 36 }, 18, [254, 243, 199], [245, 158, 11], 2);
  // Draw simulated dark glyph ink block in center
  for (let y = 14; y < 24; y++) {
    for (let x = 38; x < 66; x++) {
      const idx = (y * W + x) * 4;
      pill[idx] = 146;
      pill[idx + 1] = 64;
      pill[idx + 2] = 14;
    }
  }
  const tightAlphaMask = new Float32Array(28 * 10).fill(1);
  const erased = buildErasedUiPillBackdropRgba({
    containerRgba: pill,
    containerW: W,
    containerH: H,
    inkRectInContainer: { x: 38, y: 14, w: 28, h: 10 },
    tightAlphaMask,
    innerBgRgb: [254, 243, 199],
    outerBgRgb: [255, 255, 255],
    capPx: 20,
  });

  // Outer corner must be transparent
  assert.equal(erased[3], 0);
  // Top border at x=52, y=1 must remain 100% opaque amber (#F59E0B)
  const topBorderIdx = (1 * W + 52) * 4;
  assert.equal(erased[topBorderIdx + 3], 255);
  assert.ok(Math.abs(erased[topBorderIdx] - 245) <= 6);
  // Erased interior at center (52, 19) must remain 100% opaque cream (#FEF3C7), NOT dark brown ink!
  const centerIdx = (19 * W + 52) * 4;
  assert.equal(erased[centerIdx + 3], 255);
  assert.ok(erased[centerIdx] >= 235 && erased[centerIdx + 1] >= 225);
});

test('detectElementBoundsAtPoint clicking dead-center on a white inner dot inside a colored badge snaps to the ENTIRE badge', () => {
  const W = 320;
  const H = 220;
  const rgba = createSolidCanvas(W, H, [255, 255, 255]);
  // Coral circular badge (r=22) with a white inner dot (r=7) right at its center (160, 100)
  drawCircle(rgba, W, H, 160, 100, 22, [239, 68, 68]);
  drawCircle(rgba, W, H, 160, 100, 7, [255, 255, 255]);

  // Click dead-center ON the white inner dot!
  const snap = detectElementBoundsAtPoint({
    rgba,
    width: W,
    height: H,
    pointNorm: { x: 160 / W, y: 100 / H },
  });

  assert.equal(snap.found, true);
  // Must snap to the full ~48px coral circle, NOT the 14px inner white dot!
  assert.ok(snap.rectPx.w >= 42 && snap.rectPx.w <= 56, `expected full badge width, got ${snap.rectPx.w}`);
  assert.ok(snap.rectPx.h >= 42 && snap.rectPx.h <= 56, `expected full badge height, got ${snap.rectPx.h}`);
});

test('analyzeExpandableUiPill qualifies a HiDPI outlined semicircular badge with a 4px amber border and left anchor', () => {
  const W = 420;
  const H = 220;
  const rgba = createSolidCanvas(W, H, [255, 255, 255]);
  // Simulate 2x HiDPI outlined pill: 150x64, radius 32, 4px #F59E0B border around #FEF3C7 fill
  drawRoundedRect(
    rgba,
    W,
    H,
    { x: 60, y: 70, w: 150, h: 64 },
    32,
    [254, 243, 199],
    [245, 158, 11],
    4
  );

  // Enclosing interior rect detected inside the 4px amber stroke
  const res = analyzeExpandableUiPill({
    canvasRgba: rgba,
    canvasW: W,
    canvasH: H,
    enclosingRectPx: { x: 64, y: 74, w: 142, h: 56 },
    inkRectPx: { x: 94, y: 90, w: 80, h: 24 },
    innerBgRgb: [254, 243, 199],
    fullCanvasW: 1584,
    fullCanvasH: 1094,
    scanOffsetX: 112,
    scanOffsetY: 110,
  });

  assert.equal(res.qualifies, true);
  assert.equal(res.hasVisibleBorder, true);
  assert.equal(res.expandAnchor, 'left');
  assert.deepEqual(res.outerBgRgb, [255, 255, 255]);
  // Must capture the full outer 4px border on all 4 sides
  assert.ok(res.containerRectPx.x <= 60, `expected left edge <= 60, got ${res.containerRectPx.x}`);
  assert.ok(res.containerRectPx.y <= 70, `expected top edge <= 70, got ${res.containerRectPx.y}`);
  assert.ok(
    res.containerRectPx.x + res.containerRectPx.w >= 210,
    `expected right edge >= 210, got ${res.containerRectPx.x + res.containerRectPx.w}`
  );
  assert.ok(
    res.containerRectPx.y + res.containerRectPx.h >= 134,
    `expected bottom edge >= 134, got ${res.containerRectPx.y + res.containerRectPx.h}`
  );
});

test('analyzeExpandableUiPill rejects a multi-line dark dashboard card when a sibling label sits inside it', () => {
  const W = 600;
  const H = 300;
  const rgba = createSolidCanvas(W, H, [15, 23, 42]);
  // Dark card at x=40..360, y=40..146
  drawRoundedRect(rgba, W, H, { x: 40, y: 40, w: 320, h: 106 }, 12, [30, 41, 59], [51, 65, 85], 1);
  // Draw bright sibling label band ("Total Portfolio Balance") inside the upper half of the card
  for (let y = 58; y <= 68; y++) {
    for (let x = 64; x <= 230; x += 2) {
      const idx = (y * W + x) * 4;
      rgba[idx] = 203;
      rgba[idx + 1] = 213;
      rgba[idx + 2] = 225;
      rgba[idx + 3] = 255;
    }
  }

  // Case 1: Rejected even with siblingRunRectsNorm provided
  const withSiblings = analyzeExpandableUiPill({
    canvasRgba: rgba,
    canvasW: W,
    canvasH: H,
    enclosingRectPx: { x: 41, y: 41, w: 318, h: 104 },
    inkRectPx: { x: 64, y: 86, w: 180, h: 32 },
    innerBgRgb: [30, 41, 59],
    siblingRunRectsNorm: [{ x: 64 / W, y: 58 / H, w: 166 / W, h: 12 / H }],
  });
  assert.equal(withSiblings.qualifies, false);

  // Case 2: Rejected even WITHOUT siblingRunRectsNorm via dirty upper-band pixel scan
  const withoutSiblings = analyzeExpandableUiPill({
    canvasRgba: rgba,
    canvasW: W,
    canvasH: H,
    enclosingRectPx: { x: 41, y: 41, w: 318, h: 104 },
    inkRectPx: { x: 64, y: 86, w: 180, h: 32 },
    innerBgRgb: [30, 41, 59],
  });
  assert.equal(withoutSiblings.qualifies, false);
});


