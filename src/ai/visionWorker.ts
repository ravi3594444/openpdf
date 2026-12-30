/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm';
import {
  AI_MODEL_CACHE_NAME,
  LOCAL_AI_MODELS,
  verifyBytesSha256,
  type LocalAiModelId,
  type LocalAiModelSpec,
  type OcrEngineMode,
} from './modelRegistry';
import { OCR_ENGLISH_CHARSET } from './ocrDictionary';
import {
  computeDetTargetSize,
  cropRgbaRegion,
  decodeCtcGreedy,
  extractBoxesFromDbProbMap,
  ocrLinesToExtractedRuns,
  resizeRgbaBilinear,
  rgbaCropToRecFloatTensor,
  rgbaToDetFloatTensor,
  sampleBoxCoreInkRgb,
  splitDetectedBoxByColorSegments,
  type DetectedTextBox,
  type RecognizedOcrLine,
} from './ocrPipeline';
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
  type OcriaScriptGroup,
} from './ocriaNanoPipeline';
import {
  buildMiganInputTensors,
  buildRectEraseMaskAlpha,
  computeInpaintCropWindow,
  extractTightPatchedRegion,
  measureBorderTextureComplexity,
  miganOutputToFeatheredPatchRgba,
  reconstructMaskedPatchFallback,
  type PixelRect,
} from './inpaintPipeline';
import type { ExtractedTextRun } from '../pdf/types';

// Configure ONNX Runtime Web to load same-origin WASM binaries hosted at /ort/
ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

type WorkerInboundMessage =
  | {
      type: 'ocr';
      jobId: string;
      rgbaBuffer: ArrayBuffer;
      width: number;
      height: number;
      pageHeightPt: number;
      engineMode?: OcrEngineMode;
    }
  | {
      type: 'inpaint';
      jobId: string;
      rgbaBuffer: ArrayBuffer;
      width: number;
      height: number;
      maskRectPx: PixelRect;
      customMaskAlphaBuffer?: ArrayBuffer;
      forceMigan?: boolean;
      exactOutputRect?: boolean;
    }
  | {
      type: 'release';
      jobId: string;
    };

type WorkerOutboundMessage =
  | {
      type: 'progress';
      jobId: string;
      stage: string;
      percent: number;
    }
  | {
      type: 'ocr-done';
      jobId: string;
      runs: ExtractedTextRun[];
      engine: 'onnx-webgpu' | 'onnx-wasm';
      ocrModel: OcrEngineMode;
      detectedScripts?: string[];
      lineCount: number;
      elapsedMs: number;
    }
  | {
      type: 'inpaint-done';
      jobId: string;
      patchRgbaBuffer: ArrayBuffer;
      patchWidth: number;
      patchHeight: number;
      patchX: number;
      patchY: number;
      engine:
        | 'migan-webgpu'
        | 'migan-wasm'
        | 'local-gradient-precision'
        | 'local-harmonic-fallback';
      elapsedMs: number;
    }
  | {
      type: 'released';
      jobId: string;
    }
  | {
      type: 'error';
      jobId: string;
      message: string;
    };

// PP-OCRv5 English sessions
let detSession: ort.InferenceSession | null = null;
let recSession: ort.InferenceSession | null = null;

// OCRia-nano 1.5 Multilingual sessions (recognizers loaded lazily per detected script!)
let ocriaDetSession: ort.InferenceSession | null = null;
let ocriaRouterSession: ort.InferenceSession | null = null;
interface LoadedOcriaRecognizer {
  session: ort.InferenceSession;
  charset: string[];
  stride: number;
  visualRtl: boolean;
}
const ocriaRecSessions = new Map<OcriaScriptGroup, LoadedOcriaRecognizer>();

let inpaintSession: ort.InferenceSession | null = null;
let activeProvider: 'webgpu' | 'wasm' = 'wasm';

function postMsg(msg: WorkerOutboundMessage, transfer?: Transferable[]) {
  if (transfer && transfer.length > 0) {
    self.postMessage(msg, transfer);
  } else {
    self.postMessage(msg);
  }
}

async function releasePpOcrSessions() {
  if (detSession) {
    try {
      await detSession.release();
    } catch {
      // ignore
    }
    detSession = null;
  }
  if (recSession) {
    try {
      await recSession.release();
    } catch {
      // ignore
    }
    recSession = null;
  }
}

