import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  clampBlankPageCount,
  computeBlankPageDimensionsPt,
  createBlankPdfBytes,
  sanitizeBlankDocumentFileName,
} from './blankDocument';

describe('blankDocument', () => {
  it('computes accurate portrait and landscape dimensions for standard presets', () => {
    const letterP = computeBlankPageDimensionsPt({ preset: 'letter', orientation: 'portrait' });
    assert.deepEqual(letterP, { widthPt: 612, heightPt: 792 });

    const letterL = computeBlankPageDimensionsPt({ preset: 'letter', orientation: 'landscape' });
    assert.deepEqual(letterL, { widthPt: 792, heightPt: 612 });

    const a4P = computeBlankPageDimensionsPt({ preset: 'a4', orientation: 'portrait' });
    assert.equal(Math.round(a4P.widthPt), 595);
    assert.equal(Math.round(a4P.heightPt), 842);

    const slideL = computeBlankPageDimensionsPt({ preset: 'slide-16-9', orientation: 'landscape' });
    assert.deepEqual(slideL, { widthPt: 960, heightPt: 540 });
  });

  it('converts custom inches, millimeters, and points and clamps extremes safely', () => {
    const inSize = computeBlankPageDimensionsPt({
      preset: 'custom',
      orientation: 'portrait',
      customWidth: 5,
      customHeight: 7,
      customUnit: 'in',
    });
    assert.deepEqual(inSize, { widthPt: 360, heightPt: 504 });

    const mmSize = computeBlankPageDimensionsPt({
      preset: 'custom',
      orientation: 'portrait',
      customWidth: 210,
      customHeight: 297,
      customUnit: 'mm',
    });
    assert.equal(Math.round(mmSize.widthPt), 595);
    assert.equal(Math.round(mmSize.heightPt), 842);

    const clamped = computeBlankPageDimensionsPt({
      preset: 'custom',
      orientation: 'portrait',
      customWidth: 0.2,
      customHeight: 99999,
      customUnit: 'in',
    });
    assert.deepEqual(clamped, { widthPt: 72, heightPt: 2400 });
  });

  it('sanitizes filenames and clamps page counts safely', () => {
    assert.equal(sanitizeBlankDocumentFileName('  Project Notes  '), 'Project Notes.pdf');
    assert.equal(sanitizeBlankDocumentFileName('meeting.PDF'), 'meeting.PDF');
    assert.equal(sanitizeBlankDocumentFileName('   '), 'Untitled-Document.pdf');
    assert.equal(sanitizeBlankDocumentFileName('bad/name:file*?.pdf'), 'badnamefile.pdf');
    assert.equal(clampBlankPageCount(0), 1);
    assert.equal(clampBlankPageCount(999), 50);
    assert.equal(clampBlankPageCount(4.6), 5);
  });

  it('creates valid multi-page vector PDFs across all paper styles', async () => {
    for (const paperStyle of ['plain', 'lined', 'dot-grid', 'graph-grid', 'cream'] as const) {
      const result = await createBlankPdfBytes({
        preset: 'a4',
        orientation: paperStyle === 'graph-grid' ? 'landscape' : 'portrait',
        paperStyle,
        pageCount: 2,
        fileName: `notes-${paperStyle}`,
      });

      assert.equal(result.fileName, `notes-${paperStyle}.pdf`);
      assert.equal(result.pageCount, 2);
      assert.ok(result.bytes.byteLength > 200);

      const loaded = await PDFDocument.load(result.bytes);
      assert.equal(loaded.getPageCount(), 2);
      const p0 = loaded.getPage(0).getSize();
      if (paperStyle === 'graph-grid') {
        assert.ok(p0.width > p0.height, 'landscape page should be wider than tall');
      } else {
        assert.ok(p0.height > p0.width, 'portrait page should be taller than wide');
      }
    }
  });
});
