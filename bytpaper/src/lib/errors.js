// Typed, user-facing errors. Every failure path in Bytpaper must surface one
// of these (or a plain Error with a clear message) — never silent failure,
// never fake success.
export class BytpaperError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BytpaperError';
    this.code = code;
  }
}

export const ERR = {
  notPdf: () => new BytpaperError('not-pdf', 'That file is not a PDF. Choose a file that starts with the PDF header (%PDF-).'),
  corrupt: (detail) => new BytpaperError('corrupt', `This PDF appears to be corrupt or unsupported and could not be opened${detail ? ` (${detail})` : ''}. Try re-exporting it from the app that created it.`),
  encrypted: () => new BytpaperError('encrypted', 'This PDF is password-protected. Enter its password to open it, or use Unlock PDF first. Bytpaper cannot remove a password you do not know.'),
  wrongPassword: () => new BytpaperError('wrong-password', 'That password did not open this PDF. Check it and try again.'),
  empty: () => new BytpaperError('empty', 'This PDF has no pages, so there is nothing to work on.'),
  tooLarge: (mb, capMb) => new BytpaperError('too-large', `This file is ${mb} MB. The on-device limit is ${capMb} MB so your browser does not run out of memory. Split it or compress it first.`),
  badRange: (s) => new BytpaperError('bad-range', `"${s}" is not a valid page selection. Use pages and ranges like 1, 3-5, 8.`),
  xfa: () => new BytpaperError('xfa', 'This is an XFA form, which Bytpaper does not support. Open it in Adobe Acrobat to fill it.'),
  noFields: () => new BytpaperError('no-fields', 'This PDF has no fillable form fields. You can still add text or a signature on top of the page.'),
};

export const LIMITS = { maxBytes: 100 * 1024 * 1024, maxPages: 500, warnBytes: 50 * 1024 * 1024 };

export function assertPdfHeader(bytes) {
  if (!bytes || bytes.length < 5) throw ERR.notPdf();
  const head = String.fromCharCode(...bytes.slice(0, 5));
  if (head !== '%PDF-') throw ERR.notPdf();
}

export function assertSize(bytes) {
  if (bytes.length > LIMITS.maxBytes) {
    throw ERR.tooLarge((bytes.length / 1048576).toFixed(1), LIMITS.maxBytes / 1048576);
  }
}
