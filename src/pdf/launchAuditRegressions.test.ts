import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  StandardFonts,
  degrees,
  decodePDFRawStream,
  rgb,
} from 'pdf-lib';
import {
  buildBatchAnnotationsFromMatches,
  buildBatchReplaceAnnotations,
  findBatchMatches,
} from './batchOperations';
import { scrubReplacedTextFromPdfContentStreamBytes } from './contentStreamScrubber';
import { computeNativeImageExportPixelSize } from './documentFormats';
import { buildExportedPdf, buildPdfFromImages, inspectPdfSource } from './pdfEngine';
import { computeViewportTextRectFromTransform, groupTextFragmentsIntoBlocks } from './textLayout';
import { extractVerifiedGlyphsFromRun } from '../ai/glyphAtlas';
import type { ExtractedTextRun, PdfAnnotation, PdfPageItem } from './types';

// Minimal valid 1x1 PNG bytes for test embeds
const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

/** Generates a genuine valid PNG of arbitrary dimensions (e.g. 900x600) in pure Node without canvas */
function createSolidPngBytes(width: number, height: number): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const makeChunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const rawScanlines = new Uint8Array(height * (1 + width * 3));
  rawScanlines.fill(240);
  for (let y = 0; y < height; y++) rawScanlines[y * (1 + width * 3)] = 0;
  const idat = zlib.deflateSync(rawScanlines);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = makeChunk('IHDR', ihdr);
  const c2 = makeChunk('IDAT', idat);
  const c3 = makeChunk('IEND', new Uint8Array(0));
  const full = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let off = 0;
  for (const part of [sig, c1, c2, c3]) {
    full.set(part, off);
    off += part.length;
  }
  return full;
}

function decodeHexStringsInAscii(raw: string): string {
  return raw.replace(/<([0-9A-Fa-f]{4,})>/g, (full, hex: string) => {
    if (hex.length % 2 !== 0) return full;
    let decoded = '';
    for (let i = 0; i < hex.length; i += 2) {
      decoded += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    }
    return `${full} ${decoded}`;
  });
}

async function dumpAllDecodedPdfTextAndObjects(pdfBytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const parts: string[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      try {
        const decoded = decodePDFRawStream(obj).decode();
        const latin1 = Buffer.from(decoded).toString('latin1');
        parts.push(decodeHexStringsInAscii(latin1));
      } catch {
        // non-decodable binary stream
      }
    } else {
      parts.push(decodeHexStringsInAscii(obj.toString()));
    }
  }
  return parts.join('\n');
}

test('Audit #1: Redact All covers full source text run so proportional fonts never leak digits', () => {
  const pages: PdfPageItem[] = [
    { id: 'p1', sourceId: 's1', sourcePageIndex: 0, rotation: 0, widthPt: 612, heightPt: 792 },
  ];
  const runRect = { x: 0.1, y: 0.25, w: 0.42, h: 0.024 };
  const runs: Record<string, ExtractedTextRun[]> = {
    'p1:0': [
      {
        id: 'r1',
        text: 'iii iii iii SSN: 123-45-6789',
        rect: runRect,
        fontSizePt: 11,
      },
    ],
  };

  const matches = findBatchMatches({
    pages,
    textRunsByPage: runs,
    query: '',
    patternPreset: 'ssn',
  });
  assert.equal(matches.length, 1);
  assert.deepEqual(matches[0].runRect, runRect);

  const redacts = buildBatchAnnotationsFromMatches({
    matches,
    existingAnnotations: [],
    kind: 'redact',
    nowSeed: 1,
  });
  assert.equal(redacts.length, 1);
  // Must completely cover the full runRect from left edge to right edge (never narrow sub-rect!)
  assert.ok(redacts[0].rect.x <= runRect.x, 'redaction must cover left edge of full run');
  assert.ok(
    redacts[0].rect.x + redacts[0].rect.w >= runRect.x + runRect.w,
    'redaction must cover right edge of full run'
  );

  // Highlight stays tight on the matched token
  const highlights = buildBatchAnnotationsFromMatches({
    matches,
    existingAnnotations: [],
    kind: 'highlight',
    nowSeed: 2,
  });
  assert.equal(highlights.length, 1);
  assert.ok(highlights[0].rect.w < runRect.w * 0.65, 'highlight should stay tightly scoped to match');
});

