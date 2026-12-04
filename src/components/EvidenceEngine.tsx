/**
 * EvidenceEngine.tsx — the exhibit & evidence engine panels for the billing-error file:
 * case / defendant master folder + backup, evidence log (blueprint §8.1 columns, editable),
 * violation log (one row per violation, each with its own limitation estimate) and the
 * complaint-ready List of Exhibits.
 */
import { useState } from "react";
import { ClipboardCopy, Download, FolderLock, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { EmptyState } from "@/components/PortalComponents";
import { DeadlineChip } from "@/components/ModuleKit";
import { todayIso } from "@/lib/files";
import { FILING_STATUSES, FILING_STATUS_LABEL, filedAt, solDeadline, type FilingStatus } from "@contracts/evidence";

type Notify = (n: { tone: "info" | "success" | "warn"; text: string }) => void;

export type EvidenceRow = {
  id: number; exhibitLabel: string; fileName: string; folder: string; parentId: number | null;
  docDate: string | null; source: string | null; proves: string | null; statute: string | null;
  filingStatus: string; storedAs: string | null; createdAt: string | Date;
};

function download(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Case / defendant master folder, with backup and bundle downloads. */
export function CaseCard({ onNotice }: { onNotice: Notify }) {
  const utils = trpc.useUtils();
  const info = trpc.fcba.caseInfo.useQuery();
  const [draft, setDraft] = useState<{ defendant: string; matter: string } | null>(null);
  const save = trpc.fcba.saveCase.useMutation({
    onSuccess: () => { setDraft(null); onNotice({ tone: "success", text: "Case saved." }); utils.fcba.caseInfo.invalidate(); utils.fcba.listOfExhibits.invalidate(); },
    onError: (e) => onNotice({ tone: "warn", text: e.message }),
  });
  const [backingUp, setBackingUp] = useState(false);
  const value = draft ?? info.data ?? { defendant: "", matter: "" };
  const backup = async () => {
    setBackingUp(true);
    try {
      const data = await utils.fcba.backup.fetch();
      download(`RT-Evidence-Backup-${todayIso()}.json`, JSON.stringify(data, null, 2), "application/json");
      onNotice({ tone: "success", text: "Backup downloaded. Keep a copy somewhere other than this phone or computer. The files themselves are in the exhibit bundle (.zip)." });
    } catch {
      onNotice({ tone: "warn", text: "The backup could not be made. Try again." });
    } finally {
      setBackingUp(false);
    }
  };
  return <section className="inset-form evidence-case">
    <header><FolderLock aria-hidden="true" /><div><h2>Case / defendant master folder</h2><p className="muted-copy">One master folder per defendant. Every exhibit below belongs to it.</p></div></header>
    <form className="field-grid" onSubmit={(e) => { e.preventDefault(); save.mutate(value); }}>
      <label>Defendant<input value={value.defendant} maxLength={255} placeholder="e.g. card issuer's legal name" onChange={(e) => setDraft({ ...value, defendant: e.target.value })} /></label>
      <label>Case / matter<input value={value.matter} maxLength={255} placeholder="e.g. Doe v. Bank — Billing-error file" onChange={(e) => setDraft({ ...value, matter: e.target.value })} /></label>
      <div className="form-actions">
        <button className="gold-button" disabled={!draft || save.isPending}><Save />{save.isPending ? "Saving…" : "Save case"}</button>
        <button type="button" className="outline-button" onClick={backup} disabled={backingUp}><Download />{backingUp ? "Preparing…" : "Backup (.json)"}</button>
        <a className="outline-button" href="/api/bundles/fcba.zip"><Download />Files (.zip)</a>
      </div>
    </form>
    <p className="muted-copy">Back up after every filing session and keep the copy off this device.</p>
  </section>;
}

/** Evidence log (§8.1): Date · Document/event · Source · What it proves · Storage location. */
export function EvidenceLog({ rows, onNotice }: { rows: EvidenceRow[]; onNotice: Notify }) {
  const [editing, setEditing] = useState<EvidenceRow | null>(null);
  if (!rows.length) return <EmptyState title="The evidence log is empty" text="It fills in by itself as you file exhibits. Add the source and what each one proves as you go, not just before filing." />;
  const sorted = [...rows].sort((a, b) => (a.docDate ?? "").localeCompare(b.docDate ?? "") || a.id - b.id);
  return <>
    <div className="evidence-table-wrap">
      <table className="evidence-table">
        <thead><tr><th>Date</th><th>Document / event</th><th>Source</th><th>What it proves</th><th>Storage location</th><th></th></tr></thead>
        <tbody>{sorted.map((r) => <tr key={r.id}>
          <td>{r.docDate ?? "—"}</td>
          <td><strong>{r.exhibitLabel}</strong>{r.parentId ? <span className="evidence-badge addendum">Addendum</span> : null}<br />{r.fileName}<br /><span className={`evidence-badge ${r.filingStatus}`}>{FILING_STATUS_LABEL[r.filingStatus as FilingStatus] ?? r.filingStatus} {filedAt(r.createdAt)}</span></td>
          <td>{r.source || <span className="muted-copy">add source</span>}</td>
          <td>{r.proves ? <>{r.proves}{r.statute ? <small className="evidence-statute">{r.statute}</small> : null}</> : <span className="muted-copy">add what it proves</span>}</td>
          <td className="evidence-mono">{r.folder}/{r.storedAs ?? r.fileName}</td>
          <td><button type="button" className="icon-button" aria-label={`Edit ${r.exhibitLabel}`} onClick={() => setEditing(r)}><Pencil /></button></td>
        </tr>)}</tbody>
      </table>
    </div>
    {editing && <EditExhibit row={editing} onClose={() => setEditing(null)} onNotice={onNotice} />}
  </>;
}

function EditExhibit({ row, onClose, onNotice }: { row: EvidenceRow; onClose: () => void; onNotice: Notify }) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState({ docDate: row.docDate ?? todayIso(), source: row.source ?? "", proves: row.proves ?? "", statute: row.statute ?? "", filingStatus: row.filingStatus as FilingStatus });
  const update = trpc.fcba.updateExhibit.useMutation({
    onSuccess: () => { onNotice({ tone: "success", text: `${row.exhibitLabel} updated.` }); utils.fcba.invalidate(); onClose(); },
    onError: (e) => onNotice({ tone: "warn", text: e.message }),
  });
  return <div className="facts-overlay" role="dialog" aria-modal="true" aria-label={`Edit ${row.exhibitLabel}`}>
    <div className="facts-panel evidence-edit">
      <header><div><p className="overline">{row.exhibitLabel} · EVIDENCE LOG</p><h2>{row.fileName}</h2></div><button type="button" onClick={onClose} aria-label="Close">×</button></header>
      <form className="facts-body single" onSubmit={(e) => { e.preventDefault(); update.mutate({ id: row.id, ...form }); }}>
        <div className="field-grid">
          <label>Document date<input type="date" required value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></label>
          <label>Status<select value={form.filingStatus} onChange={(e) => setForm({ ...form, filingStatus: e.target.value as FilingStatus })}>{FILING_STATUSES.map((s) => <option key={s} value={s}>{FILING_STATUS_LABEL[s]}</option>)}</select></label>
          <label>Source<input value={form.source} maxLength={255} placeholder="Certified mail, card issuer's website, bank portal…" onChange={(e) => setForm({ ...form, source: e.target.value })} /></label>
          <label>Statute (optional)<input value={form.statute} maxLength={255} placeholder="e.g. 15 U.S.C. §1666(a)" onChange={(e) => setForm({ ...form, statute: e.target.value })} /></label>
        </div>
        <label className="wide">What it proves<textarea rows={4} maxLength={4000} value={form.proves} placeholder="Be specific: the exact fact and the statute it supports, not just “this is inaccurate.”" onChange={(e) => setForm({ ...form, proves: e.target.value })} /></label>
        <div className="form-actions"><button type="button" className="outline-button" onClick={onClose}>Cancel</button><button className="gold-button" disabled={update.isPending}><Save />{update.isPending ? "Saving…" : "Save"}</button></div>
      </form>
    </div>
  </div>;
}

/** Violation log (§8.2): every violation is its own row with its own deadline. */
export function ViolationLogPanel({ exhibits, defendant, onNotice }: { exhibits: EvidenceRow[]; defendant: string; onNotice: Notify }) {
  const utils = trpc.useUtils();
  const rows = trpc.fcba.violationLog.useQuery();
  const blank = { violationDate: todayIso(), discoveryDate: "", defendant, statute: "", basis: "", solDeadline: "", exhibitId: "" };
  const [form, setForm] = useState(blank);
  const add = trpc.fcba.addViolation.useMutation({
    onSuccess: (r) => {
      onNotice({ tone: "success", text: r.solDeadline ? `Violation logged. Estimated deadline to sue: ${r.solDeadline} (${r.solRule}).` : `Violation logged. ${r.solRule}` });
      setForm({ ...blank, defendant: form.defendant });
      utils.fcba.violationLog.invalidate();
    },
    onError: (e) => onNotice({ tone: "warn", text: e.message }),
  });
  const remove = trpc.fcba.removeViolation.useMutation({ onSuccess: () => utils.fcba.violationLog.invalidate() });
  const preview = form.statute && form.violationDate && !form.solDeadline ? solDeadline({ statute: form.statute, violationDate: form.violationDate, discoveryDate: form.discoveryDate || null }) : null;
  const labelOf = new Map(exhibits.map((e) => [e.id, e.exhibitLabel]));

  return <>
    <form className="inset-form evidence-violation-form" onSubmit={(e) => {
      e.preventDefault();
      add.mutate({
        violationDate: form.violationDate, discoveryDate: form.discoveryDate || undefined, defendant: form.defendant, statute: form.statute, basis: form.basis,
        solDeadline: form.solDeadline || undefined, exhibitId: form.exhibitId ? Number(form.exhibitId) : undefined,
      });
    }}>
      <h2>Log a violation</h2>
      <p className="muted-copy">One row per violation. Each has its own deadline to sue.</p>
      <div className="field-grid three-columns">
        <label>Date of violation<input type="date" required max={todayIso()} value={form.violationDate} onChange={(e) => setForm({ ...form, violationDate: e.target.value })} /></label>
        <label>Date you discovered it (optional)<input type="date" max={todayIso()} value={form.discoveryDate} onChange={(e) => setForm({ ...form, discoveryDate: e.target.value })} /></label>
        <label>Defendant<input required maxLength={255} value={form.defendant} onChange={(e) => setForm({ ...form, defendant: e.target.value })} /></label>
        <label>Statute violated<input required maxLength={255} value={form.statute} placeholder="e.g. 15 U.S.C. §1666(a)(3)" onChange={(e) => setForm({ ...form, statute: e.target.value })} /></label>
        <label>Supporting exhibit (optional)<select value={form.exhibitId} onChange={(e) => setForm({ ...form, exhibitId: e.target.value })}><option value="">—</option>{exhibits.map((x) => <option key={x.id} value={x.id}>{x.exhibitLabel} · {x.fileName}</option>)}</select></label>
        <label>Deadline to sue (leave blank to estimate)<input type="date" value={form.solDeadline} onChange={(e) => setForm({ ...form, solDeadline: e.target.value })} /></label>
      </div>
      <label className="wide">Specific factual basis<textarea required rows={3} maxLength={4000} value={form.basis} placeholder="Specifics, not impressions: what happened, when, and the document that shows it." onChange={(e) => setForm({ ...form, basis: e.target.value })} /></label>
      {preview && <p className="muted-copy">{preview.deadline ? <>Estimated deadline: <strong>{preview.deadline}</strong> · {preview.rule}</> : preview.rule}</p>}
      <div className="form-actions"><button className="gold-button" disabled={add.isPending}><Plus />{add.isPending ? "Logging…" : "Add violation"}</button></div>
    </form>
    {(rows.data ?? []).length === 0 ? <EmptyState title="No violations logged" text="Log each violation as its own row as soon as you spot it." /> :
      <div className="evidence-table-wrap">
        <table className="evidence-table">
          <thead><tr><th>Date</th><th>Defendant</th><th>Statute</th><th>Factual basis</th><th>Deadline to sue</th><th></th></tr></thead>
          <tbody>{rows.data!.map((v) => <tr key={v.id}>
            <td>{v.violationDate}{v.discoveryDate ? <small className="evidence-statute">discovered {v.discoveryDate}</small> : null}</td>
            <td>{v.defendant}</td>
            <td>{v.statute}{v.exhibitId && labelOf.get(v.exhibitId) ? <small className="evidence-statute">{labelOf.get(v.exhibitId)}</small> : null}</td>
            <td>{v.basis}</td>
            <td><DeadlineChip label="Sue by" date={v.solDeadline} /><small className="evidence-statute">{v.solRule}</small></td>
            <td><button type="button" className="icon-button danger" aria-label="Delete violation" onClick={() => { if (confirm("Delete this violation row?")) remove.mutate({ id: v.id }); }}><Trash2 /></button></td>
          </tr>)}</tbody>
        </table>
      </div>}
    <p className="muted-copy">Deadlines are estimates (FCRA: 2 years from discovery, 5 years at most; FDCPA and TILA/FCBA: 1 year). Tolling, arbitration clauses and state law can change them. Confirm with an attorney. Reputation Tenability is not a law firm.</p>
  </>;
}

/** Complaint-ready List of Exhibits. */
export function ListOfExhibitsPanel({ onNotice }: { onNotice: Notify }) {
  const list = trpc.fcba.listOfExhibits.useQuery();
  const text = list.data?.text ?? "";
  return <section className="inset-form evidence-list">
    <h2>List of exhibits</h2>
    <p className="muted-copy">Built automatically from your filed exhibits. Paste it into your complaint before the signature block.</p>
    <pre className="evidence-pre">{list.isLoading ? "Loading…" : text}</pre>
    <div className="form-actions">
      <button type="button" className="outline-button" disabled={!text} onClick={async () => {
        try { await navigator.clipboard.writeText(text); onNotice({ tone: "success", text: "List of exhibits copied." }); } catch { onNotice({ tone: "warn", text: "Copy was blocked by the browser. Use Download instead." }); }
      }}><ClipboardCopy />Copy</button>
      <button type="button" className="outline-button" disabled={!text} onClick={() => download("List_of_Exhibits.txt", text)}><Download />Download .txt</button>
    </div>
  </section>;
}
