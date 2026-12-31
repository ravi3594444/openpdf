import type { EditorTool, InspectorTab } from '../pdf/types';
import { TOOL_DEEP_GUIDES } from './toolDeepGuides';
import type { EditorialGuideSpec } from './editorialGuides';

export type ToolLandingSlug =
  | 'redact-pdf'
  | 'sign-pdf'
  | 'unlock-pdf'
  | 'edit-screenshot-text'
  | 'find-replace-pdf'
  | 'fill-pdf-form'
  | 'compress-pdf'
  | 'merge-pdf';

export interface SeoFaqItem {
  question: string;
  answer: string;
}

export interface SeoHowToStep {
  title: string;
  detail: string;
}

export interface ToolLandingSpec {
  slug: ToolLandingSlug;
  path: `/${ToolLandingSlug}`;
  navLabel: string;
  title: string;
  description: string;
  h1: string;
  subtitle: string;
  dropzoneTitle: string;
  dropzoneHint: string;
  acceptAttr: string;
  allowMultiple?: boolean;
  ctaLabel: string;
  secondaryCtaLabel?: string;
  /** Target editor tool activated immediately after dropping a file */
  targetTool: EditorTool;
  /** Target inspector tab opened immediately after dropping a file */
  targetInspectorTab?: InspectorTab;
  /** Optional compression preset hint */
  targetCompression?: 'original' | 'balanced' | 'compact';
  highlights: Array<{ title: string; detail: string }>;
  steps: SeoHowToStep[];
  comparisonRows: Array<{ label: string; folio: string; cloud: string }>;
  faqs: SeoFaqItem[];
  relatedSlugs: ToolLandingSlug[];
  priority: string;
}

