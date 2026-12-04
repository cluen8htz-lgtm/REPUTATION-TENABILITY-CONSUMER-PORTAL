import { describe, expect, it } from "vitest";
import { CONSENT_ANNOUNCEMENT, toE164, twiml, twilioSignature, validSignature } from "../../api/voice/twilio";

describe("RT recording line helpers", () => {
  it("normalises US numbers to E.164", () => {
    expect(toE164("(305) 555-0123")).toBe("+13055550123");
    expect(toE164("1-305-555-0123")).toBe("+13055550123");
    expect(toE164("+44 20 7946 0958")).toBe("+442079460958");
    expect(toE164("555-0123")).toBeNull();
  });

  it("checks Twilio webhook signatures and rejects tampering", () => {
    const url = "https://www.example.com/api/voice/incoming";
    const params = { CallSid: "CA123", From: "+13055550123", To: "+13055550999" };
    const sig = twilioSignature("secret-token", url, params);
    expect(validSignature("secret-token", sig, url, params)).toBe(true);
    expect(validSignature("secret-token", sig, url, { ...params, From: "+13055550000" })).toBe(false);
    expect(validSignature("other-token", sig, url, params)).toBe(false);
    expect(validSignature("secret-token", undefined, url, params)).toBe(false);
    expect(validSignature("", sig, url, params)).toBe(false);
  });

  it("matches Twilio's documented signature example", () => {
    // From Twilio's "Webhooks security" docs (auth token 12345).
    const sig = twilioSignature("12345", "https://mycompany.com/myapp.php?foo=1&bar=2", {
      CallSid: "CA1234567890ABCDE", Caller: "+12349013030", Digits: "1234", From: "+12349013030", To: "+18005551212",
    });
    expect(sig).toBe("0/KCTR6DLpKmkAf8muzZqo1nDgQ=");
  });

  it("announces recording to everyone and escapes TwiML", () => {
    const xml = twiml.announceAndHold("https://x.test/api/voice/hold?a=1&b=2");
    expect(xml).toContain(CONSENT_ANNOUNCEMENT);
    expect(xml).toContain("a=1&amp;b=2");
    expect(twiml.waitForMerge("https://x/begin", "https://x/wait?n=2", true)).toContain("press 1 to start recording");
    expect(twiml.notRegistered()).toContain("<Hangup/>");
  });
});
