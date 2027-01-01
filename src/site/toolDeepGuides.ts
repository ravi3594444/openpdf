import type { SeoFaqItem, ToolLandingSlug } from './seoCatalog';

export interface ToolTechnicalSection {
  heading: string;
  body: string;
}

export interface ToolUseCase {
  title: string;
  detail: string;
}

export interface ToolTroubleshootingItem {
  problem: string;
  solution: string;
}

export interface ToolShortcutItem {
  keys: string;
  action: string;
}

export interface ToolDeepGuide {
  technicalHeading: string;
  technicalSections: ToolTechnicalSection[];
  useCases: ToolUseCase[];
  troubleshooting: ToolTroubleshootingItem[];
  shortcuts: ToolShortcutItem[];
  extraFaqs: SeoFaqItem[];
}

export const TOOL_DEEP_GUIDES: Record<ToolLandingSlug, ToolDeepGuide> = {
  'redact-pdf': {
    technicalHeading: 'How permanent PDF redaction works under the hood',
    technicalSections: [
      {
        heading: 'Why drawing a black rectangle is a serious data leak',
        body: 'Many basic PDF editors and browser annotation tools merely draw an opaque black vector rectangle on top of existing text. Inside the PDF content stream, the original UTF-8 text operators remain completely intact beneath the box. Anyone who presses Ctrl+A, copies the page, or runs a command-line tool like pdftotext can recover Social Security numbers, salaries, and account IDs in seconds. High-profile legal and government leaks happen repeatedly for this exact reason.',
      },
      {
        heading: 'True 2x pixel burn-in with untouched clean pages',
        body: 'FolioPDF avoids fake overlays completely. During local export, any page that contains one or more redaction regions is rendered onto an isolated high-resolution HTML5 canvas at 2x density, painted with solid black redaction masks, flattened into a clean raster image with zero text layer, and rebuilt into the output PDF. Pages without redactions stay crisp vector PDFs so your document remains fast, sharp, and small while sensitive pages have zero recoverable characters.',
      },
      {
        heading: 'Verify zero-upload privacy in 10 seconds using DevTools',
        body: 'You never have to take our privacy promise on faith. Open your browser Developer Tools, switch to the Network tab, and clear the log before dropping your PDF onto FolioPDF. Mark your redactions, run Find & Redact All, and export the final file. You will observe zero POST requests and zero bytes uploaded to any remote server. After downloading your redacted file, click Wipe in the top bar to overwrite PDF byte arrays in RAM with zeros.',
      },
    ],
    useCases: [
      {
        title: 'Tax returns, W-2s, and 1099 filings',
        detail: 'Permanently remove SSNs, Employer Identification Numbers (EIN), and bank routing numbers before sharing proof of income with landlords or mortgage brokers.',
      },
      {
        title: 'Legal discovery and court exhibits',
        detail: 'Sanitize client names, witness addresses, phone numbers, and confidential settlement amounts across multi-page briefs with verifiable raster burn-in.',
      },
      {
        title: 'Medical records and HIPAA-sensitive packets',
        detail: 'Strip patient identifiers, insurance policy numbers, and clinical notes strictly inside local browser memory without uploading health files to cloud vendors.',
      },
      {
        title: 'Bank statements and vendor invoices',
        detail: 'Hide account balances, card digits, or unrelated transactions while keeping specific line items readable for expense reimbursement or audits.',
      },
    ],
    troubleshooting: [
      {
        problem: 'Find & Redact does not match text inside a scanned paper PDF.',
        solution: 'Scanned documents are flat images without an embedded text layer. Click Scan Page (Local OCR) in the right panel first, or drag redaction boxes manually with the Redact tool (R) — both paths burn pixels permanently on export.',
      },
      {
        problem: 'The exported redacted PDF looks slightly larger than the original.',
        solution: 'Because redacted pages are rasterized at 2x resolution to guarantee zero surviving text, file size can grow modestly on heavy pages. Select the Balanced compression preset in the Export tab to keep redacted pages crisp and compact.',
      },
      {
        problem: 'Hidden document Author or Software tags still show in file properties.',
        solution: 'Keep Metadata Scrubbing enabled in the Export tab (turned on by default). FolioPDF strips Title, Author, Subject, Keywords, Producer, and Creator tags before saving your final PDF.',
      },
    ],
    shortcuts: [
      { keys: 'R', action: 'Activate Redact box tool' },
      { keys: 'Ctrl + F', action: 'Open Find & Redact search' },
      { keys: 'Ctrl + Z', action: 'Undo last redaction or batch' },
      { keys: 'Ctrl + S', action: 'Export burned-in PDF' },
    ],
    extraFaqs: [
      {
        question: 'How can I double-check that redacted text is completely gone after exporting?',
        answer: 'Open the exported PDF in Chrome, Edge, Adobe Reader, or Apple Preview and try pressing Ctrl+F for the redacted term or dragging your mouse over the black bar to copy text. Neither search nor copy-paste will return any characters from the redacted region.',
      },
      {
        question: 'Does FolioPDF strip hidden PDF metadata like Author and Creator automatically?',
        answer: 'Yes. Privacy metadata scrubbing is enabled by default on export so personal usernames, Office document paths, and software signatures are removed from the exported PDF dictionary.',
      },
      {
        question: 'Can I redact an encrypted or password-protected bank statement?',
        answer: 'Yes. Drop the locked PDF directly into FolioPDF, enter its password locally in browser RAM to unlock it, mark your redactions, and export a clean, permanently redacted PDF without sending the file or password anywhere.',
      },
    ],
  },

  'sign-pdf': {
    technicalHeading: 'How local PDF signing embeds crisp signatures without cloud lock-in',
    technicalSections: [
      {
        heading: 'Direct vector and high-DPI transparent embedding',
        body: 'When you draw a signature with a mouse, trackpad, or stylus—or type it in cursive script—FolioPDF captures smooth stroke geometry onto a transparent high-DPI canvas. During export, the signature is embedded directly into the PDF page coordinate stream at the exact point coordinates and rotation you placed, preserving crisp edges even when printed at 300 DPI or zoomed to 400%.',
      },
      {
        heading: 'Keeping NDAs, employment offers, and leases off third-party clouds',
        body: 'Traditional e-signature portals upload your confidential contract to external servers, force recipients through account creation walls, and retain copies of your agreements indefinitely. FolioPDF keeps the entire signing session strictly inside local browser memory. Saved signatures are stored optionally in your own browser localStorage for quick reuse and can be wiped instantly with one click on Wipe.',
      },
      {
        heading: 'Combine form filling, dates, checkmarks, and printing in one pass',
        body: 'Most agreements require more than a signature: you also need to type your printed name, check boxes, pick options from dropdowns, and stamp today’s date. FolioPDF lets you fill interactive AcroForm fields, stamp checkmarks or date fields onto scanned flat forms, apply your signature, and either save with Ctrl+S or print a clean borderless copy directly via Ctrl+P.',
      },
      {
        heading: 'Verifying local-only signing before returning sensitive contracts',
        body: 'Before signing an executive NDA, consulting agreement, or banking authorization, open DevTools Network tab to confirm zero outbound file transfers occur during upload, signing, or export. Your signed PDF is generated directly in browser RAM and written straight to your local downloads folder with metadata scrubbed cleanly.',
      },
    ],
    useCases: [
      {
        title: 'NDAs, consulting agreements, and freelancer contracts',
        detail: 'Sign client agreements in under 30 seconds without waiting for a DocuSign envelope or paying monthly seat fees.',
      },
      {
        title: 'Residential leases and landlord addenda',
        detail: 'Initial every page, fill tenant details, add today’s date, and export one clean multi-page PDF ready to email back.',
      },
      {
        title: 'HR onboarding, W-4, and direct deposit forms',
        detail: 'Complete sensitive payroll and banking forms locally so your routing number and signature never touch an external upload server.',
      },
      {
        title: 'School permission slips and medical consent forms',
        detail: 'Sign scanned photo PDFs on desktop or mobile, add checkmarks to yes/no boxes, and print or share immediately.',
      },
    ],
    troubleshooting: [
      {
        problem: 'An uploaded photo of my paper signature has a gray paper background.',
        solution: 'Use the Draw or Type signature mode for pure transparent ink, or crop tightly around a well-lit white paper photo before importing so it blends cleanly onto white signature lines.',
      },
      {
        problem: 'My signature looks too large or slightly crooked on a tight contract line.',
        solution: 'Click any placed signature with the Select tool (V) to drag its corner handles for exact proportional scaling, or nudge it pixel-by-pixel with your keyboard arrow keys.',
      },
      {
        problem: 'The PDF says signing or editing is restricted by the sender.',
        solution: 'FolioPDF automatically unlocks owner-restricted print/edit locks locally in browser memory when you open the PDF, allowing you to sign and export a clean copy right away.',
      },
    ],
    shortcuts: [
      { keys: 'S', action: 'Open or stamp signature' },
      { keys: 'F', action: 'Stamp checkmark, X, or date' },
      { keys: 'Ctrl + S', action: 'Save signed PDF locally' },
      { keys: 'Ctrl + P', action: 'Print signed PDF cleanly' },
    ],
    extraFaqs: [
      {
        question: 'Can I save my signature for future contracts without creating an account?',
        answer: 'Yes. Signatures you create are saved locally inside your own browser storage so you can stamp them onto future PDFs in one click. Clicking Wipe clears all saved signatures immediately.',
      },
      {
        question: 'Does FolioPDF work on mobile phones and tablets for finger signing?',
        answer: 'Yes. The signature pad supports smooth pointer and touch drawing on phones, iPads, and touch laptops, and you can resize and reposition the stamped signature effortlessly.',
      },
      {
        question: 'What is the difference between a visual e-signature and a cryptographic PKI certificate?',
        answer: 'FolioPDF embeds a clean visual electronic signature (widely accepted for NDAs, leases, HR forms, and commercial contracts under ESIGN/eIDAS for standard business agreements). If a government portal requires a hardware USB token or X.509 certificate authority signature, use that portal’s specialized desktop signer.',
      },
    ],
  },

  'unlock-pdf': {
    technicalHeading: 'How local browser PDF decryption works without exposing passwords',
    technicalSections: [
      {
        heading: 'Owner permissions locks vs. User open passwords',
        body: 'PDF encryption comes in two distinct forms. An owner permissions lock allows anyone to open and view the file without typing a password, yet blocks editing, copying text, merging, or printing. A user open password encrypts the entire file payload (commonly used on bank statements, salary payslips, and tax forms) and requires your authorized password before pages can be decoded.',
      },
      {
        heading: 'Zero-transmission decryption inside browser RAM',
        body: 'Uploading a password-protected financial PDF AND typing its password into a remote website hands both the encrypted document and the decryption key to a third-party server. FolioPDF runs decryption 100% locally via client-side WebAssembly/PDF.js workers. Your password is used once in browser memory to decode the pages and text runs, then immediately discarded—never logged, cached, or transmitted.',
      },
      {
        heading: 'Keeping searchable text intact after unlocking',
        body: 'Many quick unlock scripts flatten unlocked PDFs into blurry, unsearchable images. FolioPDF extracts the exact text layout during local decryption and preserves selectable text indexing inside the editor, letting you search with Ctrl+F, run Batch Find & Replace, apply 2x burn-in redactions, fill forms, or export a clean unlocked PDF ready for any viewer or printer.',
      },
      {
        heading: 'Offline verification for bank statements and tax records',
        body: 'Because decryption happens entirely inside client-side browser memory, you can even disconnect Wi-Fi or turn on Airplane Mode right after opening this page, drop your password-protected statement, enter your password, and export the unlocked PDF completely offline. Open DevTools Network tab to confirm zero outbound bytes, and click Wipe afterward to zeroize every byte buffer in RAM.',
      },
    ],
    useCases: [
      {
        title: 'Monthly bank statements and credit card PDFs',
        detail: 'Unlock statements protected with your date of birth or customer ID so you can merge multiple months together for loan or visa applications.',
      },
      {
        title: 'Salary payslips and tax certificates',
        detail: 'Decrypt password-locked payroll documents locally on your laptop so you can redact sensitive details or print cleanly without re-entering passwords.',
      },
      {
        title: 'Vendor quotes and contracts with editing disabled',
        detail: 'Automatically strip copy, print, and annotation restrictions on owner-locked PDFs the instant you drop them into FolioPDF.',
      },
      {
        title: 'Insurance policies and financial disclosures',
        detail: 'Open restricted policy packets, highlight key clauses, extract specific pages, and save an unlocked archival copy.',
      },
    ],
    troubleshooting: [
      {
        problem: 'The password dialog rejects my password even though I typed it carefully.',
        solution: 'Check Caps Lock, leading/trailing spaces when pasting, and common bank formats (such as uppercase PAN/surname letters combined with DDMMYYYY). Passwords in PDF encryption are strictly case-sensitive.',
      },
      {
        problem: 'My PDF uses proprietary enterprise DRM (like Adobe LiveCycle or FileOpen).',
        solution: 'Standard ISO 32000 RC4 and AES encrypted PDFs unlock cleanly in FolioPDF. Proprietary server-tethered DRM plugins require the issuing organization’s dedicated reader and cannot be decrypted offline.',
      },
      {
        problem: 'I want to combine three password-protected statements into one unlocked PDF.',
        solution: 'Drop the first locked PDF to unlock it, then click Merge PDF in the left sidebar to unlock and append each remaining statement one by one before exporting one combined unlocked file.',
      },
    ],
    shortcuts: [
      { keys: 'Enter', action: 'Submit password to unlock locally' },
      { keys: 'Ctrl + F', action: 'Search unlocked document text' },
      { keys: 'Ctrl + S', action: 'Export clean unlocked PDF' },
      { keys: 'Ctrl + P', action: 'Print unlocked PDF directly' },
    ],
    extraFaqs: [
      {
        question: 'Does unlocking remove the password permanently from the exported copy?',
        answer: 'Yes. When you click Export PDF after unlocking, FolioPDF saves a brand-new standard unencrypted PDF to your computer so you can open, print, merge, or upload it to portals without typing the password again.',
      },
      {
        question: 'Are AES-256 encrypted bank PDFs supported locally?',
        answer: 'Yes. FolioPDF supports standard RC4-40, RC4-128, AES-128, and AES-256 PDF encryption directly inside your browser without installing any desktop software.',
      },
      {
        question: 'Does FolioPDF keep a copy of my unlocked statement after I close the tab?',
        answer: 'No. Everything stays strictly inside ephemeral browser RAM and is destroyed automatically when you click Wipe or close the tab.',
      },
    ],
  },

  'edit-screenshot-text': {
    technicalHeading: 'How local screenshot text editing matches fonts and dark backgrounds',
    technicalSections: [
      {
        heading: 'On-device WebAssembly OCR with zero cloud image uploads',
        body: 'Most online screenshot text editors upload your private chats, dashboards, invoices, or banking screens to remote AI servers. FolioPDF runs lightweight open-source OCR models directly inside your browser via WebAssembly/ONNX Runtime. The first scan caches public model weights locally in your browser so subsequent screenshots analyze rapidly and privately.',
      },
      {
        heading: 'Automatic visual typography matching and dark-mode healing',
        body: 'Editing text inside a flattened PNG fails visually when an editor paints a harsh white rectangle or picks a mismatched generic font. FolioPDF inspects each detected text line’s actual pixel height, stroke density, italic slant, tracking, and ink color, then samples the surrounding card pixels—including dark-mode surfaces and subtle linear gradients—to heal the original text cleanly before rendering your edit.',
      },
      {
        heading: 'Pixel-accurate 1:1 native PNG export and region tools',
        body: 'Unlike PDF converters that downscale screenshots to blurry 72 DPI paper pages, FolioPDF tracks your image’s true pixel dimensions and offers 1-click Export Image as a lossless native-resolution PNG. Need to remove an extra badge, avatar, or sidebar widget? Switch to Magic Erase or Move Region to relocate UI elements while automatically reconstructing the backdrop behind them.',
      },
      {
        heading: 'Handling Retina 2x screenshots and crisp UI anti-aliasing',
        body: 'High-DPI macOS Retina and Windows 150%/200% screenshots contain fine subpixel anti-aliasing that looks fuzzy when scaled crudely. FolioPDF preserves exact physical canvas coordinates during editing and composites edited text at full device scale so headings, badges, and numeric tables blend naturally into high-resolution captures.',
      },
    ],
    useCases: [
      {
        title: 'Product documentation and SaaS help-center updates',
        detail: 'Update outdated prices, labels, or demo account names in product screenshots without re-staging your entire app environment.',
      },
      {
        title: 'Sanitizing sensitive dashboards before sharing',
        detail: 'Replace real customer emails, revenue figures, or API keys in analytics screenshots with clean realistic demo values for slides and bug reports.',
      },
      {
        title: 'Fixing typos in social graphics, flyers, and receipts',
        detail: 'Correct a date, spelling error, or venue address in an exported PNG or JPG graphic when you no longer have the original Figma or Canva source file.',
      },
      {
        title: 'Translating UI mockups and screenshots quickly',
        detail: 'Swap English interface labels into Hindi, Spanish, Arabic, or Japanese right on top of existing screenshots with automatic font and contrast preservation.',
      },
    ],
    troubleshooting: [
      {
        problem: 'A tiny or low-contrast text label was not detected automatically by OCR.',
        solution: 'Click Add Text (T) or use Magic Erase to clean the small area first, then type your replacement text and match the color with the built-in style bar. Zooming in with Ctrl+Scroll makes precision alignment effortless.',
      },
      {
        problem: 'My screenshot uses a custom brand font that looks slightly different.',
        solution: 'FolioPDF automatically matches against a curated library of clean sans-serif, geometric, serif, and monospace UI fonts. You can fine-tune font family, size, weight, letter spacing, and color directly in the inline text toolbar.',
      },
      {
        problem: 'I copied a screenshot to my clipboard—do I need to save it as a file first?',
        solution: 'No! Click Open Full Editor and simply press Ctrl+V (or Cmd+V on Mac) to paste any clipboard screenshot directly onto the canvas and start local OCR immediately.',
      },
    ],
    shortcuts: [
      { keys: 'Ctrl + V', action: 'Paste screenshot directly from clipboard' },
      { keys: 'E', action: 'Click any detected text line to edit' },
      { keys: 'Ctrl + Scroll', action: 'Zoom smoothly to pixel level' },
      { keys: 'Ctrl + S', action: 'Export crisp native PNG' },
    ],
    extraFaqs: [
      {
        question: 'Can I edit text in screenshots containing non-English languages?',
        answer: 'Yes. FolioPDF supports multilingual local OCR (English, Hindi, Arabic, CJK, Cyrillic, Tamil, and Latin European scripts) and renders Unicode characters crisply on export.',
      },
      {
        question: 'Does editing a screenshot compress or blur the untouched parts of my image?',
        answer: 'No. FolioPDF exports your edited screenshot as a lossless PNG at the exact native pixel width and height of the original upload, keeping all untouched UI chrome razor-sharp.',
      },
      {
        question: 'Can I convert my edited screenshot into a PDF as well?',
        answer: 'Yes. While Export Image (PNG) is the default for screenshots, you can export as a clean PDF anytime from the Export tab or Tools hub.',
      },
    ],
  },

  'find-replace-pdf': {
    technicalHeading: 'How multi-page batch Find & Replace keeps typography clean',
    technicalSections: [
      {
        heading: 'Background text indexing across every page simultaneously',
        body: 'Many web PDF editors only search the single page currently visible on screen, forcing you to hunt manually through 30-page contracts. FolioPDF indexes text runs across every page in the background immediately after you open a document, giving you instant match counts, keyboard stepping (Enter / Shift+Enter), and one-click Replace All across the entire PDF.',
      },
      {
        heading: 'Automatic dark-header and body contrast matching',
        body: 'Replacing a company name that appears both in white text inside a dark navy banner and in charcoal ink on body paragraphs trips up naive editors. FolioPDF samples the actual rendered background and foreground ink colors per match region so dark headers stay dark with crisp light ink while white paper sections keep clean white backdrops and dark ink.',
      },
      {
        heading: 'Unicode-safe export with automatic HiDPI fallback',
        body: 'Standard PDF built-in fonts only encode Western Latin (WinAnsi) characters—meaning typing ₹, Hindi, Arabic, or Chinese in many editors crashes export or outputs "???". FolioPDF natively preserves Euro (€) and Trademark (™) symbols as sharp vector glyphs and automatically switches non-Latin Unicode replacements to a crisp 3x HiDPI raster patch so every character renders faithfully.',
      },
      {
        heading: 'Atomic history and safe interaction with existing redactions',
        body: 'Batch operations can be risky when an editor modifies hidden text or makes undo impossible page by page. FolioPDF skips any text run already covered by a redaction or whiteout box and records the entire multi-page replacement as a single atomic history snapshot, so pressing Ctrl+Z restores every page cleanly in one step.',
      },
    ],
    useCases: [
      {
        title: 'Updating client names across contract templates',
        detail: 'Swap an old client name, project code, or billing entity across 15 pages of a Master Services Agreement in a single click.',
      },
      {
        title: 'Rolling over annual dates, fiscal years, and version numbers',
        detail: 'Replace "2025" with "2026" or update policy effective dates consistently throughout handbooks and reports.',
      },
      {
        title: 'Fixing recurring spelling mistakes before submission',
        detail: 'Eliminate a misspelled surname, street address, or product name everywhere in a proposal without returning to Word or InDesign.',
      },
      {
        title: 'Updating pricing, currency symbols, or SKU codes',
        detail: 'Batch-update SKU prefixes, rate figures, or currency formatting across catalogs and price sheets cleanly.',
      },
    ],
    troubleshooting: [
      {
        problem: 'My replacement text is noticeably longer than the original word.',
        solution: 'FolioPDF preserves line alignment and allows you to click any individual replaced line afterward to widen its bounding box or slightly reduce font size so it never collides with adjacent text.',
      },
      {
        problem: 'Find & Replace returns 0 matches on a PDF exported from a scanner.',
        solution: 'Scanned documents contain flat raster images rather than selectable text. Run Scan Page (Local OCR) in the right sidebar to extract editable text runs first.',
      },
      {
        problem: 'I accidentally replaced a word inside a heading I wanted to keep unchanged.',
        solution: 'Press Ctrl+Z immediately to revert the entire batch atomically, enable the Exact Case toggle to narrow matches, or edit individual occurrences after replacing.',
      },
    ],
    shortcuts: [
      { keys: 'Ctrl + F', action: 'Focus Find & Replace search bar' },
      { keys: 'Enter', action: 'Jump to next match across pages' },
      { keys: 'Shift + Enter', action: 'Jump to previous match' },
      { keys: 'Ctrl + Z', action: 'Undo entire Replace All batch' },
    ],
    extraFaqs: [
      {
        question: 'Does Replace All support case-sensitive matching?',
        answer: 'Yes. Toggle Exact Case in the Find & Replace panel when you only want to replace exact capitalization (for example, changing "ACME" without touching "acme" inside an email address).',
      },
      {
        question: 'Can I also highlight or redact all search matches instead of replacing them?',
        answer: 'Yes. The same search panel includes one-click Highlight All and Redact All buttons, plus built-in detectors for emails, SSNs, phone numbers, account IDs, and dollar amounts.',
      },
      {
        question: 'Will my replaced text remain selectable in the exported PDF?',
        answer: 'Yes for all standard Latin and Euro typography, which is written directly into the exported PDF using matched Helvetica, Times, or Courier regular, bold, and italic vector fonts.',
      },
    ],
  },

  'fill-pdf-form': {
    technicalHeading: 'How AcroForm detection and flattening prevent blank emailed forms',
    technicalSections: [
      {
        heading: 'Full support for text boxes, checkboxes, dropdowns, and radio groups',
        body: 'Many lightweight browser viewers only recognize basic text inputs and ignore PDF dropdown menus or radio button groups—leaving users unable to pick a filing status or state abbreviation. FolioPDF parses the full AcroForm widget tree (PDFTextField, PDFCheckBox, PDFDropdown, PDFOptionList, and PDFRadioGroup) and syncs every control live between the document canvas and the Forms sidebar.',
      },
      {
        heading: 'Why flattening fixes the dreaded "blank form in Apple Preview" bug',
        body: 'A notorious PDF pain point happens when you fill out a form, email it, and the recipient opens an apparently blank document because their mail app ignores un-flattened form appearance streams. During export, FolioPDF updates every field’s appearance stream and cleanly flattens filled AcroForm fields onto the page so every viewer—macOS Preview, Chrome, Adobe Reader, iOS Mail, and printers—renders 100% of your entries accurately.',
      },
      {
        heading: 'Seamless fallback for flat scanned forms',
        body: 'Half of real-world forms—especially older government, school, and clinic PDFs—are flat scans with zero clickable boxes. FolioPDF’s Fill tool lets you stamp crisp checkmarks, crosses, or today’s date anywhere with a single click, and type cleanly into blank lines with the Add Text tool.',
      },
      {
        heading: 'Keyboard-friendly navigation across long multi-page forms',
        body: 'Instead of hunting visually across 12 pages of dense checkboxes and dropdowns, open the Forms tab in the right inspector to review every detected AcroForm field in order, verify no required checkbox was missed, and jump straight to the matching page before flattening and exporting.',
      },
    ],
    useCases: [
      {
        title: 'Government, visa, and tax forms (W-9, W-4, I-9)',
        detail: 'Complete interactive boxes, select filing status radio buttons, sign, and save a permanently flattened copy locally without uploading your SSN.',
      },
      {
        title: 'HR onboarding, benefits enrollment, and job applications',
        detail: 'Fill dropdowns, checkboxes, and emergency contact lines directly on the page or step rapidly through fields from the Forms sidebar.',
      },
      {
        title: 'Patient intake and insurance reimbursement forms',
        detail: 'Fill both interactive and flat scanned medical packets privately on your device, then press Ctrl+P to print or export to email.',
      },
      {
        title: 'Rental applications and financial questionnaires',
        detail: 'Complete multi-page questionnaires, attach supporting pages via Merge PDF, and export one clean finalized packet.',
      },
    ],
    troubleshooting: [
      {
        problem: 'Some form fields look slightly clipped when typing a long street address.',
        solution: 'Interactive PDF boxes have fixed widths defined by the form author. Shorten abbreviations where needed or place a clean Add Text overlay slightly adjusted in font size for overflow notes.',
      },
      {
        problem: 'A checkbox or radio group in my PDF is actually just an empty drawn square.',
        solution: 'That file is a flat form without AcroForm widgets. Select the Fill tool (F) from the top ribbon, choose Checkmark or X, and click inside each square to stamp a crisp aligned mark.',
      },
      {
        problem: 'I need to print the completed form right away without browser headers or toolbars.',
        solution: 'Press Ctrl+P (or click Print Edited PDF in the Export tab). FolioPDF builds a clean flattened PDF in memory and opens your system print dialog directly on the document.',
      },
    ],
    shortcuts: [
      { keys: 'F', action: 'Activate Fill stamp tool (Check, X, Date)' },
      { keys: 'T', action: 'Add typed text onto flat form lines' },
      { keys: 'Ctrl + P', action: 'Print completed form cleanly' },
      { keys: 'Ctrl + S', action: 'Export flattened filled PDF' },
    ],
    extraFaqs: [
      {
        question: 'Does FolioPDF support multi-option PDF dropdowns and radio buttons?',
        answer: 'Yes. Every dropdown select menu and radio button group is interactive both directly on the PDF page and inside the Forms inspector tab, and updates stay synchronized in real time.',
      },
      {
        question: 'Is my personal information stored anywhere when I fill a tax or HR form?',
        answer: 'Never. All form values exist strictly in your local browser memory during the session and disappear completely when you click Wipe or close the tab.',
      },
      {
        question: 'Can I print a filled form directly without downloading it first?',
        answer: 'Yes. Press Ctrl+P or click Print Edited PDF in the Export panel to print your filled and signed document cleanly with zero UI chrome.',
      },
    ],
  },

  'compress-pdf': {
    technicalHeading: 'How local PDF compression shrinks scanned files to pass portal limits',
    technicalSections: [
      {
        heading: 'Why scanned PDFs balloon to 15 MB+ (and how presets fix it)',
        body: 'Office scanners and smartphone camera apps routinely embed uncompressed 300–600 DPI full-color bitmaps inside every PDF page, turning a 4-page ID or transcript scan into a 20 MB file that gets rejected by job applications, visa portals, and email servers. FolioPDF re-encodes heavy pages locally in browser canvas memory using calibrated resolution and JPEG quality curves.',
      },
      {
        heading: 'Choosing between Original, Balanced (150 DPI), and Compact (110 DPI)',
        body: 'Original mode preserves native vector text and existing media streams with zero quality loss—ideal for digitally generated contracts and invoices. Balanced (150 DPI) delivers sharp everyday screen reading and clean laser printing while slashing scan sizes dramatically. Compact (110 DPI) targets strict 500 KB–2 MB government and HR upload caps while keeping small text legible.',
      },
      {
        heading: 'Stack page deletion, margin cropping, and metadata stripping for extra savings',
        body: 'Compression works even better when paired with cleanup. Before exporting, delete blank scanner back-sides from the left thumbnail rail, crop wide dark scanner borders with the Crop tool, and keep Metadata Scrubbing enabled to trim bloated embedded XML thumbnails and edit histories.',
      },
      {
        heading: 'Why local browser compression beats slow cloud queues on large scans',
        body: 'Uploading a 60 MB scanned property packet over mobile Wi-Fi to a remote server, waiting in a free-tier processing queue, and downloading the result wastes minutes and exposes confidential documents to third-party storage. FolioPDF re-encodes pages directly in local browser memory with zero network transfer, lets you compare Balanced versus Compact clarity side by side, and displays exact byte savings immediately.',
      },
    ],
    useCases: [
      {
        title: 'Visa, immigration, and government upload portals',
        detail: 'Shrink passport scans, bank statements, and degree certificates below strict 1 MB or 2 MB portal limits completely offline.',
      },
      {
        title: 'Job applications and resume portfolios',
        detail: 'Reduce design-heavy resumes and transcripts so recruiter portals accept them immediately without broken formatting.',
      },
      {
        title: 'Email attachments with 10–25 MB limits',
        detail: 'Compress multi-page property inspections, signed leases, or receipts so they send reliably through Gmail and Outlook.',
      },
      {
        title: 'Archiving paper receipts and tax folders',
        detail: 'Batch-shrink annual phone scans locally so cloud backups and local folders stay tidy without sacrificing legibility.',
      },
    ],
    troubleshooting: [
      {
        problem: 'My 80 KB vector text PDF got slightly larger in Balanced or Compact mode.',
        solution: 'Pure text vector PDFs are already ultra-efficient mathematically. Rasterizing a tiny vector PDF turns lightweight text instructions into pixels—keep purely digital text PDFs on Original mode.',
      },
      {
        problem: 'Even in Compact mode, my 40-page scan is still above a 2 MB portal cap.',
        solution: 'Use Split & Extract Pages in the Tools hub to break the packet into two clean parts (e.g., pages 1-20 and 21-40), or remove unnecessary appendix pages before compressing.',
      },
      {
        problem: 'How do I verify the exact compressed file size before uploading to a portal?',
        solution: 'Right after clicking Export PDF, FolioPDF displays the exact exported byte size and percentage savings directly in the Export panel and downloads the verified file to your disk.',
      },
      {
        problem: 'My scanned PDF has huge black borders around receipts that waste file size.',
        solution: 'Select the Crop tool from More Tools to trim excess scanner borders cleanly before running Balanced or Compact export—fewer pixels means sharper text at an even smaller byte size.',
      },
    ],
    shortcuts: [
      { keys: 'Ctrl + S', action: 'Export PDF with selected preset' },
      { keys: 'Ctrl + +', action: 'Zoom in to inspect small text legibility' },
      { keys: 'Ctrl + Z', action: 'Restore deleted pages or crop' },
      { keys: 'Esc', action: 'Exit crop or active tool mode' },
    ],
    extraFaqs: [
      {
        question: 'Is there a maximum file size limit for local PDF compression?',
        answer: 'FolioPDF supports local files up to 150 MB inside browser RAM with zero paywalls, zero daily compression caps, and zero upload wait times.',
      },
      {
        question: 'Will compressing a PDF keep my redactions and signatures intact?',
        answer: 'Yes. All annotations, filled form values, signatures, and permanent 2x redactions are baked cleanly into the compressed output.',
      },
      {
        question: 'Can I compress a password-protected PDF?',
        answer: 'Yes. Drop the locked PDF into FolioPDF, enter its password locally to unlock it in browser memory, choose Balanced or Compact mode, and export a smaller unlocked copy.',
      },
    ],
  },

  'merge-pdf': {
    technicalHeading: 'How client-side PDF merging combines mixed formats without uploads',
    technicalSections: [
      {
        heading: 'Lossless vector page copying directly in browser memory',
        body: 'When you combine two or more PDFs in FolioPDF, pages are copied structurally at the PDF object-stream level using pdf-lib inside your browser. Native vector fonts, crisp line art, and page dimensions stay intact—no unnecessary rasterization, no upload queue, and zero server-side processing delays.',
      },
      {
        heading: 'Mix PDFs with Word (.docx), Excel (.xlsx), CSV, and camera scans',
        body: 'Real document packets rarely start in one format: you might have a signed PDF contract, a Word cover letter, an Excel budget table, and two JPG photos of ID cards. FolioPDF converts local Office files, Markdown, HTML, TXT, and JPG/PNG/WebP images directly into clean PDF pages inside browser memory so you can merge everything in a single pass.',
      },
      {
        heading: 'Full page organization, rotation, and batch page numbering',
        body: 'Once merged, every sheet appears as a live thumbnail in the left sidebar. Drag thumbnails to rearrange order, rotate upside-down phone scans 90 degrees, duplicate cover sheets, delete blank separator pages, or stamp uniform "Page 1 of N" footers and watermarks across the entire combined packet before exporting.',
      },
      {
        heading: 'Zero server retention for financial, legal, and HR document bundles',
        body: 'Combining tax returns, ID cards, and employment contracts on a cloud merger forces you to upload an entire identity packet to external storage. FolioPDF performs every page copy, Office conversion, thumbnail preview, and combined PDF export strictly inside your own browser RAM with zero server logs, zero file retention, and one-click memory wiping whenever you finish.',
      },
    ],
    useCases: [
      {
        title: 'Loan, mortgage, and visa application bundles',
        detail: 'Combine multiple months of bank statements, payslips, tax returns, and passport photos into one neatly ordered PDF packet ready for lender or embassy review.',
      },
      {
        title: 'Client proposals and invoice packages',
        detail: 'Merge a Word executive summary, an Excel cost breakdown, and a signed PDF Statement of Work into one polished client deliverable with unified page numbering.',
      },
      {
        title: 'Expense reports and reimbursement packets',
        detail: 'Drop a folder of JPG/PNG receipt photos alongside PDF flight confirmations and hotel invoices to export one clean, ordered multi-page PDF.',
      },
      {
        title: 'Academic submissions and portfolio decks',
        detail: 'Assemble cover pages, research chapters, bibliography sheets, and appendices, add consistent page numbers across all sheets, and verify print layout before sending.',
      },
    ],
    troubleshooting: [
      {
        problem: 'One of the merged pages is rotated sideways from a mobile scan.',
        solution: 'Click the rotate icon directly under that page’s thumbnail in the left sidebar to turn it 90 degrees clockwise without affecting any other pages.',
      },
      {
        problem: 'My merged pages have mismatched sizes (e.g., giant phone photos next to Letter pages).',
        solution: 'FolioPDF automatically scales imported JPG/PNG/WebP photos to fit cleanly onto standard page proportions while preserving crisp image sharpness.',
      },
      {
        problem: 'I forgot to include one final appendix PDF after already reordering pages.',
        solution: 'Click Merge PDF at the bottom of the left thumbnail sidebar anytime to append additional files without losing your current page order or annotations.',
      },
      {
        problem: 'One of the files I want to merge is password-protected.',
        solution: 'FolioPDF detects encrypted PDFs automatically during merging and opens the local password prompt so you can decrypt and append that file in browser memory seamlessly.',
      },
    ],
    shortcuts: [
      { keys: 'Drag', action: 'Reorder pages in left thumbnail rail' },
      { keys: 'Ctrl + Z', action: 'Undo page reorder or deletion' },
      { keys: 'Ctrl + S', action: 'Export combined PDF locally' },
      { keys: 'Ctrl + P', action: 'Print entire merged packet' },
    ],
    extraFaqs: [
      {
        question: 'Is there a limit on how many PDF files I can merge for free?',
        answer: 'No artificial 2-file paywall. You can combine as many PDFs, scans, and Office files as fit comfortably within the 150 MB local browser memory ceiling.',
      },
      {
        question: 'Can I add page numbers across all merged pages automatically?',
        answer: 'Yes. Open the Export tab in the right sidebar, enable Page Numbers (e.g., Page 1 of N), choose your alignment, and export one consistently numbered packet.',
      },
      {
        question: 'Can I split pages back out after merging?',
        answer: 'Yes. Open the Tools tab anytime and use Split & Extract Pages (for example, entering 1-3, 5) to export any subset of pages as a separate PDF.',
      },
    ],
  },
  'compress-pdf-under-200kb': {
    technicalHeading: 'How to reliably hit 200KB and 100KB govt exam PDF limits without blurry text',
    technicalSections: [
      {
        heading: 'Why exam portals reject normal smartphone scans',
        body: 'Modern smartphone cameras shoot 12-megapixel images at 3,000 by 4,000 pixels, creating 3 MB to 6 MB PDFs for a single A4 certificate. Government recruitment portals like SSC, UPSC, IBPS, GATE, NEET, and state scholarship systems enforce strict 100KB to 200KB caps to keep archival servers lightweight. Uploading those massive files to cloud compressors wastes mobile data and exposes your official marksheets, birth certificates, and caste or domicile certificates to unknown third-party storage buckets.',
      },
      {
        heading: 'How FolioPDF Compact mode shrinks files cleanly in local WebAssembly',
        body: 'Opening this dedicated route pre-arms Compact compression (110 DPI with locally compiled MozJPEG WebAssembly encoding and QPDF object-stream optimization). Instead of blindly blurring sharp text, FolioPDF preserves pure digital vector pages as lightweight vector streams while re-encoding heavy raster camera pages at balanced chroma subsampling. Unnecessary XMP metadata, embedded preview thumbnails, and duplicate font dictionaries are also stripped so every kilobyte goes strictly toward legible text and seals.',
      },
      {
        heading: 'Two extra tricks when a stubborn scan sits at 230KB',
        body: 'If a colorful multi-stamp certificate exports just above your portal limit at 220KB to 260KB, dark wooden desks or bedsheets visible around the paper edges are usually eating 30% of the JPEG budget. Switch to the Crop tool to trim tight around the white document border, delete any extra instruction or cover pages from the left thumbnail sidebar, and export again—most single-page scans immediately drop comfortably below 150KB.',
      },
    ],
    useCases: [
      {
        title: 'SSC, UPSC, IBPS & state PSC certificate uploads',
        detail: 'Shrink 10th/12th marksheets, graduation degrees, and category certificates under strict 100KB–200KB recruitment portal limits without leaving your browser.',
      },
      {
        title: 'JEE, NEET, CUET & GATE counseling verification',
        detail: 'Keep admit cards, scorecards, and migration certificates sharp enough for online document verification officers while staying under portal caps.',
      },
      {
        title: 'Scholarship, passport & visa portal attachments',
        detail: 'Meet rigid government upload thresholds for income certificates, domicile proofs, and sponsorship letters without exposing personal documents to remote servers.',
      },
      {
        title: 'University admission & transfer packets',
        detail: 'Trim dark scan edges, remove blank reverse sides, and produce crisp compact PDFs that upload reliably even over weak campus connections.',
      },
    ],
    troubleshooting: [
      {
        problem: 'A 3-page scanned PDF is still 320KB in Compact mode.',
        solution: 'Use the left thumbnail rail to verify no blank separator pages slipped in, crop tight around paper edges on each page, or use Tools → Split to upload only the exact required certificate pages.',
      },
      {
        problem: 'My downloaded digital e-marksheet barely shrank at all.',
        solution: 'Digitally generated vector PDFs from Digilocker or university portals are already compact (often 45KB–120KB). Leave them in Original or Balanced mode so crisp vector text is preserved verbatim.',
      },
      {
        problem: 'The exam portal says my filename has invalid characters.',
        solution: 'Click the filename box in the FolioPDF top bar and rename the document using simple letters and hyphens (for example, class-12-marksheet.pdf) before exporting.',
      },
    ],
    shortcuts: [
      { keys: 'Ctrl + S', action: 'Export compressed PDF locally' },
      { keys: 'C', action: 'Crop dark borders to save extra KB' },
      { keys: 'Ctrl + Z', action: 'Undo crop or page deletion' },
      { keys: 'Ctrl + 0', action: 'Inspect text clarity at 100% zoom' },
    ],
    extraFaqs: [
      {
        question: 'Does compressing under 200KB work offline once this page loads?',
        answer: 'Yes. Both MozJPEG WebAssembly and QPDF WebAssembly execute strictly inside your browser tab, so you can shrink exam certificates even after turning off Wi-Fi.',
      },
      {
        question: 'Can I compress a password-protected Digilocker or board marksheet under 200KB?',
        answer: 'Yes. Drop the locked PDF here, enter its password locally in browser memory, and export a clean unlocked copy compressed under 200KB in one workflow.',
      },
      {
        question: 'Does FolioPDF add any footer or watermark to compressed exam certificates?',
        answer: 'Never. Your exported PDF contains strictly your document pages with zero watermarks, zero branding stamps, and optional metadata scrubbing.',
      },
    ],
  },
  'remove-password-bank-statement-pdf': {
    technicalHeading: 'How local QPDF WebAssembly removes bank statement passwords safely',
    technicalSections: [
      {
        heading: 'Why bank statement passwords are high-value personal data',
        body: 'Banks routinely lock monthly e-statements, credit card bills, and salary payslips with formulas derived from your legal name, date of birth, PAN, account suffix, or customer ID. When you upload both that encrypted PDF and its password to an online PDF unlocker, you hand an external server your full financial transaction history alongside personal identity clues that can be abused across other accounts. Processing decryption strictly inside your own browser eliminates that third-party upload risk completely, even on shared Wi-Fi.',
      },
      {
        heading: 'True vector decryption with QPDF WebAssembly (no blurry re-printing)',
        body: 'FolioPDF bundles QPDF compiled to WebAssembly directly inside an isolated browser worker. When you drop an encrypted statement and enter your authorized open password, QPDF decrypts AES-128, AES-256 (R6), or RC4 encryption dictionaries locally in RAM while keeping every font, vector table border, and transaction string intact. Unlike browser Print-to-PDF workarounds that flatten text layers, break copy-paste, or inflate file sizes, your unlocked statement remains crisp, lightweight, and fully searchable for accounting software.',
      },
      {
        heading: 'Combine local unlock with redaction and instant RAM zeroization',
        body: 'Once your bank statement is unlocked in FolioPDF, you can immediately delete promotional cover pages, black out unrelated card digits or sensitive transactions using permanent 2x raster redaction, and export a clean copy for visa, rental, or mortgage verification. Afterward, click Wipe in the top bar to overwrite the in-memory PDF byte buffers with zeros before closing your browser.',
      },
    ],
    useCases: [
      {
        title: 'Home loan, mortgage & rental income proof',
        detail: 'Remove passwords from six consecutive monthly bank statements locally and merge them into one clean, portal-ready PDF packet.',
      },
      {
        title: 'Schengen, UK, US & student visa financial packets',
        detail: 'Unlock e-statements and fixed-deposit certificates offline so embassy upload portals accept them without decryption errors.',
      },
      {
        title: 'Accounting, CA review & tax filing',
        detail: 'Unlock credit card statements, demat holdings, and Form 16 / payslip PDFs locally before sending clean copies to your tax preparer.',
      },
      {
        title: 'Printing owner-locked financial receipts',
        detail: 'Strip print-blocking owner permissions automatically the moment you drop a restricted receipt—no password needed when the file opens normally.',
      },
    ],
    troubleshooting: [
      {
        problem: 'My bank password fails even though I typed my birth date correctly.',
        solution: 'Check whether your bank expects uppercase letters for your name prefix (for example, FIRST4 + DDMM) and ensure there are no trailing spaces copied from email.',
      },
      {
        problem: 'I need to combine 6 unlocked monthly statements into one single PDF.',
        solution: 'Unlock the first month here, then click Merge PDF in the left sidebar to append months 2 through 6—FolioPDF prompts locally for each locked statement as you add it.',
      },
      {
        problem: 'The unlocked statement is too large for a 5 MB loan portal.',
        solution: 'Switch the Export preset from Original to Balanced before clicking Export PDF to keep transaction numbers crisp while trimming embedded bank logos and graphics.',
      },
    ],
    shortcuts: [
      { keys: 'Enter', action: 'Submit password in local unlock prompt' },
      { keys: 'R', action: 'Redact sensitive account digits before saving' },
      { keys: 'Ctrl + S', action: 'Export permanently unlocked PDF' },
      { keys: 'Ctrl + P', action: 'Print unlocked statement directly' },
    ],
    extraFaqs: [
      {
        question: 'Does FolioPDF store or log my bank password anywhere?',
        answer: 'No. Your password is passed strictly to the in-browser QPDF WebAssembly worker in RAM, never sent over the network, and discarded immediately once decryption finishes.',
      },
      {
        question: 'Can this tool bypass a forgotten bank statement password?',
        answer: 'No. Modern AES-256 PDF encryption cannot be guessed or cracked without the authorized open password. You must enter the valid password supplied by your bank; owner-only print/edit locks unlock automatically.',
      },
      {
        question: 'Will my unlocked statement still let me copy transaction numbers or export to Excel/CSV?',
        answer: 'Yes. Because QPDF decrypts the PDF structure losslessly, all text runs remain intact so you can search, copy, redact, or export tables to CSV/XLSX locally.',
      },
    ],
  },
  'redact-ssn-from-pdf': {
    technicalHeading: 'How automated local SSN & Tax ID redaction prevents identity leaks',
    technicalSections: [
      {
        heading: 'Why W-2s, 1040s, and pay stubs leak SSNs in ordinary PDF editors',
        body: 'People frequently try to hide a Social Security number on a tax return or employment verification letter by dropping a black rectangle or white box over the digits in a standard PDF viewer. Because PDF files store text and vector drawings in separate content-stream layers, those nine digits remain sitting right underneath the black rectangle—fully discoverable via Ctrl+F, copy-paste, or automated scraping scripts used by identity thieves.',
      },
      {
        heading: 'Pre-armed local SSN / EIN detection across multi-page returns',
        body: 'Launching FolioPDF from this route automatically arms the SSN / Tax ID pattern detector inside the Find & Redact panel. The moment you drop your W-2, 1099, 1040, or HR packet, FolioPDF scans every text run locally in RAM for XXX-XX-XXXX and XX-XXXXXXX tax identifier patterns—including upright and rotated pages—and lets you mark every occurrence across the entire PDF in a single Redact All click.',
      },
      {
        heading: 'Fail-closed 2x pixel burn-in with metadata and link isolation',
        body: 'During export, every page carrying a redaction box is rendered to an isolated 2x bitmap with solid opaque black pixels burned straight over the marked coordinates. The original text stream, form field values, sticky-note annotations, document bookmarks, cross-page link references, and Author/Title metadata are stripped automatically so neither PyMuPDF nor qpdf can extract a single hidden digit.',
      },
    ],
    useCases: [
      {
        title: 'Rental applications & landlord income checks',
        detail: 'Permanently remove your full SSN from W-2s, 1040 tax transcripts, and pay stubs while leaving employer names and gross income clearly visible.',
      },
      {
        title: 'Financial aid, scholarship & FAFSA verification',
        detail: 'Sanitize parent and student SSNs on tax copies before sharing documents with external scholarship committees or advisors.',
      },
      {
        title: 'HR onboarding & I-9 / background-check packets',
        detail: 'Redact tax IDs, dependent SSNs, and bank routing numbers locally on any work laptop without uploading employee records to third-party cloud tools.',
      },
      {
        title: 'Legal exhibits, divorce filings & public records',
        detail: 'Strip SSNs, TINs, and financial account numbers across 50-page filings cleanly with full-run coverage on both upright and rotated pages.',
      },
    ],
    troubleshooting: [
      {
        problem: 'My W-2 is a scanned image so the SSN detector found 0 automatic matches.',
        solution: 'Click Scan Page (Local OCR) in the right panel to extract text locally on your device, or simply drag boxes over the SSN directly with the Redact tool (R)—both burn pixels permanently.',
      },
      {
        problem: 'My document masks the first five digits (XXX-XX-1234) and I want to hide the last four too.',
        solution: 'Type the last four digits into the Find search box and click Redact All, or draw a quick Redact box (R) over the partial number.',
      },
      {
        problem: 'I want to double-check no hidden digits remain before emailing my landlord.',
        solution: 'Open the exported PDF in Chrome or Apple Preview, press Ctrl+F, type any four digits of your SSN, and drag your cursor across the black bars—zero matches and zero selectable text will appear.',
      },
    ],
    shortcuts: [
      { keys: 'R', action: 'Draw manual permanent redaction box' },
      { keys: 'Ctrl + F', action: 'Jump to Find & SSN pattern detector' },
      { keys: 'Ctrl + Z', action: 'Undo a Redact All batch atomically' },
      { keys: 'Ctrl + S', action: 'Export pixel-burned redacted PDF' },
    ],
    extraFaqs: [
      {
        question: 'Does Redact SSN work on multi-page IRS 1040 tax returns?',
        answer: 'Yes. The pre-armed SSN / Tax ID detector scans every page of a multi-page return locally and marks every occurrence across all pages with one click on Redact All.',
      },
      {
        question: 'What happens to fillable form fields that contain my SSN?',
        answer: 'Any page that has a redaction box is completely flattened and pixel-burned at 2x resolution, discarding interactive form widgets and their underlying values on that page permanently.',
      },
      {
        question: 'Should I click Wipe after redacting my tax return on a shared computer?',
        answer: 'Yes. Clicking Wipe in the top bar overwrites the original in-memory PDF buffers with zeros and clears session state immediately while leaving your downloaded file untouched.',
      },
    ],
  },
  'images-to-pdf-under-2mb': {
    technicalHeading: 'How to turn phone homework & note photos into one crisp PDF under 2MB',
    technicalSections: [
      {
        heading: 'Why raw phone photos blow past 2MB university & LMS upload caps',
        body: 'Taking just six photos of handwritten math derivations or lab sheets on an iPhone or Android camera easily creates 18 MB to 30 MB of image data. Learning management systems like Google Classroom, Moodle, Canvas, Blackboard, and exam submission portals frequently cap single submissions at 2MB or 5MB—leaving students scrambling minutes before deadlines with ad-heavy mobile scanner apps that stamp giant watermarks across every page.',
      },
      {
        heading: 'Local multi-photo assembly + Compact MozJPEG WebAssembly compression',
        body: 'This route opens straight into multi-image PDF mode with Compact compression pre-selected. Drop all your JPG, PNG, or WebP photos together and FolioPDF normalizes each page cleanly onto standard printable dimensions, lets you drag thumbnails into exact page order, rotate sideways shots in one click, and re-encode the combined packet locally via MozJPEG WebAssembly—shrinking 25 MB of phone shots down below 2MB right inside your browser.',
      },
      {
        heading: 'Keep handwritten ink and equations sharp while cutting wasted bytes',
        body: 'For the cleanest possible handwritten PDFs under 2MB, photograph pages in even daylight on a flat surface so shadows do not waste compression bitrate. If a 20-page lab notebook still exports slightly over 2MB, crop away table margins around the notebook edges or split appendices into a second file cleanly using the Tools tab.',
      },
    ],
    useCases: [
      {
        title: 'Handwritten homework & math problem sets',
        detail: 'Combine 5 to 15 phone snapshots of notebook pages into one properly ordered, watermark-free PDF under 2MB for Canvas, Moodle, or Google Classroom.',
      },
      {
        title: 'Science lab manuals & drawn diagrams',
        detail: 'Merge typed Word cover pages with photographed circuit diagrams, graphs, and lab observations in a single unified PDF submission.',
      },
      {
        title: 'Take-home exam answer booklets',
        detail: 'Number every sheet automatically (Page 1 of N), rotate upside-down camera snaps, and verify exact file size before hitting submit.',
      },
      {
        title: 'ID & document application bundles',
        detail: 'Combine front-and-back photos of student IDs, fee receipts, and admission letters into one lightweight PDF strictly offline.',
      },
    ],
    troubleshooting: [
      {
        problem: 'Some of my phone photos imported sideways in landscape orientation.',
        solution: 'Click the Rotate icon beneath each sideways thumbnail in the left Pages sidebar to turn it upright 90 degrees before exporting.',
      },
      {
        problem: 'My 18-photo assignment exported at 2.4 MB and the portal limit is 2.0 MB.',
        solution: 'Use the Crop tool to trim dark desk edges around the notebook paper on large pages, and make sure Compact mode is selected in Export—cutting unneeded borders typically trims 20%–35% immediately.',
      },
      {
        problem: 'I selected photos in the wrong order on my phone.',
        solution: 'Drag any page card up or down in the left Pages sidebar to rearrange your assignment into exact sequence before clicking Export PDF.',
      },
    ],
    shortcuts: [
      { keys: 'Drag', action: 'Reorder photo pages in left sidebar' },
      { keys: 'C', action: 'Crop excess desk margins around notes' },
      { keys: 'Ctrl + S', action: 'Export combined compact PDF locally' },
      { keys: 'Ctrl + Z', action: 'Undo page reorder, rotation, or crop' },
    ],
    extraFaqs: [
      {
        question: 'Can I convert HEIC or WebP phone screenshots alongside JPG photos?',
        answer: 'FolioPDF natively converts PNG, JPG, JPEG, and WebP photos locally inside the browser. If your iPhone saves HEIC files, set Camera → Formats → Most Compatible or share as JPG first.',
      },
      {
        question: 'Will my handwritten pages be cropped or stretched awkwardly?',
        answer: 'No. FolioPDF scales every photo proportionally onto clean PDF sheets with zero distortion so margins, equations, and page numbers stay intact.',
      },
      {
        question: 'Do I need to sign up or install an app to combine assignment photos?',
        answer: 'No sign-up, no app download, and zero daily limits—everything runs locally in your browser with no watermarks on your homework.',
      },
    ],
  },
};