test('Audit #2: Rotated PDF text transforms (0°, 90°, 180°, 270°) produce exact viewport boxes and do not merge across vertical columns', () => {
  // 0° normal horizontal text on 600x800 page
  const r0 = computeViewportTextRectFromTransform({
    tx: [12, 0, 0, -12, 60, 200],
    itemWidthPx: 120,
    fontHeightPx: 12,
    ascentRatio: 0.85,
    viewportWidth: 600,
    viewportHeight: 800,
  });
  assert.equal(r0.isVertical, false);
  assert.ok(Math.abs(r0.rect.x - 0.1) < 0.005);
  assert.ok(Math.abs(r0.rect.w - 0.2) < 0.005);

  // 90° clockwise rotated page: portrait 595x842 -> landscape viewport 842x595; text runs downward (+Y)
  const r90 = computeViewportTextRectFromTransform({
    tx: [0, 12, 12, 0, 500, 100],
    itemWidthPx: 140,
    fontHeightPx: 12,
    ascentRatio: 0.85,
    viewportWidth: 842,
    viewportHeight: 595,
  });
  assert.equal(r90.isVertical, true);
  assert.ok(r90.rect.h > 0.2, `expected tall vertical box on 90° rotated page, got h=${r90.rect.h}`);
  assert.ok(r90.rect.w < 0.04, `expected narrow vertical box width, got w=${r90.rect.w}`);
  assert.ok(r90.rect.x < 500 / 842 && r90.rect.x + r90.rect.w > 500 / 842);

  // 180° upside-down text: advance runs leftward (-X)
  const r180 = computeViewportTextRectFromTransform({
    tx: [-12, 0, 0, 12, 420, 300],
    itemWidthPx: 120,
    fontHeightPx: 12,
    ascentRatio: 0.85,
    viewportWidth: 600,
    viewportHeight: 800,
  });
  assert.equal(r180.isVertical, false);
  assert.ok(Math.abs(r180.rect.x - 300 / 600) < 0.01);
  assert.ok(Math.abs(r180.rect.w - 120 / 600) < 0.01);

  // 270° rotated text: advance runs upward (-Y)
  const r270 = computeViewportTextRectFromTransform({
    tx: [0, -12, -12, 0, 200, 400],
    itemWidthPx: 150,
    fontHeightPx: 12,
    ascentRatio: 0.85,
    viewportWidth: 842,
    viewportHeight: 595,
  });
  assert.equal(r270.isVertical, true);
  assert.ok(Math.abs(r270.rect.y - 250 / 595) < 0.01);
  assert.ok(Math.abs(r270.rect.h - 150 / 595) < 0.01);

  // Vertical fragments in adjacent columns must NOT merge horizontally
  const grouped = groupTextFragmentsIntoBlocks('p-rot', [
    { text: 'ColA', rect: r90.rect, fontSizePt: 12, isVertical: true },
    {
      text: 'ColB',
      rect: { x: r90.rect.x + 0.04, y: r90.rect.y, w: r90.rect.w, h: r90.rect.h },
      fontSizePt: 12,
      isVertical: true,
    },
  ]);
  assert.equal(grouped.length, 2);
});

