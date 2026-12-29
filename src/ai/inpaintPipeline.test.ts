import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeInpaintCropWindow,
  buildRectEraseMaskAlpha,
  buildMiganInputTensors,
  measureBorderTextureComplexity,
  miganOutputToFeatheredPatchRgba,
  reconstructMaskedPatchDetailed,
  reconstructMaskedPatchFallback,
} from './inpaintPipeline';

test('computeInpaintCropWindow creates near-square context around mask and aligns infer dims to multiples of 8', () => {
  const win = computeInpaintCropWindow({ x: 300, y: 400, w: 120, h: 40 }, 1200, 1600, 512);
  assert.ok(win.cropRect.x < 300);
  assert.ok(win.cropRect.y < 400);
  assert.ok(win.cropRect.w >= 256);
  assert.ok(win.cropRect.h >= 256);
  assert.equal(win.inferWidth % 8, 0);
  assert.equal(win.inferHeight % 8, 0);
  assert.ok(win.inferWidth <= 512 && win.inferHeight <= 512);
});

test('measureBorderTextureComplexity distinguishes smooth gradients from rich noisy textures', () => {
  const w = 48;
  const h = 48;
  const smooth = new Uint8ClampedArray(w * h * 4);
  const noisy = new Uint8ClampedArray(w * h * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      smooth[p] = 30 + x * 3;
      smooth[p + 1] = 80 + y * 2;
      smooth[p + 2] = 200;
      smooth[p + 3] = 255;

      const checker = (x + y) % 2 === 0 ? 40 : 210;
      noisy[p] = checker;
      noisy[p + 1] = 255 - checker;
      noisy[p + 2] = checker;
      noisy[p + 3] = 255;
    }
  }

  const smoothScore = measureBorderTextureComplexity(smooth, w, h, { x: 16, y: 16, w: 16, h: 16 });
  const noisyScore = measureBorderTextureComplexity(noisy, w, h, { x: 16, y: 16, w: 16, h: 16 });
  assert.ok(smoothScore < 3, `Expected smooth gradient score < 3, got ${smoothScore}`);
  assert.ok(noisyScore > 50, `Expected high texture score > 50, got ${noisyScore}`);
});

test('buildMiganInputTensors enforces uint8 RGB CHW and keep=255 / erase=0 mask polarity', () => {
  const w = 4;
  const h = 4;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 10;
    rgba[i * 4 + 1] = 20;
    rgba[i * 4 + 2] = 30;
    rgba[i * 4 + 3] = 255;
  }
  const eraseMask = buildRectEraseMaskAlpha(w, h, { x: 1, y: 1, w: 2, h: 2 });
  const { image, mask } = buildMiganInputTensors(rgba, w, h, eraseMask);

  assert.equal(image.length, 3 * w * h);
  assert.equal(image[0], 10);
  assert.equal(image[w * h], 20);
  assert.equal(image[2 * w * h], 30);

  assert.equal(mask[0], 255);
  assert.equal(mask[1 * w + 1], 0);
  assert.equal(mask[2 * w + 2], 0);
  assert.equal(mask[3 * w + 3], 255);
});

test('miganOutputToFeatheredPatchRgba preserves exterior and uses inpainted RGB inside mask', () => {
  const w = 10;
  const h = 10;
  const hw = w * h;
  const original = new Uint8ClampedArray(hw * 4);
  for (let i = 0; i < hw; i++) {
    original[i * 4] = 20;
    original[i * 4 + 1] = 20;
    original[i * 4 + 2] = 20;
    original[i * 4 + 3] = 255;
  }
  const miganOut = new Uint8Array(3 * hw).fill(220);
  const eraseMask = buildRectEraseMaskAlpha(w, h, { x: 4, y: 4, w: 2, h: 2 });

  const patched = miganOutputToFeatheredPatchRgba(miganOut, original, eraseMask, w, h, 1);
  assert.equal(patched[0], 20);
  const centerIdx = (4 * w + 4) * 4;
  assert.equal(patched[centerIdx], 220);
  assert.equal(patched[centerIdx + 3], 255);
});

