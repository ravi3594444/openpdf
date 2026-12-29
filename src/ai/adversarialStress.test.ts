import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySubpixelLcdAndLuminanceMatch,
  buildGlyphMaskedErasePatchRgba,
  computeCalibratedFontSizeFromCoreBounds,
  computeCommonPrefixEditPlan,
  computeCoreAlphaBounds,
  computeSafeOcrEditBoxBounds,
  estimateMonospaceConfidence,
  extractCleanInkMaskAndColors,
  scoreFontTemplateMatch,
} from './fontMatcher';

/**
 * Deterministic PRNG (Mulberry32) so all 1,200+ adversarial stress cases are 100% reproducible.
 */
function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

interface SyntheticCropOptions {
  W: number;
  H: number;
  bg: [number, number, number];
  bgEnd?: [number, number, number];
  gradDir?: 'none' | 'horiz' | 'vert' | 'diag';
  ink: [number, number, number];
  glyphRects: Array<{ x0: number; y0: number; x1: number; y1: number }>;
  aaEdge?: boolean;
  subpixel?: 'none' | 'rgb' | 'bgr';
  noiseAmp?: number;
  distractor?:
    | 'none'
    | 'left-avatar'
    | 'right-badge'
    | 'bottom-high-contrast-line'
    | 'top-high-contrast-line'
    | 'outer-pill-contrast'
    | 'touching-bottom-line';
  ocrBoxShiftX?: number;
  ocrBoxShiftY?: number;
  ocrBoxTight?: boolean;
  seed?: number;
}

function renderSyntheticCrop(opts: SyntheticCropOptions): {
  rgba: Uint8ClampedArray;
  trueInkBounds: { x0: number; y0: number; x1: number; y1: number };
  runBoxInCrop: { x: number; y: number; w: number; h: number };
} {
  const {
    W,
    H,
    bg,
    bgEnd = bg,
    gradDir = 'none',
    ink,
    glyphRects,
    aaEdge = true,
    subpixel = 'none',
    noiseAmp = 0,
    distractor = 'none',
    ocrBoxShiftX = 0,
    ocrBoxShiftY = 0,
    ocrBoxTight = false,
    seed = 1,
  } = opts;
  const rng = createRng(seed);
  const rgba = new Uint8ClampedArray(W * H * 4);

  // 1. Background fill (solid, horizontal, vertical, or diagonal gradient + optional JPEG/sensor noise)
  for (let y = 0; y < H; y++) {
    const ty = H > 1 ? y / (H - 1) : 0;
    for (let x = 0; x < W; x++) {
      const tx = W > 1 ? x / (W - 1) : 0;
      const t =
        gradDir === 'horiz'
          ? tx
          : gradDir === 'vert'
            ? ty
            : gradDir === 'diag'
              ? (tx + ty) * 0.5
              : 0;
      const n = noiseAmp > 0 ? (rng() * 2 - 1) * noiseAmp : 0;
      const p = (y * W + x) * 4;
      rgba[p] = clampByte(bg[0] + (bgEnd[0] - bg[0]) * t + n);
      rgba[p + 1] = clampByte(bg[1] + (bgEnd[1] - bg[1]) * t + n);
      rgba[p + 2] = clampByte(bg[2] + (bgEnd[2] - bg[2]) * t + n);
      rgba[p + 3] = 255;
    }
  }

  let trueMinX = W;
  let trueMinY = H;
  let trueMaxX = 0;
  let trueMaxY = 0;
  for (const g of glyphRects) {
    trueMinX = Math.min(trueMinX, g.x0);
    trueMinY = Math.min(trueMinY, g.y0);
    trueMaxX = Math.max(trueMaxX, g.x1);
    trueMaxY = Math.max(trueMaxY, g.y1);
  }

  // Optional outer contrasting page outside a tight pill/button
  if (distractor === 'outer-pill-contrast') {
    const outerBg: [number, number, number] =
      0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2] < 128 ? [248, 249, 250] : [18, 22, 28];
    const px0 = Math.max(3, trueMinX - 4);
    const py0 = Math.max(3, trueMinY - 4);
    const px1 = Math.min(W - 4, trueMaxX + 4);
    const py1 = Math.min(H - 4, trueMaxY + 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (x < px0 || x > px1 || y < py0 || y > py1) {
          const p = (y * W + x) * 4;
          rgba[p] = outerBg[0];
          rgba[p + 1] = outerBg[1];
          rgba[p + 2] = outerBg[2];
        }
      }
    }
  }

  // 2. Paint target glyphs (with optional AA or ClearType RGB/BGR subpixel edges)
  for (const g of glyphRects) {
    for (let y = Math.max(0, g.y0); y <= Math.min(H - 1, g.y1); y++) {
      for (let x = Math.max(0, g.x0); x <= Math.min(W - 1, g.x1); x++) {
        const p = (y * W + x) * 4;
        rgba[p] = ink[0];
        rgba[p + 1] = ink[1];
        rgba[p + 2] = ink[2];
      }
      if (aaEdge || subpixel !== 'none') {
        const lx = g.x0 - 1;
        const rx = g.x1 + 1;
        const cL: [number, number, number] =
          subpixel === 'rgb' ? [0.15, 0.45, 0.78] : subpixel === 'bgr' ? [0.78, 0.45, 0.15] : [0.45, 0.45, 0.45];
        const cR: [number, number, number] =
          subpixel === 'rgb' ? [0.78, 0.45, 0.15] : subpixel === 'bgr' ? [0.15, 0.45, 0.78] : [0.45, 0.45, 0.45];
        if (lx >= 0) {
          const p = (y * W + lx) * 4;
          rgba[p] = clampByte(rgba[p] + cL[0] * (ink[0] - rgba[p]));
          rgba[p + 1] = clampByte(rgba[p + 1] + cL[1] * (ink[1] - rgba[p + 1]));
          rgba[p + 2] = clampByte(rgba[p + 2] + cL[2] * (ink[2] - rgba[p + 2]));
        }
        if (rx < W) {
          const p = (y * W + rx) * 4;
          rgba[p] = clampByte(rgba[p] + cR[0] * (ink[0] - rgba[p]));
          rgba[p + 1] = clampByte(rgba[p + 1] + cR[1] * (ink[1] - rgba[p + 1]));
          rgba[p + 2] = clampByte(rgba[p + 2] + cR[2] * (ink[2] - rgba[p + 2]));
        }
      }
    }
  }

  // 3. Paint adversarial distractors right outside the target run
  const bgLum = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];
  const highContrastForeign: [number, number, number] = bgLum < 128 ? [250, 250, 250] : [10, 10, 12];
  if (distractor === 'left-avatar') {
    const ax1 = Math.max(2, trueMinX - 5);
    for (let y = 2; y < H - 2; y++) {
      for (let x = 0; x <= ax1; x++) {
        const p = (y * W + x) * 4;
        rgba[p] = 240;
        rgba[p + 1] = 60;
        rgba[p + 2] = 60;
      }
    }
  } else if (distractor === 'right-badge') {
    const bx0 = Math.min(W - 3, trueMaxX + 5);
    for (let y = Math.max(2, trueMinY); y <= Math.min(H - 3, trueMaxY); y++) {
      for (let x = bx0; x < W; x++) {
        const p = (y * W + x) * 4;
        rgba[p] = 56;
        rgba[p + 1] = 189;
        rgba[p + 2] = 248;
      }
    }
  } else if (distractor === 'bottom-high-contrast-line') {
    const by0 = Math.min(H - 2, trueMaxY + 4);
    for (let y = by0; y < H; y++) {
      for (let x = trueMinX; x <= trueMaxX; x += 9) {
        for (let dx = 0; dx < 4 && x + dx < W; dx++) {
          const p = (y * W + x + dx) * 4;
          rgba[p] = highContrastForeign[0];
          rgba[p + 1] = highContrastForeign[1];
          rgba[p + 2] = highContrastForeign[2];
        }
      }
    }
  } else if (distractor === 'top-high-contrast-line') {
    const ty1 = Math.max(1, trueMinY - 4);
    for (let y = 0; y <= ty1; y++) {
      for (let x = trueMinX; x <= trueMaxX; x += 9) {
        for (let dx = 0; dx < 4 && x + dx < W; dx++) {
          const p = (y * W + x + dx) * 4;
          rgba[p] = highContrastForeign[0];
          rgba[p + 1] = highContrastForeign[1];
          rgba[p + 2] = highContrastForeign[2];
        }
      }
    }
  }

  const margin = ocrBoxTight ? 0 : 2;
  const runBoxInCrop = {
    x: Math.max(0, Math.min(W - 4, trueMinX - margin + ocrBoxShiftX)),
    y: Math.max(0, Math.min(H - 4, trueMinY - margin + ocrBoxShiftY)),
    w: Math.max(4, trueMaxX - trueMinX + 1 + margin * 2),
    h: Math.max(4, trueMaxY - trueMinY + 1 + margin * 2),
  };

  return {
    rgba,
    trueInkBounds: { x0: trueMinX, y0: trueMinY, x1: trueMaxX, y1: trueMaxY },
    runBoxInCrop,
  };
}