test('Audit #3: Edit Text and Replace All physically scrub replaced text from exported PDF content streams', async () => {
  // Unit check on raw PDF content stream operators (literal, hex, TJ kerning array)
  const rawStream = Buffer.from(
    'BT /F1 12 Tf 50 700 Td (Total amount due: $4,250.00) Tj 0 -20 Td [(Client: ) -10 (Jane ) 5 (Doe)] TJ ET',
    'latin1'
  );
  const scrubbed = scrubReplacedTextFromPdfContentStreamBytes(rawStream, [
    'Total amount due: $4,250.00',
    'Client: Jane Doe',
  ]);
  assert.equal(scrubbed.modified, true);
  assert.equal(scrubbed.matchedIndices.size, 2);
  const outText = Buffer.from(scrubbed.bytes).toString('latin1');
  assert.ok(!outText.includes('$4,250.00'));
  assert.ok(!outText.includes('Jane'));

  // Full end-to-end buildExportedPdf test with Edit Text + Replace All
  const srcDoc = await PDFDocument.create();
  const font = await srcDoc.embedFont(StandardFonts.Helvetica);
  const page = srcDoc.addPage([612, 792]);
  page.drawText('Total amount due: $4,250.00', { x: 50, y: 700, size: 12, font });
  page.drawText('Prepared for Meridian Corp', { x: 50, y: 660, size: 12, font });
  page.drawText('Keep this line intact', { x: 50, y: 620, size: 12, font });
  const srcBytes = await srcDoc.save();

  const pages: PdfPageItem[] = [
    { id: 'p1', sourceId: 's1', sourcePageIndex: 0, rotation: 0, widthPt: 612, heightPt: 792 },
  ];
  const editAnn: PdfAnnotation = {
    id: 'edit-1',
    pageId: 'p1',
    kind: 'edit-text',
    rect: { x: 0.08, y: 0.1, w: 0.4, h: 0.03 },
    originRect: { x: 0.08, y: 0.1, w: 0.4, h: 0.03 },
    originalText: 'Total amount due: $4,250.00',
    text: 'Total amount due: $9,999.99',
    fontSize: 12,
    fontFamily: 'sans',
    color: '#111827',
    backgroundColor: '#FFFFFF',
  };
  const replaced = buildBatchReplaceAnnotations({
    pages,
    textRunsByPage: {
      'p1:0': [
        {
          id: 'run-2',
          text: 'Prepared for Meridian Corp',
          rect: { x: 0.08, y: 0.15, w: 0.35, h: 0.03 },
          fontSizePt: 12,
        },
      ],
    },
    existingAnnotations: [editAnn],
    query: 'Meridian Corp',
    replacement: 'Apex Labs',
    nowSeed: 9,
  });

  const exported = await buildExportedPdf({
    pages,
    sourceFiles: { s1: srcBytes },
    annotations: replaced.nextAnnotations,
    metadata: { title: '', author: '', subject: '', creator: '', producer: '', keywords: '' },
    scrubMetadata: false,
  });

  const dump = await dumpAllDecodedPdfTextAndObjects(exported);
  assert.ok(!dump.includes('$4,250.00'), 'Old edited amount $4,250.00 must be gone from exported PDF');
  assert.ok(!dump.includes('Meridian Corp'), 'Old Replace All name must be gone from exported PDF');
  assert.ok(dump.includes('$9,999.99'), 'New edited amount $9,999.99 must be present');
  assert.ok(dump.includes('Apex Labs'), 'New Replace All text must be present');
  assert.ok(dump.includes('Keep this line intact'), 'Unedited lines must stay crisp vector text');

  // Fail-closed test: if originalText cannot be matched in raw stream (e.g. custom CID CMap),
  // buildExportedPdf must automatically fall back to rasterizeRedactedPage
  let rasterFallbackCalled = false;
  await buildExportedPdf({
    pages,
    sourceFiles: { s1: srcBytes },
    annotations: [
      {
        ...editAnn,
        originalText: 'UNMATCHABLE_CID_GLYPH_TEXT',
        text: 'Replacement',
      },
    ],
    metadata: { title: '', author: '', subject: '', creator: '', producer: '', keywords: '' },
    scrubMetadata: false,
    rasterizeRedactedPage: async () => {
      rasterFallbackCalled = true;
      return { bytes: new Uint8Array(TINY_PNG_BYTES), isPng: true };
    },
  });
  assert.equal(rasterFallbackCalled, true, 'Unmatchable CID edit-text must fail closed to rasterizer');
});

