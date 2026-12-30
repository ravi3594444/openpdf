import assert from 'node:assert/strict';
import test from 'node:test';
import { Document, Packer, Paragraph } from 'docx';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import {
  applyRedactionsToRunText,
  composeRedactionSafePages,
  computeNativeImageExportScale,
  convertAnyFileToPdfBytes,
  detectDocumentFormat,
  exportDocumentAsFormat,
  neutralizeSpreadsheetFormula,
  parseDelimitedRows,
  parseMarkdownToBlocks,
  resolvePrimaryExportAction,
  sanitizeDownloadFilename,
  sanitizeForPdfWinAnsi,
  stripRtfToPlainText,
} from './documentFormats';
import { readXlsxWorkbook, writeXlsxWorkbook } from './ooxmlWorkbook';
import type { ExtractedTextRun, PdfAnnotation, PdfPageItem } from './types';

test('detectDocumentFormat identifies all major document formats accurately', () => {
  assert.equal(detectDocumentFormat('contract.pdf'), 'pdf');
  assert.equal(detectDocumentFormat('proposal.docx'), 'docx');
  assert.equal(detectDocumentFormat('budget.xlsx'), 'xlsx');
  assert.equal(detectDocumentFormat('ledger.csv'), 'csv');
  assert.equal(detectDocumentFormat('notes.md'), 'md');
  assert.equal(detectDocumentFormat('readme.txt'), 'txt');
  assert.equal(detectDocumentFormat('report.html'), 'html');
  assert.equal(detectDocumentFormat('memo.rtf'), 'rtf');
  assert.equal(detectDocumentFormat('scan.webp'), 'image');
  assert.equal(detectDocumentFormat('archive.unknownext'), 'unknown');
});

test('sanitizeForPdfWinAnsi normalizes smart punctuation without throwing', () => {
  const clean = sanitizeForPdfWinAnsi('“Northwind” — Q4 • $12,500… ✓');
  assert.equal(clean, '"Northwind" -- Q4 * $12,500... [x]');
});

test('stripRtfToPlainText strips RTF control words & font tables cleanly', () => {
  const rtf =
    '{\\rtf1\\ansi{\\fonttbl{\\f0 Helvetica;}}\\f0\\fs24 Confidential Memo\\par Approved amount: $9,400.}';
  const plain = stripRtfToPlainText(rtf);
  assert.match(plain, /Confidential Memo/);
  assert.match(plain, /Approved amount: \$9,400\./);
  assert.doesNotMatch(plain, /Helvetica/);
});

test('parseDelimitedRows handles quoted fields with embedded commas', () => {
  const rows = parseDelimitedRows('Name,Role,Compensation\n"Doe, Jane",Lead,"$145,000"');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1], ['Doe, Jane', 'Lead', '$145,000']);
});

test('parseMarkdownToBlocks parses headings, bullets, paragraphs, and tables', () => {
  const md = `# Executive Summary\n\n- Zero server uploads\n- Full multi-format export\n\n| Item | Cost |\n| --- | --- |\n| Audit | $4,000 |`;
  const blocks = parseMarkdownToBlocks(md);
  assert.equal(blocks[0].kind, 'h1');
  assert.equal(blocks[1].kind, 'bullet');
  assert.equal(blocks[3].kind, 'table');
  assert.equal(blocks[3].rows?.length, 2);
});

test('round-trip Word (.docx) import converts locally into a valid PDF', async () => {
  const wordDoc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: 'Northwind Mutual NDA' }),
          new Paragraph({ text: 'Contact: legal@northwind.example' }),
        ],
      },
    ],
  });
  const docxBlob = await Packer.toBlob(wordDoc);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  const converted = await convertAnyFileToPdfBytes({
    fileBytes: docxBytes,
    fileName: 'Northwind-NDA.docx',
  });
  assert.equal(converted.sourceFormat, 'docx');
  assert.equal(converted.suggestedPdfName, 'Northwind-NDA.pdf');
  const loadedPdf = await PDFDocument.load(converted.pdfBytes);
  assert.equal(loadedPdf.getPageCount(), 1);
});

