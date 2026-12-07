import { authRouter } from "./auth-router";
import { portalRouter } from "./portal-router";
import { fcbaRouter } from "./fcba-router";
import { repoRouter } from "./repo-router";
import { serviceRouter } from "./service-router";
import { auditRouter } from "./audit-router";
import { caselawRouter } from "./caselaw-router";
import { operatorRouter } from "./operator-router";
import { outputRouter } from "./output-router";
import { templateRouter } from "./template-router";
import { intakeRouter } from "./intake-router";
import { disputeRouter } from "./dispute-router";
import { officeRouter } from "./office-router";
import { agentRouter } from "./agent-router";
import { lawsuitRouter } from "./lawsuit-router";
import { createRouter, publicQuery } from "./middleware";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  auth: authRouter,
  portal: portalRouter,
  fcba: fcbaRouter, // Credit card billing error (FCBA/TILA)
  repo: repoRouter, // Self-help repossession (Article 9 + FDCPA + SEC)
  audit: auditRouter, // Metro 2 credit-report audit (SOP-FCRA-001)
  disputes: disputeRouter, // Dispute Center: bureau-first packets, furnisher escalation, violation rows (Stage 03)
  intake: intakeRouter, // Intake module: questionnaire, extraction sheets, master timeline, routing
  caselaw: caselawRouter, // Case-law bank: 8-part entries, append-only, retrieval, PRECEDENT ATTACHED blocks (Stage 09)
  operator: operatorRouter, // The Operator: Blueprint rule checks, per-file output contract, JSON backup
  output: outputRouter, // Output contract: Section 13 block + THE CHIEF quality gates before anything ships
  templates: templateRouter, // Template revision: six locks (fact, doctrine, statute, specificity, exhibit, clock), review gate (Stage 08)
  agent: agentRouter, // Back-office AI agent: drafts entries from a client's documents for staff to accept
  office: officeRouter, // Back office: staff choose which client's file they are working on
  lawsuit: lawsuitRouter, // Debt-collection lawsuit: complaint facts, answer-deadline estimate, breakdown video script
  service: serviceRouter, // Proof of Service: certified-mail register (workspace Stage 10)
});

export type AppRouter = typeof appRouter;
