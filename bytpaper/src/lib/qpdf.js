// Password protect and unlock via qpdf compiled to WASM (AES-256, R=6).
// pdf-lib has no encryption API and silently ignores password options.
// Dynamically imported only when protect or unlock runs.
import { ERR, assertPdfHeader, assertSize } from './errors.js';

let modulePromise = null;

async function getQpdf() {
  if (!modulePromise) {
    modulePromise = (async () => {
      const createModule = (await import('@neslinesli93/qpdf-wasm')).default;
      let locateFile;
      if (typeof window !== 'undefined') {
        const wasmUrl = (await import('@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url')).default;
        locateFile = () => wasmUrl;
      } else {
        const { fileURLToPath } = await import('node:url');
        const path = fileURLToPath(new URL('../../node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm', import.meta.url));
        locateFile = () => path;
      }
      return createModule({ locateFile, noInitialRun: true });
    })();
  }
  return modulePromise;
}

async function runQpdf(bytes, args) {
  assertPdfHeader(bytes);
  assertSize(bytes);
  const qpdf = await getQpdf();
  const stamp = Math.random().toString(36).slice(2);
  const inPath = `/in-${stamp}.pdf`;
  const outPath = `/out-${stamp}.pdf`;
  qpdf.FS.writeFile(inPath, bytes);
  let rc;
  try {
    rc = qpdf.callMain([...args, '--', inPath, outPath]);
  } catch (e) {
    rc = typeof e?.status === 'number' ? e.status : 2;
  }
  if (typeof process !== 'undefined') process.exitCode = 0;
  let out = null;
  try { out = qpdf.FS.readFile(outPath); } catch { /* no output produced */ }
  try { qpdf.FS.unlink(inPath); } catch { /* already gone */ }
  try { qpdf.FS.unlink(outPath); } catch { /* already gone */ }
  return { rc, out };
}

/**
 * Encrypt with AES-256. Owner password defaults to the user password.
 * Optional permissions object sets advisory print/extract/modify flags.
 */
export async function protectPdf(bytes, userPassword, ownerPassword, permissions = null) {
  if (!userPassword || userPassword.length < 4) {
    throw new Error('Choose a password of at least 4 characters. Longer is stronger, and there is no way to recover it if you forget it.');
  }
  const owner = ownerPassword || userPassword;
  const args = ['--encrypt', userPassword, owner, '256'];
  if (permissions) {
    if (permissions.print && ['none', 'low', 'full'].includes(permissions.print)) {
      args.push(`--print=${permissions.print}`);
    }
    if (typeof permissions.copy === 'boolean') {
      args.push(`--extract=${permissions.copy ? 'y' : 'n'}`);
    }
    if (permissions.modify && ['none', 'assembly', 'form', 'annotate', 'all'].includes(permissions.modify)) {
      args.push(`--modify=${permissions.modify}`);
    }
  }
  const { rc, out } = await runQpdf(bytes, args);
  if (rc !== 0 || !out?.length) {
    throw ERR.corrupt('qpdf could not encrypt this file; it may already be encrypted or damaged');
  }
  return out;
}

/** Remove password protection. Requires the correct password; no cracking. */
export async function unlockPdf(bytes, password) {
  if (!password) throw new Error('Enter the current password for this PDF. Bytpaper can only remove protection when you know the password.');
  const { rc, out } = await runQpdf(bytes, [`--password=${password}`, '--decrypt']);
  if (rc !== 0 || !out?.length) throw ERR.wrongPassword();
  return out;
}
