/**
 * tracking.ts — automatic USPS tracking for Proof of service. Every hour the server asks USPS about each certified
 * letter that is not yet delivered, moves its status up the ladder, and on delivery records the delivery date (which
 * starts the response clocks) and files the USPS tracking record as the delivery-confirmation exhibit.
 */
import { and, eq, gte, notInArray } from "drizzle-orm";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { getDb } from "../queries/connection";
import { serviceRegister } from "@db/schema";
import { trackingRecordText, trackingUpdate, type ServiceStatus, type UspsReading } from "@contracts/service";
import { UspsNotFound, trackUsps, uspsConfigured } from "../lib/usps";
import { attachServiceProof, updateServiceEntry } from "./service";
import { assignReceipt, lettersAwaitingNumbers } from "../audit-router";
import { log } from "../lib/logger";

/** Letters still worth asking USPS about. */
const DONE: ServiceStatus[] = ["delivered", "return_receipt", "returned"];
/** USPS keeps tracking for about 120 days. */
const WINDOW_DAYS = 120;
/** USPS allows a limited number of calls an hour; stay well under it. */
const PER_RUN = 40;
const RECHECK_MS = 3 * 3600_000;

const lastChecked = new Map<number, number>();

async function trackingPdf(lines: string[]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const size = 10, lead = 14, margin = 54, width = 612 - margin * 2;
  let page = pdf.addPage([612, 792]);
  let y = 792 - margin;
  const ascii = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E]/g, " ");
  for (const raw of lines) {
    const words = ascii(raw).split(" ");
    let line = "";
    const flush = () => {
      if (y < margin) { page = pdf.addPage([612, 792]); y = 792 - margin; }
      page.drawText(line, { x: margin, y, size, font });
      y -= lead;
      line = "";
    };
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > width && line) { flush(); line = w; } else line = next;
    }
    flush();
  }
  return pdf.save();
}

/** The ZIP the item was delivered to (or is out for delivery in), from the USPS scans. */
export function destinationZip(reading: UspsReading) {
  const e = reading.events.find((x) => /delivered|out for delivery|available for pickup|notice left/i.test(x.text) && !/not delivered|undeliverable/i.test(x.text));
  return e?.place.match(/\b(\d{5})\b/)?.[1] ?? null;
}

export type CheckResult = { status: ServiceStatus; changed: boolean; filed: string | null; note: string | null };

/** Asks USPS about one register entry and applies what it says. */
export async function checkTracking(userId: number, id: number, reader: (n: string) => Promise<UspsReading> = (n) => trackUsps(n)): Promise<CheckResult> {
  const db = getDb();
  const [row] = await db.select().from(serviceRegister).where(and(eq(serviceRegister.id, id), eq(serviceRegister.userId, userId)));
  if (!row) return { status: "label_created", changed: false, filed: null, note: "That register entry was not found." };
  lastChecked.set(row.id, Date.now());
  let reading: UspsReading;
  try {
    reading = await reader(row.trackingNumber);
  } catch (error) {
    if (error instanceof UspsNotFound) return { status: row.status as ServiceStatus, changed: false, filed: null, note: "USPS has no record of this number yet. It usually appears within a day of mailing." };
    throw error;
  }
  // A receipt filed without its recipient: USPS shows where it went. If exactly one audit letter waiting for a number
  // is addressed to that ZIP, the number goes on that letter.
  if (!row.letter.startsWith("Credit audit: ")) {
    const zip = destinationZip(reading);
    if (zip) {
      const fits = (await lettersAwaitingNumbers(userId)).filter((l) => l.address.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1] === zip);
      if (fits.length === 1) await assignReceipt(userId, row.trackingNumber, fits[0].mailLabel);
    }
  }
  const current = row.status as ServiceStatus;
  const update = trackingUpdate(current, reading);
  if (update) await updateServiceEntry(userId, row.id, { status: update.status, ...(update.at ? { statusAt: update.at.length === 10 ? `${update.at} 00:00` : update.at } : {}) });
  const status = update?.status ?? current;
  let filed: string | null = null;
  // The USPS record of delivery becomes the delivery-confirmation exhibit, unless staff already filed one.
  if ((status === "delivered" || status === "return_receipt") && !row.deliveryExhibitId && reading.events.length) {
    const retrieved = new Date().toISOString().slice(0, 16).replace("T", " ");
    const bytes = await trackingPdf(trackingRecordText(row, reading, retrieved));
    const deliveredOn = (update?.at ?? reading.events.find((e) => /delivered/i.test(e.text))?.at ?? retrieved).slice(0, 10);
    const r = await attachServiceProof(userId, row.id, "delivery", { name: `USPS_tracking_${row.trackingNumber}.pdf`, bytes, contentType: "application/pdf", docDate: deliveredOn });
    filed = r.exhibitLabel;
  }
  return { status, changed: Boolean(update), filed, note: null };
}

/** One pass over every client's undelivered certified mail. */
export async function pollTracking(reader?: (n: string) => Promise<UspsReading>) {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
  const rows = await getDb().select({ id: serviceRegister.id, userId: serviceRegister.userId }).from(serviceRegister)
    .where(and(notInArray(serviceRegister.status, DONE), gte(serviceRegister.createdAt, since)));
  const due = rows.filter((r) => (lastChecked.get(r.id) ?? 0) < Date.now() - RECHECK_MS)
    .sort((a, b) => (lastChecked.get(a.id) ?? 0) - (lastChecked.get(b.id) ?? 0)).slice(0, PER_RUN);
  let changed = 0, failed = 0;
  for (const r of due) {
    try {
      if ((await checkTracking(r.userId, r.id, reader)).changed) changed++;
    } catch (error) {
      failed++;
      log.warn("usps: tracking check failed", { entryId: r.id, error: error instanceof Error ? error.message : String(error) });
      if (/rate limit|sign-in/i.test(String(error))) break;
    }
  }
  if (due.length) log.info("usps: tracking pass", { checked: due.length, changed, failed });
  return { checked: due.length, changed, failed };
}

/** Starts the hourly pass (production, when USPS credentials are set). */
export function startTrackingPoller() {
  if (!uspsConfigured()) {
    log.info("usps: tracking off (set USPS_CLIENT_ID and USPS_CLIENT_SECRET to turn it on)");
    return;
  }
  const run = () => void pollTracking().catch((error) => log.warn("usps: tracking pass failed", { error: String(error) }));
  setTimeout(run, 60_000);
  setInterval(run, 3600_000).unref();
  log.info("usps: automatic tracking on (hourly)");
}

/** For tests. */
export const forgetChecks = () => lastChecked.clear();