test('Audit #4: Filled form values with Hindi and accented letters render via Unicode patch with zero "?" corruption', async () => {
  const srcDoc = await PDFDocument.create();
  const page = srcDoc.addPage([612, 792]);
  const form = srcDoc.getForm();
  const nameField = form.createTextField('applicant_name');
  nameField.addToPage(page, { x: 72, y: 650, width: 240, height: 26 });
  const srcBytes = await srcDoc.save();

  const unicodeInput = 'Ravi Kumar Śharma रवि';
  const renderedUnicodeTexts: string[] = [];

  const exported = await buildExportedPdf({
    pages: [
      { id: 'p1', sourceId: 's1', sourcePageIndex: 0, rotation: 0, widthPt: 612, heightPt: 792 },
    ],
    sourceFiles: { s1: srcBytes },
    annotations: [],
    formValues: { applicant_name: unicodeInput },
    metadata: { title: '', author: '', subject: '', creator: '', producer: '', keywords: '' },
    scrubMetadata: false,
    renderUnicodeTextPatch: async ({ annotation }) => {
      renderedUnicodeTexts.push(annotation.text || '');
      return { bytes: new Uint8Array(TINY_PNG_BYTES), isPng: true };
    },
  });

  assert.deepEqual(renderedUnicodeTexts, [unicodeInput]);
  const dump = await dumpAllDecodedPdfTextAndObjects(exported);
  assert.ok(!dump.includes('?harma'), 'Must never corrupt Śharma into ?harma');
  assert.ok(!dump.includes('???'), 'Must never corrupt Hindi text into ???');
});

test('Audit #5: Donor glyph atlas rejects tight/edge-contaminated character cells so font fallback prevents stray slivers', () => {
  const iw = 28;
  const ih = 14;
  const mask = new Float32Array(iw * ih);
  const rgba = new Uint8ClampedArray(iw * ih * 4);
  rgba.fill(255);

  const paintChar = (x0: number, x1: number, alphaVal = 0.95) => {
    for (let y = 2; y < 12; y++) {
      for (let x = x0; x <= x1; x++) {
        mask[y * iw + x] = alphaVal;
        const p = (y * iw + x) * 4;
        rgba[p] = 20;
        rgba[p + 1] = 20;
        rgba[p + 2] = 20;
        rgba[p + 3] = 255;
      }
    }
  };

  // Three glyphs: 'A' (0..5), 'B' (7..12), 'C' (18..23)
  // Gap between A and B at x=6 has anti-aliased neighbor bleed (0.09 < 0.14 split thresh, >= 0.035 clean thresh!)
  // Gap between B and C at x=13..17 is completely clean (0.00)
  paintChar(0, 5);
  paintChar(6, 6, 0.09); // anti-aliased bridge / overhang between A and B
  paintChar(7, 12);
  paintChar(18, 23);

  const glyphs = extractVerifiedGlyphsFromRun({
    cropRgba: rgba,
    cropW: iw,
    cropH: ih,
    inkBoundsPx: { x: 0, y: 0, w: iw, h: ih },
    tightAlphaMask: mask,
    text: 'AB C',
    baselineOffsetBelowInkTopPx: 11,
    inkRgb: [20, 20, 20],
    bgRgb: [255, 255, 255],
    strokeRatio: 0.14,
    monoConf: 0.2,
  });

  const chars = glyphs.map((g) => g.char);
  assert.ok(!chars.includes('A'), 'Glyph A bordering contaminated gap must be rejected');
  assert.ok(!chars.includes('B'), 'Glyph B bordering contaminated gap must be rejected');
  assert.ok(chars.includes('C'), 'Cleanly isolated glyph C should still be accepted');
});

