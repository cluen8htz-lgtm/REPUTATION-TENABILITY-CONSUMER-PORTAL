import { describe, expect, it } from "vitest";
import { parseJsonReply } from "../../api/ai/llm";
import { DocumentReading } from "../../api/agent-router";

const good = { docType: "mail_receipt", summary: "A receipt.", docDate: "2026-11-02", proves: "Mailed.", suggestedPage: "billing_error", sheetTitle: null, sheet: [], courtCase: null, tradelines: [], events: [], reportIdentity: null, certifiedMail: [{ trackingNumber: "9589 0710 5270 1234 5678 90", addressee: "Experian", mailedDate: "2026-11-02", letter: null }] };

describe("JSON replies for the AI agent", () => {
  it("accepts a bare object, a fenced one, or one after a stray sentence", () => {
    for (const text of [JSON.stringify(good), "```json\n" + JSON.stringify(good) + "\n```", "Here it is:\n" + JSON.stringify(good)]) {
      const r = parseJsonReply(text, DocumentReading);
      expect(r.ok).toBe(true);
    }
  });

  it("names what doesn't match, for the corrective retry", () => {
    const r = parseJsonReply(JSON.stringify({ ...good, docType: "letter", certifiedMail: "none" }), DocumentReading);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problem).toMatch(/docType/);
    expect(parseJsonReply("I can't read this document.", DocumentReading)).toEqual({ ok: false, problem: "The reply contained no JSON object." });
  });

  it("the schema converts to JSON Schema for the prompt", async () => {
    const z = await import("zod/v4");
    expect(JSON.stringify(z.toJSONSchema(DocumentReading)).length).toBeGreaterThan(1000);
  });
});
