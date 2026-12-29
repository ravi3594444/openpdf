import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, rgb } from 'pdf-lib';
import { buildExportedPdf, flattenFormValuesIntoPdfBytes, inspectPdfSource } from './pdfEngine';
import { needsUnicodePdfFallback, sanitizeForPdfWinAnsi } from './documentFormats';
import { buildBatchReplaceAnnotations, findBatchMatches } from './batchOperations';
import { classifyPdfPasswordError, isPdfEncryptedBytes } from './pdfUnlock';
import type { ExtractedTextRun, PdfAnnotation, PdfPageItem } from './types';

// Valid minimal 1×1 transparent PNG for testing renderUnicodeTextPatch embedding in Node
const TINY_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
  )
);

test('AcroForm: inspects and flattens PDFDropdown, PDFRadioGroup, PDFTextField, and PDFCheckBox', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const form = doc.getForm();

  const nameField = form.createTextField('applicant_name');
  nameField.addToPage(page, { x: 50, y: 700, width: 200, height: 24 });

  const agreeField = form.createCheckBox('agree_terms');
  agreeField.addToPage(page, { x: 50, y: 660, width: 16, height: 16 });

  const countryField = form.createDropdown('country_select');
  countryField.addOptions(['United States', 'India', 'Germany']);
  countryField.addToPage(page, { x: 50, y: 610, width: 180, height: 24 });

  const planField = form.createRadioGroup('billing_plan');
  planField.addOptionToPage('Monthly', page, { x: 50, y: 560, width: 16, height: 16 });
  planField.addOptionToPage('Annual', page, { x: 140, y: 560, width: 16, height: 16 });

  const bytes = await doc.save();
  const inspected = await inspectPdfSource(bytes);

  assert.equal(inspected.formFields.length, 4);
  const dropdown = inspected.formFields.find((f) => f.name === 'country_select');
  const radio = inspected.formFields.find((f) => f.name === 'billing_plan');

  assert.equal(dropdown?.type, 'dropdown');
  assert.deepEqual(dropdown?.options, ['United States', 'India', 'Germany']);
  assert.ok(dropdown?.rect && dropdown.pageIndex === 0);

  assert.equal(radio?.type, 'radio');
  assert.deepEqual(radio?.options, ['Monthly', 'Annual']);
  assert.equal(radio?.optionWidgets?.length, 2);
  assert.equal(radio?.optionWidgets?.[0]?.value, 'Monthly');
  assert.equal(radio?.optionWidgets?.[1]?.value, 'Annual');

  // Flatten all 4 fields into exported bytes and confirm 0 unflattened fields remain
  const flattened = await flattenFormValuesIntoPdfBytes(bytes, {
    applicant_name: 'Priya Nair',
    agree_terms: true,
    country_select: 'India',
    billing_plan: 'Annual',
  });
  const after = await inspectPdfSource(flattened);
  assert.equal(after.pageCount, 1);
  assert.equal(after.formFields.length, 0);
});

test('Export Fidelity: preserves Euro/TM in WinAnsi and invokes HiDPI Unicode fallback for ₹/Hindi/CJK', async () => {
  assert.equal(sanitizeForPdfWinAnsi('Total: €1,250™'), 'Total: €1,250™');
  assert.equal(needsUnicodePdfFallback('Invoice €1,250 — Acme™'), false);
  assert.equal(needsUnicodePdfFallback('Total: ₹50,000'), true);
  assert.equal(needsUnicodePdfFallback('नमस्ते दुनिया'), true);
  assert.equal(needsUnicodePdfFallback('東京本社'), true);

  const srcDoc = await PDFDocument.create();
  srcDoc.addPage([612, 792]);
  const srcBytes = await srcDoc.save();

  const pageItem: PdfPageItem = {
    id: 'p0',
    sourceId: 'src-1',
    sourcePageIndex: 0,
    rotation: 0,
    widthPt: 612,
    heightPt: 792,
  };

  const unicodeCalls: string[] = [];
  const annotations: PdfAnnotation[] = [
    {
      id: 'italic-aligned',
      pageId: 'p0',
      kind: 'text',
      rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.06 },
      text: 'Centered Italic €250',
      fontSize: 14,
      fontFamily: 'serif',
      fontWeight: 'bold',
      fontStyle: 'italic',
      textAlign: 'center',
      color: '#111827',
    },
    {
      id: 'unicode-inr',
      pageId: 'p0',
      kind: 'text',
      rect: { x: 0.1, y: 0.22, w: 0.4, h: 0.06 },
      text: 'Amount: ₹50,000 (नमस्ते)',
      fontSize: 13,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
    },
  ];

  const outBytes = await buildExportedPdf({
    pages: [pageItem],
    sourceFiles: { 'src-1': srcBytes },
    annotations,
    metadata: { title: '', author: '', subject: '', creator: '', producer: '', keywords: '' },
    scrubMetadata: true,
    renderUnicodeTextPatch: async ({ annotation }) => {
      unicodeCalls.push(annotation.id);
      return { bytes: TINY_PNG_BYTES, isPng: true };
    },
  });

  // Only the non-WinAnsi annotation triggers the Unicode raster patch; € italic stays crisp vector text!
  assert.deepEqual(unicodeCalls, ['unicode-inr']);
  const reloaded = await PDFDocument.load(outBytes);
  assert.equal(reloaded.getPageCount(), 1);
  // Confirm Helvetica/Times BoldItalic font object is actually embedded cleanly without throwing
  assert.ok(outBytes.byteLength > srcBytes.byteLength);
});

