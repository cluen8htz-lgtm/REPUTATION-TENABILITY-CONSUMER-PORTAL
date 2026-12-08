import { describe, expect, it } from "vitest";
import { statusFromUsps, trackingRecordText, trackingUpdate, type UspsReading } from "@contracts/service";
import { parseUspsTracking, resetUspsToken, trackUsps, UspsNotFound } from "../../api/lib/usps";

const sample = {
  trackingNumber: "9589071052700000000011",
  statusCategory: "Delivered",
  status: "Delivered, In/At Mailbox",
  statusSummary: "Your item was delivered in or at the mailbox at 10:23 am on December 5, 2026 in COLUMBUS, OH 43218.",
  trackingEvents: [
    { eventType: "Delivered, In/At Mailbox", eventTimestamp: "2026-12-05T10:23:00", eventCity: "COLUMBUS", eventState: "OH", eventZIP: "43218", eventCode: "01" },
    { eventType: "Out for Delivery", eventTimestamp: "2026-12-05T06:10:00", eventCity: "COLUMBUS", eventState: "OH", eventCode: "OF" },
    { eventType: "USPS in possession of item", eventDate: "2026-12-02", eventTime: "3:41 pm", eventCity: "MIAMI", eventState: "FL", eventCode: "03" },
  ],
};

describe("USPS tracking", () => {
  it("reads the v3 response, including split date and time fields", () => {
    const r = parseUspsTracking(sample);
    expect(r.status).toBe("Delivered");
    expect(r.events.map((e) => e.at)).toEqual(["2026-12-05 10:23", "2026-12-05 06:10", "2026-12-02 15:41"]);
    expect(r.events[0].place).toBe("COLUMBUS OH 43218");
  });

  it("maps USPS wording onto the register ladder", () => {
    expect(statusFromUsps("Delivered, Left with Individual")).toBe("delivered");
    expect(statusFromUsps("Out for Delivery")).toBe("in_transit");
    expect(statusFromUsps("Delivery Attempted - No Access to Delivery Location")).toBe("notice_left");
    expect(statusFromUsps("Notice Left (No Authorized Recipient Available)")).toBe("notice_left");
    expect(statusFromUsps("Available for Pickup")).toBe("held");
    expect(statusFromUsps("Return to Sender Processed")).toBe("returned");
    expect(statusFromUsps("USPS in possession of item")).toBe("in_possession");
    expect(statusFromUsps("Shipping Label Created, USPS Awaiting Item")).toBe("label_created");
    expect(statusFromUsps("Something new")).toBeNull();
  });

  it("records delivery at the delivered scan's time and never moves backwards", () => {
    const r = parseUspsTracking(sample);
    expect(trackingUpdate("in_transit", r)).toEqual({ status: "delivered", at: "2026-12-05 10:23" });
    expect(trackingUpdate("delivered", r)).toBeNull();
    expect(trackingUpdate("return_receipt", r)).toBeNull();
    const moving: UspsReading = { status: "In Transit", summary: "", events: [{ at: "2026-12-03 08:00", text: "Arrived at USPS Regional Facility", place: "", code: null }] };
    expect(trackingUpdate("label_created", moving)).toEqual({ status: "in_transit", at: "2026-12-03 08:00" });
    expect(trackingUpdate("in_transit", moving)).toBeNull();
    expect(trackingUpdate("notice_left", { status: "Accepted", summary: "", events: [] })).toBeNull();
  });

  it("writes a tracking record for the evidence file", () => {
    const text = trackingRecordText({ trackingNumber: "9589071052700000000011", letter: "Letter to Example Bank", addressee: "Example Bank\nPO Box 1", mailedDate: "2026-12-01" }, parseUspsTracking(sample), "2026-12-06 12:00").join("\n");
    expect(text).toContain("Certified Mail No. 9589 0710 5270 0000 0000 11");
    expect(text).toContain("2026-12-05 10:23  Delivered, In/At Mailbox, COLUMBUS OH 43218");
    expect(text).toContain("Retrieved from the USPS Tracking API (apis.usps.com) on 2026-12-06 12:00 UTC.");
  });

  it("signs in with the tracking scope, retries once on an expired token, and reports unknown numbers", async () => {
    resetUspsToken();
    const calls: string[] = [];
    let tracked = 0;
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
      if (url.includes("/oauth2/")) {
        expect(String(init?.body)).toContain("tracking");
        return new Response(JSON.stringify({ access_token: `t${calls.length}`, expires_in: 28800 }), { status: 200 });
      }
      if (url.includes("0000000000")) return new Response("{}", { status: 404 });
      tracked++;
      return tracked === 1 ? new Response("", { status: 401 }) : new Response(JSON.stringify(sample), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await trackUsps("9589071052700000000011", fake);
    expect(r.status).toBe("Delivered");
    expect(calls).toEqual(["POST /oauth2/v3/token", "GET /tracking/v3/tracking/9589071052700000000011", "POST /oauth2/v3/token", "GET /tracking/v3/tracking/9589071052700000000011"]);
    await expect(trackUsps("95890710527000000000001", fake)).rejects.toBeInstanceOf(UspsNotFound);
  });
});