async function releaseOcriaSessions() {
  if (ocriaDetSession) {
    try {
      await ocriaDetSession.release();
    } catch {
      // ignore
    }
    ocriaDetSession = null;
  }
  if (ocriaRouterSession) {
    try {
      await ocriaRouterSession.release();
    } catch {
      // ignore
    }
    ocriaRouterSession = null;
  }
  for (const loaded of ocriaRecSessions.values()) {
    try {
      await loaded.session.release();
    } catch {
      // ignore
    }
  }
  ocriaRecSessions.clear();
}

async function releaseOcrSessions() {
  await releasePpOcrSessions();
  await releaseOcriaSessions();
}

async function releaseInpaintSession() {
  if (inpaintSession) {
    try {
      await inpaintSession.release();
    } catch {
      // ignore
    }
    inpaintSession = null;
  }
}

async function fetchJsonWithCache<T>(
  url: string,
  expectedSha256: string,
  label: string
): Promise<T> {
  const decoder = new TextDecoder();
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(AI_MODEL_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached) {
        const cachedBytes = new Uint8Array(await cached.arrayBuffer());
        if (await verifyBytesSha256(cachedBytes, expectedSha256)) {
          return JSON.parse(decoder.decode(cachedBytes)) as T;
        }
        await cache.delete(url);
      }
    } catch {
      // continue to network
    }
  }

  const resp = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!resp.ok) {
    throw new Error(`Could not fetch ${label} charset (HTTP ${resp.status})`);
  }
  const rawBytes = new Uint8Array(await resp.arrayBuffer());
  if (!(await verifyBytesSha256(rawBytes, expectedSha256))) {
    throw new Error(`Integrity check failed for ${label} charset (SHA-256 mismatch).`);
  }
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(AI_MODEL_CACHE_NAME);
      await cache.put(
        url,
        new Response(rawBytes.slice().buffer, {
          headers: { 'content-type': 'application/json' },
        })
      );
    } catch {
      // ignore quota errors
    }
  }
  return JSON.parse(decoder.decode(rawBytes)) as T;
}

async function fetchModelBytesWithCache(
  spec: LocalAiModelSpec,
  jobId: string,
  progressBase: number,
  progressSpan: number
): Promise<Uint8Array> {
  // 1. Check Cache API first for instant offline reloads (and verify SHA-256 integrity)
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(AI_MODEL_CACHE_NAME);
      const cached = await cache.match(spec.url);
      if (cached) {
        postMsg({
          type: 'progress',
          jobId,
          stage: `Verifying cached ${spec.label}...`,
          percent: Math.round(progressBase + progressSpan * 0.6),
        });
        const cachedBytes = new Uint8Array(await cached.arrayBuffer());
        if (await verifyBytesSha256(cachedBytes, spec.sha256)) {
          return cachedBytes;
        }
        // Evict corrupted or mismatched cache entry before re-fetching
        await cache.delete(spec.url);
      }
    } catch {
      // Continue to network fetch if Cache API is unavailable
    }
  }

  // 2. Stream download pinned ONNX weights directly in browser
  postMsg({
    type: 'progress',
    jobId,
    stage: `Downloading ${spec.label} (${(spec.approxBytes / (1024 * 1024)).toFixed(1)} MB)...`,
    percent: Math.round(progressBase),
  });

  const resp = await fetch(spec.url, { mode: 'cors', credentials: 'omit' });
  if (!resp.ok) {
    throw new Error(`Could not fetch ${spec.label} (HTTP ${resp.status})`);
  }

  const contentLength = Number.parseInt(resp.headers.get('content-length') || '', 10);
  const totalBytes = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : spec.approxBytes;

  let bytes: Uint8Array;
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    let lastReport = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        const now = performance.now();
        if (now - lastReport > 140) {
          lastReport = now;
          const frac = Math.min(1, received / totalBytes);
          postMsg({
            type: 'progress',
            jobId,
            stage: `Downloading ${spec.label} (${(received / (1024 * 1024)).toFixed(1)} / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB)...`,
            percent: Math.round(progressBase + frac * progressSpan),
          });
        }
      }
    }

    bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    bytes = new Uint8Array(await resp.arrayBuffer());
  }

  // 3. Fail-closed cryptographic SHA-256 verification before caching or executing ONNX weights
  postMsg({
    type: 'progress',
    jobId,
    stage: `Verifying ${spec.label} checksum...`,
    percent: Math.round(progressBase + progressSpan * 0.95),
  });
  const ok = await verifyBytesSha256(bytes, spec.sha256);
  if (!ok) {
    throw new Error(
      `Integrity verification failed for ${spec.label} (SHA-256 checksum mismatch). Model load aborted.`
    );
  }

  // 4. Persist verified model bytes into Cache API so future sessions stay instant & offline
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(AI_MODEL_CACHE_NAME);
      const cacheResp = new Response(bytes.slice().buffer, {
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(bytes.byteLength),
        },
      });
      await cache.put(spec.url, cacheResp);
    } catch {
      // Non-fatal if private browsing blocks Cache Storage quota
    }
  }

  return bytes;
}

