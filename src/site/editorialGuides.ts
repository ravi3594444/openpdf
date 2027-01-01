import type { SeoFaqItem, ToolLandingSlug } from './seoCatalog';

export type EditorialGuideSlug =
  | 'compare/foliopdf-vs-adobe-smallpdf-ilovepdf'
  | 'guides/is-adobe-acrobat-worth-it'
  | 'guides/are-online-pdf-editors-safe'
  | 'guides/how-to-permanently-redact-pdf'
  | 'guides/student-pdf-toolkit';

export type EditorialGuideCategory =
  | 'Comparison'
  | 'Buying & Safety Guide'
  | 'Product Documentation'
  | 'Student & Exam Playbook';

export interface GuideComparisonColumn {
  name: string;
  highlight?: boolean;
}

export interface GuideComparisonRow {
  feature: string;
  values: string[];
}

export interface GuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface EditorialGuideSpec {
  slug: EditorialGuideSlug;
  path: `/${EditorialGuideSlug}`;
  category: EditorialGuideCategory;
  navLabel: string;
  title: string;
  description: string;
  h1: string;
  subtitle: string;
  readTimeMinutes: number;
  updatedDate: string;
  verdictTitle: string;
  verdictSummary: string;
  comparisonTable?: {
    caption: string;
    columns: GuideComparisonColumn[];
    rows: GuideComparisonRow[];
  };
  sections: GuideSection[];
  checklist?: {
    heading: string;
    items: string[];
  };
  faqs: SeoFaqItem[];
  primaryToolSlug: ToolLandingSlug;
  primaryCtaLabel: string;
  relatedToolSlugs: ToolLandingSlug[];
  relatedGuideSlugs: EditorialGuideSlug[];
  priority: string;
}

