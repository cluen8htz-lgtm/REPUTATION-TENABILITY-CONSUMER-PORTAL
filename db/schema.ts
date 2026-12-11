import {
  mysqlTable,
  mysqlEnum,
  serial,
  varchar,
  text,
  mediumtext,
  timestamp,
  bigint,
  boolean,
  int,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  unionId: varchar("unionId", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }),
  username: varchar("username", { length: 40 }).unique(),
  email: varchar("email", { length: 320 }),
  avatar: text("avatar"),
  passwordHash: varchar("passwordHash", { length: 255 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
  lastSignInAt: timestamp("lastSignInAt").defaultNow().notNull(),
  /** Two-factor sign-in: authenticator secret, AES-GCM encrypted (api/lib/totp.ts). Set but not enabled while setting up. */
  totpSecret: varchar("totpSecret", { length: 255 }),
  /** When two-factor was turned on; null means off. */
  totpEnabledAt: timestamp("totpEnabledAt"),
  /** Last accepted time step, so a code can't be used twice. */
  totpLastStep: bigint("totpLastStep", { mode: "number" }),
  /** JSON array of HMAC hashes of the unused one-time recovery codes. */
  totpRecoveryCodes: text("totpRecoveryCodes"),
  /**
   * When staff closed this client's file. Data classification policy v1.1: client data is deleted 3 to 6
   * months after a file closes; api/lib/retention.ts deletes it 90 days after this date. Null means open.
   */
  fileClosedAt: timestamp("fileClosedAt"),
  /** Legal hold: while set, the file is never deleted automatically, even if closed. */
  legalHold: boolean("legalHold").default(false).notNull(),
});

export const clientProfiles = mysqlTable("clientProfiles", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull().unique(),
  fullName: varchar("fullName", { length: 160 }),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 40 }),
  address: varchar("address", { length: 300 }),
  state: varchar("state", { length: 2 }),
  county: varchar("county", { length: 80 }),
  serviceInterest: varchar("serviceInterest", { length: 80 }),
  contactPreference: varchar("contactPreference", { length: 30 }),
  intakeNotes: text("intakeNotes"),
  intakeCompleted: boolean("intakeCompleted").default(false).notNull(),
  /** When the client last pressed Submit on Client intake (sends their file to the back office and the AI agent). */
  submittedAt: timestamp("submittedAt"),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

