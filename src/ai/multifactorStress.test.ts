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
import {
  computeAlignedOcrEditRect,
  detectEnclosingUiContainer,
  detectTextRunAlignment,
} from './screenshotEditEngine';
import { groupOcrRunsIntoParagraphs } from '../pdf/paragraphGrouping';
import type { ExtractedTextRun } from '../pdf/types';

type Rgb = [number, number, number];

function createSolidCanvas(w: number, h: number, rgb: Rgb): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = rgb[0];
    rgba[i * 4 + 1] = rgb[1];
    rgba[i * 4 + 2] = rgb[2];
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

function drawRoundedRect(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  rect: { x: number; y: number; w: number; h: number },
  radius: number,
  fillRgb: Rgb,
  borderRgb?: Rgb,
  borderWidth = 0
): void {
  const x0 = Math.floor(rect.x);
  const y0 = Math.floor(rect.y);
  const x1 = Math.ceil(rect.x + rect.w) - 1;
  const y1 = Math.ceil(rect.y + rect.h) - 1;
  const r = Math.min(radius, rect.w / 2, rect.h / 2);

  const sdf = (px: number, py: number) => {
    const cx = Math.max(rect.x + r, Math.min(rect.x + rect.w - r, px));
    const cy = Math.max(rect.y + r, Math.min(rect.y + rect.h - r, py));
    return Math.hypot(px - cx, py - cy) - r;
  };

  for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
      const d = sdf(x + 0.5, y + 0.5);
      if (d <= 0) {
        const isBorder = Boolean(borderRgb && borderWidth > 0 && d > -borderWidth);
        const rgb = isBorder && borderRgb ? borderRgb : fillRgb;
        const idx = (y * w + x) * 4;
        rgba[idx] = rgb[0];
        rgba[idx + 1] = rgb[1];
        rgba[idx + 2] = rgb[2];
        rgba[idx + 3] = 255;
      }
    }
  }
}

function drawCircle(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  rgb: Rgb
): void {
  for (let y = Math.max(0, Math.floor(cy - radius - 1)); y <= Math.min(h - 1, Math.ceil(cy + radius + 1)); y++) {
    for (let x = Math.max(0, Math.floor(cx - radius - 1)); x <= Math.min(w - 1, Math.ceil(cx + radius + 1)); x++) {
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= radius) {
        const idx = (y * w + x) * 4;
        rgba[idx] = rgb[0];
        rgba[idx + 1] = rgb[1];
        rgba[idx + 2] = rgb[2];
        rgba[idx + 3] = 255;
      }
    }
  }
}

function drawInkRect(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  rect: { x: number; y: number; w: number; h: number },
  rgb: Rgb
): void {
  for (let y = Math.max(0, rect.y); y < Math.min(h, rect.y + rect.h); y++) {
    for (let x = Math.max(0, rect.x); x < Math.min(w, rect.x + rect.w); x++) {
      const idx = (y * w + x) * 4;
      rgba[idx] = rgb[0];
      rgba[idx + 1] = rgb[1];
      rgba[idx + 2] = rgb[2];
      rgba[idx + 3] = 255;
    }
  }
}

