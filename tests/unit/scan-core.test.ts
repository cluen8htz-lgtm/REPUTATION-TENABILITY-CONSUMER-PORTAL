import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import {
  applyHomography, autoName, binarize, buildDocx, buildXlsx, columnName, detectQuad, flattenedSize,
  homography, otsu, parseAmount, safeFileName, tableRows, uniqueSheetNames, type Quad,
} from "@/lib/scan/core";

const unzip = (bytes: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));

describe("scanner core", () => {
  it("auto-names from the timestamp and makes safe file names", () => {
    expect(autoName(new Date(2026, 11, 3, 17, 45, 1))).toBe("RT-Scan_20261203_174501");
    expect(safeFileName("a/b\\c")).toBe("a_b_c");
    expect(safeFileName("   ")).toBe("RT-Scan");
    expect(safeFileName("x".repeat(200))).toHaveLength(80);
  });

  it("homography maps the four corners exactly", () => {
    const from: Quad = [{ x: 12, y: 30 }, { x: 410, y: 18 }, { x: 430, y: 590 }, { x: 5, y: 560 }];
    const { width, height } = flattenedSize(from);
    const to: Quad = [{ x: 0, y: 0 }, { x: width - 1, y: 0 }, { x: width - 1, y: height - 1 }, { x: 0, y: height - 1 }];
    const h = homography(to, from);
    to.forEach((p, i) => {
      const m = applyHomography(h, p);
      expect(m.x).toBeCloseTo(from[i].x, 6);
      expect(m.y).toBeCloseTo(from[i].y, 6);
    });
  });

  it("finds a tilted white page on a dark table", () => {
    const w = 200, h = 160;
    const gray = new Uint8Array(w * h).fill(40);
    // Page corners (pixels): a slightly rotated quadrilateral.
    const page: Quad = [{ x: 40, y: 20 }, { x: 170, y: 30 }, { x: 160, y: 140 }, { x: 30, y: 130 }];
    const inside = (x: number, y: number) => {
      for (let i = 0; i < 4; i++) {
        const a = page[i], b = page[(i + 1) % 4];
        if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
      }
      return true;
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) gray[y * w + x] = 230;
    const q = detectQuad(gray, w, h);
    expect(q).not.toBeNull();
    q!.forEach((p, i) => {
      expect(Math.abs(p.x * (w - 1) - page[i].x)).toBeLessThan(4);
      expect(Math.abs(p.y * (h - 1) - page[i].y)).toBeLessThan(4);
    });
  });

  it("returns null when there is no page-like region", () => {
    expect(detectQuad(new Uint8Array(100 * 100).fill(128), 100, 100)).toBeNull();
  });

  it("otsu splits two populations", () => {
    const t = otsu([...Array(50).fill(30), ...Array(50).fill(220)]);
    expect(t).toBeGreaterThanOrEqual(30);
    expect(t).toBeLessThan(220);
  });

  it("black-and-white keeps text and ignores a shadow gradient", () => {
    const w = 40, h = 10;
    const gray = Array.from({ length: w * h }, (_, i) => 230 - (i % w) * 3);
    for (const x of [5, 6, 30, 31]) gray[5 * w + x] -= 80;
    const ink = binarize(gray, w, h, 8, 15);
    expect(ink[5 * w + 5]).toBe(1);
    expect(ink[5 * w + 31]).toBe(1);
    expect(ink[1 * w + 35]).toBe(0);
    expect(ink[1 * w + 2]).toBe(0);
  });

  it("splits table rows into cells on wide gaps", () => {
    const rows = tableRows([
      { text: "Date", x0: 10, y0: 10, x1: 50, y1: 30 }, { text: "Description", x0: 200, y0: 10, x1: 320, y1: 30 }, { text: "Amount", x0: 500, y0: 10, x1: 580, y1: 30 },
      { text: "07/15/25", x0: 10, y0: 50, x1: 80, y1: 70 }, { text: "Late", x0: 200, y0: 52, x1: 240, y1: 72 }, { text: "fee", x0: 246, y0: 50, x1: 280, y1: 70 }, { text: "$39.00", x0: 500, y0: 51, x1: 570, y1: 71 },
    ]);
    expect(rows).toEqual([["Date", "Description", "Amount"], ["07/15/25", "Late fee", "$39.00"]]);
  });

  it("parses amounts but keeps dates and IDs as text", () => {
    expect(parseAmount("$1,234.56")).toBeCloseTo(1234.56);
    expect(parseAmount("(45.00)")).toBe(-45);
    expect(parseAmount("0012")).toBeNull();
    expect(parseAmount("07/15/25")).toBeNull();
    expect(parseAmount("Late fee")).toBeNull();
  });

  it("builds a valid Word file", () => {
    const parts = unzip(buildDocx("Statement <July> & more", ["Line one\nLine two", ""]));
    expect(Object.keys(parts)).toEqual(expect.arrayContaining(["[Content_Types].xml", "_rels/.rels", "word/document.xml"]));
    expect(parts["word/document.xml"]).toContain("Statement &lt;July&gt; &amp; more");
    expect(parts["word/document.xml"]).toContain('w:type="page"');
    expect(parts["word/document.xml"]).toContain("No text found on page 2");
  });

  it("builds an Excel file with a sheet per page and numeric amounts", () => {
    const parts = unzip(buildXlsx([{ name: "Page 1", rows: [["Fee", "$39.00"]] }, { name: "Page 1", rows: [] }]));
    expect(parts["xl/worksheets/sheet2.xml"]).toBeDefined();
    expect(parts["xl/workbook.xml"]).toContain('name="Page 1 (2)"');
    expect(parts["xl/worksheets/sheet1.xml"]).toContain('<c r="B1"><v>39</v></c>');
    expect(uniqueSheetNames(["a/b"])).toEqual(["a b"]);
    expect([columnName(0), columnName(25), columnName(26)]).toEqual(["A", "Z", "AA"]);
  });
});
