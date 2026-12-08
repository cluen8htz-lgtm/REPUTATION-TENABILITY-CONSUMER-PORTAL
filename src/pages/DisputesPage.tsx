/**
 * DisputesPage.tsx — Dispute Center (workspace Stage 03): bureau-first dispute packets, the furnisher direct dispute
 * and escalation by playbook, 30-day clocks, the approval gate before mailing, and violation rows.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { CheckCircle2, ClipboardCopy, Download, Lock, Pencil, Plus, Save, Trash2, TriangleAlert, X } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { DeadlineChip, Notice } from "@/components/ModuleKit";
import type { RouterOutputs } from "@/providers/trpc";

type Data = RouterOutputs["disputes"]["load"];
type DisputeView = Data["disputes"][number];
type RoundView = DisputeView["rounds"][number];
type NoticeState = { tone: "info" | "success" | "warn"; text: string } | null;
type Item = { field: string; reported: string; correct: string; why: string };
type Form = {
  id: number | null; furnisher: string; furnisherAddress: string; accountLast4: string; playbook: string; items: Item[];
  reportPulledDate: string; dofd: string; reportedBalance: string; form1099: string; form1099Date: string; form1099Amount: string; exhibitIds: number[];
};

const blankItem = (): Item => ({ field: "Payment History Profile (18)", reported: "", correct: "", why: "" });
const blank = (): Form => ({ id: null, furnisher: "", furnisherAddress: "", accountLast4: "", playbook: "late_payments", items: [blankItem()], reportPulledDate: "", dofd: "", reportedBalance: "", form1099: "", form1099Date: "", form1099Amount: "", exhibitIds: [] });
const toForm = (d: DisputeView): Form => ({
  id: d.id, furnisher: d.furnisher, furnisherAddress: d.furnisherAddress ?? "", accountLast4: d.accountLast4, playbook: d.playbook, items: d.items.length ? d.items : [blankItem()],
  reportPulledDate: d.reportPulledDate ?? "", dofd: d.dofd ?? "", reportedBalance: d.reportedBalance?.toString() ?? "", form1099: d.form1099 ?? "",
  form1099Date: d.form1099Date ?? "", form1099Amount: d.form1099Amount?.toString() ?? "", exhibitIds: d.exhibitIds,
});
const dollars = (s: string) => (s.trim() ? Math.round(Number(s.replace(/[$,\s]/g, ""))) : null);

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DisputesPage() {
  const utils = trpc.useUtils();
  const data = trpc.disputes.load.useQuery();
  const [notice, setNotice] = useState<NoticeState>(null);
  const [form, setForm] = useState<Form | null>(null);
  const refresh = () => Promise.all([utils.disputes.load.invalidate(), utils.fcba.violationLog.invalidate()]);
  const fail = (e: { message: string }) => setNotice({ tone: "warn", text: e.message });
  const save = trpc.disputes.save.useMutation({ onSuccess: async (_r, v) => { setNotice({ tone: "success", text: v.id ? "Dispute updated. Letters redrafted." : "Dispute created with one packet per bureau. Review each packet before mailing." }); setForm(null); await refresh(); }, onError: fail });
  const remove = trpc.disputes.remove.useMutation({ onSuccess: refresh, onError: fail });
  const addRound = trpc.disputes.addRound.useMutation({ onSuccess: refresh, onError: fail });
  const accept = trpc.disputes.acceptViolation.useMutation({ onSuccess: async (r) => { setNotice({ tone: "success", text: `Added to the violation log. Deadline to sue: ${r.solDeadline ?? "enter it yourself"} (${r.solRule}).` }); await refresh(); }, onError: fail });

  if (data.isLoading) return <LoadingPanel />;
  if (!data.data) return <div className="error-panel">The Dispute Center could not be loaded. Refresh the page.</div>;
  const d = data.data;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    save.mutate({
      id: form.id, furnisher: form.furnisher, furnisherAddress: form.furnisherAddress || null, accountLast4: form.accountLast4, playbook: form.playbook as never,
      items: form.items.filter((i) => i.reported || i.correct || i.why), reportPulledDate: form.reportPulledDate || null, dofd: form.dofd || null,
      reportedBalance: dollars(form.reportedBalance), form1099: (form.form1099 || null) as never, form1099Date: form.form1099Date || null, form1099Amount: dollars(form.form1099Amount), exhibitIds: form.exhibitIds,
    });
  }

  return <>
    <PageTitle eyebrow="DISPUTE CENTER · STAGE 03" title="Dispute Center" description="Bureau first, always: a dated report pull, a specific dispute to each of Experian, Equifax and TransUnion, and their results. Only then the furnisher, by playbook. Every letter is approved before it is mailed, tracked by certified mail, and every failure becomes its own violation row." />
    {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
    {d.consumerMissing && <p className="workspace-gap"><TriangleAlert />Your name and address aren't on file for the letters yet. Add them in <Link to="/portal/audit">Credit report audit → Identifiers</Link> (the "You" card).</p>}

    {form ? <form className="inset-form" onSubmit={submit}>
      <h2>{form.id ? "Edit dispute" : "New dispute"}</h2>
      <p className="muted-copy">One dispute per account. Be specific (Doctrine 2): for each item, the exact field, what is reported, what is correct, and why. Never just "this is inaccurate".</p>
      <div className="field-grid three-columns">
        <label>Furnisher<input required maxLength={255} value={form.furnisher} placeholder="e.g. LVNV Funding" onChange={(e) => setForm({ ...form, furnisher: e.target.value })} /></label>
        <label>Account (last digits)<input required maxLength={40} value={form.accountLast4} onChange={(e) => setForm({ ...form, accountLast4: e.target.value })} /></label>
        <label>Playbook<select value={form.playbook} onChange={(e) => setForm({ ...form, playbook: e.target.value })}>{d.playbooks.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
        <label>Date of the report pull<input type="date" value={form.reportPulledDate} onChange={(e) => setForm({ ...form, reportPulledDate: e.target.value })} /></label>
        <label>DOFD as reported<input type="date" value={form.dofd} onChange={(e) => setForm({ ...form, dofd: e.target.value })} /></label>
        <label>Balance reported ($)<input inputMode="numeric" value={form.reportedBalance} onChange={(e) => setForm({ ...form, reportedBalance: e.target.value })} /></label>
        {(form.playbook === "charge_off" || form.playbook === "foreclosure") && <>
          <label>1099 received<select value={form.form1099} onChange={(e) => setForm({ ...form, form1099: e.target.value })}><option value="">Not asked yet</option><option value="none">Asked; none received</option><option value="1099-C">1099-C</option><option value="1099-A">1099-A</option></select></label>
          <label>1099 date<input type="date" value={form.form1099Date} onChange={(e) => setForm({ ...form, form1099Date: e.target.value })} /></label>
          <label>1099 amount ($)<input inputMode="numeric" value={form.form1099Amount} onChange={(e) => setForm({ ...form, form1099Amount: e.target.value })} /></label>
        </>}
      </div>
      <label className="wide">Furnisher's dispute address (for the direct dispute)<textarea rows={2} maxLength={1000} value={form.furnisherAddress} onChange={(e) => setForm({ ...form, furnisherAddress: e.target.value })} /></label>
      <h3>Disputed items</h3>
      {form.items.map((it, i) => <div key={i} className="dispute-item">
        <div className="field-grid three-columns">
          <label>Field<select value={it.field} onChange={(e) => setForm({ ...form, items: form.items.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)) })}>{d.fields.map((f) => <option key={f}>{f}</option>)}</select></label>
          <label>As reported<input maxLength={500} value={it.reported} placeholder="e.g. 30 days late, Mar 2024" onChange={(e) => setForm({ ...form, items: form.items.map((x, j) => (j === i ? { ...x, reported: e.target.value } : x)) })} /></label>
          <label>Correct value<input maxLength={500} value={it.correct} placeholder="e.g. Paid on time" onChange={(e) => setForm({ ...form, items: form.items.map((x, j) => (j === i ? { ...x, correct: e.target.value } : x)) })} /></label>
        </div>
        <label className="wide">Why it is inaccurate (cite your proof)<textarea rows={2} maxLength={2000} value={it.why} onChange={(e) => setForm({ ...form, items: form.items.map((x, j) => (j === i ? { ...x, why: e.target.value } : x)) })} /></label>
        {form.items.length > 1 && <button type="button" className="outline-button" onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== i) })}><Trash2 />Remove item</button>}
      </div>)}
      <div className="form-actions"><button type="button" className="outline-button" onClick={() => setForm({ ...form, items: [...form.items, blankItem()] })}><Plus />Add an item</button></div>
      {d.exhibits.length > 0 && <fieldset className="intake-multi"><legend>Enclosures (exhibits to list on every letter)</legend>{d.exhibits.filter((x) => !x.parentId).map((x) => <label key={x.id} className="intake-check">
        <input type="checkbox" checked={form.exhibitIds.includes(x.id)} onChange={(e) => setForm({ ...form, exhibitIds: e.target.checked ? [...form.exhibitIds, x.id] : form.exhibitIds.filter((y) => y !== x.id) })} />{x.exhibitLabel} · {x.fileName}</label>)}</fieldset>}
      <div className="form-actions">
        <button className="gold-button" disabled={save.isPending}><Save />{save.isPending ? "Saving…" : form.id ? "Save dispute" : "Create dispute"}</button>
        <button type="button" className="outline-button" onClick={() => setForm(null)}><X />Cancel</button>
      </div>
    </form> : <div className="form-actions"><button type="button" className="gold-button" onClick={() => setForm(blank())}><Plus />New dispute</button></div>}

    {d.disputes.length === 0 ? <EmptyState title="No disputes yet" text="Start with the account you're disputing. Each dispute begins with one packet per bureau." /> :
      <div className="pos-list">{d.disputes.map((x) => <DisputeCard key={x.id} d={x} data={d} onEdit={() => { setForm(toForm(x)); window.scrollTo({ top: 0, behavior: "smooth" }); }}
        onRemove={() => { if (confirm(`Delete the dispute with ${x.furnisher}? Its letters are deleted too; logged violations and certified letters stay.`)) remove.mutate({ id: x.id }); }}
        onAddRound={(kind) => addRound.mutate({ disputeId: x.id, kind })} onAccept={(key) => accept.mutate({ disputeId: x.id, key })} onNotice={setNotice} refresh={refresh} />)}</div>}
    <p className="muted-copy">{d.footer} Clocks are estimates that start on delivery.</p>
  </>;
}

function DisputeCard({ d, data, onEdit, onRemove, onAddRound, onAccept, onNotice, refresh }: {
  d: DisputeView; data: Data; onEdit: () => void; onRemove: () => void; onAddRound: (k: "furnisher_direct" | "escalation") => void; onAccept: (key: string) => void;
  onNotice: (n: NoticeState) => void; refresh: () => Promise<unknown>;
}) {
  const hasDirect = d.rounds.some((r) => r.kind === "furnisher_direct");
  const directMailed = d.rounds.some((r) => r.kind === "furnisher_direct" && r.mailedDate);
  return <article className="pos-card">
    <header>
      <div>
        <h3>{d.furnisher} …{d.accountLast4}</h3>
        <p className="muted-copy">{d.playbookLabel} · {d.items.length} disputed item(s){d.reportPulledDate ? ` · report pulled ${d.reportPulledDate}` : ""}</p>
      </div>
      <span className="pos-status">{d.gate.open ? "BUREAU CYCLE COMPLETE" : "BUREAU ROUND"}</span>
    </header>
    <p className="dispute-next"><strong>Next:</strong> {d.next}</p>
    {d.vague.map((v) => <p key={v} className="workspace-gap"><TriangleAlert />{v}</p>)}
    {d.notes1099.map((n) => <p key={n} className="muted-copy">{n}</p>)}
    <div className="dispute-rounds">{d.rounds.map((r) => <RoundRow key={r.id} r={r} d={d} data={data} onNotice={onNotice} refresh={refresh} />)}</div>
    <div className="pos-actions">
      {!hasDirect && <button type="button" className={d.gate.open ? "gold-button" : "outline-button"} disabled={!d.gate.open} title={d.gate.open ? "" : d.gate.missing.join(" ")} onClick={() => onAddRound("furnisher_direct")}>{d.gate.open ? <Plus /> : <Lock />}Furnisher direct dispute</button>}
      {hasDirect && <button type="button" className="outline-button" disabled={!directMailed} onClick={() => onAddRound("escalation")}><Plus />Escalation letter</button>}
      <button type="button" className="outline-button" onClick={onEdit}><Pencil />Edit dispute</button>
      <button type="button" className="icon-button danger" aria-label="Delete dispute" onClick={onRemove}><Trash2 /></button>
    </div>
    {!d.gate.open && !hasDirect && <p className="muted-copy">Furnisher letters unlock after the bureau cycle (Doctrine 1): {d.gate.missing.join(" ")}</p>}
    {d.suggestions.length > 0 && <section className="dispute-violations">
      <h4>Suggested violation rows (Doctrine 3: one row each)</h4>
      <ul className="audit-qc">{d.suggestions.map((s) => <li key={s.key} className="todo"><strong>{s.statute}</strong> · {s.defendant} · {s.date}<br />{s.basis}<br />
        <button type="button" className="outline-button" onClick={() => onAccept(s.key)}><Plus />Add to violation log</button></li>)}</ul>
    </section>}
    <CfpbDrafts d={d} onNotice={onNotice} />
    {d.accepted.length > 0 && <p className="muted-copy">Logged: {d.accepted.map((s) => `${s.statute} (${s.defendant})`).join("; ")}. See <Link to="/portal/billing-error">Billing error → Violation log</Link>.</p>}
  </article>;
}

/** Drafts to paste into the CFPB's online complaint form; they appear once a letter fails (verified, ignored, or rejected). */
function CfpbDrafts({ d, onNotice }: { d: DisputeView; onNotice: (n: NoticeState) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!d.cfpb.length) return null;
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); onNotice({ tone: "success", text: "Complaint copied. Paste it into the CFPB form." }); } catch { onNotice({ tone: "warn", text: "Copy was blocked by the browser. Use Download instead." }); }
  };
  return <section className="dispute-violations">
    <h4>CFPB complaint drafts</h4>
    <p className="muted-copy">File at consumerfinance.gov/complaint. Fill every [BRACKET] and clear the [VERIFY] and [CITE-CHECK] lines before filing.</p>
    {d.cfpb.map((c) => <div key={c.company} className="dispute-round">
      <div className="pos-actions">
        <strong>{c.company}</strong>
        <button type="button" className="outline-button" onClick={() => setOpen(open === c.company ? null : c.company)}>{open === c.company ? "Hide complaint" : "Review complaint"}</button>
      </div>
      {open === c.company && <>
        <pre className="evidence-pre">{c.text}</pre>
        <div className="form-actions">
          <button type="button" className="outline-button" onClick={() => copy(c.text)}><ClipboardCopy />Copy</button>
          <button type="button" className="outline-button" onClick={() => download(`CFPB_complaint_${c.company.replace(/[^\w]+/g, "_")}_${d.accountLast4}.txt`, c.text)}><Download />Download .txt</button>
        </div>
      </>}
    </div>)}
  </section>;
}