test('Audit #6: Plain export preserves bookmarks (/Outlines), title, author, and internal links; redacted/split exports stay strictly isolated', async () => {
  const srcDoc = await PDFDocument.create();
  srcDoc.setTitle('Quarterly Financial Report');
  srcDoc.setAuthor('Priya Nair');
  const font = await srcDoc.embedFont(StandardFonts.Helvetica);
  const p1 = srcDoc.addPage([612, 792]);
  const p2 = srcDoc.addPage([612, 792]);
  p1.drawText('Page 1 Summary — Go to Page 2', { x: 50, y: 700, size: 12, font });
  p2.drawText('SECRET_ACCOUNT_99887766', { x: 50, y: 700, size: 12, font });

  // Add internal /GoTo link on page 1 pointing to page 2
  const linkAnnot = srcDoc.context.obj({
    Type: PDFName.of('Annot'),
    Subtype: PDFName.of('Link'),
    Rect: [50, 690, 240, 715],
    A: srcDoc.context.obj({
      S: PDFName.of('GoTo'),
      D: [p2.ref, PDFName.of('Fit')],
    }),
  });
  const linkRef = srcDoc.context.register(linkAnnot);
  p1.node.set(PDFName.of('Annots'), srcDoc.context.obj([linkRef]));

  // Add /Outlines bookmarks pointing to page 1 and page 2
  const outlinesDict = srcDoc.context.obj({ Type: PDFName.of('Outlines') }) as PDFDict;
  const outlinesRef = srcDoc.context.register(outlinesDict);
  const item1Dict = srcDoc.context.obj({
    Title: PDFString.of('Chapter 1 Summary'),
    Parent: outlinesRef,
    Dest: [p1.ref, PDFName.of('Fit')],
  }) as PDFDict;
  const item2Dict = srcDoc.context.obj({
    Title: PDFString.of('Chapter 2 Appendix'),
    Parent: outlinesRef,
    Dest: [p2.ref, PDFName.of('Fit')],
  }) as PDFDict;
  const item1Ref = srcDoc.context.register(item1Dict);
  const item2Ref = srcDoc.context.register(item2Dict);
  item1Dict.set(PDFName.of('Next'), item2Ref);
  item2Dict.set(PDFName.of('Prev'), item1Ref);
  outlinesDict.set(PDFName.of('First'), item1Ref);
  outlinesDict.set(PDFName.of('Last'), item2Ref);
  outlinesDict.set(PDFName.of('Count'), PDFNumber.of(2));
  srcDoc.catalog.set(PDFName.of('Outlines'), outlinesRef);

  const srcBytes = await srcDoc.save();
  const info = await inspectPdfSource(srcBytes);
  const allPages: PdfPageItem[] = info.pageDimensions.map((d, idx) => ({
    id: `p-${idx}`,
    sourceId: 's1',
    sourcePageIndex: idx,
    rotation: 0,
    widthPt: d.widthPt,
    heightPt: d.heightPt,
    nativeRotation: d.nativeRotation,
  }));

  // 1. Plain full-document export preserves Title, Author, Bookmarks, and internal Link
  const plainBytes = await buildExportedPdf({
    pages: allPages,
    sourceFiles: { s1: srcBytes },
    annotations: [],
    metadata: info.metadata,
    scrubMetadata: false,
  });
  const plainDoc = await PDFDocument.load(plainBytes);
  assert.equal(plainDoc.getTitle(), 'Quarterly Financial Report');
  assert.equal(plainDoc.getAuthor(), 'Priya Nair');
  const plainOutlines = plainDoc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  assert.ok(plainOutlines, 'Plain export must preserve /Outlines bookmarks');
  const firstBm = plainOutlines.lookupMaybe(PDFName.of('First'), PDFDict);
  assert.ok(firstBm, 'Plain export bookmark tree must have /First');
  const firstTitle = firstBm.lookup(PDFName.of('Title'));
  assert.ok(
    (firstTitle instanceof PDFString || firstTitle instanceof PDFHexString) &&
      firstTitle.decodeText() === 'Chapter 1 Summary'
  );
  const plainP1Annots = plainDoc.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  assert.ok(plainP1Annots && plainP1Annots.size() === 1, 'Plain export must preserve internal /GoTo link');

  // 2. Redacted export (page 2 redacted) auto-scrubs metadata, drops bookmarks, and leaks ZERO secret
  const redactedBytes = await buildExportedPdf({
    pages: allPages,
    sourceFiles: { s1: srcBytes },
    annotations: [
      {
        id: 'red-1',
        pageId: 'p-1',
        kind: 'redact',
        rect: { x: 0.05, y: 0.05, w: 0.8, h: 0.1 },
        color: '#000000',
      },
    ],
    metadata: info.metadata,
    scrubMetadata: false, // Even with scrubMetadata=false, redactions MUST force metadata scrub!
    rasterizeRedactedPage: async () => ({ bytes: new Uint8Array(TINY_PNG_BYTES), isPng: true }),
  });
  const redactedDoc = await PDFDocument.load(redactedBytes);
  assert.equal(redactedDoc.getTitle() ?? '', '', 'Redacted export must auto-scrub Title');
  assert.equal(redactedDoc.getAuthor() ?? '', '', 'Redacted export must auto-scrub Author');
  assert.equal(
    redactedDoc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict),
    undefined,
    'Redacted export must NOT carry /Outlines'
  );
  const redactedDump = await dumpAllDecodedPdfTextAndObjects(redactedBytes);
  assert.ok(!redactedDump.includes('SECRET_ACCOUNT_99887766'), 'Redacted secret must not exist in any object');

  // 3. Split export (only Page 1) must NOT leak excluded Page 2 via links or bookmarks
  const splitBytes = await buildExportedPdf({
    pages: [allPages[0]],
    sourceFiles: { s1: srcBytes },
    annotations: [],
    metadata: info.metadata,
    scrubMetadata: false,
  });
  const splitDump = await dumpAllDecodedPdfTextAndObjects(splitBytes);
  assert.ok(!splitDump.includes('SECRET_ACCOUNT_99887766'), 'Split export must not leak excluded page');
});

