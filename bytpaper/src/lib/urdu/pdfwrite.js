// Urdu/Arabic overlay PDF writing — the T04 spike's winning recipe
// (variants 14/17), ported from ~/workspace/bytpaper-spike-urdu/src/pdfwrite.mjs:
//
//   1. Visible text = HarfBuzz-shaped glyph OUTLINES, one reusable Form
//      XObject per distinct glyph, placed absolutely. Extraction-silent and
//      visually exact (joining, GPOS offsets, digit order all baked in).
//      No font program is embedded, so Nastaliq's shared skeleton/dot glyphs
//      cannot poison a ToUnicode map (the failure that killed every
//      real-glyph-text variant in the spike).
//   2. Searchable layer = one invisible (Tr 3) Tj per line carrying the line
//      in VISUAL character order, Tz-scaled to the line width, in a
//      non-embedded Helvetica with a custom encoding + ToUnicode, wrapped in
//      /ActualText (exact logical string) + /Lang (ur). PDF.js reverses RTL
//      Tj strings back to logical order, so extraction returns the exact
//      logical string (8/9 spike corpus lines; ZWNJ is stripped by PDF.js).
//      ActualText is ignored by PDF.js/poppler but is the spec mechanism
//      Acrobat-class readers and screen readers use, so it stays.
//      The invisible font MUST carry real /Widths + /FontDescriptor and
//      uniXXXX glyph names: the first version omitted them (fake /g0 names
//      absent from Helvetica's AFM), so poppler/pdfium-class readers gave
//      every character ~zero width — the line's selection box collapsed to
//      ~3pt and long-press copy failed on Abdul's phone (2026-12-24), even
//      though PDF.js substituted widths and extraction tests passed.
//      Widths are proportional to the shaped glyph advances so word
//      selection boxes land on the visible words.
//      Honest limits: poppler-based readers character-reverse RTL words on
//      copy, and Acrobat/Chrome copy was not testable locally — UI copy must
//      not claim copy/search works identically in every reader. Even PDF.js
//      segment-flips one short shape (single RTL word + colon + trailing
//      number, e.g. "فون: 0300-1234567" extracts number-first) although the
//      visual order and /ActualText are exact; digit tokens never flip.
import { PDFName, PDFNumber, PDFDict, PDFArray } from 'pdf-lib';

const num = (v) => {
  const s = v.toFixed(4).replace(/\.?0+$/, ''); // 4dp: cm scale 18/2048 must not round
  return s === '-0' ? '0' : s;
};

const utf16beHex = (str) => {
  let hex = '';
  for (let i = 0; i < str.length; i++) hex += str.charCodeAt(i).toString(16).padStart(4, '0');
  return hex.toUpperCase();
};
const pdfTextStringHex = (str) => `<FEFF${utf16beHex(str)}>`; // UTF-16BE with BOM

