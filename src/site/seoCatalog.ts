import type { EditorTool, InspectorTab, SensitivePatternPreset } from '../pdf/types';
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
  | 'merge-pdf'
  | 'compress-pdf-under-200kb'
  | 'remove-password-bank-statement-pdf'
  | 'redact-ssn-from-pdf'
  | 'images-to-pdf-under-2mb';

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
  /** Optional sensitive pattern detector pre-activated in Find & Redact */
  targetPatternPreset?: SensitivePatternPreset;
  /** Keep PDF export mode even when a single image is dropped */
  forcePdfOutput?: boolean;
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
  {
    slug: 'compress-pdf-under-200kb',
    path: '/compress-pdf-under-200kb',
    navLabel: 'Compress PDF Under 200KB',
    title: 'Compress PDF Under 200KB for Govt & Exam Portals | FolioPDF',
    description:
      'Shrink scanned marksheets, certificates, and IDs under 200KB or 100KB for SSC, UPSC, JEE, NEET, and govt exam portals 100% locally in browser with zero uploads.',
    h1: 'Compress PDF Under 200KB for Govt & Exam Portals',
    subtitle:
      'Pre-configured in Compact mode for strict government exam, scholarship, and university upload limits. Shrink heavy phone scans under 200KB locally with MozJPEG & OxiPNG WebAssembly—zero server uploads.',
    dropzoneTitle: 'Drop your exam PDF or certificate to shrink under 200KB',
    dropzoneHint: 'Pre-set to Compact (110 DPI) · Instant KB readout · 100% offline in RAM',
    acceptAttr: 'application/pdf,.pdf',
    ctaLabel: 'Select PDF to Shrink Under 200KB',
    targetTool: 'select',
    targetInspectorTab: 'export',
    targetCompression: 'compact',
    highlights: [
      {
        title: 'Pre-Set to Compact Exam Mode',
        detail:
          'Opens straight into the Compact export preset with local MozJPEG and QPDF stream optimization so certificate scans hit 100KB–200KB portals cleanly.',
      },
      {
        title: 'Vector-Smart Text Clarity',
        detail:
          'Pure digital PDF pages stay crisp vector text while heavy embedded camera images get compressed—keeping roll numbers, QR codes, and seals legible.',
      },
      {
        title: 'Exact KB Readout Before Upload',
        detail:
          'See your exact exported kilobyte size right inside the Export tab, crop excess scan borders, or drop blank sheets until the file fits your portal cap.',
      },
    ],
    steps: [
      {
        title: 'Drop your marksheet, degree, or application PDF',
        detail: 'Select the file above. FolioPDF loads it locally in browser memory with Compact compression already armed.',
      },
      {
        title: 'Trim extra margins or blank pages if needed',
        detail: 'Remove unneeded pages from the left rail or use Crop to strip dark desk borders that waste kilobytes.',
      },
      {
        title: 'Export and verify exact KB size',
        detail: 'Click Export PDF to save locally and inspect the exact KB total before submitting to your exam portal.',
      },
    ],
    comparisonRows: [
      { label: 'Marksheet & ID privacy', folio: 'Zero upload — stays on your device', cloud: 'Uploaded to third-party servers' },
      { label: 'Watermarks on compressed PDF', folio: 'Never — clean official copy', cloud: 'Often stamps vendor footer' },
      { label: 'Pre-set for tight KB portals', folio: 'Compact preset + crop + page delete', cloud: 'Fixed opaque compressor only' },
    ],
    faqs: [
      {
        question: 'Can FolioPDF shrink a 2 MB phone-scanned marksheet under 200KB?',
        answer:
          'Yes. Single-page and two-page phone scans typically compress from 1.5–4 MB down to 90–190KB using the pre-selected Compact preset combined with local MozJPEG encoding and metadata stripping.',
      },
      {
        question: 'Will my exam certificate barcode or roll number stay readable under 200KB?',
        answer:
          'Yes. Compact mode uses 110 DPI with tuned MozJPEG quantization and leaves pure vector text untouched, keeping roll numbers, dates, and official stamps legible on govt portals.',
      },
      {
        question: 'What if my compressed PDF is still slightly above 200KB?',
        answer:
          'Delete any unnecessary instruction pages in the left thumbnail sidebar, crop out wide dark desk margins around the scan, and keep Metadata Scrubbing enabled before clicking Export PDF again.',
      },
    ],
    relatedSlugs: ['images-to-pdf-under-2mb', 'compress-pdf', 'unlock-pdf'],
    priority: '0.88',
  },
  {
    slug: 'remove-password-bank-statement-pdf',
    path: '/remove-password-bank-statement-pdf',
    navLabel: 'Unlock Bank Statement PDF',
    title: 'Remove Password from Bank Statement PDF Locally | FolioPDF',
    description:
      'Unlock password-protected bank statements, credit card bills, and salary slips 100% locally using QPDF WebAssembly. Your statement and password never leave RAM.',
    h1: 'Remove Password from Bank Statement PDF — 100% Local',
    subtitle:
      'Decrypt password-protected bank statements, e-passbooks, and loan statements strictly inside browser memory via QPDF WebAssembly. Never upload financial PDFs or birth-date passwords to a cloud website.',
    dropzoneTitle: 'Drop your locked bank statement PDF to decrypt locally',
    dropzoneHint: 'QPDF WebAssembly decryption · Password discarded from RAM immediately',
    acceptAttr: 'application/pdf,.pdf',
    ctaLabel: 'Select Locked Bank Statement',
    targetTool: 'select',
    targetInspectorTab: 'export',
    highlights: [
      {
        title: 'Zero-Upload Financial Decryption',
        detail:
          'Cloud unlockers require sending both your raw bank statement and its password (often your DOB or PAN) to a remote server. FolioPDF decrypts strictly in local browser RAM.',
      },
      {
        title: 'Lossless Vector QPDF Output',
        detail:
          'Removes open passwords and print/copy restrictions without rasterizing pages, keeping every transaction row searchable and crisp for accountants or visa officers.',
      },
      {
        title: 'Instant Redact & Zero-Trace Wipe',
        detail:
          'Optionally black out unrelated transactions or account digits after unlocking, then click Wipe to zeroize financial bytes from memory immediately.',
      },
    ],
    steps: [
      {
        title: 'Select your encrypted bank statement',
        detail: 'Drop the locked PDF above. Your browser never transmits the file over the network.',
      },
      {
        title: 'Enter the statement password locally',
        detail: 'Type your bank’s unlock code (such as customer ID or date of birth). QPDF WebAssembly decrypts the document right inside your tab.',
      },
      {
        title: 'Export a permanent unlocked copy',
        detail: 'Click Export PDF to save a clean, password-free statement ready for printing, visa portals, or tax filing.',
      },
    ],
    comparisonRows: [
      { label: 'Where your bank password goes', folio: 'Nowhere — wiped from local RAM', cloud: 'Transmitted to external server' },
      { label: 'Transaction text stays searchable?', folio: 'Yes — lossless QPDF decryption', cloud: 'Sometimes rasterized or degraded' },
      { label: 'Post-unlock memory cleanup', folio: '1-click Zero-Trace RAM Wipe', cloud: 'Server retention unknown' },
    ],
    faqs: [
      {
        question: 'Is it safe to type my bank statement password into FolioPDF?',
        answer:
          'Yes. Decryption runs locally inside your browser using QPDF WebAssembly with zero upload endpoints. You can even disconnect Wi-Fi after loading this page and unlock your statement completely offline.',
      },
      {
        question: 'Why do visa and loan portals reject password-protected bank statements?',
        answer:
          'Automated underwriting and visa portals cannot parse encrypted PDF streams. Saving an unlocked copy locally in FolioPDF produces a standard unencrypted PDF that passes portal verification cleanly.',
      },
      {
        question: 'Can I also hide my account balance or unrelated transactions before saving?',
        answer:
          'Yes. Once unlocked, press R to draw permanent redaction boxes over sensitive digits or balances—redacted pages are pixel-burned at 2x so hidden figures cannot be extracted.',
      },
    ],
    relatedSlugs: ['unlock-pdf', 'redact-ssn-from-pdf', 'compress-pdf-under-200kb'],
    priority: '0.88',
  },
  {
    slug: 'redact-ssn-from-pdf',
    path: '/redact-ssn-from-pdf',
    navLabel: 'Redact SSN from PDF',
    title: 'Redact SSN from PDF Without Uploading (Permanent) | FolioPDF',
    description:
      'Permanently black out Social Security numbers, EINs, and tax IDs from W-2s, 1040s, and contracts locally. Auto-detects SSNs and pixel-burns pages with zero uploads.',
    h1: 'Redact SSN & Tax IDs from PDF Without Uploading',
    subtitle:
      'Pre-armed with the local SSN & Tax ID detector and true 2x pixel burn-in redaction. Find every Social Security number across all pages in one click and destroy the underlying text layer strictly in browser RAM.',
    dropzoneTitle: 'Drop a tax return, W-2, or PDF to redact SSNs locally',
    dropzoneHint: 'Pre-armed with SSN / Tax ID auto-detector · True 2x raster burn-in',
    acceptAttr: 'application/pdf,.pdf',
    ctaLabel: 'Select PDF to Redact SSNs',
    secondaryCtaLabel: 'Try on Sample Contract',
    targetTool: 'redact',
    targetInspectorTab: 'find',
    targetPatternPreset: 'ssn',
    highlights: [
      {
        title: 'SSN & Tax ID Detector Pre-Armed',
        detail:
          'Automatically scans every page locally for XXX-XX-XXXX Social Security numbers and XX-XXXXXXX EIN patterns the moment your document opens.',
      },
      {
        title: 'Destroys Text Objects, Not Just Covers Them',
        detail:
          'Burns black pixels at 2x resolution onto redacted pages and strips bookmarks, internal link targets, and Info metadata so zero SSN digits survive in PDF internals.',
      },
      {
        title: 'Safe on Upright & Rotated Scans',
        detail:
          'Covers full matched runs across upright and 90/270-degree rotated pages so proportional fonts never leak trailing SSN digits outside the black bar.',
      },
    ],
    steps: [
      {
        title: 'Open your W-2, 1040, or agreement locally',
        detail: 'Drop the PDF above. FolioPDF opens with the SSN / Tax ID pattern detector already active in the Find panel.',
      },
      {
        title: 'Click Redact All or draw custom boxes',
        detail: 'Review every detected SSN match and click Redact All in one click—or press R to black out any handwritten or scanned ID numbers.',
      },
      {
        title: 'Export & verify with Ctrl+F',
        detail: 'Click Export PDF to pixel-burn redacted pages, then open the saved file and search for your SSN to verify 0 matches remain.',
      },
    ],
    comparisonRows: [
      { label: 'Unredacted SSN uploaded to cloud?', folio: 'Never — 100% local browser RAM', cloud: 'Unredacted file uploaded first' },
      { label: 'Auto-find all SSNs across pages', folio: 'Pre-armed 1-click Redact All', cloud: 'Manual box drawing or paid Pro' },
      { label: 'Selectable text left under black bar?', folio: 'Zero — true 2x raster burn-in', cloud: 'Often still copyable underneath' },
    ],
    faqs: [
      {
        question: 'Why should I never upload a W-2 or tax return to a cloud PDF redactor?',
        answer:
          'Uploading an unredacted tax return sends your complete Social Security number, legal name, address, and income history to a remote server before redaction even begins. Local browser redaction keeps the unredacted file strictly on your own device.',
      },
      {
        question: 'Does the SSN detector catch both dashed SSNs and EINs?',
        answer:
          'Yes. The pre-armed SSN / Tax ID detector matches standard Social Security formats (XXX-XX-XXXX) and Employer Identification Numbers (XX-XXXXXXX) across every text page, and you can also click Redact (R) to cover partial or scanned numbers.',
      },
      {
        question: 'Are hidden PDF metadata and bookmarks removed when I redact an SSN?',
        answer:
          'Yes. Whenever a document contains redactions, FolioPDF strips hidden Info metadata, document bookmarks, and cross-page link references automatically so no sensitive context leaks in object streams.',
      },
    ],
    relatedSlugs: ['redact-pdf', 'remove-password-bank-statement-pdf', 'fill-pdf-form'],
    priority: '0.88',
  },
  {
    slug: 'images-to-pdf-under-2mb',
    path: '/images-to-pdf-under-2mb',
    navLabel: 'Photos to PDF Under 2MB',
    title: 'Convert Assignment Photos to PDF Under 2MB Free | FolioPDF',
    description:
      'Combine multiple phone photos of handwritten homework, lab sheets, or exam notes into one PDF under 2MB free and offline. Rotate, reorder, and compress locally.',
    h1: 'Convert Assignment & Exam Photos to PDF Under 2MB',
    subtitle:
      'Snap handwritten notes or homework pages on your phone, drop all JPG/PNG/WebP photos at once, reorder or rotate sideways pages, and export one clean PDF pre-set for strict 2MB university and exam portals.',
    dropzoneTitle: 'Drop or select multiple phone photos to build a compact PDF',
    dropzoneHint: 'Combines JPG, PNG & WebP · Pre-set to Compact mode · Zero watermarks',
    acceptAttr: 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp',
    allowMultiple: true,
    ctaLabel: 'Select Assignment Photos',
    targetTool: 'select',
    targetInspectorTab: 'export',
    targetCompression: 'compact',
    forcePdfOutput: true,
    highlights: [
      {
        title: 'Multi-Photo Batch Merge in One Step',
        detail:
          'Select 2 to 30 phone photos at once to assemble a single multi-page PDF locally—no two-file limits and no slow mobile uploads over campus Wi-Fi.',
      },
      {
        title: 'Pre-Set Under-2MB Compact Compression',
        detail:
          'Opens straight into Compact PDF export mode using MozJPEG WebAssembly so a 15 MB stack of phone camera JPEGs shrinks cleanly below strict 2MB LMS limits.',
      },
      {
        title: 'Fix Sideways Scans & Add Page Numbers',
        detail:
          'Drag thumbnails to reorder pages, rotate sideways phone shots 90 degrees in one click, and optionally stamp Page 1 of N footers before submitting.',
      },
    ],
    steps: [
      {
        title: 'Select all your assignment or note photos',
        detail: 'Pick multiple JPG, PNG, or WebP photos from your phone or laptop above. Everything stays local in browser RAM.',
      },
      {
        title: 'Reorder and straighten sideways pages',
        detail: 'Drag pages into exact order in the left sidebar and rotate any sideways photos with one click.',
      },
      {
        title: 'Export one compact PDF under 2MB',
        detail: 'Click Export PDF (Compact preset is already active) and check the exact exported file size before uploading to your portal.',
      },
    ],
    comparisonRows: [
      { label: 'Photo count & file-size caps', folio: 'Up to 150 MB local RAM free', cloud: 'Often capped at 5–10 MB free' },
      { label: 'Upload wait on slow Wi-Fi', folio: '0s — runs locally on device', cloud: 'Slow multi-MB mobile upload' },
      { label: 'Student submission watermarks', folio: 'Never — clean academic PDF', cloud: 'Common on free phone apps' },
    ],
    faqs: [
      {
        question: 'How many phone photos can fit into one PDF under 2MB?',
        answer:
          'With Compact mode pre-selected, 8 to 15 standard phone photos of handwritten homework or notebook pages typically compress from 20–40 MB down to 0.9–1.9 MB while keeping handwriting and equations easy to read.',
      },
      {
        question: 'Can I mix JPG photos from my phone with a typed PDF cover sheet?',
        answer:
          'Yes. After dropping your photos, click Merge PDF in the left thumbnail sidebar to insert a Word (.docx) or PDF cover sheet and drag it to Page 1 before exporting.',
      },
      {
        question: 'Does this work on school Chromebooks and phones without installing an app?',
        answer:
          'Yes. FolioPDF runs directly inside Chrome, Safari, Edge, or Firefox with no app install, no sign-up, and no student watermark on your submitted homework.',
      },
    ],
    relatedSlugs: ['compress-pdf-under-200kb', 'merge-pdf', 'fill-pdf-form'],
    priority: '0.88',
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
      '@type': ['SoftwareApplication', 'WebApplication'],
      name: toolSpec ? `FolioPDF — ${toolSpec.navLabel}` : 'FolioPDF',
      url: canonicalUrl,
      image: ogImageUrl,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any',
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
