/**
 * scan/core.ts — the browser scanner's pure logic (no DOM), unit-tested in Node.
 * Naming, document edge detection, perspective math, black-and-white for
 * shadowed pages, table detection from OCR words, and Word/Excel writers.
 */
import { strToU8, zipSync } from "fflate";

// ── Names ─────────────────────────────────────────────────────────────────
export function autoName(at = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `RT-Scan_${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}_${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}`;
}

export function safeFileName(title: string, fallback = "RT-Scan"): string {
  const cleaned = title.replace(/[^A-Za-z0-9._ -]/g, "_").replace(/\s+/g, " ").replace(/^[ ._]+|[ ._]+$/g, "");
  return cleaned.slice(0, 80) || fallback;
}

// ── Geometry ──────────────────────────────────────────────────────────────
export type Point = { x: number; y: number };
/** Corners in order: top-left, top-right, bottom-right, bottom-left. Normalised 0..1 when stored on a page. */
export type Quad = [Point, Point, Point, Point];

export const FULL_QUAD: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

export function quadArea(q: Quad): number {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = q[i], n = q[(i + 1) % 4];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** Output size for flattening a quad (pixel coords): the longer of each pair of opposite sides. */
export function flattenedSize(q: Quad): { width: number; height: number } {
  const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  return {
    width: Math.max(1, Math.round(Math.max(d(q[0], q[1]), d(q[3], q[2])))),
    height: Math.max(1, Math.round(Math.max(d(q[0], q[3]), d(q[1], q[2])))),
  };
}

/**
 * 3x3 homography (row-major, h[8] = 1) mapping each `from[i]` to `to[i]`.
 * Solved as an 8x8 linear system with partial-pivot Gaussian elimination.
 */
export function homography(from: Quad, to: Quad): number[] {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const n = 8;
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[pivot][c])) pivot = r;
    if (Math.abs(a[pivot][c]) < 1e-12) throw new Error("Those corners don't form a page shape.");
    [a[c], a[pivot]] = [a[pivot], a[c]];
    [b[c], b[pivot]] = [b[pivot], b[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c] / a[c][c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) a[r][k] -= f * a[c][k];
      b[r] -= f * b[c];
    }
  }
  return [...b.map((v, i) => v / a[i][i]), 1];
}

export function applyHomography(h: number[], p: Point): Point {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

// ── Pixels ────────────────────────────────────────────────────────────────
export function luma(r: number, g: number, b: number): number {
  return (r * 299 + g * 587 + b * 114) / 1000;
}

/** Otsu's threshold for a 0..255 grayscale image. */
export function otsu(gray: ArrayLike<number>): number {
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < gray.length; i++) hist[Math.max(0, Math.min(255, Math.round(gray[i])))]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

/**
 * Bradley adaptive threshold: true = ink. Each pixel is compared with its
 * neighbourhood mean, so a shadow across the page doesn't go solid black.
 */
export function binarize(gray: ArrayLike<number>, w: number, h: number, window = Math.max(8, Math.floor(w / 8)), percent = 15): Uint8Array {
  const W = w + 1;
  const integral = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      integral[(y + 1) * W + x + 1] = integral[y * W + x + 1] + row;
    }
  }
  const half = Math.floor(window / 2);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half), y1 = Math.min(h - 1, y + half);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half), x1 = Math.min(w - 1, x + half);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = integral[(y1 + 1) * W + x1 + 1] - integral[y0 * W + x1 + 1] - integral[(y1 + 1) * W + x0] + integral[y0 * W + x0];
      out[y * w + x] = gray[y * w + x] * count * 100 <= sum * (100 - percent) ? 1 : 0;
    }
  }
  return out;
}

/**
 * Find the page in a (small) grayscale frame: the largest bright region that
 * stands out from a darker background. Returns normalised corners or null.
 * Works best with paper on a darker surface, which the on-screen tip asks for.
 */