test('Audit #7: Native-rotated (/Rotate 90) landscape page inspects as 842x595 and exports redacted without squeezing', async () => {
  const srcDoc = await PDFDocument.create();
  const page = srcDoc.addPage([595, 842]);
  page.setRotation(degrees(90));
  const font = await srcDoc.embedFont(StandardFonts.Helvetica);
  page.drawText('Rotated Confidential', { x: 100, y: 400, size: 14, font, color: rgb(0, 0, 0) });
  const srcBytes = await srcDoc.save();

  const info = await inspectPdfSource(srcBytes);
  assert.equal(info.pageDimensions[0].widthPt, 842);
  assert.equal(info.pageDimensions[0].heightPt, 595);
  assert.equal(info.pageDimensions[0].nativeRotation, 90);

  const landscapePng = createSolidPngBytes(1684, 1190);
  const exported = await buildExportedPdf({
    pages: [
      {
        id: 'rot-1',
        sourceId: 's1',
        sourcePageIndex: 0,
        rotation: 0,
        widthPt: info.pageDimensions[0].widthPt,
        heightPt: info.pageDimensions[0].heightPt,
        nativeRotation: info.pageDimensions[0].nativeRotation,
      },
    ],
    sourceFiles: { s1: srcBytes },
    annotations: [
      {
        id: 'red-rot',
        pageId: 'rot-1',
        kind: 'redact',
        rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 },
        color: '#000000',
      },
    ],
    metadata: info.metadata,
    scrubMetadata: false,
    rasterizeRedactedPage: async () => ({ bytes: landscapePng, isPng: true }),
  });

  const outDoc = await PDFDocument.load(exported);
  const outSize = outDoc.getPage(0).getSize();
  assert.equal(Math.round(outSize.width), 842, 'Redacted rotated page must keep 842pt landscape width');
  assert.equal(Math.round(outSize.height), 595, 'Redacted rotated page must keep 595pt landscape height');
});

test('Audit #8: Screenshot PNG import records exact 900x600 nativeImagePx and preserves 1:1 export pixel dimensions', async () => {
  const png900x600 = createSolidPngBytes(900, 600);
  const pdfBytes = await buildPdfFromImages([{ bytes: png900x600, isPng: true }]);
  const info = await inspectPdfSource(pdfBytes);

  assert.deepEqual(info.pageDimensions[0].nativeImagePx, { width: 900, height: 600 });

  const pageItem: PdfPageItem = {
    id: 'img-1',
    sourceId: 's1',
    sourcePageIndex: 0,
    rotation: 0,
    widthPt: info.pageDimensions[0].widthPt,
    heightPt: info.pageDimensions[0].heightPt,
    nativeImagePx: info.pageDimensions[0].nativeImagePx,
  };

  assert.deepEqual(computeNativeImageExportPixelSize(pageItem), { width: 900, height: 600 });
  assert.deepEqual(computeNativeImageExportPixelSize({ ...pageItem, rotation: 90 }), {
    width: 600,
    height: 900,
  });
  assert.deepEqual(
    computeNativeImageExportPixelSize({
      ...pageItem,
      canvasBox: { x: 0, y: 0, w: 0.5, h: 0.5 },
    }),
    { width: 450, height: 300 }
  );
});
