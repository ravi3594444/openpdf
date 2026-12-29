import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  buildExportedPdf,
  buildPdfFromImages,
  createSampleContractPdf,
  inspectPdfSource,
} from './pdfEngine';
import type { CompressionPreset, PdfAnnotation, PdfPageItem } from './types';

// Valid minimal 1x1 opaque blue PNG data URL for realistic mixed image/patch/backdrop/move-region export stress
const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const VALID_PNG_BYTES = Uint8Array.from(
  Buffer.from(VALID_PNG_DATA_URL.split(',')[1], 'base64')
);

function buildMixedAnnotationsForPage(pageId: string): PdfAnnotation[] {
  return [
    {
      id: `${pageId}-native-edit`,
      pageId,
      kind: 'edit-text',
      rect: { x: 0.1, y: 0.12, w: 0.34, h: 0.04 },
      color: '#0F172A',
      backgroundColor: '#FFFFFF',
      text: 'Updated Executive Clause — Q4 2026',
      fontSize: 13,
      fontFamily: 'sans',
      fontWeight: 'bold',
      fontStyle: 'normal',
      textAlign: 'left',
    },
    {
      id: `${pageId}-ocr-pill`,
      pageId,
      kind: 'edit-text',
      isOcrEdit: true,
      rect: { x: 0.52, y: 0.12, w: 0.3, h: 0.05 },
      originRect: { x: 0.52, y: 0.12, w: 0.14, h: 0.05 },
      color: '#FFFFFF',
      backgroundColor: '#2563EB',
      text: 'Confirm & Pay $980',
      fontSize: 14,
      fontFamily: 'sans',
      fontWeight: 'bold',
      fontStyle: 'normal',
      textAlign: 'center',
      backdropDataUrl: VALID_PNG_DATA_URL,
      renderedPatchDataUrl: VALID_PNG_DATA_URL,
    },
    {
      id: `${pageId}-move-icon`,
      pageId,
      kind: 'move-region',
      rect: { x: 0.72, y: 0.25, w: 0.08, h: 0.08 },
      color: '#0D9488',
      imageDataUrl: VALID_PNG_DATA_URL,
    },
    {
      id: `${pageId}-erase-badge`,
      pageId,
      kind: 'image',
      rect: { x: 0.84, y: 0.1, w: 0.06, h: 0.06 },
      color: '#FFFFFF',
      imageDataUrl: VALID_PNG_DATA_URL,
    },
    {
      id: `${pageId}-redact-ssn`,
      pageId,
      kind: 'redact',
      rect: { x: 0.1, y: 0.28, w: 0.22, h: 0.03 },
      color: '#000000',
    },
    {
      id: `${pageId}-highlight`,
      pageId,
      kind: 'highlight',
      rect: { x: 0.1, y: 0.36, w: 0.4, h: 0.028 },
      color: '#FDE047',
      opacity: 0.35,
    },
    {
      id: `${pageId}-whiteout`,
      pageId,
      kind: 'whiteout',
      rect: { x: 0.55, y: 0.36, w: 0.18, h: 0.03 },
      color: '#FFFFFF',
      backgroundColor: '#FFFFFF',
    },
    {
      id: `${pageId}-rect`,
      pageId,
      kind: 'rect',
      rect: { x: 0.1, y: 0.44, w: 0.24, h: 0.08 },
      color: '#2563EB',
      strokeWidth: 2,
    },
    {
      id: `${pageId}-draw`,
      pageId,
      kind: 'ink',
      rect: { x: 0.4, y: 0.44, w: 0.22, h: 0.09 },
      color: '#DC2626',
      strokeWidth: 2.5,
      points: [
        { x: 0.41, y: 0.46 },
        { x: 0.48, y: 0.51 },
        { x: 0.55, y: 0.45 },
        { x: 0.61, y: 0.52 },
      ],
    },
    {
      id: `${pageId}-sig`,
      pageId,
      kind: 'signature',
      rect: { x: 0.12, y: 0.65, w: 0.24, h: 0.09 },
      color: '#0F172A',
      imageDataUrl: VALID_PNG_DATA_URL,
    },
    {
      id: `${pageId}-img`,
      pageId,
      kind: 'image',
      rect: { x: 0.5, y: 0.65, w: 0.18, h: 0.12 },
      color: '#0F172A',
      imageDataUrl: VALID_PNG_DATA_URL,
    },
    {
      id: `${pageId}-multiline-text`,
      pageId,
      kind: 'text',
      rect: { x: 0.1, y: 0.8, w: 0.45, h: 0.09 },
      color: '#1E293B',
      text: 'Line 1: Approved by Legal\nLine 2: Zero-cloud export check · $12,450.00',
      fontSize: 11,
      fontFamily: 'serif',
      fontWeight: 'normal',
      fontStyle: 'italic',
      textAlign: 'left',
    },
  ];
}

