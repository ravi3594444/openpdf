import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  computeInkBounds,
  getDisplayDimensions,
  normalizedPointToPdfPoint,
  normalizedRectToPdfPoints,
  normalizeRectFromDrag,
  parseHexColor,
  reorderItems,
  rotateClockwise,
} from './coordinates';
import {
  buildExportedPdf,
  buildPdfFromImages,
  createSampleContractPdf,
  flattenFormValuesIntoPdfBytes,
  inspectPdfSource,
} from './pdfEngine';
import type { PdfAnnotation, PdfPageItem } from './types';

test('normalizedRectToPdfPoints converts top-left normalized coords to bottom-left PDF points', () => {
  const topLeftBox = normalizedRectToPdfPoints({ x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, 600, 800);
  assert.equal(Math.round(topLeftBox.x), 60);
  assert.equal(Math.round(topLeftBox.width), 120);
  assert.equal(Math.round(topLeftBox.height), 80);
  // Top y=0.1, bottom y=0.2 => PDF y = 800 - 160 = 640
  assert.equal(Math.round(topLeftBox.y), 640);

  const pt = normalizedPointToPdfPoint({ x: 0.5, y: 0.25 }, 600, 800);
  assert.equal(pt.x, 300);
  assert.equal(pt.y, 600);
});

test('normalizeRectFromDrag handles reverse drag directions cleanly', () => {
  const rect = normalizeRectFromDrag({ x: 0.8, y: 0.7 }, { x: 0.2, y: 0.3 });
  assert.ok(Math.abs(rect.x - 0.2) < 1e-6);
  assert.ok(Math.abs(rect.y - 0.3) < 1e-6);
  assert.ok(Math.abs(rect.w - 0.6) < 1e-6);
  assert.ok(Math.abs(rect.h - 0.4) < 1e-6);
});

test('rotation, ink bounds, color parsing, and page reordering work deterministically', () => {
  assert.equal(rotateClockwise(0), 90);
  assert.equal(rotateClockwise(270), 0);
  assert.deepEqual(getDisplayDimensions(612, 792, 90), { width: 792, height: 612 });
  assert.deepEqual(getDisplayDimensions(612, 792, 180), { width: 612, height: 792 });

  const bounds = computeInkBounds([
    { x: 0.1, y: 0.2 },
    { x: 0.5, y: 0.6 },
  ]);
  assert.ok(Math.abs(bounds.x - 0.1) < 1e-6);
  assert.ok(Math.abs(bounds.w - 0.4) < 1e-6);

  const blue = parseHexColor('#1D4ED8');
  assert.ok(blue.b > 0.8 && blue.r < 0.2);

  assert.deepEqual(reorderItems(['p1', 'p2', 'p3'], 2, 0), ['p3', 'p1', 'p2']);
});

test('createSampleContractPdf creates a valid 3-page PDF with inspectable metadata and AcroForm fields', async () => {
  const bytes = await createSampleContractPdf();
  assert.ok(bytes.length > 2000);

  const info = await inspectPdfSource(bytes);
  assert.equal(info.pageCount, 3);
  assert.equal(info.pageDimensions[0].widthPt, 612);
  assert.equal(info.pageDimensions[0].heightPt, 792);
  assert.ok(info.metadata.author.includes('Elena Rostova'));
  assert.equal(info.formFields.length, 2);
  assert.equal(info.formFields[0].name, 'client_representative');
  assert.equal(info.formFields[1].type, 'checkbox');
});

test('buildExportedPdf merges, reorders, embeds annotations/stamps/forms, and scrubs metadata cleanly', async () => {
  const sampleBytes = await createSampleContractPdf();
  const pages: PdfPageItem[] = [
    { id: 'p-2', sourceId: 'src-1', sourcePageIndex: 1, rotation: 90, widthPt: 612, heightPt: 792 },
    { id: 'p-blank', sourceId: 'blank', sourcePageIndex: -1, rotation: 0, widthPt: 612, heightPt: 792 },
    { id: 'p-3', sourceId: 'src-1', sourcePageIndex: 2, rotation: 0, widthPt: 612, heightPt: 792 },
  ];

  const annotations: PdfAnnotation[] = [
    {
      id: 'a-1',
      pageId: 'p-3',
      kind: 'edit-text',
      rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.04 },
      text: 'Corrected Contract Title',
      color: '#111827',
      backgroundColor: '#FFFFFF',
      fontSize: 12,
    },
    {
      id: 'a-2',
      pageId: 'p-blank',
      kind: 'check',
      rect: { x: 0.2, y: 0.2, w: 0.03, h: 0.03 },
      color: '#15803D',
    },
    {
      id: 'a-3',
      pageId: 'p-blank',
      kind: 'cross',
      rect: { x: 0.3, y: 0.2, w: 0.03, h: 0.03 },
      color: '#DC2626',
    },
  ];

  const exported = await buildExportedPdf({
    pages,
    sourceFiles: { 'src-1': sampleBytes },
    annotations,
    formValues: {
      client_representative: 'Jordan Lee',
      terms_accepted: true,
    },
    metadata: {
      title: 'Keep Me Not',
      author: 'Sensitive Author',
      subject: '',
      creator: '',
      producer: '',
      keywords: '',
    },
    scrubMetadata: true,
  });

  const reloaded = await PDFDocument.load(exported);
  assert.equal(reloaded.getPageCount(), 3);
  assert.equal(reloaded.getPage(0).getRotation().angle, 90);
  // Metadata scrubbed cleanly
  assert.equal(reloaded.getAuthor() || '', '');
  assert.equal(reloaded.getTitle() || '', '');
});