export function detectQuad(gray: ArrayLike<number>, w: number, h: number): Quad | null {
  const t = otsu(gray);
  const n = w * h;
  const label = new Int32Array(n);
  const queue = new Int32Array(n);
  let bestLabel = 0, bestSize = 0, next = 0;
  for (let start = 0; start < n; start++) {
    if (label[start] !== 0 || gray[start] <= t) continue;
    next++;
    let head = 0, tail = 0, size = 0;
    queue[tail++] = start; label[start] = next;
    while (head < tail) {
      const i = queue[head++]; size++;
      const x = i % w, y = (i - x) / w;
      if (x > 0 && label[i - 1] === 0 && gray[i - 1] > t) { label[i - 1] = next; queue[tail++] = i - 1; }
      if (x < w - 1 && label[i + 1] === 0 && gray[i + 1] > t) { label[i + 1] = next; queue[tail++] = i + 1; }
      if (y > 0 && label[i - w] === 0 && gray[i - w] > t) { label[i - w] = next; queue[tail++] = i - w; }
      if (y < h - 1 && label[i + w] === 0 && gray[i + w] > t) { label[i + w] = next; queue[tail++] = i + w; }
    }
    if (size > bestSize) { bestSize = size; bestLabel = next; }
  }
  if (bestSize < n * 0.12 || bestSize > n * 0.97) return null;
  let tl = { x: 0, y: 0, s: Infinity }, br = { x: 0, y: 0, s: -Infinity }, tr = { x: 0, y: 0, s: -Infinity }, bl = { x: 0, y: 0, s: Infinity };
  for (let i = 0; i < n; i++) {
    if (label[i] !== bestLabel) continue;
    const x = i % w, y = (i - x) / w;
    if (x + y < tl.s) tl = { x, y, s: x + y };
    if (x + y > br.s) br = { x, y, s: x + y };
    if (x - y > tr.s) tr = { x, y, s: x - y };
    if (x - y < bl.s) bl = { x, y, s: x - y };
  }
  const quad: Quad = [
    { x: tl.x / (w - 1), y: tl.y / (h - 1) },
    { x: tr.x / (w - 1), y: tr.y / (h - 1) },
    { x: br.x / (w - 1), y: br.y / (h - 1) },
    { x: bl.x / (w - 1), y: bl.y / (h - 1) },
  ];
  // The corners must enclose most of the region; otherwise it isn't a page shape.
  return quadArea(quad) * n >= bestSize * 0.7 ? quad : null;
}

// ── Text → tables ─────────────────────────────────────────────────────────
export type OcrWord = { text: string; x0: number; y0: number; x1: number; y1: number };
export type OcrPage = { text: string; rows: string[][] };

/** Words on the same line form a row; a gap wider than 1.2 word-heights starts a new cell. */
export function tableRows(words: OcrWord[]): string[][] {
  const clean = words.filter((w) => w.text.trim());
  const cy = (w: OcrWord) => (w.y0 + w.y1) / 2;
  const hgt = (w: OcrWord) => Math.max(1, w.y1 - w.y0);
  const lines: OcrWord[][] = [];
  for (const w of [...clean].sort((a, b) => cy(a) - cy(b))) {
    const line = lines[lines.length - 1];
    if (line) {
      const lc = line.reduce((s, x) => s + cy(x), 0) / line.length;
      const lh = line.reduce((s, x) => s + hgt(x), 0) / line.length;
      if (Math.abs(cy(w) - lc) <= lh / 2) { line.push(w); continue; }
    }
    lines.push([w]);
  }
  return lines.map((line) => {
    const sorted = [...line].sort((a, b) => a.x0 - b.x0);
    const heights = sorted.map(hgt).sort((a, b) => a - b);
    const gap = heights[Math.floor(heights.length / 2)] * 1.2;
    const cells: string[] = [];
    let cur = "", lastRight = -Infinity;
    for (const w of sorted) {
      if (cur && w.x0 - lastRight > gap) { cells.push(cur); cur = ""; }
      cur = cur ? `${cur} ${w.text.trim()}` : w.text.trim();
      lastRight = Math.max(lastRight, w.x1);
    }
    if (cur) cells.push(cur);
    return cells;
  });
}