const nameText = (pdfName) =>
  (typeof pdfName.decodeText === 'function' ? pdfName.decodeText() : String(pdfName).replace(/^\//, ''));

/**
 * Existing resource names on a page (following inherited Resources up the
 * Pages tree), so new Font/XObject entries never collide with the document's
 * own. Returns { font: Set<string>, xobject: Set<string> }.
 */
export function existingResourceNames(doc, page) {
  const ctx = doc.context;
  const names = { font: new Set(), xobject: new Set() };
  let node = page.node;
  while (node) {
    const resources = ctx.lookupMaybe(node.get(PDFName.of('Resources')), PDFDict);
    if (resources) {
      for (const [category, set] of [['Font', names.font], ['XObject', names.xobject]]) {
        const sub = ctx.lookupMaybe(resources.get(PDFName.of(category)), PDFDict);
        if (sub) for (const key of sub.keys()) set.add(nameText(key));
      }
      break; // nearest Resources wins, per PDF inheritance rules
    }
    node = ctx.lookupMaybe(node.get(PDFName.of('Parent')), PDFDict);
  }
  return names;
}

/** Allocate collision-free resource names like BytGx1, BytInv1, … */
export function makeNameAllocator(taken) {
  const used = new Set(taken);
  return (prefix) => {
    let n = 1;
    while (used.has(`${prefix}${n}`)) n++;
    const name = `${prefix}${n}`;
    used.add(name);
    return name;
  };
}

// Glyph outline as PDF path ops in font units (y up), no colour/state ops:
// colour is set by the caller so coloured text works. (The spike's XObject
// builder tried to strip a leading "0 g" with a regex that did not match its
// own header, which would have forced black; this port emits no header.)
function glyphPathOps(hbFont, gid) {
  const d = String(hbFont.font.glyphToPath(gid) ?? '');
  if (!d) return '';
  // HarfBuzz SVG path: absolute M/L/Q/Z in font units. Q (quadratic) is
  // converted to cubic c with the standard 2/3 control-point rule.
  const tokens = d.match(/[MLQZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  let ops = '';
  let i = 0, cmd = '', cx = 0, cy = 0;
  while (i < tokens.length) {
    if (/[MLQZ]/.test(tokens[i])) { cmd = tokens[i++]; if (cmd === 'Z') { ops += 'h\n'; continue; } }
    if (cmd === 'M' || cmd === 'L') {
      cx = +tokens[i++]; cy = +tokens[i++];
      ops += `${num(cx)} ${num(cy)} ${cmd === 'M' ? 'm' : 'l'}\n`;
      if (cmd === 'M') cmd = 'L';
    } else if (cmd === 'Q') {
      const qx = +tokens[i++], qy = +tokens[i++], x = +tokens[i++], y = +tokens[i++];
      const c1x = cx + (2 / 3) * (qx - cx), c1y = cy + (2 / 3) * (qy - cy);
      const c2x = x + (2 / 3) * (qx - x), c2y = y + (2 / 3) * (qy - y);
      ops += `${num(c1x)} ${num(c1y)} ${num(c2x)} ${num(c2y)} ${num(x)} ${num(y)} c\n`;
      cx = x; cy = y;
    } else break;
  }
  return ops + 'f\n';
}

/**
 * Register one Form XObject per distinct drawn glyph across all layouts.
 * hbFonts: { arabic: HbFont, latin: HbFont } keyed like layout glyphs.
 * Returns { xobjects: Map<resourceName, ref>, uniqueGlyphs, opsFor }.
 */
export function registerGlyphXObjects(doc, layouts, hbFonts, allocName) {
  const ctx = doc.context;
  const xobjects = new Map();
  const nameOf = new Map(); // `${fontKey}:${gid}` -> resourceName | null (no outline / .notdef)
  for (const layout of layouts) {
    for (const g of layout.glyphs) {
      if (g.draw === false || g.gid === 0) continue;
      const key = `${g.fontKey}:${g.gid}`;
      if (nameOf.has(key)) continue;
      const hbFont = hbFonts[g.fontKey];
      const ops = glyphPathOps(hbFont, g.gid);
      if (!ops) { nameOf.set(key, null); continue; }
      const ext = hbFont.font.glyphExtents(g.gid) ?? { xBearing: 0, yBearing: 0, width: 0, height: 0 };
      const stream = ctx.flateStream(new TextEncoder().encode(ops), {
        Type: 'XObject', Subtype: 'Form',
        BBox: [ext.xBearing - 10, ext.yBearing + ext.height - 10, ext.xBearing + ext.width + 10, ext.yBearing + 10],
      });
      const name = allocName('BytGx');
      xobjects.set(name, ctx.register(stream));
      nameOf.set(key, name);
    }
  }
  return {
    xobjects,
    uniqueGlyphs: xobjects.size,
    opsFor(layout, { xLeft, baselineY, color = { r: 0.04, g: 0.04, b: 0.04 } } = {}) {
      // q/Q + explicit state: colour/render-mode must not leak into (or be
      // inherited from) the page's existing content.
      let ops = `q ${num(color.r)} ${num(color.g)} ${num(color.b)} rg 0 Tr 100 Tz\n`;
      for (const g of layout.glyphs) {
        if (g.draw === false || g.gid === 0) continue;
        const name = nameOf.get(`${g.fontKey}:${g.gid}`);
        if (!name) continue;
        const scale = layout.fontSize / hbFonts[g.fontKey].upem;
        ops += `q ${num(scale)} 0 0 ${num(scale)} ${num(xLeft + g.x)} ${num(baselineY + g.y)} cm /${name} Do Q\n`;
      }
      return ops + 'Q\n';
    },
  };
}

/**
 * Invisible-layer font: standard Type1 Helvetica (never embedded), custom
 * Differences encoding + ToUnicode. Codes are arbitrary — glyphs are
 * invisible (Tr 3), so the font need not contain Urdu glyphs at all.
 * One instance holds up to 200 distinct characters; allocate per line.
 * widthOf(ch) optionally returns the character's advance in thousandths
 * of an em (from the shaped layout) so selection geometry matches the
 * visible glyphs; without it every character is 600 (0.6em).
 * /Widths, /FirstChar, /LastChar and a /FontDescriptor are mandatory:
 * without them several reader engines assign zero character width and
 * the text cannot be selected by touch (see header note).
 */
export function registerInvisibleSimpleFont(doc, chars, resourceName, widthOf) {
  if (chars.length > 200) {
    throw new Error(`That line has ${chars.length} different characters; the searchable layer supports 200 per line. Shorten the line.`);
  }
  const ctx = doc.context;
  const codeOfChar = new Map(chars.map((ch, i) => [ch, 32 + i]));
  const widthOfChar = new Map(chars.map((ch) => [
    ch, Math.max(30, Math.round(widthOf ? widthOf(ch) : 600)),
  ]));
  const differences = PDFArray.withContext(ctx);
  differences.push(PDFNumber.of(32));
  // uniXXXX names (Adobe Glyph List convention) so readers that derive
  // Unicode from glyph names also recover the right character.
  chars.forEach((ch) => {
    const cp = ch.codePointAt(0);
    differences.push(PDFName.of(cp === 32
      ? 'space'
      : `uni${cp.toString(16).toUpperCase().padStart(4, '0')}`));
  });
  const encoding = PDFDict.withContext(ctx);
  encoding.set(PDFName.of('Type'), PDFName.of('Encoding'));
  encoding.set(PDFName.of('Differences'), differences);

  let cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n` +
    `/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n` +
    `/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n` +
    `1 begincodespacerange\n<00> <FF>\nendcodespacerange\n${codeOfChar.size} beginbfchar\n`;
  for (const [ch, code] of codeOfChar) {
    cmap += `<${code.toString(16).padStart(2, '0').toUpperCase()}> <${utf16beHex(ch)}>\n`;
  }
  cmap += `endbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;

  const font = PDFDict.withContext(ctx);
  font.set(PDFName.of('Type'), PDFName.of('Font'));
  font.set(PDFName.of('Subtype'), PDFName.of('Type1'));
  font.set(PDFName.of('BaseFont'), PDFName.of('Helvetica'));
  font.set(PDFName.of('Encoding'), encoding);
  font.set(PDFName.of('ToUnicode'), ctx.register(ctx.flateStream(new TextEncoder().encode(cmap))));
  font.set(PDFName.of('FirstChar'), PDFNumber.of(32));
  font.set(PDFName.of('LastChar'), PDFNumber.of(31 + chars.length));
  const widths = PDFArray.withContext(ctx);
  chars.forEach((ch) => widths.push(PDFNumber.of(widthOfChar.get(ch))));
  font.set(PDFName.of('Widths'), widths);
  const descriptor = PDFDict.withContext(ctx);
  descriptor.set(PDFName.of('Type'), PDFName.of('FontDescriptor'));
  descriptor.set(PDFName.of('FontName'), PDFName.of('Helvetica'));
  descriptor.set(PDFName.of('Flags'), PDFNumber.of(32));
  const bbox = PDFArray.withContext(ctx);
  [-166, -225, 1000, 931].forEach((v) => bbox.push(PDFNumber.of(v)));
  descriptor.set(PDFName.of('FontBBox'), bbox);
  descriptor.set(PDFName.of('Ascent'), PDFNumber.of(718));
  descriptor.set(PDFName.of('Descent'), PDFNumber.of(-207));
  descriptor.set(PDFName.of('CapHeight'), PDFNumber.of(718));
  descriptor.set(PDFName.of('StemV'), PDFNumber.of(88));
  descriptor.set(PDFName.of('ItalicAngle'), PDFNumber.of(0));
  font.set(PDFName.of('FontDescriptor'), ctx.register(descriptor));
  return { ref: ctx.register(font), resourceName, codeOfChar, widthOfChar };
}

/**
 * One invisible Tj per line, visual character order, Tz-scaled to the line
 * width so selection/search highlight lands on the line. Wrapped in
 * /ActualText + /Lang and q/Q (Tr 3 / Tz must not leak into later text —
 * a bug the spike's visual check caught).
 */
export function invisibleLineVisualOps(layout, invFont, { xLeft, baselineY } = {}) {
  const str = layout.visualText;
  // Scale so the sum of the declared /Widths spans exactly the visible
  // line width — selection/search geometry then covers the glyphs.
  const naturalWidth = [...str].reduce(
    (sum, ch) => sum + ((invFont.widthOfChar?.get(ch) ?? 600) / 1000) * layout.fontSize, 0);
  const tz = Math.min(1000, Math.max(5, (layout.width / Math.max(1, naturalWidth)) * 100));
  const codes = [...str].map((ch) => invFont.codeOfChar.get(ch).toString(16).padStart(2, '0').toUpperCase()).join('');
  return 'q\n' +
    `/Span <</ActualText ${pdfTextStringHex(layout.text)} /Lang (${layout.baseDir === 'rtl' ? 'ur' : 'en'})>> BDC\n` +
    `BT /${invFont.resourceName} ${num(layout.fontSize)} Tf 3 Tr ${num(tz)} Tz 1 0 0 1 ${num(xLeft)} ${num(baselineY)} Tm <${codes}> Tj ET\n` +
    'EMC\nQ\n';
}

/**
 * Merge new Font/XObject entries into the page's existing Resources without
 * disturbing anything already there. Inherited Resources (from the Pages
 * tree) and possibly-shared dictionaries are cloned first, so sibling pages
 * are never mutated. Other resource categories (ExtGState, ColorSpace,
 * Pattern, Shading, Properties, ProcSet) are carried over untouched.
 */
export function mergePageResources(doc, page, { fonts = new Map(), xobjects = new Map() } = {}) {
  const ctx = doc.context;
  let inherited;
  let node = page.node;
  while (node && !inherited) {
    inherited = ctx.lookupMaybe(node.get(PDFName.of('Resources')), PDFDict);
    if (!inherited) node = ctx.lookupMaybe(node.get(PDFName.of('Parent')), PDFDict);
  }
  const resources = PDFDict.withContext(ctx);
  if (inherited) {
    for (const [key, value] of inherited.entries()) resources.set(key, value);
  }
  for (const [category, additions] of [['Font', fonts], ['XObject', xobjects]]) {
    if (!additions.size) continue;
    const existing = inherited
      ? ctx.lookupMaybe(inherited.get(PDFName.of(category)), PDFDict)
      : undefined;
    const sub = PDFDict.withContext(ctx);
    if (existing) for (const [key, value] of existing.entries()) sub.set(key, value);
    for (const [name, ref] of additions) sub.set(PDFName.of(name), ref);
    resources.set(PDFName.of(category), ctx.register(sub));
  }
  page.node.set(PDFName.of('Resources'), ctx.register(resources));
}

/**
 * Append a content stream after the page's existing content (single stream
 * or array), preserving everything already drawn. Our ops are wrapped in
 * q/Q by the caller so graphics state cannot leak either way.
 */
export function appendContentStream(doc, page, ops) {
  const ctx = doc.context;
  const newRef = ctx.register(ctx.flateStream(new TextEncoder().encode(ops)));
  const existing = page.node.get(PDFName.of('Contents'));
  if (!existing) {
    page.node.set(PDFName.of('Contents'), newRef);
    return;
  }
  const existingArray = ctx.lookupMaybe(existing, PDFArray);
  const contents = PDFArray.withContext(ctx);
  if (existingArray) {
    for (let i = 0; i < existingArray.size(); i++) contents.push(existingArray.get(i));
  } else {
    contents.push(existing);
  }
  contents.push(newRef);
  page.node.set(PDFName.of('Contents'), ctx.register(contents));
}

