# FolioPDF

**Live app: [FPDF – Free PDF Editor, No Upload](https://fpdf.studyguide.net/)**

100% client-side PDF and screenshot editor running entirely in browser memory and WebAssembly — zero server uploads, zero accounts, zero watermarks.

## Core Capabilities

- **Permanent Redaction Burn-In**: Rasterizes redacted pages at 2x, strips cross-page PDF object references (`/Dest`, `/GoTo`, `/AA`, `/B`, `/Next`), scrubs document metadata, and replaces overlapping text runs fail-closed across TXT, MD, HTML, CSV, XLSX, and DOCX exports.
- **Local WebAssembly Engines (Off-Thread Worker)**:
  - **QPDF WASM**: Lossless vector PDF decryption/unlock, lossless object-stream/Flate optimization, and fail-closed AES-256 password encryption.
  - **Rust OxiPNG & MozJPEG WASM**: Off-thread PNG and JPEG encoding with vector-smart PDF compression (keeps pure-vector text crisp while compressing scan/photo pages).
  - **ONNX Runtime Web (WASM)**: Optional, on-demand local OCR (OCRia-nano 1.5 / PP-OCRv5) and MI-GAN v2 Magic Erase — pinned to immutable Hugging Face commit hashes with fail-closed SHA-256 checksum verification before caching or execution.
- **Full Document Toolkit**: Inline PDF & screenshot text editing, interactive AcroForm filling & flattening, signatures, merge/split/reorder/rotate/crop, and multi-format conversion (PDF, DOCX, XLSX, CSV, HTML, Markdown, TXT, PNG, JPG, ZIP).

## Quick Start

```bash
npm install
npm run dev
```

## Testing & Verification

```bash
# Typecheck
npm run lint

# Run unit & security regression tests
npx --yes tsx --test src/pdf/*.test.ts src/wasm/*.test.ts src/ai/*.test.ts src/site/*.test.ts

# Production build (defaults to https://fpdf.studyguide.net; override via SITE_URL if needed)
SITE_URL=https://fpdf.studyguide.net npm run build
```

## Deployment (Cloudflare Pages / Vercel / Netlify)

1. The build defaults to `https://fpdf.studyguide.net` (or set `SITE_URL` in your hosting dashboard to override) so pre-rendered canonical tags, `og:image`, `sitemap.xml`, `robots.txt`, `llms.txt`, and `llms-full.txt` emit absolute URLs automatically.
2. Build command: `npm run build`, publish directory: `dist`.
3. Strict security headers (including a zero-upload `Content-Security-Policy` that restricts outbound fetches strictly to `'self'` and pinned Hugging Face model hosts) are preconfigured in `public/_headers` (Cloudflare Pages / Netlify) and `vercel.json` (Vercel).

## License

MIT — see [LICENSE](./LICENSE).
