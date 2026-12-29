export const AI_MODEL_CACHE_NAME = 'foliopdf-local-ai-models-v1';

export type OcrEngineMode = 'ocria-multilingual' | 'ppocr-english';

export type LocalAiModelId =
  | 'ocr-det'
  | 'ocr-rec'
  | 'ocria-det'
  | 'ocria-router'
  | 'ocria-rec-latin'
  | 'ocria-rec-world'
  | 'ocria-rec-rtl'
  | 'ocria-rec-cjk'
  | 'migan-inpaint';

export interface LocalAiModelSpec {
  id: LocalAiModelId;
  label: string;
  url: string;
  charsetUrl?: string;
  approxBytes: number;
  license: string;
}

const OCRIA_BASE = 'https://huggingface.co/llamaindex/OCRia-nano/resolve/main';

export const LOCAL_AI_MODELS: Record<LocalAiModelId, LocalAiModelSpec> = {
  'ocr-det': {
    id: 'ocr-det',
    label: 'PP-OCR Mobile Text Detector',
    url: 'https://huggingface.co/monkt/paddleocr-onnx/resolve/main/detection/v3/det.onnx',
    approxBytes: 2_429_873,
    license: 'Apache-2.0',
  },
  'ocr-rec': {
    id: 'ocr-rec',
    label: 'PP-OCRv5 English Recognizer',
    url: 'https://huggingface.co/monkt/paddleocr-onnx/resolve/main/languages/english/rec.onnx',
    approxBytes: 7_830_888,
    license: 'Apache-2.0',
  },
  'ocria-det': {
    id: 'ocria-det',
    label: 'OCRia-nano 1.5 Text Detector',
    url: `${OCRIA_BASE}/det.onnx`,
    approxBytes: 1_840_000,
    license: 'Apache-2.0',
  },
  'ocria-router': {
    id: 'ocria-router',
    label: 'OCRia-nano 1.5 Script Router',
    url: `${OCRIA_BASE}/router.onnx`,
    approxBytes: 159_000,
    license: 'Apache-2.0',
  },
  'ocria-rec-latin': {
    id: 'ocria-rec-latin',
    label: 'OCRia-nano Latin Recognizer',
    url: `${OCRIA_BASE}/rec_latin.u8.onnx`,
    charsetUrl: `${OCRIA_BASE}/rec_latin.charset.json`,
    approxBytes: 4_910_000,
    license: 'Apache-2.0',
  },
  'ocria-rec-world': {
    id: 'ocria-rec-world',
    label: 'OCRia-nano World Recognizer (Hindi / Indic / Cyrillic / Thai)',
    url: `${OCRIA_BASE}/rec_world.u8.onnx`,
    charsetUrl: `${OCRIA_BASE}/rec_world.charset.json`,
    approxBytes: 11_030_000,
    license: 'Apache-2.0',
  },
  'ocria-rec-rtl': {
    id: 'ocria-rec-rtl',
    label: 'OCRia-nano RTL Recognizer (Arabic / Urdu / Hebrew)',
    url: `${OCRIA_BASE}/rec_rtl.u8.onnx`,
    charsetUrl: `${OCRIA_BASE}/rec_rtl.charset.json`,
    approxBytes: 4_710_000,
    license: 'Apache-2.0',
  },
  'ocria-rec-cjk': {
    id: 'ocria-rec-cjk',
    label: 'OCRia-nano CJK Recognizer (Chinese / Japanese / Korean)',
    url: `${OCRIA_BASE}/rec_cjk.u8.onnx`,
    charsetUrl: `${OCRIA_BASE}/rec_cjk.charset.json`,
    approxBytes: 5_530_000,
    license: 'Apache-2.0',
  },
  'migan-inpaint': {
    id: 'migan-inpaint',
    label: 'MI-GAN v2 Background Eraser',
    url: 'https://huggingface.co/andraniksargsyan/migan/resolve/main/migan_pipeline_v2.onnx',
    approxBytes: 28_079_181,
    license: 'MIT',
  },
};

export interface CachedModelSummary {
  cachedCount: number;
  cachedIds: LocalAiModelId[];
  estimatedBytes: number;
}

export async function getCachedAiModelsSummary(): Promise<CachedModelSummary> {
  if (typeof caches === 'undefined') {
    return { cachedCount: 0, cachedIds: [], estimatedBytes: 0 };
  }
  try {
    const cache = await caches.open(AI_MODEL_CACHE_NAME);
    const cachedIds: LocalAiModelId[] = [];
    let estimatedBytes = 0;

    for (const spec of Object.values(LOCAL_AI_MODELS)) {
      const match = await cache.match(spec.url);
      if (match) {
        cachedIds.push(spec.id);
        const lenHeader = match.headers.get('content-length');
        const parsedLen = lenHeader ? Number.parseInt(lenHeader, 10) : NaN;
        estimatedBytes += Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : spec.approxBytes;
      }
    }

    return {
      cachedCount: cachedIds.length,
      cachedIds,
      estimatedBytes,
    };
  } catch {
    return { cachedCount: 0, cachedIds: [], estimatedBytes: 0 };
  }
}

export async function clearCachedAiModels(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    return await caches.delete(AI_MODEL_CACHE_NAME);
  } catch {
    return false;
  }
}
