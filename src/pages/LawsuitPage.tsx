import { useState } from "react";
import { Link } from "react-router";
import { BellRing, CalendarClock, CheckCircle2, FileText, MessageSquareText, Phone, Save, TriangleAlert, Upload } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { BreakdownVideo } from "@/components/BreakdownVideo";
import { formatDate } from "@/lib/format";
import type { RouterOutputs } from "@/providers/trpc";
import { SMS_HREF, TEL_HREF } from "@/components/ContactMenu";
import { BRAND } from "@contracts/portal";

type Case = RouterOutputs["lawsuit"]["list"][number];

const LEVELS: Array<[string, string]> = [["", "Not set"], ["small_claims", "Small claims"], ["county", "County court"], ["circuit", "Circuit court"], ["superior", "Superior court"], ["justice", "Justice court"], ["district", "District court"]];
const PAPERS = ["Complaint", "Summons", "Proof (return) of service"];

const formFrom = (c: Case) => ({
  plaintiff: c.plaintiff, court: c.court ?? "", caseNumber: c.caseNumber ?? "", filedOn: c.filedOn ?? "", servedOn: c.servedOn ?? "",
  originalCreditor: c.originalCreditor ?? "", accountType: c.accountType ?? "", chargeOffDate: c.chargeOffDate ?? "", lastPaymentDate: c.lastPaymentDate ?? "",
  allegedBalance: c.allegedBalance == null ? "" : String(c.allegedBalance), courtLevel: c.courtLevel ?? "",
});

