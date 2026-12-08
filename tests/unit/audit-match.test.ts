import { describe, expect, it } from "vitest";
import { fitsRecipient } from "../../api/audit-router";

describe("fitsRecipient", () => {
  const entry = (addressee: string, letter = "Receipt") => ({ addressee, letter });
  it("matches names that start the same way", () => {
    expect(fitsRecipient(entry("Comenity Bank\nPO Box 1"), "Comenity")).toBe(true);
  });
  it("matches a shared distinctive word", () => {
    expect(fitsRecipient(entry("Comenity Bank\nPO Box 1"), "ADS/COMENITY/ZALES CREDIT CARD")).toBe(true);
    expect(fitsRecipient(entry("Addressee not printed", "Letter to Zales"), "ADS/COMENITY/ZALES CREDIT CARD")).toBe(true);
  });
  it("ignores common words like Bank, Credit or Card", () => {
    expect(fitsRecipient(entry("Sample Bank Credit Card Services"), "ADS/COMENITY/ZALES CREDIT CARD")).toBe(false);
    expect(fitsRecipient(entry("Addressee not printed", "Letter to Addressee not printed"), "Experian")).toBe(false);
  });
});
