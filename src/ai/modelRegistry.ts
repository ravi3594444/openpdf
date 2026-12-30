export const AI_MODEL_CACHE_NAME = 'foliopdf-local-ai-models-v2';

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
  /** Expected lowercase SHA-256 hex digest of the ONNX weights binary */
  sha256: string;
  charsetUrl?: string;
  /** Expected lowercase SHA-256 hex digest of the UTF-8 charset JSON file */
  charsetSha256?: string;
  approxBytes: number;
  license: string;
}

// Immutable 40-character Hugging Face commit hashes (never fetch mutable `main` branches!)
const PPOCR_COMMIT = '7b02d0a30a07ba2b92ad1ff5a8941ae2c633de65';
const OCRIA_COMMIT = '10a92129ae8185c0b46404e72b6130b127465824';
const MIGAN_COMMIT = '1538c135034b8cfe7a8472f34d09c8a5a45b17a7';

const PPOCR_BASE = `https://huggingface.co/monkt/paddleocr-onnx/resolve/${PPOCR_COMMIT}`;
const OCRIA_BASE = `https://huggingface.co/llamaindex/OCRia-nano/resolve/${OCRIA_COMMIT}`;
const MIGAN_BASE = `https://huggingface.co/andraniksargsyan/migan/resolve/${MIGAN_COMMIT}`;

export const LOCAL_AI_MODELS: Record<LocalAiModelId, LocalAiModelSpec> = {
  'ocr-det': {
    id: 'ocr-det',
    label: 'PP-OCR Mobile Text Detector',
    url: `${PPOCR_BASE}/detection/v3/det.onnx`,
    sha256: 'ee40e80071ba3a320d4efda75f3e22047a7d049e9bf7bcaaf9daea23fc21b935',
    approxBytes: 2_429_873,
    license: 'Apache-2.0',
  },
  'ocr-rec': {
    id: 'ocr-rec',
    label: 'PP-OCRv5 English Recognizer',
    url: `${PPOCR_BASE}/languages/english/rec.onnx`,
    sha256: '4e16deb22c4da6468bdca539b2cd3c8687825538b67109177c47d359ab994cd7',
    approxBytes: 7_830_888,
    license: 'Apache-2.0',
  },
  'ocria-det': {
    id: 'ocria-det',
    label: 'OCRia-nano 1.5 Text Detector',
    url: `${OCRIA_BASE}/det.onnx`,
    sha256: 'd25798f552d3a8f593d569ebfe4abc0b51b4f546e77dc310dbe49148b1efc3a0',
    approxBytes: 1_841_589,
    license: 'Apache-2.0',
  },
  'ocria-router': {
    id: 'ocria-router',
    label: 'OCRia-nano 1.5 Script Router',
    url: `${OCRIA_BASE}/router.onnx`,
    sha256: 'daccb2e3ce3891b7cb95037ada3861e05fd288d7678d2a1e662d9483e04dd361',
    approxBytes: 159_029,
    license: 'Apache-2.0',
  },
  'ocria-rec-latin': {
    id: 'ocria-rec-latin',
    label: 'OCRia-nano Latin Recognizer',
    url: `${OCRIA_BASE}/rec_latin.u8.onnx`,
    sha256: '298378fdc553584de1567118baae62ee8c14bca676890b7ccf25460098bae1c9',
    charsetUrl: `${OCRIA_BASE}/rec_latin.charset.json`,
    charsetSha256: '28750343723775058ac5f5455bca5d23bd31a9f93d887ae70260e3ac029988d0',
    approxBytes: 4_908_333,
    license: 'Apache-2.0',
  },
  'ocria-rec-world': {
    id: 'ocria-rec-world',
    label: 'OCRia-nano World Recognizer (Hindi / Indic / Cyrillic / Thai)',
    url: `${OCRIA_BASE}/rec_world.u8.onnx`,
    sha256: 'd0560379fced12ad3ac9a106f7ae8ea5f73367e270112a465a7982c6ec618912',
    charsetUrl: `${OCRIA_BASE}/rec_world.charset.json`,
    charsetSha256: 'ebfd39142cec3f267eda2b81b42966ac9b0f73841a52285770f4db40a016d689',
    approxBytes: 11_030_166,
    license: 'Apache-2.0',
  },
  'ocria-rec-rtl': {
    id: 'ocria-rec-rtl',
    label: 'OCRia-nano RTL Recognizer (Arabic / Urdu / Hebrew)',
    url: `${OCRIA_BASE}/rec_rtl.u8.onnx`,
    sha256: '76aacac59d1d47f671fbd050cf8205ec85960dc3aede5aa663db662a43715895',
    charsetUrl: `${OCRIA_BASE}/rec_rtl.charset.json`,
    charsetSha256: '8ad9b8f6c1bdc17b42a2351948e84a73c487f5bed7f783bc5e8474efad126a80',
    approxBytes: 4_709_843,
    license: 'Apache-2.0',
  },
  'ocria-rec-cjk': {
    id: 'ocria-rec-cjk',
    label: 'OCRia-nano CJK Recognizer (Chinese / Japanese / Korean)',
    url: `${OCRIA_BASE}/rec_cjk.u8.onnx`,
    sha256: '343cec3f210499869cd7a3648efc9e096b4dc193fc529f2ca5e1b508e7c46882',
    charsetUrl: `${OCRIA_BASE}/rec_cjk.charset.json`,
    charsetSha256: '0e48eca81c1c0afa5a3e081fdf5fcbdc669e746e7e0a7f264e85ac76c496035b',
    approxBytes: 5_533_963,
    license: 'Apache-2.0',
  },
  'migan-inpaint': {
    id: 'migan-inpaint',
    label: 'MI-GAN v2 Background Eraser',
    url: `${MIGAN_BASE}/migan_pipeline_v2.onnx`,
    sha256: '6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b',
    approxBytes: 28_079_181,
    license: 'MIT',
  },
};

/**
 * Computes lowercase SHA-256 hex digest using standard Web Crypto API.
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto SHA-256 is unavailable; refusing to load unverified AI model weights.');
  }
  const view =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? (bytes.buffer as ArrayBuffer)
      : bytes.slice().buffer;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', view);
  const hashBytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < hashBytes.length; i++) {
    hex += hashBytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Verifies exact cryptographic SHA-256 integrity of downloaded or cached model/charset bytes.
 */
export async function verifyBytesSha256(
  bytes: Uint8Array,
  expectedSha256: string
): Promise<boolean> {
  const normalizedExpected = expectedSha256.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    return false;
  }
  const actual = await computeSha256Hex(bytes);
  return actual === normalizedExpected;
}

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
    await caches.delete('foliopdf-local-ai-models-v1').catch(() => false);
    return await caches.delete(AI_MODEL_CACHE_NAME);
  } catch {
    return false;
  }
}
