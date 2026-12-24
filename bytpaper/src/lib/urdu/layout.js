// Urdu/Arabic text layout: Unicode BiDi segmentation (bidi-js) followed by
// HarfBuzz shaping (harfbuzzjs WASM), per directional run.
//
// Ported from the T04 spike (~/workspace/bytpaper-spike-urdu/src/layout.mjs,
// report: proactivity/webpdf-rebuild/T04-urdu-harfbuzz-spike.md), which
// proved this recipe on a 9-line corpus: correct Nastaliq joining, correct
// digit/phone/parenthesis order, and exact logical-order extraction in
// PDF.js for 8/9 lines (9th differs only by a ZWNJ PDF.js itself strips).
//
// This module is only ever reached through a dynamic import from the
// Add-text panel, so harfbuzz.wasm + bidi-js stay out of the initial bundle.
import * as hb from 'harfbuzzjs';
import bidiFactory from 'bidi-js';

const bidi = bidiFactory();

export class HbFont {
  constructor(key, bytes, { script, lang }) {
    this.key = key;
    this.bytes = bytes;
    this.script = script;
    this.lang = lang;
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    this.face = new hb.Face(new hb.Blob(buf));
    this.font = new hb.Font(this.face);
    this.upem = this.face.upem;
    this.font.setScale(this.upem, this.upem); // positions come back in font units
    const ext = this.font.hExtents();
    this.ascentEm = ext.ascender / this.upem;   // Nastaliq 1.904
    this.descentEm = ext.descender / this.upem; // Nastaliq -0.596 (line box 2.5em)
  }

  // Shape one directional run. Glyphs come back in HarfBuzz output order
  // (visual left-to-right for both LTR and RTL runs), advances/offsets in
  // font units. GPOS offsets are honoured by absolute positioning later —
  // that is what stops Nastaliq clusters overlapping (the fontkit failure).
  shapeRun(text, direction) {
    const buffer = new hb.Buffer();
    buffer.addText(text);
    buffer.setDirection(direction === 'rtl' ? hb.Direction.RTL : hb.Direction.LTR);
    buffer.setScript(this.script);
    buffer.setLanguage(this.lang);
    buffer.setClusterLevel(hb.ClusterLevel.MONOTONE_CHARACTERS);
    hb.shape(this.font, buffer);
    const infos = buffer.getGlyphInfos();
    const positions = buffer.getGlyphPositions();
    return infos.map((info, i) => ({
      gid: info.codepoint, // GID despite the property name
      cluster: info.cluster, // UTF-16 index into `text`
      xAdvance: positions[i].xAdvance,
      yAdvance: positions[i].yAdvance,
      xOffset: positions[i].xOffset,
      yOffset: positions[i].yOffset,
    }));
  }
}

const ARABIC_RANGES = [
  [0x0600, 0x06ff], [0x0750, 0x077f], [0x08a0, 0x08ff],
  [0xfb50, 0xfdff], [0xfe70, 0xfeff], [0x10e60, 0x10e7f], [0x1ee00, 0x1eeff],
];
const isArabicScript = (cp) => ARABIC_RANGES.some(([a, b]) => cp >= a && cp <= b);

/**
 * Lay out one line (no line-breaking here: the caller wraps by measuring
 * layout.width, breaking on spaces).
 * fonts: { arabic: HbFont, latin: HbFont }
 * Returns { text, baseDir, fontSize, glyphs, width, ascent, descent,
 *           visualText, missing }
 * glyph: { fontKey, gid, x, y, advance, clusterText, logicalStart, draw }
 *   x/y/advance in points, x from the line's visual left edge, y offset
 *   from the baseline. visualText is the line in visual character order —
 *   the invisible text layer carries it that way on purpose (see pdfwrite.js).
 *   missing lists characters that shaped to .notdef (gid 0).
 */