export const EDITORIAL_GUIDE_SPECS: EditorialGuideSpec[] = [
  {
    slug: 'compare/foliopdf-vs-adobe-smallpdf-ilovepdf',
    path: '/compare/foliopdf-vs-adobe-smallpdf-ilovepdf',
    category: 'Comparison',
    navLabel: 'FolioPDF vs Adobe vs Smallpdf vs iLovePDF',
    title: 'FolioPDF vs Adobe Acrobat vs Smallpdf vs iLovePDF (2026)',
    description:
      'Honest comparison of FolioPDF, Adobe Acrobat Pro, Smallpdf, and iLovePDF across privacy, zero-upload local processing, watermarks, redaction safety, and form filling.',
    h1: 'FolioPDF vs Adobe Acrobat vs Smallpdf vs iLovePDF',
    subtitle:
      'An honest architectural comparison for anyone choosing between a paid desktop suite, cloud PDF upload sites, and a 100% browser-local PDF editor.',
    readTimeMinutes: 6,
    updatedDate: '2026-12-30',
    verdictTitle: 'Quick Verdict: Which One Should You Actually Use?',
    verdictSummary:
      'Choose Adobe Acrobat Pro if your job requires enterprise PDF/UA accessibility audits, Bates numbering, or hardware-token PKI legal certificates. Choose FolioPDF if you want to edit PDF text, permanently redact secrets, fill forms, sign, unlock, merge, or compress documents free in your browser without uploading files to a cloud server or hitting daily paywalls.',
    comparisonTable: {
      caption: 'Core privacy, editing, and cost differences at a glance',
      columns: [
        { name: 'FolioPDF', highlight: true },
        { name: 'Adobe Acrobat Pro' },
        { name: 'Smallpdf (Web)' },
        { name: 'iLovePDF (Web)' },
      ],
      rows: [
        {
          feature: 'Server upload required?',
          values: [
            'No — 100% local in browser RAM (works offline)',
            'Desktop app local; Acrobat Web uploads to Adobe Cloud',
            'Yes — uploaded to remote cloud servers',
            'Yes — uploaded to remote cloud servers',
          ],
        },
        {
          feature: 'Price',
          values: [
            '$0 Free (no account, no trial, no watermark)',
            '~$19.99–$29.99/mo subscription after trial',
            'Free capped tier; ~$12/mo Pro for unlimited use',
            'Free capped tier; ~$7/mo Premium for editing & OCR',
          ],
        },
        {
          feature: 'File size limit & daily cap',
          values: [
            'Up to 150 MB local RAM · Unlimited tasks, zero watermarks',
            'Large desktop files · Paid subscription required to edit',
            'Strict free daily task & file-size caps',
            'Free file-size & batch caps; Pro required for heavy jobs',
          ],
        },
        {
          feature: 'Permanent burn-in redaction',
          values: [
            'Yes — 2x raster burn-in + metadata & link stripping (free)',
            'Yes — true vector/object redaction (paid Pro feature)',
            'Basic cover tools only on web; no full free burn-in redaction',
            'Paid/limited redaction workflows on remote server',
          ],
        },
        {
          feature: 'Inline text editing & paragraph reflow',
          values: [
            'Yes — click-anywhere Notepad typing + same-column reflow',
            'Yes — full desktop reflow engine (paid)',
            'Limited text box overlays on free tier; Pro for text edit',
            'Web editor requires upload; limited reflow fidelity',
          ],
        },
        {
          feature: 'Government AcroForms & Unicode (Hindi/Accents)',
          values: [
            'Yes — interactive forms + HiDPI Unicode export without "?"',
            'Yes — full AcroForm and legacy XFA desktop support',
            'Basic form filling; complex Unicode fonts can vary',
            'Basic form filling; cloud flattening',
          ],
        },
        {
          feature: 'Screenshot & scan text editing (Local OCR)',
          values: [
            'Yes — local browser ONNX OCR + background healing',
            'Yes — strong desktop OCR (paid)',
            'Cloud OCR (Pro plan)',
            'Cloud OCR (Pro plan)',
          ],
        },
        {
          feature: 'Best fit',
          values: [
            'Private everyday editing, redaction, students & forms',
            'Legal teams, enterprise compliance & PDF/UA publishing',
            'Occasional quick cloud conversions with team storage',
            'Fast cloud batch merges when privacy is non-sensitive',
          ],
        },
      ],
    },
    sections: [
      {
        heading: '1. The Biggest Difference Nobody Mentions: Upload vs. Browser RAM',
        paragraphs: [
          'Most online PDF sites look similar on the surface: drop a file, wait a few seconds, download the result. Underneath, traditional web tools (including Smallpdf, iLovePDF, and Acrobat Web) upload your entire PDF over HTTPS to their cloud servers, run server-side binaries, store the temporary output for an hour or two, and send it back.',
          'FolioPDF runs its PDF parser, content-stream scrubber, QPDF WebAssembly encryption/decryption engine, OxiPNG/MozJPEG encoders, and local ONNX OCR models strictly inside your own browser tab. Your document bytes never leave your computer—you can disconnect Wi-Fi after loading the page and keep editing, redacting, and exporting.',
        ],
      },
      {
        heading: '2. Why Free Online Tools Fail on Sensitive Documents',
        paragraphs: [
          'When you are editing a bank statement, tax return (IRS W-9/W-4), passport scan, lease agreement, or university transcript, uploading the unredacted file to a third-party server defeats the purpose of redacting it. Even trustworthy cloud services rely on server retention policies you cannot independently verify.',
          'With local processing, privacy is architectural instead of policy-based: open Chrome DevTools, click the Network tab, drop a sensitive PDF, redact account numbers, and export—zero document upload requests ever occur.',
        ],
      },
      {
        heading: '3. Where Adobe Acrobat Pro Still Wins Honestly',
        paragraphs: [
          'No free browser tool replaces every feature of a 30-year-old enterprise desktop suite, and pretending otherwise wastes your time. Adobe Acrobat Pro is still the right choice if you work in regulated legal discovery or publishing and rely on these specialized capabilities:',
        ],
        bullets: [
          'Bates numbering across thousands of litigation exhibits with persistent indexing.',
          'Hardware smart-card / Adobe Approved Trust List (AATL) cryptographic digital signatures.',
          'Deep PDF/UA and Section 508 accessibility tag-tree remediation for government publishing.',
          'Legacy Adobe LiveCycle dynamic XFA forms that run custom JavaScript calculations inside Acrobat Reader.',
        ],
      },
      {
        heading: '4. Where FolioPDF Beats Both Cloud Sites and Paid Subscriptions',
        paragraphs: [
          'For the other 90% of real-world PDF tasks—fixing a typo in a resume or contract, blacking out an SSN before emailing a landlord, filling out a tax or scholarship form, unlocking a password-protected bank statement, or shrinking a 25 MB assignment below a 2 MB portal limit—paying $20/month or waiting out a cloud paywall is unnecessary.',
        ],
        bullets: [
          'Zero uploads, zero accounts, zero watermarks, and zero daily task limits.',
          'True 2x rasterized redaction that destroys hidden text, internal links, and document metadata.',
          'Lossless QPDF WebAssembly decryption for password-protected and owner-locked PDFs.',
          'Built-in screenshot and scanned-note text editing with local browser OCR.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is FolioPDF really free with no watermark or daily limit?',
        answer:
          'Yes. Because all PDF parsing, rendering, compression, and export happen on your own CPU/RAM inside the browser, there are no expensive cloud processing servers to meter per file.',
      },
      {
        question: 'Is Smallpdf or iLovePDF unsafe?',
        answer:
          'Major cloud PDF platforms use HTTPS encryption and automatic deletion windows, which is fine for public flyers or non-sensitive handouts. However, for bank statements, medical records, IDs, or confidential contracts, a local browser tool eliminates server exposure completely.',
      },
      {
        question: 'Can FolioPDF open complex government forms like IRS W-9 or W-4?',
        answer:
          'Yes. FolioPDF reads interactive AcroForm text boxes, checkboxes, dropdowns, and radio buttons directly on the page, supports accented and non-Latin characters (including Hindi/Devanagari) without turning them into question marks, and flattens filled values cleanly on export.',
      },
    ],
    primaryToolSlug: 'redact-pdf',
    primaryCtaLabel: 'Try FolioPDF Free (Zero Upload)',
    relatedToolSlugs: ['redact-pdf', 'fill-pdf-form', 'compress-pdf', 'unlock-pdf'],
    relatedGuideSlugs: [
      'guides/is-adobe-acrobat-worth-it',
      'guides/are-online-pdf-editors-safe',
      'guides/how-to-permanently-redact-pdf',
    ],
    priority: '0.88',
  },
  {
    slug: 'guides/is-adobe-acrobat-worth-it',
    path: '/guides/is-adobe-acrobat-worth-it',
    category: 'Buying & Safety Guide',
    navLabel: 'Is Adobe Acrobat Pro Worth It?',
    title: 'Is Adobe Acrobat Pro Worth It in 2026? Honest Breakdown',
    description:
      'Find out when Adobe Acrobat Pro is actually worth paying for in 2026—and which 90% of PDF editing, signing, redaction, and form tasks you can do free locally.',
    h1: 'Is Adobe Acrobat Pro Worth It in 2026?',
    subtitle:
      'An honest cost-vs-value breakdown before you commit to an annual PDF subscription (and its early cancellation fee).',
    readTimeMinutes: 5,
    updatedDate: '2026-12-30',
    verdictTitle: 'Short Answer: Skip the Subscription Unless You Need Enterprise Legal or Print Tools',
    verdictSummary:
      'If you only edit PDFs a few times a month—fixing text, filling forms, signing contracts, merging lecture notes, compressing scans, or redacting sensitive numbers—Adobe Acrobat Pro is overkill. Save the $240+/year and use a zero-upload local browser editor instead.',
    comparisonTable: {
      caption: 'Task-by-task decision guide: Pay for Acrobat Pro vs. Use Free Local Tools',
      columns: [
        { name: 'Use Case' },
        { name: 'Need Acrobat Pro?' },
        { name: 'Free Local Alternative', highlight: true },
      ],
      rows: [
        {
          feature: 'Fix typos or update numbers inside a PDF',
          values: ['No', 'FolioPDF inline Edit Text (zero upload, no watermark)'],
        },
        {
          feature: 'Black out SSN, bank account, or address permanently',
          values: ['No', 'FolioPDF Redact All (2x raster burn-in + metadata wipe)'],
        },
        {
          feature: 'Fill & sign government, lease, or university forms',
          values: ['No', 'FolioPDF Fill & Sign (supports Unicode & Hindi names)'],
        },
        {
          feature: 'Merge notes, split pages, or shrink under 2 MB',
          values: ['No', 'FolioPDF Tools (vector-smart compression + QPDF)'],
        },
        {
          feature: 'Bates numbering & court e-discovery bundles',
          values: ['Yes — worth paying', 'Use Acrobat Pro desktop'],
        },
        {
          feature: 'CMYK prepress preflight & PDF/X print verification',
          values: ['Yes — worth paying', 'Use Acrobat Pro desktop'],
        },
        {
          feature: 'PDF/UA accessibility tagging for ADA compliance',
          values: ['Yes — worth paying', 'Use Acrobat Pro or PAC tools'],
        },
      ],
    },
    sections: [
      {
        heading: 'Why Most People Regret Buying Acrobat Pro',
        paragraphs: [
          'A huge percentage of Acrobat Pro subscriptions start the exact same way: you have one urgent PDF—a signed offer letter, a tax form with a typo, or a bank statement that needs account numbers hidden—and Acrobat Reader tells you to start a 7-day free trial to edit it. A week later, you are locked into an annual billed-monthly plan.',
          'Before subscribing, look at what you actually do with PDFs over a full year. Most students, freelancers, founders, and office workers use five core operations: editing text, filling forms, adding a signature, merging or splitting pages, and compressing file sizes. Modern WebAssembly lets your browser handle all five locally with zero installation.',
        ],
      },
      {
        heading: 'When Paying for Adobe Acrobat Pro Actually Makes Sense',
        paragraphs: [
          'Adobe Acrobat Pro remains the industry standard for a specific group of power users. Paying for it is genuinely justified if your weekly workflow includes:',
        ],
        bullets: [
          'Legal teams preparing court exhibits with sequential Bates stamps and redaction audit logs.',
          'Commercial print designers running CMYK color separation and PDF/X-4 preflight checks.',
          'Government or university publishing staff remediating complex multi-level PDF/UA screen-reader tag trees.',
          'Organizations standardized on hardware-backed PKI certificate signing inside Adobe Approved Trust Lists.',
        ],
      },
      {
        heading: 'Hidden Costs to Watch Out For in "Free" Cloud Alternatives',
        paragraphs: [
          'Leaving Adobe only to hit a 2-file-per-day paywall on a cloud PDF site is just as frustrating. Worse, many free-looking websites let you spend 15 minutes editing a PDF before locking the Download button behind a credit-card trial—or stamping a giant watermark on every page.',
          'A genuinely free local tool like FolioPDF has no server rendering bill to recover, so you can open, edit, redact, and export cleanly without accounts, trials, or watermarks.',
        ],
      },
    ],
    checklist: {
      heading: '30-Second Checklist Before You Pay for Any PDF Editor',
      items: [
        'Test your real file first—especially if it has rotated pages, fillable forms, or non-English characters.',
        'Check whether the tool uploads your file to a remote server or processes it locally in your browser.',
        'If you are redacting private data, open the exported PDF and press Ctrl+F to prove the hidden text is truly gone.',
        'Verify the exported file has no added watermarks and opens cleanly in Chrome, Preview, and Acrobat Reader.',
      ],
    },
    faqs: [
      {
        question: 'Can I edit PDF text for free without Adobe Acrobat?',
        answer:
          'Yes. Open your PDF in FolioPDF, click Edit Text, click directly on any word or paragraph to type, and click Export PDF—no Adobe account, trial, or watermark required.',
      },
      {
        question: 'Does macOS Preview or Chrome PDF Viewer replace Acrobat?',
        answer:
          'macOS Preview is great for basic signing, merging, and quick markup, but it cannot edit existing PDF text in place, run OCR on screenshots, or cleanly reflow paragraphs. Chrome PDF Viewer is read/fill only. FolioPDF fills that gap in any browser on Windows, Mac, Linux, or Chromebook.',
      },
      {
        question: 'Will PDFs exported from FolioPDF open properly in Adobe Acrobat Reader?',
        answer:
          'Yes. FolioPDF exports standard ISO PDF files using pdf-lib and QPDF WebAssembly that open cleanly in Adobe Acrobat Reader, Apple Preview, Chrome, Edge, and mobile viewers.',
      },
    ],
    primaryToolSlug: 'find-replace-pdf',
    primaryCtaLabel: 'Edit Your PDF Free Without Acrobat',
    relatedToolSlugs: ['find-replace-pdf', 'sign-pdf', 'redact-pdf', 'fill-pdf-form'],
    relatedGuideSlugs: [
      'compare/foliopdf-vs-adobe-smallpdf-ilovepdf',
      'guides/are-online-pdf-editors-safe',
      'guides/student-pdf-toolkit',
    ],
    priority: '0.85',
  },
  {
    slug: 'guides/are-online-pdf-editors-safe',
    path: '/guides/are-online-pdf-editors-safe',
    category: 'Buying & Safety Guide',
    navLabel: 'Are Online PDF Editors Safe?',
    title: 'Are Free Online PDF Editors Safe for Bank Statements & IDs?',
    description:
      'Learn the real security difference between cloud-upload PDF websites and browser-local WebAssembly editors, plus how to verify zero uploads yourself in 10 seconds.',
    h1: 'Are Free Online PDF Editors Safe for Bank Statements, Tax Forms & IDs?',
    subtitle:
      'How to tell in 10 seconds whether an online PDF tool uploads your private documents to a remote server—or processes them strictly inside your own browser.',
    readTimeMinutes: 5,
    updatedDate: '2026-12-30',
    verdictTitle: 'Rule of Thumb: Never Upload Unredacted Financial, Tax, or Identity PDFs to Cloud Sites',
    verdictSummary:
      'Traditional online PDF editors upload your file to remote servers—meaning you are trusting their storage buckets, logs, and deletion scripts with your SSN, account numbers, or passport. Browser-local tools (running in WebAssembly + RAM) never transmit your document over the network at all.',
    sections: [
      {
        heading: 'Two Completely Different Kinds of "Online" PDF Tools',
        paragraphs: [
          'Because both run inside a web browser tab, most people assume every online PDF editor works the same way. In reality, there are two totally different architectures:',
        ],
        bullets: [
          'Cloud-Upload PDF Sites: Your browser sends your PDF via POST/PUT to a company server. The server edits, converts, or merges it and sends back a download link. Even with "deleted after 1 hour" promises, your raw document still crossed the internet and landed on someone else’s disk.',
          'Local Browser-RAM Editors (like FolioPDF): Your browser downloads the static app code once, then runs PDF parsing, QPDF WebAssembly decryption, raster redaction, and image compression directly on your own computer. Your PDF bytes never leave RAM.',
        ],
      },
      {
        heading: 'How to Verify "Zero Upload" Yourself in 10 Seconds (Don’t Take Anyone’s Word for It)',
        paragraphs: [
          'Any website can write "100% private" on its homepage. Here is how you can verify whether a PDF tool truly keeps your file on your device:',
        ],
        bullets: [
          'Open the PDF editor page in Chrome, Edge, or Firefox.',
          'Press F12 (or right-click → Inspect) and switch to the Network tab, then click Clear.',
          'Even simpler: turn off Wi-Fi / enable Airplane Mode right after the page loads.',
          'Drop a test PDF, edit or redact it, and click Export. A true local editor will complete every step with zero outbound file uploads and work completely offline.',
        ],
      },
      {
        heading: 'Three Hidden Leaks Even Local Editors Can Miss',
        paragraphs: [
          'Avoiding cloud uploads is step one, but exported PDFs can still leak sensitive information if the editor is carelessly built:',
        ],
        bullets: [
          'Fake redaction boxes: Drawing a black rectangle over text leaves the original letters selectable underneath. Always use true raster burn-in redaction.',
          'Leftover document metadata: PDFs silently store Author name, computer username, creation tool, and edit history in the Info dictionary. Scrub metadata before sharing externally.',
          'Hidden internal link targets: Splitting or redacting one page while leaving cross-page `/Dest` or `/GoTo` link references intact can accidentally pull excluded pages into the exported PDF.',
        ],
      },
    ],
    checklist: {
      heading: 'Safe Handling Checklist for Sensitive PDFs (Tax, Banking, Legal, HR)',
      items: [
        'Use a browser-local editor verified with zero file uploads (or disconnect Wi-Fi while editing).',
        'Use permanent rasterized Redact—not black boxes or whiteout—for SSNs, EINs, and account numbers.',
        'Scrub document metadata (Author, Title, Subject) on export.',
        'Click Wipe Session (or close the tab) when finished on a shared or office computer.',
      ],
    },
    faqs: [
      {
        question: 'Does FolioPDF ever upload my PDF or password to a server?',
        answer:
          'No. FolioPDF has no document upload backend at all. Opening, unlocking via QPDF WebAssembly, editing, redacting, and exporting all execute strictly inside your browser tab’s memory, backed by a strict Content Security Policy.',
      },
      {
        question: 'What happens to my file when I close FolioPDF?',
        answer:
          'Documents stay in temporary browser RAM for your active tab only. Clicking Wipe immediately overwrites in-memory PDF buffers with zeroes, and closing the tab frees them completely.',
      },
      {
        question: 'Does Local OCR send my scanned pages to an AI API?',
        answer:
          'No. Local OCR downloads pinned, checksum-verified ONNX model weights directly into your browser and runs inference locally on your own device without sending your image or extracted text anywhere.',
      },
    ],
    primaryToolSlug: 'redact-pdf',
    primaryCtaLabel: 'Open Zero-Upload PDF Editor',
    relatedToolSlugs: ['redact-pdf', 'unlock-pdf', 'sign-pdf', 'fill-pdf-form'],
    relatedGuideSlugs: [
      'guides/how-to-permanently-redact-pdf',
      'compare/foliopdf-vs-adobe-smallpdf-ilovepdf',
      'guides/is-adobe-acrobat-worth-it',
    ],
    priority: '0.85',
  },
  {
    slug: 'guides/how-to-permanently-redact-pdf',
    path: '/guides/how-to-permanently-redact-pdf',
    category: 'Product Documentation',
    navLabel: 'How to Permanently Redact a PDF',
    title: 'How to Permanently Redact a PDF (Zero Text Leaks) | FolioPDF Docs',
    description:
      'Step-by-step technical guide to permanently blacking out sensitive text in a PDF so secrets cannot be copied, searched, or extracted from PDF objects.',
    h1: 'How to Permanently Redact a PDF (Why Black Boxes Leak Text)',
    subtitle:
      'Official FolioPDF documentation on true 2x raster burn-in redaction, rotated-page safety, metadata scrubbing, and how to verify your redacted PDF before sending it.',
    readTimeMinutes: 6,
    updatedDate: '2026-12-30',
    verdictTitle: 'Critical Rule: Drawing a Black Box Over Text Is NOT Redaction',
    verdictSummary:
      'A black shape drawn on top of PDF text only hides it visually—anyone can drag their mouse across the black bar, press Ctrl+C, or run a text extractor and read every single hidden digit. True redaction must destroy the underlying text layer, links, annotations, and metadata.',
    sections: [
      {
        heading: 'Why Most PDF Redactions Fail Real Audits',
        paragraphs: [
          'Over the years, countless court filings, government releases, and HR documents have accidentally exposed confidential names and account numbers because someone used a black highlighter or rectangle tool instead of true redaction. Even some dedicated redaction tools fail on subtle PDF edge cases:',
        ],
        bullets: [
          'Proportional-font box drift: Estimating character widths as if "i" and "W" were identical leaves trailing digits peeking out from under a black box.',
          'Rotated pages (/Rotate 90/180/270): Naive tools compute redaction boxes assuming upright coordinates, dropping the black box in an empty corner while leaving the rotated secret completely exposed.',
          'Internal link leaks: When page 1 links to page 2 via `/Dest` or `/GoTo`, copying page 1 into a new PDF can silently drag the unredacted original page 2 object along inside the file.',
          'Text-format exports: Exporting a redacted PDF to TXT/DOCX/CSV must strip overlapping text runs cleanly so secrets never survive in plain-text output.',
        ],
      },
      {
        heading: 'How FolioPDF Guarantees Permanent Redaction',
        paragraphs: [
          'When you mark any area with the Redact tool (R) or click Redact All in the Find panel, FolioPDF runs a strict multi-layer burn-in pipeline entirely inside your browser:',
        ],
        bullets: [
          'Full-run coverage: Redact All covers the complete matched source text box across upright and rotated pages so proportional fonts never leave partial digits exposed.',
          '2x pixel burn-in: Every page containing a redaction box is rendered onto an isolated canvas with opaque black pixels burned straight into the image—the vector text layer, form widgets, and sticky-note text on that page are completely discarded.',
          'Cross-page isolation & metadata wipe: Internal `/Dest` and `/GoTo` link targets, bookmarks (`/Outlines`), and Info metadata (Author, Title, Subject, Creator) are stripped automatically whenever redactions are present.',
          'Exact aspect preservation: Rotated landscape pages keep their exact visible orientation (e.g. 842×595) without getting squeezed.',
        ],
      },
      {
        heading: 'Step-by-Step: Redact & Verify in Under 60 Seconds',
        paragraphs: [
          'Follow this exact workflow whenever you are redacting SSNs, EINs, phone numbers, emails, salaries, or legal clauses:',
        ],
        bullets: [
          '1. Open your PDF in FolioPDF (it stays 100% in browser RAM—zero upload).',
          '2. Use the right-hand Find tab to click one-tap detectors (SSN / Tax ID, Emails, Phone, Acct / ID #, $ Amounts) and click Redact All—or press R to draw custom redaction boxes by hand.',
          '3. Click Export PDF. FolioPDF automatically burns redacted pages at 2x resolution and strips hidden metadata.',
          '4. Verify before sending: open the downloaded PDF in Chrome or Preview, press Ctrl+F, and search for the secret you removed. It must return 0 matches, and dragging your cursor over the black box must select nothing.',
        ],
      },
    ],
    checklist: {
      heading: 'Note on Edit Text vs. Redact',
      items: [
        'FolioPDF scrubs replaced text operators from vector content streams (and falls back to 2x rasterization when CID subset fonts cannot be scrubbed cleanly).',
        'Even so, for high-stakes confidentiality (SSNs, court orders, medical IDs), always use the dedicated Redact tool (R) so the entire page is guaranteed pixel-burned with zero metadata or bookmarks.',
      ],
    },
    faqs: [
      {
        question: 'Can anyone undo a FolioPDF redaction or extract the text with Python/PyMuPDF?',
        answer:
          'No. Redacted pages are converted into flat 2x rasterized images with solid black pixels burned over the marked areas, and the original text operators, annotations, bookmarks, and metadata are omitted from the exported file.',
      },
      {
        question: 'Does Redact All work on scanned PDFs and screenshots?',
        answer:
          'Yes. Run Local OCR on the scanned page first so FolioPDF locates every line of text locally, then use Find & Redact All—or draw redaction boxes directly with the Redact tool (R).',
      },
      {
        question: 'Will unredacted pages in the same document stay sharp vector text?',
        answer:
          'Yes. Only pages that contain redaction boxes are rasterized at 2x; untouched pages stay crisp vector PDFs while cross-page links and hidden metadata are safely isolated.',
      },
    ],
    primaryToolSlug: 'redact-pdf',
    primaryCtaLabel: 'Open Redact PDF Tool',
    relatedToolSlugs: ['redact-pdf', 'find-replace-pdf', 'unlock-pdf', 'compress-pdf'],
    relatedGuideSlugs: [
      'guides/are-online-pdf-editors-safe',
      'compare/foliopdf-vs-adobe-smallpdf-ilovepdf',
      'guides/student-pdf-toolkit',
    ],
    priority: '0.86',
  },
  {
    slug: 'guides/student-pdf-toolkit',
    path: '/guides/student-pdf-toolkit',
    category: 'Student & Exam Playbook',
    navLabel: 'Student & Exam PDF Toolkit',
    title: 'Free Student & Exam PDF Toolkit — Merge, Shrink & Fill Forms',
    description:
      'Complete free local PDF guide for students and teachers: merge lecture notes & phone photos, compress assignments under 2 MB portal limits, and fill scholarship forms.',
    h1: 'Student & Exam PDF Toolkit: Merge Notes, Shrink Uploads & Fill Forms Free',
    subtitle:
      'Solve the five most annoying student, exam-application, and classroom PDF headaches in seconds—free, offline-capable, with zero watermarks and zero sign-ups.',
    readTimeMinutes: 6,
    updatedDate: '2026-12-30',
    verdictTitle: 'Built for Strict Upload Portals, Admit Cards & Mixed Phone Scans',
    verdictSummary:
      'University LMS portals, scholarship forms, and national exam portals reject oversized files, choke on multi-photo uploads, and scramble accented or Hindi names. FolioPDF handles every one of those workflows free in your browser without uploading your personal IDs or transcripts.',
    sections: [
      {
        heading: '1. Shrink Assignments & Exam Uploads Under 2 MB Without Blurring Math or Diagrams',
        paragraphs: [
          'Nothing is worse than finishing an assignment 5 minutes before the portal deadline and seeing "Error: File exceeds 2 MB limit." Many online compressors blur sharp lecture slides or leave huge watermarks.',
          'FolioPDF uses vector-smart local compression: pure text pages stay crisp vector PDFs (zero blur on equations or code), while heavy embedded phone photos are re-encoded locally with MozJPEG and OxiPNG WebAssembly. Pick Balanced for sharp notes or Compact for tight 1–2 MB exam portals.',
        ],
      },
      {
        heading: '2. Combine Lecture Slides, Word Docs & Handwritten Phone Photos Into One PDF',
        paragraphs: [
          'Submitting a lab report with a Word cover sheet, exported charts, and three handwritten derivation pages snapped on your phone normally takes three different apps.',
          'In FolioPDF, open your first PDF or click Images to PDF, then use Merge PDF in the left sidebar to append extra PDFs, PNG/JPG photos, or Word (.docx) files. Drag thumbnails into exact order, rotate sideways phone photos in one click, delete blank pages, and export one clean submission PDF.',
        ],
      },
      {
        heading: '3. Fill University, Scholarship & Government Forms (Including Accented & Hindi Names)',
        paragraphs: [
          'Standard PDF libraries silently corrupt names with accents or non-Latin scripts (like Śharma or रवि) into ugly question marks ("???") when flattened. FolioPDF detects non-WinAnsi Unicode characters automatically and renders them crisply at high DPI on export so your legal name stays 100% accurate on admission, visa, and scholarship forms.',
        ],
      },
      {
        heading: '4. Unlock Password-Protected Admit Cards, Fee Receipts & Marksheets',
        paragraphs: [
          'Many exam boards, universities, and banks email PDFs locked with your date of birth or roll number—or owner-locked so you cannot print or merge them with your application packet. FolioPDF unlocks them locally using QPDF WebAssembly so you never type your birth date or roll number into a third-party server.',
        ],
      },
      {
        heading: '5. Fix Typos on Phone-Scanned Notes or Screenshots',
        paragraphs: [
          'Need to fix a date, roll number, or label on a scanned handout or slide screenshot? Open the image in FolioPDF, run Local OCR to detect every text line on your device, click any line to edit text in place with automatic background healing, or use Magic Erase to clean stray marks and stamps.',
        ],
      },
    ],
    checklist: {
      heading: 'Before Submitting Your Exam or Assignment PDF',
      items: [
        'Check page order and rotate sideways phone scans in the left Pages sidebar.',
        'Verify the exported file size fits your portal limit (use Balanced or Compact compression in Export).',
        'If your PDF contains a sensitive ID number or phone number for a public sample, permanently redact it first.',
        'Open the downloaded PDF once in your browser to confirm every page, signature, and filled form box looks sharp.',
      ],
    },
    faqs: [
      {
        question: 'Does FolioPDF work on school Chromebooks and low-end laptops?',
        answer:
          'Yes. FolioPDF runs inside Chrome, Edge, Firefox, or Safari with no software install required, and virtualizes off-screen pages so long textbooks and lecture decks stay responsive.',
      },
      {
        question: 'Can I turn multiple phone photos of handwritten homework into one PDF?',
        answer:
          'Yes. Click Tools → Images to PDF (or select multiple JPG/PNG photos at once), reorder or rotate pages as needed, compress if your portal has a strict MB limit, and export one clean PDF.',
      },
      {
        question: 'Are there any student limits, watermarks, or sign-up walls?',
        answer:
          'None at all. Every tool—Merge, Split, Compress, Fill Forms, Sign, Unlock, Edit Text, Redact, and Screenshot OCR—is free with zero watermarks and zero accounts.',
      },
    ],
    primaryToolSlug: 'compress-pdf',
    primaryCtaLabel: 'Open Compress & Student PDF Tools',
    relatedToolSlugs: ['compress-pdf', 'merge-pdf', 'fill-pdf-form', 'unlock-pdf'],
    relatedGuideSlugs: [
      'compare/foliopdf-vs-adobe-smallpdf-ilovepdf',
      'guides/is-adobe-acrobat-worth-it',
      'guides/are-online-pdf-editors-safe',
    ],
    priority: '0.86',
  },
];

export const EDITORIAL_GUIDE_BY_SLUG: Record<EditorialGuideSlug, EditorialGuideSpec> =
  EDITORIAL_GUIDE_SPECS.reduce(
    (acc, spec) => {
      acc[spec.slug] = spec;
      return acc;
    },
    {} as Record<EditorialGuideSlug, EditorialGuideSpec>
  );

export function isEditorialGuideSlug(slug: string): slug is EditorialGuideSlug {
  return Object.prototype.hasOwnProperty.call(EDITORIAL_GUIDE_BY_SLUG, slug);
}