async function createSessionWithFallback(
  modelBytes: Uint8Array
): Promise<{ session: ort.InferenceSession; provider: 'wasm' }> {
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return { session, provider: 'wasm' };
}

async function ensurePpOcrSessions(jobId: string) {
  if (inpaintSession) await releaseInpaintSession();
  if (ocriaDetSession || ocriaRouterSession || ocriaRecSessions.size > 0) {
    await releaseOcriaSessions();
  }

  if (!detSession) {
    const detBytes = await fetchModelBytesWithCache(LOCAL_AI_MODELS['ocr-det'], jobId, 5, 18);
    postMsg({ type: 'progress', jobId, stage: 'Initializing PP-OCR detector...', percent: 25 });
    const created = await createSessionWithFallback(detBytes);
    detSession = created.session;
    activeProvider = created.provider;
  }

  if (!recSession) {
    const recBytes = await fetchModelBytesWithCache(LOCAL_AI_MODELS['ocr-rec'], jobId, 28, 30);
    postMsg({ type: 'progress', jobId, stage: 'Initializing PP-OCRv5 recognizer...', percent: 60 });
    const created = await createSessionWithFallback(recBytes);
    recSession = created.session;
    activeProvider = created.provider;
  }
}

async function ensureOcriaBaseSessions(jobId: string) {
  if (inpaintSession) await releaseInpaintSession();
  if (detSession || recSession) await releasePpOcrSessions();

  if (!ocriaDetSession) {
    const detBytes = await fetchModelBytesWithCache(LOCAL_AI_MODELS['ocria-det'], jobId, 4, 16);
    postMsg({ type: 'progress', jobId, stage: 'Initializing OCRia-nano 1.5 detector...', percent: 22 });
    const created = await createSessionWithFallback(detBytes);
    ocriaDetSession = created.session;
    activeProvider = created.provider;
  }

  if (!ocriaRouterSession) {
    const routerBytes = await fetchModelBytesWithCache(LOCAL_AI_MODELS['ocria-router'], jobId, 23, 7);
    postMsg({ type: 'progress', jobId, stage: 'Initializing multilingual script router...', percent: 32 });
    const created = await createSessionWithFallback(routerBytes);
    ocriaRouterSession = created.session;
    activeProvider = created.provider;
  }
}

function getOcriaRecModelId(group: OcriaScriptGroup): LocalAiModelId {
  switch (group) {
    case 'world':
      return 'ocria-rec-world';
    case 'rtl':
      return 'ocria-rec-rtl';
    case 'cjk':
      return 'ocria-rec-cjk';
    default:
      return 'ocria-rec-latin';
  }
}

async function ensureOcriaRecognizerForGroup(
  group: OcriaScriptGroup,
  jobId: string,
  progressBase: number,
  progressSpan: number
): Promise<LoadedOcriaRecognizer> {
  const cached = ocriaRecSessions.get(group);
  if (cached) return cached;

  const modelId = getOcriaRecModelId(group);
  const spec = LOCAL_AI_MODELS[modelId];
  const [modelBytes, charset] = await Promise.all([
    fetchModelBytesWithCache(spec, jobId, progressBase, progressSpan),
    fetchJsonWithCache<string[]>(spec.charsetUrl!, spec.charsetSha256!, spec.label),
  ]);

  postMsg({
    type: 'progress',
    jobId,
    stage: `Initializing ${spec.label}...`,
    percent: Math.round(progressBase + progressSpan),
  });

  // Note: u8 quantized ConvInteger/QLinearConv ops run fastest & most reliably on WASM SIMD
  const created = await createSessionWithFallback(modelBytes);
  const session = created.session;

  // Probe timestep stride once using [1, 1, 48, 64] (exact match to LiteParse rec.rs)
  const probeData = new Float32Array(OCRIA_REC_H * 64);
  probeData.fill(1.0);
  const probeInputName = session.inputNames[0];
  const probeTensor = new ort.Tensor('float32', probeData, [1, 1, OCRIA_REC_H, 64]);
  const probeOutMap = await session.run({ [probeInputName]: probeTensor });
  const idsOut = probeOutMap['ids'] ?? probeOutMap[session.outputNames[0]];
  const steps = Math.max(1, Number(idsOut.dims[1] ?? 16));
  const stride = Math.max(1, Math.round(64 / steps));
  probeTensor.dispose();
  for (const t of Object.values(probeOutMap)) {
    t.dispose();
  }

  const loaded: LoadedOcriaRecognizer = {
    session,
    charset,
    stride,
    visualRtl: group === 'rtl',
  };
  ocriaRecSessions.set(group, loaded);
  return loaded;
}

