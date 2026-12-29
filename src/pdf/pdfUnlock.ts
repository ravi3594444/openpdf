import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument } from 'pdf-lib';
import type { ExtractedTextRun } from './types';
import { groupTextFragmentsIntoBlocks, type RawPdfTextFragment } from './textLayout';

export type PdfPasswordErrorKind = 'need-password' | 'incorrect-password' | 'other';

/**
 * Classifies pdf.js PasswordException and generic encryption errors deterministically.
 */
export function classifyPdfPasswordError(err: unknown): PdfPasswordErrorKind {
  if (!err) return 'other';
  const obj = err as { name?: string; code?: number; message?: string };
  if (obj.name === 'PasswordException') {
    // pdfjs-dist PasswordResponses: NEED_PASSWORD = 1, INCORRECT_PASSWORD = 2
    if (obj.code === 2) return 'incorrect-password';
    return 'need-password';
  }
  const msg = (obj.message || (typeof err === 'string' ? err : '')).toLowerCase();
  if (msg.includes('incorrect password') || msg.includes('wrong password')) {
    return 'incorrect-password';
  }
  if (
    msg.includes('password') ||
    msg.includes('encrypted') ||
    msg.includes('encryption')
  ) {
    return 'need-password';
  }
  return 'other';
}

/**
 * Fast local check to determine whether a PDF carries encryption (either owner-only
 * permissions restrictions or a user open password).
 */
export async function isPdfEncryptedBytes(bytes: Uint8Array): Promise<boolean> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    return Boolean(doc.isEncrypted);
  } catch (err) {
    return classifyPdfPasswordError(err) !== 'other';
  }
}

export interface LocalPdfUnlockResult {
  unlockedBytes: Uint8Array;
  pageCount: number;
  /** Pre-extracted selectable text runs indexed by 0-based page index so unlocked PDFs stay searchable & editable */
  preExtractedTextRunsByPageIndex: Record<number, ExtractedTextRun[]>;
}

/**
 * Unlocks an encrypted PDF 100% locally in browser RAM using pdf.js (never uploading
 * the file or password anywhere), rebuilding a clean unencrypted PDF via pdf-lib while
 * preserving exact page dimensions and extracted text runs for Find/Replace/Edit/Redact.
 */
