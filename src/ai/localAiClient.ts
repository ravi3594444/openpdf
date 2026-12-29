import type { ExtractedTextRun, NormalizedRect } from '../pdf/types';
import {
  clearCachedAiModels,
  getCachedAiModelsSummary,
  type CachedModelSummary,
  type OcrEngineMode,
} from './modelRegistry';

export interface LocalAiProgress {
  stage: string;
  percent: number;
}

export interface LocalOcrResult {
  runs: ExtractedTextRun[];
  engine: 'onnx-webgpu' | 'onnx-wasm';
  ocrModel: OcrEngineMode;
  detectedScripts?: string[];
  lineCount: number;
  elapsedMs: number;
}

export interface LocalMagicEraseResult {
  patchDataUrl: string;
  patchRect: NormalizedRect;
  engine: 'migan-webgpu' | 'migan-wasm' | 'local-gradient-precision' | 'local-harmonic-fallback';
  elapsedMs: number;
}

type PendingJob = {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: (progress: LocalAiProgress) => void;
};

let workerInstance: Worker | null = null;
const pendingJobs = new Map<string, PendingJob>();

function getOrCreateWorker(): Worker {
  if (workerInstance) return workerInstance;
  const worker = new Worker(new URL('./visionWorker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (event: MessageEvent) => {
    const data = event.data;
    if (!data || typeof data.jobId !== 'string') return;
    const job = pendingJobs.get(data.jobId);
    if (!job) return;

    if (data.type === 'progress') {
      job.onProgress?.({ stage: data.stage, percent: data.percent });
      return;
    }

    pendingJobs.delete(data.jobId);
    if (data.type === 'error') {
      job.reject(new Error(data.message || 'Local AI job failed.'));
    } else {
      job.resolve(data);
    }
  };

  worker.onerror = (err) => {
    const message = err.message || 'Local AI Web Worker crashed.';
    for (const [id, job] of pendingJobs.entries()) {
      pendingJobs.delete(id);
      job.reject(new Error(message));
    }
    workerInstance?.terminate();
    workerInstance = null;
  };

  workerInstance = worker;
  return worker;
}

function makeJobId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Runs 100% local OCR (multilingual OCRia-nano 1.5 with automatic script routing, or PP-OCRv5 English)
 * directly on a rendered page canvas inside a dedicated Web Worker.
 */
export async function runLocalOcrOnCanvas(
  canvas: HTMLCanvasElement,
  pageHeightPt: number,
  onProgress?: (progress: LocalAiProgress) => void,
  engineMode: OcrEngineMode = 'ocria-multilingual'
): Promise<LocalOcrResult> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 16 || canvas.height < 16) {
    throw new Error('Page canvas is not ready for OCR yet.');
  }

  // Cap OCR raster copy at 1600px on longest side for fast, sharp recognition
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
  const w = Math.max(32, Math.round(canvas.width * scale));
  const h = Math.max(32, Math.round(canvas.height * scale));

  let imageData: ImageData;
  if (scale < 0.999) {
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const tctx = tmp.getContext('2d');
    if (!tctx) throw new Error('Could not create OCR buffer.');
    tctx.drawImage(canvas, 0, 0, w, h);
    imageData = tctx.getImageData(0, 0, w, h);
    tmp.width = 0;
    tmp.height = 0;
  } else {
    imageData = ctx.getImageData(0, 0, w, h);
  }

  const rgbaCopy = new Uint8ClampedArray(imageData.data);
  const jobId = makeJobId('ocr');
  const worker = getOrCreateWorker();

  const res = (await new Promise<unknown>((resolve, reject) => {
    pendingJobs.set(jobId, { resolve, reject, onProgress });
    worker.postMessage(
      {
        type: 'ocr',
        jobId,
        rgbaBuffer: rgbaCopy.buffer,
        width: w,
        height: h,
        pageHeightPt,
        engineMode,
      },
      [rgbaCopy.buffer]
    );
  })) as {
    runs: ExtractedTextRun[];
    engine: 'onnx-webgpu' | 'onnx-wasm';
    ocrModel?: OcrEngineMode;
    detectedScripts?: string[];
    lineCount: number;
    elapsedMs: number;
  };

  return {
    runs: res.runs,
    engine: res.engine,
    ocrModel: res.ocrModel ?? engineMode,
    detectedScripts: res.detectedScripts,
    lineCount: res.lineCount,
    elapsedMs: res.elapsedMs,
  };
}

/**
 * Runs 100% local MI-GAN v2 background reconstruction over a user-selected rectangle on a page canvas.
 */