test('reconstructMaskedPatchFallback removes yellow watermark over a diagonal blue-to-teal gradient with <=3 RGB error', () => {
  const w = 40;
  const h = 40;
  const rgba = new Uint8ClampedArray(w * h * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      rgba[p] = 30 + x * 2;
      rgba[p + 1] = 90 + x + y;
      rgba[p + 2] = 190 + y;
      rgba[p + 3] = 255;
    }
  }
  // Draw bright yellow "DRAFT WATERMARK" ink inside (12..28, 14..24)
  for (let y = 14; y < 24; y++) {
    for (let x = 12; x < 28; x++) {
      const p = (y * w + x) * 4;
      rgba[p] = 254;
      rgba[p + 1] = 240;
      rgba[p + 2] = 138;
    }
  }

  const eraseMask = buildRectEraseMaskAlpha(w, h, { x: 12, y: 14, w: 16, h: 10 });
  const { rgba: reconstructed, mode } = reconstructMaskedPatchDetailed(rgba, eraseMask, w, h, 24);
  assert.equal(mode, 'plane');

  const pCenter = (19 * w + 20) * 4;
  // Expected exact gradient at (20, 19): R=70, G=129, B=209
  assert.ok(Math.abs(reconstructed[pCenter] - 70) <= 3, `Expected R~70, got ${reconstructed[pCenter]}`);
  assert.ok(Math.abs(reconstructed[pCenter + 1] - 129) <= 3, `Expected G~129, got ${reconstructed[pCenter + 1]}`);
  assert.ok(Math.abs(reconstructed[pCenter + 2] - 209) <= 3, `Expected B~209, got ${reconstructed[pCenter + 2]}`);
});

function setPixel(buf: Uint8ClampedArray, w: number, x: number, y: number, r: number, g: number, b: number) {
  const p = (y * w + x) * 4;
  buf[p] = r;
  buf[p + 1] = g;
  buf[p + 2] = b;
  buf[p + 3] = 255;
}

function maxDiffAt(
  buf: Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number
): number {
  const p = (y * w + x) * 4;
  return Math.max(Math.abs(buf[p] - r), Math.abs(buf[p + 1] - g), Math.abs(buf[p + 2] - b));
}

test('banner seam crossing (Northwind navy header over white page) heals with razor-sharp edge and zero gradient smear', () => {
  const w = 220;
  const h = 140;
  const seamY = 82;
  const rgba = new Uint8ClampedArray(w * h * 4);

  for (let y = 0; y < h; y++) {
    const isNavy = y < seamY;
    for (let x = 0; x < w; x++) {
      if (y === seamY) {
        // Include a realistic 1px subpixel anti-aliased banner seam row
        setPixel(rgba, w, x, y, 136, 140, 149);
      } else if (isNavy) {
        setPixel(rgba, w, x, y, 18, 26, 43);
      } else {
        setPixel(rgba, w, x, y, 255, 255, 255);
      }
    }
  }

  // Draw bold white title inside the navy banner ("NORTHWIND SYSTEMS INC.")
  for (let y = 36; y < 56; y++) {
    for (let x = 30; x < 145; x++) {
      if ((x - 30) % 7 < 4) setPixel(rgba, w, x, y, 255, 255, 255);
    }
  }
  // Draw nearby right-side subtitle ("MASTER SERVICES") close to the right edge of the selection
  for (let y = 40; y < 52; y++) {
    for (let x = 160; x < 174; x++) {
      if ((x - 160) % 4 < 2) setPixel(rgba, w, x, y, 210, 220, 235);
    }
  }

  // Drag box crossing past seamY onto white paper (exact user scenario from bug screenshot!)
  const rect = { x: 24, y: 26, w: 132, h: 72 }; // y=26..97 crosses seamY=82
  const mask = buildRectEraseMaskAlpha(w, h, rect);
  const { rgba: out, mode } = reconstructMaskedPatchDetailed(rgba, mask, w, h, 24);
  assert.equal(mode, 'horizontal-seam');

  // Verify every single pixel inside the masked region matches the exact structural background
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const [er, eg, eb] = y < seamY ? [18, 26, 43] : y === seamY ? [136, 140, 149] : [255, 255, 255];
      const err = maxDiffAt(out, w, x, y, er, eg, eb);
      assert.ok(err <= 2, `Mismatch at (${x},${y}): expected (${er},${eg},${eb}), err=${err}`);
    }
  }
});