test('buildPdfFromImages converts local PNG bytes into a clean single-page PDF', async () => {
  // 1x1 valid PNG pixel
  const tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const pngBytes = new Uint8Array(Buffer.from(tinyPngBase64, 'base64'));
  const pdfBytes = await buildPdfFromImages([{ bytes: pngBytes, isPng: true }]);
  const doc = await PDFDocument.load(pdfBytes);
  assert.equal(doc.getPageCount(), 1);
  assert.equal(Math.round(doc.getPage(0).getSize().width), 612);
});

test('inspectPdfSource returns AcroForm widget bounds and flattenFormValuesIntoPdfBytes bakes values', async () => {
  const sampleBytes = await createSampleContractPdf();
  const info = await inspectPdfSource(sampleBytes);
  const repField = info.formFields.find((f) => f.name === 'client_representative');
  const checkField = info.formFields.find((f) => f.name === 'terms_accepted');
  assert.ok(repField && repField.rect);
  assert.equal(repField.pageIndex, 2);
  assert.ok(repField.rect.w > 0.3 && repField.rect.h > 0.02);
  assert.ok(checkField && checkField.rect);
  assert.equal(checkField.pageIndex, 2);

  const flattened = await flattenFormValuesIntoPdfBytes(sampleBytes, {
    client_representative: 'Maya Lin',
    terms_accepted: true,
  });
  const reloaded = await PDFDocument.load(flattened);
  assert.equal(reloaded.getForm().getFields().length, 0);
});

test('buildExportedPdf embeds gradient backdropDataUrl behind edit-text annotations cleanly', async () => {
  const tinyPngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const pages: PdfPageItem[] = [
    { id: 'p-1', sourceId: 'blank', sourcePageIndex: -1, rotation: 0, widthPt: 612, heightPt: 792 },
  ];
  const annotations: PdfAnnotation[] = [
    {
      id: 'edit-grad-1',
      pageId: 'p-1',
      kind: 'edit-text',
      rect: { x: 0.1, y: 0.12, w: 0.4, h: 0.05 },
      text: 'FINAL RECEIPT',
      fontSize: 18,
      fontFamily: 'sans',
      fontWeight: 'bold',
      color: '#FDE047',
      backgroundColor: '#1E3A8A',
      backdropDataUrl: tinyPngDataUrl,
    },
    {
      id: 'edit-ocr-patch-1',
      pageId: 'p-1',
      kind: 'edit-text',
      rect: { x: 0.1, y: 0.25, w: 0.36, h: 0.04 },
      text: 'INVOICE #9099',
      fontSize: 16,
      fontFamily: 'sans',
      fontWeight: 'bold',
      color: '#DC2626',
      backgroundColor: '#FFFFFF',
      isOcrEdit: true,
      renderedPatchDataUrl: tinyPngDataUrl,
    },
  ];

  const exported = await buildExportedPdf({
    pages,
    sourceFiles: {},
    annotations,
    metadata: { title: '', author: '', subject: '', creator: '', producer: '', keywords: '' },
    scrubMetadata: true,
  });
  const reloaded = await PDFDocument.load(exported);
  assert.equal(reloaded.getPageCount(), 1);
  assert.ok(exported.length > 800);
});

