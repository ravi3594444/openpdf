export interface SystemFontSpec {
  id: string;
  label: string;
  /** Exact primary OS family name to probe via Canvas width-fingerprinting */
  probeFamily: string;
  cssFamily: string;
  pdfFallback: 'sans' | 'serif' | 'mono';
  styleClass: 'sans-ui' | 'sans-humanist' | 'sans-geometric' | 'sans-condensed' | 'serif' | 'mono-code' | 'mono-terminal';
  weights: number[];
  isVariable: boolean;
  hasItalic: boolean;
}

/**
 * Curated list of everyday desktop OS fonts across Windows 10/11, macOS, and Linux.
 * Only fonts confirmed ACTUALLY installed on the user's machine enter the active matcher
 * catalog (zero wasted renders on unavailable OS fonts, zero permissions required!).
 */
export const OS_SYSTEM_FONT_CANDIDATES: SystemFontSpec[] = [
  // Windows 11 / 10 native UI & Office
  {
    id: 'os-segoe-ui-var',
    label: 'Segoe UI Variable',
    probeFamily: 'Segoe UI Variable',
    cssFamily: '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-humanist',
    weights: [400, 500, 600, 700],
    isVariable: true,
    hasItalic: true,
  },
  {
    id: 'os-segoe-ui',
    label: 'Segoe UI',
    probeFamily: 'Segoe UI',
    cssFamily: '"Segoe UI", system-ui, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-humanist',
    weights: [400, 600, 700],
    isVariable: false,
    hasItalic: true,
  },
  {
    id: 'os-aptos',
    label: 'Aptos',
    probeFamily: 'Aptos',
    cssFamily: '"Aptos", "Calibri", sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-ui',
    weights: [400, 600, 700],
    isVariable: false,
    hasItalic: true,
  },
  {
    id: 'os-calibri',
    label: 'Calibri',
    probeFamily: 'Calibri',
    cssFamily: '"Calibri", "Carlito", sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-humanist',
    weights: [400, 700],
    isVariable: false,
    hasItalic: true,
  },
  {
    id: 'os-tahoma',
    label: 'Tahoma',
    probeFamily: 'Tahoma',
    cssFamily: 'Tahoma, Geneva, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-humanist',
    weights: [400, 700],
    isVariable: false,
    hasItalic: false,
  },
  {
    id: 'os-trebuchet',
    label: 'Trebuchet MS',
    probeFamily: 'Trebuchet MS',
    cssFamily: '"Trebuchet MS", sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-humanist',
    weights: [400, 700],
    isVariable: false,
    hasItalic: true,
  },
  {
    id: 'os-cascadia-mono',
    label: 'Cascadia Mono',
    probeFamily: 'Cascadia Mono',
    cssFamily: '"Cascadia Mono", "Cascadia Code", Consolas, monospace',
    pdfFallback: 'mono',
    styleClass: 'mono-code',
    weights: [400, 600, 700],
    isVariable: true,
    hasItalic: true,
  },
  // macOS / iOS native UI & Code
  {
    id: 'os-sf-pro-text',
    label: 'SF Pro Text',
    probeFamily: 'SF Pro Text',
    cssFamily: '"SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-ui',
    weights: [400, 500, 600, 700],
    isVariable: true,
    hasItalic: true,
  },
  {
    id: 'os-sf-pro-display',
    label: 'SF Pro Display',
    probeFamily: 'SF Pro Display',
    cssFamily: '"SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-ui',
    weights: [400, 500, 600, 700],
    isVariable: true,
    hasItalic: true,
  },
  {
    id: 'os-helvetica-neue',
    label: 'Helvetica Neue',
    probeFamily: 'Helvetica Neue',
    cssFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-ui',
    weights: [400, 500, 600, 700],
    isVariable: false,
    hasItalic: true,
  },
  {
    id: 'os-avenir-next',
    label: 'Avenir Next',
    probeFamily: 'Avenir Next',
    cssFamily: '"Avenir Next", Avenir, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-geometric',
    weights: [400, 500, 600, 700],
    isVariable: false,
    hasItalic: true,
  },
  {
    id: 'os-menlo',
    label: 'Menlo',
    probeFamily: 'Menlo',
    cssFamily: 'Menlo, Monaco, monospace',
    pdfFallback: 'mono',
    styleClass: 'mono-terminal',
    weights: [400, 700],
    isVariable: false,
    hasItalic: true,
  },
  // Linux / Android native UI
  {
    id: 'os-ubuntu',
    label: 'Ubuntu',
    probeFamily: 'Ubuntu',
    cssFamily: 'Ubuntu, sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-humanist',
    weights: [400, 500, 700],
    isVariable: false,
    hasItalic: true,
  },
  {
    id: 'os-dejavu-sans',
    label: 'DejaVu Sans',
    probeFamily: 'DejaVu Sans',
    cssFamily: '"DejaVu Sans", sans-serif',
    pdfFallback: 'sans',
    styleClass: 'sans-humanist',
    weights: [400, 700],
    isVariable: false,
    hasItalic: true,
  },
];