test('round-trip Excel (.xlsx) import creates landscape tabular PDF for wide sheets', async () => {
  const xlsxBytes = await writeXlsxWorkbook({
    sheets: [
      {
        name: 'Revenue',
        rows: [
          ['ID', 'Client', 'Region', 'Q1', 'Q2', 'Q3', 'Q4'],
          ['101', 'Northwind', 'West', '12000', '14500', '16000', '18200'],
        ],
      },
    ],
  });

  const converted = await convertAnyFileToPdfBytes({
    fileBytes: xlsxBytes,
    fileName: 'Q4-Revenue.xlsx',
  });
  assert.equal(converted.sourceFormat, 'xlsx');
  const loadedPdf = await PDFDocument.load(converted.pdfBytes);
  assert.equal(loadedPdf.getPageCount(), 1);
  const { width, height } = loadedPdf.getPage(0).getSize();
  assert.ok(width > height, 'Wide 7-column spreadsheet should auto-paginate in landscape');
});

test('redaction-safe multi-format export scrubs redacted text across TXT, MD, HTML, CSV, XLSX, and DOCX', async () => {
  const pages: PdfPageItem[] = [
    {
      id: 'p1',
      sourceId: 'src1',
      sourcePageIndex: 0,
      rotation: 0,
      widthPt: 612,
      heightPt: 792,
    },
  ];

  const textRunsByPage: Record<string, ExtractedTextRun[]> = {
    'p1:0': [
      {
        id: 'r1',
        text: 'Northwind Holdings Confidential',
        rect: { x: 0.1, y: 0.1, w: 0.45, h: 0.03 },
        fontSizePt: 14,
      },
      {
        id: 'r2',
        text: 'Taxpayer SSN: 123-45-6789',
        rect: { x: 0.1, y: 0.2, w: 0.35, h: 0.025 },
        fontSizePt: 11,
      },
      {
        id: 'r3',
        text: 'Original Amount: $10,000',
        rect: { x: 0.1, y: 0.3, w: 0.3, h: 0.025 },
        fontSizePt: 11,
      },
    ],
  };

  const annotations: PdfAnnotation[] = [
    {
      id: 'red-1',
      pageId: 'p1',
      kind: 'redact',
      rect: { x: 0.09, y: 0.195, w: 0.37, h: 0.035 },
      color: '#09090B',
    },
    {
      id: 'edit-1',
      pageId: 'p1',
      kind: 'edit-text',
      rect: { x: 0.1, y: 0.3, w: 0.32, h: 0.028 },
      text: 'Revised Amount: $18,500',
      originalText: 'Original Amount: $10,000',
      color: '#111827',
    },
  ];

  const safePages = composeRedactionSafePages({
    pages,
    textRunsByPage,
    annotations,
    formFields: [],
    formValues: {},
  });
  assert.equal(safePages.length, 1);
  const joined = safePages[0].lines.join('\n');
  assert.doesNotMatch(joined, /123-45-6789/);
  assert.match(joined, /\[REDACTED\]/);
  assert.match(joined, /Revised Amount: \$18,500/);
  assert.doesNotMatch(joined, /Original Amount/);

  // Verify every exported text/XML/spreadsheet format scrubs 123-45-6789 completely
  const decoder = new TextDecoder();
  for (const fmt of ['txt', 'md', 'html', 'csv'] as const) {
    const out = await exportDocumentAsFormat({
      format: fmt,
      baseFileName: 'Tax-Filing.pdf',
      pages,
      textRunsByPage,
      annotations,
      formFields: [],
      formValues: {},
    });
    const text = decoder.decode(out.bytes);
    assert.doesNotMatch(text, /123-45-6789/, `${fmt} leaked redacted SSN!`);
    assert.match(text, /\[REDACTED\]/, `${fmt} missing [REDACTED] marker`);
    assert.match(text, /Revised Amount: \$18,500/, `${fmt} missing edited text`);
  }

  // Verify XLSX export
  const xlsxOut = await exportDocumentAsFormat({
    format: 'xlsx',
    baseFileName: 'Tax-Filing.pdf',
    pages,
    textRunsByPage,
    annotations,
    formFields: [],
    formValues: {},
  });
  const parsedSheets = await readXlsxWorkbook(xlsxOut.bytes);
  const sheetText = parsedSheets.flatMap((s) => s.rows.flat()).join('\n');
  assert.doesNotMatch(sheetText, /123-45-6789/);
  assert.match(sheetText, /\[REDACTED\]/);
  assert.match(sheetText, /Revised Amount: \$18,500/);

  // Verify DOCX export (inspect unpacked word/document.xml inside ZIP!)
  const docxOut = await exportDocumentAsFormat({
    format: 'docx',
    baseFileName: 'Tax-Filing.pdf',
    pages,
    textRunsByPage,
    annotations,
    formFields: [],
    formValues: {},
  });
  const docxZip = await JSZip.loadAsync(docxOut.bytes);
  const docXml = await docxZip.file('word/document.xml')?.async('string');
  assert.ok(docXml && docXml.length > 50);
  assert.doesNotMatch(docXml, /123-45-6789/);
  assert.match(docXml, /\[REDACTED\]/);
  assert.match(docXml, /Revised Amount: \$18,500/);

  // Verify PNG ZIP bundle export
  const pngZipOut = await exportDocumentAsFormat({
    format: 'png-zip',
    baseFileName: 'Tax-Filing.pdf',
    pages,
    textRunsByPage,
    annotations,
    formFields: [],
    formValues: {},
    rasterizePagePng: async () => ({
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      widthPx: 612,
      heightPx: 792,
    }),
  });
  const pngZip = await JSZip.loadAsync(pngZipOut.bytes);
  assert.ok(pngZip.file('Tax-Filing-page-01.png'));
});