function RoundRow({ r, d, data, onNotice, refresh }: { r: RoundView; d: DisputeView; data: Data; onNotice: (n: NoticeState) => void; refresh: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const update = trpc.disputes.updateRound.useMutation({ onSuccess: refresh, onError: (e) => onNotice({ tone: "warn", text: e.message }) });
  const removeRound = trpc.disputes.removeRound.useMutation({ onSuccess: refresh });
  const set = (patch: Omit<Parameters<typeof update.mutate>[0], "id">) => update.mutate({ id: r.id, ...patch });
  const linked = r.serviceEntryId ? data.service.find((s) => s.id === r.serviceEntryId) : null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(r.letter); onNotice({ tone: "success", text: "Letter copied." }); } catch { onNotice({ tone: "warn", text: "Copy was blocked by the browser. Use Download instead." }); }
  };
  return <div className={`dispute-round ${r.overdue ? "overdue" : ""}`}>
    <div className="dispute-round-head">
      <strong>{r.label}</strong>
      <span className="muted-copy">{r.approved ? "Approved" : "Not approved"}{r.mailedDate ? ` · mailed ${r.mailedDate}` : ""}{r.deliveredDate ? ` · delivered ${r.deliveredDate}` : ""} · {r.resultLabel}</span>
      {r.clock.deadline ? <DeadlineChip label="Response due" date={r.clock.deadline} met={r.result !== "pending"} /> : null}
    </div>
    {r.clock.deadline && <small className="evidence-statute">{r.clock.basis}</small>}
    <div className="pos-actions">
      <button type="button" className="outline-button" onClick={() => setOpen(!open)}>{open ? "Hide letter" : "Review letter"}</button>
      {!r.mailedDate && <button type="button" className={r.approved ? "outline-button" : "gold-button"} onClick={() => set({ approved: !r.approved })}><CheckCircle2 />{r.approved ? "Unapprove" : "Approve packet"}</button>}
      {r.approved && <label>Certified letter<select value={r.serviceEntryId ?? ""} onChange={(e) => set({ serviceEntryId: e.target.value ? Number(e.target.value) : null })}>
        <option value="">Not linked</option>{data.service.map((s) => <option key={s.id} value={s.id}>{s.letter} · …{s.trackingNumber.slice(-6)}</option>)}</select></label>}
      {r.approved && !linked && <label>Mailed<input type="date" value={r.mailedDate ?? ""} onChange={(e) => set({ mailedDate: e.target.value || null })} /></label>}
      {r.approved && !linked && r.mailedDate && <label>Delivered<input type="date" value={r.deliveredDate ?? ""} onChange={(e) => set({ deliveredDate: e.target.value || null })} /></label>}
      {r.mailedDate && <label>Result<select value={r.result} onChange={(e) => set({ result: e.target.value as never })}>{data.results.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></label>}
      {r.mailedDate && r.result !== "pending" && <label>Result date<input type="date" value={r.resultDate ?? ""} onChange={(e) => set({ resultDate: e.target.value || null })} /></label>}
      {r.kind === "bureau" && r.mailedDate && <label className="intake-check"><input type="checkbox" checked={r.extended} onChange={(e) => set({ extended: e.target.checked })} />Extended 15 days (I sent new information)</label>}
      {r.kind !== "bureau" && r.result === "verified" && <>
        <label className="intake-check"><input type="checkbox" checked={r.noticesProduced} onChange={(e) => set({ noticesProduced: e.target.checked })} />They produced the (a)(7) notices</label>
        <label className="intake-check"><input type="checkbox" checked={r.docsProduced} onChange={(e) => set({ docsProduced: e.target.checked })} />They produced the records demanded</label>
      </>}
      {r.kind !== "bureau" && !r.mailedDate && <button type="button" className="icon-button danger" aria-label="Remove letter" onClick={() => removeRound.mutate({ id: r.id })}><Trash2 /></button>}
    </div>
    {r.approved && !linked && !r.mailedDate && <p className="muted-copy">Mail it certified and log it in <Link to="/portal/billing-error">Billing error → Proof of service</Link>, then link it here so the dates and certified number fill in.</p>}
    {open && <>
      <pre className="evidence-pre">{r.letter}</pre>
      <div className="form-actions">
        <button type="button" className="outline-button" onClick={copy}><ClipboardCopy />Copy</button>
        <button type="button" className="outline-button" onClick={() => download(`${r.label.replace(/[^\w]+/g, "_")}_${d.furnisher.replace(/[^\w]+/g, "_")}.txt`, r.letter)}><Download />Download .txt</button>
      </div>
    </>}
  </div>;
}