async function ensureInpaintSession(jobId: string) {
  // Single-active-model memory guard: unload OCR before loading MI-GAN v2
  if (detSession || recSession || ocriaDetSession || ocriaRouterSession || ocriaRecSessions.size > 0) {
    await releaseOcrSessions();
  }

  if (!inpaintSession) {
    const miganBytes = await fetchModelBytesWithCache(
      LOCAL_AI_MODELS['migan-inpaint'],
      jobId,
      8,
      56
    );
    postMsg({ type: 'progress', jobId, stage: 'Initializing MI-GAN v2 eraser...', percent: 68 });
    const created = await createSessionWithFallback(miganBytes);
    inpaintSession = created.session;
    activeProvider = created.provider;
  }
}

async function handleOcriaMultilingualOcr(msg: Extract<WorkerInboundMessage, { type: 'ocr' }>) {
  const start = performance.now();
  const rgba = new Uint8ClampedArray(msg.rgbaBuffer);

  await ensureOcriaBaseSessions(msg.jobId);
  if (!ocriaDetSession || !ocriaRouterSession) {
    throw new Error('OCRia-nano 1.5 sessions failed to initialize.');
  }

  // 1. Run OCRia-nano 1.5 text detector at up to 1280px
  postMsg({ type: 'progress', jobId: msg.jobId, stage: 'Detecting text lines (OCRia-nano 1.5)...', percent: 36 });
  const detSize = computeOcriaDetSize(msg.width, msg.height, 1280);
  const detRgba = resizeRgbaBilinear(rgba, msg.width, msg.height, detSize.width, detSize.height);
  const detFloat = rgbaToOcriaDetTensor(detRgba, detSize.width, detSize.height);

  const detInputName = ocriaDetSession.inputNames[0];
  const detOutputName = ocriaDetSession.outputNames.includes('prob')
    ? 'prob'
    : ocriaDetSession.outputNames[0];
  const detTensor = new ort.Tensor('float32', detFloat, [1, 3, detSize.height, detSize.width]);
  const detResults = await ocriaDetSession.run({ [detInputName]: detTensor });
  const detOut = detResults[detOutputName];
  const probMap = detOut.data as Float32Array;
  const detDims = detOut.dims;
  const outH = Number(
    detDims.length === 4 ? detDims[2] : detDims.length === 3 ? detDims[1] : detSize.height
  );
  const outW = Number(
    detDims.length === 4 ? detDims[3] : detDims.length === 3 ? detDims[2] : detSize.width
  );

  const rawBoxes = extractBoxesFromOcriaProbMap(
    probMap,
    outW,
    outH,
    detSize.width,
    detSize.height,
    msg.width,
    msg.height,
    { thresh: 0.55, minScore: 0.6 }
  );
  detTensor.dispose();
  for (const t of Object.values(detResults)) {
    t.dispose();
  }

  if (rawBoxes.length === 0) {
    postMsg({
      type: 'ocr-done',
      jobId: msg.jobId,
      runs: [],
      engine: activeProvider === 'webgpu' ? 'onnx-webgpu' : 'onnx-wasm',
      ocrModel: 'ocria-multilingual',
      detectedScripts: [],
      lineCount: 0,
      elapsedMs: Math.round(performance.now() - start),
    });
    return;
  }

  // Split fused multi-color segments (e.g. gray breadcrumb + black heading, gray body + blue link)
  const boxes: DetectedTextBox[] = [];
  for (const rawBox of rawBoxes) {
    const split = splitDetectedBoxByColorSegments(rgba, msg.width, msg.height, rawBox);
    for (const sub of split) {
      boxes.push(sub);
    }
  }
  const maxLines = Math.min(boxes.length, 180);
  const activeBoxes = boxes.slice(0, maxLines);

  // 2. Crop lines and run the ultra-fast 159 KB script router (`router.onnx`)
  postMsg({
    type: 'progress',
    jobId: msg.jobId,
    stage: `Auto-detecting scripts across ${maxLines} lines...`,
    percent: 44,
  });

  const crops = activeBoxes.map((box) => cropRgbaRegion(rgba, msg.width, msg.height, box));
  const routerBatchInput = new Float32Array(maxLines * OCRIA_ROUTER_H * OCRIA_ROUTER_W);
  for (let i = 0; i < maxLines; i++) {
    const lineTensor = rgbaCropToOcriaRouterTensor(crops[i].rgba, crops[i].width, crops[i].height);
    routerBatchInput.set(lineTensor, i * OCRIA_ROUTER_H * OCRIA_ROUTER_W);
  }

  const routerInputName = ocriaRouterSession.inputNames[0];
  const routerTensor = new ort.Tensor('float32', routerBatchInput, [
    maxLines,
    1,
    OCRIA_ROUTER_H,
    OCRIA_ROUTER_W,
  ]);
  const routerOutMap = await ocriaRouterSession.run({ [routerInputName]: routerTensor });
  const groupOut = routerOutMap['group'] ?? routerOutMap[ocriaRouterSession.outputNames[0]];
  const flipOut = routerOutMap['flip'] ?? routerOutMap[ocriaRouterSession.outputNames[1]];
  const routed = decodeOcriaRouterBatch({
    groupLogits: groupOut.data as Float32Array,
    flipLogits: flipOut ? (flipOut.data as Float32Array) : undefined,
    crops: activeBoxes,
  });
  routerTensor.dispose();
  for (const t of Object.values(routerOutMap)) {
    t.dispose();
  }

  // 3. Lazy-load ONLY the script recognizers actually needed on this page!
  const neededGroups = Array.from(new Set(routed.groups));
  const perGroupSpan = Math.max(6, Math.floor(24 / Math.max(1, neededGroups.length)));
  for (let g = 0; g < neededGroups.length; g++) {
    await ensureOcriaRecognizerForGroup(
      neededGroups[g],
      msg.jobId,
      46 + g * perGroupSpan,
      perGroupSpan
    );
  }

  // 4. Recognize each line with its routed script recognizer
  const recognized: RecognizedOcrLine[] = [];
  for (let i = 0; i < maxLines; i++) {
    const box = activeBoxes[i];
    const group = routed.groups[i];
    const rec = ocriaRecSessions.get(group);
    if (!rec) continue;

    if (i === 0 || i % 4 === 0 || i === maxLines - 1) {
      const pct = 72 + Math.round(((i + 1) / maxLines) * 26);
      postMsg({
        type: 'progress',
        jobId: msg.jobId,
        stage: `Recognizing line ${i + 1} of ${maxLines} (${group})...`,
        percent: pct,
      });
    }

    const crop = crops[i];
    const recInput = rgbaCropToOcriaRecTensor(crop.rgba, crop.width, crop.height, OCRIA_REC_H);
    const recInputName = rec.session.inputNames[0];
    const recTensor = new ort.Tensor('float32', recInput.data, [
      1,
      1,
      recInput.height,
      recInput.paddedW,
    ]);

    const recOutMap = await rec.session.run({ [recInputName]: recTensor });
    const idsTensor = recOutMap['ids'] ?? recOutMap[rec.session.outputNames[0]];
    const confTensor = recOutMap['conf'] ?? recOutMap[rec.session.outputNames[1]];
    const tAll = Number(idsTensor.dims[1] ?? 0);

    const decoded = decodeOcriaRecIds({
      ids: idsTensor.data as BigInt64Array | Int32Array,
      conf: confTensor.data as Float32Array,
      tAll,
      validW: recInput.validW,
      stride: rec.stride,
      charset: rec.charset,
      visualRtl: rec.visualRtl,
    });

    recTensor.dispose();
    for (const t of Object.values(recOutMap)) {
      t.dispose();
    }

    if (decoded.text.length > 0) {
      const inkSample = sampleBoxCoreInkRgb(rgba, msg.width, msg.height, box);
      recognized.push({
        ...box,
        text: decoded.text,
        confidence: decoded.confidence,
        inkRgb: inkSample?.rgb,
        inkContrast: inkSample?.contrast,
      });
    }
  }

  const runs = ocrLinesToExtractedRuns(recognized, msg.width, msg.height, msg.pageHeightPt, 0.38);
  postMsg({
    type: 'ocr-done',
    jobId: msg.jobId,
    runs,
    engine: activeProvider === 'webgpu' ? 'onnx-webgpu' : 'onnx-wasm',
    ocrModel: 'ocria-multilingual',
    detectedScripts: neededGroups,
    lineCount: runs.length,
    elapsedMs: Math.round(performance.now() - start),
  });
}

