import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OCRIA_REC_H,
  OCRIA_ROUTER_H,
  OCRIA_ROUTER_W,
  computeOcriaDetSize,
  decodeOcriaRecIds,
  decodeOcriaRouterBatch,
  extractBoxesFromOcriaProbMap,
  rgbaCropToOcriaRecTensor,
  rgbaCropToOcriaRouterTensor,
  rgbaToOcriaDetTensor,
  visualToLogicalRtl,
} from './ocriaNanoPipeline';

test('computeOcriaDetSize rounds to multiples of 32 and never upscales small images', () => {
  const big = computeOcriaDetSize(2400, 1200, 1280);
  assert.equal(big.width, 1280);
  assert.equal(big.height % 32, 0);
  assert.equal(big.height, 640);

  // Opposite path: small screenshot must NOT upscale past original resolution
  const small = computeOcriaDetSize(640, 320, 1280);
  assert.equal(small.width, 640);
  assert.equal(small.height, 320);
});

test('rgbaToOcriaDetTensor encodes RGB channels (NOT BGR) normalized to [-1, +1]', () => {
  // Single pure red pixel (255, 0, 0, 255)
  const rgba = new Uint8ClampedArray([255, 0, 0, 255]);
  const tensor = rgbaToOcriaDetTensor(rgba, 1, 1);
  assert.equal(tensor.length, 3);
  assert.ok(Math.abs(tensor[0] - 1.0) < 1e-4, 'Channel 0 must be Red (+1.0)');
  assert.ok(Math.abs(tensor[1] - -1.0) < 1e-4, 'Channel 1 must be Green (-1.0)');
  assert.ok(Math.abs(tensor[2] - -1.0) < 1e-4, 'Channel 2 must be Blue (-1.0)');
});

test('extractBoxesFromOcriaProbMap detects high-confidence kernel and rejects sub-threshold noise', () => {
  const mapW = 40;
  const mapH = 20;
  const prob = new Float32Array(mapW * mapH);

  // Real text kernel (prob 0.85) at rows 6..8, cols 5..25
  for (let y = 6; y <= 8; y++) {
    for (let x = 5; x <= 25; x++) {
      prob[y * mapW + x] = 0.85;
    }
  }
  // Opposite path: faint noise below thresh (0.45 < 0.55) at rows 14..16
  for (let y = 14; y <= 16; y++) {
    for (let x = 5; x <= 25; x++) {
      prob[y * mapW + x] = 0.45;
    }
  }

  const boxes = extractBoxesFromOcriaProbMap(prob, mapW, mapH, 160, 80, 320, 160);
  assert.equal(boxes.length, 1);
  assert.ok(boxes[0].w > 160, 'Unclipped box should expand wider than raw kernel');
  assert.ok(boxes[0].h > 24, 'Unclipped box should expand taller than raw kernel');
  assert.ok(boxes[0].score >= 0.8);
});

test('rgbaCropToOcriaRouterTensor produces [32, 512] tiled grayscale tensor', () => {
  // 16x16 dark-left, white-right synthetic crop
  const w = 16;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = x < 8 ? 0 : 255;
      const p = (y * w + x) * 4;
      rgba[p] = v;
      rgba[p + 1] = v;
      rgba[p + 2] = v;
      rgba[p + 3] = 255;
    }
  }
  const out = rgbaCropToOcriaRouterTensor(rgba, w, h);
  assert.equal(out.length, OCRIA_ROUTER_H * OCRIA_ROUTER_W);
  // Tile period is 32px (16 * 32/16): left half dark (-1), right half white (+1), repeating at x=32!
  assert.ok(out[0] < -0.5, 'First tile left half should be dark');
  assert.ok(out[24] > 0.5, 'First tile right half should be white');
  assert.ok(out[32] < -0.5, 'Second tile should repeat starting at x=32');
});

