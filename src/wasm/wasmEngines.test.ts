import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  optimizePngWithRustWasm,
  preloadRustOxiPngWasmBytes,
} from './wasmImageCodec';
import {
  decryptPdfLosslessWithQpdfWasm,
  encryptPdfWithQpdfWasm,
  optimizePdfLosslessWithQpdfWasm,
  setQpdfWasmPathForTests,
} from './qpdfEngine';

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

/**
 * Generates a valid, uncompressed (zlib level 0) RGBA PNG in pure Node so we can
 * deterministically test that compiled Rust OxiPNG WASM losslessly shrinks it.
 */
function buildUncompressedPng(width: number, height: number): Uint8Array {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 4;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const idx = rowStart + 1 + x * 4;
      raw[idx] = 248;
      raw[idx + 1] = 250;
      raw[idx + 2] = 252;
      raw[idx + 3] = 255;
    }
  }
  const idatPayload = new Uint8Array(zlib.deflateSync(raw, { level: 0 }));

  const chunks = [
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idatPayload),
    makePngChunk('IEND', new Uint8Array(0)),
  ];
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const result = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    result.set(c, off);
    off += c.length;
  }
  return result;
}

test('Rust OxiPNG WASM losslessly optimizes PNGs into strictly smaller valid PNG bytes', async () => {
  const wasmPath = path.resolve(
    process.cwd(),
    'node_modules/@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm'
  );
  const loaded = await preloadRustOxiPngWasmBytes(new Uint8Array(fs.readFileSync(wasmPath)));
  assert.equal(loaded, true, 'Rust oxipng WASM binary must initialize cleanly');

  const bloatedPng = buildUncompressedPng(128, 128);
  const res = await optimizePngWithRustWasm(bloatedPng, 2);

  assert.equal(res.optimized, true, 'Rust OxiPNG WASM should shrink an unoptimized PNG');
  assert.ok(
    res.bytes.byteLength < bloatedPng.byteLength * 0.25,
    `Expected strong lossless PNG compression (${bloatedPng.byteLength} -> ${res.bytes.byteLength})`
  );
  // Verify valid PNG magic header
  assert.deepEqual(Array.from(res.bytes.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
});

test('QPDF WASM performs lossless AES-256 vector PDF decryption, rejects wrong passwords, and optimizes PDF streams', async () => {
  const qpdfWasmPath = path.resolve(
    process.cwd(),
    'node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'
  );
  setQpdfWasmPathForTests(qpdfWasmPath);

  try {
    // Build a real vector PDF with pdf-lib
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    for (let i = 0; i < 40; i += 1) {
      page.drawText(`FolioPDF Lossless Vector Line ${i + 1} — Confidential Contract Text`, {
        x: 48,
        y: 740 - i * 16,
        size: 10,
        font,
        color: rgb(0.1, 0.12, 0.18),
      });
    }
    const plainPdf = await doc.save({ useObjectStreams: false });

    // 1. Encrypt with AES-256 using QPDF WASM
    const encryptedPdf = await encryptPdfWithQpdfWasm({
      bytes: plainPdf,
      userPassword: 'folio-secret-2026',
    });
    assert.ok(encryptedPdf && encryptedPdf.byteLength > 200, 'QPDF WASM should produce an encrypted PDF');

    // Confirm pdf-lib sees it as encrypted and refuses without ignoreEncryption
    await assert.rejects(() => PDFDocument.load(encryptedPdf, { ignoreEncryption: false }));

    // 2. Wrong password must cleanly return invalid-password
    const wrongRes = await decryptPdfLosslessWithQpdfWasm({
      bytes: encryptedPdf,
      password: 'wrong-password',
    });
    assert.equal(wrongRes.ok, false);
    if (!wrongRes.ok) {
      assert.equal(wrongRes.reason, 'invalid-password');
    }

    // 3. Correct password decrypts losslessly into a valid vector PDF
    const unlockRes = await decryptPdfLosslessWithQpdfWasm({
      bytes: encryptedPdf,
      password: 'folio-secret-2026',
    });
    assert.equal(unlockRes.ok, true, 'QPDF WASM must decrypt AES-256 PDF with valid password');
    if (unlockRes.ok) {
      const unlockedDoc = await PDFDocument.load(unlockRes.bytes, { ignoreEncryption: false });
      assert.equal(unlockedDoc.getPageCount(), 1);
      assert.equal(unlockedDoc.isEncrypted, false);
      const { width, height } = unlockedDoc.getPage(0).getSize();
      assert.equal(Math.round(width), 612);
      assert.equal(Math.round(height), 792);
    }

    // 4. Lossless stream optimization shrinks an uncompressed-object-stream PDF safely
    const optRes = await optimizePdfLosslessWithQpdfWasm(plainPdf);
    assert.ok(optRes.bytes.byteLength <= plainPdf.byteLength);
    const verifiedOpt = await PDFDocument.load(optRes.bytes);
    assert.equal(verifiedOpt.getPageCount(), 1);
  } finally {
    setQpdfWasmPathForTests(null);
  }
});
