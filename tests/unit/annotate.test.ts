import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { extractText } from "unpdf";
import { evaluateStatement, complianceScore } from "../../contracts/fcba-engine";
import { annotateStatement, pdfSafe, textToPdf } from "../../api/fcba/annotate";
import { CUEVAS_AUGUST, samplePdf } from "./fixtures";

describe("annotateStatement", () => {
  it("overlays marks on the located fields and appends a violation map", async () => {
    const hits = evaluateStatement(CUEVAS_AUGUST);
    const { pdf, located } = await annotateStatement({
      bytes: await samplePdf(), contentType: "application/pdf", exhibitLabel: "Exhibit A", fileName: "aug.pdf",
      cycle: "07/15/25-08/05/25", hits, complianceScore: complianceScore(hits),
    });
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(located["FCBA-001"]).toBe(1); // credit limit found on page 1
    expect(located["FCBA-002"]).toBe(1); // "Credits" line
    expect(located["FCBA-006"]).toBe(1); // "Payments, Credits"
    const { text } = await extractText(new Uint8Array(pdf), { mergePages: true });
    expect(text).toContain("FCBA / TILA VIOLATION MAP");
    expect(text).toContain("Credit Limit"); // original text layer preserved
  });

  it("handles text exhibits", async () => {
    const { pdf } = await annotateStatement({ bytes: new TextEncoder().encode("Statement\nCredit Limit $500"), contentType: "text/plain", exhibitLabel: "Exhibit B", fileName: "s.txt", hits: [], complianceScore: 100 });
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(2);
  });

  it("typesets letters", async () => {
    const pdf = await textToPdf("Letter", "NOTICE OF BILLING ERROR\n\nBody text § 1666 — ok ≈ fine");
    expect(pdf.byteLength).toBeGreaterThan(500);
    expect(pdfSafe("≈ 🔺 ok")).toBe("~  ok");
  });
});

describe("letter packet PDF", () => {
  it("starts each letter on a new page and keeps § and dashes", async () => {
    const { lettersToPdf, textToPdf } = await import("../../api/fcba/annotate");
    const { PDFDocument } = await import("pdf-lib");
    const one = await PDFDocument.load(await textToPdf("One", "Short letter under § 1681s-2(a)(5) — draft."));
    expect(one.getPageCount()).toBe(1);
    const long = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of a long letter.`).join("\n");
    const packet = await PDFDocument.load(await lettersToPdf("Packet", [{ title: "A", text: "Short." }, { title: "B", text: long }, { title: "C", text: "Short." }]));
    expect(packet.getPageCount()).toBe(4); // A (1) + B (2) + C (1)
    expect(packet.getTitle()).toBe("Packet");
  });

  it("numbers each letter's pages on their own (Page i of n) and keeps the last lines off a page by themselves", async () => {
    const { lettersToPdf } = await import("../../api/fcba/annotate");
    const { execFileSync } = await import("node:child_process");
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const long = Array.from({ length: 47 }, (_, i) => `Line ${i + 1}.`).join("\n"); // 45 fit on page 1; the last 2 would sit alone
    const bytes = await lettersToPdf("Packet", [
      { title: "A — staff title", text: long, ref: "EXAMPLE BANK …1234" },
      { title: "B", text: "Short.", ref: "Experian dispute" },
      { title: "Exhibit", text: "Schedule.", exhibit: true },
    ]);
    const file = join(mkdtempSync(join(tmpdir(), "pdf-")), "p.pdf");
    writeFileSync(file, bytes);
    let text: string;
    try { text = execFileSync("pdftotext", ["-layout", file, "-"]).toString(); } catch { return; } // no poppler: skip
    const pages = text.split("\f");
    expect(pages[0]).toMatch(/EXAMPLE BANK \.\.\.1234\s+Page 1 of 2/);
    expect(pages[1]).toMatch(/Page 2 of 2/);
    expect(pages[1]).toContain("Line 47.");
    expect(pages[1]).toContain("Line 45."); // the last 3 lines travel together
    expect(pages[2]).toMatch(/Experian dispute\s+Page 1 of 1/);
    expect(pages[3]).not.toMatch(/Page \d+ of/); // the exhibit is not a letter
    expect(text).not.toContain("A — staff title");
  });
});