export function layoutLine(text, { fonts, baseDir = 'rtl', fontSize = 20 } = {}) {
  const embedding = bidi.getEmbeddingLevels(text, baseDir);
  const levels = Uint8Array.from(embedding.levels);
  const mirrored = bidi.getMirroredCharactersMap(text, embedding);

  // Number-token isolation (editor rule, documented deviation from raw UBA):
  // pure UBA flips the segments of "0300-1234567" inside an RTL paragraph
  // (hyphen is ES, not CS), which is never what someone typing a phone,
  // date or amount means. Digit sequences with internal separators are
  // forced to one even (LTR) embedding level.
  if (baseDir === 'rtl') {
    for (const m of text.matchAll(/(?:\+\d|\d)[\d.,:\/-]*\d|\d/g)) {
      for (let i = m.index; i < m.index + m[0].length; i++) levels[i] = 2;
    }
  }

  // Neutrals (space, punctuation) follow their resolved BiDi level so Urdu
  // word-spacing stays in the Nastaliq font; Latin/digits use the Latin font.
  const fontKeyAt = (i) => {
    const cp = text.codePointAt(i);
    if (isArabicScript(cp)) return 'arabic';
    if (/[A-Za-z0-9]/.test(text[i])) return 'latin';
    return levels[i] % 2 === 1 ? 'arabic' : 'latin';
  };

  const runs = [];
  for (let i = 0; i < text.length; i++) {
    const dir = levels[i] % 2 === 1 ? 'rtl' : 'ltr';
    const fontKey = fontKeyAt(i);
    const last = runs[runs.length - 1];
    if (last && last.dir === dir && last.fontKey === fontKey) {
      last.text += text[i]; last.end = i;
    } else {
      runs.push({ dir, fontKey, text: text[i], start: i, end: i, level: levels[i] });
    }
  }

  // Visual run order from the UBA L2 reordering.
  const idx = Array.from({ length: text.length }, (_, i) => i);
  for (const [s, e] of bidi.getReorderSegments(text, { levels, paragraphs: embedding.paragraphs })) {
    idx.splice(s, e - s + 1, ...idx.slice(s, e + 1).reverse());
  }
  const visualPos = new Map(idx.map((charIdx, pos) => [charIdx, pos]));
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const visualRuns = [...runs].sort((a, b) =>
    Math.min(...range(a.start, a.end).map((i) => visualPos.get(i))) -
    Math.min(...range(b.start, b.end).map((i) => visualPos.get(i))));

  const glyphs = [];
  const missing = [];
  let cursor = 0; // points, visual left -> right
  for (const run of visualRuns) {
    const font = fonts[run.fontKey];
    // Mirroring (e.g. parentheses in RTL context) applies to the shaped
    // text only; clusterText keeps the original logical characters.
    let shapeText = run.text;
    for (let i = run.start; i <= run.end; i++) {
      if (mirrored.has(i)) {
        const j = i - run.start;
        shapeText = shapeText.slice(0, j) + mirrored.get(i) + shapeText.slice(j + 1);
      }
    }
    const shaped = font.shapeRun(shapeText, run.dir);
    const scale = fontSize / font.upem;

    const clusters = [...new Set(shaped.map((g) => g.cluster))].sort((a, b) => a - b);
    const spanOf = new Map(clusters.map((c, k) => [
      c, run.text.slice(c, k + 1 < clusters.length ? clusters[k + 1] : run.text.length),
    ]));
    // Carrier glyph per cluster = largest advance (the base letter).
    // Nastaliq decomposes letters into base + shared dot/component glyphs;
    // secondary glyphs carry no text of their own.
    const carrier = new Map();
    for (const g of shaped) {
      const cur = carrier.get(g.cluster);
      if (!cur || g.xAdvance > cur.xAdvance) carrier.set(g.cluster, g);
    }
    // ZWNJ/ZWJ-only clusters get zero width; the character merges into the
    // neighbouring carrier so it is not lost.
    const carrierText = new Map(clusters.map((c) => [c, spanOf.get(c) ?? '']));
    clusters.forEach((c, k) => {
      if (/^[\u200c\u200d]+$/.test(carrierText.get(c))) {
        const target = k > 0 ? clusters[k - 1] : clusters[k + 1];
        if (target !== undefined) {
          carrierText.set(target, k > 0
            ? carrierText.get(target) + carrierText.get(c)
            : carrierText.get(c) + carrierText.get(target));
          carrierText.set(c, '');
        }
        for (const g of shaped) if (g.cluster === c) g.xAdvance = 0;
      }
    });

    for (const g of shaped) {
      const clusterText = carrier.get(g.cluster) === g ? (carrierText.get(g.cluster) ?? '') : '';
      if (g.gid === 0) missing.push({ char: run.text[g.cluster], at: run.start + g.cluster });
      glyphs.push({
        fontKey: run.fontKey,
        gid: g.gid,
        x: cursor + g.xOffset * scale,
        y: g.yOffset * scale,
        advance: g.xAdvance * scale,
        clusterText,
        logicalStart: run.start + g.cluster,
        draw: g.gid !== 0, // never silently draw .notdef; caller warns
      });
      cursor += g.xAdvance * scale;
    }
  }

  // Fold space-only carriers into the previous logical carrier and do not
  // draw them (a space has no outline; standalone space items are dropped
  // by extractors at direction boundaries, losing word separation).
  const carriers = glyphs.filter((g) => g.clusterText).sort((a, b) => a.logicalStart - b.logicalStart);
  carriers.forEach((g, i) => {
    if (/^ +$/.test(g.clusterText)) {
      const prev = carriers[i - 1];
      const next = carriers[i + 1];
      if (prev) prev.clusterText += g.clusterText;
      else if (next) next.clusterText = g.clusterText + next.clusterText;
      g.clusterText = '';
      g.draw = false;
    }
  });

  const usedFonts = [...new Set(glyphs.map((g) => fonts[g.fontKey]))];
  return {
    text, baseDir, fontSize, glyphs, missing,
    visualText: idx.map((i) => text[i]).join(''),
    width: cursor,
    ascent: (usedFonts.length ? Math.max(...usedFonts.map((f) => f.ascentEm)) : 1) * fontSize,
    descent: (usedFonts.length ? Math.min(...usedFonts.map((f) => f.descentEm)) : 0) * fontSize,
  };
}
