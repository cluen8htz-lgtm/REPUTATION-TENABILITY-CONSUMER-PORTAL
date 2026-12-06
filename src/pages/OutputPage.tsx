/**
 * OutputPage.tsx — Output contract (workspace Section 13): every deliverable ends with the STATUS / EVIDENCE LOG ROW /
 * VIOLATION ROW(S) / EXHIBITS AFFECTED / NEXT STEP + CLOCK / NEED FROM YOU / STATE CONVERSION NOTE block and THE CHIEF's
 * line, and nothing ships until THE CHIEF's quality gates pass. Rule-based; no AI.
 */
import { useState } from "react";
import { Link } from "react-router";
import { CheckCircle2, ClipboardCopy, Download, FileInput, Pencil, Plus, Send, Trash2, TriangleAlert } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { Notice, Tabs } from "@/components/ModuleKit";
import type { RouterOutputs } from "@/providers/trpc";

type Data = RouterOutputs["output"]["load"];
type Doc = Data["deliverables"][number];
type NoticeState = { tone: "info" | "success" | "warn"; text: string } | null;
type Tab = "docs" | "edit" | "import";
type Form = {
  id: number | null; title: string; kind: Doc["kind"]; body: string; exhibitId: number | null; violationIds: number[]; precedentIds: number[];
  nextStep: string; nextDate: string; clockBasis: string; risk: string; truthAttested: boolean;
};
const blank: Form = { id: null, title: "", kind: "letter", body: "", exhibitId: null, violationIds: [], precedentIds: [], nextStep: "", nextDate: "", clockBasis: "", risk: "", truthAttested: false };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fileName = (t: string) => `${t.replace(/[^\w.-]+/g, "_").slice(0, 80) || "document"}.txt`;