test('Batch Find & Replace: replaces across pages atomically, handles special chars, skips redacted runs, and updates search matches', () => {
  const pages: PdfPageItem[] = [
    { id: 'p1', sourceId: 's1', sourcePageIndex: 0, rotation: 0, widthPt: 612, heightPt: 792 },
    { id: 'p2', sourceId: 's1', sourcePageIndex: 1, rotation: 0, widthPt: 612, heightPt: 792 },
  ];

  const textRunsByPage: Record<string, ExtractedTextRun[]> = {
    'p1:0': [
      {
        id: 'r1',
        text: 'Agreement with Northwind Systems Inc. ($100.00)',
        rect: { x: 0.08, y: 0.12, w: 0.55, h: 0.024 },
        fontSizePt: 11,
        fontFamily: 'sans',
        fontWeight: 'bold',
        fontStyle: 'normal',
      },
      {
        id: 'r2',
        text: 'Redacted Northwind account line',
        rect: { x: 0.08, y: 0.3, w: 0.4, h: 0.024 },
        fontSizePt: 11,
        fontFamily: 'mono',
        fontWeight: 'normal',
        fontStyle: 'normal',
      },
    ],
    'p2:0': [
      {
        id: 'r3',
        text: 'Payable to northwind billing desk',
        rect: { x: 0.08, y: 0.2, w: 0.42, h: 0.024 },
        fontSizePt: 10.5,
        fontFamily: 'serif',
        fontWeight: 'normal',
        fontStyle: 'italic',
      },
    ],
  };

  const existingAnnotations: PdfAnnotation[] = [
    {
      id: 'red-1',
      pageId: 'p1',
      kind: 'redact',
      rect: { x: 0.07, y: 0.295, w: 0.42, h: 0.032 },
      color: '#000000',
    },
  ];

  const replaced = buildBatchReplaceAnnotations({
    pages,
    textRunsByPage,
    existingAnnotations,
    query: 'Northwind',
    replacement: 'Acme $& Corp',
    caseSensitive: false,
    nowSeed: 1000,
  });

  // Should replace p1/r1 and p2/r3, skipping redacted p1/r2
  assert.equal(replaced.replacedOccurrences, 2);
  assert.equal(replaced.affectedItems, 2);
  assert.deepEqual(replaced.affectedPageIds, ['p1', 'p2']);

  const p1Edit = replaced.nextAnnotations.find((a) => a.pageId === 'p1' && a.kind === 'edit-text');
  const p2Edit = replaced.nextAnnotations.find((a) => a.pageId === 'p2' && a.kind === 'edit-text');
  assert.equal(p1Edit?.text, 'Agreement with Acme $& Corp Systems Inc. ($100.00)');
  assert.equal(p1Edit?.fontWeight, 'bold');
  assert.equal(p2Edit?.text, 'Payable to Acme $& Corp billing desk');
  assert.equal(p2Edit?.fontFamily, 'serif');
  assert.equal(p2Edit?.fontStyle, 'italic');

  // Searching after Replace All finds "Acme $& Corp" across both pages and 0 stale "Northwind" matches!
  const afterNewMatches = findBatchMatches({
    pages,
    textRunsByPage,
    annotations: replaced.nextAnnotations,
    query: 'Acme $& Corp',
    patternPreset: null,
  });
  assert.equal(afterNewMatches.length, 2);

  const afterOldMatches = findBatchMatches({
    pages,
    textRunsByPage,
    annotations: replaced.nextAnnotations,
    query: 'Northwind',
    patternPreset: null,
  });
  assert.equal(afterOldMatches.length, 0);

  // Chained Find & Replace on already-edited annotations updates in-place cleanly
  const chained = buildBatchReplaceAnnotations({
    pages,
    textRunsByPage,
    existingAnnotations: replaced.nextAnnotations,
    query: 'Acme $& Corp',
    replacement: 'Helios',
    caseSensitive: true,
    nowSeed: 2000,
  });
  assert.equal(chained.replacedOccurrences, 2);
  assert.equal(
    chained.nextAnnotations.filter((a) => a.kind === 'edit-text').length,
    2,
    'Should update existing edit-text annotations in-place without duplicating overlays'
  );
  assert.ok(
    chained.nextAnnotations.some((a) => a.text === 'Payable to Helios billing desk')
  );
});

test('Password PDF detection & error classification handles normal PDFs and PasswordException codes cleanly', async () => {
  const plainDoc = await PDFDocument.create();
  const p = plainDoc.addPage([300, 300]);
  p.drawText('Unencrypted', { x: 20, y: 200, size: 12, color: rgb(0, 0, 0) });
  const plainBytes = await plainDoc.save();

  assert.equal(await isPdfEncryptedBytes(plainBytes), false);
  assert.equal(
    classifyPdfPasswordError({ name: 'PasswordException', code: 1, message: 'No password given' }),
    'need-password'
  );
  assert.equal(
    classifyPdfPasswordError({ name: 'PasswordException', code: 2, message: 'Incorrect Password' }),
    'incorrect-password'
  );
  assert.equal(
    classifyPdfPasswordError(new Error('Input document to PDFDocument.load is encrypted')),
    'need-password'
  );
  assert.equal(classifyPdfPasswordError(new Error('Invalid PDF structure')), 'other');
});