test('banner seam crossing touching left page edge (x=0) and stopping 1px above seam both heal cleanly', () => {
  const w = 160;
  const h = 120;
  const seamY = 70;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y < seamY) setPixel(rgba, w, x, y, 20, 30, 50);
      else setPixel(rgba, w, x, y, 255, 255, 255);
    }
  }
  // Text inside mask
  for (let y = 30; y < 48; y++) {
    for (let x = 4; x < 90; x++) setPixel(rgba, w, x, y, 255, 255, 255);
  }

  // Case 1: Touches x=0 and crosses seamY
  const edgeRect = { x: 0, y: 20, w: 100, h: 66 };
  const res1 = reconstructMaskedPatchDetailed(rgba, buildRectEraseMaskAlpha(w, h, edgeRect), w, h, 24);
  assert.equal(res1.mode, 'horizontal-seam');
  for (let y = edgeRect.y; y < edgeRect.y + edgeRect.h; y++) {
    for (let x = edgeRect.x; x < edgeRect.x + edgeRect.w; x++) {
      const [er, eg, eb] = y < seamY ? [20, 30, 50] : [255, 255, 255];
      assert.ok(maxDiffAt(res1.rgba, w, x, y, er, eg, eb) <= 2);
    }
  }

  // Case 2: Stops right at seamY (1px above white paper so bottom perimeter ring sees white!)
  const flushRect = { x: 20, y: 20, w: 90, h: 50 }; // y=20..69 (all navy), y=70 is white!
  const res2 = reconstructMaskedPatchDetailed(rgba, buildRectEraseMaskAlpha(w, h, flushRect), w, h, 24);
  assert.equal(res2.mode, 'horizontal-seam');
  for (let y = flushRect.y; y < flushRect.y + flushRect.h; y++) {
    for (let x = flushRect.x; x < flushRect.x + flushRect.w; x++) {
      assert.ok(maxDiffAt(res2.rgba, w, x, y, 20, 30, 50) <= 2);
    }
  }
});

test('vertical sidebar seam heals with razor-sharp vertical split', () => {
  const w = 160;
  const h = 140;
  const seamX = 68;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < seamX) setPixel(rgba, w, x, y, 30, 41, 59);
      else setPixel(rgba, w, x, y, 252, 252, 254);
    }
  }
  // Draw overlapping label crossing sidebar border
  for (let y = 50; y < 74; y++) {
    for (let x = 44; x < 102; x++) setPixel(rgba, w, x, y, 245, 158, 11);
  }

  const rect = { x: 40, y: 42, w: 68, h: 44 };
  const res = reconstructMaskedPatchDetailed(rgba, buildRectEraseMaskAlpha(w, h, rect), w, h, 24);
  assert.equal(res.mode, 'vertical-seam');

  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const [er, eg, eb] = x < seamX ? [30, 41, 59] : [252, 252, 254];
      assert.ok(maxDiffAt(res.rgba, w, x, y, er, eg, eb) <= 2);
    }
  }
});

test('1px horizontal divider line and zebra-striped table rows heal crisply without blurring', () => {
  const w = 160;
  const h = 120;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const isStripe = y >= 50 && y < 72;
    const isDivider = y === 36 || y === 50 || y === 72;
    for (let x = 0; x < w; x++) {
      if (isDivider) setPixel(rgba, w, x, y, 148, 163, 184);
      else if (isStripe) setPixel(rgba, w, x, y, 238, 242, 247);
      else setPixel(rgba, w, x, y, 255, 255, 255);
    }
  }
  // Erase text sitting over the divider + zebra row
  for (let y = 30; y < 80; y++) {
    for (let x = 40; x < 120; x++) setPixel(rgba, w, x, y, 17, 24, 39);
  }

  const rect = { x: 38, y: 28, w: 84, h: 56 };
  const res = reconstructMaskedPatchDetailed(rgba, buildRectEraseMaskAlpha(w, h, rect), w, h, 24);
  assert.equal(res.mode, 'horizontal-seam');

  assert.ok(maxDiffAt(res.rgba, w, 80, 36, 148, 163, 184) <= 2);
  assert.ok(maxDiffAt(res.rgba, w, 80, 50, 148, 163, 184) <= 2);
  assert.ok(maxDiffAt(res.rgba, w, 80, 60, 238, 242, 247) <= 2);
  assert.ok(maxDiffAt(res.rgba, w, 80, 72, 148, 163, 184) <= 2);
  assert.ok(maxDiffAt(res.rgba, w, 80, 78, 255, 255, 255) <= 2);
});