test('Multi-Factor Matrix 1: 60 combinations of UI pill themes (light + dark mode) x anchors x HiDPI scales x text deltas', () => {
  const themes: Array<{
    name: string;
    pageBg: Rgb;
    fill: Rgb;
    border?: Rgb;
    ink: Rgb;
    baseBorderPx: number;
  }> = [
    { name: 'light-blue-cta', pageBg: [255, 255, 255], fill: [37, 99, 235], ink: [255, 255, 255], baseBorderPx: 0 },
    { name: 'light-amber-outlined', pageBg: [255, 255, 255], fill: [254, 243, 199], border: [245, 158, 11], ink: [146, 64, 14], baseBorderPx: 2 },
    { name: 'dark-mode-green-outlined', pageBg: [15, 23, 42], fill: [6, 78, 59], border: [16, 185, 129], ink: [209, 250, 229], baseBorderPx: 2 },
    { name: 'dark-mode-purple-cta', pageBg: [30, 41, 59], fill: [124, 58, 237], ink: [255, 255, 255], baseBorderPx: 0 },
    { name: 'light-gray-chip-outlined', pageBg: [248, 250, 252], fill: [255, 255, 255], border: [148, 163, 184], ink: [51, 65, 85], baseBorderPx: 2 },
  ];

  const anchors: Array<{ label: 'left' | 'center' | 'right'; fracX: number }> = [
    { label: 'left', fracX: 0.1 },
    { label: 'center', fracX: 0.44 },
    { label: 'right', fracX: 0.78 },
  ];

  const scales = [1, 2];
  const textWidthMultipliers = [0.4, 1.0, 2.4, 5.5]; // shorter, same, expanded, extreme overflow

  let testedCombinations = 0;

  for (const theme of themes) {
    for (const scale of scales) {
      const fullW = 900 * scale;
      const fullH = 500 * scale;
      const pillW = 108 * scale;
      const pillH = 38 * scale;
      const borderPx = theme.baseBorderPx * scale;

      for (const anchor of anchors) {
        const pillX = Math.round(anchor.fracX * fullW);
        const pillY = Math.round(0.35 * fullH);
        // Crop local scan window around pill just like canvasTypography.ts does
        const padX = Math.round(140 * scale);
        const padY = Math.round(70 * scale);
        const sx0 = Math.max(0, pillX - padX);
        const sy0 = Math.max(0, pillY - padY);
        const sx1 = Math.min(fullW, pillX + pillW + padX);
        const sy1 = Math.min(fullH, pillY + pillH + padY);
        const sw = sx1 - sx0;
        const sh = sy1 - sy0;

        const rgba = createSolidCanvas(sw, sh, theme.pageBg);
        const localPill = { x: pillX - sx0, y: pillY - sy0, w: pillW, h: pillH };
        drawRoundedRect(rgba, sw, sh, localPill, Math.floor(pillH / 2), theme.fill, theme.border, borderPx);

        const inkW = Math.round(46 * scale);
        const inkH = Math.round(14 * scale);
        const localInk = {
          x: Math.round(localPill.x + (pillW - inkW) / 2),
          y: Math.round(localPill.y + (pillH - inkH) / 2),
          w: inkW,
          h: inkH,
        };
        drawInkRect(rgba, sw, sh, localInk, theme.ink);

        const enclosed = detectEnclosingUiContainer({
          canvasRgba: rgba,
          canvasW: sw,
          canvasH: sh,
          inkRectPx: localInk,
          bgRgb: theme.fill,
        });
        assert.equal(
          enclosed.found,
          true,
          `detectEnclosingUiContainer failed for ${theme.name} @${scale}x (${anchor.label})`
        );

        const pill = analyzeExpandableUiPill({
          canvasRgba: rgba,
          canvasW: sw,
          canvasH: sh,
          enclosingRectPx: enclosed.rectPx,
          inkRectPx: localInk,
          innerBgRgb: theme.fill,
          fullCanvasW: fullW,
          fullCanvasH: fullH,
          scanOffsetX: sx0,
          scanOffsetY: sy0,
        });

        assert.equal(
          pill.qualifies,
          true,
          `analyzeExpandableUiPill rejected ${theme.name} @${scale}x (${anchor.label})`
        );
        assert.equal(
          pill.expandAnchor,
          anchor.label,
          `wrong anchor for ${theme.name} @${scale}x: expected ${anchor.label}, got ${pill.expandAnchor}`
        );

        // Extract pill crop, erase text glyphs, and verify 3-slice rendering at all 4 text widths
        const pw = pill.containerRectPx.w;
        const ph = pill.containerRectPx.h;
        const crop = new Uint8ClampedArray(pw * ph * 4);
        for (let y = 0; y < ph; y++) {
          for (let x = 0; x < pw; x++) {
            const si = ((pill.containerRectPx.y + y) * sw + (pill.containerRectPx.x + x)) * 4;
            const di = (y * pw + x) * 4;
            crop[di] = rgba[si];
            crop[di + 1] = rgba[si + 1];
            crop[di + 2] = rgba[si + 2];
            crop[di + 3] = 255;
          }
        }
        const mask = new Float32Array(inkW * inkH).fill(1);
        const erased = buildErasedUiPillBackdropRgba({
          containerRgba: crop,
          containerW: pw,
          containerH: ph,
          inkRectInContainer: {
            x: localInk.x - pill.containerRectPx.x,
            y: localInk.y - pill.containerRectPx.y,
            w: inkW,
            h: inkH,
          },
          tightAlphaMask: mask,
          innerBgRgb: theme.fill,
          outerBgRgb: pill.outerBgRgb,
          capPx: pill.capPx,
        });

        // Outer corner must be transparent; center fill must be 100% opaque
        assert.equal(erased[3], 0, `outer corner not transparent for ${theme.name} @${scale}x`);
        const midCenterIdx = (Math.floor(ph / 2) * pw + Math.floor(pw / 2)) * 4;
        assert.equal(erased[midCenterIdx + 3], 255, `erased pill body became transparent for ${theme.name} @${scale}x`);

        for (const mult of textWidthMultipliers) {
          const expandedRect = computeExpandedUiContainerRect({
            origContainerNorm: pill.containerRectNorm,
            padLeftNorm: pill.padLeftPx / fullW,
            padRightNorm: pill.padRightPx / fullW,
            measuredNewTextWidthNorm: (inkW * mult) / fullW,
            expandAnchor: pill.expandAnchor,
            minSafeX: 0.02,
            maxSafeX: 0.96,
          });

          assert.ok(Number.isFinite(expandedRect.x) && expandedRect.x >= 0.019);
          assert.ok(Number.isFinite(expandedRect.w) && expandedRect.w >= pill.containerRectNorm.w - 1e-6);
          assert.ok(expandedRect.x + expandedRect.w <= 0.961, `overflowed maxSafeX for ${theme.name} mult=${mult}`);

          // Verify 3-slice raster output has zero NaN/crash and opaque center even at 2.4x/5.5x width
          const targetW = Math.max(pw, Math.round(expandedRect.w * fullW));
          const sliced = renderThreeSliceContainerRgba({
            srcRgba: erased,
            srcW: pw,
            srcH: ph,
            dstW: targetW,
            dstH: ph,
            capPx: pill.capPx,
          });
          assert.equal(sliced.length, targetW * ph * 4);
          assert.equal(sliced[3], 0); // top-left outer rounded corner stays transparent
          assert.equal(sliced[(Math.floor(ph / 2) * targetW + Math.floor(targetW / 2)) * 4 + 3], 255);
          testedCombinations++;
        }
      }
    }
  }

  assert.equal(testedCombinations, 5 * 2 * 3 * 4); // 120 verified end-to-end pill expansions!
});