test('Multi-Factor Export Matrix: 24 combinations of mixed sources (PDF + PNG + blank) x 4 rotations x all 12 tools x scrub x compression presets', async () => {
  const contractBytes = await createSampleContractPdf();
  const imgPdfBytes = await buildPdfFromImages([
    { bytes: VALID_PNG_BYTES, isPng: true },
  ]);

  const contractMeta = await inspectPdfSource(contractBytes);
  assert.equal(contractMeta.pageCount, 3);
  assert.ok(contractMeta.formFields.length >= 2);

  const sourceFiles = {
    contract: contractBytes,
    screenshot: imgPdfBytes,
  };

  const rotations: Array<0 | 90 | 180 | 270> = [0, 90, 180, 270];
  const scrubModes = [false, true];
  const presets: CompressionPreset[] = ['original', 'balanced', 'compact'];

  let totalExports = 0;

  for (const rot of rotations) {
    const pages: PdfPageItem[] = [
      {
        id: 'p-contract-1',
        sourceId: 'contract',
        sourcePageIndex: 0,
        widthPt: 612,
        heightPt: 792,
        rotation: rot,
      },
      {
        id: 'p-screenshot-1',
        sourceId: 'screenshot',
        sourcePageIndex: 0,
        widthPt: 792,
        heightPt: 547,
        rotation: ((rot + 90) % 360) as 0 | 90 | 180 | 270,
      },
      {
        id: 'p-blank-1',
        sourceId: 'blank',
        sourcePageIndex: -1,
        widthPt: 612,
        heightPt: 792,
        rotation: rot,
      },
      {
        id: 'p-contract-3-forms',
        sourceId: 'contract',
        sourcePageIndex: 2,
        widthPt: 612,
        heightPt: 792,
        rotation: 0,
      },
    ];

    const annotations: PdfAnnotation[] = [
      ...buildMixedAnnotationsForPage('p-contract-1'),
      ...buildMixedAnnotationsForPage('p-screenshot-1'),
      ...buildMixedAnnotationsForPage('p-blank-1'),
      buildMixedAnnotationsForPage('p-contract-3-forms')[0],
    ];

    const formValues: Record<string, string | boolean> = {};
    for (const f of contractMeta.formFields) {
      formValues[f.name] = f.type === 'checkbox' ? true : 'Jane Doe (VP Finance)';
    }

    for (const scrubMetadata of scrubModes) {
      for (const compressionPreset of presets) {
        const outBytes = await buildExportedPdf({
          pages,
          sourceFiles,
          annotations,
          metadata: {
            title: 'Multi-Factor Stress Deck',
            author: 'Sensitive Author',
            subject: 'Confidential Q4',
            creator: 'FolioPDF Test',
            producer: 'FolioPDF',
            keywords: 'internal',
          },
          scrubMetadata,
          compressionPreset,
          formValues,
          rasterizeRedactedPage: async () => ({
            bytes: VALID_PNG_BYTES,
            isPng: true,
          }),
        });

        assert.ok(outBytes.byteLength > 500, 'exported PDF unexpectedly tiny');
        const parsed = await PDFDocument.load(outBytes);
        assert.equal(
          parsed.getPageCount(),
          pages.length,
          `page count mismatch (rot=${rot}, scrub=${scrubMetadata}, preset=${compressionPreset})`
        );

        if (scrubMetadata) {
          assert.equal(parsed.getAuthor() ?? '', '');
          assert.equal(parsed.getCreator() ?? '', '');
        }

        totalExports++;
      }
    }
  }

  assert.equal(totalExports, 24);
});