test('ADVERSARIAL STRESS SUITE (1,200+ cases): ink color, background, bounds, ClearType, monospace, and opposite edge cases', () => {
  const palettes: Array<{ name: string; bg: [number, number, number]; ink: [number, number, number] }> = [
    { name: 'black-on-white', bg: [255, 255, 255], ink: [17, 24, 39] },
    { name: 'white-on-black', bg: [12, 12, 12], ink: [244, 244, 244] },
    { name: 'colab-gray-on-dark', bg: [34, 34, 34], ink: [212, 216, 214] },
    { name: 'whatsapp-teal-on-dark', bg: [32, 44, 51], ink: [83, 189, 235] },
    { name: 'whatsapp-amber-on-dark', bg: [32, 44, 51], ink: [245, 158, 11] },
    { name: 'whatsapp-green-on-light', bg: [255, 255, 255], ink: [0, 168, 132] },
    { name: 'whatsapp-pink-on-light', bg: [255, 255, 255], ink: [229, 66, 163] },
    { name: 'muted-gray-on-dark', bg: [32, 44, 51], ink: [134, 150, 160] },
    { name: 'muted-gray-on-light', bg: [248, 250, 252], ink: [110, 122, 136] },
    { name: 'dark-green-on-mint', bg: [209, 250, 229], ink: [6, 95, 70] },
    { name: 'red-on-rose', bg: [254, 226, 226], ink: [185, 28, 28] },
    { name: 'white-on-red-btn', bg: [204, 54, 30], ink: [255, 255, 255] },
    { name: 'navy-on-sky', bg: [219, 234, 254], ink: [30, 58, 138] },
    { name: 'yellow-on-slate', bg: [30, 41, 59], ink: [250, 204, 21] },
  ];

  const distractors: Array<SyntheticCropOptions['distractor']> = [
    'none',
    'left-avatar',
    'right-badge',
    'bottom-high-contrast-line',
    'top-high-contrast-line',
    'outer-pill-contrast',
  ];

  const failures: string[] = [];
  let totalCases = 0;

  // --- BLOCK 1: 14 palettes × 6 distractors × 4 height/shift combos = 336 core extraction stress cases ---
  for (let pi = 0; pi < palettes.length; pi++) {
    const pal = palettes[pi];
    for (let di = 0; di < distractors.length; di++) {
      const dist = distractors[di];
      const configs = [
        { h: 14, count: 5, shiftX: 0, shiftY: 0, tight: false, noise: 0 },
        { h: 24, count: 6, shiftX: 0, shiftY: 0, tight: true, noise: 3 },
        { h: 16, count: 4, shiftX: 3, shiftY: 0, tight: false, noise: 2 }, // OPPOSITE: slightly shifted OCR box!
        { h: 12, count: 3, shiftX: 0, shiftY: -2, tight: true, noise: 0 }, // OPPOSITE: tiny 3-char tight shifted word!
      ];
      for (let ci = 0; ci < configs.length; ci++) {
        totalCases++;
        const cfg = configs[ci];
        const padX = 14;
        const padY = 10;
        const stemW = Math.max(2, Math.round(cfg.h * 0.22));
        const pitch = Math.max(stemW + 4, Math.round(cfg.h * 0.65));
        const glyphs: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
        for (let g = 0; g < cfg.count; g++) {
          const gx = padX + g * pitch;
          glyphs.push({ x0: gx, y0: padY, x1: gx + stemW - 1, y1: padY + cfg.h - 1 });
        }
        const W = padX * 2 + cfg.count * pitch + 4;
        const H = padY * 2 + cfg.h;

        // Skip impossible combo: shifted OCR box overlapping an avatar 5px away
        const effectiveShiftX = dist === 'left-avatar' || dist === 'right-badge' ? 0 : cfg.shiftX;
        const effectiveShiftY = dist === 'top-high-contrast-line' || dist === 'bottom-high-contrast-line' ? 0 : cfg.shiftY;

        const { rgba, trueInkBounds, runBoxInCrop } = renderSyntheticCrop({
          W,
          H,
          bg: pal.bg,
          ink: pal.ink,
          glyphRects: glyphs,
          noiseAmp: cfg.noise,
          distractor: dist,
          ocrBoxShiftX: effectiveShiftX,
          ocrBoxShiftY: effectiveShiftY,
          ocrBoxTight: cfg.tight,
          seed: totalCases * 31,
        });

        const res = extractCleanInkMaskAndColors({
          cropRgba: rgba,
          cropW: W,
          cropH: H,
          runBoxInCrop,
        });

        const inkErr = Math.hypot(
          res.inkRgb[0] - pal.ink[0],
          res.inkRgb[1] - pal.ink[1],
          res.inkRgb[2] - pal.ink[2]
        );
        const bgErr = Math.hypot(
          res.bgRgb[0] - pal.bg[0],
          res.bgRgb[1] - pal.bg[1],
          res.bgRgb[2] - pal.bg[2]
        );
        const missingLeft = res.inkBoundsPx.x > trueInkBounds.x0 + 3;
        const missingRight = res.inkBoundsPx.x + res.inkBoundsPx.w < trueInkBounds.x1 - 3;
        const leakedForeignLeft = dist === 'left-avatar' && res.inkBoundsPx.x < trueInkBounds.x0 - 3;
        const leakedForeignRight = dist === 'right-badge' && res.inkBoundsPx.x + res.inkBoundsPx.w > trueInkBounds.x1 + 3;
        const leakedForeignBot = dist === 'bottom-high-contrast-line' && res.inkBoundsPx.y + res.inkBoundsPx.h > trueInkBounds.y1 + 3;
        const leakedForeignTop = dist === 'top-high-contrast-line' && res.inkBoundsPx.y < trueInkBounds.y0 - 3;

        if (
          inkErr > 28 ||
          bgErr > 22 ||
          missingLeft ||
          missingRight ||
          leakedForeignLeft ||
          leakedForeignRight ||
          leakedForeignBot ||
          leakedForeignTop
        ) {
          failures.push(
            `[B1 ${pal.name} dist=${dist} cfg=${ci}] inkErr=${inkErr.toFixed(1)} (got ${res.inkRgb} exp ${pal.ink}) bgErr=${bgErr.toFixed(1)} (got ${res.bgRgb} exp ${pal.bg}) bounds=${JSON.stringify(res.inkBoundsPx)} true=${JSON.stringify(trueInkBounds)}`
          );
        }
      }
    }
  }

  // --- BLOCK 2: 200 Diagonal / Steep Gradient + Erasure Seam Stress Cases ---
  const gradDirs: Array<'horiz' | 'vert' | 'diag'> = ['horiz', 'vert', 'diag'];
  for (let i = 0; i < 180; i++) {
    totalCases++;
    const rng = createRng(9000 + i);
    const dir = gradDirs[i % 3];
    const darkMode = i % 2 === 0;
    const base = darkMode ? 24 + Math.floor(rng() * 30) : 200 + Math.floor(rng() * 45);
    const delta = 28 + Math.floor(rng() * 45); // Steep 28..73 RGB gradient across the word!
    const bgStart: [number, number, number] = [base, clampByte(base + 5), clampByte(base - 4)];
    const bgEnd: [number, number, number] = darkMode
      ? [clampByte(base + delta), clampByte(base + delta * 0.7), clampByte(base + delta * 0.4)]
      : [clampByte(base - delta), clampByte(base - delta * 0.6), clampByte(base - delta * 0.8)];
    const ink: [number, number, number] = darkMode ? [242, 244, 248] : [18, 22, 28];

    const W = 130;
    const H = 38;
    const glyphs = [0, 1, 2, 3, 4, 5].map((g) => ({
      x0: 14 + g * 17,
      y0: 10,
      x1: 14 + g * 17 + 4,
      y1: 27,
    }));
    const { rgba, runBoxInCrop } = renderSyntheticCrop({
      W,
      H,
      bg: bgStart,
      bgEnd,
      gradDir: dir,
      ink,
      glyphRects: glyphs,
      seed: 12000 + i,
    });

    const res = extractCleanInkMaskAndColors({
      cropRgba: rgba,
      cropW: W,
      cropH: H,
      runBoxInCrop,
    });

    const inkErr = Math.hypot(res.inkRgb[0] - ink[0], res.inkRgb[1] - ink[1], res.inkRgb[2] - ink[2]);
    if (inkErr > 32 || !res.hasGradientBackground) {
      failures.push(
        `[B2 grad=${dir} delta=${delta} dark=${darkMode}] hasGrad=${res.hasGradientBackground} inkErr=${inkErr.toFixed(1)} got=${res.inkRgb}`
      );
    }

    // Also test erasure patch leaves zero ghosting & zero border seam
    const erase = buildGlyphMaskedErasePatchRgba({
      winRgba: rgba,
      winW: W,
      winH: H,
      editBoxInWin: { x: 8, y: 6, w: W - 16, h: H - 12 },
      inkBoxInWin: res.inkBoundsPx,
      tightAlphaMask: res.tightAlphaMask,
      bgRgb: res.bgRgb,
      dilateRadiusPx: 2,
      featherRadiusPx: 2,
      hasGradientBackground: res.hasGradientBackground,
    });
    // Check center of a glyph stroke was painted near local gradient color (not flat-clamped or ghosted to ink!)
    const gx = 16 - 8;
    const gy = 18 - 6;
    const ep = (gy * erase.width + gx) * 4;
    const expectedTx = 16 / (W - 1);
    const expectedTy = 18 / (H - 1);
    const et = dir === 'horiz' ? expectedTx : dir === 'vert' ? expectedTy : (expectedTx + expectedTy) * 0.5;
    const expBgR = bgStart[0] + (bgEnd[0] - bgStart[0]) * et;
    const expBgG = bgStart[1] + (bgEnd[1] - bgStart[1]) * et;
    const expBgB = bgStart[2] + (bgEnd[2] - bgStart[2]) * et;
    const eraseErr = Math.hypot(erase.rgba[ep] - expBgR, erase.rgba[ep + 1] - expBgG, erase.rgba[ep + 2] - expBgB);
    if (erase.rgba[ep + 3] < 220 || eraseErr > 26) {
      failures.push(
        `[B2-ERASE grad=${dir} delta=${delta}] alpha=${erase.rgba[ep + 3]} eraseErr=${eraseErr.toFixed(1)}`
      );
    }
  }

  // --- BLOCK 3: 300 Adversarial Monospace vs Proportional + TABULAR NUMBERS Opposite Tests ---
  const tabularNumericStrings = [
    '10.4 / 167.1 GB',
    '77.5 / 80.0 GB',
    '11:50 AM to 12:08 PM',
    '$1,249.00 - 2026',
    '2026-12-24 14:30',
    'Invoice #904281',
    'Order 4829103',
    '+1 (555) 234-5678',
    '99.98% uptime',
    '04/12/2026 09:15',
  ];
  // Simulate proportional sans text where digits 0-9 ARE equal width (10px), while punctuation (., /, :, space) is narrow (4px) and letters vary!
  for (let ti = 0; ti < 150; ti++) {
    totalCases++;
    const str = tabularNumericStrings[ti % tabularNumericStrings.length];
    const charW = (ch: string) => {
      if (ch === ' ') return 5;
      if (/[.:,;!|il1I()/-]/.test(ch)) return 4;
      if (/[0-9]/.test(ch)) return 10; // Tabular lining figures in Arial/Roboto/Inter!
      if (/[MWmwG]/.test(ch)) return 14;
      return 10;
    };
    let cursor = 2;
    const rects: Array<[number, number]> = [];
    for (const ch of str) {
      const w = charW(ch);
      if (ch !== ' ') rects.push([cursor, cursor + w - 1]);
      cursor += w + 2;
    }
    const W = cursor + 2;
    const H = 20;
    const mask = new Float32Array(W * H);
    for (const [x0, x1] of rects) {
      for (let y = 2; y < 18; y++) {
        for (let x = x0; x <= x1; x++) mask[y * W + x] = 1;
      }
    }
    const conf = estimateMonospaceConfidence({ tightAlphaMask: mask, inkW: W, inkH: H, text: str });
    if (conf >= 0.62) {
      failures.push(`[B3-TABULAR "${str}"] FALSE monospace conf=${conf}`);
    }
  }

  // Test 150 genuine monospace terminal/code lines across pitches 7..32px (including short-ish 8-char and long 30-char lines)
  const monoStrings = [
    ':\\Windows\\System32>whoami',
    'C:\\Users\\Admin\\dev>ipconfig',
    'ssh root@192.168.1.42',
    'const x = items.map(i => i);',
    'git commit -m "fix bug"',
    'npm run build && ls -la',
    'SELECT * FROM users;',
    'chmod 755 ./deploy.sh',
  ];
  for (let mi = 0; mi < 150; mi++) {
    totalCases++;
    const str = monoStrings[mi % monoStrings.length];
    const pitch = 9 + (mi % 14);
    const H = Math.round(pitch * 1.35);
    const W = str.length * pitch;
    const mask = new Float32Array(W * H);
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === ' ') continue;
      const narrow = /[il1I:.;,!|/\\()[\]rtfj<>-]/.test(ch);
      const gw = Math.max(2, Math.round(pitch * (narrow ? 0.34 : 0.72)));
      const cx = i * pitch + pitch * 0.5;
      const x0 = Math.max(0, Math.round(cx - gw / 2));
      const x1 = Math.min(W - 1, x0 + gw - 1);
      for (let y = 2; y < H - 2; y++) {
        for (let x = x0; x <= x1; x++) mask[y * W + x] = 1;
      }
    }
    const conf = estimateMonospaceConfidence({ tightAlphaMask: mask, inkW: W, inkH: H, text: str });
    if (conf < 0.62) {
      failures.push(`[B3-MONO "${str}" pitch=${pitch}] MISSED monospace conf=${conf}`);
    }
  }

  // --- BLOCK 4: 200 ClearType RGB vs BGR vs Colored-Grayscale Subpixel Opposite Tests ---
  for (let si = 0; si < 200; si++) {
    totalCases++;
    const mode = si % 4; // 0=none-gray, 1=none-colored, 2=rgb-cleartype, 3=bgr-cleartype
    const pal = palettes[si % palettes.length];
    const subpixel: 'none' | 'rgb' | 'bgr' = mode === 2 ? 'rgb' : mode === 3 ? 'bgr' : 'none';
    const W = 120;
    const H = 30;
    const glyphs = [0, 1, 2, 3, 4, 5, 6].map((g) => ({
      x0: 12 + g * 14,
      y0: 7,
      x1: 12 + g * 14 + 3,
      y1: 22,
    }));
    const { rgba, runBoxInCrop } = renderSyntheticCrop({
      W,
      H,
      bg: pal.bg,
      ink: pal.ink,
      glyphRects: glyphs,
      aaEdge: subpixel === 'none',
      subpixel,
      seed: 44000 + si,
    });
    const res = extractCleanInkMaskAndColors({ cropRgba: rgba, cropW: W, cropH: H, runBoxInCrop });
    const lumSpan = Math.abs(
      (0.299 * pal.ink[0] + 0.587 * pal.ink[1] + 0.114 * pal.ink[2]) -
      (0.299 * pal.bg[0] + 0.587 * pal.bg[1] + 0.114 * pal.bg[2])
    );
    if (subpixel === 'none' && res.subpixelOrder !== 'none') {
      failures.push(`[B4-FALSE-CT ${pal.name}] got=${res.subpixelOrder} str=${res.subpixelStrength}`);
    }
    if (subpixel !== 'none' && lumSpan >= 60 && res.subpixelOrder !== subpixel) {
      failures.push(`[B4-MISSED-CT ${pal.name} exp=${subpixel}] got=${res.subpixelOrder} str=${res.subpixelStrength}`);
    }
  }

  // --- BLOCK 5: 200 Luminance & Color Fidelity Round-Trip Tests via applySubpixelLcdAndLuminanceMatch ---
  for (let li = 0; li < 200; li++) {
    totalCases++;
    const pal = palettes[li % palettes.length];
    const subpixel: 'none' | 'rgb' | 'bgr' = li % 3 === 0 ? 'none' : li % 3 === 1 ? 'rgb' : 'bgr';
    const outW = 48;
    const outH = 22;
    const subW = outW * 3;
    const over = new Uint8Array(subW * outH);
    for (let s = 0; s < 4; s++) {
      const sx0 = (6 + s * 10) * 3;
      for (let y = 3; y < 19; y++) {
        for (let sx = sx0; sx < sx0 + 9; sx++) over[y * subW + sx] = 255;
      }
    }
    const rgba = applySubpixelLcdAndLuminanceMatch({
      oversampledAlpha: over,
      outW,
      outH,
      inkRgb: pal.ink,
      bgRgb: pal.bg,
      subpixelOrder: subpixel,
      subpixelStrength: subpixel === 'none' ? 0 : 0.8,
      targetMedianContrastRatio: 0.65,
      targetUpperContrastRatio: 0.88,
      matchSourceBrightness: true,
    });
    // Center of stem (x=7, y=10) must ALWAYS hit exact pal.ink RGB with alpha=255 (ZERO color/brightness drift!)
    const p = (10 * outW + 7) * 4;
    const err = Math.hypot(rgba[p] - pal.ink[0], rgba[p + 1] - pal.ink[1], rgba[p + 2] - pal.ink[2]);
    if (err > 2 || rgba[p + 3] !== 255) {
      failures.push(`[B5-CORE ${pal.name} sub=${subpixel}] err=${err.toFixed(1)} alpha=${rgba[p + 3]}`);
    }
  }

  // --- BLOCK 6: 120 Common-Prefix Edit Plan + Core Bounds + Font Score Opposite Cases ---
  for (let k = 0; k < 120; k++) {
    totalCases++;
    // Test empty/identical/newline/tightly-kerned inputs never crash or corrupt
    const inkCols = new Uint8Array(80);
    for (let x = 0; x < 80; x++) inkCols[x] = k % 3 === 0 ? 1 : x % 10 < 7 ? 1 : 0;
    const plan = computeCommonPrefixEditPlan({
      originalText: k % 4 === 0 ? 'Hello World' : 'INVOICE #9042',
      newText: k % 5 === 0 ? '' : k % 4 === 0 ? 'Hi' : 'INVOICE #9999',
      prefixWidthRatio: 0.65,
      inkColHasInk: inkCols,
    });
    if (plan.canPreservePrefix && (plan.splitInkX < 2 || plan.splitInkX >= 79)) {
      failures.push(`[B6-PREFIX k=${k}] invalid splitInkX=${plan.splitInkX}`);
    }
    if (k % 3 === 0 && plan.canPreservePrefix) {
      failures.push(`[B6-PREFIX-TOUCHING k=${k}] falsely split touching glyphs!`);
    }

    // Test computeCalibratedFontSizeFromCoreBounds never explodes on short/wide/tall ratios
    const sz = computeCalibratedFontSizeFromCoreBounds({
      sourceCoreH: 8 + (k % 40),
      sourceCoreW: 12 + (k % 200),
      candidateCoreH: 20 + (k % 20),
      candidateCoreW: 30 + (k % 180),
      calibPx: 48,
    });
    if (!Number.isFinite(sz) || sz < 6) {
      failures.push(`[B6-CALIB k=${k}] invalid size=${sz}`);
    }

    // Test scoreFontTemplateMatch invariants (self-match ~ 1.0, valid [0,1] range)
    const m = new Float32Array(20 * 14);
    for (let i = 0; i < m.length; i++) m[i] = i % 5 < 2 ? 1 : 0;
    const sc = scoreFontTemplateMatch({
      targetMask: m,
      targetW: 20,
      targetH: 14,
      targetOriginalAspect: 20 / 14,
      candidateMask: m,
      candW: 20,
      candH: 14,
    });
    if (sc.score < 0.99 || sc.score > 1) {
      failures.push(`[B6-SCORE k=${k}] self-match score=${sc.score}`);
    }
  }

  // --- BLOCK 7: 120 Two-Way Opposite-Path Guards (Aiden Johnston + ravii Proof Standard) ---
  const makeWordRects = (startX: number, startY: number, glyphH: number, count: number) => {
    const stemW = Math.max(2, Math.round(glyphH * 0.22));
    const pitch = Math.max(stemW + 4, Math.round(glyphH * 0.65));
    const rects: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
    for (let g = 0; g < count; g++) {
      const gx = startX + g * pitch;
      rects.push({ x0: gx, y0: startY, x1: gx + stemW - 1, y1: startY + glyphH - 1 });
    }
    return rects;
  };
  // 7A (40 cases): Diagonal gradients (>=28 RGB) MUST trigger hasGradientBackground=true,
  // while flat/slightly noisy solid backgrounds (<=3 RGB) MUST stay hasGradientBackground=false.
  for (let k = 0; k < 40; k++) {
    totalCases++;
    const isDiag = k % 2 === 0;
    const base: [number, number, number] = k % 4 < 2 ? [26, 36, 56] : [235, 226, 214];
    const delta = isDiag ? 28 + (k % 5) * 8 : 0;
    const end: [number, number, number] = isDiag
      ? [clampByte(base[0] + delta), clampByte(base[1] + delta * 0.6), clampByte(base[2] - delta * 0.4)]
      : base;
    const ink: [number, number, number] = k % 4 < 2 ? [244, 246, 250] : [18, 22, 32];
    const rects = makeWordRects(14, 16, 18, 6);
    const { rgba, runBoxInCrop } = renderSyntheticCrop({
      W: 132,
      H: 48,
      bg: base,
      bgEnd: end,
      gradDir: isDiag ? 'diag' : 'none',
      ink,
      glyphRects: rects,
      noiseAmp: isDiag ? 0 : 2,
      seed: 7000 + k,
    });
    const ext = extractCleanInkMaskAndColors({ cropRgba: rgba, cropW: 132, cropH: 48, runBoxInCrop });
    if (isDiag && !ext.hasGradientBackground) {
      failures.push(`[B7A-DIAG-POS k=${k} delta=${delta}] missed diagonal gradient`);
    }
    if (!isDiag && ext.hasGradientBackground) {
      failures.push(`[B7A-FLAT-OPP k=${k}] false-triggered gradient on flat±2 noisy bg`);
    }
  }

  // 7B (40 cases): x-Height-only ("soon") & ALL-CAPS ("ADMIN") edits MUST get >=0.88em ascender
  // and >=0.30em descender headroom, while extreme top/bottom corner text MUST clamp cleanly inside [0,1].
  for (let k = 0; k < 40; k++) {
    totalCases++;
    const fontPx = 12 + (k % 6) * 4;
    const canvasW = 1000;
    const canvasH = 1200;
    const mode = k % 4; // 0=x-height only, 1=ALL-CAPS, 2=top-corner clamp, 3=bottom-corner clamp
    const baselineY = mode === 2 ? 12 : mode === 3 ? canvasH - 4 : 300 + (k % 5) * 40;
    const inkH = mode === 0 ? fontPx * 0.5 : mode === 1 ? fontPx * 0.72 : fontPx * 0.75;
    const inkTop = Math.max(0, baselineY - inkH);
    const rect = computeSafeOcrEditBoxBounds({
      inkAbsX: mode === 2 ? 3 : 80,
      inkAbsY: inkTop,
      inkAbsW: 90,
      inkAbsH: inkH,
      baselineAbsY: baselineY,
      fontSizePx: fontPx,
      canvasW,
      canvasH,
      pageWidthPt: canvasW / 1.5,
      pageHeightPt: canvasH / 1.5,
    });
    const topPx = rect.y * canvasH;
    const botPx = (rect.y + rect.h) * canvasH;
    const ascEm = (baselineY - topPx) / fontPx;
    const descEm = (botPx - baselineY) / fontPx;
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > 1.0001 || rect.y + rect.h > 1.0001) {
      failures.push(`[B7B-BOUNDS mode=${mode} k=${k}] out of [0,1] bounds: ${JSON.stringify(rect)}`);
    }
    if ((mode === 0 || mode === 1) && (ascEm < 0.88 || descEm < 0.3)) {
      failures.push(`[B7B-HEADROOM mode=${mode} k=${k}] asc=${ascEm.toFixed(2)}em desc=${descEm.toFixed(2)}em`);
    }
  }

  // 7C (40 cases): JPEG DCT Gibbs ringing resistance (positive path: skips top 2% ringing spike)
  // vs crisp thin 1px PNG text (opposite path: zero halo keeps peak core saturation without washout).
  for (let k = 0; k < 40; k++) {
    totalCases++;
    const isJpegRing = k % 2 === 0;
    const isYellowDark = k % 4 >= 2;
    const bg: [number, number, number] = isYellowDark ? [30, 41, 59] : [255, 255, 255];
    const trueInk: [number, number, number] = isYellowDark ? [242, 206, 36] : [17, 24, 39];
    const spikeInk: [number, number, number] = isYellowDark ? [255, 248, 125] : [0, 0, 0];
    const W = 128;
    const H = 44;
    const rects = makeWordRects(14, 12, isJpegRing ? 18 : 13, 6);
    const { rgba, runBoxInCrop } = renderSyntheticCrop({
      W,
      H,
      bg,
      ink: trueInk,
      glyphRects: rects,
      aaEdge: true,
      seed: 7500 + k,
    });
    if (isJpegRing) {
      const rng = createRng(7800 + k);
      // Inject realistic 8x8 DCT mosquito ringing halo (d=6..18) in background pixels >=2px from ink
      for (let y = 10; y <= 32; y++) {
        for (let x = 12; x <= 104; x++) {
          const p = (y * W + x) * 4;
          const d = Math.hypot(rgba[p] - bg[0], rgba[p + 1] - bg[1], rgba[p + 2] - bg[2]);
          if (d < 4) {
            const sign = rng() < 0.5 ? -1 : 1;
            const amp = 6 + rng() * 8;
            rgba[p] = clampByte(bg[0] + sign * amp);
            rgba[p + 1] = clampByte(bg[1] + sign * amp);
            rgba[p + 2] = clampByte(bg[2] + sign * amp);
          }
        }
      }
      // Inject top ~2% Gibbs ringing overshoot spike inside glyph strokes
      let spiked = 0;
      for (const g of rects) {
        for (let y = g.y0; y <= g.y0 + 1; y++) {
          for (let x = g.x0; x <= g.x0 + 1; x++) {
            const p = (y * W + x) * 4;
            rgba[p] = spikeInk[0];
            rgba[p + 1] = spikeInk[1];
            rgba[p + 2] = spikeInk[2];
            spiked++;
          }
        }
      }
      assert.ok(spiked > 0);
    }
    const ext = extractCleanInkMaskAndColors({ cropRgba: rgba, cropW: W, cropH: H, runBoxInCrop });
    const err = Math.hypot(ext.inkRgb[0] - trueInk[0], ext.inkRgb[1] - trueInk[1], ext.inkRgb[2] - trueInk[2]);
    if (err > 18) {
      failures.push(`[B7C-RING jpeg=${isJpegRing} dark=${isYellowDark} k=${k}] got=${ext.inkColor}(${ext.inkRgb}) exp=[${trueInk}] err=${err.toFixed(1)}`);
    }
    if (isJpegRing && !isYellowDark && ext.inkColor === '#000000') {
      failures.push(`[B7C-RING-BLACK k=${k}] collapsed #111827 to #000000 under JPEG ringing!`);
    }
  }

  // 7D (20 cases): Touching inside-runBox higher-contrast foreign-color pixels (e.g. black cursor,
  // verified badge, or adjacent line stroke physically touching a colored sender name glyph so
  // connected-component border rejection cannot drop it) MUST be rejected by dominant RGB-ray filtering,
  // while clean single-color runs (opposite path) keep exact saturation.
  for (let k = 0; k < 20; k++) {
    totalCases++;
    const hasTouchingForeign = k % 2 === 0;
    const isDark = k % 4 >= 2;
    const bg: [number, number, number] = isDark ? [32, 44, 51] : [255, 255, 255];
    const ink: [number, number, number] = isDark ? [245, 158, 11] : [0, 168, 132];
    const foreign: [number, number, number] = isDark ? [255, 255, 255] : [0, 0, 0];
    const W = 132;
    const H = 44;
    const rects = makeWordRects(14, 12, 18, 6);
    const { rgba, runBoxInCrop } = renderSyntheticCrop({
      W,
      H,
      bg,
      ink,
      glyphRects: rects,
      aaEdge: true,
      seed: 7900 + k,
    });
    if (hasTouchingForeign) {
      // Paint a 3x10 high-contrast foreign accent physically TOUCHING the last glyph inside runBoxInCrop
      const last = rects[rects.length - 1];
      for (let y = last.y0 + 2; y <= last.y0 + 11; y++) {
        for (let x = last.x1; x <= Math.min(W - 2, last.x1 + 2); x++) {
          const p = (y * W + x) * 4;
          rgba[p] = foreign[0];
          rgba[p + 1] = foreign[1];
          rgba[p + 2] = foreign[2];
        }
      }
    }
    const ext = extractCleanInkMaskAndColors({ cropRgba: rgba, cropW: W, cropH: H, runBoxInCrop });
    const err = Math.hypot(ext.inkRgb[0] - ink[0], ext.inkRgb[1] - ink[1], ext.inkRgb[2] - ink[2]);
    if (err > 18) {
      failures.push(`[B7D-RAY touching=${hasTouchingForeign} dark=${isDark} k=${k}] got=${ext.inkColor}(${ext.inkRgb}) exp=[${ink}] err=${err.toFixed(1)}`);
    }
  }

  // 7E (20 cases): Non-ClearType shiny-edge calibration & dark-mode shade fidelity (BOTH ways!)
  // - Grayscale (subpixelOrder='none') over-dense anti-aliased fringes MUST calm down when
  //   targetMedianContrastRatio is lower (0.62), while 100% solid core stays exact alpha=255.
  // - Dark-mode muted off-white 13px text (#E8E8E8 = [232,232,232]) MUST preserve its exact shade
  //   (NEVER artificially boosted +12 into shiny #F4F4F4/#FFFFFF), while crisp #FFFFFF stays #FFFFFF.
  for (let k = 0; k < 20; k++) {
    totalCases++;
    if (k < 10) {
      const outW = 16;
      const outH = 16;
      const over = new Uint8Array(outW * 3 * outH);
      for (let y = 2; y <= 13; y++) {
        // 1px fringe (cov=0.72) on left/right of solid 2px core (cov=1.0)
        for (let sx = 5 * 3; sx < 6 * 3; sx++) over[y * outW * 3 + sx] = 184;
        for (let sx = 6 * 3; sx < 8 * 3; sx++) over[y * outW * 3 + sx] = 255;
        for (let sx = 8 * 3; sx < 9 * 3; sx++) over[y * outW * 3 + sx] = 184;
      }
      const uncalibrated = applySubpixelLcdAndLuminanceMatch({
        oversampledAlpha: over,
        outW,
        outH,
        inkRgb: [220, 224, 228],
        bgRgb: [24, 28, 34],
        subpixelOrder: 'none',
        subpixelStrength: 0,
        targetMedianContrastRatio: 0.98,
        matchSourceBrightness: true,
      });
      const calibrated = applySubpixelLcdAndLuminanceMatch({
        oversampledAlpha: over,
        outW,
        outH,
        inkRgb: [220, 224, 228],
        bgRgb: [24, 28, 34],
        subpixelOrder: 'none',
        subpixelStrength: 0,
        targetMedianContrastRatio: 0.62,
        matchSourceBrightness: true,
      });
      const fringeUn = uncalibrated[(8 * outW + 5) * 4 + 3];
      const fringeCal = calibrated[(8 * outW + 5) * 4 + 3];
      const coreCalAlpha = calibrated[(8 * outW + 6) * 4 + 3];
      const coreCalR = calibrated[(8 * outW + 6) * 4];
      if (!(fringeCal < fringeUn - 8)) {
        failures.push(`[B7E-SHINY-CAL k=${k}] grayscale edge-gamma did not calm shiny fringe (un=${fringeUn} cal=${fringeCal})`);
      }
      if (coreCalAlpha !== 255 || Math.abs(coreCalR - 220) > 1) {
        failures.push(`[B7E-SHINY-CORE k=${k}] core pixel dimmed! alpha=${coreCalAlpha} R=${coreCalR}`);
      }
    } else {
      const isPureWhite = k % 2 === 1;
      const ink: [number, number, number] = isPureWhite ? [255, 255, 255] : [232, 232, 232];
      const rects = makeWordRects(12, 12, 13, 6);
      const { rgba, runBoxInCrop } = renderSyntheticCrop({
        W: 120,
        H: 40,
        bg: [28, 30, 34],
        ink,
        glyphRects: rects,
        aaEdge: true,
        seed: 8100 + k,
      });
      const ext = extractCleanInkMaskAndColors({ cropRgba: rgba, cropW: 120, cropH: 40, runBoxInCrop });
      const err = Math.hypot(ext.inkRgb[0] - ink[0], ext.inkRgb[1] - ink[1], ext.inkRgb[2] - ink[2]);
      if (err > 5) {
        failures.push(`[B7E-SHADE white=${isPureWhite} k=${k}] got=${ext.inkColor}(${ext.inkRgb}) exp=[${ink}] err=${err.toFixed(1)}`);
      }
      if (!isPureWhite && ext.inkColor === '#FFFFFF') {
        failures.push(`[B7E-SHADE-BOOST k=${k}] muted #E8E8E8 falsely boosted to #FFFFFF!`);
      }
    }
  }

  console.log(`ADVERSARIAL_STRESS_SUMMARY: total=${totalCases}, failures=${failures.length}`);
  if (failures.length > 0) {
    console.log('SAMPLE_FAILURES:\n' + failures.slice(0, 35).join('\n'));
  }
  assert.equal(
    failures.length,
    0,
    `${failures.length} / ${totalCases} adversarial stress cases failed!\nFirst 15:\n${failures.slice(0, 15).join('\n')}`
  );
});
