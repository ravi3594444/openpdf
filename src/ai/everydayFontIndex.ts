import type { FontStyleClass } from './fontPredictor';

export type TextScript =
  | 'latin'
  | 'devanagari'
  | 'arabic'
  | 'cjk'
  | 'tamil'
  | 'telugu'
  | 'bengali'
  | 'thai'
  | 'cyrillic'
  | 'greek';

export interface EverydayFontEntry {
  id: string;
  label: string;
  cssFamily: string;
  /** Google Fonts CSS2 family spec (e.g. "Noto+Sans+Devanagari:wght@300..800") for on-demand lazy loading */
  googleFamilySpec?: string;
  /** Primary font family name passed to document.fonts.load() */
  primaryFontName: string;
  pdfFallback: 'sans' | 'serif' | 'mono';
  styleClass: FontStyleClass;
  scripts: TextScript[];
  weights: number[];
  isVariable: boolean;
  hasItalic: boolean;
  /** Everyday real-world screenshot prevalence prior [0..1] */
  everydayPrior: number;
  /** True when already included in index.html core stylesheet */
  preloaded?: boolean;
  isSystemInstalled?: boolean;
}

/**
 * Pure Unicode script detector for OCR lines.
 * Routes Devanagari (Hindi/Marathi/Nepali), Arabic/Urdu/Persian, CJK (Chinese/Japanese/Korean),
 * Tamil, Telugu, Bengali, Thai, Cyrillic, and Greek lines directly to script-capable fonts.
 */
export function detectTextScript(text: string): TextScript {
  const counts: Record<TextScript, number> = {
    latin: 0,
    devanagari: 0,
    arabic: 0,
    cjk: 0,
    tamil: 0,
    telugu: 0,
    bengali: 0,
    thai: 0,
    cyrillic: 0,
    greek: 0,
  };

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if ((code >= 0x0041 && code <= 0x005a) || (code >= 0x0061 && code <= 0x007a) || (code >= 0x00c0 && code <= 0x024f)) {
      counts.latin++;
    } else if (code >= 0x0900 && code <= 0x097f) {
      counts.devanagari++;
    } else if (
      (code >= 0x0600 && code <= 0x06ff) ||
      (code >= 0x0750 && code <= 0x077f) ||
      (code >= 0x08a0 && code <= 0x08ff) ||
      (code >= 0xfb50 && code <= 0xfdff) ||
      (code >= 0xfe70 && code <= 0xfeff)
    ) {
      counts.arabic++;
    } else if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      counts.cjk++;
    } else if (code >= 0x0b80 && code <= 0x0bff) {
      counts.tamil++;
    } else if (code >= 0x0c00 && code <= 0x0c7f) {
      counts.telugu++;
    } else if (code >= 0x0980 && code <= 0x09ff) {
      counts.bengali++;
    } else if (code >= 0x0e00 && code <= 0x0e7f) {
      counts.thai++;
    } else if (code >= 0x0400 && code <= 0x04ff) {
      counts.cyrillic++;
    } else if (code >= 0x0370 && code <= 0x03ff) {
      counts.greek++;
    }
  }

  let bestNonLatin: TextScript = 'latin';
  let bestNonLatinCount = 0;
  const nonLatinScripts: TextScript[] = [
    'devanagari',
    'arabic',
    'cjk',
    'tamil',
    'telugu',
    'bengali',
    'thai',
    'cyrillic',
    'greek',
  ];
  for (const sc of nonLatinScripts) {
    if (counts[sc] > bestNonLatinCount) {
      bestNonLatinCount = counts[sc];
      bestNonLatin = sc;
    }
  }

  const totalLetters = counts.latin + bestNonLatinCount;
  if (bestNonLatinCount === 0 || totalLetters === 0) return 'latin';
  // Even mixed lines like "नमस्ते 2025" or "हिंदी / Hindi" should route to Devanagari font
  // (Devanagari/Arabic/CJK Noto & Hind fonts also render Latin/ASCII digits cleanly!)
  if (bestNonLatinCount >= 2 || bestNonLatinCount / totalLetters >= 0.3) {
    return bestNonLatin;
  }
  return 'latin';
}

export function isRtlText(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x0590 && code <= 0x08ff) ||
      (code >= 0xfb1d && code <= 0xfeff)
    ) {
      return true;
    }
  }
  return false;
}

const VAR_WEIGHTS = [300, 400, 500, 600, 700, 800];
const STD_WEIGHTS = [400, 500, 600, 700];
const REG_BOLD = [400, 700];

function makeVarSans(
  id: string,
  label: string,
  googleName: string,
  styleClass: FontStyleClass,
  prior: number,
  opts: {
    hasItalic?: boolean;
    scripts?: TextScript[];
    preloaded?: boolean;
    minW?: number;
    maxW?: number;
  } = {}
): EverydayFontEntry {
  const minW = opts.minW ?? 300;
  const maxW = opts.maxW ?? 800;
  const hasItalic = opts.hasItalic ?? false;
  return {
    id,
    label,
    primaryFontName: label,
    cssFamily: `"${label}", system-ui, sans-serif`,
    googleFamilySpec: hasItalic
      ? `${googleName}:ital,wght@0,${minW}..${maxW};1,400..700`
      : `${googleName}:wght@${minW}..${maxW}`,
    pdfFallback: 'sans',
    styleClass,
    scripts: opts.scripts ?? ['latin'],
    weights: VAR_WEIGHTS.filter((w) => w >= minW && w <= maxW),
    isVariable: true,
    hasItalic,
    everydayPrior: prior,
    preloaded: opts.preloaded,
  };
}