export default function OutputPage() {
  const utils = trpc.useUtils();
  const data = trpc.output.load.useQuery();
  const [tab, setTab] = useState<Tab>("docs");
  const [form, setForm] = useState<Form>(blank);
  const [notice, setNotice] = useState<NoticeState>(null);
  const refresh = () => utils.output.load.invalidate();
  const fail = (e: { message: string }) => setNotice({ tone: "warn", text: e.message });
  const save = trpc.output.save.useMutation({
    onSuccess: async () => { setNotice({ tone: "success", text: "Saved. THE CHIEF re-checked it." }); setForm(blank); setTab("docs"); await refresh(); },
    onError: fail,
  });
  const importer = trpc.output.importDispute.useMutation({
    onSuccess: async () => { setNotice({ tone: "success", text: "Letter brought in. Finish its gates below." }); setTab("docs"); await refresh(); },
    onError: fail,
  });

  if (data.isLoading) return <LoadingPanel />;
  if (!data.data) return <div className="error-panel">The Output contract could not be loaded. Refresh the page.</div>;
  const d = data.data;
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setNotice({ tone: "success", text: "Copied." }); } catch { setNotice({ tone: "warn", text: "Copy was blocked by the browser. Use Download instead." }); }
  };
  const edit = (x: Doc) => {
    setForm({ id: x.id, title: x.title, kind: x.kind, body: x.body, exhibitId: x.exhibitId, violationIds: x.violationIds, precedentIds: x.precedentIds,
      nextStep: x.nextStep ?? "", nextDate: x.nextDate ?? "", clockBasis: x.clockBasis ?? "", risk: x.risk ?? "", truthAttested: false });
    setTab("edit");
  };
  const toggle = (list: number[], v: number) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const ready = d.deliverables.filter((x) => x.ready && !x.shippedAt).length;
  const open = d.deliverables.filter((x) => !x.shippedAt).length;

  return <>
    <PageTitle eyebrow="SECTION 13 · THE CHIEF" title="Output contract" description="Every letter, notice, filing and affidavit ends with the same block: status, evidence log row, violation rows, exhibits affected, next step and clock, what's still needed from you, and the state conversion note. THE CHIEF checks it before anything ships." />
    {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
    <div className="operator-summary">
      <div><strong>{open}</strong><span>open document{open === 1 ? "" : "s"}</span></div>
      <div><strong>{ready}</strong><span>ready to ship</span></div>
      <div><strong>{d.state || "—"}</strong><span>forum state</span></div>
      <button type="button" className="gold-button" onClick={() => { setForm(blank); setTab("edit"); }}><Plus />New document</button>
    </div>
    {!d.state && <p className="workspace-gap"><TriangleAlert /><span>No forum state set, so no document can pass the state conversion gate. Set it in <Link to="/portal/intake">Intake</Link> (FL or CA).</span></p>}
    <Tabs<Tab> value={tab} onChange={setTab} tabs={[
      { value: "docs", label: "Documents", count: d.deliverables.length || undefined },
      { value: "edit", label: form.id ? "Edit document" : "New document" },
      { value: "import", label: "Bring in a letter", count: d.importable.filter((x) => !x.imported).length || undefined },
    ]} />

    {tab === "docs" && (d.deliverables.length === 0
      ? <EmptyState title="No documents yet" text="Write or paste a document, or bring in a Dispute Center letter. THE CHIEF checks each one before it ships." />
      : <div className="pos-list">{d.deliverables.map((x) => <DocCard key={x.id} x={x} onEdit={() => edit(x)} onNotice={setNotice} refresh={refresh} copy={copy} />)}</div>)}

    {tab === "edit" && <form className="inset-form" onSubmit={(e) => {
      e.preventDefault();
      save.mutate({ ...form, id: form.id, exhibitId: form.exhibitId, nextStep: form.nextStep || null, nextDate: form.nextDate || null, clockBasis: form.clockBasis || null, risk: form.risk || null });
    }}>
      <h2>{form.id ? "Edit document" : "New document"}</h2>
      <div className="field-grid">
        <label>Title<input required maxLength={255} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <label>Kind<select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Form["kind"] })}>{d.kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
        <label className="wide">Document text (every [BRACKET] must be filled before it ships)
          <textarea rows={12} maxLength={200000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></label>
        <label>Filed as exhibit<select value={form.exhibitId ?? ""} onChange={(e) => setForm({ ...form, exhibitId: e.target.value ? Number(e.target.value) : null })}>
          <option value="">— not filed yet —</option>{d.exhibits.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        <label>Next step<input maxLength={500} value={form.nextStep} onChange={(e) => setForm({ ...form, nextStep: e.target.value })} placeholder="File suit, send escalation…" /></label>
        <label>By (date)<input type="date" value={form.nextDate} onChange={(e) => setForm({ ...form, nextDate: e.target.value })} /></label>
        <label>Deadline basis (cite)<input maxLength={255} value={form.clockBasis} onChange={(e) => setForm({ ...form, clockBasis: e.target.value })} placeholder="15 U.S.C. § 1681i(a)(1)" /></label>
        <label className="wide">Risk (one line)<input maxLength={500} value={form.risk} onChange={(e) => setForm({ ...form, risk: e.target.value })} /></label>
      </div>
      <fieldset className="output-picks"><legend>Violation rows this document affects</legend>
        {d.violations.length === 0 ? <p className="muted-copy">No violation rows logged.</p> : d.violations.map((v) => <label key={v.id} className="check">
          <input type="checkbox" checked={form.violationIds.includes(v.id)} onChange={() => setForm({ ...form, violationIds: toggle(form.violationIds, v.id) })} />{v.label}{!v.solDeadline && " (no deadline)"}</label>)}
      </fieldset>
      <fieldset className="output-picks"><legend>Attached precedents (from the <Link to="/portal/caselaw">Case-law bank</Link>)</legend>
        {d.precedents.length === 0 ? <p className="muted-copy">No precedents attached to exhibits yet.</p> : d.precedents.map((p) => <label key={p.id} className="check">
          <input type="checkbox" checked={form.precedentIds.includes(p.id)} onChange={() => setForm({ ...form, precedentIds: toggle(form.precedentIds, p.id) })} />{p.label}{p.problems.length > 0 && ` (${p.problems[0]})`}</label>)}
      </fieldset>
      <label className="check truth"><input type="checkbox" checked={form.truthAttested} onChange={(e) => setForm({ ...form, truthAttested: e.target.checked })} />
        Every fact in this document is true and personally known to me, and nothing was manufactured. (Asked again after every edit.)</label>
      <div className="form-actions">
        <button className="gold-button" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save and check"}</button>
        <button type="button" className="outline-button" onClick={() => { setForm(blank); setTab("docs"); }}>Cancel</button>
      </div>
    </form>}

    {tab === "import" && (d.importable.length === 0
      ? <EmptyState title="No letters to bring in" text="Letters you build in the Dispute Center appear here." />
      : <div className="pos-list">{d.importable.map((x) => <article key={x.source} className="pos-card">
        <header><div><h3>{x.title}</h3><p className="muted-copy">{x.deadline ? `Response clock: ${x.deadline} (${x.basis})` : "Clock starts when it's delivered."}{x.approved ? "" : " · not approved yet in the Dispute Center"}</p></div>
          {x.imported ? <span className="pos-status">Brought in</span>
            : <button type="button" className="outline-button" disabled={importer.isPending} onClick={() => importer.mutate({ roundId: x.roundId })}><FileInput />Bring in</button>}</header>
      </article>)}</div>)}
    <p className="muted-copy">{d.footer} THE CHIEF applies fixed rules; it doesn't read your documents with AI.</p>
  </>;
}

function DocCard({ x, onEdit, onNotice, refresh, copy }: { x: Doc; onEdit: () => void; onNotice: (n: NoticeState) => void; refresh: () => Promise<unknown>; copy: (t: string) => void }) {
  const fail = (e: { message: string }) => onNotice({ tone: "warn", text: e.message });
  const ship = trpc.output.ship.useMutation({ onSuccess: async () => { onNotice({ tone: "success", text: `${x.title} shipped. Its text is frozen with the Section 13 block.` }); await refresh(); }, onError: fail });
  const remove = trpc.output.remove.useMutation({ onSuccess: refresh, onError: fail });
  const [show, setShow] = useState(false);
  return <article className="pos-card">
    <header>
      <div><h3>{x.title}</h3><p className="muted-copy">{x.kindLabel}{x.failing ? ` · ${x.failing} gate${x.failing === 1 ? "" : "s"} open` : ""}</p></div>
      <span className="pos-status">{x.status}</span>
    </header>
    {!x.shippedAt && <ul className="audit-qc output-gates">{x.gates.map((g) => <li key={g.key} className={g.ok ? "ok" : "todo"}>{g.ok ? <CheckCircle2 /> : <TriangleAlert />}<span><strong>{g.title}.</strong> {g.detail}</span></li>)}</ul>}
    {show && <pre className="evidence-pre">{x.text}</pre>}
    <div className="pos-actions">
      <button type="button" className="outline-button" onClick={() => setShow(!show)}>{show ? "Hide text" : "Show full text"}</button>
      <button type="button" className="outline-button" onClick={() => copy(x.text)}><ClipboardCopy />Copy</button>
      <button type="button" className="outline-button" onClick={() => download(fileName(x.title), x.text)}><Download />Download</button>
      {!x.shippedAt && <>
        <button type="button" className="outline-button" onClick={onEdit}><Pencil />Edit</button>
        <button type="button" className={x.ready ? "gold-button" : "outline-button"} disabled={!x.ready || ship.isPending} onClick={() => ship.mutate({ id: x.id })}><Send />Ship</button>
        <button type="button" className="icon-button danger" aria-label="Delete document" onClick={() => window.confirm(`Delete "${x.title}"?`) && remove.mutate({ id: x.id })}><Trash2 /></button>
      </>}
    </div>
  </article>;
}
