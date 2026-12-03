// Copies the in-browser text reader (tesseract.js worker, WASM core, English
// model) into public/ocr so it is served from our own domain (no third-party CDN).
import { cpSync, mkdirSync, existsSync } from "fs";
import path from "path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "public", "ocr");
mkdirSync(out, { recursive: true });
const files = [
  ["node_modules/tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
];
for (const [from, to] of files) {
  const src = path.join(root, from);
  if (!existsSync(src)) throw new Error(`Missing ${from}; run npm install`);
  cpSync(src, path.join(out, to));
}
console.log(`OCR assets copied to ${path.relative(root, out)}`);