export async function runLocalMagicEraseOnCanvas(
  canvas: HTMLCanvasElement,
  normalizedRect: NormalizedRect,
  onProgress?: (progress: LocalAiProgress) => void
): Promise<LocalMagicEraseResult> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 16 || canvas.height < 16) {
    throw new Error('Page canvas is not ready for Magic Erase yet.');
  }

  const w = canvas.width;
  const h = canvas.height;
  const imageData = ctx.getImageData(0, 0, w, h);
  const rgbaCopy = new Uint8ClampedArray(imageData.data);

  const maskRectPx = {
    x: Math.round(normalizedRect.x * w),
    y: Math.round(normalizedRect.y * h),
    w: Math.max(4, Math.round(normalizedRect.w * w)),
    h: Math.max(4, Math.round(normalizedRect.h * h)),
  };

  const jobId = makeJobId('inpaint');
  const worker = getOrCreateWorker();

  const res = (await new Promise<unknown>((resolve, reject) => {
    pendingJobs.set(jobId, { resolve, reject, onProgress });
    worker.postMessage(
      {
        type: 'inpaint',
        jobId,
        rgbaBuffer: rgbaCopy.buffer,
        width: w,
        height: h,
        maskRectPx,
      },
      [rgbaCopy.buffer]
    );
  })) as {
    patchRgbaBuffer: ArrayBuffer;
    patchWidth: number;
    patchHeight: number;
    patchX: number;
    patchY: number;
    engine: 'migan-webgpu' | 'migan-wasm' | 'local-gradient-precision' | 'local-harmonic-fallback';
    elapsedMs: number;
  };

  // Encode tight reconstructed patch RGBA into a lossless PNG data URL
  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = res.patchWidth;
  patchCanvas.height = res.patchHeight;
  const pctx = patchCanvas.getContext('2d');
  if (!pctx) throw new Error('Could not encode reconstructed patch.');
  const patchImgData = new ImageData(
    new Uint8ClampedArray(res.patchRgbaBuffer),
    res.patchWidth,
    res.patchHeight
  );
  pctx.putImageData(patchImgData, 0, 0);
  const patchDataUrl = patchCanvas.toDataURL('image/png');
  patchCanvas.width = 0;
  patchCanvas.height = 0;

  return {
    patchDataUrl,
    patchRect: {
      x: Math.max(0, Math.min(1, res.patchX / w)),
      y: Math.max(0, Math.min(1, res.patchY / h)),
      w: Math.max(0.005, Math.min(1, res.patchWidth / w)),
      h: Math.max(0.005, Math.min(1, res.patchHeight / h)),
    },
    engine: res.engine,
    elapsedMs: res.elapsedMs,
  };
}

/**
 * Silently upgrades a textured/photographic OCR edit backdrop using tight glyph-masked MI-GAN v2
 * inpainting so authentic background texture between letters stays completely intact.
 */
export async function runLocalGlyphBackdropHealOnCanvas(params: {
  canvas: HTMLCanvasElement;
  originRect: NormalizedRect;
  glyphMask: Uint8Array;
  maskWidth: number;
  maskHeight: number;
}): Promise<{ backdropDataUrl: string; engine: LocalMagicEraseResult['engine'] } | null> {
  const { canvas, originRect, glyphMask, maskWidth, maskHeight } = params;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 16 || canvas.height < 16) return null;

  const w = canvas.width;
  const h = canvas.height;
  const imageData = ctx.getImageData(0, 0, w, h);
  const rgbaCopy = new Uint8ClampedArray(imageData.data);
  const maskCopy = new Uint8Array(glyphMask);

  const maskRectPx = {
    x: Math.max(0, Math.floor(originRect.x * w)),
    y: Math.max(0, Math.floor(originRect.y * h)),
    w: Math.max(4, maskWidth),
    h: Math.max(4, maskHeight),
  };

  const jobId = makeJobId('glyph-heal');
  const worker = getOrCreateWorker();

  const res = (await new Promise<unknown>((resolve, reject) => {
    pendingJobs.set(jobId, { resolve, reject });
    worker.postMessage(
      {
        type: 'inpaint',
        jobId,
        rgbaBuffer: rgbaCopy.buffer,
        width: w,
        height: h,
        maskRectPx,
        customMaskAlphaBuffer: maskCopy.buffer,
        forceMigan: true,
        exactOutputRect: true,
      },
      [rgbaCopy.buffer, maskCopy.buffer]
    );
  })) as {
    patchRgbaBuffer: ArrayBuffer;
    patchWidth: number;
    patchHeight: number;
    engine: LocalMagicEraseResult['engine'];
  };

  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = res.patchWidth;
  patchCanvas.height = res.patchHeight;
  const pctx = patchCanvas.getContext('2d');
  if (!pctx) {
    patchCanvas.width = 0;
    patchCanvas.height = 0;
    return null;
  }
  pctx.putImageData(
    new ImageData(new Uint8ClampedArray(res.patchRgbaBuffer), res.patchWidth, res.patchHeight),
    0,
    0
  );
  const backdropDataUrl = patchCanvas.toDataURL('image/png');
  patchCanvas.width = 0;
  patchCanvas.height = 0;

  return {
    backdropDataUrl,
    engine: res.engine,
  };
}

/**
 * Releases active ONNX sessions and terminates the local AI worker (used by Zero-Trace Wipe).
 */
export async function releaseAiWorkerMemory(): Promise<void> {
  if (!workerInstance) return;
  const worker = workerInstance;
  workerInstance = null;
  const jobId = makeJobId('release');
  try {
    await Promise.race([
      new Promise<void>((resolve) => {
        pendingJobs.set(jobId, {
          resolve: () => resolve(),
          reject: () => resolve(),
        });
        worker.postMessage({ type: 'release', jobId });
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 400)),
    ]);
  } finally {
    pendingJobs.delete(jobId);
    worker.terminate();
  }
}

export { getCachedAiModelsSummary, clearCachedAiModels, type CachedModelSummary };
