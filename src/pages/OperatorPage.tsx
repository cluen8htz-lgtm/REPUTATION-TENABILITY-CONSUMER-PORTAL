/**
 * OperatorPage.tsx — The Operator (workspace app agent): the ten Blueprint rules checked against the live file,
 * the per-file output contract and pipeline, the standing/damages question, suggested violation rows, the list of
 * exhibits, and the JSON backup. Rule-based; no AI.
 */
import { useState } from "react";
import { Link } from "react-router";
import { CheckCircle2, CircleDashed, ClipboardCopy, Download, HardDriveDownload, Plus, TriangleAlert } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { Notice, Tabs } from "@/components/ModuleKit";
import type { RouterOutputs } from "@/providers/trpc";

type Data = RouterOutputs["operator"]["load"];
type FileView = Data["files"][number];
type NoticeState = { tone: "info" | "success" | "warn"; text: string } | null;
type Tab = "rules" | "files" | "list";

function download(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function OperatorPage() {
  const utils = trpc.useUtils();
  const data = trpc.operator.load.useQuery();
  const [tab, setTab] = useState<Tab>("rules");
  const [notice, setNotice] = useState<NoticeState>(null);
  const refresh = () => Promise.all([utils.operator.load.invalidate(), utils.fcba.violationLog.invalidate()]);
  const backup = trpc.operator.backup.useMutation({
    onSuccess: async (b) => { download(b.fileName, b.json, "application/json"); setNotice({ tone: "success", text: `Backup saved as ${b.fileName}. Keep it somewhere safe, off this device too.` }); await refresh(); },
    onError: (e) => setNotice({ tone: "warn", text: e.message }),
  });

  if (data.isLoading) return <LoadingPanel />;
  if (!data.data) return <div className="error-panel">The Operator could not be loaded. Refresh the page.</div>;
  const d = data.data;
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setNotice({ tone: "success", text: "Copied." }); } catch { setNotice({ tone: "warn", text: "Copy was blocked by the browser. Use Download instead." }); }
  };

  return <>
    <PageTitle eyebrow="THE OPERATOR · PRO SE LITIGATION AGENT" title="The Operator" description="Every upload is renamed date-first, classified, lettered, logged and filed the moment it arrives — nothing is ever pending. The Operator re-reads your whole file against the Blueprint's ten hardcoded rules and writes the output contract for each document." />
    {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
    <div className="operator-summary">
      <div><strong>{d.warnings}</strong><span>{d.warnings === 1 ? "rule needs" : "rules need"} attention</span></div>
      <div><strong>{d.files.length}</strong><span>filed exhibit{d.files.length === 1 ? "" : "s"}</span></div>
      <div><strong>{d.defendant || "—"}</strong><span>defendant (master folder)</span></div>
      <button type="button" className={d.backupDue ? "gold-button" : "outline-button"} disabled={backup.isPending} onClick={() => backup.mutate()}>
        <HardDriveDownload />{backup.isPending ? "Exporting…" : "Export JSON backup"}
      </button>
    </div>
    {d.backupDue && <p className="workspace-gap"><TriangleAlert /><span>Your records changed since the last backup (Rule 8). Export one before you close this session.</span></p>}
    <Tabs<Tab> value={tab} onChange={setTab} tabs={[
      { value: "rules", label: "Blueprint rules", count: d.warnings || undefined },
      { value: "files", label: "Output contract", count: d.files.length || undefined },
      { value: "list", label: "List of exhibits" },
    ]} />

    {tab === "rules" && <ol className="operator-rules">{d.rules.map((r) => <li key={r.rule} className={`operator-rule ${r.tone}`}>
      <div className="operator-rule-head">
        {r.tone === "ok" ? <CheckCircle2 /> : r.tone === "warn" ? <TriangleAlert /> : <CircleDashed />}
        <strong>{r.rule}. {r.title}</strong><span className="muted-copy">{r.cite}</span>
      </div>
      <p>{r.detail}</p>
      {r.items.length > 0 && <ul>{r.items.slice(0, 12).map((i) => <li key={i}>{i}</li>)}{r.items.length > 12 && <li>…and {r.items.length - 12} more</li>}</ul>}
      {r.link && r.tone === "warn" && <Link to={r.link}>Fix it →</Link>}
    </li>)}</ol>}

    {tab === "files" && (d.files.length === 0 ? <EmptyState title="Nothing filed yet" text="Upload or scan a document on the Billing error page; it is filed the moment it arrives." /> : <>
      <div className="operator-folders">{d.folders.map((f) => <span key={f.name} className="pos-status">{f.name} · {f.count}</span>)}</div>
      <div className="pos-list">{d.files.map((f) => <FileCard key={f.id} f={f} onNotice={setNotice} refresh={refresh} copy={copy} />)}</div>
    </>)}

    {tab === "list" && <section className="inset-form">
      <h2>List of exhibits</h2>
      <p className="muted-copy">Complaint-ready and current. Set the defendant and matter on the <Link to="/portal/billing-error">Billing error</Link> page.</p>
      <pre className="evidence-pre">{d.listOfExhibits}</pre>
      <div className="form-actions">
        <button type="button" className="outline-button" onClick={() => copy(d.listOfExhibits)}><ClipboardCopy />Copy</button>
        <button type="button" className="outline-button" onClick={() => download("LIST_OF_EXHIBITS.txt", d.listOfExhibits)}><Download />Download .txt</button>
      </div>
    </section>}
    <p className="muted-copy">{d.footer} The Operator applies fixed rules; it doesn't read the documents with AI.</p>
  </>;
}

