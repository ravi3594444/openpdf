/// <reference lib="webworker" />
/**
 * Dedicated background Web Worker for heavy WebAssembly export/crypto codecs:
 * - Rust OxiPNG WASM (/wasm/squoosh_oxipng_bg.wasm)
 * - MozJPEG WASM (/wasm/mozjpeg_enc.wasm)
 * - QPDF WASM (/wasm/qpdf.wasm)
 *
 * Keeps the main UI thread 60fps responsive during multi-page PNG/JPG/PDF exports,
 * redaction burn-in, AES-256 decryption, and AES-256 password encryption.
 */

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
    progressive?: boolean;
    optimize_coding?: boolean;
    trellis_multipass?: boolean;
    trellis_opt_zero?: boolean;
    trellis_opt_table?: boolean;
    auto_subsample?: boolean;
  }
) => Promise<ArrayBuffer>;

export type WasmExportWorkerRequest =
  | {
      jobId: string;
      type: 'oxipng-optimize';
      pngBuffer: ArrayBuffer;
      level: number;
    }
  | {
      jobId: string;
      type: 'mozjpeg-encode';
      rgbaBuffer: ArrayBuffer;
      width: number;
      height: number;
      quality01: number;
    }
  | {
      jobId: string;
      type: 'qpdf-decrypt';
      pdfBuffer: ArrayBuffer;
      password: string;
    }
  | {
      jobId: string;
      type: 'qpdf-optimize';
      pdfBuffer: ArrayBuffer;
    }
  | {
      jobId: string;
      type: 'qpdf-encrypt';
      pdfBuffer: ArrayBuffer;
      userPassword: string;
      ownerPassword?: string;
    };

export type WasmExportWorkerResponse =
  | {
      jobId: string;
      ok: true;
      type: 'oxipng-optimize';
      bytesBuffer: ArrayBuffer;
      optimized: boolean;
    }
  | {
      jobId: string;
      ok: true;
      type: 'mozjpeg-encode';
      bytesBuffer: ArrayBuffer | null;
    }
  | {
      jobId: string;
      ok: true;
      type: 'qpdf-decrypt';
      result:
        | { ok: true; bytesBuffer: ArrayBuffer }
        | { ok: false; reason: 'invalid-password' | 'unavailable' };
    }
  | {
      jobId: string;
      ok: true;
      type: 'qpdf-optimize';
      bytesBuffer: ArrayBuffer;
      optimized: boolean;
    }
  | {
      jobId: string;
      ok: true;
      type: 'qpdf-encrypt';
      bytesBuffer: ArrayBuffer | null;
    }
  | {
      jobId: string;
      ok: false;
      error: string;
    };

const ORIGIN = self.location?.origin || '';
const OXIPNG_WASM_URL = `${ORIGIN}/wasm/squoosh_oxipng_bg.wasm`;
const MOZJPEG_WASM_URL = `${ORIGIN}/wasm/mozjpeg_enc.wasm`;
const QPDF_WASM_URL = `${ORIGIN}/wasm/qpdf.wasm`;

let oxiPngPromise: Promise<OxiPngExports | null> | null = null;
let mozJpegPromise: Promise<MozJpegEncodeFn | null> | null = null;
let qpdfFactoryPromise: Promise<QpdfModuleFactory | null> | null = null;

async function getOxiPng(): Promise<OxiPngExports | null> {
  if (oxiPngPromise) return oxiPngPromise;
  oxiPngPromise = (async () => {
    try {
      const mod = await import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js');
      await mod.default(OXIPNG_WASM_URL);
      return { optimise: mod.optimise };
    } catch {
      oxiPngPromise = null;
      return null;
    }
  })();
  return oxiPngPromise;
}

async function getMozJpeg(): Promise<MozJpegEncodeFn | null> {
  if (mozJpegPromise) return mozJpegPromise;
  mozJpegPromise = (async () => {
    try {
      const mod = await import('@jsquash/jpeg/encode');
      await mod.init({
        locateFile: (file: string) =>
          file.endsWith('.wasm') ? MOZJPEG_WASM_URL : `${ORIGIN}/wasm/${file}`,
      });
      return mod.default as MozJpegEncodeFn;
    } catch {
      mozJpegPromise = null;
      return null;
    }
  })();
  return mozJpegPromise;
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
  if (!factory) return { exitCode: -1, outputBytes: null };

  const qpdf = await factory({
    locateFile: () => QPDF_WASM_URL,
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
      if (
        err &&
        typeof err === 'object' &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
      ) {
        exitCode = (err as { status: number }).status;
      } else {
        return { exitCode: 2, outputBytes: null };
      }
    }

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
      // ignore
    }
    try {
      qpdf.FS.unlink(outPath);
    } catch {
      // ignore
    }
  }
}

function postResp(msg: WasmExportWorkerResponse, transfer: Transferable[] = []) {
  self.postMessage(msg, transfer);
}