/** "$1,234.56", "-12", "(45.00)" → number; dates and IDs with leading zeros stay text. */
export function parseAmount(cell: string): number | null {
  const s = cell.trim();
  if (!/^\(?-?\$?-?[0-9][0-9,]*(\.[0-9]+)?\)?$/.test(s)) return null;
  const negative = (s.startsWith("(") && s.endsWith(")")) || s.includes("-");
  const digits = s.replace(/[^0-9.]/g, "");
  if (digits.length > 15) return null;
  if (digits.length > 1 && digits.startsWith("0") && !digits.startsWith("0.")) return null;
  const v = Number(digits);
  if (!Number.isFinite(v)) return null;
  return negative ? -v : v;
}

// ── Office files ──────────────────────────────────────────────────────────
export function xmlEsc(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELS_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const DOC_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function zip(files: Record<string, string>): Uint8Array {
  const out: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) out[name] = strToU8(content);
  return zipSync(out, { level: 6 });
}

/** Word: title, then each page's text, with a page break between pages. */
export function buildDocx(title: string, pages: string[]): Uint8Array {
  const para = (t: string, heading = false) =>
    `<w:p><w:r>${heading ? '<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>' : ""}<w:t xml:space="preserve">${xmlEsc(t)}</w:t></w:r></w:p>`;
  let body = para(title, true);
  pages.forEach((text, i) => {
    if (i > 0) body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    const lines = text.split(/\r?\n/);
    body += lines.every((l) => !l.trim()) ? para(`(No text found on page ${i + 1})`) : lines.map((l) => para(l)).join("");
  });
  return zip({
    "[Content_Types].xml": `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${RELS_NS}"><Relationship Id="rId1" Type="${DOC_REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/document.xml": `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  });
}

export function columnName(index: number): string {
  let i = index + 1, s = "";
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

export function uniqueSheetNames(raw: string[]): string[] {
  const used = new Set<string>();
  return raw.map((name, i) => {
    const base = name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || `Page ${i + 1}`;
    let candidate = base, n = 2;
    while (used.has(candidate.toLowerCase())) { const suffix = ` (${n++})`; candidate = base.slice(0, 31 - suffix.length) + suffix; }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/** Excel: one sheet per page; amounts become real numbers so they can be summed. */
export function buildXlsx(sheets: { name: string; rows: string[][] }[]): Uint8Array {
  const list = sheets.length ? sheets : [{ name: "Page 1", rows: [] }];
  const names = uniqueSheetNames(list.map((s) => s.name));
  const files: Record<string, string> = {};
  let overrides = '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>';
  let tags = "", rels = "";
  list.forEach((sheet, i) => {
    const n = i + 1;
    overrides += `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`;
    tags += `<sheet name="${xmlEsc(names[i])}" sheetId="${n}" r:id="rId${n}"/>`;
    rels += `<Relationship Id="rId${n}" Type="${DOC_REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`;
    const data = sheet.rows.map((cells, r) => `<row r="${r + 1}">${cells.map((v, c) => {
      const ref = `${columnName(c)}${r + 1}`;
      const num = parseAmount(v);
      return num !== null ? `<c r="${ref}"><v>${num}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    }).join("")}</row>`).join("");
    files[`xl/worksheets/sheet${n}.xml`] = `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${data}</sheetData></worksheet>`;
  });
  return zip({
    "[Content_Types].xml": `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides}</Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${RELS_NS}"><Relationship Id="rId1" Type="${DOC_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${DOC_REL}"><sheets>${tags}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${RELS_NS}">${rels}</Relationships>`,
    ...files,
  });
}
