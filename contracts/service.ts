/**
 * service.ts — Proof of Service (workspace Stage 10, certified mail & service tracker). Pure; shared by server and browser.
 *
 *   - Service-of-Process Register: Letter | Addressee | Tracking # | Date mailed | Service type | Linked exhibit.
 *   - Status ladder: Label created → USPS in possession → In transit → Delivered → Return receipt received,
 *     plus exceptions (held, notice left, returned, no such number) that need a re-mail.
 *   - Untracked = unserved: a letter only counts as served once delivery is recorded.
 *   - The certified number is transposed onto the letter as a service block.
 *   - On delivery the letter's response clock starts (estimates; confirm with an attorney).
 */
export const SERVICE_STATUSES = ["label_created", "in_possession", "in_transit", "delivered", "return_receipt", "held", "notice_left", "returned", "no_such_number"] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export const SERVICE_STATUS_LABEL: Record<ServiceStatus, string> = {
  label_created: "Label created",
  in_possession: "USPS in possession",
  in_transit: "In transit",
  delivered: "Delivered",
  return_receipt: "Return receipt received",
  held: "Held at post office",
  notice_left: "Notice left",
  returned: "Returned to sender",
  no_such_number: "No such number",
};

export const EXCEPTION_STATUSES: readonly ServiceStatus[] = ["held", "notice_left", "returned", "no_such_number"];
export const isException = (s: ServiceStatus) => EXCEPTION_STATUSES.includes(s);
export const isServed = (s: ServiceStatus) => s === "delivered" || s === "return_receipt";

export const EXCEPTION_FIX: Record<string, string> = {
  held: "Ask the post office to deliver it, or re-mail with a new certified label and add the new number here.",
  notice_left: "The addressee has not picked it up. Watch for 15 days; if it comes back, re-mail with a new certified label.",
  returned: "Re-mail to a verified address with a new certified label, add the new number here, and keep the returned envelope as evidence.",
  no_such_number: "Check the number against your receipt (PS Form 3800). If it is right, ask USPS; otherwise correct it here.",
};

export const SERVICE_ADDONS = ["return_receipt", "restricted_delivery", "adult_signature"] as const;
export type ServiceAddon = (typeof SERVICE_ADDONS)[number];
export const SERVICE_ADDON_LABEL: Record<ServiceAddon, string> = {
  return_receipt: "Return Receipt (PS 3811)",
  restricted_delivery: "Restricted Delivery",
  adult_signature: "Adult Signature",
};

export const LETTER_TYPES = ["fcba_billing_error", "fcra_bureau", "furnisher_direct", "ucc_9210", "fl_77211", "fdcpa_validation", "other"] as const;
export type LetterType = (typeof LETTER_TYPES)[number];
export const LETTER_TYPE_LABEL: Record<LetterType, string> = {
  fcba_billing_error: "FCBA billing-error notice (§1026.13)",
  fcra_bureau: "FCRA bureau dispute (§1681i)",
  furnisher_direct: "Furnisher direct dispute (§1681s-2(a)(8))",
  ucc_9210: "UCC §9-210 demand",
  fl_77211: "Florida §772.11 pre-suit notice",
  fdcpa_validation: "FDCPA validation request (§1692g)",
  other: "Other letter",
};

/** Digits only ("9589 0710 5270 …" → "95890710…"). */
export const normalizeTracking = (s: string) => s.replace(/\D/g, "");

/** "9589 0710 5270 3758 1565 69" — USPS print grouping. */
export const formatTracking = (digits: string) => digits.replace(/(\d{4})(?=\d)/g, "$1 ");

/** USPS mod-10 check digit (weights 3,1 from the right, check digit excluded). True for real 20–22 digit numbers. */
export function trackingCheckDigitOk(raw: string): boolean {
  const n = normalizeTracking(raw);
  if (n.length < 20 || n.length > 22) return false;
  const body = n.slice(0, -1).split("").reverse();
  const sum = body.reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(n[n.length - 1]);
}

/** First certified-mail number in OCR text (20–22 digits, spaces allowed), preferring ones that pass the check digit. */
export function findTrackingNumber(text: string): string | null {
  const runs = text.match(/\d[\d ]{18,30}\d/g) ?? [];
  const candidates = runs.map(normalizeTracking).flatMap((d) => (d.length >= 20 && d.length <= 22 ? [d] : d.length > 22 ? [d.slice(0, 22), d.slice(0, 20)] : []));
  return candidates.find(trackingCheckDigitOk) ?? candidates[0] ?? null;
}