export async function unlockEncryptedPdfLocally(params: {
  bytes: Uint8Array;
  password?: string;
  onProgress?: (currentPage: number, totalPages: number) => void;
}): Promise<LocalPdfUnlockResult> {
  const { bytes, password = '', onProgress } = params;

  // Path 1 (Preferred): True lossless vector decryption via QPDF WebAssembly.
  // Preserves crisp native fonts, selectable text, AcroForm fields, and vector paths with zero rasterization.
  try {
    const { decryptPdfLosslessWithQpdfWasm } = await import('../wasm/qpdfEngine');
    const qpdfRes = await decryptPdfLosslessWithQpdfWasm({ bytes, password });
    if (qpdfRes.ok) {
      const verified = await PDFDocument.load(qpdfRes.bytes, { ignoreEncryption: false });
      const pageCount = verified.getPageCount();
      if (pageCount > 0) {
        onProgress?.(pageCount, pageCount);
        return {
          unlockedBytes: qpdfRes.bytes,
          pageCount,
          preExtractedTextRunsByPageIndex: {},
        };
      }
      qpdfRes.bytes.fill(0);
    } else if (qpdfRes.reason === 'invalid-password') {
      const err = new Error('Incorrect password') as Error & { name: string; code: number };
      err.name = 'PasswordException';
      err.code = password ? 2 : 1;
      throw err;
    }
  } catch (err) {
    if (classifyPdfPasswordError(err) !== 'other') {
      throw err;
    }
    // Fall through cleanly to pdf.js unlock if QPDF WASM is unavailable or PDF is malformed
  }

  if (typeof document === 'undefined') {
    throw new Error('Local PDF unlocking requires a browser Canvas environment.');
  }

  // Path 2 (Fallback): pdf.js decrypt + crisp HiDPI rebuild while preserving extracted text runs
  // Clone bytes so pdf.js worker transfer never detaches caller buffer (needed for wrong-password retry)
  const cloned = bytes.slice();
  const loadingTask = pdfjsLib.getDocument({ data: cloned, password });
  const pdfDoc = await loadingTask.promise;

  try {
    const outDoc = await PDFDocument.create();
    const numPages = pdfDoc.numPages;
    const preExtractedTextRunsByPageIndex: Record<number, ExtractedTextRun[]> = {};

    for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
      onProgress?.(pageNum, numPages);
      const page = await pdfDoc.getPage(pageNum);
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        const widthPt = Math.max(72, baseViewport.width);
        const heightPt = Math.max(72, baseViewport.height);

        // Extract original selectable text runs while decrypted so Find/Replace/Edit work seamlessly!
        try {
          const textContent = await page.getTextContent();
          const fragments: RawPdfTextFragment[] = [];
          const styles = (textContent.styles ?? {}) as Record<
            string,
            { fontFamily?: string; ascent?: number; descent?: number }
          >;
          for (const rawItem of textContent.items) {
            if (!('str' in rawItem) || !rawItem.str || !rawItem.str.trim()) continue;
            const tx = pdfjsLib.Util.transform(baseViewport.transform, rawItem.transform);
            const fontSizePt = Math.max(5, Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 11);
            const styleInfo = styles[rawItem.fontName];
            const fontLabel = `${rawItem.fontName || ''} ${styleInfo?.fontFamily || ''}`.toLowerCase();
            const isMonospaceHint = fontLabel.includes('courier') || fontLabel.includes('mono');
            const isBoldHint =
              fontLabel.includes('bold') || fontLabel.includes('black') || fontLabel.includes('heavy');
            const isItalicHint = fontLabel.includes('italic') || fontLabel.includes('oblique');
            const xPt = tx[4];
            const baselineYPt = tx[5];
            const hPt = Math.max(fontSizePt * 1.12, Math.abs(rawItem.height || fontSizePt));
            const topYPt = baselineYPt - fontSizePt * 0.88;
            const wPt = Math.max(4, rawItem.width || rawItem.str.length * fontSizePt * 0.52);

            fragments.push({
              text: rawItem.str,
              rect: {
                x: Math.max(0, Math.min(1, xPt / widthPt)),
                y: Math.max(0, Math.min(1, topYPt / heightPt)),
                w: Math.max(0.005, Math.min(1, wPt / widthPt)),
                h: Math.max(0.008, Math.min(1, hPt / heightPt)),
              },
              fontSizePt,
              fontName: rawItem.fontName,
              baselineY: Math.max(0, Math.min(1, baselineYPt / heightPt)),
              isBoldHint,
              isItalicHint,
              isMonospaceHint,
            });
          }
          if (fragments.length > 0) {
            preExtractedTextRunsByPageIndex[pageNum - 1] = groupTextFragmentsIntoBlocks(
              `unlocked-p${pageNum - 1}`,
              fragments
            );
          }
        } catch {
          // Scanned encrypted PDF with no embedded text layer — continue cleanly
        }

        // Render unlocked page at crisp 2.0× (capped to safe browser memory limit for very large pages)
        const maxSidePx = 2600;
        const rawScale = 2.0;
        const safeScale = Math.min(rawScale, maxSidePx / Math.max(widthPt, heightPt));
        const renderViewport = page.getViewport({ scale: Math.max(1.2, safeScale) });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(renderViewport.width));
        canvas.height = Math.max(1, Math.round(renderViewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable while unlocking PDF.');

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        }).promise;

        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.92)
        );
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        canvas.width = 0;
        canvas.height = 0;

        if (!blob) throw new Error(`Failed to encode unlocked page ${pageNum}.`);
        const jpgBytes = new Uint8Array(await blob.arrayBuffer());
        const embedded = await outDoc.embedJpg(jpgBytes);
        jpgBytes.fill(0);

        const outPage = outDoc.addPage([widthPt, heightPt]);
        outPage.drawImage(embedded, {
          x: 0,
          y: 0,
          width: widthPt,
          height: heightPt,
        });
      } finally {
        page.cleanup();
      }
    }

    const unlockedBytes = await outDoc.save({ useObjectStreams: true });
    return {
      unlockedBytes,
      pageCount: numPages,
      preExtractedTextRunsByPageIndex,
    };
  } finally {
    await pdfDoc.cleanup().catch(() => {});
  }
}