async function handlePpOcrEnglish(msg: Extract<WorkerInboundMessage, { type: 'ocr' }>) {
  const start = performance.now();
  const rgba = new Uint8ClampedArray(msg.rgbaBuffer);

  await ensurePpOcrSessions(msg.jobId);
  if (!detSession || !recSession) {
    throw new Error('Local PP-OCRv5 sessions failed to initialize.');
  }

  // 1. Run DBNet text detection at higher 1280px resolution for crisp small text
  postMsg({ type: 'progress', jobId: msg.jobId, stage: 'Detecting text lines (PP-OCRv5)...', percent: 65 });
  const detSize = computeDetTargetSize(msg.width, msg.height, 1280);
  const detRgba = resizeRgbaBilinear(rgba, msg.width, msg.height, detSize.width, detSize.height);
  const detFloat = rgbaToDetFloatTensor(detRgba, detSize.width, detSize.height);

  const detInputName = detSession.inputNames[0];
  const detOutputName = detSession.outputNames[0];
  const detTensor = new ort.Tensor('float32', detFloat, [1, 3, detSize.height, detSize.width]);
  const detResults = await detSession.run({ [detInputName]: detTensor });
  const detOut = detResults[detOutputName];
  const probMap = detOut.data as Float32Array;
  const outH = detOut.dims[2] ?? detSize.height;
  const outW = detOut.dims[3] ?? detSize.width;
  const rawBoxes = extractBoxesFromDbProbMap(probMap, outW, outH, msg.width, msg.height);
  detTensor.dispose();
  detOut.dispose();
  if (rawBoxes.length === 0) {
    postMsg({
      type: 'ocr-done',
      jobId: msg.jobId,
      runs: [],
      engine: activeProvider === 'webgpu' ? 'onnx-webgpu' : 'onnx-wasm',
      ocrModel: 'ppocr-english',
      detectedScripts: ['latin'],
      lineCount: 0,
      elapsedMs: Math.round(performance.now() - start),
    });
    return;
  }

  const boxes: DetectedTextBox[] = [];
  for (const rawBox of rawBoxes) {
    const split = splitDetectedBoxByColorSegments(rgba, msg.width, msg.height, rawBox);
    for (const sub of split) {
      boxes.push(sub);
    }
  }

  // 2. Run PP-OCRv5 English recognition on each detected line
  const recInputName = recSession.inputNames[0];
  const recOutputName = recSession.outputNames[0];
  const recognized: RecognizedOcrLine[] = [];
  const maxLines = Math.min(boxes.length, 180);

  for (let i = 0; i < maxLines; i++) {
    const box = boxes[i];
    if (i === 0 || i % 4 === 0 || i === maxLines - 1) {
      const pct = 70 + Math.round(((i + 1) / maxLines) * 28);
      postMsg({
        type: 'progress',
        jobId: msg.jobId,
        stage: `Recognizing line ${i + 1} of ${maxLines}...`,
        percent: pct,
      });
    }

    const cropped = cropRgbaRegion(rgba, msg.width, msg.height, box);
    const recInput = rgbaCropToRecFloatTensor(cropped.rgba, cropped.width, cropped.height, 48);
    const recTensor = new ort.Tensor('float32', recInput.data, [
      1,
      3,
      recInput.height,
      recInput.width,
    ]);
    const recOutMap = await recSession.run({ [recInputName]: recTensor });
    const recOut = recOutMap[recOutputName];
    const timesteps = recOut.dims[1] ?? 0;
    const vocabSize = recOut.dims[2] ?? 0;
    const decoded = decodeCtcGreedy(
      recOut.data as Float32Array,
      timesteps,
      vocabSize,
      OCR_ENGLISH_CHARSET
    );
    recTensor.dispose();
    recOut.dispose();

    if (decoded.text.length > 0) {
      const inkSample = sampleBoxCoreInkRgb(rgba, msg.width, msg.height, box);
      recognized.push({
        ...box,
        text: decoded.text,
        confidence: decoded.confidence,
        inkRgb: inkSample?.rgb,
        inkContrast: inkSample?.contrast,
      });
    }
  }

  const runs = ocrLinesToExtractedRuns(recognized, msg.width, msg.height, msg.pageHeightPt);
  postMsg({
    type: 'ocr-done',
    jobId: msg.jobId,
    runs,
    engine: activeProvider === 'webgpu' ? 'onnx-webgpu' : 'onnx-wasm',
    ocrModel: 'ppocr-english',
    detectedScripts: ['latin'],
    lineCount: runs.length,
    elapsedMs: Math.round(performance.now() - start),
  });
}