let cachedInstalledOsFonts: SystemFontSpec[] | null = null;
let unlockedLocalFontEntries: SystemFontSpec[] = [];

const PROBE_STRING = 'mmmmmmmmmmlli10OQ@W#%&gjpq';
const PROBE_BASES = ['monospace', 'sans-serif', 'serif'] as const;

/**
 * Pure zero-permission Canvas width-fingerprinting detector:
 * Measures whether `probeFamily` renders with genuinely different glyph advance widths than
 * the browser's 3 generic fallback families, confirming it is truly installed locally.
 */
export function detectInstalledOsFonts(): SystemFontSpec[] {
  if (cachedInstalledOsFonts !== null) return cachedInstalledOsFonts;
  if (typeof document === 'undefined') return [];

  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    cachedInstalledOsFonts = [];
    return [];
  }

  const baseWidths = new Map<string, number>();
  for (const base of PROBE_BASES) {
    ctx.font = `72px ${base}`;
    baseWidths.set(base, ctx.measureText(PROBE_STRING).width);
  }

  const installed: SystemFontSpec[] = [];
  for (const spec of OS_SYSTEM_FONT_CANDIDATES) {
    let matched = false;
    for (const base of PROBE_BASES) {
      ctx.font = `72px "${spec.probeFamily}", ${base}`;
      const w = ctx.measureText(PROBE_STRING).width;
      if (Math.abs(w - (baseWidths.get(base) ?? 0)) > 0.4) {
        matched = true;
        break;
      }
    }
    if (matched) {
      installed.push(spec);
    }
  }

  canvas.width = 0;
  canvas.height = 0;
  cachedInstalledOsFonts = installed;
  return installed;
}

export function isLocalFontAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts === 'function'
  );
}

export function getUnlockedDesktopFonts(): SystemFontSpec[] {
  return unlockedLocalFontEntries;
}

interface LocalFontDataLike {
  family: string;
  fullName?: string;
  style?: string;
}

/**
 * Classifies a local desktop font family name into a clean fallback & typographic class.
 */
export function classifyLocalFontName(familyName: string): {
  pdfFallback: 'sans' | 'serif' | 'mono';
  styleClass: SystemFontSpec['styleClass'];
} {
  const lower = familyName.toLowerCase();
  if (
    /mono|code|console|consolas|courier|menlo|monaco|hack|inconsolata|iosevka|meslo|terminal|fixedsys/.test(
      lower
    )
  ) {
    return {
      pdfFallback: 'mono',
      styleClass: /console|terminal|courier|menlo|monaco/.test(lower) ? 'mono-terminal' : 'mono-code',
    };
  }
  if (/serif|times|georgia|garamond|cambria|palatino|baskerville|book|bodoni|didot|merriweather|lora/.test(lower)) {
    return { pdfFallback: 'serif', styleClass: 'serif' };
  }
  if (/condensed|narrow|compact|oswald/.test(lower)) {
    return { pdfFallback: 'sans', styleClass: 'sans-condensed' };
  }
  if (/avenir|futura|gotham|montserrat|poppins|proxima|circular|geometric|product sans|google sans/.test(lower)) {
    return { pdfFallback: 'sans', styleClass: 'sans-geometric' };
  }
  if (/segoe|calibri|tahoma|verdana|open sans|lato|ubuntu|source sans|trebuchet|frutiger|myriad/.test(lower)) {
    return { pdfFallback: 'sans', styleClass: 'sans-humanist' };
  }
  return { pdfFallback: 'sans', styleClass: 'sans-ui' };
}