function FactsForm({ c }: { c: Case }) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState(() => formFrom(c));
  const [message, setMessage] = useState("");
  const save = trpc.lawsuit.saveFacts.useMutation({
    onSuccess: async () => { await utils.lawsuit.list.invalidate(); setMessage("Saved. The video now uses these facts."); },
    onError: (e) => setMessage(e.message),
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = () => {
    const balance = form.allegedBalance.replace(/[$,\s]/g, "");
    if (balance && !/^\d+(\.\d+)?$/.test(balance)) { setMessage("Alleged balance: enter a dollar amount."); return; }
    save.mutate({ id: c.id, ...form, courtLevel: form.courtLevel as never, allegedBalance: balance ? Math.round(Number(balance)) : null });
  };
  return <form className="form-layout inset-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <section className="form-section"><div><span>01</span><h2>From the complaint</h2></div><div className="field-grid">
      <label>Plaintiff<input value={form.plaintiff} onChange={set("plaintiff")} /></label>
      <label>Original creditor<input value={form.originalCreditor} onChange={set("originalCreditor")} placeholder="The bank or lender named in the complaint" /></label>
      <label>Account type<input value={form.accountType} onChange={set("accountType")} placeholder="Credit card, personal loan…" /></label>
      <label>Alleged balance ($)<input inputMode="decimal" value={form.allegedBalance} onChange={set("allegedBalance")} /></label>
      <label>Charge-off date<input type="date" value={form.chargeOffDate} onChange={set("chargeOffDate")} /></label>
      <label>Last payment date<input type="date" value={form.lastPaymentDate} onChange={set("lastPaymentDate")} /></label>
    </div></section>
    <section className="form-section"><div><span>02</span><h2>Court and service</h2></div><div className="field-grid">
      <label>Court<input value={form.court} onChange={set("court")} /></label>
      <label>Court level<select value={form.courtLevel} onChange={set("courtLevel")}>{LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label>Case number<input value={form.caseNumber} onChange={set("caseNumber")} /></label>
      <label>Filed<input type="date" value={form.filedOn} onChange={set("filedOn")} /></label>
      <label>Served on the client<input type="date" value={form.servedOn} onChange={set("servedOn")} /></label>
    </div></section>
    {message && <p className="form-message" role="status">{message}</p>}
    <div className="form-actions"><button className="gold-button" disabled={save.isPending}><Save />{save.isPending ? "Saving…" : "Save facts"}</button></div>
  </form>;
}

/** Under the client's video: the call to action. */
function GetHelp({ caseId, requestedAt }: { caseId?: number; requestedAt?: Date | string | null }) {
  const utils = trpc.useUtils();
  const ask = trpc.lawsuit.requestHelp.useMutation({ onSuccess: () => utils.lawsuit.list.invalidate() });
  return <div className="lawsuit-cta">
    {caseId != null && (requestedAt || ask.isSuccess
      ? <p className="lawsuit-cta-done"><CheckCircle2 />Thanks — our team has your request and will contact you.</p>
      : <button className="gold-button" onClick={() => ask.mutate({ id: caseId })} disabled={ask.isPending}><BellRing />{ask.isPending ? "Sending…" : "Yes, help me with my lawsuit"}</button>)}
    {ask.error && <p className="form-message" role="alert">{ask.error.message}</p>}
    <div className="lawsuit-cta-row">
      <a className="outline-button" href={TEL_HREF}><Phone />Call {BRAND.phone}</a>
      <a className="outline-button" href={SMS_HREF}><MessageSquareText />Text us</a>
      <Link className="outline-button" to="/portal/intake"><Upload />Upload papers</Link>
    </div>
  </div>;
}

function CaseBlock({ c, office }: { c: Case; office: boolean }) {
  const e = c.estimate;
  const have = (name: string) => c.papers.some((p) => p.name.toLowerCase().includes(name.split(" ")[0].toLowerCase()));
  return <article className="lawsuit-case">
    <header>
      <p className="eyebrow">{c.caseType}{c.debtBuyer ? " · debt buyer" : ""}</p>
      <h2>{c.plaintiff} v. {c.defendant}</h2>
      <p className="case-caption">{c.court || "Court not entered"}{c.caseNumber ? ` · ${c.caseNumber}` : ""}</p>
      {office && c.helpRequestedAt && <p className="lawsuit-lead"><BellRing />Client asked for help on {new Date(c.helpRequestedAt).toLocaleDateString()} — call them.</p>}
    </header>

    <div className="lawsuit-deadline">
      <CalendarClock />
      <div>
        <strong>{e.date ? `Estimated response date: ${formatDate(e.date)}` : "Response date: check the summons"}</strong>
        <p>{e.rule}</p>
        <p className="muted"><TriangleAlert /> {e.note}</p>
        {office && <p className="muted">Staff cite: {e.cite}</p>}
      </div>
    </div>

    <dl className="lawsuit-facts">
      <div><dt>Alleged balance</dt><dd>{c.allegedBalance == null ? "Not entered" : `$${c.allegedBalance.toLocaleString("en-US")}`}</dd></div>
      <div><dt>Original creditor</dt><dd>{c.originalCreditor || "Not entered"}</dd></div>
      <div><dt>Account type</dt><dd>{c.accountType || "Not entered"}</dd></div>
      <div><dt>Charge-off</dt><dd>{formatDate(c.chargeOffDate)}</dd></div>
      <div><dt>Last payment</dt><dd>{formatDate(c.lastPaymentDate)}</dd></div>
      <div><dt>Filed</dt><dd>{formatDate(c.filedOn)}</dd></div>
      <div><dt>Served</dt><dd>{formatDate(c.servedOn)}</dd></div>
    </dl>

    {office && <div className="lawsuit-papers">
      <h3>Papers on file</h3>
      <ul>{PAPERS.map((p) => <li key={p} className={have(p) ? "ok" : "missing"}><FileText />{p}: {have(p) ? "on file" : "not on file — upload it under Documents with this case"}</li>)}</ul>
      {c.papers.length > 0 && <p className="muted">{c.papers.map((p) => p.name).join(" · ")}</p>}
    </div>}

    {office && <FactsForm key={String(c.updatedAt)} c={c} />}

    <h3>{office ? "Client's breakdown video" : "Your breakdown video"}</h3>
    <BreakdownVideo scenes={c.script} fileName={`lawsuit-breakdown-${c.caseNumber || c.id}`.replace(/[^\w-]+/g, "-")} />
    {!office && <GetHelp caseId={c.id} requestedAt={c.helpRequestedAt} />}
    {office && <details className="lawsuit-staff-cites"><summary>Staff cites for the video (verify before relying on them)</summary>
      <ul>{c.script.flatMap((s) => (s.staffCites ?? []).map((cite) => <li key={s.key + cite}><b>{s.heading}:</b> {cite}</li>))}</ul>
    </details>}
  </article>;
}

/** Debt-collection lawsuit: back office (facts form + video) and client portal ("My lawsuit": read-only + video). */
/** A signed-in client with no lawsuit on file yet: the general promotional video. */
function PromoBlock() {
  const q = trpc.lawsuit.promo.useQuery();
  if (!q.data) return null;
  return <article className="lawsuit-case">
    <header><p className="eyebrow">Free for clients</p><h2>Sued by a debt collector? Watch this first.</h2></header>
    <BreakdownVideo scenes={q.data} fileName="reputation-tenability-lawsuit-help" />
    <GetHelp />
  </article>;
}

export default function LawsuitPage({ office = false }: { office?: boolean }) {
  const q = trpc.lawsuit.list.useQuery();
  if (q.isLoading) return <LoadingPanel />;
  const cases = q.data ?? [];
  return <>
    <PageTitle eyebrow={office ? "DEBT-COLLECTION LAWSUIT" : "MY LAWSUIT"}
      title={office ? "Complaint facts, deadline and the client's video." : "Your lawsuit, in plain language."}
      description={office
        ? "Enter the facts from the complaint, summons and proof of service. The client's breakdown video is built from them. Every deadline is an estimate: verify it against the summons and the court's rules."
        : "What the papers say, the deadline to watch and your options. Reputation Tenability is not a law firm and does not give legal advice; talk to a licensed attorney about your case."} />
    {cases.length === 0 && !office
      ? <PromoBlock />
      : cases.length === 0
      ? <EmptyState title={office ? "No court case on this client's file" : "No lawsuit on your file yet"} text={office ? "Add the case under Court cases, or let the AI agent read the complaint, then come back here." : "Upload your summons and complaint in Client intake. Our team will add the case and your breakdown video will appear here."} link={office ? "/office/cases" : "/portal/intake"} linkText={office ? "Court cases" : "Client intake"} />
      : cases.map((c) => <CaseBlock key={c.id} c={c} office={office} />)}
  </>;
}