export const courtCases = mysqlTable("courtCases", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  plaintiff: varchar("plaintiff", { length: 255 }).notNull(),
  defendant: varchar("defendant", { length: 255 }).notNull(),
  court: varchar("court", { length: 255 }),
  state: varchar("state", { length: 2 }).notNull(),
  county: varchar("county", { length: 80 }).notNull(),
  caseNumber: varchar("caseNumber", { length: 120 }),
  caseType: varchar("caseType", { length: 80 }).default("Debt collection").notNull(),
  status: mysqlEnum("status", ["needs_review", "active", "closed"]).default("needs_review").notNull(),
  filedOn: varchar("filedOn", { length: 10 }),
  servedOn: varchar("servedOn", { length: 10 }),
  nextDeadline: varchar("nextDeadline", { length: 10 }),
  deadlineLabel: varchar("deadlineLabel", { length: 120 }),
  notes: text("notes"),
  // Debt-collection lawsuit facts from the complaint (Debt-collection lawsuit page and breakdown video).
  originalCreditor: varchar("originalCreditor", { length: 255 }),
  accountType: varchar("accountType", { length: 80 }),
  chargeOffDate: varchar("chargeOffDate", { length: 10 }),
  lastPaymentDate: varchar("lastPaymentDate", { length: 10 }),
  // Whole dollars, as with tradeline balances.
  allegedBalance: int("allegedBalance"),
  courtLevel: varchar("courtLevel", { length: 20 }),
  // When the client tapped "Yes, help me with my lawsuit" under their breakdown video.
  helpRequestedAt: timestamp("helpRequestedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

export const documents = mysqlTable("documents", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  caseId: bigint("caseId", { mode: "number", unsigned: true }),
  fileKey: varchar("fileKey", { length: 700 }).notNull().unique(),
  fileName: varchar("fileName", { length: 512 }).notNull(),
  contentType: varchar("contentType", { length: 180 }),
  size: int("size").notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  folder: varchar("folder", { length: 120 }).notNull(),
  reviewStatus: mysqlEnum("reviewStatus", ["pending", "reviewed"]).default("pending").notNull(),
  staffSummary: text("staffSummary"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const callLogs = mysqlTable("callLogs", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  caseId: bigint("caseId", { mode: "number", unsigned: true }),
  collectorName: varchar("collectorName", { length: 255 }).notNull(),
  phoneNumber: varchar("phoneNumber", { length: 40 }),
  calledAt: varchar("calledAt", { length: 25 }).notNull(),
  direction: mysqlEnum("direction", ["incoming", "outgoing"]).default("incoming").notNull(),
  summary: text("summary").notNull(),
  notes: text("notes"),
  consentAcknowledged: boolean("consentAcknowledged").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** Phone numbers allowed to use the RT recording line (matched on caller ID). One owner per number. */
export const recorderPhones = mysqlTable("recorderPhones", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  phone: varchar("phone", { length: 20 }).notNull().unique(),
  consentAcknowledgedAt: timestamp("consentAcknowledgedAt").defaultNow().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** One call to the RT recording line. Audio is stored privately; Twilio's copy is deleted after download. */
export const callRecordings = mysqlTable("callRecordings", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  callLogId: bigint("callLogId", { mode: "number", unsigned: true }),
  callSid: varchar("callSid", { length: 64 }).notNull().unique(),
  recordingSid: varchar("recordingSid", { length: 64 }).unique(),
  fromNumber: varchar("fromNumber", { length: 20 }).notNull(),
  status: mysqlEnum("status", ["waiting", "recording", "processing", "ready", "failed", "not_recorded"]).default("waiting").notNull(),
  announcedAt: timestamp("announcedAt"),
  durationSec: int("durationSec"),
  fileKey: varchar("fileKey", { length: 700 }),
  size: int("size"),
  transcriptStatus: mysqlEnum("transcriptStatus", ["none", "pending", "ready", "failed"]).default("none").notNull(),
  transcriptSid: varchar("transcriptSid", { length: 64 }),
  transcript: text("transcript"),
  transcriptCheckedAt: timestamp("transcriptCheckedAt"),
  title: varchar("title", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

export const videoLessons = mysqlTable("videoLessons", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description").notNull(),
  videoUrl: varchar("videoUrl", { length: 1000 }).notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  duration: varchar("duration", { length: 30 }),
  published: boolean("published").default(true).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/* ===== MODULE 1 — FCBA Billing Error ===== */

export const fcbaStatements = mysqlTable("fcbaStatements", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  fileKey: varchar("fileKey", { length: 700 }).notNull().unique(),
  fileName: varchar("fileName", { length: 512 }).notNull(),
  exhibitLabel: varchar("exhibitLabel", { length: 20 }).notNull(),
  category: varchar("category", { length: 40 }).notNull(),
  folder: varchar("folder", { length: 120 }).notNull(),
  cycle: varchar("cycle", { length: 40 }),
  isFirstStatement: boolean("isFirstStatement").default(false).notNull(),
  contentType: varchar("contentType", { length: 180 }),
  size: int("size").default(0).notNull(),
  analysisStatus: mysqlEnum("analysisStatus", ["pending", "analyzing", "complete", "failed"]).default("pending").notNull(),
  analysisError: varchar("analysisError", { length: 500 }),
  extractedFacts: text("extractedFacts"),
  factsSource: mysqlEnum("factsSource", ["ai", "manual", "ai_reviewed"]),
  annotatedFileKey: varchar("annotatedFileKey", { length: 700 }),
  complianceScore: int("complianceScore"),
  analyzedAt: timestamp("analyzedAt"),
  // Evidence engine (blueprint log columns). Every exhibit is "filed" on arrival — no pending state.
  series: mysqlEnum("series", ["letter", "number"]).default("letter").notNull(),
  parentId: bigint("parentId", { mode: "number", unsigned: true }),
  addendumSeq: int("addendumSeq").default(0).notNull(),
  // Sub-exhibits (Exhibit C-1 = certified return receipt for Exhibit C).
  subSeq: int("subSeq").default(0).notNull(),
  docDate: varchar("docDate", { length: 10 }),
  source: varchar("source", { length: 255 }),
  proves: text("proves"),
  statute: varchar("statute", { length: 255 }),
  filingStatus: mysqlEnum("filingStatus", ["filed", "served", "received"]).default("filed").notNull(),
  storedAs: varchar("storedAs", { length: 512 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** One case / defendant master folder per client, plus the never-reused exhibit counters. */
export const fcbaCaseInfo = mysqlTable("fcbaCaseInfo", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull().unique(),
  defendant: varchar("defendant", { length: 255 }),
  matter: varchar("matter", { length: 255 }),
  letterSeq: int("letterSeq").default(0).notNull(),
  numberSeq: int("numberSeq").default(0).notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

/** Service-of-Process Register (workspace Stage 10): one row per certified letter; untracked = unserved. */
export const serviceRegister = mysqlTable("serviceRegister", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  letter: varchar("letter", { length: 255 }).notNull(),
  letterType: mysqlEnum("letterType", ["fcba_billing_error", "fcra_bureau", "furnisher_direct", "ucc_9210", "fl_77211", "fdcpa_validation", "other"]).default("other").notNull(),
  addressee: varchar("addressee", { length: 500 }).notNull(),
  trackingNumber: varchar("trackingNumber", { length: 30 }).notNull(),
  mailedDate: varchar("mailedDate", { length: 10 }),
  addons: varchar("addons", { length: 120 }).default("return_receipt").notNull(),
  status: mysqlEnum("status", ["label_created", "in_possession", "in_transit", "delivered", "return_receipt", "held", "notice_left", "returned", "no_such_number"]).default("label_created").notNull(),
  statusAt: varchar("statusAt", { length: 16 }),
  deliveredDate: varchar("deliveredDate", { length: 10 }),
  letterExhibitId: bigint("letterExhibitId", { mode: "number", unsigned: true }),
  deliveryExhibitId: bigint("deliveryExhibitId", { mode: "number", unsigned: true }),
  receiptExhibitId: bigint("receiptExhibitId", { mode: "number", unsigned: true }),
  notes: text("notes"),
  /** Photo of the certified-mail label (private storage key); printed on the letter beside its number. */
  labelPhotoKey: varchar("labelPhotoKey", { length: 500 }),
  /** Numbers read on that photo, comma-separated (empty when none could be read). */
  labelPhotoRead: varchar("labelPhotoRead", { length: 120 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

/** Metro 2 audit (workspace SOP-FCRA-001): one row per tradeline per bureau, transcribed from the report. */
export const m2Tradelines = mysqlTable("m2Tradelines", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  bureau: mysqlEnum("bureau", ["experian", "equifax", "transunion"]).notNull(),
  furnisher: varchar("furnisher", { length: 255 }).notNull(),
  accountRoot: varchar("accountRoot", { length: 40 }).notNull(),
  role: mysqlEnum("role", ["original_creditor", "debt_buyer", "collector"]).default("original_creditor").notNull(),
  originalCreditor: varchar("originalCreditor", { length: 255 }),
  accountStatus: varchar("accountStatus", { length: 120 }),
  paymentHistory: text("paymentHistory"),
  specialComment: varchar("specialComment", { length: 255 }),
  ccc: varchar("ccc", { length: 10 }),
  creditLimit: int("creditLimit"),
  highCredit: int("highCredit"),
  currentBalance: int("currentBalance"),
  pastDue: int("pastDue"),
  dateOpened: varchar("dateOpened", { length: 10 }),
  dofd: varchar("dofd", { length: 10 }),
  dateClosed: varchar("dateClosed", { length: 10 }),
  lastPayment: varchar("lastPayment", { length: 10 }),
  dateReported: varchar("dateReported", { length: 10 }),
  balanceSince: varchar("balanceSince", { length: 10 }),
  firstReported: varchar("firstReported", { length: 10 }),
  onRecordUntil: varchar("onRecordUntil", { length: 10 }),
  disputeDate: varchar("disputeDate", { length: 10 }),
  ecoa: varchar("ecoa", { length: 40 }),
  excerpt: text("excerpt"),
  reportDate: varchar("reportDate", { length: 10 }),
  reportNumber: varchar("reportNumber", { length: 60 }),
  furnisherAddress: varchar("furnisherAddress", { length: 500 }),
  /** Staff chose to leave this account out of every letter (furnisher and bureau); it stays in the audit. */
  leftOut: boolean("leftOut").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

/** Identifier block for the audit: the client's true identifiers ("consumer") and what each bureau reports. */
export const m2Identities = mysqlTable("m2Identities", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  bureau: mysqlEnum("bureau", ["consumer", "experian", "equifax", "transunion"]).notNull(),
  names: text("names"),
  ssnLast4: varchar("ssnLast4", { length: 4 }),
  dob: varchar("dob", { length: 10 }),
  addresses: text("addresses"),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
}, (t) => [uniqueIndex("m2Identities_user_bureau").on(t.userId, t.bureau)]);

/** Intake module: the case-intake questionnaire (Sections A–F) as JSON, one per client. */
export const intakeParams = mysqlTable("intakeParams", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull().unique(),
  data: text("data").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

/** Stage 01 extraction sheet per uploaded document (values as JSON); confirmed = the human review gate. */
export const intakeSheets = mysqlTable("intakeSheets", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  exhibitId: bigint("exhibitId", { mode: "number", unsigned: true }),
  title: varchar("title", { length: 255 }),
  data: text("data").notNull(),
  confirmed: boolean("confirmed").default(false).notNull(),
  confirmedAt: timestamp("confirmedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

/** Master-timeline rows entered by hand (everything else on the timeline is derived). */
export const intakeEvents = mysqlTable("intakeEvents", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  date: varchar("date", { length: 10 }).notNull(),
  event: varchar("event", { length: 500 }).notNull(),
  source: varchar("source", { length: 255 }),
  statute: varchar("statute", { length: 255 }),
  exhibitId: bigint("exhibitId", { mode: "number", unsigned: true }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** Dispute Center (Stage 03): one dispute per account, with its field-level items and the 1099 cross-check data. */
export const disputeCases = mysqlTable("disputeCases", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  furnisher: varchar("furnisher", { length: 255 }).notNull(),
  furnisherAddress: text("furnisherAddress"),
  accountLast4: varchar("accountLast4", { length: 40 }).notNull(),
  playbook: mysqlEnum("playbook", ["late_payments", "charge_off", "foreclosure", "collection", "other"]).default("late_payments").notNull(),
  items: text("items").notNull(),
  reportPulledDate: varchar("reportPulledDate", { length: 10 }),
  dofd: varchar("dofd", { length: 10 }),
  reportedBalance: int("reportedBalance"),
  form1099: mysqlEnum("form1099", ["none", "1099-C", "1099-A"]),
  form1099Date: varchar("form1099Date", { length: 10 }),
  form1099Amount: int("form1099Amount"),
  exhibitIds: text("exhibitIds"),
  acceptedKeys: text("acceptedKeys"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

/** One letter in a dispute: a bureau packet, the furnisher direct dispute, or an escalation. */
export const disputeRounds = mysqlTable("disputeRounds", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  disputeId: bigint("disputeId", { mode: "number", unsigned: true }).notNull(),
  kind: mysqlEnum("kind", ["bureau", "furnisher_direct", "escalation"]).notNull(),
  bureau: mysqlEnum("bureau", ["experian", "equifax", "transunion"]),
  approved: boolean("approved").default(false).notNull(),
  serviceEntryId: bigint("serviceEntryId", { mode: "number", unsigned: true }),
  mailedDate: varchar("mailedDate", { length: 10 }),
  deliveredDate: varchar("deliveredDate", { length: 10 }),
  extended: boolean("extended").default(false).notNull(),
  result: mysqlEnum("result", ["pending", "deleted", "corrected", "verified", "no_response", "frivolous"]).default("pending").notNull(),
  resultDate: varchar("resultDate", { length: 10 }),
  noticesProduced: boolean("noticesProduced").default(false).notNull(),
  docsProduced: boolean("docsProduced").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** Case-law bank (Stage 09): one 8-part dissection per opinion. Append-only once reviewed (Doctrine 11). */
export const caselawEntries = mysqlTable("caselawEntries", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  data: text("data").notNull(),
  reviewed: boolean("reviewed").default(false).notNull(),
  reviewedAt: timestamp("reviewedAt"),
  supersedesId: bigint("supersedesId", { mode: "number", unsigned: true }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** A precedent attached to an Evidence Log row (the PRECEDENT ATTACHED block). */
export const caselawUses = mysqlTable("caselawUses", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  entryId: bigint("entryId", { mode: "number", unsigned: true }).notNull(),
  quoteIndex: int("quoteIndex").default(0).notNull(),
  exhibitId: bigint("exhibitId", { mode: "number", unsigned: true }).notNull(),
  because: text("because").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** The Operator: per-exhibit answers (Rule 6 standing/damages question; suggested violation row accepted). */
export const operatorNotes = mysqlTable("operatorNotes", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  exhibitId: bigint("exhibitId", { mode: "number", unsigned: true }).notNull().unique(),
  injury: mysqlEnum("injury", ["yes", "no", "unsure"]),
  injuryNote: text("injuryNote"),
  hintAccepted: boolean("hintAccepted").default(false).notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

/** The Operator: when the client last exported the JSON backup (Rule 8). */
export const operatorState = mysqlTable("operatorState", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull().unique(),
  lastBackupAt: timestamp("lastBackupAt"),
});

/** Output contract (Section 13): a deliverable the client is finishing, gated by THE CHIEF before it ships. Locked once shipped. */
export const outputDeliverables = mysqlTable("outputDeliverables", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  kind: mysqlEnum("kind", ["letter", "notice", "filing", "affidavit", "other"]).default("letter").notNull(),
  body: mediumtext("body").notNull(),
  source: varchar("source", { length: 120 }),
  exhibitId: bigint("exhibitId", { mode: "number", unsigned: true }),
  violationIds: text("violationIds"),
  precedentIds: text("precedentIds"),
  nextStep: varchar("nextStep", { length: 500 }),
  nextDate: varchar("nextDate", { length: 10 }),
  clockBasis: varchar("clockBasis", { length: 255 }),
  risk: varchar("risk", { length: 500 }),
  truthAttested: boolean("truthAttested").default(false).notNull(),
  shippedAt: timestamp("shippedAt"),
  shippedText: mediumtext("shippedText"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

/** Template revision (Stage 08): a pasted template, the selections the six locks use, rejected changes and the review log. */
export const templateRevisions = mysqlTable("templateRevisions", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  kind: mysqlEnum("kind", ["bureau_dispute", "furnisher_dispute", "billing_error", "validation", "answer", "complaint", "motion", "arbitration"]).notNull(),
  original: mediumtext("original").notNull(),
  selections: text("selections").notNull(),
  rejected: text("rejected"),
  log: text("log"),
  approvedAt: timestamp("approvedAt"),
  approvedText: mediumtext("approvedText"),
  outputId: bigint("outputId", { mode: "number", unsigned: true }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

/** Violation log (blueprint §8.2): one row per violation, each with its own limitation estimate. */
export const fcbaViolationLog = mysqlTable("fcbaViolationLog", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  violationDate: varchar("violationDate", { length: 10 }).notNull(),
  discoveryDate: varchar("discoveryDate", { length: 10 }),
  defendant: varchar("defendant", { length: 255 }).notNull(),
  statute: varchar("statute", { length: 255 }).notNull(),
  basis: text("basis").notNull(),
  solDeadline: varchar("solDeadline", { length: 10 }),
  solRule: varchar("solRule", { length: 160 }).notNull(),
  exhibitId: bigint("exhibitId", { mode: "number", unsigned: true }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const fcbaViolations = mysqlTable("fcbaViolations", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  statementId: bigint("statementId", { mode: "number", unsigned: true }).notNull(),
  ruleId: varchar("ruleId", { length: 20 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  statute: varchar("statute", { length: 255 }).notNull(),
  severity: mysqlEnum("severity", ["critical", "major", "minor"]).notNull(),
  excerpt: text("excerpt").notNull(),
  annotation: text("annotation").notNull(),
  mark: varchar("mark", { length: 20 }).notNull(),
  markTarget: varchar("markTarget", { length: 40 }),
  page: int("page"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const fcbaDisputes = mysqlTable("fcbaDisputes", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  creditorName: varchar("creditorName", { length: 255 }).notNull(),
  accountLast4: varchar("accountLast4", { length: 20 }).notNull(),
  noticeType: mysqlEnum("noticeType", ["billing_error", "noncompliance_notice", "arbitration_demand"]).notNull(),
  summary: text("summary").notNull(),
  status: mysqlEnum("status", ["open", "acknowledged", "escalated", "resolved", "arbitration"]).default("open").notNull(),
  creditorReceivedDate: varchar("creditorReceivedDate", { length: 25 }),
  sentVia: varchar("sentVia", { length: 60 }),
  trackingNumbers: varchar("trackingNumbers", { length: 300 }),
  ackDeadline: varchar("ackDeadline", { length: 30 }),
  resolveDeadline: varchar("resolveDeadline", { length: 30 }),
  letterDraft: text("letterDraft"),
  letterSource: mysqlEnum("letterSource", ["ai", "template", "edited"]),
  lastResponseClass: varchar("lastResponseClass", { length: 20 }),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const fcbaEvents = mysqlTable("fcbaEvents", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  statementId: bigint("statementId", { mode: "number", unsigned: true }),
  disputeId: bigint("disputeId", { mode: "number", unsigned: true }),
  type: varchar("type", { length: 40 }).notNull(),
  message: text("message").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/* ===== MODULE 2 — Repossession ===== */

export const repoCases = mysqlTable("repoCases", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  creditorName: varchar("creditorName", { length: 255 }).notNull(),
  repoAgencyName: varchar("repoAgencyName", { length: 255 }),
  vehicle: varchar("vehicle", { length: 255 }).notNull(),
  vin: varchar("vin", { length: 30 }),
  state: mysqlEnum("state", ["FL", "CA"]).notNull(),
  repossessionDate: varchar("repossessionDate", { length: 25 }),
  saleDate: varchar("saleDate", { length: 25 }),
  rcSignDate: varchar("rcSignDate", { length: 25 }),
  status: mysqlEnum("status", ["intake", "demand_sent", "analyzed", "drafted", "arbitration", "resolved"]).default("intake").notNull(),
  facts: text("facts"),
  riskScore: int("riskScore"),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const repoDocuments = mysqlTable("repoDocuments", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  caseId: bigint("caseId", { mode: "number", unsigned: true }),
  fileKey: varchar("fileKey", { length: 700 }).notNull().unique(),
  fileName: varchar("fileName", { length: 512 }).notNull(),
  exhibitLabel: varchar("exhibitLabel", { length: 20 }).notNull(),
  docType: mysqlEnum("docType", ["contract", "notice_611", "notice_613", "notice_616", "default_notice", "notice_of_sale", "ucc1", "prospectus_424b5", "report_10k", "report_8k", "sales_servicing_agreement", "pacer_case", "dmv_title", "repo_work_order", "other"]).notNull(),
  contentType: varchar("contentType", { length: 180 }),
  size: int("size").default(0).notNull(),
  analysisStatus: mysqlEnum("analysisStatus", ["pending", "analyzing", "complete", "failed"]).default("pending").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const repoDrafts = mysqlTable("repoDrafts", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  caseId: bigint("caseId", { mode: "number", unsigned: true }).notNull(),
  draftType: mysqlEnum("draftType", ["document_demand", "notice_of_demand", "federal_complaint", "special_report", "sec_due_diligence"]).notNull(),
  body: text("body").notNull(),
  source: mysqlEnum("source", ["ai", "template", "edited"]).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

export const repoViolations = mysqlTable("repoViolations", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  caseId: bigint("caseId", { mode: "number", unsigned: true }).notNull(),
  ruleId: varchar("ruleId", { length: 20 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  statute: varchar("statute", { length: 255 }).notNull(),
  severity: mysqlEnum("severity", ["critical", "major", "minor"]).notNull(),
  excerpt: text("excerpt").notNull(),
  annotation: text("annotation").notNull(),
  basis: mysqlEnum("basis", ["rule", "ai"]).default("rule").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const repoEvents = mysqlTable("repoEvents", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  caseId: bigint("caseId", { mode: "number", unsigned: true }),
  documentId: bigint("documentId", { mode: "number", unsigned: true }),
  type: varchar("type", { length: 40 }).notNull(),
  message: text("message").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type ClientProfile = typeof clientProfiles.$inferSelect;
export type CourtCase = typeof courtCases.$inferSelect;
export type DocumentRecord = typeof documents.$inferSelect;
export type CallLog = typeof callLogs.$inferSelect;
export type CallRecording = typeof callRecordings.$inferSelect;
export type RecorderPhone = typeof recorderPhones.$inferSelect;
export type VideoLesson = typeof videoLessons.$inferSelect;
export type FcbaStatement = typeof fcbaStatements.$inferSelect;
export type FcbaViolation = typeof fcbaViolations.$inferSelect;
export type FcbaDispute = typeof fcbaDisputes.$inferSelect;
export type RepoCase = typeof repoCases.$inferSelect;
export type RepoDocument = typeof repoDocuments.$inferSelect;
export type RepoViolation = typeof repoViolations.$inferSelect;
export type RepoDraft = typeof repoDrafts.$inferSelect;

/**
 * Back-office AI agent: entries the agent drafted from a client's documents and intake. Nothing reaches a module
 * until staff accept it; "note" rows record that a document was read (and what it appears to be).
 */
export const agentProposals = mysqlTable("agentProposals", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
  documentId: bigint("documentId", { mode: "number", unsigned: true }),
  kind: mysqlEnum("kind", ["note", "exhibit", "sheet", "case", "tradeline", "identity", "mail", "event"]).notNull(),
  summary: varchar("summary", { length: 600 }).notNull(),
  payload: text("payload").notNull(),
  status: mysqlEnum("status", ["proposed", "accepted", "rejected", "info"]).default("proposed").notNull(),
  error: varchar("error", { length: 500 }),
  decidedBy: bigint("decidedBy", { mode: "number", unsigned: true }),
  decidedAt: timestamp("decidedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type AgentProposal = typeof agentProposals.$inferSelect;

/**
 * Sign-in and two-factor attempt counters (api/lib/ratelimit.ts). Kept in the database so
 * limits survive restarts and deploys and are shared by every app instance (gap G-023).
 * One fixed window per bucket; resetAt is epoch milliseconds.
 */
export const rateLimits = mysqlTable("rateLimits", {
  bucket: varchar("bucket", { length: 191 }).primaryKey(),
  count: int("count").notNull(),
  resetAt: bigint("resetAt", { mode: "number" }).notNull(),
});

/**
 * Who on staff did what, to which client, and when (SOC 2 CC7.1). Written by
 * api/lib/staff-audit.ts; append-only from the app (nothing updates or deletes rows).
 */
export const staffAuditLog = mysqlTable(
  "staffAuditLog",
  {
    id: serial("id").primaryKey(),
    staffId: bigint("staffId", { mode: "number", unsigned: true }).notNull(),
    action: varchar("action", { length: 60 }).notNull(),
    clientId: bigint("clientId", { mode: "number", unsigned: true }),
    targetType: varchar("targetType", { length: 40 }),
    targetId: bigint("targetId", { mode: "number", unsigned: true }),
    detail: varchar("detail", { length: 500 }),
    ip: varchar("ip", { length: 64 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [index("staffAuditLog_createdAt_idx").on(t.createdAt), index("staffAuditLog_clientId_idx").on(t.clientId)],
);
export type StaffAuditEntry = typeof staffAuditLog.$inferSelect;
