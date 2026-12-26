// Single source of truth for tools: used by the editor UI and by
// scripts/prerender.mjs to generate one SEO landing page per tool.
// Honest labels only: "Add text" is not "Edit text", a signature image
// is a simple signature, unlock needs the correct password, and redaction
// rasterizes redacted pages to permanently destroy underlying content.
export const SITE = {
  name: 'Bytpaper',
  byline: 'Bytpaper by Bytellia',
  origin: 'https://bytpaper.bytellia.com',
  tagline: 'PDF tools that never upload your file.',
};

export const TOOL_CATEGORIES = [
  { id: 'edit', label: 'Edit & markup' },
  { id: 'pages', label: 'Pages & organize' },
  { id: 'sign', label: 'Sign & forms' },
  { id: 'security', label: 'Protect & convert' },
];

export const TOOLS = [
  // Edit & markup
  {
    id: 'edit-text', slug: 'edit-pdf-text', category: 'edit', name: 'Edit text', verb: 'Edit existing text in a PDF',
    shortDesc: 'Click any existing text line on the page to modify, replace, or delete it.',
    title: 'Edit existing PDF text on-device, no upload | Bytpaper by Bytellia',
    description: 'Click directly on existing text in a PDF to fix typos, replace lines, or delete text in your browser with automatic background and font matching. No upload, no watermark.',
    intro: 'Click or tap any existing text line directly on the PDF page. Bytpaper detects the line text, font style, size, and page background colour so you can edit or delete it with live on-page preview.',
    steps: ['Open your PDF and click any highlighted text line on the page.', 'Modify or clear the text, and fine-tune font, size, or colours if needed.', 'Apply to update the PDF live. Enable "Erase original text underneath" to permanently remove old text from search and extraction.'],
    note: 'Default fast mode keeps the page crisp vector by covering the original text box with the sampled background colour and writing your edited text on top (old text underneath may still be extractable). Enable "Erase original text underneath" to permanently destroy the old text on that page before writing crisp replacement text.',
  },
  {
    id: 'add-text', slug: 'add-text-to-pdf', category: 'edit', name: 'Add text', verb: 'Add text to a PDF',
    shortDesc: 'Type English or Urdu/Arabic Nastaliq text anywhere on a page.',
    title: 'Add text to a PDF (overlay) | Bytpaper by Bytellia',
    description: 'Type new text onto a PDF page with Helvetica, Times, Courier, or Urdu/Arabic Nastaliq. Adds text on top without uploading your file.',
    intro: 'Click or drag where text belongs and type with live placement preview. Honest scope: this adds a new text layer on top of the page and does not rewrite existing text underneath. Urdu/Arabic renders in Nastaliq with a searchable layer; copy order can still vary between PDF readers.',
    steps: ['Open your PDF or start a blank page.', 'Drag the live text box on the page and set font, size, alignment, or cover background.', 'Apply and download. Original text underneath stays unchanged.'],
    note: 'Do not use added text or white cover boxes to hide sensitive information; covered text can still be extracted. Use Redact PDF to permanently destroy sensitive regions.',
  },
  {
    id: 'insert-image', slug: 'add-image-to-pdf', category: 'edit', name: 'Image & stamps', verb: 'Add images or stamps to a PDF',
    shortDesc: 'Place PNG/JPG logos or vector stamps like Approved and Confidential.',
    title: 'Add images and stamps to a PDF, on-device | Bytpaper by Bytellia',
    description: 'Insert PNG or JPG images and crisp vector stamps (Approved, Confidential, Draft, Paid) onto any PDF page directly in your browser. No upload.',
    intro: 'Drop a company logo, photo, or seal onto any page with a live draggable frame, or apply dated vector stamps such as Approved, Confidential, Draft, Paid, Reviewed, or Void.',
    steps: ['Open your PDF and choose Image or Stamp.', 'Drag and resize the live box directly on the page.', 'Apply to the page and download.'],
    note: 'Images and stamps are placed on top of the page; they do not erase content underneath.',
  },
  {
    id: 'shapes', slug: 'draw-shapes-on-pdf', category: 'edit', name: 'Shapes & cover', verb: 'Draw shapes or whiteout cover on a PDF',
    shortDesc: 'Draw rectangles, ellipses, lines, arrows, or visual cover boxes.',
    title: 'Draw shapes and whiteout cover on a PDF | Bytpaper by Bytellia',
    description: 'Add vector rectangles, circles, lines, arrows, and visual cover-up boxes to a PDF on your device. No upload, no signup, no watermark.',
    intro: 'Call out sections with clean vector rectangles, ellipses, lines, and arrows, or place a solid visual cover box before adding replacement text.',
    steps: ['Open your PDF and pick rectangle, ellipse, line, arrow, or whiteout cover.', 'Drag on the page to position and resize.', 'Choose stroke, fill, and opacity, then apply.'],
    note: 'A whiteout cover hides text visually only; underlying text can still be extracted. For sensitive data, use Redact PDF instead.',
  },
  {
    id: 'annotate', slug: 'annotate-pdf', category: 'edit', name: 'Annotate', verb: 'Highlight, underline, draw, and add notes',
    shortDesc: 'Real PDF highlights, underlines, strikeouts, sticky notes, and freehand pen.',
    title: 'Annotate PDF: highlight, underline, strikeout, draw, notes | Bytpaper by Bytellia',
    description: 'Add real PDF highlight, underline, strikeout, and sticky-note annotations plus multi-width freehand drawing entirely on your device.',
    intro: 'Mark up documents for review with real PDF markup annotations (highlight, underline, strikeout, and sticky notes) or sketch freehand strokes with custom pen width.',
    steps: ['Open your PDF and select highlight, underline, strikeout, note, or freehand draw.', 'Drag across the page or sketch directly.', 'Apply to save real annotations into the PDF.'],
    note: 'Highlights, underlines, strikeouts, and sticky notes are real PDF annotations visible in Acrobat and Chrome. Freehand strokes are flattened onto the page.',
  },
  {
    id: 'redact', slug: 'redact-pdf', category: 'edit', name: 'Redact PDF', verb: 'Permanently redact sensitive areas',
    shortDesc: 'Burn out sensitive regions by rasterizing redacted pages so text is gone.',
    title: 'Redact PDF permanently on-device | Bytpaper by Bytellia',
    description: 'Permanently remove sensitive text and regions from PDF pages on your device. Redacted pages are rasterized so hidden text cannot be extracted.',
    intro: 'Draw one or more redaction boxes over sensitive information on a page. When applied, Bytpaper renders only the redacted pages to high-resolution images with those regions permanently burned out, destroying the underlying text layer.',
    steps: ['Open your PDF and drag redaction boxes over every sensitive area.', 'Review the marked boxes carefully before applying.', 'Apply permanent redaction and download.'],
    note: 'Honest trade-off: pages you redact become flat high-DPI images (text selection on those pages is removed) so no hidden text survives underneath. Unredacted pages keep their original vectors. Always verify the downloaded file.',
  },
  {
    id: 'header-footer', slug: 'pdf-header-footer-bates', category: 'edit', name: 'Headers & Bates', verb: 'Add headers, footers, or Bates numbers',
    shortDesc: 'Running headers, footers with page tokens, and sequential Bates stamps.',
    title: 'Add PDF headers, footers, and Bates numbering | Bytpaper by Bytellia',
    description: 'Add running headers and footers with page numbers, dates, and filenames, or stamp sequential Bates numbers on-device. No upload.',
    intro: 'Format reports, manuals, and legal exhibits with left, center, and right headers or footers using smart tokens ({page}, {total}, {date}, {filename}), or apply zero-padded Bates numbering.',
    steps: ['Open your PDF and choose Headers/Footers or Bates numbering.', 'Configure text, tokens or prefix, margin, and page range.', 'Apply across your document and download.'],
    note: 'Headers, footers, and Bates stamps are drawn inside the page margins on top of existing content.',
  },
  {
    id: 'watermark', slug: 'watermark-pdf', category: 'edit', name: 'Watermark', verb: 'Add a watermark or page numbers',
    shortDesc: 'Centered or tiled text watermarks with angle, opacity, and page numbers.',
    title: 'Add watermark and page numbers to a PDF | Bytpaper by Bytellia',
    description: 'Stamp centered or tiled diagonal watermarks with custom opacity, size, and color, plus page numbers on every page, on-device.',
    intro: 'Mark drafts, add a company name across pages in centered or tiled mode, or number pages in any corner or margin.',
    steps: ['Open your PDF.', 'Enter watermark text, tune angle/opacity/tiling, and optionally turn on page numbers.', 'Apply and download the stamped PDF.'],
    note: 'A watermark is a visual mark, not copy protection.',
  },

  // Pages & organize
  {
    id: 'organize', slug: 'organize-pdf', category: 'pages', name: 'Organize pages', verb: 'Reorder, insert, duplicate, rotate, or delete pages',
    shortDesc: 'Visual page grid with drag-and-drop reorder, blank pages, and PDF insert.',
    title: 'Organize PDF pages: reorder, rotate, duplicate, insert, delete | Bytpaper by Bytellia',
    description: 'Visual page grid and keyboard-friendly page organizer: drag to reorder, rotate in 90 degree steps, duplicate, insert blank pages or another PDF, and delete pages on-device.',
    intro: 'Inspect every page in a responsive visual grid. Drag or use buttons to reorder, rotate sideways scans, duplicate pages, reverse order, insert blank pages, splice in another PDF, or delete blanks.',
    steps: ['Open your PDF and switch to the visual page grid or use the page list.', 'Reorder, rotate, duplicate, insert, or delete pages.', 'Apply changes and download.'],
    note: 'At least one page must remain so Bytpaper never produces an empty file.',
  },
  {
    id: 'merge', slug: 'merge-pdf', category: 'pages', name: 'Merge PDF', verb: 'Merge PDFs',
    shortDesc: 'Combine multiple PDFs in any order, entirely in your browser.',
    title: 'Merge PDF files online, on your device | Bytpaper by Bytellia',
    description: 'Combine several PDFs into one, in the order you choose. Merging happens entirely in your browser: files are never uploaded, no signup, no watermark.',
    intro: 'Add two or more PDFs, arrange them in order, and combine them into one clean document. Everything runs on your device and your files never leave your browser.',
    steps: ['Add your PDF files.', 'Reorder them with the up/down controls.', 'Merge and download. No watermark, no signup.'],
    note: 'Password-protected PDFs must be unlocked first with their password.',
  },
  {
    id: 'split', slug: 'split-pdf', category: 'pages', name: 'Split PDF', verb: 'Split a PDF',
    shortDesc: 'Extract specific ranges (1, 3-5, odd, even) or split into equal parts.',
    title: 'Split PDF: extract pages or split every N pages | Bytpaper by Bytellia',
    description: 'Extract a page range like 1, 3-5, 8, odd, or even, or split a PDF into equal chunks. On-device only: no upload, no signup, no watermark.',
    intro: 'Pull out the exact pages you need using ranges, odd/even shortcuts, or split a long document into equal parts. Processed in your browser and never uploaded.',
    steps: ['Open your PDF.', 'Enter a selection like 1, 3-5, 8 or choose split every N pages.', 'Download the extracted PDF or parts.'],
    note: 'Page numbers start at 1. Selections outside the document are rejected with a clear message.',
  },
  {
    id: 'rotate', slug: 'rotate-pdf', category: 'pages', name: 'Rotate PDF', verb: 'Rotate PDF pages',
    shortDesc: 'Permanently rotate all, odd, even, or selected pages in 90 degree steps.',
    title: 'Rotate PDF pages 90, 180, or 270 degrees | Bytpaper by Bytellia',
    description: 'Rotate all pages, odd/even pages, or a selected range of a PDF permanently. Runs in your browser with no upload and no watermark.',
    intro: 'Fix sideways scans permanently so they open upright in every PDF reader. Choose current page, all pages, odd/even, or a range.',
    steps: ['Open your PDF.', 'Choose pages and the rotation angle (90, 180, or 270 degrees).', 'Apply and download the rotated PDF.'],
    note: 'Rotation is saved into the PDF page dictionary, not just the viewer.',
  },
  {
    id: 'crop', slug: 'crop-pdf', category: 'pages', name: 'Crop PDF', verb: 'Crop PDF pages',
    shortDesc: 'Live visual crop handles on the page, or exact % / mm margins.',
    title: 'Crop PDF pages: live handles and exact margins | Bytpaper by Bytellia',
    description: 'Crop all pages or a selected range using live draggable crop handles on the page or exact percent/millimetre margins. On-device, no upload.',
    intro: 'Trim wide scanner borders or isolate a section by dragging the live crop frame directly on the page, or type exact margins in percent or millimetres.',
    steps: ['Open your PDF.', 'Drag the live crop frame on the page or enter side margins.', 'Apply to the current page, all pages, or a range, then download.'],
    note: 'Cropping resizes the visible page box; content outside it is hidden, not deleted, and other tools can still extract it. Use Redact PDF to remove sensitive content.',
  },

  // Sign & forms
  {
    id: 'sign', slug: 'sign-pdf', category: 'sign', name: 'Sign PDF', verb: 'Sign a PDF',
    shortDesc: 'Draw, type, or upload a simple signature with live placement and audit JSON.',
    title: 'Sign a PDF: simple signature with audit record | Bytpaper by Bytellia',
    description: 'Draw, type, or upload your signature and place it live on the page. Includes an embedded and downloadable SHA-256 audit record. Simple signature, honestly labelled.',
    intro: 'Draw with mouse or finger, type your name, or upload a transparent signature image, then drag and resize it right on the page. Includes an audit JSON with SHA-256 hashes before and after signing, UTC timestamp, and optional signer details.',
    steps: ['Open your PDF and draw, type, or upload your signature.', 'Drag and resize the live signature box on the page.', 'Sign and download both the signed PDF and the audit record.'],
    note: 'This is a simple electronic signature (an image on the page plus an audit record), not a certificate-based digital signature (PAdES/QES) and not notarisation. Legal effect depends on your jurisdiction and document type.',
  },
  {
    id: 'forms', slug: 'fill-pdf-form', category: 'sign', name: 'Fill form', verb: 'Fill a PDF form',
    shortDesc: 'Auto-detect and fill AcroForm text, checkbox, dropdown, and radio fields.',
    title: 'Fill PDF form fields online, on-device | Bytpaper by Bytellia',
    description: 'Automatically detect and fill AcroForm text fields, checkboxes, dropdowns, and radio buttons in your browser with optional flattening. XFA declared unsupported.',
    intro: 'Bytpaper automatically detects fillable AcroForm fields when you open a form PDF so you can type answers without printing. Flattening is optional and clearly labelled.',
    steps: ['Open the form PDF; detected fields load automatically.', 'Fill text inputs, checkboxes, dropdowns, and radio options.', 'Save with editable fields or flatten them into fixed text.'],
    note: 'XFA forms (used by some government agencies) are not supported and will say so plainly. PDF JavaScript is never executed.',
  },

  // Protect & convert
  {
    id: 'protect', slug: 'protect-pdf', category: 'security', name: 'Protect PDF', verb: 'Password-protect a PDF',
    shortDesc: 'Real AES-256 encryption via on-device qpdf-WASM plus permission flags.',
    title: 'Password-protect a PDF with AES-256, on-device | Bytpaper by Bytellia',
    description: 'Encrypt a PDF with AES-256 and optional print/copy permissions using qpdf running in your browser. Password and file never leave your device.',
    intro: 'Lock a document with AES-256 encryption using the open-source qpdf engine running locally in your browser, with optional print and copy permission settings.',
    steps: ['Open your PDF.', 'Set a strong password and optional permission settings.', 'Download the encrypted PDF and verify it prompts for your password.'],
    note: 'There is no password recovery. If you forget the password, nobody can open the file, including Bytellia. Permission flags are advisory and depend on the reader.',
  },
  {
    id: 'unlock', slug: 'unlock-pdf', category: 'security', name: 'Unlock PDF', verb: 'Remove a PDF password you know',
    shortDesc: 'Decrypt a protected PDF locally when you know its password.',
    title: 'Unlock a PDF with its password | Bytpaper by Bytellia',
    description: 'Remove password protection from a PDF when you know the correct password, locally on your device with qpdf. Bytpaper does not crack passwords.',
    intro: 'Enter the document password to produce an unprotected copy for merging, organizing, or archiving. Works only with the real password.',
    steps: ['Open the protected PDF.', 'Enter its current password.', 'Download the unlocked copy.'],
    note: 'Bytpaper cannot recover or crack a forgotten password.',
  },
  {
    id: 'compress', slug: 'compress-pdf', category: 'security', name: 'Compress PDF', verb: 'Compress a PDF',
    shortDesc: 'Lossless structure optimize or Compact JPEG raster mode with real sizes.',
    title: 'Compress PDF on-device: lossless or compact raster | Bytpaper by Bytellia',
    description: 'Reduce PDF size on your device with either lossless object-stream re-save or Compact raster JPEG recompression, showing exact before/after sizes.',
    intro: 'Choose Lossless mode (object streams plus metadata removal; keeps vector text crisp) or Compact raster mode (re-encodes pages as JPEG at chosen DPI and quality for scanned or photo-heavy PDFs). Exact before/after bytes are always shown.',
    steps: ['Open your PDF and choose Lossless or Compact raster mode.', 'Pick quality/DPI if using Compact mode.', 'Compress, inspect real byte savings, and download.'],
    note: 'Lossless mode does not recompress embedded images. Compact raster mode converts pages to JPEG images, removing selectable text. If a file does not shrink, your original is returned unchanged.',
  },
  {
    id: 'images-to-pdf', slug: 'images-to-pdf', category: 'security', name: 'Images to PDF', verb: 'Turn images into a PDF',
    shortDesc: 'Combine PNG or JPG photos into A4, Letter, or Fit-to-Image PDF pages.',
    title: 'Images to PDF: PNG and JPG to PDF on-device | Bytpaper by Bytellia',
    description: 'Combine PNG and JPG images into one PDF with A4, Letter, or Fit-to-Image sizing, orientation, and margins, entirely in your browser.',
    intro: 'Turn document photos, ID scans, or screenshots into a single clean PDF with customizable page size, orientation, and margins.',
    steps: ['Add PNG or JPG images and reorder them.', 'Choose page size (A4, Letter, or Fit to image), orientation, and margins.', 'Create and open or download the PDF.'],
    note: 'Images are embedded as-is (no OCR), so text inside pictures remains non-selectable.',
  },
  {
    id: 'pdf-to-images', slug: 'pdf-to-images', category: 'security', name: 'Export images & text', verb: 'Export PDF pages as images or text',
    shortDesc: 'Export PNG or JPG pages at 1x to 3x scale, or extract plain text.',
    title: 'PDF to PNG/JPG images and text extraction | Bytpaper by Bytellia',
    description: 'Render PDF pages to PNG or JPG images at 1x, 2x, or 3x scale, or extract document text as plain .txt, entirely on your device.',
    intro: 'Export the current page, a page range, or every page as crisp PNG or JPG images, or extract the selectable text layer to clipboard or .txt.',
    steps: ['Open your PDF and pick PNG or JPG plus resolution scale.', 'Export the current page, a range, or all pages.', 'Or copy/download the extracted text layer.'],
    note: 'Higher scale produces sharper images and larger files. Scanned PDFs without a text layer cannot be text-extracted without OCR.',
  },
  {
    id: 'metadata', slug: 'edit-pdf-metadata', category: 'security', name: 'Metadata & info', verb: 'View, edit, or strip PDF metadata',
    shortDesc: 'Inspect document properties, edit info fields, or strip metadata and XMP.',
    title: 'Edit or strip PDF metadata on-device | Bytpaper by Bytellia',
    description: 'View document properties, change title, author, subject, keywords, creator, and dates, or strip all document metadata and XMP packets in your browser.',
    intro: 'Inspect page dimensions and document metadata, update title, author, keywords, or dates, or strip all info dictionary fields and XMP packets before sharing.',
    steps: ['Open your PDF to view its current metadata and page geometry.', 'Edit fields or choose Strip all metadata.', 'Save and download the updated PDF.'],
    note: 'Bytpaper edits the document information dictionary. Removing an existing XMP packet is on by default so readers show your edited fields; custom XMP fields are not preserved.',
  },
];

export const toolById = (id) => TOOLS.find((t) => t.id === id);
export const toolsByCategory = (catId) => TOOLS.filter((t) => t.category === catId);