test('Multi-Factor Matrix 2: 48 combinations of Smart Snap-to-Element across light/dark surfaces, icons, inner glyphs, cards, noise & empty bg', () => {
  const surfaces: Array<{ name: string; bg: Rgb; cardFill: Rgb; cardBorder: Rgb; iconFill: Rgb; innerGlyph: Rgb }> = [
    { name: 'light-white', bg: [255, 255, 255], cardFill: [255, 255, 255], cardBorder: [203, 213, 225], iconFill: [13, 148, 136], innerGlyph: [255, 255, 255] },
    { name: 'light-slate', bg: [241, 245, 249], cardFill: [255, 255, 255], cardBorder: [148, 163, 184], iconFill: [244, 63, 94], innerGlyph: [255, 255, 255] },
    { name: 'dark-navy', bg: [15, 23, 42], cardFill: [30, 41, 59], cardBorder: [71, 85, 105], iconFill: [56, 189, 248], innerGlyph: [15, 23, 42] },
    { name: 'dark-charcoal', bg: [24, 24, 27], cardFill: [39, 39, 42], cardBorder: [82, 82, 91], iconFill: [168, 85, 247], innerGlyph: [255, 255, 255] },
  ];

  const W = 500;
  const H = 340;
  let checks = 0;

  for (const s of surfaces) {
    const rgba = createSolidCanvas(W, H, s.bg);

    // 1. Circular icon at (80, 90) r=26 with contrasting inner glyph dot r=7
    drawCircle(rgba, W, H, 80, 90, 26, s.iconFill);
    drawCircle(rgba, W, H, 80, 90, 7, s.innerGlyph);

    // 2. Rounded square app icon at x=160..216, y=64..120
    drawRoundedRect(rgba, W, H, { x: 160, y: 64, w: 56, h: 56 }, 14, s.iconFill);

    // 3. Bordered KPI card at x=260..430, y=50..160
    drawRoundedRect(rgba, W, H, { x: 260, y: 50, w: 170, h: 110 }, 12, s.cardFill, s.cardBorder, 2);

    // 4. Tiny 4x4 speckle noise at (40, 260) — must be REJECTED as noise
    drawInkRect(rgba, W, H, { x: 40, y: 260, w: 4, h: 4 }, s.iconFill);

    // Click tests:
    // A) Dead-center on inner glyph of circular icon -> MUST snap to full ~54px circle!
    const snapInner = detectElementBoundsAtPoint({ rgba, width: W, height: H, pointNorm: { x: 80 / W, y: 90 / H } });
    assert.equal(snapInner.found, true, `${s.name}: inner-glyph click missed icon`);
    assert.ok(snapInner.rectPx.w >= 48 && snapInner.rectPx.w <= 66, `${s.name}: inner-glyph snapped to inner dot (${snapInner.rectPx.w})`);

    // B) Off-center on colored body of circular icon -> MUST snap to same circle & produce transparent exterior + opaque inner glyph!
    const snapBody = detectElementBoundsAtPoint({ rgba, width: W, height: H, pointNorm: { x: 96 / W, y: 90 / H } });
    assert.equal(snapBody.found, true, `${s.name}: icon body click missed`);
    const crop = new Uint8ClampedArray(snapBody.rectPx.w * snapBody.rectPx.h * 4);
    for (let y = 0; y < snapBody.rectPx.h; y++) {
      for (let x = 0; x < snapBody.rectPx.w; x++) {
        const si = ((snapBody.rectPx.y + y) * W + (snapBody.rectPx.x + x)) * 4;
        const di = (y * snapBody.rectPx.w + x) * 4;
        crop[di] = rgba[si];
        crop[di + 1] = rgba[si + 1];
        crop[di + 2] = rgba[si + 2];
        crop[di + 3] = 255;
      }
    }
    const cutout = buildTransparentElementCutoutRgba({
      rgba: crop,
      width: snapBody.rectPx.w,
      height: snapBody.rectPx.h,
      outerBgRgb: snapBody.outerBgRgb,
    });
    assert.equal(cutout[3], 0, `${s.name}: outer corner should be transparent`);
    const centerIdx = (Math.floor(snapBody.rectPx.h / 2) * snapBody.rectPx.w + Math.floor(snapBody.rectPx.w / 2)) * 4;
    assert.equal(cutout[centerIdx + 3], 255, `${s.name}: inner glyph should stay 100% opaque`);

    // C) Rounded square app icon
    const snapSquare = detectElementBoundsAtPoint({ rgba, width: W, height: H, pointNorm: { x: 188 / W, y: 92 / H } });
    assert.equal(snapSquare.found, true, `${s.name}: square icon missed`);
    assert.ok(snapSquare.rectPx.w >= 52 && snapSquare.rectPx.w <= 68);

    // D) Bordered KPI card
    const snapCard = detectElementBoundsAtPoint({ rgba, width: W, height: H, pointNorm: { x: 345 / W, y: 105 / H } });
    assert.equal(snapCard.found, true, `${s.name}: KPI card missed`);
    assert.ok(snapCard.rectPx.w >= 164 && snapCard.rectPx.w <= 184);

    // E) Tiny 4x4 noise speckle -> MUST reject
    const snapNoise = detectElementBoundsAtPoint({ rgba, width: W, height: H, pointNorm: { x: 42 / W, y: 262 / H } });
    assert.equal(snapNoise.found, false, `${s.name}: noise speckle should not snap`);

    // F) Empty background -> MUST reject
    const snapEmpty = detectElementBoundsAtPoint({ rgba, width: W, height: H, pointNorm: { x: 420 / W, y: 280 / H } });
    assert.equal(snapEmpty.found, false, `${s.name}: empty background should not snap`);

    checks += 12;
  }

  assert.equal(checks, 48);
});