export const TOOL_LANDING_SPECS: ToolLandingSpec[] = [
  {
    slug: 'redact-pdf',
    path: '/redact-pdf',
    navLabel: 'Redact PDF',
    title: 'Redact PDF Permanently Free — Black Out Text | FolioPDF',
    description:
      'Black out text in a PDF permanently without Adobe Acrobat. Hide SSNs, bank numbers, and confidential info 100% locally with true 2x raster burn-in and zero uploads.',
    h1: 'Redact PDF Permanently — Black Out Text Locally',
    subtitle:
      'Permanently black out or censor sensitive text, SSNs, emails, phone numbers, and account IDs without uploading your file. Exported pages are pixel-burned at 2x so hidden text can never be copied back.',
    dropzoneTitle: 'Drop a PDF to redact permanently',
    dropzoneHint: '100% local in browser RAM · Auto-detects SSN, EIN, emails & account IDs',
    acceptAttr: 'application/pdf,.pdf',
    ctaLabel: 'Select PDF to Redact',
    secondaryCtaLabel: 'Try on Sample Contract',
    targetTool: 'redact',
    targetInspectorTab: 'find',
    highlights: [
      {
        title: 'True 2x Raster Burn-In',
        detail:
          'Unlike fake black rectangles that leave selectable text underneath, FolioPDF rasterizes redacted pages so zero underlying text survives.',
      },
      {
        title: 'Auto-Detect Sensitive Data',
        detail:
          'One-click local regex detectors highlight and redact every SSN, EIN, email, phone number, routing ID, or dollar amount across the entire document.',
      },
      {
        title: 'Metadata & RAM Scrubbing',
        detail:
          'Strip hidden Author, Title, and Creator fields on export and wipe document buffers from memory immediately afterward.',
      },
    ],
    steps: [
      {
        title: 'Open your PDF locally',
        detail: 'Select or drop your PDF above. The file stays strictly inside browser memory and never touches a remote server.',
      },
      {
        title: 'Mark or auto-find sensitive text',
        detail: 'Drag boxes with the Redact tool (R) or use Find & Redact to catch every occurrence across all pages in one click.',
      },
      {
        title: 'Export permanently burned PDF',
        detail: 'Click Export PDF. Redacted pages are permanently pixel-burned and hidden document metadata is stripped cleanly.',
      },
    ],
    comparisonRows: [
      { label: 'File leaves your device?', folio: 'Never (100% local RAM)', cloud: 'Uploaded to third-party servers' },
      { label: 'Underlying text destroyed?', folio: 'Yes — true 2x raster burn-in', cloud: 'Often just a black overlay box' },
      { label: 'Account or paywall?', folio: 'None — completely free', cloud: 'Subscription or daily file limits' },
    ],
    faqs: [
      {
        question: 'Does FolioPDF truly delete redacted text or just cover it with a black box?',
        answer:
          'FolioPDF permanently destroys redacted text. Any page containing a redaction is rasterized into a flat 2x image during export, removing the underlying PDF text layer completely so nothing can be copied, searched, or extracted.',
      },
      {
        question: 'Is it safe to redact legal contracts, tax returns, or medical records here?',
        answer:
          'Yes. All PDF parsing, redaction burn-in, and export happen strictly inside your local browser memory with zero network uploads. You can also enable Auto-Wipe after export to zeroize RAM buffers immediately.',
      },
      {
        question: 'Can I redact the same name or SSN across all pages at once?',
        answer:
          'Yes. Press Ctrl+F, type any term or click a sensitive pattern detector (Emails, SSN / Tax ID, Phone, Acct #, $ Amounts), and click Redact All to mark every match across all pages in a single undoable step.',
      },
    ],
    relatedSlugs: ['unlock-pdf', 'find-replace-pdf', 'sign-pdf'],
    priority: '0.9',
  },
  {
    slug: 'sign-pdf',
    path: '/sign-pdf',
    navLabel: 'Sign PDF',
    title: 'Sign PDF Online Free — Fill & Add Signature | FolioPDF',
    description:
      'Add a handwritten, typed, or uploaded electronic signature to any PDF free with no sign-up or watermark. Fill dates, checkmarks, and forms 100% locally in browser.',
    h1: 'Sign PDF Online Free — Add Signature Without Sign-Up',
    subtitle:
      'Fill and sign any PDF contract, lease, or NDA in seconds without creating an account or uploading your file. Draw, type, or upload your signature and export watermark-free.',
    dropzoneTitle: 'Drop a PDF to sign locally',
    dropzoneHint: 'Draw, type, or upload a signature · Add checkmarks & today’s date',
    acceptAttr: 'application/pdf,.pdf',
    ctaLabel: 'Select PDF to Sign',
    secondaryCtaLabel: 'Try on Sample Contract',
    targetTool: 'sign',
    targetInspectorTab: 'forms',
    highlights: [
      {
        title: 'Draw, Type, or Upload Signature',
        detail:
          'Sketch with smooth ink, type in natural script, or import a photo of your real signature with clean transparent placement.',
      },
      {
        title: 'Fill Dates, Checkmarks & Forms Together',
        detail:
          'Stamp today’s date, crisp checkmarks, and fill interactive PDF form fields in the exact same local session.',
      },
      {
        title: 'Print or Export Immediately',
        detail:
          'Press Ctrl+S to download your signed PDF or Ctrl+P to print the clean signed document directly without browser clutter.',
      },
    ],
    steps: [
      {
        title: 'Load your agreement or form',
        detail: 'Drop any PDF contract, NDA, lease, or onboarding form into the box above. Nothing is uploaded.',
      },
      {
        title: 'Create and stamp your signature',
        detail: 'Draw, type, or upload your signature once, then click anywhere on the document to place and resize it accurately.',
      },
      {
        title: 'Export or print your signed PDF',
        detail: 'Download the signed PDF instantly or press Ctrl+P to print it cleanly directly from FolioPDF.',
      },
    ],
    comparisonRows: [
      { label: 'Sign-up required?', folio: 'No account or email needed', cloud: 'Forced login & trial walls' },
      { label: 'Contract privacy', folio: '100% stays on your device', cloud: 'Stored on remote cloud servers' },
      { label: 'Watermark on free export?', folio: 'Never — clean output', cloud: 'Often adds vendor branding' },
    ],
    faqs: [
      {
        question: 'Can I sign a PDF without creating an account or uploading my contract?',
        answer:
          'Yes. FolioPDF lets you draw, type, or upload a signature and embed it into your PDF strictly inside your browser—no account, no email verification, and zero server uploads.',
      },
      {
        question: 'Does FolioPDF add watermarks to signed PDFs?',
        answer:
          'Never. Exported PDFs contain only your document and your signature, with optional metadata scrubbing turned on by default.',
      },
      {
        question: 'Can I also fill form fields and add today’s date before signing?',
        answer:
          'Yes. Switch to the Fill tool to click interactive PDF text boxes, checkboxes, dropdowns, and radio buttons, or stamp checkmarks and today’s date anywhere on scanned forms.',
      },
    ],
    relatedSlugs: ['fill-pdf-form', 'redact-pdf', 'unlock-pdf'],
    priority: '0.9',
  },
  {
    slug: 'unlock-pdf',
    path: '/unlock-pdf',
    navLabel: 'Unlock PDF',
    title: 'Unlock PDF & Remove Password Free — Offline | FolioPDF',
    description:
      'Remove password protection and printing or editing restrictions from bank statements, payslips, and locked PDFs 100% locally in browser RAM. Your password never uploads.',
    h1: 'Unlock PDF & Remove Password — 100% Local & Offline',
    subtitle:
      'Remove passwords from bank statements, salary payslips, and restricted PDFs strictly inside browser RAM. Decrypt, search, edit, sign, and save an unlocked copy without uploading your password.',
    dropzoneTitle: 'Drop an encrypted or restricted PDF to unlock',
    dropzoneHint: 'Password never leaves your device · Keeps text searchable & editable',
    acceptAttr: 'application/pdf,.pdf',
    ctaLabel: 'Select Locked PDF',
    targetTool: 'select',
    targetInspectorTab: 'export',
    highlights: [
      {
        title: 'Password Stays in Local RAM',
        detail:
          'Unlike online unlockers that ask you to send both your bank statement and password to a server, decryption runs 100% on your machine.',
      },
      {
        title: 'Auto-Unlocks Print/Edit Restrictions',
        detail:
          'PDFs that open without a password but block editing or printing are unlocked automatically in memory the moment you drop them.',
      },
      {
        title: 'Preserves Searchable Text',
        detail:
          'Extracted text runs are kept intact so you can still Ctrl+F search, Find & Replace, redact, or edit text immediately after unlocking.',
      },
    ],
    steps: [
      {
        title: 'Select your locked PDF',
        detail: 'Drop a password-protected or editing-restricted PDF above. Permissions-only locks unlock automatically.',
      },
      {
        title: 'Enter the document password locally',
        detail: 'If the file requires an open password, enter it in the local unlock dialog. Decryption runs strictly in browser memory.',
      },
      {
        title: 'Edit or export an unlocked PDF',
        detail: 'Make any edits, redactions, or signatures, then click Export PDF to save a clean, unlocked copy.',
      },
    ],
    comparisonRows: [
      { label: 'Where is your password sent?', folio: 'Nowhere — stays in browser RAM', cloud: 'Sent over network to remote server' },
      { label: 'Can you edit right after unlock?', folio: 'Yes — full editor + text search', cloud: 'Separate upload required' },
      { label: 'RAM wipe after export?', folio: '1-click Zero-Trace Wipe', cloud: 'Unknown server retention' },
    ],
    faqs: [
      {
        question: 'Is my PDF password sent to any server when unlocking?',
        answer:
          'No. FolioPDF decrypts the PDF locally inside your browser using client-side PDF rendering and discards the password from memory immediately after unlocking.',
      },
      {
        question: 'Can FolioPDF crack a PDF if I forgot the password?',
        answer:
          'No. If a PDF is encrypted with an open password, you must enter the authorized password to decrypt it. If a PDF only has printing or editing restrictions (owner lock), FolioPDF unlocks those restrictions automatically.',
      },
      {
        question: 'Will I be able to search and edit the PDF after unlocking it?',
        answer:
          'Yes. FolioPDF preserves the selectable text layer during local decryption so you can search with Ctrl+F, Find & Replace, redact, fill forms, and export cleanly.',
      },
    ],
    relatedSlugs: ['redact-pdf', 'sign-pdf', 'compress-pdf'],
    priority: '0.9',
  },
  {
    slug: 'edit-screenshot-text',
    path: '/edit-screenshot-text',
    navLabel: 'Edit Screenshot Text',
    title: 'Edit Text in Screenshot & Image Free Online | FolioPDF',
    description:
      'Change text in any PNG, JPG, or WebP screenshot without Photoshop. Local browser OCR matches font, weight, color, and dark-mode backgrounds with zero cloud uploads.',
    h1: 'Edit & Change Text in Any Screenshot — No Photoshop',
    subtitle:
      'Change words or numbers inside a PNG, JPG, or WebP screenshot (or paste with Ctrl+V). Local on-device OCR detects every line, matches font, weight, and dark-mode backdrop, and exports crisp PNG.',
    dropzoneTitle: 'Drop a PNG, JPG, or WebP screenshot to edit text',
    dropzoneHint: 'Automatic local OCR · Matches font, weight, color & dark-mode backgrounds',
    acceptAttr: 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp',
    ctaLabel: 'Select Screenshot or Image',
    targetTool: 'edit-text',
    targetInspectorTab: 'find',
    highlights: [
      {
        title: 'Automatic Visual Font & Weight Matching',
        detail:
          'Analyzes the actual pixels of each text line to match family, weight, italic slant, letter spacing, and ink color automatically.',
      },
      {
        title: 'Seamless Dark Mode & Gradient Healing',
        detail:
          'Reconstructs card backgrounds and subtle gradients underneath edited lines instead of slapping an ugly white box over your screenshot.',
      },
      {
        title: 'Native 1:1 PNG Export',
        detail:
          'Exports back as a pixel-sharp PNG at your screenshot’s exact native resolution—zero compression blur and zero server upload.',
      },
    ],
    steps: [
      {
        title: 'Drop or paste your screenshot',
        detail: 'Select a PNG, JPG, or WebP image above—or paste directly from your clipboard with Ctrl+V inside the editor.',
      },
      {
        title: 'Click any detected text line to edit',
        detail: 'Local on-device OCR scans the screenshot automatically. Click any text to edit in place with matched typography and backdrop.',
      },
      {
        title: 'Export as crisp PNG or PDF',
        detail: 'Click Export Image to save at native resolution, or release as a PDF whenever you need a document.',
      },
    ],
    comparisonRows: [
      { label: 'Screenshot uploaded to AI cloud?', folio: 'Never — local WebAssembly OCR', cloud: 'Uploaded to remote servers' },
      { label: 'Dark-mode & colored cards', folio: 'Auto-matched backdrop healing', cloud: 'Opaque white patch boxes' },
      { label: 'Output sharpness', folio: '1:1 native pixel density PNG', cloud: 'Downscaled or watermarked' },
    ],
    faqs: [
      {
        question: 'Does screenshot text editing work on dark-mode UIs and colored cards?',
        answer:
          'Yes. FolioPDF samples the exact local background pixels and gradient behind each text line, heals the original glyphs, and composites your updated text in the matched font weight and color.',
      },
      {
        question: 'Do I have to upload my screenshot to an external AI server?',
        answer:
          'No. OCR and typography matching run locally inside your browser using cached on-device models—sensitive dashboards, chats, and banking screenshots never leave your computer.',
      },
      {
        question: 'Can I also move or erase logos, icons, and badges in a screenshot?',
        answer:
          'Yes. Use Magic Erase to remove unwanted elements or Move Region to snap and relocate UI blocks while automatically healing the vacated background.',
      },
    ],
    relatedSlugs: ['redact-pdf', 'find-replace-pdf', 'compress-pdf'],
    priority: '0.9',
  },
  {
    slug: 'find-replace-pdf',
    path: '/find-replace-pdf',
    navLabel: 'Find & Replace PDF',
    title: 'Find & Replace Text in PDF Free — All Pages | FolioPDF',
    description:
      'Search and replace words, names, dates, or typos across every page of a PDF in one click with Ctrl+F and instant Ctrl+Z undo. 100% local in browser, no watermark.',
    h1: 'Find and Replace Text Across All PDF Pages Free',
    subtitle:
      'Bulk search and replace a client name, date, amount, or typo across an entire multi-page PDF in one click—matching font, baseline, and dark/light header contrast with instant Ctrl+Z undo.',
    dropzoneTitle: 'Drop a PDF for batch Find & Replace',
    dropzoneHint: 'Replaces across all pages in 1 click · Instant Ctrl+Z undo · Zero upload',
    acceptAttr: 'application/pdf,.pdf',
    ctaLabel: 'Select PDF for Find & Replace',
    secondaryCtaLabel: 'Try on Sample Contract',
    targetTool: 'select',
    targetInspectorTab: 'find',
    highlights: [
      {
        title: 'Multi-Page Batch Replace in 1 Click',
        detail:
          'No clicking 40 separate boxes. Search once, type your replacement, and update every matching line across the whole document atomically.',
      },
      {
        title: 'Matches Dark Banners & Body Styles',
        detail:
          'Samples background and ink contrast per occurrence so light text on dark headers and dark text on white paper both stay crisp.',
      },
      {
        title: 'Atomic Ctrl+Z Undo & Exact Case Toggle',
        detail:
          'Toggle case-sensitive matching, step through hits with Enter / Shift+Enter, or revert the entire replacement batch with one Ctrl+Z.',
      },
    ],
    steps: [
      {
        title: 'Open your PDF locally',
        detail: 'Drop your contract, invoice, or report above to open directly into the Find, Replace & Redact panel.',
      },
      {
        title: 'Search and enter your replacement',
        detail: 'Type the word or phrase to find (or press Ctrl+F anytime), enter the replacement text, and click Replace All.',
      },
      {
        title: 'Review and export',
        detail: 'Verify every page visually, press Ctrl+Z if you want to adjust, then press Ctrl+S to export your updated PDF.',
      },
    ],
    comparisonRows: [
      { label: 'Batch Replace across all pages', folio: 'Included free (1-click)', cloud: 'Locked behind $20/mo plans' },
      { label: 'Respects redacted sections', folio: 'Skips redacted areas safely', cloud: 'Often overwrites or fails' },
      { label: 'Privacy', folio: '100% in browser memory', cloud: 'Uploaded to cloud storage' },
    ],
    faqs: [
      {
        question: 'Can I undo a Replace All across a 20-page PDF if I make a typo?',
        answer:
          'Yes. Every Replace All runs as a single atomic history entry—pressing Ctrl+Z reverts every replaced line across all pages at once.',
      },
      {
        question: 'Does Find & Replace work on Unicode text like ₹, €, or non-English scripts?',
        answer:
          'Yes. FolioPDF preserves Euro and Latin typography natively in vector PDF export and automatically uses a crisp 3x HiDPI patch for scripts like ₹, Hindi, Arabic, and CJK so characters never turn into "???".',
      },
      {
        question: 'Will Find & Replace touch text I already redacted?',
        answer:
          'No. FolioPDF automatically skips text runs occluded by redactions or whiteouts so sensitive blocked regions stay untouched.',
      },
    ],
    relatedSlugs: ['redact-pdf', 'fill-pdf-form', 'sign-pdf'],
    priority: '0.85',
  },
  {
    slug: 'fill-pdf-form',
    path: '/fill-pdf-form',
    navLabel: 'Fill PDF Form',
    title: 'Fill PDF Forms & Type on PDF Free Online | FolioPDF',
    description:
      'Fill out PDF forms online free without printing or sign-up. Type on flat scanned PDFs or complete interactive checkboxes, dropdowns, and radio buttons 100% locally.',
    h1: 'Fill Out PDF Forms & Type on PDF Free — Zero Upload',
    subtitle:
      'Fill tax, government, HR, and onboarding PDF forms without printing or uploading personal data. Supports interactive text fields, checkboxes, dropdowns, radio buttons, and flat scanned forms.',
    dropzoneTitle: 'Drop a PDF form to fill locally',
    dropzoneHint: 'Supports AcroForm text, checkboxes, dropdowns & radios + scanned forms',
    acceptAttr: 'application/pdf,.pdf',
    ctaLabel: 'Select PDF Form',
    secondaryCtaLabel: 'Try on Sample Form',
    targetTool: 'form',
    targetInspectorTab: 'forms',
    highlights: [
      {
        title: 'Full Interactive AcroForm Support',
        detail:
          'Detects and lets you fill PDF text inputs, checkboxes, dropdown selects, and radio button groups directly on the sheet or in the sidebar.',
      },
      {
        title: 'Works on Flat & Scanned Forms Too',
        detail:
          'No interactive fields? Stamp crisp checkmarks, X marks, today’s date, or typed text anywhere on scanned paper forms.',
      },
      {
        title: 'Clean Flattened Export & Direct Print',
        detail:
          'Bakes all filled values permanently into the exported PDF so recipients see every answer accurately in any viewer—or press Ctrl+P to print.',
      },
    ],
    steps: [
      {
        title: 'Drop your PDF form',
        detail: 'Open any tax, HR, medical, or application PDF locally. All interactive fields are detected immediately.',
      },
      {
        title: 'Type, select, and stamp answers',
        detail: 'Click directly on text boxes, dropdowns, checkboxes, and radio buttons—or use the Fill tool to stamp checks and dates.',
      },
      {
        title: 'Export flattened PDF or print',
        detail: 'Click Export PDF to permanently flatten your filled values, or press Ctrl+P to print the completed form.',
      },
    ],
    comparisonRows: [
      { label: 'Dropdowns & radio buttons', folio: 'Full live on-page + sidebar sync', cloud: 'Often flattened or broken' },
      { label: 'Personal data privacy', folio: 'Never uploaded anywhere', cloud: 'Processed on external servers' },
      { label: 'Direct printing without toolbars', folio: 'Built-in Ctrl+P clean PDF print', cloud: 'Requires download & reopen' },
    ],
    faqs: [
      {
        question: 'Will my filled form fields stay visible when I email the PDF?',
        answer:
          'Yes. FolioPDF updates field appearances and flattens completed AcroForm fields on export so every viewer (Apple Preview, Chrome, Adobe Reader, mobile mail apps) displays your exact entries.',
      },
      {
        question: 'What if my PDF form is just a flat scan with no clickable boxes?',
        answer:
          'Use the Fill tool (F) to stamp crisp checkmarks, crosses, or today’s date anywhere on the page, and use Add Text (T) to type neatly into blank lines.',
      },
      {
        question: 'Can I sign the form after filling it out?',
        answer:
          'Yes. Click Sign in the toolbar to draw, type, or upload your signature and stamp it right onto the signature line before exporting.',
      },
    ],
    relatedSlugs: ['sign-pdf', 'unlock-pdf', 'redact-pdf'],
    priority: '0.85',
  },
  {
    slug: 'compress-pdf',
    path: '/compress-pdf',
    navLabel: 'Compress PDF',
    title: 'Compress PDF Under 1MB / 500KB Free Offline | FolioPDF',
    description:
      'Reduce PDF file size locally under 1MB, 500KB, or 200KB for email, visa, and job portals without uploading files. Balanced (150 DPI) and Compact (110 DPI) presets.',
    h1: 'Compress PDF & Reduce File Size — Under 1MB Locally',
    subtitle:
      'Make oversized scanned PDFs smaller for email attachments, visa portals, and job applications without uploading confidential files. Compare exact exported file size savings immediately.',
    dropzoneTitle: 'Drop a large PDF to compress locally',
    dropzoneHint: 'Original, Balanced (150 DPI), or Compact (110 DPI) · Instant size readout',
    acceptAttr: 'application/pdf,.pdf',
    ctaLabel: 'Select PDF to Compress',
    targetTool: 'select',
    targetInspectorTab: 'export',
    targetCompression: 'balanced',
    highlights: [
      {
        title: 'Balanced & Compact Portal Presets',
        detail:
          'Choose Balanced (150 DPI) for clean everyday sharing or Compact (110 DPI) when a portal enforces a strict 1MB limit.',
      },
      {
        title: 'Instant Size & Savings Verification',
        detail:
          'See exact exported byte size and percentage reduction right inside the Export panel before sending your file.',
      },
      {
        title: 'Strip Metadata & Unused Pages Too',
        detail:
          'Delete blank pages, crop excess scan margins, and strip hidden metadata to shrink file size even further.',
      },
    ],
    steps: [
      {
        title: 'Open your oversized PDF',
        detail: 'Drop any heavy scan or multi-page PDF above. Nothing leaves your computer.',
      },
      {
        title: 'Pick Balanced or Compact preset',
        detail: 'Select Balanced for crisp reading or Compact for maximum size reduction in the Export panel.',
      },
      {
        title: 'Export and check exact file size',
        detail: 'Click Export PDF to download your compressed document and view the exact size savings.',
      },
    ],
    comparisonRows: [
      { label: 'Upload wait time on big scans', folio: '0s — runs locally in browser', cloud: 'Slow upload & download queue' },
      { label: 'File size paywalls', folio: 'Up to 150 MB local RAM free', cloud: 'Often capped at 5–15 MB free' },
      { label: 'Combine with crop & page delete', folio: 'Built right into the editor', cloud: 'Requires 3 separate tools' },
    ],
    faqs: [
      {
        question: 'How much smaller will my PDF get?',
        answer:
          'Scanned PDFs and photo-heavy documents commonly shrink by 50%–85% using Balanced or Compact mode. Pure text vector PDFs are already tiny and stay sharpest in Original mode.',
      },
      {
        question: 'Does compression upload my document to a server?',
        answer:
          'No. Every page is re-encoded locally using your browser’s canvas engine and saved straight to your device.',
      },
      {
        question: 'Can I remove unnecessary pages before compressing?',
        answer:
          'Yes. Delete unwanted pages from the left thumbnail rail or split out just the pages you need before exporting.',
      },
    ],
    relatedSlugs: ['merge-pdf', 'unlock-pdf', 'redact-pdf'],
    priority: '0.85',
  },
  {
    slug: 'merge-pdf',
    path: '/merge-pdf',
    navLabel: 'Merge PDF',
    title: 'Merge & Combine PDF Files Free — Offline | FolioPDF',
    description:
      'Combine multiple PDF files, Word docs, Excel sheets, and JPG/PNG scans into one PDF free and offline in your browser. Reorder, rotate, or delete pages before saving.',
    h1: 'Merge & Combine PDF Files Into One — 100% Local',
    subtitle:
      'Join multiple PDFs (or combine PDFs with Word, Excel, and JPG/PNG scans), drag to reorder pages, rotate sideways scans, add page numbers, and export one clean PDF completely offline.',
    dropzoneTitle: 'Drop or select multiple PDFs to combine locally',
    dropzoneHint: 'Combine PDFs, scans & Office files · Drag thumbnails to reorder pages',
    acceptAttr: 'application/pdf,.pdf,.docx,.xlsx,.csv,.png,.jpg,.jpeg,.webp',
    allowMultiple: true,
    ctaLabel: 'Select PDFs to Merge',
    targetTool: 'select',
    targetInspectorTab: 'export',
    highlights: [
      {
        title: 'Merge PDFs, Images & Office Docs Together',
        detail:
          'Combine PDFs with JPG/PNG scans, Word (.docx), or Excel (.xlsx) files into one unified document locally.',
      },
      {
        title: 'Drag-and-Drop Page Organizer',
        detail:
          'Reorder sheets, rotate crooked scans 90 degrees, duplicate pages, or delete extras right in the thumbnail sidebar.',
      },
      {
        title: 'Batch Page Numbers & Watermarks',
        detail:
          'Stamp consistent "Page 1 of N" footers or diagonal watermarks across all merged pages before exporting.',
      },
    ],
    steps: [
      {
        title: 'Pick your files to combine',
        detail: 'Select two or more PDFs (or add more anytime via Merge PDF in the left sidebar).',
      },
      {
        title: 'Reorder, rotate, or clean up pages',
        detail: 'Drag page thumbnails into exact order, rotate sideways scans, or insert blank divider pages.',
      },
      {
        title: 'Export one unified PDF',
        detail: 'Click Export PDF to save your combined document instantly with zero cloud uploads.',
      },
    ],
    comparisonRows: [
      { label: 'File count limits', folio: 'No artificial 2-file cap', cloud: 'Often limited without Pro plan' },
      { label: 'Mix PDFs + JPG/DOCX locally', folio: 'Supported in one workflow', cloud: 'Requires separate converter' },
      { label: 'Document privacy', folio: '100% client-side in RAM', cloud: 'Merged on remote servers' },
    ],
    faqs: [
      {
        question: 'Can I reorder pages after merging multiple PDFs?',
        answer:
          'Yes. Every page from every merged file appears in the left thumbnail sidebar where you can drag to reorder, rotate 90 degrees, duplicate, or delete individual pages.',
      },
      {
        question: 'Can I merge images or Word files together with a PDF?',
        answer:
          'Yes. FolioPDF converts local PNG, JPG, WebP, Word (.docx), Excel (.xlsx), CSV, and Markdown files into PDF pages inside your browser so you can combine them seamlessly.',
      },
      {
        question: 'Will merging PDFs preserve form edits and annotations?',
        answer:
          'Yes. You can fill forms, add signatures, stamp page numbers across all merged pages, and export one clean combined PDF.',
      },
    ],
    relatedSlugs: ['compress-pdf', 'sign-pdf', 'redact-pdf'],
    priority: '0.85',
  },
];