test('rectangular L-corner of a bordered card restores interior fill and 1px corner borders cleanly', () => {
  const w = 160;
  const h = 140;
  const cardX = 76;
  const cardY = 64;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= cardX && y >= cardY) {
        if (x === cardX || y === cardY) setPixel(rgba, w, x, y, 100, 116, 139);
        else setPixel(rgba, w, x, y, 219, 234, 254);
      } else {
        setPixel(rgba, w, x, y, 255, 255, 255);
      }
    }
  }
  // Draw badge overlapping the top-left corner of the card
  for (let y = 52; y < 80; y++) {
    for (let x = 62; x < 98; x++) setPixel(rgba, w, x, y, 220, 38, 38);
  }

  const rect = { x: 58, y: 48, w: 46, h: 40 };
  const res = reconstructMaskedPatchDetailed(rgba, buildRectEraseMaskAlpha(w, h, rect), w, h, 24);
  assert.equal(res.mode, 'corner');

  // Outside card -> white
  assert.ok(maxDiffAt(res.rgba, w, 65, 55, 255, 255, 255) <= 2);
  assert.ok(maxDiffAt(res.rgba, w, 88, 55, 255, 255, 255) <= 2);
  assert.ok(maxDiffAt(res.rgba, w, 65, 75, 255, 255, 255) <= 2);
  // 1px corner borders -> slate
  assert.ok(maxDiffAt(res.rgba, w, 76, 64, 100, 116, 139) <= 2);
  assert.ok(maxDiffAt(res.rgba, w, 90, 64, 100, 116, 139) <= 2);
  assert.ok(maxDiffAt(res.rgba, w, 76, 78, 100, 116, 139) <= 2);
  // Card interior -> soft blue
  assert.ok(maxDiffAt(res.rgba, w, 88, 76, 219, 234, 254) <= 2);
});

test('anti-streak guard: neighboring glyphs on left/right edges of white text or dark icon never streak across patch', () => {
  const w = 140;
  const h = 80;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) setPixel(rgba, w, x, y, 255, 255, 255);
  }
  // Draw "hello [world] again": strokes on BOTH left (x=28..35) and right (x=88..95) at exact same rows!
  for (let y = 32; y < 46; y++) {
    setPixel(rgba, w, 30, y, 15, 23, 42);
    setPixel(rgba, w, 31, y, 15, 23, 42);
    setPixel(rgba, w, 35, y, 15, 23, 42);
    setPixel(rgba, w, 89, y, 15, 23, 42);
    setPixel(rgba, w, 90, y, 15, 23, 42);
    setPixel(rgba, w, 94, y, 15, 23, 42);
  }
  // Masked target word in the middle
  for (let y = 32; y < 46; y++) {
    for (let x = 40; x < 84; x++) setPixel(rgba, w, x, y, 15, 23, 42);
  }

  const rect = { x: 38, y: 28, w: 48, h: 24 };
  const res = reconstructMaskedPatchDetailed(rgba, buildRectEraseMaskAlpha(w, h, rect), w, h, 24);
  assert.equal(res.mode, 'plane');
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      assert.ok(maxDiffAt(res.rgba, w, x, y, 255, 255, 255) <= 2);
    }
  }
});