function FileCard({ f, onNotice, refresh, copy }: { f: FileView; onNotice: (n: NoticeState) => void; refresh: () => Promise<unknown>; copy: (t: string) => void }) {
  const [basis, setBasis] = useState("");
  const [note, setNote] = useState(f.injuryNote ?? "");
  const fail = (e: { message: string }) => onNotice({ tone: "warn", text: e.message });
  const injury = trpc.operator.answerInjury.useMutation({ onSuccess: refresh, onError: fail });
  const accept = trpc.operator.acceptHint.useMutation({
    onSuccess: async (r) => { onNotice({ tone: "success", text: `Violation row logged. Deadline to sue: ${r.solDeadline ?? "enter it yourself"} (${r.solRule}).` }); setBasis(""); await refresh(); },
    onError: fail,
  });
  return <article className="pos-card">
    <header>
      <div><h3>{f.exhibitLabel} · {f.fileName}</h3><p className="muted-copy">{f.blueprintFolder} — {f.signal}</p></div>
      <span className="pos-status">{f.status}</span>
    </header>
    <ol className="operator-steps">{f.steps.map((s) => <li key={s.step} className={s.done ? "done" : "todo"}>{s.done ? <CheckCircle2 /> : <CircleDashed />}{s.label}</li>)}</ol>
    <pre className="evidence-pre">{f.contract}</pre>
    <div className="operator-injury">
      <span>Does this also prove concrete injury or actual damages?{f.injuryLikely && f.injury === null ? " (likely yes)" : ""}</span>
      <div className="pos-actions">
        {(["yes", "no", "unsure"] as const).map((v) => <button key={v} type="button" className={f.injury === v ? "gold-button" : "outline-button"}
          onClick={() => injury.mutate({ exhibitId: f.id, injury: v, injuryNote: v === "yes" ? note || null : null })}>{v === "yes" ? "Yes" : v === "no" ? "No" : "Unsure"}</button>)}
      </div>
      {f.injury === "yes" && <label className="wide">What injury (credit denied, higher rate, time, distress — be specific)
        <input maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (f.injuryNote ?? "") && injury.mutate({ exhibitId: f.id, injury: "yes", injuryNote: note || null })} /></label>}
    </div>
    {f.hint && <form className="operator-hint" onSubmit={(e) => { e.preventDefault(); accept.mutate({ exhibitId: f.id, basis }); }}>
      <strong>Suggested violation row: {f.hint.statute}</strong>
      <label className="wide">{f.hint.prompt}<textarea rows={2} maxLength={4000} value={basis} onChange={(e) => setBasis(e.target.value)} placeholder="The specific fact, not &quot;this is inaccurate&quot;." /></label>
      <div className="form-actions"><button className="gold-button" disabled={accept.isPending || basis.trim().length < 25}><Plus />Log this violation row</button></div>
    </form>}
    <div className="form-actions"><button type="button" className="outline-button" onClick={() => copy(f.contract)}><ClipboardCopy />Copy output</button></div>
  </article>;
}