export const TOOL_LANDING_BY_SLUG: Record<ToolLandingSlug, ToolLandingSpec> =
  TOOL_LANDING_SPECS.reduce(
    (acc, spec) => {
      acc[spec.slug] = spec;
      return acc;
    },
    {} as Record<ToolLandingSlug, ToolLandingSpec>
  );

export function isToolLandingSlug(slug: string): slug is ToolLandingSlug {
  return Object.prototype.hasOwnProperty.call(TOOL_LANDING_BY_SLUG, slug);
}

export function getToolAllFaqs(spec: ToolLandingSpec): SeoFaqItem[] {
  const extra = TOOL_DEEP_GUIDES[spec.slug]?.extraFaqs ?? [];
  return [...spec.faqs, ...extra];
}

export const DEFAULT_SITE_ORIGIN = 'https://fpdf.studyguide.net';

export function getNormalizedSiteOrigin(explicitOrigin?: string): string {
  const raw = (explicitOrigin || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/\s]+/i.test(raw)) return raw;
  return '';
}

export function buildAbsoluteUrl(path: string, origin?: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = getNormalizedSiteOrigin(origin);
  return base ? `${base}${cleanPath}` : cleanPath;
}

/**
 * Builds valid Schema.org JSON-LD graph (WebApplication or Article + BreadcrumbList + optional FAQPage)
 * matching Google's visible-content parity requirement for both runtime injection and build-time prerendering.
 */
