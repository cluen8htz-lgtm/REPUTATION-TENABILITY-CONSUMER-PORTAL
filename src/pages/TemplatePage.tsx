/**
 * TemplatePage.tsx — Template revision engine (workspace Stage 08): paste a template, the six locks (fact, doctrine,
 * statute, specificity, exhibit, clock) revise it from the case file, each change is accepted or rejected and logged,
 * and the approved revision goes to the Output contract. Rule-based; no AI.
 */
import { useState } from "react";
import { Link } from "react-router";
import { Check, ClipboardCopy, CopyPlus, Download, Pencil, Send, ShieldCheck, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { Notice, Tabs } from "@/components/ModuleKit";
import type { RouterOutputs } from "@/providers/trpc";

type Data = RouterOutputs["templates"]["load"];
type Rev = Data["revisions"][number];
type NoticeState = { tone: "info" | "success" | "warn"; text: string } | null;
type Tab = "list" | "edit";
type Form = {
  id: number | null; title: string; kind: Rev["kind"]; original: string;
  exhibitIds: number[]; priorExhibitIds: number[]; filedAsId: number | null; disputeId: number | null; violationIds: number[]; startDate: string;
};
const blank: Form = { id: null, title: "", kind: "bureau_dispute", original: "", exhibitIds: [], priorExhibitIds: [], filedAsId: null, disputeId: null, violationIds: [], startDate: "" };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const toggle = (list: number[], v: number) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export default function TemplatePage() {
  const utils = trpc.useUtils();
  const data = trpc.templates.load.useQuery();
  const [tab, setTab] = useState<Tab>("list");
  const [form, setForm] = useState<Form>(blank);
  const [notice, setNotice] = useState<NoticeState>(null);
  const refresh = () => Promise.all([utils.templates.load.invalidate(), utils.output.load.invalidate()]);
  const fail = (e: { message: string }) => setNotice({ tone: "warn", text: e.message });
  const save = trpc.templates.save.useMutation({
    onSuccess: async () => { setNotice({ tone: "success", text: "Revised. Review each change below, then approve." }); setForm(blank); setTab("list"); await refresh(); },
    onError: fail,
  });

  if (data.isLoading) return <LoadingPanel />;
  if (!data.data) return <div className="error-panel">Template revision could not be loaded. Refresh the page.</div>;
  const d = data.data;
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setNotice({ tone: "success", text: "Copied." }); } catch { setNotice({ tone: "warn", text: "Copy was blocked by the browser. Use Download instead." }); }
  };
  const edit = (r: Rev) => {
    const s = r.selections;
    setForm({ id: r.id, title: r.title, kind: r.kind, original: r.original, exhibitIds: s.exhibitIds, priorExhibitIds: s.priorExhibitIds, filedAsId: s.filedAsId ?? null,
      disputeId: s.disputeId ?? null, violationIds: s.violationIds, startDate: s.startDate ?? "" });
    setTab("edit");
  };
  const kind = d.kinds.find((k) => k.value === form.kind);

  return <>
    <PageTitle eyebrow="STAGE 08 · TEMPLATE REVISION ENGINE" title="Template revision" description="Paste a letter, answer, complaint, motion or arbitration demand. Six locks revise it from your file: facts, prior-stage evidence, exact statutes, field-by-field specificity, exhibit letters and clocks. You accept or reject every change; nothing re-enters service until you approve it." />
    {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
    {!d.state && <p className="workspace-gap"><TriangleAlert /><span>No forum state set, so the state conversion note stays a [NEED]. Set it in <Link to="/portal/intake">Intake</Link> (FL or CA).</span></p>}
    <Tabs<Tab> value={tab} onChange={(t) => { if (t === "edit" && tab !== "edit") setForm(blank); setTab(t); }} tabs={[
      { value: "list", label: "Revisions", count: d.revisions.length || undefined },
      { value: "edit", label: form.id ? "Edit template" : "New template" },
    ]} />

    {tab === "list" && (d.revisions.length === 0
      ? <EmptyState title="No templates yet" text="Paste a template you already have; the engine revises it from your case file and shows every change for your review." />
      : <div className="pos-list">{d.revisions.map((r) => <RevCard key={r.id} r={r} onEdit={() => edit(r)} onNotice={setNotice} refresh={refresh} copy={copy} />)}</div>)}

    {tab === "edit" && <form className="inset-form" onSubmit={(e) => {
      e.preventDefault();
      save.mutate({ id: form.id, title: form.title, kind: form.kind, original: form.original, selections: {
        exhibitIds: form.exhibitIds, priorExhibitIds: form.priorExhibitIds, filedAsId: form.filedAsId, disputeId: form.disputeId, violationIds: form.violationIds, startDate: form.startDate || null,
      } });
    }}>
      <h2>{form.id ? "Edit template" : "New template"}</h2>
      <div className="field-grid">
        <label>Title<input required maxLength={255} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <label>Type<select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Form["kind"] })}>{d.kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
        <label className="wide">Template text (placeholders like [Name], {"{{Creditor}}"}, ____ or XXXX are filled from your file)
          <textarea required rows={12} maxLength={200000} value={form.original} onChange={(e) => setForm({ ...form, original: e.target.value })} /></label>
        <label>Account (Dispute Center)<select value={form.disputeId ?? ""} onChange={(e) => setForm({ ...form, disputeId: e.target.value ? Number(e.target.value) : null })}>
          <option value="">— none —</option>{d.disputes.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        <label>Mailing / service date (starts the clocks)<input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></label>
        <label className="wide">This document will be filed as<select value={form.filedAsId ?? ""} onChange={(e) => setForm({ ...form, filedAsId: e.target.value ? Number(e.target.value) : null })}>
          <option value="">— not filed yet —</option>{d.exhibits.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
      </div>
      <fieldset className="output-picks"><legend>Prior-stage evidence (Doctrine 9){kind ? ` — the ${kind.prior}` : ""}</legend>
        {d.exhibits.length === 0 ? <p className="muted-copy">No exhibits filed yet.</p> : d.exhibits.map((x) => <label key={x.id} className="check">
          <input type="checkbox" checked={form.priorExhibitIds.includes(x.id)} onChange={() => setForm({ ...form, priorExhibitIds: toggle(form.priorExhibitIds, x.id) })} />{x.label}</label>)}
      </fieldset>
      <fieldset className="output-picks"><legend>Exhibits the template refers to, in order (Exhibit 1 → first picked)</legend>
        {d.exhibits.length === 0 ? <p className="muted-copy">No exhibits filed yet.</p> : d.exhibits.map((x) => <label key={x.id} className="check">
          <input type="checkbox" checked={form.exhibitIds.includes(x.id)} onChange={() => setForm({ ...form, exhibitIds: toggle(form.exhibitIds, x.id) })} />
          {form.exhibitIds.includes(x.id) ? `${form.exhibitIds.indexOf(x.id) + 1}. ` : ""}{x.label}</label>)}
      </fieldset>
      <fieldset className="output-picks"><legend>Violation rows (exact statutes and deadlines come from these)</legend>
        {d.violations.length === 0 ? <p className="muted-copy">No violation rows logged.</p> : d.violations.map((v) => <label key={v.id} className="check">
          <input type="checkbox" checked={form.violationIds.includes(v.id)} onChange={() => setForm({ ...form, violationIds: toggle(form.violationIds, v.id) })} />{v.label}</label>)}
      </fieldset>
      <div className="form-actions">
        <button className="gold-button" disabled={save.isPending}>{save.isPending ? "Revising…" : "Revise"}</button>
        <button type="button" className="outline-button" onClick={() => { setForm(blank); setTab("list"); }}>Cancel</button>
      </div>
    </form>}
    <p className="muted-copy">{d.footer}</p>
  </>;
}

function RevCard({ r, onEdit, onNotice, refresh, copy }: { r: Rev; onEdit: () => void; onNotice: (n: NoticeState) => void; refresh: () => Promise<unknown>; copy: (t: string) => void }) {
  const fail = (e: { message: string }) => onNotice({ tone: "warn", text: e.message });
  const decide = trpc.templates.decide.useMutation({ onSuccess: refresh, onError: fail });
  const approve = trpc.templates.approve.useMutation({ onSuccess: async () => { onNotice({ tone: "success", text: `${r.title} approved and locked. Send it to the Output contract for THE CHIEF's gates.` }); await refresh(); }, onError: fail });
  const send = trpc.templates.sendToOutput.useMutation({ onSuccess: async () => { onNotice({ tone: "success", text: "Sent to the Output contract. Finish its gates there before it ships." }); await refresh(); }, onError: fail });
  const again = trpc.templates.reviseAgain.useMutation({ onSuccess: async () => { onNotice({ tone: "success", text: "New draft revision started." }); await refresh(); }, onError: fail });
  const remove = trpc.templates.remove.useMutation({ onSuccess: refresh, onError: fail });
  const [show, setShow] = useState<"changes" | "text" | "log" | null>(r.approvedAt ? null : "changes");
  const locked = !!r.approvedAt;
  const accepted = r.changes.filter((c) => c.accepted).length;
  return <article className="pos-card">
    <header>
      <div><h3>{r.title}</h3><p className="muted-copy">{r.kindLabel} · {accepted}/{r.changes.length} changes accepted · {r.need.length} still needed</p></div>
      <span className="pos-status">{r.status}</span>
    </header>
    {r.warnings.length > 0 && <ul className="audit-qc output-gates">{r.warnings.map((w) => <li key={w} className="todo"><TriangleAlert /><span>{w}</span></li>)}</ul>}
    <div className="pos-actions">
      <button type="button" className={show === "changes" ? "gold-button" : "outline-button"} onClick={() => setShow(show === "changes" ? null : "changes")}>Changes ({r.changes.length})</button>
      <button type="button" className={show === "text" ? "gold-button" : "outline-button"} onClick={() => setShow(show === "text" ? null : "text")}>Revised text</button>
      <button type="button" className={show === "log" ? "gold-button" : "outline-button"} onClick={() => setShow(show === "log" ? null : "log")}>Review log ({r.log.length})</button>
    </div>
    {show === "changes" && <ol className="template-changes">{r.changes.map((c) => <li key={c.id} className={c.accepted ? "ok" : "off"}>
      <div className="template-change-head"><strong>{c.lockLabel}</strong><span className="muted-copy">{c.note}</span></div>
      <div className="template-diff"><del>{c.before}</del><ins>{c.after}</ins></div>
      {!locked && <button type="button" className="outline-button" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, changeId: c.id, accept: !c.accepted })}>
        {c.accepted ? <><Undo2 />Reject (keep original)</> : <><Check />Accept</>}</button>}
    </li>)}</ol>}
    {show === "text" && <pre className="evidence-pre">{r.text}</pre>}
    {show === "log" && <ul className="template-log">{r.log.slice().reverse().map((l, i) => <li key={i}><span className="muted-copy">{l.at.slice(0, 16).replace("T", " ")}</span> {l.action}</li>)}</ul>}
    <div className="pos-actions">
      <button type="button" className="outline-button" onClick={() => copy(r.text)}><ClipboardCopy />Copy</button>
      <button type="button" className="outline-button" onClick={() => download(`${r.title.replace(/[^\w.-]+/g, "_").slice(0, 80) || "template"}.txt`, r.text)}><Download />Download</button>
      {!locked && <>
        <button type="button" className="outline-button" onClick={onEdit}><Pencil />Edit</button>
        <button type="button" className="gold-button" disabled={approve.isPending} onClick={() => window.confirm(`Approve "${r.title}"? It is locked after approval.`) && approve.mutate({ id: r.id })}><ShieldCheck />Approve revision</button>
        <button type="button" className="icon-button danger" aria-label="Delete template" onClick={() => window.confirm(`Delete "${r.title}"?`) && remove.mutate({ id: r.id })}><Trash2 /></button>
      </>}
      {locked && !r.outputId && <button type="button" className="gold-button" disabled={send.isPending} onClick={() => send.mutate({ id: r.id })}><Send />Send to Output contract</button>}
      {r.outputId && <Link className="outline-button" to="/portal/output"><Send />Open in Output contract</Link>}
      {locked && <button type="button" className="outline-button" disabled={again.isPending} onClick={() => again.mutate({ id: r.id })}><CopyPlus />Revise again</button>}
    </div>
  </article>;
}