test('250 randomized cross-boundary fuzz cases (horizontal banners, vertical sidebars, gradients) heal with <=4 RGB error', () => {
  let seed = 0x51f15e;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  const randInt = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

  for (let trial = 0; trial < 250; trial++) {
    const kind = trial % 3; // 0 = horiz banner, 1 = vert sidebar, 2 = smooth gradient
    const w = randInt(96, 150);
    const h = randInt(96, 150);
    const rgba = new Uint8ClampedArray(w * h * 4);
    const expected = new Uint8ClampedArray(w * h * 4);

    const c1: [number, number, number] = [randInt(10, 80), randInt(10, 80), randInt(15, 95)];
    const c2: [number, number, number] = [randInt(185, 255), randInt(185, 255), randInt(185, 255)];

    const maskW = randInt(24, Math.min(64, w - 24));
    const maskH = randInt(24, Math.min(64, h - 24));
    const touchEdge = trial % 7 === 0;
    const maskX = kind === 0 && touchEdge ? 0 : randInt(12, w - maskW - 12);
    const maskY = kind === 1 && touchEdge ? 0 : randInt(12, h - maskH - 12);

    if (kind === 0) {
      const seamY = randInt(maskY + 3, maskY + maskH - 4);
      for (let y = 0; y < h; y++) {
        const c = y < seamY ? c1 : c2;
        for (let x = 0; x < w; x++) {
          setPixel(rgba, w, x, y, c[0], c[1], c[2]);
          setPixel(expected, w, x, y, c[0], c[1], c[2]);
        }
      }
    } else if (kind === 1) {
      const seamX = randInt(maskX + 3, maskX + maskW - 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const c = x < seamX ? c1 : c2;
          setPixel(rgba, w, x, y, c[0], c[1], c[2]);
          setPixel(expected, w, x, y, c[0], c[1], c[2]);
        }
      }
    } else {
      const gx = (rand() - 0.5) * 80;
      const gy = (rand() - 0.5) * 80;
      const baseR = randInt(70, 175);
      const baseG = randInt(70, 175);
      const baseB = randInt(70, 175);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const r = Math.max(0, Math.min(255, Math.round(baseR + (gx * x) / w + (gy * y) / h)));
          const g = Math.max(0, Math.min(255, Math.round(baseG + (gx * x) / w)));
          const b = Math.max(0, Math.min(255, Math.round(baseB + (gy * y) / h)));
          setPixel(rgba, w, x, y, r, g, b);
          setPixel(expected, w, x, y, r, g, b);
        }
      }
    }

    // Corrupt interior of mask with bright orange foreground content
    for (let y = maskY + 2; y < maskY + maskH - 2; y++) {
      for (let x = maskX + 2; x < maskX + maskW - 2; x++) {
        setPixel(rgba, w, x, y, 249, 115, 22);
      }
    }

    const mask = buildRectEraseMaskAlpha(w, h, { x: maskX, y: maskY, w: maskW, h: maskH });
    const out = reconstructMaskedPatchFallback(rgba, mask, w, h, 24);

    let worstErr = 0;
    for (let y = maskY; y < maskY + maskH; y++) {
      for (let x = maskX; x < maskX + maskW; x++) {
        const p = (y * w + x) * 4;
        const err = Math.max(
          Math.abs(out[p] - expected[p]),
          Math.abs(out[p + 1] - expected[p + 1]),
          Math.abs(out[p + 2] - expected[p + 2])
        );
        if (err > worstErr) worstErr = err;
      }
    }
    assert.ok(
      worstErr <= 4,
      `Fuzz trial #${trial} (kind=${kind}, mask=${maskX},${maskY} ${maskW}x${maskH}) exceeded tolerance: worstErr=${worstErr}`
    );
  }
});

test('regression (barcode bug): banner selection whose bottom edge lands directly on black heading text heals as horizontal-seam with ZERO vertical stripes', () => {
  const w = 220;
  const h = 150;
  const seamY = 78;
  const rgba = new Uint8ClampedArray(w * h * 4);

  // Navy header above seamY, white paper below
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y < seamY) setPixel(rgba, w, x, y, 18, 26, 43);
      else setPixel(rgba, w, x, y, 255, 255, 255);
    }
  }

  // White logo inside navy banner
  for (let y = 32; y < 52; y++) {
    for (let x = 28; x < 140; x++) {
      if ((x - 28) % 6 < 3) setPixel(rgba, w, x, y, 255, 255, 255);
    }
  }

  // Bold black heading ("1. Scope of Consulting") right at y=104..118 — directly touching bottom border of selection!
  for (let y = 104; y < 118; y++) {
    for (let x = 34; x < 170; x++) {
      // Alternating glyph strokes simulating real bold heading letters
      if ((x - 34) % 5 < 3) setPixel(rgba, w, x, y, 15, 23, 42);
    }
  }

  // Selection spans from inside navy banner (y=18) down to y=103 so bottom border strip lands RIGHT ON the black heading!
  const rect = { x: 24, y: 18, w: 126, h: 86 };
  const mask = buildRectEraseMaskAlpha(w, h, rect);
  const { rgba: out, mode } = reconstructMaskedPatchDetailed(rgba, mask, w, h, 24);

  assert.equal(mode, 'horizontal-seam', `Expected horizontal-seam, got ${mode}`);

  // Verify zero vertical barcode stripes and crisp seam
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const [er, eg, eb] = y < seamY ? [18, 26, 43] : [255, 255, 255];
      const err = maxDiffAt(out, w, x, y, er, eg, eb);
      assert.ok(err <= 2, `Barcode/seam artifact at (${x},${y}): expected (${er},${eg},${eb}), err=${err}`);
    }
  }
});

