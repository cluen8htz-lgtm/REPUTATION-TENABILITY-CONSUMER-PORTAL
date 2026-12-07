import { describe, expect, it } from "vitest";
import {
  addDays, clocksOnDelivery, findTrackingNumber, formatTracking, isServed, normalizeTracking, registerCsv, registerText,
  serviceBlock, subExhibitLabel, trackingCheckDigitOk, uspsTrackingUrl,
} from "../../contracts/service";
import { listOfExhibits } from "../../contracts/evidence";

const EXAMPLE = "9589 0710 5270 3758 1565 69"; // the workspace document's example

describe("certified-mail numbers", () => {
  it("normalizes, formats and checks the USPS check digit", () => {
    expect(normalizeTracking(EXAMPLE)).toBe("9589071052703758156569");
    expect(formatTracking("9589071052703758156569")).toBe(EXAMPLE);
    expect(trackingCheckDigitOk(EXAMPLE)).toBe(true);
    expect(trackingCheckDigitOk("9589071052703758156560")).toBe(false);
    expect(trackingCheckDigitOk("12345")).toBe(false);
  });

  it("finds the number in OCR text from a label", () => {
    expect(findTrackingNumber(`USPS CERTIFIED MAIL\n${EXAMPLE}\nPS Form 3800`)).toBe("9589071052703758156569");
    expect(findTrackingNumber("no number here 12345")).toBeNull();
  });

  it("builds the USPS tracking link and the service block for the letter", () => {
    expect(uspsTrackingUrl(EXAMPLE)).toBe("https://tools.usps.com/go/TrackConfirmAction?tLabels=9589071052703758156569");
    expect(serviceBlock(EXAMPLE, "2026-12-05")).toBe("Served via U.S. Mail, Certified No. 9589071052703758156569, Return Receipt Requested, mailed 2026-12-05");
    expect(serviceBlock(EXAMPLE, null, [])).toBe("Served via U.S. Mail, Certified No. 9589071052703758156569, mailed [date mailed]");
  });
});

describe("clocks started by delivery", () => {
  it("computes each letter type's deadline from the delivery date", () => {
    expect(addDays("2026-12-05", 30)).toBe("2027-01-04");
    expect(clocksOnDelivery("fcba_billing_error", "2026-12-05").map((c) => c.deadline)).toEqual(["2027-01-04", "2027-03-05"]);
    expect(clocksOnDelivery("fcra_bureau", "2026-12-05")[0].deadline).toBe("2027-01-04");
    expect(clocksOnDelivery("ucc_9210", "2026-12-05")[0].deadline).toBe("2026-12-19");
    expect(clocksOnDelivery("ucc_9210", "2026-12-05")[0].basis).toMatch(/Fla\. Stat\. §679\.210\(2\)[\s\S]*Cal\. Com\. Code §9210\(b\)[\s\S]*§9625\(f\)/);
    expect(clocksOnDelivery("fl_77211", "2026-12-05")[0].deadline).toBe("2027-01-04");
    expect(clocksOnDelivery("fdcpa_validation", "2026-12-05")[0].deadline).toBeNull();
    expect(clocksOnDelivery("other", "2026-12-05")).toEqual([]);
  });

  it("counts only delivery as service (untracked = unserved)", () => {
    expect(isServed("in_transit")).toBe(false);
    expect(isServed("returned")).toBe(false);
    expect(isServed("delivered")).toBe(true);
    expect(isServed("return_receipt")).toBe(true);
  });
});

describe("register export", () => {
  const rows = [{
    letter: "Billing-error notice, Chase", addressee: "Chase, P.O. Box 15299, Wilmington, DE 19850", trackingNumber: EXAMPLE, mailedDate: "2026-12-01",
    addons: ["return_receipt"], status: "delivered" as const, statusAt: "2026-12-04 10:12", letterExhibit: "Exhibit C", deliveryExhibit: "Exhibit C-A1", receiptExhibit: null,
  }];

  it("prints the proof-of-service index", () => {
    const text = registerText({ matter: "Doe v. Chase", defendant: "Chase" }, rows);
    expect(text).toContain("SERVICE-OF-PROCESS REGISTER");
    expect(text).toContain("1. Billing-error notice, Chase [Exhibit C]");
    expect(text).toContain("Certified No. 9589071052703758156569 · Certified Mail + Return Receipt (PS 3811) · mailed 2026-12-01");
    expect(text).toContain("Status: SERVED 2026-12-04 10:12");
    expect(text).toContain("Proof: delivery confirmation Exhibit C-A1");
  });

  it("exports CSV with quoted cells", () => {
    const csv = registerCsv(rows).split("\r\n");
    expect(csv[0]).toBe("Letter,Addressee,Tracking #,Date mailed,Service type,Linked exhibit,Status,Status date,Delivery confirmation,Return receipt");
    expect(csv[1]).toContain('"Billing-error notice, Chase","Chase, P.O. Box 15299, Wilmington, DE 19850",9589071052703758156569');
  });
});

describe("sub-exhibits in the list of exhibits", () => {
  it("labels return receipts as sub-exhibits and confirmations as addenda", () => {
    expect(subExhibitLabel("Exhibit C", 1)).toBe("Exhibit C-1");
    const text = listOfExhibits({}, [
      { id: 1, exhibitLabel: "Exhibit C", fileName: "letter.pdf", folder: "F", docDate: null, parentId: null, series: "letter" },
      { id: 2, exhibitLabel: "Exhibit C-A1", fileName: "delivered.pdf", folder: "F", docDate: null, parentId: 1, series: "letter" },
      { id: 3, exhibitLabel: "Exhibit C-1", fileName: "green-card.pdf", folder: "F", docDate: null, parentId: 1, series: "letter" },
    ]);
    expect(text).toContain("Exhibit C-1 (sub-exhibit): green-card.pdf");
    expect(text).toContain("Exhibit C-A1 (addendum): delivered.pdf");
  });
});