test('decodeOcriaRouterBatch routes bilingual Hindi (world) + English (latin) lines to their exact scripts', () => {
  // Line 0: English (latin = index 0 high), Line 1: Hindi (world = index 3 high), Line 2: English
  const groupLogits = new Float32Array([
    5.0, -2.0, -2.0, -1.0, // strong latin
    -2.0, -2.0, -2.0, 5.5, // strong world (Devanagari/Hindi)
    4.8, -2.0, -2.0, -1.0, // strong latin
  ]);
  const flipLogits = new Float32Array([
    4.0, -3.0,
    4.0, -3.0,
    4.0, -3.0,
  ]);
  const crops = [
    { w: 220, h: 28 },
    { w: 180, h: 28 },
    { w: 200, h: 28 },
  ];
  const res = decodeOcriaRouterBatch({ groupLogits, flipLogits, crops });
  assert.deepEqual(res.groups, ['latin', 'world', 'latin']);
  assert.equal(res.flipPage180, false);

  // Opposite path: upside-down 180° page should set flipPage180 = true
  const flippedLogits = new Float32Array([
    -3.0, 4.5,
    -3.0, 4.5,
    -3.0, 4.5,
  ]);
  const flipped = decodeOcriaRouterBatch({ groupLogits, flipLogits: flippedLogits, crops });
  assert.equal(flipped.flipPage180, true);
});

test('rgbaCropToOcriaRecTensor pads right edge with +1.0 (white) to bucket multiple of 128', () => {
  const w = 40;
  const h = 48;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 0;
    rgba[i * 4 + 1] = 0;
    rgba[i * 4 + 2] = 0;
    rgba[i * 4 + 3] = 255;
  }
  const rec = rgbaCropToOcriaRecTensor(rgba, w, h, OCRIA_REC_H, 128, 1920);
  assert.equal(rec.height, 48);
  assert.equal(rec.validW, 40);
  assert.equal(rec.paddedW, 128);
  assert.equal(rec.data.length, 48 * 128);
  assert.ok(rec.data[0] < -0.9, 'Active pixel x=0 should be black (-1.0)');
  assert.ok(rec.data[100] > 0.99, 'Right-padded region x=100 must be white (+1.0)');
});

test('decodeOcriaRecIds decodes CTC BigInt64Array ids, ignores right-padding timesteps, and handles visual RTL two-way', () => {
  // Charset indices (1-based in ids): 1='न', 2='म', 3='स', 4='्', 5='त', 6='े', 7='X'
  const charset = ['न', 'म', 'स', '्', 'त', 'े', 'X'];
  // validW = 40, stride = 4 -> only first 10 timesteps are valid; timestep 11 ('X') is in right-padding and MUST be ignored!
  const ids = BigInt64Array.from([0n, 1n, 1n, 0n, 2n, 3n, 4n, 5n, 6n, 0n, 7n, 7n]);
  const conf = new Float32Array([0.9, 0.95, 0.94, 0.8, 0.92, 0.91, 0.9, 0.93, 0.96, 0.9, 0.99, 0.99]);

  const decoded = decodeOcriaRecIds({
    ids,
    conf,
    tAll: ids.length,
    validW: 40,
    stride: 4,
    charset,
    visualRtl: false,
  });
  assert.equal(decoded.text, 'नमस्ते');
  assert.ok(decoded.confidence > 0.9);

  // Two-way RTL test: visual_rtl=true reverses visual Arabic order back to logical while keeping embedded digits LTR!
  const rtlCharset = ['م', 'ر', 'ح', 'ب', 'ا', ' ', '2', '0', '2', '5'];
  // Visual left-to-right order of "مرحبا 2025" is "2025 ابحرم"
  const visualRtlIds = BigInt64Array.from([7n, 8n, 9n, 10n, 6n, 5n, 4n, 3n, 2n, 1n]);
  const rtlConf = new Float32Array(10).fill(0.92);
  const logicalRtl = decodeOcriaRecIds({
    ids: visualRtlIds,
    conf: rtlConf,
    tAll: 10,
    validW: 40,
    stride: 4,
    charset: rtlCharset,
    visualRtl: true,
  });
  assert.equal(logicalRtl.text, 'مرحبا 2025');

  // Opposite path: visual_rtl=false MUST NOT reverse LTR Latin text!
  assert.equal(visualToLogicalRtl('Hello 2025'), 'Hello 2025');
});

test('decodeOcriaRouterBatch ignores tiny square UI icons so English pages do not download extra recognizers', () => {
  const res = decodeOcriaRouterBatch({
    groupLogits: [
      5, -2, -2, -2, // English heading
      5, -2, -2, -2, // English body
      -3, -3, 6, -3, // Tiny 1:1 info icon with spurious RTL logit
    ],
    crops: [
      { w: 260, h: 28 },
      { w: 320, h: 22 },
      { w: 22, h: 22 },
    ],
  });
  assert.deepEqual(res.groups, ['latin', 'latin', 'latin']);
});