/**
 * Optional 1-click Figma-style Chrome/Edge Local Font Access API (`window.queryLocalFonts`).
 * Unlocks up to 60 high-value desktop UI/document/code fonts installed on the user's machine
 * (e.g., SF Pro, Segoe UI, Proxima Nova, Google Sans, Fira Code, corporate fonts) 100% locally.
 */
export async function requestBrowserLocalFonts(): Promise<{
  count: number;
  families: string[];
}> {
  if (!isLocalFontAccessSupported()) {
    return { count: 0, families: [] };
  }

  const queryFn = (window as unknown as {
    queryLocalFonts: () => Promise<LocalFontDataLike[]>;
  }).queryLocalFonts;

  const rawFonts = await queryFn();
  const byFamily = new Map<string, { hasBold: boolean; hasMedium: boolean; hasItalic: boolean; isVariable: boolean }>();

  for (const f of rawFonts) {
    const fam = (f.family || '').trim();
    if (!fam || fam.startsWith('.') || fam.startsWith('@')) continue;
    // Skip symbol/emoji/dingbat/math-only fonts that aren't text UI fonts
    if (/emoji|symbol|wingding|webding|marlett|holomdl|mdl2|fluent icons|math/i.test(fam)) continue;

    const style = (f.style || '').toLowerCase();
    const rec = byFamily.get(fam) ?? { hasBold: false, hasMedium: false, hasItalic: false, isVariable: false };
    if (/bold|black|heavy|semibold|demi/.test(style)) rec.hasBold = true;
    if (/medium|semibold|demi/.test(style)) rec.hasMedium = true;
    if (/italic|oblique/.test(style)) rec.hasItalic = true;
    if (/variable/i.test(fam) || /variable/i.test(f.fullName || '')) rec.isVariable = true;
    byFamily.set(fam, rec);
  }

  // Prioritize everyday high-signal UI/app/office/code fonts first, then fill up to 48 families
  const priorityPattern =
    /^(segoe|sf pro|san francisco|helvetica|arial|calibri|aptos|cambria|consolas|cascadia|menlo|monaco|inter|roboto|open sans|lato|poppins|proxima|gotham|avenir|futura|google sans|product sans|fira|jetbrains|source|ibm plex|dm sans|work sans|nunito|manrope|tahoma|verdana|georgia|times|ubuntu|noto|garamond|myriad|frutiger)/i;

  const sortedFamilies = Array.from(byFamily.entries()).sort((a, b) => {
    const pa = priorityPattern.test(a[0]) ? 1 : 0;
    const pb = priorityPattern.test(b[0]) ? 1 : 0;
    if (pa !== pb) return pb - pa;
    return a[0].localeCompare(b[0]);
  });

  const alreadyKnown = new Set(OS_SYSTEM_FONT_CANDIDATES.map((s) => s.probeFamily.toLowerCase()));
  const unlocked: SystemFontSpec[] = [];

  for (const [fam, meta] of sortedFamilies) {
    if (unlocked.length >= 42) break;
    if (alreadyKnown.has(fam.toLowerCase())) continue;
    const { pdfFallback, styleClass } = classifyLocalFontName(fam);
    const weights = meta.isVariable
      ? [400, 500, 600, 700]
      : meta.hasMedium && meta.hasBold
        ? [400, 500, 600, 700]
        : meta.hasBold
          ? [400, 700]
          : [400];

    unlocked.push({
      id: `local-${fam.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      label: fam,
      probeFamily: fam,
      cssFamily: `"${fam.replace(/"/g, '')}", ${pdfFallback === 'mono' ? 'monospace' : pdfFallback === 'serif' ? 'serif' : 'sans-serif'}`,
      pdfFallback,
      styleClass,
      weights,
      isVariable: meta.isVariable,
      hasItalic: meta.hasItalic,
    });
  }

  unlockedLocalFontEntries = unlocked;
  return {
    count: unlocked.length,
    families: unlocked.map((u) => u.label),
  };
}