function makeStaticFont(
  id: string,
  label: string,
  googleName: string,
  pdfFallback: 'sans' | 'serif' | 'mono',
  styleClass: FontStyleClass,
  prior: number,
  opts: {
    weights?: number[];
    hasItalic?: boolean;
    scripts?: TextScript[];
    preloaded?: boolean;
    fallbackStack?: string;
  } = {}
): EverydayFontEntry {
  const weights = opts.weights ?? STD_WEIGHTS;
  const hasItalic = opts.hasItalic ?? false;
  const wSpec = hasItalic
    ? `ital,wght@${weights.map((w) => `0,${w}`).join(';')};1,400;1,700`
    : `wght@${weights.join(';')}`;
  const fallback =
    opts.fallbackStack ??
    (pdfFallback === 'serif'
      ? 'Georgia, serif'
      : pdfFallback === 'mono'
        ? '"Courier New", monospace'
        : 'Arial, system-ui, sans-serif');

  return {
    id,
    label,
    primaryFontName: label,
    cssFamily: `"${label}", ${fallback}`,
    googleFamilySpec: `${googleName}:${wSpec}`,
    pdfFallback,
    styleClass,
    scripts: opts.scripts ?? ['latin'],
    weights,
    isVariable: false,
    hasItalic,
    everydayPrior: prior,
    preloaded: opts.preloaded,
  };
}

/**
 * 125+ Everyday Global Font Index (zero startup bloat: only core fonts are preloaded in index.html;
 * the remaining 100+ everyday, SaaS, editorial, display, monospace, and global script fonts load
 * lazily on demand when predicted by Stage-1!).
 */