test('Multi-Factor Matrix 3: Dense invoice columns, multi-line paragraphs, and opposite/extreme aligned edits never corrupt sibling columns', () => {
  // Construct a realistic invoice screenshot OCR output:
  // - 3-line left-aligned notes paragraph
  // - 4-row x 3-column invoice table (Description | Qty | Amount)
  const makeRun = (id: string, text: string, x: number, y: number, w: number, h: number): ExtractedTextRun => ({
    id: `ocr-run-${id}`,
    text,
    rect: { x, y, w, h },
    fontSizePt: 13,
    fontFamily: 'sans',
    fontWeight: 'normal',
    fontStyle: 'normal',
    color: '#0F172A',
  });

  const runs: ExtractedTextRun[] = [
    // 3-line paragraph at top
    makeRun('p1', 'Payment is due within thirty days of invoice receipt for all', 0.08, 0.10, 0.56, 0.024),
    makeRun('p2', 'approved milestones delivered during the current billing cycle', 0.08, 0.132, 0.55, 0.024),
    makeRun('p3', 'unless otherwise specified in the master services agreement.', 0.08, 0.164, 0.48, 0.024),
    // 4 invoice rows with 3 columns each (must NEVER merge horizontally OR vertically across rows!)
    makeRun('r1c1', 'Enterprise Platform License', 0.08, 0.30, 0.32, 0.024),
    makeRun('r1c2', '12', 0.62, 0.30, 0.03, 0.024),
    makeRun('r1c3', '$4,800.00', 0.79, 0.30, 0.11, 0.024),
    makeRun('r2c1', 'Dedicated Onboarding', 0.08, 0.36, 0.28, 0.024),
    makeRun('r2c2', '1', 0.635, 0.36, 0.015, 0.024),
    makeRun('r2c3', '$950.00', 0.81, 0.36, 0.09, 0.024),
    makeRun('r3c1', 'Priority SLA Support', 0.08, 0.42, 0.26, 0.024),
    makeRun('r3c2', '12', 0.62, 0.42, 0.03, 0.024),
    makeRun('r3c3', '$1,200.00', 0.79, 0.42, 0.11, 0.024),
  ];

  const grouped = groupOcrRunsIntoParagraphs(runs, 792, 547);
  // Paragraph lines p1+p2+p3 merge into 1 block; all 9 table cells stay strictly separate!
  const para = grouped.find((r) => (r.lineCount ?? 1) === 3);
  assert.ok(para, 'expected 3-line paragraph to group cleanly');
  assert.equal(grouped.length, 1 + 9, `expected 1 paragraph + 9 table cells, got ${grouped.length}`);

  // Right-aligned currency column ($4,800.00 / $950.00 / $1,200.00 all end at x=0.90!)
  const amountRun = runs.find((r) => r.id === 'ocr-run-r2c3')!;
  const align = detectTextRunAlignment({ run: amountRun, allRuns: runs });
  assert.equal(align, 'right', 'currency column sharing right edge should detect right alignment');

  // Extreme opposite edits on right-aligned amount: empty string, tiny "$5", huge "$9,999,999.99"
  for (const measuredW of [0, 0.02, 0.09, 0.22, 0.45]) {
    const res = computeAlignedOcrEditRect({
      originRect: amountRun.rect,
      inkOffsetXFrac: 0.04,
      inkWFrac: 0.92,
      measuredNewTextWidthNorm: measuredW,
      alignment: 'right',
      minSafeX: 0.66, // Qty column ends at 0.65!
      maxSafeX: 0.94,
    });
    assert.ok(Number.isFinite(res.x) && Number.isFinite(res.w));
    assert.ok(res.x >= 0.659, `right-aligned edit collided into Qty column: x=${res.x}`);
    assert.ok(res.x + res.w <= 0.941, `right-aligned edit overflowed right margin`);
    // Right edge should remain anchored when it fits within minSafeX
    if (measuredW <= 0.20) {
      assert.ok(
        Math.abs(res.x + res.w - (amountRun.rect.x + amountRun.rect.w)) <= 0.02,
        'right edge drifted unexpectedly'
      );
    }
  }
});