test('layout-aware export preserves headings and multi-column tables in DOCX, HTML, and Markdown while scrubbing redactions', async () => {
  const pages: PdfPageItem[] = [
    { id: 'p1', sourceId: 's1', sourcePageIndex: 0, rotation: 0, widthPt: 612, heightPt: 792 },
  ];

  const textRunsByPage: Record<string, ExtractedTextRun[]> = {
    'p1:0': [
      {
        id: 'h1',
        text: 'Quarterly Fee Schedule',
        rect: { x: 0.08, y: 0.08, w: 0.45, h: 0.035 },
        fontSizePt: 18,
        fontWeight: 'bold',
      },
      // Row 1 of a 3-column table
      { id: 'c11', text: 'Deliverable', rect: { x: 0.08, y: 0.2, w: 0.2, h: 0.02 }, fontSizePt: 10, fontWeight: 'bold' },
      { id: 'c12', text: 'Owner', rect: { x: 0.42, y: 0.2, w: 0.14, h: 0.02 }, fontSizePt: 10, fontWeight: 'bold' },
      { id: 'c13', text: 'Fee', rect: { x: 0.72, y: 0.2, w: 0.1, h: 0.02 }, fontSizePt: 10, fontWeight: 'bold' },
      // Row 2 of the 3-column table (contains secret owner to redact)
      { id: 'c21', text: 'Security Audit', rect: { x: 0.08, y: 0.25, w: 0.2, h: 0.02 }, fontSizePt: 10 },
      { id: 'c22', text: 'secret@corp.io', rect: { x: 0.42, y: 0.25, w: 0.18, h: 0.02 }, fontSizePt: 10 },
      { id: 'c23', text: '$12,500', rect: { x: 0.72, y: 0.25, w: 0.1, h: 0.02 }, fontSizePt: 10 },
    ],
  };

  const annotations: PdfAnnotation[] = [
    {
      id: 'red-cell',
      pageId: 'p1',
      kind: 'redact',
      rect: { x: 0.41, y: 0.245, w: 0.2, h: 0.03 },
      color: '#000000',
    },
  ];

  const safe = composeRedactionSafePages({
    pages,
    textRunsByPage,
    annotations,
    formFields: [],
    formValues: {},
  });
  assert.equal(safe[0].blocks[0].kind, 'h1');
  assert.equal(safe[0].blocks[1].kind, 'table');
  assert.equal(safe[0].blocks[1].rows?.length, 2);
  assert.equal(safe[0].blocks[1].rows?.[1][1], '[REDACTED]');

  const decoder = new TextDecoder();
  const htmlOut = await exportDocumentAsFormat({
    format: 'html',
    baseFileName: 'Fees.pdf',
    pages,
    textRunsByPage,
    annotations,
    formFields: [],
    formValues: {},
  });
  const htmlStr = decoder.decode(htmlOut.bytes);
  assert.match(htmlStr, /<h1>Quarterly Fee Schedule<\/h1>/);
  assert.match(htmlStr, /<table>/);
  assert.doesNotMatch(htmlStr, /secret@corp\.io/);

  const mdOut = await exportDocumentAsFormat({
    format: 'md',
    baseFileName: 'Fees.pdf',
    pages,
    textRunsByPage,
    annotations,
    formFields: [],
    formValues: {},
  });
  const mdStr = decoder.decode(mdOut.bytes);
  assert.match(mdStr, /\| Deliverable \| Owner \| Fee \|/);
  assert.doesNotMatch(mdStr, /secret@corp\.io/);

  const docxOut = await exportDocumentAsFormat({
    format: 'docx',
    baseFileName: 'Fees.pdf',
    pages,
    textRunsByPage,
    annotations,
    formFields: [],
    formValues: {},
  });
  const zip = await JSZip.loadAsync(docxOut.bytes);
  const xml = await zip.file('word/document.xml')?.async('string');
  assert.ok(xml && xml.includes('<w:tbl>'), 'DOCX export should contain a real OpenXML <w:tbl>');
  assert.doesNotMatch(xml!, /secret@corp\.io/);
});