export const EVERYDAY_FONT_INDEX: EverydayFontEntry[] = [
  // === 1. SYSTEM & CORE UI SANS (Preloaded / Native OS) ===
  {
    id: 'system-ui',
    label: 'System UI',
    primaryFontName: 'system-ui',
    cssFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-ui',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.95,
    preloaded: true,
  },
  {
    id: 'arial',
    label: 'Arial / Helvetica',
    primaryFontName: 'Arial',
    cssFamily: 'Arial, Helvetica, "Liberation Sans", sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-ui',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: STD_WEIGHTS,
    isVariable: false,
    hasItalic: true,
    everydayPrior: 0.92,
    preloaded: true,
  },
  makeVarSans('inter', 'Inter', 'Inter', 'sans-ui', 0.96, { hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'], preloaded: true }),
  makeVarSans('roboto', 'Roboto', 'Roboto', 'sans-ui', 0.94, { hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'], preloaded: true }),
  makeVarSans('open-sans', 'Open Sans', 'Open+Sans', 'sans-humanist', 0.91, { hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'], preloaded: true }),
  makeVarSans('noto-sans', 'Noto Sans', 'Noto+Sans', 'sans-humanist', 0.89, { hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'], preloaded: true }),
  makeVarSans('source-sans-3', 'Source Sans 3', 'Source+Sans+3', 'sans-humanist', 0.86, { hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'], preloaded: true }),
  makeStaticFont('ibm-plex-sans', 'IBM Plex Sans', 'IBM+Plex+Sans', 'sans', 'sans-ui', 0.83, { hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'], preloaded: true }),
  makeVarSans('dm-sans', 'DM Sans', 'DM+Sans', 'sans-geometric', 0.85, { hasItalic: true, preloaded: true }),
  makeVarSans('plus-jakarta', 'Plus Jakarta Sans', 'Plus+Jakarta+Sans', 'sans-geometric', 0.83, { preloaded: true }),
  makeVarSans('manrope', 'Manrope', 'Manrope', 'sans-geometric', 0.81, { scripts: ['latin', 'cyrillic', 'greek'], preloaded: true }),
  makeVarSans('nunito-sans', 'Nunito Sans', 'Nunito+Sans', 'sans-humanist', 0.81, { hasItalic: true, scripts: ['latin', 'cyrillic'], preloaded: true }),
  makeStaticFont('poppins', 'Poppins', 'Poppins', 'sans', 'sans-geometric', 0.86, { hasItalic: true, scripts: ['latin', 'devanagari'], preloaded: true }),
  makeVarSans('work-sans', 'Work Sans', 'Work+Sans', 'sans-ui', 0.79, { hasItalic: true, preloaded: true }),
  makeStaticFont('lato', 'Lato', 'Lato', 'sans', 'sans-humanist', 0.85, { weights: REG_BOLD, hasItalic: true, preloaded: true }),
  makeVarSans('montserrat', 'Montserrat', 'Montserrat', 'sans-geometric', 0.82, { scripts: ['latin', 'cyrillic'], preloaded: true }),
  {
    id: 'verdana',
    label: 'Verdana',
    primaryFontName: 'Verdana',
    cssFamily: 'Verdana, Geneva, "DejaVu Sans", sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-humanist',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: REG_BOLD,
    isVariable: false,
    hasItalic: true,
    everydayPrior: 0.72,
    preloaded: true,
  },
  {
    id: 'tahoma',
    label: 'Tahoma',
    primaryFontName: 'Tahoma',
    cssFamily: 'Tahoma, Geneva, Verdana, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-ui',
    scripts: ['latin', 'cyrillic', 'greek', 'arabic', 'thai'],
    weights: REG_BOLD,
    isVariable: false,
    hasItalic: false,
    everydayPrior: 0.7,
    preloaded: true,
  },
  {
    id: 'trebuchet-ms',
    label: 'Trebuchet MS',
    primaryFontName: 'Trebuchet MS',
    cssFamily: '"Trebuchet MS", Helvetica, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-humanist',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: REG_BOLD,
    isVariable: false,
    hasItalic: true,
    everydayPrior: 0.66,
    preloaded: true,
  },

  // === 2. EVERYDAY SAAS, MOBILE & MODERN WEB SANS (On-Demand Variable & Static) ===
  makeVarSans('geist', 'Geist', 'Geist', 'sans-ui', 0.84),
  makeVarSans('public-sans', 'Public Sans', 'Public+Sans', 'sans-ui', 0.8, { hasItalic: true }),
  makeVarSans('instrument-sans', 'Instrument Sans', 'Instrument+Sans', 'sans-ui', 0.77, { minW: 400, maxW: 700 }),
  makeVarSans('figtree', 'Figtree', 'Figtree', 'sans-geometric', 0.8, { hasItalic: true }),
  makeVarSans('outfit', 'Outfit', 'Outfit', 'sans-geometric', 0.8),
  makeVarSans('rubik', 'Rubik', 'Rubik', 'sans-geometric', 0.82, { hasItalic: true, scripts: ['latin', 'cyrillic', 'arabic'] }),
  makeVarSans('mulish', 'Mulish', 'Mulish', 'sans-humanist', 0.78, { hasItalic: true, scripts: ['latin', 'cyrillic'] }),
  makeVarSans('nunito', 'Nunito', 'Nunito', 'sans-geometric', 0.79, { hasItalic: true, scripts: ['latin', 'cyrillic'] }),
  makeVarSans('quicksand', 'Quicksand', 'Quicksand', 'sans-geometric', 0.74, { minW: 300, maxW: 700 }),
  makeVarSans('raleway', 'Raleway', 'Raleway', 'sans-geometric', 0.78, { hasItalic: true, scripts: ['latin', 'cyrillic'] }),
  makeStaticFont('barlow', 'Barlow', 'Barlow', 'sans', 'sans-ui', 0.77, { hasItalic: true }),
  makeVarSans('karla', 'Karla', 'Karla', 'sans-ui', 0.76, { hasItalic: true }),
  makeVarSans('cabin', 'Cabin', 'Cabin', 'sans-humanist', 0.73, { hasItalic: true, minW: 400, maxW: 700 }),
  makeVarSans('heebo', 'Heebo', 'Heebo', 'sans-ui', 0.74),
  makeVarSans('assistant', 'Assistant', 'Assistant', 'sans-humanist', 0.72),
  makeVarSans('exo-2', 'Exo 2', 'Exo+2', 'sans-geometric', 0.71, { hasItalic: true, scripts: ['latin', 'cyrillic'] }),
  makeStaticFont('titillium-web', 'Titillium Web', 'Titillium+Web', 'sans', 'sans-ui', 0.73, { hasItalic: true }),
  makeVarSans('urbanist', 'Urbanist', 'Urbanist', 'sans-geometric', 0.78, { hasItalic: true }),
  makeVarSans('lexend', 'Lexend', 'Lexend', 'sans-geometric', 0.76),
  makeVarSans('sora', 'Sora', 'Sora', 'sans-geometric', 0.76),
  makeVarSans('space-grotesk', 'Space Grotesk', 'Space+Grotesk', 'sans-geometric', 0.79, { minW: 300, maxW: 700 }),
  makeVarSans('onest', 'Onest', 'Onest', 'sans-ui', 0.74, { scripts: ['latin', 'cyrillic'] }),
  makeVarSans('albert-sans', 'Albert Sans', 'Albert+Sans', 'sans-geometric', 0.74, { hasItalic: true }),
  makeStaticFont('be-vietnam-pro', 'Be Vietnam Pro', 'Be+Vietnam+Pro', 'sans', 'sans-ui', 0.74, { hasItalic: true }),
  makeVarSans('red-hat-display', 'Red Hat Display', 'Red+Hat+Display', 'sans-geometric', 0.74, { hasItalic: true }),
  makeVarSans('red-hat-text', 'Red Hat Text', 'Red+Hat+Text', 'sans-ui', 0.74, { hasItalic: true, minW: 300, maxW: 700 }),
  makeVarSans('archivo', 'Archivo', 'Archivo', 'sans-ui', 0.74, { hasItalic: true }),
  makeVarSans('chivo', 'Chivo', 'Chivo', 'sans-ui', 0.71, { hasItalic: true }),
  makeVarSans('epilogue', 'Epilogue', 'Epilogue', 'sans-geometric', 0.72, { hasItalic: true }),
  makeVarSans('jost', 'Jost', 'Jost', 'sans-geometric', 0.74, { hasItalic: true, scripts: ['latin', 'cyrillic'] }),
  makeVarSans('josefin-sans', 'Josefin Sans', 'Josefin+Sans', 'sans-geometric', 0.72, { hasItalic: true, minW: 300, maxW: 700 }),
  makeVarSans('overpass', 'Overpass', 'Overpass', 'sans-humanist', 0.71, { hasItalic: true, scripts: ['latin', 'cyrillic'] }),
  makeVarSans('sen', 'Sen', 'Sen', 'sans-geometric', 0.7, { minW: 400, maxW: 800 }),
  makeVarSans('commissioner', 'Commissioner', 'Commissioner', 'sans-humanist', 0.71, { scripts: ['latin', 'cyrillic', 'greek'] }),
  makeVarSans('signika', 'Signika', 'Signika', 'sans-humanist', 0.7, { minW: 300, maxW: 700 }),
  makeVarSans('catamaran', 'Catamaran', 'Catamaran', 'sans-humanist', 0.72, { scripts: ['latin', 'tamil'] }),
  makeVarSans('asap', 'Asap', 'Asap', 'sans-humanist', 0.7, { hasItalic: true }),
  makeVarSans('maven-pro', 'Maven Pro', 'Maven+Pro', 'sans-geometric', 0.69, { minW: 400, maxW: 800 }),
  makeVarSans('dosis', 'Dosis', 'Dosis', 'sans-geometric', 0.69),
  makeVarSans('cairo-latin', 'Cairo', 'Cairo', 'sans-ui', 0.8, { scripts: ['latin', 'arabic'] }),
  makeStaticFont('kanit', 'Kanit', 'Kanit', 'sans', 'sans-geometric', 0.74, { hasItalic: true, scripts: ['latin', 'thai'] }),
  makeStaticFont('ubuntu', 'Ubuntu', 'Ubuntu', 'sans', 'sans-humanist', 0.8, { weights: [400, 500, 700], hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'] }),
  makeStaticFont('fira-sans', 'Fira Sans', 'Fira+Sans', 'sans', 'sans-humanist', 0.81, { hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'] }),
  makeStaticFont('pt-sans', 'PT Sans', 'PT+Sans', 'sans', 'sans-humanist', 0.8, { weights: REG_BOLD, hasItalic: true, scripts: ['latin', 'cyrillic'] }),
  makeStaticFont('oxygen', 'Oxygen', 'Oxygen', 'sans', 'sans-ui', 0.72, { weights: [300, 400, 700] }),
  makeStaticFont('varela-round', 'Varela Round', 'Varela+Round', 'sans', 'sans-geometric', 0.7, { weights: [400] }),
  makeStaticFont('questrial', 'Questrial', 'Questrial', 'sans', 'sans-geometric', 0.69, { weights: [400] }),
  makeVarSans('bricolage-grotesque', 'Bricolage Grotesque', 'Bricolage+Grotesque', 'sans-geometric', 0.72, { preloaded: true }),
  makeVarSans('schibsted-grotesk', 'Schibsted Grotesk', 'Schibsted+Grotesk', 'sans-ui', 0.72, { hasItalic: true, minW: 400, maxW: 800 }),
  makeVarSans('hanken-grotesk', 'Hanken Grotesk', 'Hanken+Grotesk', 'sans-ui', 0.73, { hasItalic: true }),
  makeVarSans('syne', 'Syne', 'Syne', 'sans-geometric', 0.66, { minW: 400, maxW: 800 }),

  // === 3. CONDENSED, NARROW & DISPLAY SANS ===
  makeVarSans('oswald', 'Oswald Condensed', 'Oswald', 'sans-condensed', 0.56, { minW: 400, maxW: 700, scripts: ['latin', 'cyrillic'], preloaded: true }),
  makeVarSans('roboto-condensed', 'Roboto Condensed', 'Roboto+Condensed', 'sans-condensed', 0.74, { hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'] }),
  makeStaticFont('barlow-condensed', 'Barlow Condensed', 'Barlow+Condensed', 'sans', 'sans-condensed', 0.68, { hasItalic: true }),
  makeVarSans('archivo-narrow', 'Archivo Narrow', 'Archivo+Narrow', 'sans-condensed', 0.64, { hasItalic: true, minW: 400, maxW: 700 }),
  makeStaticFont('bebas-neue', 'Bebas Neue', 'Bebas+Neue', 'sans', 'sans-condensed', 0.62, { weights: [400] }),
  makeStaticFont('anton', 'Anton', 'Anton', 'sans', 'sans-condensed', 0.58, { weights: [400] }),
  makeStaticFont('pt-sans-narrow', 'PT Sans Narrow', 'PT+Sans+Narrow', 'sans', 'sans-condensed', 0.64, { weights: REG_BOLD, scripts: ['latin', 'cyrillic'] }),
  makeVarSans('saira-condensed', 'Saira Condensed', 'Saira+Condensed', 'sans-condensed', 0.6, { minW: 400, maxW: 700 }),
  makeStaticFont('fjalla-one', 'Fjalla One', 'Fjalla+One', 'sans', 'sans-condensed', 0.58, { weights: [400] }),
  makeVarSans('yanone-kaffeesatz', 'Yanone Kaffeesatz', 'Yanone+Kaffeesatz', 'sans-condensed', 0.56, { minW: 400, maxW: 700, scripts: ['latin', 'cyrillic'] }),
  makeVarSans('teko', 'Teko', 'Teko', 'sans-condensed', 0.62, { minW: 400, maxW: 700, scripts: ['latin', 'devanagari'] }),
  makeStaticFont('pathway-gothic-one', 'Pathway Gothic One', 'Pathway+Gothic+One', 'sans', 'sans-condensed', 0.55, { weights: [400] }),
  makeStaticFont('abel', 'Abel', 'Abel', 'sans', 'sans-condensed', 0.6, { weights: [400] }),
  {
    id: 'impact',
    label: 'Impact / Arial Black',
    primaryFontName: 'Impact',
    cssFamily: 'Impact, "Arial Black", "Helvetica Neue", sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-condensed',
    scripts: ['latin'],
    weights: [700],
    isVariable: false,
    hasItalic: false,
    everydayPrior: 0.52,
    preloaded: true,
  },

  // === 4. EDITORIAL, ACADEMIC, LEGAL & SLAB SERIF ===
  {
    id: 'georgia',
    label: 'Georgia',
    primaryFontName: 'Georgia',
    cssFamily: 'Georgia, "Liberation Serif", serif',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: REG_BOLD,
    isVariable: false,
    hasItalic: true,
    everydayPrior: 0.78,
    preloaded: true,
  },
  {
    id: 'times',
    label: 'Times New Roman',
    primaryFontName: 'Times New Roman',
    cssFamily: '"Times New Roman", Times, "Liberation Serif", serif',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: REG_BOLD,
    isVariable: false,
    hasItalic: true,
    everydayPrior: 0.82,
    preloaded: true,
  },
  makeStaticFont('merriweather', 'Merriweather', 'Merriweather', 'serif', 'serif', 0.72, { weights: REG_BOLD, hasItalic: true, scripts: ['latin', 'cyrillic'], preloaded: true }),
  {
    id: 'playfair',
    label: 'Playfair Display',
    primaryFontName: 'Playfair Display',
    cssFamily: '"Playfair Display", Georgia, serif',
    googleFamilySpec: 'Playfair+Display:ital,wght@0,400..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic'],
    weights: [400, 600, 700, 800],
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.6,
    preloaded: true,
  },
  {
    id: 'lora',
    label: 'Lora',
    primaryFontName: 'Lora',
    cssFamily: '"Lora", Georgia, serif',
    googleFamilySpec: 'Lora:ital,wght@0,400..700;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.7,
    preloaded: true,
  },
  {
    id: 'noto-serif',
    label: 'Noto Serif',
    primaryFontName: 'Noto Serif',
    cssFamily: '"Noto Serif", Georgia, serif',
    googleFamilySpec: 'Noto+Serif:ital,wght@0,300..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: VAR_WEIGHTS,
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.74,
  },
  {
    id: 'source-serif-4',
    label: 'Source Serif 4',
    primaryFontName: 'Source Serif 4',
    cssFamily: '"Source Serif 4", Georgia, serif',
    googleFamilySpec: 'Source+Serif+4:ital,wght@0,300..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: VAR_WEIGHTS,
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.74,
  },
  makeStaticFont('ibm-plex-serif', 'IBM Plex Serif', 'IBM+Plex+Serif', 'serif', 'serif', 0.7, { hasItalic: true }),
  makeStaticFont('pt-serif', 'PT Serif', 'PT+Serif', 'serif', 'serif', 0.74, { weights: REG_BOLD, hasItalic: true, scripts: ['latin', 'cyrillic'] }),
  makeStaticFont('libre-baskerville', 'Libre Baskerville', 'Libre+Baskerville', 'serif', 'serif', 0.71, { weights: REG_BOLD, hasItalic: true }),
  {
    id: 'crimson-pro',
    label: 'Crimson Pro',
    primaryFontName: 'Crimson Pro',
    cssFamily: '"Crimson Pro", Georgia, serif',
    googleFamilySpec: 'Crimson+Pro:ital,wght@0,300..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin'],
    weights: VAR_WEIGHTS,
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.68,
  },
  {
    id: 'eb-garamond',
    label: 'EB Garamond',
    primaryFontName: 'EB Garamond',
    cssFamily: '"EB Garamond", Georgia, serif',
    googleFamilySpec: 'EB+Garamond:ital,wght@0,400..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: [400, 500, 600, 700, 800],
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.7,
  },
  makeStaticFont('spectral', 'Spectral', 'Spectral', 'serif', 'serif', 0.66, { hasItalic: true, scripts: ['latin', 'cyrillic'] }),
  {
    id: 'bitter',
    label: 'Bitter',
    primaryFontName: 'Bitter',
    cssFamily: '"Bitter", Georgia, serif',
    googleFamilySpec: 'Bitter:ital,wght@0,300..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic'],
    weights: VAR_WEIGHTS,
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.68,
  },
  makeStaticFont('arvo', 'Arvo', 'Arvo', 'serif', 'serif', 0.66, { weights: REG_BOLD, hasItalic: true }),
  {
    id: 'roboto-slab',
    label: 'Roboto Slab',
    primaryFontName: 'Roboto Slab',
    cssFamily: '"Roboto Slab", Georgia, serif',
    googleFamilySpec: 'Roboto+Slab:wght@300..800',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: VAR_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.73,
  },
  makeStaticFont('zilla-slab', 'Zilla Slab', 'Zilla+Slab', 'serif', 'serif', 0.65, { hasItalic: true }),
  {
    id: 'domine',
    label: 'Domine',
    primaryFontName: 'Domine',
    cssFamily: '"Domine", Georgia, serif',
    googleFamilySpec: 'Domine:wght@400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.64,
  },
  {
    id: 'newsreader',
    label: 'Newsreader',
    primaryFontName: 'Newsreader',
    cssFamily: '"Newsreader", Georgia, serif',
    googleFamilySpec: 'Newsreader:ital,wght@0,300..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin'],
    weights: VAR_WEIGHTS,
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.67,
  },
  {
    id: 'fraunces',
    label: 'Fraunces',
    primaryFontName: 'Fraunces',
    cssFamily: '"Fraunces", Georgia, serif',
    googleFamilySpec: 'Fraunces:ital,wght@0,400..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin'],
    weights: [400, 500, 600, 700, 800],
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.62,
  },
  {
    id: 'cormorant-garamond',
    label: 'Cormorant Garamond',
    primaryFontName: 'Cormorant Garamond',
    cssFamily: '"Cormorant Garamond", Georgia, serif',
    googleFamilySpec: 'Cormorant+Garamond:ital,wght@0,400..700;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.64,
  },
  {
    id: 'vollkorn',
    label: 'Vollkorn',
    primaryFontName: 'Vollkorn',
    cssFamily: '"Vollkorn", Georgia, serif',
    googleFamilySpec: 'Vollkorn:ital,wght@0,400..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: [400, 500, 600, 700, 800],
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.63,
  },
  {
    id: 'literata',
    label: 'Literata',
    primaryFontName: 'Literata',
    cssFamily: '"Literata", Georgia, serif',
    googleFamilySpec: 'Literata:ital,wght@0,400..800;1,400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: [400, 500, 600, 700, 800],
    isVariable: true,
    hasItalic: true,
    everydayPrior: 0.65,
  },

  // === 5. DEVELOPER, TERMINAL & RECEIPT MONOSPACE ===
  {
    id: 'consolas',
    label: 'Consolas / Terminal',
    primaryFontName: 'Consolas',
    cssFamily: 'Consolas, "Cascadia Mono", "DejaVu Sans Mono", "Liberation Mono", "Roboto Mono", monospace',
    pdfFallback: 'mono',
    styleClass: 'mono-terminal',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: REG_BOLD,
    isVariable: false,
    hasItalic: true,
    everydayPrior: 0.92,
    preloaded: true,
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    primaryFontName: 'JetBrains Mono',
    cssFamily: '"JetBrains Mono", "Courier New", monospace',
    googleFamilySpec: 'JetBrains+Mono:wght@300..800',
    pdfFallback: 'mono',
    styleClass: 'mono-code',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: VAR_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.9,
    preloaded: true,
  },
  {
    id: 'fira-code',
    label: 'Fira Code',
    primaryFontName: 'Fira Code',
    cssFamily: '"Fira Code", "Courier New", monospace',
    googleFamilySpec: 'Fira+Code:wght@400..700',
    pdfFallback: 'mono',
    styleClass: 'mono-code',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.86,
    preloaded: true,
  },
  {
    id: 'source-code-pro',
    label: 'Source Code Pro',
    primaryFontName: 'Source Code Pro',
    cssFamily: '"Source Code Pro", "Courier New", monospace',
    googleFamilySpec: 'Source+Code+Pro:wght@400..700',
    pdfFallback: 'mono',
    styleClass: 'mono-code',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.85,
    preloaded: true,
  },
  {
    id: 'roboto-mono',
    label: 'Roboto Mono',
    primaryFontName: 'Roboto Mono',
    cssFamily: '"Roboto Mono", "Courier New", monospace',
    googleFamilySpec: 'Roboto+Mono:wght@300..700',
    pdfFallback: 'mono',
    styleClass: 'mono-code',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: [300, 400, 500, 600, 700],
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.88,
    preloaded: true,
  },
  makeStaticFont('ibm-plex-mono', 'IBM Plex Mono', 'IBM+Plex+Mono', 'mono', 'mono-code', 0.82, { hasItalic: true, scripts: ['latin', 'cyrillic'], preloaded: true }),
  {
    id: 'lucida-console',
    label: 'Lucida Console',
    primaryFontName: 'Lucida Console',
    cssFamily: '"Lucida Console", "DejaVu Sans Mono", "Courier New", monospace',
    pdfFallback: 'mono',
    styleClass: 'mono-terminal',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: REG_BOLD,
    isVariable: false,
    hasItalic: false,
    everydayPrior: 0.72,
    preloaded: true,
  },
  {
    id: 'courier',
    label: 'Courier New',
    primaryFontName: 'Courier New',
    cssFamily: '"Courier New", Courier, "Liberation Mono", monospace',
    pdfFallback: 'mono',
    styleClass: 'mono-terminal',
    scripts: ['latin', 'cyrillic', 'greek'],
    weights: REG_BOLD,
    isVariable: false,
    hasItalic: false,
    everydayPrior: 0.78,
    preloaded: true,
  },
  {
    id: 'inconsolata',
    label: 'Inconsolata',
    primaryFontName: 'Inconsolata',
    cssFamily: '"Inconsolata", "Courier New", monospace',
    googleFamilySpec: 'Inconsolata:wght@300..800',
    pdfFallback: 'mono',
    styleClass: 'mono-code',
    scripts: ['latin'],
    weights: VAR_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.78,
  },
  makeStaticFont('space-mono', 'Space Mono', 'Space+Mono', 'mono', 'mono-code', 0.74, { weights: REG_BOLD, hasItalic: true }),
  makeStaticFont('ubuntu-mono', 'Ubuntu Mono', 'Ubuntu+Mono', 'mono', 'mono-terminal', 0.78, { weights: REG_BOLD, hasItalic: true, scripts: ['latin', 'cyrillic', 'greek'] }),
  makeStaticFont('pt-mono', 'PT Mono', 'PT+Mono', 'mono', 'mono-terminal', 0.72, { weights: [400], scripts: ['latin', 'cyrillic'] }),
  {
    id: 'red-hat-mono',
    label: 'Red Hat Mono',
    primaryFontName: 'Red Hat Mono',
    cssFamily: '"Red Hat Mono", "Courier New", monospace',
    googleFamilySpec: 'Red+Hat+Mono:wght@400..700',
    pdfFallback: 'mono',
    styleClass: 'mono-code',
    scripts: ['latin'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.72,
  },
  {
    id: 'azeret-mono',
    label: 'Azeret Mono',
    primaryFontName: 'Azeret Mono',
    cssFamily: '"Azeret Mono", "Courier New", monospace',
    googleFamilySpec: 'Azeret+Mono:wght@400..700',
    pdfFallback: 'mono',
    styleClass: 'mono-code',
    scripts: ['latin'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.68,
  },
  {
    id: 'geist-mono',
    label: 'Geist Mono',
    primaryFontName: 'Geist Mono',
    cssFamily: '"Geist Mono", "Courier New", monospace',
    googleFamilySpec: 'Geist+Mono:wght@300..800',
    pdfFallback: 'mono',
    styleClass: 'mono-code',
    scripts: ['latin'],
    weights: VAR_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.8,
  },

  // === 6. DEVANAGARI / HINDI / MARATHI / NEPALI ===
  makeVarSans('noto-sans-devanagari', 'Noto Sans Devanagari', 'Noto+Sans+Devanagari', 'sans-ui', 0.96, {
    scripts: ['devanagari'],
  }),
  {
    id: 'noto-serif-devanagari',
    label: 'Noto Serif Devanagari',
    primaryFontName: 'Noto Serif Devanagari',
    cssFamily: '"Noto Serif Devanagari", "Noto Sans Devanagari", serif',
    googleFamilySpec: 'Noto+Serif+Devanagari:wght@400..800',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['devanagari'],
    weights: [400, 500, 600, 700, 800],
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.84,
  },
  makeStaticFont('hind', 'Hind', 'Hind', 'sans', 'sans-ui', 0.92, {
    weights: [300, 400, 500, 600, 700],
    scripts: ['devanagari', 'latin'],
  }),
  makeStaticFont('mukta', 'Mukta', 'Mukta', 'sans', 'sans-humanist', 0.9, {
    weights: [300, 400, 500, 600, 700, 800],
    scripts: ['devanagari', 'latin'],
  }),
  makeVarSans('baloo-2', 'Baloo 2', 'Baloo+2', 'sans-geometric', 0.82, {
    minW: 400,
    maxW: 800,
    scripts: ['devanagari', 'latin'],
  }),
  makeStaticFont('tiro-devanagari-hindi', 'Tiro Devanagari Hindi', 'Tiro+Devanagari+Hindi', 'serif', 'serif', 0.8, {
    weights: [400],
    hasItalic: false,
    scripts: ['devanagari'],
  }),
  makeStaticFont('yantramanav', 'Yantramanav', 'Yantramanav', 'sans', 'sans-ui', 0.78, {
    weights: [400, 500, 700],
    scripts: ['devanagari', 'latin'],
  }),
  makeStaticFont('kalam', 'Kalam', 'Kalam', 'sans', 'sans-humanist', 0.68, {
    weights: [400, 700],
    scripts: ['devanagari', 'latin'],
  }),
  makeStaticFont('martel', 'Martel', 'Martel', 'serif', 'serif', 0.76, {
    weights: [400, 600, 700],
    scripts: ['devanagari', 'latin'],
  }),

  // === 7. ARABIC / URDU / PERSIAN (RTL) ===
  makeVarSans('noto-sans-arabic', 'Noto Sans Arabic', 'Noto+Sans+Arabic', 'sans-ui', 0.96, {
    scripts: ['arabic'],
  }),
  {
    id: 'noto-naskh-arabic',
    label: 'Noto Naskh Arabic',
    primaryFontName: 'Noto Naskh Arabic',
    cssFamily: '"Noto Naskh Arabic", "Noto Sans Arabic", serif',
    googleFamilySpec: 'Noto+Naskh+Arabic:wght@400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['arabic'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.88,
  },
  makeStaticFont('tajawal', 'Tajawal', 'Tajawal', 'sans', 'sans-ui', 0.9, {
    weights: [400, 500, 700],
    scripts: ['arabic'],
  }),
  makeStaticFont('ibm-plex-sans-arabic', 'IBM Plex Sans Arabic', 'IBM+Plex+Sans+Arabic', 'sans', 'sans-ui', 0.9, {
    weights: [400, 500, 600, 700],
    scripts: ['arabic'],
  }),
  makeStaticFont('almarai', 'Almarai', 'Almarai', 'sans', 'sans-ui', 0.84, {
    weights: [400, 700],
    scripts: ['arabic'],
  }),
  makeVarSans('readex-pro', 'Readex Pro', 'Readex+Pro', 'sans-geometric', 0.84, {
    minW: 300,
    maxW: 700,
    scripts: ['arabic', 'latin'],
  }),
  {
    id: 'amiri',
    label: 'Amiri',
    primaryFontName: 'Amiri',
    cssFamily: '"Amiri", "Noto Naskh Arabic", serif',
    googleFamilySpec: 'Amiri:wght@400;700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['arabic'],
    weights: REG_BOLD,
    isVariable: false,
    hasItalic: false,
    everydayPrior: 0.82,
  },

  // === 8. CJK (CHINESE, JAPANESE, KOREAN) ===
  makeVarSans('noto-sans-sc', 'Noto Sans SC', 'Noto+Sans+SC', 'sans-ui', 0.95, {
    scripts: ['cjk'],
  }),
  {
    id: 'noto-serif-sc',
    label: 'Noto Serif SC',
    primaryFontName: 'Noto Serif SC',
    cssFamily: '"Noto Serif SC", "Noto Sans SC", serif',
    googleFamilySpec: 'Noto+Serif+SC:wght@400..800',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['cjk'],
    weights: [400, 500, 600, 700],
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.84,
  },
  makeVarSans('noto-sans-jp', 'Noto Sans JP', 'Noto+Sans+JP', 'sans-ui', 0.94, {
    scripts: ['cjk'],
  }),
  makeStaticFont('m-plus-1p', 'M PLUS 1p', 'M+PLUS+1p', 'sans', 'sans-geometric', 0.82, {
    weights: [400, 500, 700],
    scripts: ['cjk'],
  }),
  makeVarSans('noto-sans-kr', 'Noto Sans KR', 'Noto+Sans+KR', 'sans-ui', 0.93, {
    scripts: ['cjk'],
  }),
  makeStaticFont('ibm-plex-sans-kr', 'IBM Plex Sans KR', 'IBM+Plex+Sans+KR', 'sans', 'sans-ui', 0.82, {
    weights: [400, 500, 600, 700],
    scripts: ['cjk'],
  }),

  // === 9. TAMIL, TELUGU, BENGALI, THAI ===
  makeVarSans('noto-sans-tamil', 'Noto Sans Tamil', 'Noto+Sans+Tamil', 'sans-ui', 0.96, {
    scripts: ['tamil'],
  }),
  {
    id: 'noto-serif-tamil',
    label: 'Noto Serif Tamil',
    primaryFontName: 'Noto Serif Tamil',
    cssFamily: '"Noto Serif Tamil", "Noto Sans Tamil", serif',
    googleFamilySpec: 'Noto+Serif+Tamil:wght@400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['tamil'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.82,
  },
  makeVarSans('noto-sans-telugu', 'Noto Sans Telugu', 'Noto+Sans+Telugu', 'sans-ui', 0.96, {
    scripts: ['telugu'],
  }),
  {
    id: 'noto-serif-telugu',
    label: 'Noto Serif Telugu',
    primaryFontName: 'Noto Serif Telugu',
    cssFamily: '"Noto Serif Telugu", "Noto Sans Telugu", serif',
    googleFamilySpec: 'Noto+Serif+Telugu:wght@400..700',
    pdfFallback: 'serif',
    styleClass: 'serif',
    scripts: ['telugu'],
    weights: STD_WEIGHTS,
    isVariable: true,
    hasItalic: false,
    everydayPrior: 0.82,
  },
  makeVarSans('noto-sans-bengali', 'Noto Sans Bengali', 'Noto+Sans+Bengali', 'sans-ui', 0.96, {
    scripts: ['bengali'],
  }),
  makeStaticFont('hind-siliguri', 'Hind Siliguri', 'Hind+Siliguri', 'sans', 'sans-ui', 0.9, {
    weights: [400, 500, 600, 700],
    scripts: ['bengali', 'latin'],
  }),
  makeVarSans('noto-sans-thai', 'Noto Sans Thai', 'Noto+Sans+Thai', 'sans-ui', 0.96, {
    scripts: ['thai'],
  }),
  makeStaticFont('sarabun', 'Sarabun', 'Sarabun', 'sans', 'sans-humanist', 0.9, {
    weights: [400, 500, 600, 700],
    scripts: ['thai', 'latin'],
  }),
  makeStaticFont('prompt', 'Prompt', 'Prompt', 'sans', 'sans-geometric', 0.86, {
    weights: [400, 500, 600, 700],
    scripts: ['thai', 'latin'],
  }),
];

/**
 * Builds a single deduplicated Google Fonts CSS2 stylesheet URL for the given candidate entries.
 * Returns null if all entries are already system/preloaded or have no remote Google Fonts spec.
 */
export function buildGoogleFontsCss2Url(
  entries: ReadonlyArray<Pick<EverydayFontEntry, 'id' | 'googleFamilySpec' | 'preloaded' | 'isSystemInstalled'>>,
  alreadyRequestedIds?: ReadonlySet<string>
): string | null {
  const specs: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry.googleFamilySpec || entry.preloaded || entry.isSystemInstalled) continue;
    if (alreadyRequestedIds?.has(entry.id)) continue;
    if (seen.has(entry.googleFamilySpec)) continue;
    seen.add(entry.googleFamilySpec);
    specs.push(`family=${entry.googleFamilySpec}`);
  }
  if (specs.length === 0) return null;
  return `https://fonts.googleapis.com/css2?${specs.join('&')}&display=swap`;
}

const injectedFontIds = new Set<string>();
const loadedScriptGlyphKeys = new Set<string>();

/**
 * Lazily injects a single batched Google Fonts CSS2 `<link>` for ONLY the top predicted candidate
 * fonts not yet loaded, then awaits `document.fonts.load(...)` with the actual text characters
 * (so Unicode-range subsets like Devanagari/Arabic/CJK download cleanly) capped by `timeoutMs`.
 * Never blocks offline users!
 */
export async function ensureFontsLoadedOnDemand(
  entries: ReadonlyArray<EverydayFontEntry>,
  sampleText: string,
  timeoutMs = 1500
): Promise<number> {
  if (typeof document === 'undefined' || !('fonts' in document)) return 0;

  const toInject = entries.filter(
    (e) => e.googleFamilySpec && !e.preloaded && !e.isSystemInstalled && !injectedFontIds.has(e.id)
  );
  const url = buildGoogleFontsCss2Url(toInject, injectedFontIds);

  if (url && document.head) {
    for (const e of toInject) {
      injectedFontIds.add(e.id);
    }
    await new Promise<void>((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url;
      link.dataset.foliopdfOnDemandFont = '1';
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      link.onload = done;
      link.onerror = done;
      document.head.appendChild(link);
      setTimeout(done, Math.min(900, timeoutMs));
    });
  }

  const probeChars = sampleText.trim().slice(0, 24) || 'Ag';
  const script = detectTextScript(probeChars);
  const loadPromises: Promise<FontFace[]>[] = [];

  for (const entry of entries) {
    if (entry.isSystemInstalled) continue;
    const key = `${entry.id}:${script}`;
    if (loadedScriptGlyphKeys.has(key)) continue;
    loadedScriptGlyphKeys.add(key);

    const familyQuote = `"${entry.primaryFontName}"`;
    loadPromises.push(document.fonts.load(`400 24px ${familyQuote}`, probeChars).catch(() => []));
    if (entry.weights.some((w) => w >= 600)) {
      loadPromises.push(document.fonts.load(`700 24px ${familyQuote}`, probeChars).catch(() => []));
    }
  }

  if (loadPromises.length === 0) return 0;

  let loadedCount = 0;
  await Promise.race([
    Promise.all(
      loadPromises.map((p) =>
        p.then((faces) => {
          loadedCount += faces.length;
        })
      )
    ),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);

  return loadedCount;
}
