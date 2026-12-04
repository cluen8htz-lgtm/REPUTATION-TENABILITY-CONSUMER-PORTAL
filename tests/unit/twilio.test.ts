import { describe, expect, it } from "vitest";
import { CONSENT_ANNOUNCEMENT, createTwilioClient, resetAutoServiceCacheForTests, toE164, transcriptsConfigured, twiml, twilioSignature, validSignature } from "../../api/voice/twilio";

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

describe("transcript service (auto)", () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const SID = "GA" + "a".repeat(32);

  it("only treats GA… SIDs or 'auto' as configured", () => {
    expect(transcriptsConfigured(undefined)).toBe(false);
    expect(transcriptsConfigured("BU" + "a".repeat(32))).toBe(false);
    expect(transcriptsConfigured("GA…")).toBe(false);
    expect(transcriptsConfigured(SID)).toBe(true);
    expect(transcriptsConfigured("auto")).toBe(true);
  });

  it("creates the rt-recorder service once (auto-transcribe off) and reuses it", async () => {
    resetAutoServiceCacheForTests();
    const calls: { url: string; method: string; body: string }[] = [];
    const fetcher = (async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? "GET", body: String(init.body ?? "") });
      if (url.includes("/v2/Services?")) return ok({ services: [{ sid: "GA" + "b".repeat(32), unique_name: "something-else" }] });
      if (url.endsWith("/v2/Services")) return ok({ sid: SID });
      if (url.endsWith("/v2/Transcripts")) return ok({ sid: "GT1" });
      throw new Error("unexpected " + url);
    }) as typeof fetch;
    const client = createTwilioClient({ accountSid: "AC1", authToken: "t", intelligenceServiceSid: "auto" }, fetcher);
    expect(client.transcriptsEnabled).toBe(true);
    await client.createTranscript("RE1");
    await client.createTranscript("RE2");
    const creates = calls.filter((c) => c.url.endsWith("/v2/Services"));
    expect(creates).toHaveLength(1);
    expect(new URLSearchParams(creates[0].body).get("AutoTranscribe")).toBe("false");
    expect(new URLSearchParams(creates[0].body).get("UniqueName")).toBe("rt-recorder");
    const transcripts = calls.filter((c) => c.url.endsWith("/v2/Transcripts"));
    expect(transcripts.map((c) => new URLSearchParams(c.body).get("ServiceSid"))).toEqual([SID, SID]);
  });

  it("uses an existing rt-recorder service instead of creating another", async () => {
    resetAutoServiceCacheForTests();
    const posts: string[] = [];
    const fetcher = (async (url: string, init: RequestInit = {}) => {
      if (init.method === "POST") posts.push(url);
      if (url.includes("/v2/Services?")) return ok({ services: [{ sid: SID, unique_name: "rt-recorder" }] });
      return ok({ sid: "GT1" });
    }) as typeof fetch;
    const client = createTwilioClient({ accountSid: "AC2", authToken: "t", intelligenceServiceSid: "auto" }, fetcher);
    await client.createTranscript("RE1");
    expect(posts).toEqual(["https://intelligence.twilio.com/v2/Transcripts"]);
  });
});
