/**
 * scan/image.ts — browser-side page rendering: perspective flatten, rotate,
 * filters, JPEG/PDF output, printing. Pixel maths lives in ./core.
 */
import { applyHomography, binarize, detectQuad, flattenedSize, FULL_QUAD, homography, luma, type Quad } from "./core";

export type PageFilter = "original" | "grayscale" | "bw" | "magic";
export const FILTERS: { value: PageFilter; label: string }[] = [
  { value: "original", label: "Original" },
  { value: "grayscale", label: "Grayscale" },
  { value: "bw", label: "B&W" },
  { value: "magic", label: "Magic color" },
];

export type ScanPage = {
  id: string;
  /** The captured photo, untouched. */
  source: Blob;
  /** Crop corners, normalised 0..1 on the EXIF-upright photo. */
  quad: Quad;
  rotation: number;
  filter: PageFilter;
};

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser can't process images.");
  return [c, ctx];
}

export async function decode(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob, { imageOrientation: "from-image" });
}

/** Grayscale copy of an image/video frame scaled so its long edge is `edge` px. */
export function grayFrame(source: CanvasImageSource, sw: number, sh: number, edge = 240): { gray: Uint8Array; w: number; h: number } {
  const s = edge / Math.max(sw, sh);
  const [c, ctx] = canvas(sw * s, sh * s);
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const gray = new Uint8Array(c.width * c.height);
  for (let i = 0; i < gray.length; i++) gray[i] = luma(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  return { gray, w: c.width, h: c.height };
}

/** Find the page edges in a photo; falls back to the full frame. */
export async function autoQuad(blob: Blob): Promise<Quad> {
  const bmp = await decode(blob);
  try {
    const { gray, w, h } = grayFrame(bmp, bmp.width, bmp.height, 320);
    return detectQuad(gray, w, h) ?? FULL_QUAD;
  } finally {
    bmp.close();
  }
}

/** Perspective-flatten the quad from `src` into a new canvas (bilinear sampling). */
function flatten(src: ImageBitmap, quad: Quad, maxEdge: number): HTMLCanvasElement {
  const px = quad.map((p) => ({ x: p.x * (src.width - 1), y: p.y * (src.height - 1) })) as Quad;
  const isFull = quad.every((p, i) => Math.abs(p.x - FULL_QUAD[i].x) < 1e-3 && Math.abs(p.y - FULL_QUAD[i].y) < 1e-3);
  const size = isFull ? { width: src.width, height: src.height } : flattenedSize(px);
  const scale = Math.min(1, maxEdge / Math.max(size.width, size.height));
  const W = Math.max(1, Math.round(size.width * scale)), H = Math.max(1, Math.round(size.height * scale));
  if (isFull) {
    const [c, ctx] = canvas(W, H);
    ctx.drawImage(src, 0, 0, W, H);
    return c;
  }
  // Read the source at a resolution close to the output to keep memory in check.
  const srcScale = Math.min(1, (maxEdge * 1.25) / Math.max(src.width, src.height));
  const [sc, sctx] = canvas(src.width * srcScale, src.height * srcScale);
  sctx.drawImage(src, 0, 0, sc.width, sc.height);
  const sdata = sctx.getImageData(0, 0, sc.width, sc.height).data;
  const sw = sc.width, sh = sc.height;
  const srcQuad = px.map((p) => ({ x: p.x * srcScale, y: p.y * srcScale })) as Quad;
  const dst: Quad = [{ x: 0, y: 0 }, { x: W - 1, y: 0 }, { x: W - 1, y: H - 1 }, { x: 0, y: H - 1 }];
  const h = homography(dst, srcQuad);
  const [c, ctx] = canvas(W, H);
  const out = ctx.createImageData(W, H);
  const o = out.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = applyHomography(h, { x, y });
      const fx = Math.min(sw - 1.001, Math.max(0, p.x)), fy = Math.min(sh - 1.001, Math.max(0, p.y));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), dx = fx - x0, dy = fy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const k = (y * W + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        o[k + ch] = (sdata[i00 + ch] * (1 - dx) + sdata[i10 + ch] * dx) * (1 - dy) + (sdata[i01 + ch] * (1 - dx) + sdata[i11 + ch] * dx) * dy;
      }
      o[k + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

function rotate(src: HTMLCanvasElement, degrees: number): HTMLCanvasElement {
  const d = ((degrees % 360) + 360) % 360;
  if (d === 0) return src;
  const swap = d === 90 || d === 270;
  const [c, ctx] = canvas(swap ? src.height : src.width, swap ? src.width : src.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((d * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

function applyFilter(src: HTMLCanvasElement, filter: PageFilter): HTMLCanvasElement {
  if (filter === "original") return src;
  const ctx = src.getContext("2d", { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, src.width, src.height);
  const d = img.data;
  if (filter === "grayscale") {
    for (let i = 0; i < d.length; i += 4) { const g = luma(d[i], d[i + 1], d[i + 2]); d[i] = d[i + 1] = d[i + 2] = g; }
  } else if (filter === "magic") {
    // Brighter paper, stronger text, a touch more colour.
    const c = 1.35, shift = (-0.5 * c + 0.5) * 255 + 28;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] * c + shift, g = d[i + 1] * c + shift, b = d[i + 2] * c + shift;
      const l = luma(r, g, b);
      d[i] = l + (r - l) * 1.15; d[i + 1] = l + (g - l) * 1.15; d[i + 2] = l + (b - l) * 1.15;
    }
  } else {
    const gray = new Uint8Array(src.width * src.height);
    for (let i = 0; i < gray.length; i++) gray[i] = luma(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    const ink = binarize(gray, src.width, src.height);
    for (let i = 0; i < ink.length; i++) { const v = ink[i] ? 0 : 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; }
  }
  ctx.putImageData(img, 0, 0);
  return src;
}

/** The finished page: flattened, rotated and filtered. */
export async function renderPage(page: ScanPage, maxEdge = 2000, filter: PageFilter = page.filter): Promise<HTMLCanvasElement> {
  const bmp = await decode(page.source);
  try {
    return applyFilter(rotate(flatten(bmp, page.quad, maxEdge), page.rotation), filter);
  } finally {
    bmp.close();
  }
}

export function toBlob(c: HTMLCanvasElement, type = "image/jpeg", quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode a page."))), type, quality));
}

const LETTER = { width: 612, height: 792 };
const MARGIN = 18;

/** One PDF, each page fit on US Letter with margins (aspect ratio kept). */
export async function buildPdf(pages: ScanPage[], title: string, onProgress?: (i: number) => void): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error("Add at least one page.");
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setProducer("Reputation Tenability scanner");
  doc.setCreationDate(new Date());
  for (const [i, page] of pages.entries()) {
    onProgress?.(i);
    const c = await renderPage(page, 2000);
    const image = await doc.embedJpg(await (await toBlob(c, "image/jpeg", 0.85)).arrayBuffer());
    const pdfPage = doc.addPage([LETTER.width, LETTER.height]);
    const fit = Math.min((LETTER.width - 2 * MARGIN) / c.width, (LETTER.height - 2 * MARGIN) / c.height);
    const w = c.width * fit, h = c.height * fit;
    pdfPage.drawImage(image, { x: (LETTER.width - w) / 2, y: (LETTER.height - h) / 2, width: w, height: h });
  }
  return doc.save();
}

/** Opens the browser's print dialog with one page per sheet. */
export async function printPages(pages: ScanPage[], title: string): Promise<void> {
  const urls: string[] = [];
  for (const p of pages) urls.push(URL.createObjectURL(await toBlob(await renderPage(p, 2000), "image/jpeg", 0.9)));
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html><head><title></title><style>@page{margin:10mm}html,body{margin:0}img{display:block;max-width:100%;max-height:100vh;margin:0 auto;page-break-after:always;break-after:page}img:last-child{page-break-after:auto;break-after:auto}</style></head><body></body></html>`);
  doc.close();
  doc.title = title;
  await Promise.all(urls.map((u) => new Promise<void>((resolve) => {
    const img = doc.createElement("img");
    img.onload = () => resolve(); img.onerror = () => resolve();
    img.src = u; img.alt = "";
    doc.body.appendChild(img);
  })));
  const cleanup = () => { urls.forEach((u) => URL.revokeObjectURL(u)); frame.remove(); };
  frame.contentWindow!.addEventListener("afterprint", () => setTimeout(cleanup, 500));
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
  setTimeout(cleanup, 120_000);
}