self.onmessage = async (event: MessageEvent<WasmExportWorkerRequest>) => {
  const req = event.data;
  if (!req || typeof req.jobId !== 'string') return;

  try {
    if (req.type === 'oxipng-optimize') {
      const input = new Uint8Array(req.pngBuffer);
      const codec = await getOxiPng();
      if (!codec || input.byteLength < 64) {
        postResp(
          { jobId: req.jobId, ok: true, type: 'oxipng-optimize', bytesBuffer: input.buffer, optimized: false },
          [input.buffer]
        );
        return;
      }
      const safeLevel = Math.max(1, Math.min(4, Math.round(req.level)));
      const out = codec.optimise(input, safeLevel, false, true);
      if (out && out.byteLength > 24 && out.byteLength < input.byteLength) {
        const copy = new Uint8Array(out);
        input.fill(0);
        postResp(
          { jobId: req.jobId, ok: true, type: 'oxipng-optimize', bytesBuffer: copy.buffer, optimized: true },
          [copy.buffer]
        );
        return;
      }
      postResp(
        { jobId: req.jobId, ok: true, type: 'oxipng-optimize', bytesBuffer: input.buffer, optimized: false },
        [input.buffer]
      );
      return;
    }

    if (req.type === 'mozjpeg-encode') {
      const rgba = new Uint8ClampedArray(req.rgbaBuffer);
      const encode = await getMozJpeg();
      if (!encode || req.width < 1 || req.height < 1) {
        rgba.fill(0);
        postResp({ jobId: req.jobId, ok: true, type: 'mozjpeg-encode', bytesBuffer: null });
        return;
      }
      const quality = Math.max(25, Math.min(98, Math.round(req.quality01 * 100)));
      const imageLike = { data: rgba, width: req.width, height: req.height } as ImageData;
      const buf = await encode(imageLike, {
        quality,
        progressive: true,
        optimize_coding: true,
        trellis_multipass: true,
        trellis_opt_zero: true,
        trellis_opt_table: true,
        auto_subsample: true,
      });
      rgba.fill(0);
      if (!buf || buf.byteLength < 32) {
        postResp({ jobId: req.jobId, ok: true, type: 'mozjpeg-encode', bytesBuffer: null });
        return;
      }
      const copy = new Uint8Array(buf);
      postResp(
        { jobId: req.jobId, ok: true, type: 'mozjpeg-encode', bytesBuffer: copy.buffer },
        [copy.buffer]
      );
      return;
    }

    if (req.type === 'qpdf-decrypt') {
      const input = new Uint8Array(req.pdfBuffer);
      const res = await runQpdfCommand(input, (inPath, outPath) => [
        `--password=${req.password}`,
        '--decrypt',
        '--object-streams=generate',
        inPath,
        outPath,
      ]);
      input.fill(0);
      if (res.outputBytes) {
        const buf = res.outputBytes.buffer as ArrayBuffer;
        postResp(
          { jobId: req.jobId, ok: true, type: 'qpdf-decrypt', result: { ok: true, bytesBuffer: buf } },
          [buf]
        );
        return;
      }
      postResp({
        jobId: req.jobId,
        ok: true,
        type: 'qpdf-decrypt',
        result: {
          ok: false,
          reason: res.exitCode === 2 ? 'invalid-password' : 'unavailable',
        },
      });
      return;
    }

    if (req.type === 'qpdf-optimize') {
      const input = new Uint8Array(req.pdfBuffer);
      if (input.byteLength < 256) {
        postResp(
          { jobId: req.jobId, ok: true, type: 'qpdf-optimize', bytesBuffer: input.buffer, optimized: false },
          [input.buffer]
        );
        return;
      }
      const res = await runQpdfCommand(input, (inPath, outPath) => [
        '--object-streams=generate',
        '--compress-streams=y',
        '--recompress-flate',
        inPath,
        outPath,
      ]);
      if (res.outputBytes && res.outputBytes.byteLength < input.byteLength) {
        input.fill(0);
        const buf = res.outputBytes.buffer as ArrayBuffer;
        postResp(
          { jobId: req.jobId, ok: true, type: 'qpdf-optimize', bytesBuffer: buf, optimized: true },
          [buf]
        );
        return;
      }
      if (res.outputBytes) res.outputBytes.fill(0);
      postResp(
        { jobId: req.jobId, ok: true, type: 'qpdf-optimize', bytesBuffer: input.buffer, optimized: false },
        [input.buffer]
      );
      return;
    }

    if (req.type === 'qpdf-encrypt') {
      const input = new Uint8Array(req.pdfBuffer);
      const owner = req.ownerPassword ?? req.userPassword;
      const res = await runQpdfCommand(input, (inPath, outPath) => [
        '--encrypt',
        req.userPassword,
        owner,
        '256',
        '--',
        inPath,
        outPath,
      ]);
      input.fill(0);
      if (res.outputBytes) {
        const buf = res.outputBytes.buffer as ArrayBuffer;
        postResp(
          { jobId: req.jobId, ok: true, type: 'qpdf-encrypt', bytesBuffer: buf },
          [buf]
        );
        return;
      }
      postResp({ jobId: req.jobId, ok: true, type: 'qpdf-encrypt', bytesBuffer: null });
    }
  } catch (err) {
    postResp({
      jobId: req.jobId,
      ok: false,
      error: err instanceof Error ? err.message : 'WASM export worker failed.',
    });
  }
};