export const uspsTrackingUrl = (tracking: string) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${normalizeTracking(tracking)}`;

/** The block transposed onto the letter itself (Doctrine 13). */
export function serviceBlock(tracking: string, mailedDate: string | null, addons: readonly string[] = ["return_receipt"]): string {
  const extras = [addons.includes("return_receipt") ? "Return Receipt Requested" : null, addons.includes("restricted_delivery") ? "Restricted Delivery" : null, addons.includes("adult_signature") ? "Adult Signature Required" : null].filter(Boolean);
  return `Served via U.S. Mail, Certified No. ${normalizeTracking(tracking)}${extras.length ? `, ${extras.join(", ")}` : ""} — ${mailedDate || "[date mailed]"}`;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export type ServiceClock = { label: string; deadline: string | null; basis: string };

/** Clocks that start when the letter is delivered (workspace Stage 10, section D). Estimates only. */
export function clocksOnDelivery(type: LetterType, deliveredDate: string): ServiceClock[] {
  switch (type) {
    case "fcba_billing_error":
      return [
        { label: "Creditor must acknowledge in writing", deadline: addDays(deliveredDate, 30), basis: "15 U.S.C. §1666(a); Reg Z §1026.13(c)(1): 30 days from receipt" },
        { label: "Creditor must resolve", deadline: addDays(deliveredDate, 90), basis: "Reg Z §1026.13(c)(2): two complete billing cycles, never more than 90 days" },
      ];
    case "fcra_bureau":
      return [{ label: "Bureau reinvestigation due", deadline: addDays(deliveredDate, 30), basis: "15 U.S.C. §1681i(a)(1)(A): 30 days (45 if you send new information during the 30 days)" }];
    case "furnisher_direct":
      return [{ label: "Furnisher investigation due", deadline: addDays(deliveredDate, 30), basis: "15 U.S.C. §1681s-2(a)(8)(E): same period as §1681i(a)(1) [CITE-CHECK]" }];
    case "ucc_9210":
      return [{ label: "Secured party must respond", deadline: addDays(deliveredDate, 14), basis: "UCC §9-210(b) (Fla. Stat. §679.210(2); Cal. Com. Code §9210(b)): 14 days; $500 statutory damages under §9-625(f) (Fla. Stat. §679.625(6) [VERIFY subsection]; Cal. Com. Code §9625(f)) for failure" }];
    case "fl_77211":
      return [{ label: "30-day cure period ends (earliest filing date)", deadline: addDays(deliveredDate, 30), basis: "Fla. Stat. §772.11(1): 30-day written demand before suit" }];
    case "fdcpa_validation":
      return [{ label: "Collection must stop until verification is mailed to you", deadline: null, basis: "15 U.S.C. §1692g(b): no deadline; collection is paused until the collector verifies" }];
    default:
      return [];
  }
}

export type RegisterRow = {
  letter: string;
  addressee: string;
  trackingNumber: string;
  mailedDate: string | null;
  addons: string[];
  status: ServiceStatus;
  statusAt: string | null;
  letterExhibit: string | null;
  deliveryExhibit: string | null;
  receiptExhibit: string | null;
};

const serviceType = (addons: string[]) => ["Certified Mail", ...addons.map((a) => SERVICE_ADDON_LABEL[a as ServiceAddon] ?? a)].join(" + ");

/** Exportable proof-of-service index (plain text for motions and trial notebooks). */
export function registerText(caseInfo: { matter?: string | null; defendant?: string | null }, rows: RegisterRow[]): string {
  const lines = ["SERVICE-OF-PROCESS REGISTER (PROOF-OF-SERVICE INDEX)", `Case: ${caseInfo.matter || "(matter name)"}`, `Defendant: ${caseInfo.defendant || "(defendant)"}`, ""];
  rows.forEach((r, i) => {
    const served = isServed(r.status) ? `SERVED ${r.statusAt ?? ""}`.trim() : isException(r.status) ? `NOT SERVED: ${SERVICE_STATUS_LABEL[r.status]}` : `NOT YET SERVED (${SERVICE_STATUS_LABEL[r.status]})`;
    lines.push(`${i + 1}. ${r.letter}${r.letterExhibit ? ` [${r.letterExhibit}]` : ""}`);
    lines.push(`   To: ${r.addressee}`);
    lines.push(`   Certified No. ${normalizeTracking(r.trackingNumber)} · ${serviceType(r.addons)} · mailed ${r.mailedDate || "[date]"}`);
    lines.push(`   Status: ${served}`);
    const proof = [r.deliveryExhibit && `delivery confirmation ${r.deliveryExhibit}`, r.receiptExhibit && `return receipt ${r.receiptExhibit}`].filter(Boolean);
    if (proof.length) lines.push(`   Proof: ${proof.join("; ")}`);
  });
  if (!rows.length) lines.push("(no certified letters logged yet)");
  return lines.join("\n");
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function registerCsv(rows: RegisterRow[]): string {
  const head = ["Letter", "Addressee", "Tracking #", "Date mailed", "Service type", "Linked exhibit", "Status", "Status date", "Delivery confirmation", "Return receipt"];
  const body = rows.map((r) => [r.letter, r.addressee, normalizeTracking(r.trackingNumber), r.mailedDate ?? "", serviceType(r.addons), r.letterExhibit ?? "", SERVICE_STATUS_LABEL[r.status], r.statusAt ?? "", r.deliveryExhibit ?? "", r.receiptExhibit ?? ""]);
  return [head, ...body].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export const subExhibitLabel = (parentLabel: string, n: number) => `${parentLabel}-${n}`;

/** One scan event from USPS tracking. `at` is "YYYY-MM-DD HH:MM" (local to the scan) when USPS gives a time. */
export type UspsEvent = { at: string | null; text: string; place: string; code: string | null };
export type UspsReading = { status: string; summary: string; events: UspsEvent[] };

/** Where each status sits on the ladder; a reading never moves an entry backwards. */
const LADDER: Record<ServiceStatus, number> = {
  label_created: 0, in_possession: 1, in_transit: 2, held: 3, notice_left: 3, no_such_number: 0, delivered: 4, returned: 5, return_receipt: 6,
};

/** The register status a USPS tracking text means (null when it says nothing we track). */
export function statusFromUsps(text: string, code: string | null = null): ServiceStatus | null {
  const t = text.toLowerCase();
  if (/return(ed)? to sender|being returned/.test(t)) return "returned";
  if (code === "01" || (/\bdelivered\b/.test(t) && !/out for delivery|delivery attempt|undeliverable|not delivered/.test(t))) return "delivered";
  if (/notice left|delivery attempt|no access to delivery location|no authorized recipient/.test(t)) return "notice_left";
  if (/available for pickup|held at|holding|reminder to schedule redelivery/.test(t)) return "held";
  if (/in transit|arrived|departed|out for delivery|processed|moving through|en route/.test(t)) return "in_transit";
  if (/accepted|usps in possession|picked up|origin post office/.test(t)) return "in_possession";
  if (/pre-shipment|label created|shipping label|awaiting item/.test(t)) return "label_created";
  return null;
}

/**
 * What a USPS reading changes on a register entry: the new status and when it happened, or null.
 * Delivered and later statuses never move back, and nothing moves an entry down the ladder,
 * except an exception (held, notice left) on an undelivered item.
 */
export function trackingUpdate(current: ServiceStatus, reading: UspsReading): { status: ServiceStatus; at: string | null } | null {
  const newestFirst = [...reading.events].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  const delivered = reading.events.find((e) => statusFromUsps(e.text, e.code) === "delivered");
  const next = statusFromUsps(reading.status) ?? (newestFirst[0] ? statusFromUsps(newestFirst[0].text, newestFirst[0].code) : null) ?? (delivered ? "delivered" : null);
  if (!next || next === current) return null;
  if (isServed(current) || current === "returned") return null;
  const up = LADDER[next] > LADDER[current] || (isException(next) && !isServed(current)) || current === "no_such_number";
  if (!up) return null;
  const at = next === "delivered" ? delivered?.at ?? newestFirst[0]?.at ?? null : newestFirst.find((e) => statusFromUsps(e.text, e.code) === next)?.at ?? newestFirst[0]?.at ?? null;
  return { status: next, at };
}

/** Plain-text USPS tracking record, filed as the delivery confirmation exhibit. */
export function trackingRecordText(entry: { trackingNumber: string; letter: string; addressee: string; mailedDate: string | null }, reading: UspsReading, retrievedAt: string) {
  return [
    "USPS TRACKING RECORD",
    `Certified Mail No. ${formatTracking(entry.trackingNumber)}`,
    `Letter: ${entry.letter}`,
    `Addressee: ${entry.addressee.replace(/\n/g, ", ")}`,
    `Mailed: ${entry.mailedDate ?? "not recorded"}`,
    `USPS status: ${reading.status}${reading.summary ? ` (${reading.summary})` : ""}`,
    `Retrieved from the USPS Tracking API (apis.usps.com) on ${retrievedAt} UTC.`,
    `Public tracking page: ${uspsTrackingUrl(entry.trackingNumber)}`,
    "",
    "Scan history (newest first):",
    ...[...reading.events].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")).map((e) => `${e.at ?? "date not given"}  ${e.text}${e.place ? `, ${e.place}` : ""}`),
  ];
}

/**
 * Label photo check: a photo of the certified-mail label goes with each letter, and its number must be the one typed
 * for the letter. `read` is every number legible on the photo (a strip photo can show more than one label).
 *   - match: the letter's number is on the photo.
 *   - mismatch: the photo shows other numbers only (the wrong label, or a typo in the letter's number).
 *   - unread: no number could be read (blurry photo, or no reader available): staff compare it themselves.
 */
export type LabelPhotoCheck = { verdict: "match" | "mismatch" | "unread"; read: string[]; message: string };
export function checkLabelPhoto(letterNumber: string, read: readonly string[]): LabelPhotoCheck {
  const want = normalizeTracking(letterNumber);
  const seen = [...new Set(read.map(normalizeTracking).filter((d) => d.length >= 20 && d.length <= 22))];
  if (!seen.length) return { verdict: "unread", read: [], message: `No number could be read on the photo. Check by eye that it shows No. ${formatTracking(want)}.` };
  if (seen.includes(want)) return { verdict: "match", read: seen, message: `The photo shows No. ${formatTracking(want)}, the number on this letter.` };
  return {
    verdict: "mismatch",
    read: seen,
    message: `The photo shows No. ${seen.map(formatTracking).join(" / ")}, but this letter has No. ${formatTracking(want)}. Use the label that goes with this letter, or correct the letter's number.`,
  };
}
