/**
 * Lazy-loaded Rust (OxiPNG) & MozJPEG WebAssembly image compression codecs.
 * Zero bytes are downloaded on initial app boot — WASM binaries load on-demand
 * inside a dedicated background Web Worker from same-origin /wasm/ ONLY when exporting
 * PNG, JPG, Burn-In Redactions, or Balanced/Compact compressed PDFs.
 */
import { runWasmExportWorkerJob } from './wasmExportClient';
import type { WasmExportWorkerResponse } from './wasmExportWorker';

type OxiPngExports = {
  optimise: (
    data: Uint8Array,
    level: number,
    interlace: boolean,
    optimizeAlpha: boolean
  ) => Uint8Array;
};

type MozJpegEncodeFn = (
  data: ImageData,
  options?: {
    quality?: number;
    baseline?: boolean;
    arithmetic?: boolean;
    progressive?: boolean;
    optimize_coding?: boolean;
    smoothing?: number;
    color_space?: number;
    quant_table?: number;
    trellis_multipass?: boolean;
    trellis_opt_zero?: boolean;
    trellis_opt_table?: boolean;
    trellis_loops?: number;
    auto_subsample?: boolean;
    chroma_subsample?: number;
    separate_chroma_quality?: boolean;
    chroma_quality?: number;
  }
) => Promise<ArrayBuffer>;

const OXIPNG_WASM_URL = '/wasm/squoosh_oxipng_bg.wasm';
const MOZJPEG_WASM_URL = '/wasm/mozjpeg_enc.wasm';

let oxiPngPromise: Promise<OxiPngExports | null> | null = null;
let mozJpegPromise: Promise<MozJpegEncodeFn | null> | null = null;

async function loadRustOxiPngWasm(wasmBytesOverride?: Uint8Array): Promise<OxiPngExports | null> {
  if (oxiPngPromise) return oxiPngPromise;
  oxiPngPromise = (async () => {
    try {
      const mod = await import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js');
      if (wasmBytesOverride) {
        await mod.default(wasmBytesOverride);
      } else if (typeof window !== 'undefined') {
        await mod.default(OXIPNG_WASM_URL);
      } else {
        oxiPngPromise = null;
        return null;
      }
      return { optimise: mod.optimise };
    } catch {
      oxiPngPromise = null;
      return null;
    }
  })();
  return oxiPngPromise;
}

/**
 * Optional preload hook for Node.js unit tests (passes local .wasm bytes directly without browser fetch).
 */
export async function preloadRustOxiPngWasmBytes(wasmBytes: Uint8Array): Promise<boolean> {
  oxiPngPromise = null;
  const loaded = await loadRustOxiPngWasm(wasmBytes);
  return loaded !== null;
}

async function loadMozJpegWasm(): Promise<MozJpegEncodeFn | null> {
  if (typeof window === 'undefined') return null;
  if (mozJpegPromise) return mozJpegPromise;
  mozJpegPromise = (async () => {
    try {
      const mod = await import('@jsquash/jpeg/encode');
      await mod.init({
        locateFile: (file: string) =>
          file.endsWith('.wasm') ? MOZJPEG_WASM_URL : `/wasm/${file}`,
      });
      return mod.default as MozJpegEncodeFn;
    } catch {
      mozJpegPromise = null;
      return null;
    }
  })();
  return mozJpegPromise;
}

/**
 * Losslessly optimizes a PNG Uint8Array using the compiled Rust `oxipng` WASM binary.
 * Strictly guarantees never to inflate file size — returns the smaller of original vs optimized.
 */
export async function optimizePngWithRustWasm(
  pngBytes: Uint8Array,
  level = 2
): Promise<{ bytes: Uint8Array; optimized: boolean }> {
  if (!pngBytes || pngBytes.byteLength < 64) {
    return { bytes: pngBytes, optimized: false };
  }
  if (typeof window !== 'undefined' && !oxiPngPromise) {
    const copy = pngBytes.slice();
    const workerResp = await runWasmExportWorkerJob<
      Extract<WasmExportWorkerResponse, { type: 'oxipng-optimize' }>
    >(
      (jobId) => ({
        jobId,
        type: 'oxipng-optimize',
        pngBuffer: copy.buffer,
        level,
      }),
      [copy.buffer]
    );
    if (workerResp) {
      const out = new Uint8Array(workerResp.bytesBuffer);
      if (workerResp.optimized && out.byteLength < pngBytes.byteLength) {
        return { bytes: out, optimized: true };
      }
      out.fill(0);
      return { bytes: pngBytes, optimized: false };
    }
  }

  try {
    const codec = await loadRustOxiPngWasm();
    if (!codec) return { bytes: pngBytes, optimized: false };
    const safeLevel = Math.max(1, Math.min(4, Math.round(level)));
    const out = codec.optimise(pngBytes, safeLevel, false, true);
    if (out && out.byteLength > 24 && out.byteLength < pngBytes.byteLength) {
      return { bytes: new Uint8Array(out), optimized: true };
    }
    return { bytes: pngBytes, optimized: false };
  } catch {
    return { bytes: pngBytes, optimized: false };
  }
}

/**
 * Encodes an HTML Canvas ImageData into a compact, high-sharpness progressive JPEG
 * using MozJPEG WASM (trellis quantization + optimized Huffman coding) in a background worker.
 * Returns null if WASM is unavailable so callers fall back cleanly to canvas.toBlob.
 */
export async function encodeJpegWithMozJpegWasm(
  imageData: ImageData,
  quality01 = 0.88
): Promise<Uint8Array | null> {
  if (!imageData || imageData.width < 1 || imageData.height < 1) return null;
  if (typeof window !== 'undefined') {
    const rgbaCopy = new Uint8ClampedArray(imageData.data);
    const workerResp = await runWasmExportWorkerJob<
      Extract<WasmExportWorkerResponse, { type: 'mozjpeg-encode' }>
    >(
      (jobId) => ({
        jobId,
        type: 'mozjpeg-encode',
        rgbaBuffer: rgbaCopy.buffer,
        width: imageData.width,
        height: imageData.height,
        quality01,
      }),
      [rgbaCopy.buffer]
    );
    if (workerResp) {
      return workerResp.bytesBuffer ? new Uint8Array(workerResp.bytesBuffer) : null;
    }
  }

  try {
    const encode = await loadMozJpegWasm();
    if (!encode) return null;
    const quality = Math.max(25, Math.min(98, Math.round(quality01 * 100)));
    const buf = await encode(imageData, {
      quality,
      progressive: true,
      optimize_coding: true,
      trellis_multipass: true,
      trellis_opt_zero: true,
      trellis_opt_table: true,
      auto_subsample: true,
    });
    if (!buf || buf.byteLength < 32) return null;
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}