async function handleOcrJob(msg: Extract<WorkerInboundMessage, { type: 'ocr' }>) {
  const mode: OcrEngineMode = msg.engineMode ?? 'ocria-multilingual';
  if (mode === 'ppocr-english') {
    await handlePpOcrEnglish(msg);
  } else {
    await handleOcriaMultilingualOcr(msg);
  }
}

async function handleInpaintJob(msg: Extract<WorkerInboundMessage, { type: 'inpaint' }>) {
  const start = performance.now();
  const fullRgba = new Uint8ClampedArray(msg.rgbaBuffer);
  const win = computeInpaintCropWindow(msg.maskRectPx, msg.width, msg.height, 512);
  const crop = cropRgbaRegion(fullRgba, msg.width, msg.height, win.cropRect);

  let fullCropMask: Uint8Array;
  if (msg.customMaskAlphaBuffer) {
    const customMask = new Uint8Array(msg.customMaskAlphaBuffer);
    const srcW = Math.max(1, Math.round(msg.maskRectPx.w));
    const srcH = Math.max(1, Math.round(msg.maskRectPx.h));
    fullCropMask = new Uint8Array(crop.width * crop.height);
    for (let y = 0; y < win.maskHeight; y++) {
      const cy = win.maskOffsetY + y;
      if (cy < 0 || cy >= crop.height) continue;
      const sy = Math.min(srcH - 1, Math.floor((y / Math.max(1, win.maskHeight)) * srcH));
      for (let x = 0; x < win.maskWidth; x++) {
        const cx = win.maskOffsetX + x;
        if (cx < 0 || cx >= crop.width) continue;
        const sx = Math.min(srcW - 1, Math.floor((x / Math.max(1, win.maskWidth)) * srcW));
        fullCropMask[cy * crop.width + cx] = customMask[sy * srcW + sx] ?? 0;
      }
    }
  } else {
    fullCropMask = buildRectEraseMaskAlpha(crop.width, crop.height, {
      x: win.maskOffsetX,
      y: win.maskOffsetY,
      w: win.maskWidth,
      h: win.maskHeight,
    });
  }

  let reconstructedCropRgba: Uint8ClampedArray | null = null;
  let engine:
    | 'migan-webgpu'
    | 'migan-wasm'
    | 'local-gradient-precision'
    | 'local-harmonic-fallback' = 'local-harmonic-fallback';

  // Detect whether the area around the selection is a clean solid/gradient/UI surface
  // vs. a complex photographic or patterned texture.
  const borderComplexity = measureBorderTextureComplexity(crop.rgba, crop.width, crop.height, {
    x: win.maskOffsetX,
    y: win.maskOffsetY,
    w: win.maskWidth,
    h: win.maskHeight,
  });

  if (!msg.forceMigan && borderComplexity < 14) {
    postMsg({
      type: 'progress',
      jobId: msg.jobId,
      stage: 'Reconstructing clean surface gradient locally...',
      percent: 78,
    });
    reconstructedCropRgba = reconstructMaskedPatchFallback(
      crop.rgba,
      fullCropMask,
      crop.width,
      crop.height,
      24
    );
    engine = 'local-gradient-precision';
  } else {
    try {
      await ensureInpaintSession(msg.jobId);
      if (inpaintSession) {
        postMsg({
          type: 'progress',
          jobId: msg.jobId,
          stage: 'Reconstructing textured background with MI-GAN v2...',
          percent: 82,
        });

        const inferRgba = resizeRgbaBilinear(
          crop.rgba,
          crop.width,
          crop.height,
          win.inferWidth,
          win.inferHeight
        );
        const scaleX = win.inferWidth / crop.width;
        const scaleY = win.inferHeight / crop.height;
        let inferMaskAlpha: Uint8Array;
        if (msg.customMaskAlphaBuffer) {
          // Max-pool downsample so thin glyph strokes are preserved cleanly at MI-GAN inference resolution
          inferMaskAlpha = new Uint8Array(win.inferWidth * win.inferHeight);
          for (let iy = 0; iy < win.inferHeight; iy++) {
            const sy0 = Math.max(0, Math.floor(iy / scaleY));
            const sy1 = Math.min(crop.height, Math.max(sy0 + 1, Math.ceil((iy + 1) / scaleY)));
            for (let ix = 0; ix < win.inferWidth; ix++) {
              const sx0 = Math.max(0, Math.floor(ix / scaleX));
              const sx1 = Math.min(crop.width, Math.max(sx0 + 1, Math.ceil((ix + 1) / scaleX)));
              let hit = 0;
              for (let sy = sy0; sy < sy1 && hit === 0; sy++) {
                const row = sy * crop.width;
                for (let sx = sx0; sx < sx1; sx++) {
                  if (fullCropMask[row + sx] > 127) {
                    hit = 255;
                    break;
                  }
                }
              }
              inferMaskAlpha[iy * win.inferWidth + ix] = hit;
            }
          }
        } else {
          inferMaskAlpha = buildRectEraseMaskAlpha(win.inferWidth, win.inferHeight, {
            x: Math.floor(win.maskOffsetX * scaleX),
            y: Math.floor(win.maskOffsetY * scaleY),
            w: Math.max(2, Math.ceil(win.maskWidth * scaleX)),
            h: Math.max(2, Math.ceil(win.maskHeight * scaleY)),
          });
        }

        const { image, mask } = buildMiganInputTensors(
          inferRgba,
          win.inferWidth,
          win.inferHeight,
          inferMaskAlpha
        );

        const imgInputName = inpaintSession.inputNames[0];
        const maskInputName = inpaintSession.inputNames[1];
        const outName = inpaintSession.outputNames[0];

        const imgTensor = new ort.Tensor('uint8', image, [1, 3, win.inferHeight, win.inferWidth]);
        const maskTensor = new ort.Tensor('uint8', mask, [1, 1, win.inferHeight, win.inferWidth]);

        const outputs = await inpaintSession.run({
          [imgInputName]: imgTensor,
          [maskInputName]: maskTensor,
        });
        const outTensor = outputs[outName];
        const outChw = outTensor.data as Uint8Array;
        const outH = outTensor.dims[2] ?? win.inferHeight;
        const outW = outTensor.dims[3] ?? win.inferWidth;

        const inferFeathered = miganOutputToFeatheredPatchRgba(
          outChw,
          inferRgba,
          inferMaskAlpha,
          outW,
          outH,
          msg.customMaskAlphaBuffer ? 1 : 2
        );
        imgTensor.dispose();
        maskTensor.dispose();
        outTensor.dispose();

        reconstructedCropRgba =
          outW === crop.width && outH === crop.height
            ? inferFeathered
            : resizeRgbaBilinear(inferFeathered, outW, outH, crop.width, crop.height);
        engine = activeProvider === 'webgpu' ? 'migan-webgpu' : 'migan-wasm';
      }
    } catch {
      reconstructedCropRgba = null;
    }
  }

  if (!reconstructedCropRgba) {
    postMsg({
      type: 'progress',
      jobId: msg.jobId,
      stage: 'Reconstructing surface locally...',
      percent: 85,
    });
    reconstructedCropRgba = reconstructMaskedPatchFallback(
      crop.rgba,
      fullCropMask,
      crop.width,
      crop.height,
      48
    );
    engine = 'local-harmonic-fallback';
  }

  const tight = extractTightPatchedRegion(
    reconstructedCropRgba,
    crop.width,
    crop.height,
    win.maskOffsetX,
    win.maskOffsetY,
    win.maskWidth,
    win.maskHeight,
    msg.exactOutputRect ? 0 : 2
  );

  const patchCopy = new Uint8ClampedArray(tight.rgba);
  postMsg(
    {
      type: 'inpaint-done',
      jobId: msg.jobId,
      patchRgbaBuffer: patchCopy.buffer,
      patchWidth: tight.width,
      patchHeight: tight.height,
      patchX: win.cropRect.x + tight.offsetX,
      patchY: win.cropRect.y + tight.offsetY,
      engine,
      elapsedMs: Math.round(performance.now() - start),
    },
    [patchCopy.buffer]
  );
}

self.onmessage = async (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;
  try {
    if (msg.type === 'ocr') {
      await handleOcrJob(msg);
    } else if (msg.type === 'inpaint') {
      await handleInpaintJob(msg);
    } else if (msg.type === 'release') {
      await releaseOcrSessions();
      await releaseInpaintSession();
      postMsg({ type: 'released', jobId: msg.jobId });
    }
  } catch (err) {
    postMsg({
      type: 'error',
      jobId: msg.jobId,
      message: err instanceof Error ? err.message : 'Local AI inference failed.',
    });
  }
};