test('resolvePrimaryExportAction switches cleanly between Export Image (photos/screenshots) and Export PDF (opposite path)', () => {
  // Positive path 1: single uploaded screenshot/photo -> Export Image (.png)
  const imgSingle = resolvePrimaryExportAction({
    sourceFormat: 'image',
    totalPages: 1,
    activePageNumber: 1,
    redactionCount: 0,
    fileName: 'Screenshot_2026.png',
  });
  assert.equal(imgSingle.isImageMode, true);
  assert.equal(imgSingle.primaryFormat, 'png');
  assert.equal(imgSingle.buttonLabel, 'Export Image');
  assert.equal(imgSingle.suggestedExportName, 'Screenshot_2026-edited.png');

  // Positive path 2: uploaded photo with redactions -> Burn & Export Image
  const imgRedacted = resolvePrimaryExportAction({
    sourceFormat: 'image',
    totalPages: 1,
    activePageNumber: 1,
    redactionCount: 2,
    fileName: 'whatsapp-chat.jpg',
  });
  assert.equal(imgRedacted.isImageMode, true);
  assert.equal(imgRedacted.primaryFormat, 'png');
  assert.equal(imgRedacted.buttonLabel, 'Burn & Export Image');
  assert.equal(imgRedacted.suggestedExportName, 'whatsapp-chat-edited.png');

  // Positive path 3: multi-page image stack names active page cleanly
  const imgMulti = resolvePrimaryExportAction({
    sourceFormat: 'image',
    totalPages: 3,
    activePageNumber: 2,
    redactionCount: 0,
    fileName: 'receipt.webp',
  });
  assert.equal(imgMulti.isImageMode, true);
  assert.equal(imgMulti.suggestedExportName, 'receipt-page-2.png');

  // Opposite path: PDF, Word, Excel, Markdown, TXT MUST stay Export PDF (.pdf)
  for (const fmt of ['pdf', 'docx', 'xlsx', 'md', 'txt'] as const) {
    const docAct = resolvePrimaryExportAction({
      sourceFormat: fmt,
      totalPages: 3,
      activePageNumber: 1,
      redactionCount: 0,
      fileName: 'Agreement.pdf',
    });
    assert.equal(docAct.isImageMode, false, `${fmt} must NOT switch into Image export mode`);
    assert.equal(docAct.primaryFormat, 'pdf');
    assert.equal(docAct.buttonLabel, 'Export PDF');
    assert.equal(docAct.suggestedExportName, 'Agreement.pdf');
  }

  const pdfRedacted = resolvePrimaryExportAction({
    sourceFormat: 'pdf',
    totalPages: 2,
    activePageNumber: 1,
    redactionCount: 1,
    fileName: 'Contract',
  });
  assert.equal(pdfRedacted.isImageMode, false);
  assert.equal(pdfRedacted.buttonLabel, 'Burn & Export PDF');
  assert.equal(pdfRedacted.suggestedExportName, 'Contract.pdf');
});

