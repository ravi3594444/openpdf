/**
 * Lazy-loaded QPDF WebAssembly engine (Apache-2.0 / ISC) for:
 * 1. Lossless Vector PDF Decryption / Unlocking (preserves crisp vector text, fonts, forms & bookmarks
 *    with ZERO rasterization when unlocking password-protected PDFs!).
 * 2. True PDF Object-Stream & Flate Stream Optimization (shrinks exported PDFs without blurring vector text).
 *
 * Strictly zero-trace: every input and output file written to Emscripten's in-memory MEMFS
 * is unlinked immediately in a `finally` block, and temporary buffers are zeroized.
 * In browsers, QPDF runs inside a dedicated background Web Worker so heavy PDF operations
 * never freeze the UI thread.
 */
import { runWasmExportWorkerJob } from './wasmExportClient';
import type { WasmExportWorkerResponse } from './wasmExportWorker';

interface QpdfRuntimeFs {
  writeFile: (path: string, data: Uint8Array) => void;
  readFile: (path: string) => Uint8Array;
  unlink: (path: string) => void;
}

interface QpdfRuntimeInstance {
  callMain: (args: string[]) => number;
  FS: QpdfRuntimeFs;
}

type QpdfModuleFactory = (opts: {
  locateFile: (file: string) => string;
  noInitialRun?: boolean;
}) => Promise<QpdfRuntimeInstance>;

const QPDF_WASM_URL = '/wasm/qpdf.wasm';

let qpdfFactoryPromise: Promise<QpdfModuleFactory | null> | null = null;
let qpdfWasmLocationOverride: string | null = null;

/**
 * Optional override for Node.js unit tests to point QPDF directly at the local package qpdf.wasm path.
 */
export function setQpdfWasmPathForTests(filePath: string | null): void {
  qpdfWasmLocationOverride = filePath;
}

async function getQpdfFactory(): Promise<QpdfModuleFactory | null> {
  if (qpdfFactoryPromise) return qpdfFactoryPromise;
  qpdfFactoryPromise = (async () => {
    try {
      const mod = (await import('@neslinesli93/qpdf-wasm')) as unknown as {
        default?: QpdfModuleFactory | { default?: QpdfModuleFactory };
      };
      const raw = mod?.default;
      const factory =
        typeof raw === 'function'
          ? raw
          : raw && typeof raw.default === 'function'
            ? raw.default
            : null;
      return factory;
    } catch {
      qpdfFactoryPromise = null;
      return null;
    }
  })();
  return qpdfFactoryPromise;
}

async function runQpdfCommand(
  inputBytes: Uint8Array,
  buildArgs: (inPath: string, outPath: string) => string[]
): Promise<{ exitCode: number; outputBytes: Uint8Array | null }> {
  const factory = await getQpdfFactory();
  if (!factory) {
    return { exitCode: -1, outputBytes: null };
  }

  const wasmPath = qpdfWasmLocationOverride ?? QPDF_WASM_URL;
  const qpdf = await factory({
    locateFile: () => wasmPath,
    noInitialRun: true,
  });

  const inPath = '/in.pdf';
  const outPath = '/out.pdf';

  try {
    qpdf.FS.writeFile(inPath, inputBytes);
    let exitCode = 0;
    try {
      exitCode = qpdf.callMain(buildArgs(inPath, outPath));
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number') {
        exitCode = (err as { status: number }).status;
      } else {
        return { exitCode: 2, outputBytes: null };
      }
    }

    // QPDF exit codes: 0 = clean success, 3 = succeeded with minor non-fatal warnings
    if (exitCode === 0 || exitCode === 3) {
      try {
        const rawOut = qpdf.FS.readFile(outPath);
        if (rawOut && rawOut.byteLength > 32) {
          const copy = new Uint8Array(rawOut);
          rawOut.fill(0);
          return { exitCode, outputBytes: copy };
        }
      } catch {
        return { exitCode, outputBytes: null };
      }
    }

    return { exitCode, outputBytes: null };
  } finally {
    try {
      qpdf.FS.unlink(inPath);
    } catch {
      // ignore if already absent
    }
    try {
      qpdf.FS.unlink(outPath);
    } catch {
      // ignore if not created
    }
  }
}

export type QpdfDecryptResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: 'invalid-password' | 'unavailable' };

/**
 * Decrypts a password-protected or permissions-locked PDF losslessly in pure vector form
 * using QPDF WASM (AES-256 / AES-128 / RC4), keeping every vector font, selectable text run,
 * and AcroForm field 100% intact with zero rasterization.
 */
