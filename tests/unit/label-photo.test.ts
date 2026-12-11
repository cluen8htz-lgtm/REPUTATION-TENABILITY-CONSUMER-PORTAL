import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";
import { extractText } from "unpdf";
import { checkLabelPhoto } from "../../contracts/service";
import { letterToPdf, lettersToPdf } from "../../api/fcba/annotate";

// A 2×1 white PNG: enough for pdf-lib to embed.
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4//8/AwMDAwAm/AT8xlfm8AAAAABJRU5ErkJggg==", "base64"));
const LABEL = { bytes: PNG, contentType: "image/png" };
const SENT = "Sent by USPS Certified Mail No. 9589 0710 5270 0970 4084 07, Return Receipt Requested.";

const imagesOn = (doc: PDFDocument, page: number) => {
  const xo = doc.getPage(page).node.Resources()?.lookup(PDFName.of("XObject"));
  return xo instanceof PDFDict ? xo.keys().length : 0;
};

describe("label photo check", () => {
  it("matches when the letter's number is on the photo, whatever the spacing", () => {
    const r = checkLabelPhoto("9589071052700970408407", ["9589 0710 5270 0970 4084 07"]);
    expect(r.verdict).toBe("match");
  });
  it("refuses a photo of another label", () => {
    const r = checkLabelPhoto("9589071052700040426706", ["9589 0710 5270 0970 4084 07"]);
    expect(r.verdict).toBe("mismatch");
    expect(r.message).toContain("9589 0710 5270 0970 4084 07");
    expect(r.message).toContain("9589 0710 5270 0040 4267 06");
  });
  it("accepts a strip photo that shows the right label among others", () => {
    expect(checkLabelPhoto("9589071052700970408360", ["9589071052700970408346", "9589071052700970408360"]).verdict).toBe("match");
  });
  it("leaves the check to staff when nothing could be read", () => {
    expect(checkLabelPhoto("9589071052700970408360", []).verdict).toBe("unread");
    expect(checkLabelPhoto("9589071052700970408360", ["12345"]).verdict).toBe("unread");
  });
});

describe("label photo on the letter PDF", () => {
  it("prints the photo and its caption after the certified-mail line", async () => {
    const doc = await PDFDocument.load(await letterToPdf("Letter", `Dear Sir,\n\nBody.\n\nSincerely,\n\nDOMINIQUE\n\n${SENT}`, "REF", LABEL));
    expect(imagesOn(doc, doc.getPageCount() - 1)).toBe(1);
    const { text } = await extractText(await doc.save(), { mergePages: true });
    expect(text.indexOf("Certified Mail label for this letter")).toBeGreaterThan(text.indexOf("Return Receipt Requested"));
  });
  it("prints no photo when none was saved", async () => {
    const doc = await PDFDocument.load(await letterToPdf("Letter", SENT, "REF"));
    expect(imagesOn(doc, 0)).toBe(0);
  });
  it("keeps the photo on the same page as the certified-mail line in a long letter", async () => {
    for (let n = 30; n <= 50; n++) {
      const body = [...Array.from({ length: n }, (_, i) => `Paragraph line ${i + 1}.`), "", SENT].join("\n");
      const bytes = await lettersToPdf("Packet", [{ title: "A", text: body, ref: "A", label: LABEL }]);
      const doc = await PDFDocument.load(bytes);
      const last = doc.getPageCount() - 1;
      expect(imagesOn(doc, last)).toBe(1);
      const { text } = await extractText(bytes, { mergePages: false });
      expect(text[last]).toContain("Return Receipt Requested");
    }
  });
  it("still prints the letter when the photo is unreadable", async () => {
    const doc = await PDFDocument.load(await letterToPdf("Letter", SENT, "REF", { bytes: Uint8Array.from([1, 2, 3]), contentType: "image/jpeg" }));
    expect(doc.getPageCount()).toBe(1);
  });
});
