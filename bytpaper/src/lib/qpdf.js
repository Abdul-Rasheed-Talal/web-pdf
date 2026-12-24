// Password protect / unlock via real qpdf compiled to WASM (AES-256, R=6).
// pdf-lib has NO encryption and silently ignores password options — never
// use it for this (T03 spike finding). This module is dynamically imported
// only when the protect/unlock tool runs, so the 1.3 MB wasm never loads
// for other tools.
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
        const path = new URL('../../node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm', import.meta.url).pathname;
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
    // Emscripten throws ExitStatus for non-zero exits in some builds.
    rc = typeof e?.status === 'number' ? e.status : 2;
  }
  // Emscripten may set process.exitCode in Node; the rc above is the truth.
  if (typeof process !== 'undefined') process.exitCode = 0;
  let out = null;
  try { out = qpdf.FS.readFile(outPath); } catch { /* no output produced */ }
  try { qpdf.FS.unlink(inPath); } catch { /* already gone */ }
  try { qpdf.FS.unlink(outPath); } catch { /* already gone */ }
  return { rc, out };
}

/** Encrypt with AES-256. Owner password defaults to the user password. */
export async function protectPdf(bytes, userPassword, ownerPassword) {
  if (!userPassword || userPassword.length < 4) {
    throw new Error('Choose a password of at least 4 characters. Longer is stronger — there is no way to recover it if you forget it.');
  }
  const owner = ownerPassword || userPassword;
  const { rc, out } = await runQpdf(bytes, ['--encrypt', userPassword, owner, '256']);
  if (rc !== 0 || !out?.length) {
    throw ERR.corrupt('qpdf could not encrypt this file — it may already be encrypted or damaged');
  }
  return out;
}

/** Remove password protection. Requires the correct password — no cracking. */
export async function unlockPdf(bytes, password) {
  if (!password) throw new Error('Enter the current password for this PDF. Bytpaper can only remove protection when you know the password.');
  const { rc, out } = await runQpdf(bytes, [`--password=${password}`, '--decrypt']);
  if (rc !== 0 || !out?.length) throw ERR.wrongPassword();
  return out;
}
