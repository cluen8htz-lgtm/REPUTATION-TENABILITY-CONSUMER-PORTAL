/**
 * scan/ocr.ts — text recognition in the browser (tesseract.js, English).
 * The worker, WASM engine and language model are served from /ocr on our own
 * domain (copied at build time), so page images never leave the device.
 */
import { tableRows, type OcrPage, type OcrWord } from "./core";

type Worker = { recognize: (image: HTMLCanvasElement, options?: object, output?: object) => Promise<{ data: { text: string; blocks?: Block[] | null } }>; terminate: () => Promise<unknown> };
type Block = { paragraphs: { lines: { words: { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }[] }[] }[] };

let workerPromise: Promise<Worker> | null = null;

function getWorker(): Promise<Worker> {
  workerPromise ??= (async () => {
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("eng", 1, {
      workerPath: "/ocr/worker.min.js",
      corePath: "/ocr/",
      langPath: "/ocr/",
      gzip: true,
      workerBlobURL: false,
    });
    return worker as unknown as Worker;
  })().catch((error) => {
    workerPromise = null;
    throw error;
  });
  return workerPromise;
}

/** Read the text on one rendered page; also returns rows/cells for Excel. */
export async function readPage(page: HTMLCanvasElement): Promise<OcrPage> {
  const worker = await getWorker();
  const { data } = await worker.recognize(page, {}, { text: true, blocks: true });
  const words: OcrWord[] = (data.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => ({ text: w.text, ...w.bbox })))),
  );
  return { text: data.text.trim(), rows: tableRows(words) };
}