export function buildStructuredDataJsonLd(params: {
  routePath: string;
  title: string;
  description: string;
  origin?: string;
  toolSpec?: ToolLandingSpec;
  guideSpec?: EditorialGuideSpec;
}): Record<string, unknown> {
  const { routePath, title, description, origin, toolSpec, guideSpec } = params;
  const canonicalUrl = buildAbsoluteUrl(routePath, origin);
  const homeUrl = buildAbsoluteUrl('/', origin);
  const ogImageUrl = buildAbsoluteUrl('/og-card.jpg', origin);

  const graph: Array<Record<string, unknown>> = [];

  if (guideSpec) {
    graph.push({
      '@type': 'Article',
      headline: guideSpec.h1,
      name: guideSpec.title,
      description,
      url: canonicalUrl,
      mainEntityOfPage: canonicalUrl,
      image: ogImageUrl,
      dateModified: guideSpec.updatedDate,
      datePublished: guideSpec.updatedDate,
      articleSection: guideSpec.category,
      inLanguage: 'en',
      author: {
        '@type': 'Organization',
        name: 'FolioPDF',
        url: homeUrl,
      },
      publisher: {
        '@type': 'Organization',
        name: 'FolioPDF',
        url: homeUrl,
      },
    });
  } else {
    graph.push({
      '@type': 'WebApplication',
      name: toolSpec ? `FolioPDF — ${toolSpec.navLabel}` : 'FolioPDF',
      url: canonicalUrl,
      image: ogImageUrl,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'All',
      browserRequirements: 'Requires JavaScript, HTML5 Canvas, and WebAssembly',
      description,
      isAccessibleForFree: true,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
      featureList: toolSpec
        ? toolSpec.highlights.map((h) => h.title)
        : [
            'Inline PDF text and paragraph editing',
            'True 2x raster burn-in PDF redaction',
            'Local password-protected PDF unlock',
            'Interactive AcroForm text, checkbox, dropdown, and radio filling',
            'Batch Find and Replace across all pages',
            'Local screenshot OCR text editing',
            'Zero cloud uploads and instant RAM wipe',
          ],
    });
  }

  if (routePath !== '/') {
    const items: Array<Record<string, unknown>> = [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'FolioPDF Editor',
        item: homeUrl,
      },
    ];
    if (toolSpec) {
      items.push({
        '@type': 'ListItem',
        position: 2,
        name: 'Tools',
        item: buildAbsoluteUrl('/tools', origin),
      });
      items.push({
        '@type': 'ListItem',
        position: 3,
        name: toolSpec.navLabel,
        item: canonicalUrl,
      });
    } else if (guideSpec) {
      items.push({
        '@type': 'ListItem',
        position: 2,
        name: 'Guides & Comparisons',
        item: buildAbsoluteUrl('/guides', origin),
      });
      items.push({
        '@type': 'ListItem',
        position: 3,
        name: guideSpec.navLabel,
        item: canonicalUrl,
      });
    } else {
      items.push({
        '@type': 'ListItem',
        position: 2,
        name: title.replace(/\s*—\s*FolioPDF$/, ''),
        item: canonicalUrl,
      });
    }
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: items,
    });
  }

  if (toolSpec) {
    const allFaqs = getToolAllFaqs(toolSpec);
    if (allFaqs.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: allFaqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      });
    }
  } else if (guideSpec && guideSpec.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: guideSpec.faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
