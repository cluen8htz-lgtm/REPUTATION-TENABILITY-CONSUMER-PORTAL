/**
 * AuditPage.tsx — Metro 2 credit-report audit (workspace SOP-FCRA-001): transcribe each tradeline per bureau,
 * run the 12-flag matrix and the field-verdict rubric, and draft the § 1681s-2(a)(7) notice demands and bureau letters.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ClipboardCopy, Download, FileDown, Pencil, Plus, Printer, RotateCcw, Save, Trash2, X } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { Notice, Tabs } from "@/components/ModuleKit";
import { ServiceEntryCard } from "@/components/ProofOfService";
import { todayIso } from "@/lib/files";
import { BUREAUS, BUREAU_LABEL, FLAG_TITLES, ROLES, ROLE_LABEL, SPECIAL_NOTE, readyToMail, SPECIAL_NOTE_CITE_CHECK, escalation, type Bureau, type Role, type Tradeline } from "@contracts/metro2";

type Tab = "tradelines" | "dofd" | "findings" | "verdicts" | "letters" | "identifiers" | "checklist";
type NoticeState = { tone: "info" | "success" | "warn"; text: string } | null;

const TEXT_FIELDS: { key: keyof Tradeline; label: string; hint?: string; wide?: boolean }[] = [
  { key: "originalCreditor", label: "K1 Original creditor", hint: "As printed" },
  { key: "accountStatus", label: "F17A Account status", hint: "e.g. Collection, Charge-off, 97" },
  { key: "ecoa", label: "F37 ECOA / responsibility", hint: "1 Individual, 3 Authorized user…" },
  { key: "ccc", label: "F20 Compliance code", hint: "XB, XH…" },
  { key: "specialComment", label: "F19 Special comment / narrative" },
  { key: "reportNumber", label: "Bureau ID (Experian Report ID / Equifax Confirmation # / TU File #)" },
  { key: "furnisherAddress", label: "Furnisher address (Contact Info, as printed)", wide: true },
];
const DATE_FIELDS: { key: keyof Tradeline; label: string }[] = [
  { key: "reportDate", label: "Report date" },
  { key: "dateOpened", label: "F10 Date opened" },
  { key: "dofd", label: "F25 DOFD" },
  { key: "dateClosed", label: "F26 Date closed" },
  { key: "lastPayment", label: "F27 Last payment" },
  { key: "dateReported", label: "F24 Date reported" },
  { key: "balanceSince", label: "Balance unchanged since" },
  { key: "firstReported", label: "First reported" },
  { key: "onRecordUntil", label: "On record until" },
  { key: "disputeDate", label: "Date you disputed it" },
];
const MONEY_FIELDS: { key: keyof Tradeline; label: string }[] = [
  { key: "creditLimit", label: "F11 Credit limit" },
  { key: "highCredit", label: "F12 High credit" },
  { key: "currentBalance", label: "F21 Balance" },
  { key: "pastDue", label: "F22 Past due" },
];

type Form = Record<string, string>;
const blankForm = (): Form => ({ bureau: "experian", role: "original_creditor", furnisher: "", accountRoot: "" });

function toForm(t: Tradeline): Form {
  const f: Form = {};
  for (const [k, v] of Object.entries(t)) if (v !== null && v !== undefined) f[k] = String(v);
  return f;
}

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AuditPage() {
  const utils = trpc.useUtils();
  const data = trpc.audit.load.useQuery();
  const register = trpc.service.register.useQuery();
  const exhibitList = trpc.fcba.listStatements.useQuery();
  const [tab, setTab] = useState<Tab>("tradelines");
  const [notice, setNotice] = useState<NoticeState>(null);
  const [form, setForm] = useState<Form>(blankForm);
  const [mailed, setMailed] = useState(todayIso());
  const done = () => Promise.all([utils.audit.load.invalidate(), utils.service.register.invalidate()]);
  const saveLine = trpc.audit.saveTradeline.useMutation({
    onSuccess: async () => { setNotice({ tone: "success", text: form.id ? "Tradeline updated. The audit re-ran." : "Tradeline added. The audit re-ran." }); setForm({ ...blankForm(), bureau: form.bureau, reportDate: form.reportDate ?? "", reportNumber: form.reportNumber ?? "" }); await done(); },
    onError: (e) => setNotice({ tone: "warn", text: e.message }),
  });
  const removeLine = trpc.audit.removeTradeline.useMutation({ onSuccess: done });
  const leaveOut = trpc.audit.setLeftOut.useMutation({
    onSuccess: async (r, v) => { setNotice({ tone: "success", text: `${v.leftOut ? "Left out of" : "Back in"} every letter (${r.updated} bureau entr${r.updated === 1 ? "y" : "ies"} for this account).` }); await done(); },
    onError: (e) => setNotice({ tone: "warn", text: e.message }),
  });
  const bg = trpc.agent.backgroundStatus.useQuery(undefined, { refetchInterval: (q) => (q.state.data?.running ? 10000 : false) });
  const rereadReports = trpc.agent.rereadCreditReports.useMutation({
    onSuccess: async (r) => {
      setNotice(!r.reports ? { tone: "warn", text: "No credit report read by the agent is on file. Upload the reports, then send them to the AI agent." }
        : { tone: "success", text: `${"alreadyRunning" in r && r.alreadyRunning ? "Already reading" : "The AI agent is reading"} ${r.reports} credit report${r.reports === 1 ? "" : "s"} again for bureau IDs and furnisher addresses (about a minute per report). The letters update on their own.` });
      await bg.refetch();
    },
    onError: (e) => setNotice({ tone: "warn", text: e.message }),
  });
  // While a read runs, refresh the letters; when it ends, refresh once more.
  const wasRunning = useRef(false);
  useEffect(() => {
    const running = !!bg.data?.running;
    if (running || wasRunning.current) void done();
    wasRunning.current = running;
  }, [bg.data, bg.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // Print the whole packet in one go: a hidden frame + print() on a computer; phones can't print a PDF from a
  // frame, so they open it in the PDF viewer (⋮ / Share → Print).
  function printAll() {
    const url = `/api/audit/letters.pdf?t=${Date.now()}`;
    if (window.matchMedia("(pointer: coarse)").matches) { window.open(url, "_blank", "noopener"); return; }
    document.getElementById("print-frame")?.remove();
    const frame = Object.assign(document.createElement("iframe"), { id: "print-frame", src: url, title: "Print all letters" });
    Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
    frame.onload = () => { try { frame.contentWindow?.focus(); frame.contentWindow?.print(); } catch { window.open(url, "_blank", "noopener"); } };
    document.body.appendChild(frame);
  }
  const [certNos, setCertNos] = useState<Record<string, string>>({});
  const [certMsg, setCertMsg] = useState<Record<string, { tone: "success" | "warn"; text: string }>>({});
  const logCert = trpc.audit.logCertified.useMutation({
    onSuccess: async (r, v) => { setCertMsg((m) => ({ ...m, [v.mailLabel]: { tone: r.warning ? "warn" : "success", text: r.warning ?? "Saved: printed on the letter and logged in Proof of service." } })); await done(); },
    onError: (e, v) => setCertMsg((m) => ({ ...m, [v.mailLabel]: { tone: "warn", text: e.message } })),
  });
  const pickReceipt = trpc.audit.useReceipt.useMutation({
    onSuccess: async (r, v) => { setCertMsg((m) => ({ ...m, [v.mailLabel]: { tone: r.warning ? "warn" : "success", text: r.warning ?? "Saved: the number from Proof of service now prints on the letter." } })); await done(); },
    onError: (e, v) => setCertMsg((m) => ({ ...m, [v.mailLabel]: { tone: "warn", text: e.message } })),
  });
  const saveId = trpc.audit.saveIdentity.useMutation({
    onSuccess: async () => { setNotice({ tone: "success", text: "Identifiers saved." }); await done(); },
    onError: (e) => setNotice({ tone: "warn", text: e.message }),
  });

  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); setNotice({ tone: "success", text: `${what} copied.` }); } catch { setNotice({ tone: "warn", text: "Copy was blocked by the browser. Use Download instead." }); }
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const num = (k: string) => (form[k] ? Number(String(form[k]).replace(/[$,\s]/g, "")) : null);
    saveLine.mutate({
      id: form.id ? Number(form.id) : null,
      bureau: form.bureau as Bureau, role: form.role as Role, furnisher: form.furnisher, accountRoot: form.accountRoot,
      ...Object.fromEntries(TEXT_FIELDS.map((f) => [f.key, form[f.key] || null])),
      ...Object.fromEntries(DATE_FIELDS.map((f) => [f.key, form[f.key] || null])),
      ...Object.fromEntries(MONEY_FIELDS.map((f) => [f.key, num(f.key)])),
      paymentHistory: form.paymentHistory || null, excerpt: form.excerpt || null,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (data.isLoading) return <LoadingPanel />;
  if (!data.data) return <EmptyState title="Audit unavailable" text="The audit could not be loaded. Refresh the page to try again." />;
  const a = data.data;
  const label = new Map(a.tradelines.map((t) => [t.id, `${t.furnisher} …${t.accountRoot} (${BUREAU_LABEL[t.bureau]})`]));
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return <>
    <PageTitle eyebrow="METRO 2 AUDIT · SOP-FCRA-001 v2.3" title="Credit report audit" description="Transcribe each tradeline from each bureau's report. The audit first checks every negative account's date of first delinquency against the month the payment grid first shows a late payment (re-aging, § 1681s-2(a)(5)), then runs the cross-bureau flag matrix and the field-by-field rubric, quotes what you entered, and drafts a direct dispute and records demand per furnisher (with the § 1681s-2(a)(7) notice request for original creditors) and one dispute letter per bureau for your review." />
    {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}

    <Tabs<Tab> value={tab} onChange={setTab} tabs={[
      { value: "tradelines", label: "Tradelines", count: a.tradelines.length },
      { value: "dofd", label: "DOFD schedule", count: a.dofd.filter((r) => r.verdict !== "COMPLIANT").length },
      { value: "findings", label: "Defects", count: a.findings.length },
      { value: "verdicts", label: "Field verdicts" },
      { value: "letters", label: "Letters", count: a.letters.length },
      { value: "identifiers", label: "Identifiers" },
      { value: "checklist", label: "Checklist", count: a.qc.filter((x) => !x.ok).length },
    ]} />

    {tab === "tradelines" && <>
      <form className="inset-form" onSubmit={submit}>
        <h2>{form.id ? "Edit tradeline" : "Add a tradeline"}</h2>
        <p className="muted-copy">One entry per account per bureau. Copy values exactly as printed; leave blanks blank. Dates: YYYY-MM-DD or YYYY-MM.</p>
        <div className="field-grid three-columns">
          <label>Bureau<select value={form.bureau} onChange={set("bureau")}>{BUREAUS.map((b) => <option key={b} value={b}>{BUREAU_LABEL[b]}</option>)}</select></label>
          <label>Furnisher<input required maxLength={255} value={form.furnisher ?? ""} onChange={set("furnisher")} placeholder="e.g. LVNV Funding" /></label>
          <label>Account (last digits)<input required maxLength={40} value={form.accountRoot ?? ""} onChange={set("accountRoot")} placeholder="…9363" /></label>
          <label>Furnisher type<select value={form.role} onChange={set("role")}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
          {TEXT_FIELDS.map((f) => <label key={f.key}>{f.label}<input maxLength={255} value={form[f.key] ?? ""} placeholder={f.hint} onChange={set(f.key)} /></label>)}
          {MONEY_FIELDS.map((f) => <label key={f.key}>{f.label}<input inputMode="numeric" value={form[f.key] ?? ""} placeholder="$" onChange={set(f.key)} /></label>)}
          {DATE_FIELDS.map((f) => <label key={f.key}>{f.label}<input maxLength={10} value={form[f.key] ?? ""} placeholder="YYYY-MM-DD" onChange={set(f.key)} /></label>)}
        </div>
        <label className="wide">F18 Payment history (one month per entry)<textarea rows={2} maxLength={4000} value={form.paymentHistory ?? ""} onChange={set("paymentHistory")} placeholder="2023-12:30, 2024-01:60, 2024-02:90, 2024-04:150, 2024-05:CO" /></label>
        <label className="wide">Quoted report wording (exact)<textarea rows={2} maxLength={4000} value={form.excerpt ?? ""} onChange={set("excerpt")} placeholder="Copy the tradeline's text from the report word for word." /></label>
        <div className="form-actions">
          {form.id && <button type="button" className="outline-button" onClick={() => setForm(blankForm())}><X />Cancel edit</button>}
          <button className="gold-button" disabled={saveLine.isPending}>{form.id ? <Save /> : <Plus />}{saveLine.isPending ? "Saving…" : form.id ? "Save changes" : "Add tradeline"}</button>
        </div>
      </form>
      {a.tradelines.length === 0 ? <EmptyState title="No tradelines yet" text="Start with every negative account on each bureau's report." /> :
        <div className="evidence-table-wrap"><table className="evidence-table">
          <thead><tr><th>Bureau</th><th>Account</th><th>Status</th><th>Balance</th><th>DOFD</th><th>Verdicts</th><th></th></tr></thead>
          <tbody>{a.tradelines.map((t) => {
            const v = a.verdicts.find((x) => x.tradelineId === t.id)!;
            const bad = v.fields.filter((f) => f.verdict !== "COMPLIANT");
            return <tr key={t.id}>
              <td>{BUREAU_LABEL[t.bureau]}</td>
              <td>{t.furnisher} …{t.accountRoot}<small className="evidence-statute">{ROLE_LABEL[t.role]}{t.originalCreditor ? ` · from ${t.originalCreditor}` : ""}</small>
                <label className="audit-leave-out"><input type="checkbox" checked={!!t.leftOut} disabled={leaveOut.isPending} onChange={(e) => leaveOut.mutate({ id: t.id, leftOut: e.target.checked })} />Leave out of letters</label>
                {t.leftOut && <small className="audit-left-out">Not in the furnisher letter or any bureau letter.</small>}</td>
              <td>{t.accountStatus ?? "—"}</td>
              <td>{t.currentBalance !== null && t.currentBalance !== undefined ? `$${t.currentBalance.toLocaleString()}` : "—"}</td>
              <td>{t.dofd ?? "—"}</td>
              <td>{bad.length ? <span className="audit-bad">{bad.length} issue{bad.length === 1 ? "" : "s"}</span> : <span className="audit-ok">Compliant</span>}</td>
              <td className="audit-row-actions">
                <button type="button" className="icon-button" aria-label="Edit tradeline" onClick={() => { setForm(toForm(t)); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil /></button>
                <button type="button" className="icon-button danger" aria-label="Delete tradeline" onClick={() => { if (confirm("Delete this tradeline?")) removeLine.mutate({ id: t.id }); }}><Trash2 /></button>
              </td>
            </tr>;
          })}</tbody>
        </table></div>}
    </>}

    {tab === "dofd" && <>
      <p className="muted-copy">Pass 0: the date of first delinquency must be the month the customer was first late (15 U.S.C. § 1681s-2(a)(5)). Each negative account's reported DOFD is compared with the first late month in its payment grid, across bureaus and from the original creditor to the buyer. The schedule is attached to every letter.</p>
      {a.dofd.length === 0 ? <EmptyState title="No negative accounts yet" text="Add tradelines with their payment-history grid and date of first delinquency." /> :
        <div className="evidence-table-wrap"><table className="evidence-table">
          <thead><tr><th>Item</th><th>Bureau</th><th>First late</th><th>Reported DOFD</th><th>Variance</th><th>Purge vs. on record until</th><th>Verdict</th></tr></thead>
          <tbody>{a.dofd.map((r) => <tr key={r.tradelineId}>
            <td>{r.item}{r.reasons.map((x, i) => <small key={i} className="evidence-statute">{x.text}</small>)}</td><td>{BUREAU_LABEL[r.bureau]}</td>
            <td>{r.firstLate ?? "—"}</td><td>{r.reportedDofd ?? "—"}</td><td>{r.varianceMonths === null ? "—" : `${r.varianceMonths > 0 ? "+" : ""}${r.varianceMonths} mo`}</td>
            <td>{r.lawfulPurge ?? "—"} vs. {r.retention ?? "—"}</td>
            <td><span className={`audit-verdict ${r.verdict === "COMPLIANT" ? "compliant" : r.verdict === "REQUIRES PROOF" ? "missing" : r.verdict === "IMPOSSIBLE" ? "impossible" : "defect"}`}>{r.verdict}</span></td>
          </tr>)}</tbody>
        </table></div>}
      <div className="form-actions">
        <button type="button" className="outline-button" onClick={() => copy(a.dofdText, "DOFD schedule")}><ClipboardCopy />Copy schedule</button>
        <button type="button" className="outline-button" onClick={() => save("DOFD_Schedule.txt", a.dofdText)}><Download />Download .txt</button>
      </div>
    </>}

    {tab === "findings" && <>
      {a.findings.length === 0 ? <EmptyState title="No defects found yet" text="Add tradelines from at least two bureaus so the cross-bureau flags can run." /> :
        <div className="evidence-table-wrap"><table className="evidence-table">
          <thead><tr><th>Flag</th><th>Item</th><th>Bureau(s)</th><th>Field(s)</th><th>Defect (quoted)</th><th>Authority</th><th>Verdict</th></tr></thead>
          <tbody>{a.findings.map((f, i) => <tr key={i}>
            <td title={FLAG_TITLES[f.flag]}>#{f.flag}</td><td>{f.item}</td><td>{f.bureaus.map((b) => BUREAU_LABEL[b]).join(", ")}</td>
            <td>{f.fields}</td><td>{f.defect}</td><td>{f.cite}</td><td><span className={`audit-verdict ${f.verdict.toLowerCase()}`}>{f.verdict}</span></td>
          </tr>)}</tbody>
        </table></div>}
      <div className="form-actions">
        <button type="button" className="outline-button" onClick={() => copy(a.defectTable, "Defect table")}><ClipboardCopy />Copy table</button>
        <button type="button" className="outline-button" onClick={() => save("Metro2_Defect_Table.txt", a.defectTable)}><Download />Download .txt</button>
      </div>
    </>}

    {tab === "verdicts" && (a.verdicts.length === 0 ? <EmptyState title="No tradelines yet" text="Add a tradeline to see its field-by-field verdicts." /> :
      <div className="audit-verdicts">{a.verdicts.map((v) => <section key={v.tradelineId} className="inset-form">
        <h2>{label.get(v.tradelineId)}{v.negative ? "" : " · not negative"}</h2>
        <ul>{v.fields.map((f) => <li key={f.field}><span className={`audit-verdict ${f.verdict.toLowerCase()}`}>{f.verdict}</span><strong>{f.field}</strong> {f.note}{f.cite ? <small className="evidence-statute">{f.cite}</small> : null}</li>)}</ul>
      </section>)}</div>)}

    {tab === "letters" && <>
      <section className="inset-form">
        <h2>Mailing and escalation</h2>
        <p className="muted-copy">Mail every letter the same day by certified mail, then log each one in Billing error → Proof of service. Escalation dates from the mail date:</p>
        <label>Date mailed<input type="date" value={mailed} onChange={(e) => setMailed(e.target.value)} /></label>
        <ul className="audit-escalation">{escalation(mailed || todayIso()).map((s) => <li key={s.day}><strong>Day {s.day} · {s.date}</strong> {s.action}</li>)}</ul>
      </section>
      {a.letters.length > 0 && <section className="inset-form">
        <h2>Print-ready PDF</h2>
        <p className="muted-copy">All {a.letters.length} letters in one PDF, each starting on a new page and numbered on its own (“Page 1 of 3”, with the creditor or bureau beside it), then the DOFD schedule as the last exhibit. Print all prints the whole packet at once; on a phone it opens the PDF, then use ⋮ / Share → Print.</p>
        <div className="form-actions">
          <button type="button" className="gold-button" onClick={printAll}><Printer />Print all letters</button>
          <a className="outline-button" href="/api/audit/letters.pdf" target="_blank" rel="noopener"><FileDown />Open all letters (PDF)</a>
          <a className="outline-button" href="/api/audit/letters.pdf?download=1"><Download />Download all (PDF)</a>
        </div>
      </section>}
      <section className="inset-form">
        <h2>Staff check before mailing (not printed in the letters)</h2>
        {bg.data?.running && <p className="form-message" role="status">The AI agent is reading the credit reports now. The letters below refresh as it goes.</p>}
        {!bg.data?.running && bg.data?.stop && <p className="form-message" role="alert">The last read stopped: {bg.data.stop}</p>}
        {a.letters.some((l) => !readyToMail(l.text)) && <div className="form-actions"><button type="button" className="gold-button" disabled={rereadReports.isPending || !!bg.data?.running} onClick={() => rereadReports.mutate()}><RotateCcw />{rereadReports.isPending ? "Starting…" : bg.data?.running ? "Reading the credit reports…" : "Fill missing addresses: read the credit reports again"}</button></div>}
        <p className="muted-copy">Under SOP-FCRA-001 § 5C the letters carry no SSN, no disclaimer footer and no bracketed instructions. Names and addresses print as three lines (NAME / NUMBER STREET NAME / CITY STATE ZIP, § 5C.5). A remaining [REQUIRES PROOF …] marker means the report did not give that value (bureau ID or furnisher address): the letter is not ready to mail until it is added to the tradeline.</p>
        {a.letters.some((l) => l.text.includes(SPECIAL_NOTE[0])) && <p className="muted-copy">{SPECIAL_NOTE_CITE_CHECK}</p>}
      </section>
      {a.letters.length === 0 ? <EmptyState title="No letters yet" text="Letters are drafted for every negative tradeline you add." /> :
        a.letters.map((l, i) => <section key={l.title} className="inset-form evidence-list">
          <h2>{l.title}</h2>
          {readyToMail(l.text) ? <p className="form-message" role="status">Ready to mail: names and addresses are complete.</p> : <p className="form-message" role="alert">Not ready to mail: a [REQUIRES PROOF …] item is missing (usually the furnisher address or bureau ID). Use “Fill missing addresses” above, or type it into the tradeline, before mailing.</p>}
          <p className="muted-copy">{l.kind === "notice_demand" ? "One per furnisher per negative tradeline (Blocks 1–4)." : "One per bureau."} Have it reviewed before mailing.</p>
          <pre className="evidence-pre">{l.text}</pre>
          <form className="certified-form" onSubmit={(e) => { e.preventDefault(); const n = certNos[l.mailLabel] ?? ""; if (n.trim()) logCert.mutate({ mailLabel: l.mailLabel, trackingNumber: n, mailedDate: mailed || undefined }); }}>
            <label>Certified Mail No.{l.certified ? ` (now ${l.certified})` : ""}{a.certifiedFrom?.[l.mailLabel] ? ` · from Proof of service: ${a.certifiedFrom[l.mailLabel]}` : ""}<input inputMode="numeric" autoComplete="off" maxLength={40} placeholder="9589 0710 5270 …" value={certNos[l.mailLabel] ?? ""} onChange={(e) => setCertNos((m) => ({ ...m, [l.mailLabel]: e.target.value }))} /></label>
            <button type="submit" className="outline-button" disabled={logCert.isPending || !(certNos[l.mailLabel] ?? "").trim()}><Save />{l.certified ? "Change number" : "Save number"}</button>
            {certMsg[l.mailLabel] && <p className="form-message" role={certMsg[l.mailLabel].tone === "warn" ? "alert" : "status"}>{certMsg[l.mailLabel].text}</p>}
          </form>
          {!l.certified && (a.receipts?.length ?? 0) > 0 && (() => {
            const fit = new Set(a.receiptFits?.[l.mailLabel] ?? []);
            const pick = (r: (typeof a.receipts)[number]) => <li key={r.id}>
              <span><strong>{r.trackingNumber.replace(/(\d{4})(?=\d)/g, "$1 ")}</strong> · {r.addressee || r.letter}</span>
              <button type="button" className="outline-button" disabled={pickReceipt.isPending} onClick={() => pickReceipt.mutate({ mailLabel: l.mailLabel, entryId: r.id })}>Use this number</button>
            </li>;
            const likely = a.receipts.filter((r) => fit.has(r.id)), other = a.receipts.filter((r) => !fit.has(r.id));
            return <div className="certified-picks">
              {likely.length > 0 && <><p className="muted-copy">Certified numbers already in Proof of service (read from your uploaded receipts) that look addressed to {l.to}:</p><ul>{likely.map(pick)}</ul></>}
              {other.length > 0 && <details open={likely.length === 0}><summary>{likely.length ? "Other numbers in Proof of service" : "Numbers in Proof of service not used by a letter yet"} ({other.length})</summary><ul>{other.map(pick)}</ul></details>}
            </div>;
          })()}
          <div className="form-actions">
            <button type="button" className="outline-button" onClick={() => copy(l.text, "Letter")}><ClipboardCopy />Copy</button>
            <a className="outline-button" href={`/api/audit/letters/${i + 1}.pdf`} target="_blank" rel="noopener"><Printer />Open PDF</a>
            <a className="outline-button" href={`/api/audit/letters/${i + 1}.pdf?download=1`}><FileDown />Download PDF</a>
            <button type="button" className="outline-button" onClick={() => save(`${todayIso()}_${l.to.replace(/\W+/g, "-")}_${l.kind}.txt`, l.text)}><Download />Download .txt</button>
          </div>
          {(() => {
            const entry = register.data?.entries.find((e) => e.letter === l.mailLabel || (e.letter === a.certifiedFrom?.[l.mailLabel] && e.trackingNumber === l.certified));
            return entry
              ? <div className="audit-tracking"><h3>Tracking and delivery evidence</h3><ServiceEntryCard entry={entry} exhibits={exhibitList.data ?? []} onNotice={setNotice} /></div>
              : <p className="muted-copy">Save the certified number above to track this letter and file its delivery confirmation and green card as evidence.</p>;
          })()}
        </section>)}
    </>}

    {tab === "identifiers" && <div className="audit-ids">{(["consumer", ...BUREAUS] as const).map((b) => {
      const cur = a.identities.find((i) => i.bureau === b);
      return <form key={b} className="inset-form" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        saveId.mutate({ bureau: b, names: String(f.get("names") ?? ""), ssnLast4: String(f.get("ssnLast4") ?? ""), dob: String(f.get("dob") ?? "") || null, addresses: String(f.get("addresses") ?? "") });
      }}>
        <h2>{b === "consumer" ? "Your true identifiers" : `What ${BUREAU_LABEL[b]} reports`}</h2>
        <label>Names (one per line){<textarea name="names" rows={2} defaultValue={cur?.names ?? ""} />}</label>
        <div className="field-grid three-columns">
          <label>SSN last 4<input name="ssnLast4" inputMode="numeric" maxLength={4} defaultValue={cur?.ssnLast4 ?? ""} /></label>
          <label>Date of birth<input name="dob" maxLength={10} placeholder="YYYY-MM-DD" defaultValue={cur?.dob ?? ""} /></label>
        </div>
        <label>{b === "consumer" ? "Mailing address (first line is used on letters)" : "Addresses (one per line)"}<textarea name="addresses" rows={2} defaultValue={cur?.addresses ?? ""} /></label>
        <div className="form-actions"><button className="outline-button" disabled={saveId.isPending}><Save />Save</button></div>
      </form>;
    })}</div>}

    {tab === "checklist" && <section className="inset-form">
      <h2>Quality control before mailing</h2>
      <ul className="audit-qc">{a.qc.map((x) => <li key={x.check} className={x.ok ? "ok" : "todo"}><strong>{x.ok ? "✓" : "•"} {x.check}</strong> {x.detail}</li>)}</ul>
    </section>}

    <p className="muted-copy">The audit applies fixed rules to what you transcribe; it does not read your report for you and can't confirm facts you haven't entered. Legal citations should be checked before filing. Educational litigation-support material, not legal advice. Reputation Tenability is not a law firm.</p>
  </>;
}