test('computeNativeImageExportScale preserves exact 1:1 native screenshot density and falls back safely for PDFs', () => {
  // 1920x1080 screenshot mapped onto 792pt page => exact 2.424 scale (NOT crushed to 2.0!)
  assert.equal(computeNativeImageExportScale({ nativeImagePxPerPt: 1920 / 792 }), 2.424);
  // Small 640x360 snip mapped onto 792pt page => exact 0.808 scale (NOT artificially upscaled!)
  assert.equal(computeNativeImageExportScale({ nativeImagePxPerPt: 640 / 792 }), 0.808);
  // Opposite path: vector PDF (undefined) or out-of-range scale falls back cleanly to 2.0
  assert.equal(computeNativeImageExportScale({ nativeImagePxPerPt: undefined }), 2.0);
  assert.equal(computeNativeImageExportScale({ nativeImagePxPerPt: 0.05 }), 2.0);
  assert.equal(computeNativeImageExportScale({ nativeImagePxPerPt: 12 }), 2.0);
});

test('neutralizeSpreadsheetFormula blocks formula injection while preserving normal signed numbers', () => {
  assert.equal(neutralizeSpreadsheetFormula("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.equal(neutralizeSpreadsheetFormula('+HYPERLINK("http://evil.example")'), "'+HYPERLINK(\"http://evil.example\")");
  assert.equal(neutralizeSpreadsheetFormula('@SUM(A1:A10)'), "'@SUM(A1:A10)");
  assert.equal(neutralizeSpreadsheetFormula('-2+3+cmd|/C calc!A0'), "'-2+3+cmd|/C calc!A0");
  // Preserve legitimate negative/positive numeric values
  assert.equal(neutralizeSpreadsheetFormula('-125.50'), '-125.50');
  assert.equal(neutralizeSpreadsheetFormula('-$1,200.00'), '-$1,200.00');
  assert.equal(neutralizeSpreadsheetFormula('+14.5%'), '+14.5%');
});

test('CSV and XLSX exports neutralize formula payloads and HTML export escapes script tags', async () => {
  const pages: PdfPageItem[] = [
    { id: 'p1', sourceId: 's1', sourcePageIndex: 0, rotation: 0, widthPt: 612, heightPt: 792 },
  ];
  const textRunsByPage: Record<string, ExtractedTextRun[]> = {
    'p1:0': [
      {
        id: 'r1',
        text: '=HYPERLINK("https://evil.example","Click")',
        rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.025 },
        fontSizePt: 11,
      },
      {
        id: 'r2',
        text: '<script>alert(1)</script><img src=x onerror=alert(2)>',
        rect: { x: 0.1, y: 0.2, w: 0.5, h: 0.025 },
        fontSizePt: 11,
      },
    ],
  };

  const decoder = new TextDecoder();
  const csvOut = await exportDocumentAsFormat({
    format: 'csv',
    baseFileName: '../../evil.pdf',
    pages,
    textRunsByPage,
    annotations: [],
    formFields: [],
    formValues: {},
  });
  assert.equal(csvOut.fileName, 'evil.csv');
  const csvText = decoder.decode(csvOut.bytes);
  assert.match(csvText, /'=HYPERLINK/);

  const xlsxOut = await exportDocumentAsFormat({
    format: 'xlsx',
    baseFileName: 'Report.pdf',
    pages,
    textRunsByPage,
    annotations: [],
    formFields: [],
    formValues: {},
  });
  const sheets = await readXlsxWorkbook(xlsxOut.bytes);
  assert.equal(sheets[0].rows[0][0].startsWith("'=HYPERLINK"), true);

  const htmlOut = await exportDocumentAsFormat({
    format: 'html',
    baseFileName: '<script>x</script>.pdf',
    pages,
    textRunsByPage,
    annotations: [],
    formFields: [],
    formValues: {},
  });
  const htmlText = decoder.decode(htmlOut.bytes);
  assert.doesNotMatch(htmlText, /<script>alert\(1\)<\/script>/i);
  assert.doesNotMatch(htmlText, /<img src=x onerror=/i);
  assert.match(htmlText, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('sanitizeDownloadFilename strips path traversal and control characters cleanly', () => {
  assert.equal(sanitizeDownloadFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeDownloadFilename('..\\..\\secret.pdf'), 'secret.pdf');
  assert.equal(sanitizeDownloadFilename('...hidden.pdf'), 'hidden.pdf');
  assert.equal(sanitizeDownloadFilename('Q4:Report*2026?.pdf'), 'Q4_Report_2026_.pdf');
  assert.equal(sanitizeDownloadFilename('   ', 'fallback.pdf'), 'fallback.pdf');
});

test('readXlsxWorkbook rejects legacy binary .xls cleanly and rejects invalid non-ZIP bytes', async () => {
  const ole2Header = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  await assert.rejects(
    () => readXlsxWorkbook(ole2Header),
    /Legacy binary \.xls/i
  );

  const junk = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05]);
  await assert.rejects(
    () => readXlsxWorkbook(junk),
    /not a valid \.xlsx/i
  );
});

test('partial-overlap redaction scrubs the ENTIRE text run across TXT, MD, HTML, CSV, XLSX, and DOCX (never leaks proportional-font trailing digits like 789)', async () => {
  const ssnRun: ExtractedTextRun = {
    id: 'r-ssn',
    text: 'Taxpayer SSN: 123-45-6789',
    rect: { x: 0.1, y: 0.2, w: 0.4, h: 0.025 },
    fontSizePt: 11,
  };
  // Deliberately cover only ~35% of the run's horizontal width (the exact proportional-font case
  // where naive character-index slicing previously left trailing "789" in exported text!)
  const partialRedaction: PdfAnnotation = {
    id: 'red-partial',
    pageId: 'p1',
    kind: 'redact',
    rect: { x: 0.28, y: 0.198, w: 0.14, h: 0.03 },
    color: '#000000',
  };

  const direct = applyRedactionsToRunText(ssnRun, [partialRedaction]);
  assert.equal(direct.redacted, true);
  assert.equal(direct.text, '[REDACTED]');

  const pages: PdfPageItem[] = [
    { id: 'p1', sourceId: 'src1', sourcePageIndex: 0, rotation: 0, widthPt: 612, heightPt: 792 },
  ];
  const textRunsByPage: Record<string, ExtractedTextRun[]> = {
    'p1:0': [
      {
        id: 'r-hdr',
        text: 'Public Summary Header',
        rect: { x: 0.1, y: 0.08, w: 0.35, h: 0.03 },
        fontSizePt: 14,
      },
      ssnRun,
    ],
  };

  const decoder = new TextDecoder();
  for (const fmt of ['txt', 'md', 'html', 'csv'] as const) {
    const out = await exportDocumentAsFormat({
      format: fmt,
      baseFileName: 'Partial-Redact.pdf',
      pages,
      textRunsByPage,
      annotations: [partialRedaction],
      formFields: [],
      formValues: {},
    });
    const decoded = decoder.decode(out.bytes);
    assert.doesNotMatch(decoded, /123|45|6789|789/, `${fmt} leaked partial SSN characters!`);
    assert.match(decoded, /\[REDACTED\]/, `${fmt} missing [REDACTED] marker`);
    assert.match(decoded, /Public Summary Header/, `${fmt} dropped unredacted text`);
  }

  // XLSX
  const xlsxOut = await exportDocumentAsFormat({
    format: 'xlsx',
    baseFileName: 'Partial-Redact.pdf',
    pages,
    textRunsByPage,
    annotations: [partialRedaction],
    formFields: [],
    formValues: {},
  });
  const sheets = await readXlsxWorkbook(xlsxOut.bytes);
  const sheetDump = sheets.flatMap((s) => s.rows.flat()).join('\n');
  assert.doesNotMatch(sheetDump, /123|45|6789|789/, 'XLSX leaked partial SSN characters!');
  assert.match(sheetDump, /\[REDACTED\]/);

  // DOCX
  const docxOut = await exportDocumentAsFormat({
    format: 'docx',
    baseFileName: 'Partial-Redact.pdf',
    pages,
    textRunsByPage,
    annotations: [partialRedaction],
    formFields: [],
    formValues: {},
  });
  const zip = await JSZip.loadAsync(docxOut.bytes);
  const xml = await zip.file('word/document.xml')!.async('string');
  assert.doesNotMatch(xml, /123|45|6789|789/, 'DOCX leaked partial SSN characters!');
  assert.match(xml, /\[REDACTED\]/);
});

test('text exports honor Magic Erase, Move Region repositioning, and moved edit-text origin suppression', async () => {
  const pages: PdfPageItem[] = [
    { id: 'p1', sourceId: 'src1', sourcePageIndex: 0, rotation: 0, widthPt: 612, heightPt: 792 },
  ];

  const textRunsByPage: Record<string, ExtractedTextRun[]> = {
    'p1:0': [
      {
        id: 'r-erased',
        text: 'MAGIC_ERASED_SECRET_LINE',
        rect: { x: 0.1, y: 0.1, w: 0.4, h: 0.025 },
        fontSizePt: 11,
      },
      {
        id: 'r-moved',
        text: 'MOVED_CLAUSE_ALPHA',
        rect: { x: 0.1, y: 0.2, w: 0.35, h: 0.025 },
        fontSizePt: 11,
      },
      {
        id: 'r-anchor',
        text: 'MIDDLE_ANCHOR_LINE',
        rect: { x: 0.1, y: 0.4, w: 0.35, h: 0.025 },
        fontSizePt: 11,
      },
      {
        id: 'r-edited-old',
        text: 'STALE_PRE_MOVE_EDIT_TEXT',
        rect: { x: 0.1, y: 0.55, w: 0.35, h: 0.025 },
        fontSizePt: 11,
      },
    ],
  };

  const annotations: PdfAnnotation[] = [
    // Magic Erase patch covering r-erased
    {
      id: 'ann-erase-1234',
      pageId: 'p1',
      kind: 'image',
      isMagicErase: true,
      rect: { x: 0.09, y: 0.095, w: 0.42, h: 0.035 },
      color: '#111827',
      imageDataUrl: 'data:image/png;base64,AA==',
    },
    // Move Region lifting r-moved from y=0.20 down to y=0.75 (below MIDDLE_ANCHOR_LINE)
    {
      id: 'move-1',
      pageId: 'p1',
      kind: 'move-region',
      originRect: { x: 0.09, y: 0.195, w: 0.37, h: 0.035 },
      rect: { x: 0.09, y: 0.745, w: 0.37, h: 0.035 },
      color: '#111827',
      imageDataUrl: 'data:image/png;base64,AA==',
      backdropDataUrl: 'data:image/png;base64,AA==',
    },
    // Moved edit-text that originated at y=0.55 and was dragged to y=0.85
    {
      id: 'edit-moved-1',
      pageId: 'p1',
      kind: 'edit-text',
      originRect: { x: 0.1, y: 0.55, w: 0.35, h: 0.025 },
      rect: { x: 0.1, y: 0.85, w: 0.35, h: 0.025 },
      text: 'UPDATED_MOVED_CLAUSE',
      originalText: 'STALE_PRE_MOVE_EDIT_TEXT',
      color: '#111827',
    },
  ];

  const txtOut = await exportDocumentAsFormat({
    format: 'txt',
    baseFileName: 'EraseMove.pdf',
    pages,
    textRunsByPage,
    annotations,
    formFields: [],
    formValues: {},
  });
  const txt = new TextDecoder().decode(txtOut.bytes);

  assert.doesNotMatch(txt, /MAGIC_ERASED_SECRET_LINE/, 'Magic-erased text leaked into TXT export');
  assert.doesNotMatch(txt, /STALE_PRE_MOVE_EDIT_TEXT/, 'Old text at moved edit-text originRect leaked');
  assert.match(txt, /UPDATED_MOVED_CLAUSE/);

  // Verify MOVED_CLAUSE_ALPHA moved AFTER MIDDLE_ANCHOR_LINE in reading order!
  const anchorIdx = txt.indexOf('MIDDLE_ANCHOR_LINE');
  const movedIdx = txt.indexOf('MOVED_CLAUSE_ALPHA');
  assert.ok(anchorIdx >= 0 && movedIdx > anchorIdx, 'Moved text must appear at its new position after MIDDLE_ANCHOR_LINE');

  // Now also verify that redacting the destination of a move-region scrubs the moved text!
  const redactedDestOut = await exportDocumentAsFormat({
    format: 'txt',
    baseFileName: 'EraseMoveRedact.pdf',
    pages,
    textRunsByPage,
    annotations: [
      ...annotations,
      {
        id: 'red-dest',
        pageId: 'p1',
        kind: 'redact',
        rect: { x: 0.08, y: 0.74, w: 0.4, h: 0.04 },
        color: '#000000',
      },
    ],
    formFields: [],
    formValues: {},
  });
  const redactedDestTxt = new TextDecoder().decode(redactedDestOut.bytes);
  assert.doesNotMatch(redactedDestTxt, /MOVED_CLAUSE_ALPHA/, 'Redacted moved text leaked!');
  assert.match(redactedDestTxt, /\[REDACTED\]/);
});