test('regression (dense text paragraph): measureBorderTextureComplexity stays below MI-GAN threshold (14) when boxing a middle line with anti-aliased text touching top & bottom', () => {
  const w = 220;
  const h = 90;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) setPixel(rgba, w, x, y, 255, 255, 255);
  }
  // Draw 3 tightly spaced lines of anti-aliased PDF body text (only 2px vertical gap)
  const lineYs = [20, 36, 52];
  for (const ly of lineYs) {
    for (let y = ly; y < ly + 13; y++) {
      for (let x = 12; x < 208; x++) {
        const mod = (x - 12) % 7;
        if (mod === 1 || mod === 2) setPixel(rgba, w, x, y, 18, 24, 38); // ink stem
        else if (mod === 0 || mod === 3) setPixel(rgba, w, x, y, 130, 138, 150); // anti-aliased edge
      }
    }
  }

  // Wide thin box around middle line (y=35..50) so BOTH top and bottom 6px rings land on dense text!
  const score = measureBorderTextureComplexity(rgba, w, h, { x: 14, y: 35, w: 192, h: 15 });
  assert.ok(
    score < 14,
    `Expected dense anti-aliased paragraph border complexity < 14 (fast local heal), got ${score.toFixed(2)}`
  );
});

test('regression (horizontal gray streaks): dense multi-line paragraph with aligned horizontal glyph bars on both left & right edges heals as pure white plane with ZERO streaks', () => {
  const w = 220;
  const h = 130;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) setPixel(rgba, w, x, y, 255, 255, 255);
  }

  // Draw 3 realistic lines of body text with aligned x-height crossbars & baselines on BOTH sides of x=70..146
  const lineTops = [26, 52, 78];
  for (const top of lineTops) {
    for (let x = 16; x < 204; x++) {
      const mod = (x - 16) % 9;
      // Continuous-looking horizontal crossbars (e.g. "e", "t", "f", "=") spanning 5..7px chunks
      if (mod < 7) {
        setPixel(rgba, w, x, top + 4, 24, 32, 48);
        setPixel(rgba, w, x, top + 11, 24, 32, 48);
      }
      // Vertical stems with anti-aliasing
      if (mod === 1 || mod === 2) {
        for (let dy = 0; dy < 13; dy++) {
          setPixel(rgba, w, x, top + dy, 20, 28, 42);
        }
      } else if (mod === 0 || mod === 3) {
        for (let dy = 0; dy < 13; dy++) {
          setPixel(rgba, w, x, top + dy, 130, 138, 150);
        }
      }
    }
  }

  // Erase a tall box across the middle of the paragraph (text touches left, right, top, and bottom!)
  const rect = { x: 70, y: 20, w: 76, h: 78 };
  const mask = buildRectEraseMaskAlpha(w, h, rect);
  const { rgba: out, mode } = reconstructMaskedPatchDetailed(rgba, mask, w, h, 24);
  assert.equal(mode, 'plane', `Expected 'plane' for paragraph text box, got '${mode}'`);

  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const err = maxDiffAt(out, w, x, y, 255, 255, 255);
      assert.ok(err <= 2, `Horizontal streak artifact at (${x},${y}): err=${err}`);
    }
  }
});

test('regression (banner + dense text below): banner-crossing erase box with noisy text on both left & right of white paper half heals razor-sharp seam AND pure white below', () => {
  const w = 220;
  const h = 150;
  const seamY = 64;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y < seamY) setPixel(rgba, w, x, y, 18, 26, 43);
      else setPixel(rgba, w, x, y, 255, 255, 255);
    }
  }

  // White heading inside dark banner
  for (let y = 24; y < 40; y++) {
    for (let x = 30; x < 160; x++) {
      if ((x - 30) % 6 < 3) setPixel(rgba, w, x, y, 255, 255, 255);
    }
  }

  // Dense black text line below banner crossing BOTH left and right sides of the selection (y=86..98)
  for (let y = 86; y < 99; y++) {
    for (let x = 18; x < 200; x++) {
      const mod = (x - 18) % 6;
      if (mod === 1 || mod === 2) setPixel(rgba, w, x, y, 17, 24, 39);
      else if (mod === 0 || mod === 3) setPixel(rgba, w, x, y, 128, 134, 146);
    }
  }

  // Erase box spans from navy banner (y=16) through seamY=64 down past the dense text line (y=112)
  const rect = { x: 64, y: 16, w: 92, h: 96 };
  const mask = buildRectEraseMaskAlpha(w, h, rect);
  const { rgba: out, mode } = reconstructMaskedPatchDetailed(rgba, mask, w, h, 24);
  assert.equal(mode, 'horizontal-seam', `Expected 'horizontal-seam', got '${mode}'`);

  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const [er, eg, eb] = y < seamY ? [18, 26, 43] : [255, 255, 255];
      const err = maxDiffAt(out, w, x, y, er, eg, eb);
      assert.ok(
        err <= 2,
        `Artifact at (${x},${y}) in banner+text heal: expected (${er},${eg},${eb}), err=${err}`
      );
    }
  }
});