export async function decryptPdfLosslessWithQpdfWasm(params: {
  bytes: Uint8Array;
  password?: string;
}): Promise<QpdfDecryptResult> {
  if (!params.bytes || params.bytes.byteLength < 16) {
    return { ok: false, reason: 'unavailable' };
  }
  // In Node without explicit test override, skip browser-URL fetch
  if (typeof window === 'undefined' && !qpdfWasmLocationOverride) {
    return { ok: false, reason: 'unavailable' };
  }

  const pwd = params.password ?? '';
  if (!qpdfWasmLocationOverride && typeof window !== 'undefined') {
    const copy = params.bytes.slice();
    const workerResp = await runWasmExportWorkerJob<
      Extract<WasmExportWorkerResponse, { type: 'qpdf-decrypt' }>
    >(
      (jobId) => ({
        jobId,
        type: 'qpdf-decrypt',
        pdfBuffer: copy.buffer,
        password: pwd,
      }),
      [copy.buffer]
    );
    if (workerResp) {
      if (workerResp.result.ok) {
        return { ok: true, bytes: new Uint8Array(workerResp.result.bytesBuffer) };
      }
      return { ok: false, reason: workerResp.result.reason };
    }
  }

  try {
    const res = await runQpdfCommand(params.bytes, (inPath, outPath) => [
      `--password=${pwd}`,
      '--decrypt',
      '--object-streams=generate',
      inPath,
      outPath,
    ]);
    if (res.outputBytes) {
      return { ok: true, bytes: res.outputBytes };
    }
    if (res.exitCode === 2) {
      return { ok: false, reason: 'invalid-password' };
    }
    return { ok: false, reason: 'unavailable' };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

/**
 * Optimizes PDF structure and Flate streams losslessly using QPDF WASM
 * (`--object-streams=generate --compress-streams=y --recompress-flate`).
 * Never degrades quality and strictly returns the smaller of input vs optimized bytes.
 */
export async function optimizePdfLosslessWithQpdfWasm(
  pdfBytes: Uint8Array
): Promise<{ bytes: Uint8Array; optimized: boolean }> {
  if (!pdfBytes || pdfBytes.byteLength < 256) {
    return { bytes: pdfBytes, optimized: false };
  }
  // Skip in Node unit tests unless explicitly enabled via setQpdfWasmPathForTests
  if (typeof window === 'undefined' && !qpdfWasmLocationOverride) {
    return { bytes: pdfBytes, optimized: false };
  }

  if (!qpdfWasmLocationOverride && typeof window !== 'undefined') {
    const copy = pdfBytes.slice();
    const workerResp = await runWasmExportWorkerJob<
      Extract<WasmExportWorkerResponse, { type: 'qpdf-optimize' }>
    >(
      (jobId) => ({
        jobId,
        type: 'qpdf-optimize',
        pdfBuffer: copy.buffer,
      }),
      [copy.buffer]
    );
    if (workerResp) {
      const out = new Uint8Array(workerResp.bytesBuffer);
      if (workerResp.optimized && out.byteLength < pdfBytes.byteLength) {
        return { bytes: out, optimized: true };
      }
      out.fill(0);
      return { bytes: pdfBytes, optimized: false };
    }
  }

  try {
    const res = await runQpdfCommand(pdfBytes, (inPath, outPath) => [
      '--object-streams=generate',
      '--compress-streams=y',
      '--recompress-flate',
      inPath,
      outPath,
    ]);
    if (res.outputBytes && res.outputBytes.byteLength < pdfBytes.byteLength) {
      return { bytes: res.outputBytes, optimized: true };
    }
    if (res.outputBytes) {
      res.outputBytes.fill(0);
    }
    return { bytes: pdfBytes, optimized: false };
  } catch {
    return { bytes: pdfBytes, optimized: false };
  }
}

/**
 * Encrypts a PDF with AES-256 via QPDF WASM (100% local in browser RAM).
 */
export async function encryptPdfWithQpdfWasm(params: {
  bytes: Uint8Array;
  userPassword: string;
  ownerPassword?: string;
}): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' && !qpdfWasmLocationOverride) {
    return null;
  }
  const owner = params.ownerPassword ?? params.userPassword;
  if (!qpdfWasmLocationOverride && typeof window !== 'undefined') {
    const copy = params.bytes.slice();
    const workerResp = await runWasmExportWorkerJob<
      Extract<WasmExportWorkerResponse, { type: 'qpdf-encrypt' }>
    >(
      (jobId) => ({
        jobId,
        type: 'qpdf-encrypt',
        pdfBuffer: copy.buffer,
        userPassword: params.userPassword,
        ownerPassword: owner,
      }),
      [copy.buffer]
    );
    if (workerResp) {
      return workerResp.bytesBuffer ? new Uint8Array(workerResp.bytesBuffer) : null;
    }
  }

  try {
    const res = await runQpdfCommand(params.bytes, (inPath, outPath) => [
      '--encrypt',
      params.userPassword,
      owner,
      '256',
      '--',
      inPath,
      outPath,
    ]);
    return res.outputBytes;
  } catch {
    return null;
  }
}
