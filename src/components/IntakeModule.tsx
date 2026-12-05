/**
 * IntakeModule.tsx — the workspace Intake module on the My intake page: case questionnaire (Sections A–F),
 * Stage 01 extraction sheets with the 8 field-level red flags and the review gate, the master timeline,
 * and the routing decision. Forms are drawn from the field specs in contracts/intake.ts (the app uses the same specs).
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { CheckCircle2, ClipboardCopy, Download, Pencil, Plus, Save, Trash2, TriangleAlert, X } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { EmptyState } from "@/components/PortalComponents";
import { DeadlineChip, Notice } from "@/components/ModuleKit";
import type { FieldSpec, SectionSpec } from "@contracts/intake";

export type IntakeTab = "questionnaire" | "sheets" | "timeline" | "routing";
type Values = Record<string, unknown>;
type NoticeState = { tone: "info" | "success" | "warn"; text: string } | null;

function download(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Field({ f, value, onChange }: { f: FieldSpec; value: unknown; onChange: (v: unknown) => void }) {
  const text = value === undefined || value === null ? "" : String(value);
  switch (f.type) {
    case "bool":
      return <label className="intake-check"><input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />{f.label}</label>;
    case "multi": {
      const picked = Array.isArray(value) ? (value as string[]) : [];
      return <fieldset className="intake-multi"><legend>{f.label}</legend>{f.options!.map((o) => <label key={o.value} className="intake-check">
        <input type="checkbox" checked={picked.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...picked, o.value] : picked.filter((x) => x !== o.value))} />{o.label}</label>)}</fieldset>;
    }
    case "select":
      return <label>{f.label}<select value={text} onChange={(e) => onChange(e.target.value)}>{f.options!.some((o) => o.value === "") ? null : <option value="">Not set</option>}{f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
    case "textarea":
      return <label className="wide">{f.label}<textarea rows={2} maxLength={f.max} value={text} placeholder={f.hint} onChange={(e) => onChange(e.target.value)} /></label>;
    case "date":
      return <label>{f.label}<input type="date" value={text} onChange={(e) => onChange(e.target.value)} /></label>;
    case "money":
      return <label>{f.label}<input inputMode="decimal" value={text} placeholder="$" onChange={(e) => onChange(e.target.value)} /></label>;
    default:
      return <label>{f.label}<input maxLength={f.max} value={text} placeholder={f.hint} onChange={(e) => onChange(e.target.value)} /></label>;
  }
}

function SpecForm({ sections, values, onChange }: { sections: SectionSpec[]; values: Values; onChange: (v: Values) => void }) {
  return <>{sections.map((s) => <section key={s.id} className="intake-section">
    <h3>{/^[A-F]$/.test(s.id) ? `Section ${s.id} — ` : ""}{s.title}</h3>
    <p className="muted-copy">{s.blurb}</p>
    <div className="field-grid three-columns">{s.fields.map((f) => <Field key={f.key} f={f} value={values[f.key]} onChange={(v) => onChange({ ...values, [f.key]: v })} />)}</div>
  </section>)}</>;
}

export function IntakeModule({ tab }: { tab: IntakeTab }) {
  const utils = trpc.useUtils();
  const data = trpc.intake.load.useQuery();
  const [notice, setNotice] = useState<NoticeState>(null);
  const [params, setParams] = useState<Values | null>(null);
  const [sheet, setSheet] = useState<{ id: number | null; exhibitId: string; title: string; values: Values } | null>(null);
  const [event, setEvent] = useState({ date: "", event: "", source: "", statute: "", exhibitId: "" });
  const refresh = () => utils.intake.load.invalidate();
  const fail = (e: { message: string }) => setNotice({ tone: "warn", text: e.message });
  const saveParams = trpc.intake.saveParams.useMutation({ onSuccess: async () => { setNotice({ tone: "success", text: "Questionnaire saved. Routing and clocks updated." }); setParams(null); await refresh(); }, onError: fail });
  const saveSheet = trpc.intake.saveSheet.useMutation({ onSuccess: async () => { setNotice({ tone: "success", text: "Extraction sheet saved. Check it against the document, then confirm it." }); setSheet(null); await refresh(); }, onError: fail });
  const confirmSheet = trpc.intake.confirmSheet.useMutation({ onSuccess: refresh, onError: fail });
  const removeSheet = trpc.intake.removeSheet.useMutation({ onSuccess: refresh });
  const addEvent = trpc.intake.addEvent.useMutation({ onSuccess: async () => { setEvent({ date: "", event: "", source: "", statute: "", exhibitId: "" }); await refresh(); }, onError: fail });
  const removeEvent = trpc.intake.removeEvent.useMutation({ onSuccess: refresh });
  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); setNotice({ tone: "success", text: `${what} copied.` }); } catch { setNotice({ tone: "warn", text: "Copy was blocked by the browser. Use Download instead." }); }
  };

  if (data.isLoading) return <p className="muted-copy">Loading…</p>;
  if (!data.data) return <div className="error-panel">The intake could not be loaded. Refresh the page.</div>;
  const d = data.data;
  const p = params ?? (d.params as Values);
  const topExhibits = d.exhibits.filter((x) => !x.parentId);

  function submitSheet(e: FormEvent) {
    e.preventDefault();
    if (!sheet) return;
    saveSheet.mutate({ id: sheet.id, exhibitId: sheet.exhibitId ? Number(sheet.exhibitId) : null, title: sheet.title || null, values: sheet.values });
  }

  return <>
    {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}

    {tab === "questionnaire" && <form className="inset-form" onSubmit={(e) => { e.preventDefault(); saveParams.mutate(p); }}>
      <h2>Case intake questionnaire</h2>
      <p className="muted-copy">Run once when the case opens; update it as facts change. Your answers become case-params.md, drive the routing and clocks, and seed the master timeline.</p>
      <SpecForm sections={d.questionnaire} values={p} onChange={setParams} />
      <div className="form-actions">
        <button className="gold-button" disabled={saveParams.isPending}><Save />{saveParams.isPending ? "Saving…" : "Save questionnaire"}</button>
        {params && <button type="button" className="outline-button" onClick={() => setParams(null)}><X />Discard changes</button>}
        <button type="button" className="outline-button" onClick={() => download("case-params.md", d.caseParamsMd, "text/markdown")}><Download />case-params.md</button>
      </div>
    </form>}

    {tab === "sheets" && <>
      {sheet ? <form className="inset-form" onSubmit={submitSheet}>
        <h2>{sheet.id ? "Edit extraction sheet" : "New extraction sheet"}</h2>
        <p className="muted-copy">One sheet per document. Copy values exactly as printed; leave blank what the document doesn't show. Saving an edit clears its confirmation.</p>
        <div className="field-grid three-columns">
          <label>Exhibit<select value={sheet.exhibitId} onChange={(e) => setSheet({ ...sheet, exhibitId: e.target.value })}><option value="">Not filed as an exhibit</option>{topExhibits.map((x) => <option key={x.id} value={x.id}>{x.exhibitLabel} · {x.fileName}</option>)}</select></label>
          <label>Document title<input maxLength={255} value={sheet.title} placeholder="e.g. Experian report, Jan 2026" onChange={(e) => setSheet({ ...sheet, title: e.target.value })} /></label>
        </div>
        <SpecForm sections={d.sheetSections} values={sheet.values} onChange={(values) => setSheet({ ...sheet, values })} />
        <div className="form-actions">
          <button className="gold-button" disabled={saveSheet.isPending}><Save />{saveSheet.isPending ? "Saving…" : "Save sheet"}</button>
          <button type="button" className="outline-button" onClick={() => setSheet(null)}><X />Cancel</button>
        </div>
      </form> : <div className="form-actions"><button type="button" className="gold-button" onClick={() => setSheet({ id: null, exhibitId: "", title: "", values: {} })}><Plus />New extraction sheet</button></div>}

      {d.sheets.length === 0 ? <EmptyState title="No extraction sheets yet" text="Make one for each document you upload: statements, credit reports, letters, the summons." /> :
        <div className="pos-list">{d.sheets.map((s) => <article key={s.id} className={`pos-card ${s.confirmed ? "served" : ""}`}>
          <header>
            <div>
              <h3>{s.title || (s.values.furnisher as string) || "Untitled document"}{s.exhibitLabel ? <small> · {s.exhibitLabel}</small> : null}</h3>
              <p className="muted-copy">{[s.values.furnisher, s.values.accountLast4 ? `…${s.values.accountLast4}` : null, s.values.f17a ? `status ${s.values.f17a}` : null].filter(Boolean).join(" · ") || "No identity block yet"}</p>
            </div>
            <span className="pos-status">{s.confirmed ? "CONFIRMED" : "NOT CONFIRMED"}</span>
          </header>
          {s.flags.length === 0 ? <p className="muted-copy">No red flags from the values entered.</p> :
            <ul className="audit-qc">{s.flags.map((f, i) => <li key={i} className="todo"><strong>{f.code} {f.title}</strong><br />{f.detail}<br /><small className="evidence-statute">{f.cite}</small></li>)}</ul>}
          <div className="pos-actions">
            <button type="button" className={s.confirmed ? "outline-button" : "gold-button"} onClick={() => confirmSheet.mutate({ id: s.id, confirmed: !s.confirmed })}><CheckCircle2 />{s.confirmed ? "Unconfirm" : "I checked it against the document"}</button>
            <button type="button" className="outline-button" onClick={() => { setSheet({ id: s.id, exhibitId: s.exhibitId ? String(s.exhibitId) : "", title: s.title ?? "", values: s.values as Values }); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil />Edit</button>
            <button type="button" className="outline-button" onClick={() => copy(s.text, "Extraction sheet")}><ClipboardCopy />Copy</button>
            <button type="button" className="icon-button danger" aria-label="Delete sheet" onClick={() => { if (confirm("Delete this extraction sheet?")) removeSheet.mutate({ id: s.id }); }}><Trash2 /></button>
          </div>
        </article>)}</div>}
      {d.flags.length > 0 && <p className="muted-copy">{d.flags.length} red flag(s) in total. Carry them into the <Link to="/portal/audit">Credit report audit</Link>.</p>}
    </>}

    {tab === "timeline" && <>
      <form className="inset-form evidence-violation-form" onSubmit={(e) => { e.preventDefault(); addEvent.mutate({ date: event.date, event: event.event, source: event.source || null, statute: event.statute || null, exhibitId: event.exhibitId ? Number(event.exhibitId) : null }); }}>
        <h2>Add a timeline row</h2>
        <p className="muted-copy">Rows from your questionnaire, extraction sheets, evidence log, proof of service and violation log appear automatically. Add anything else here.</p>
        <div className="field-grid three-columns">
          <label>Date<input type="date" required value={event.date} onChange={(e) => setEvent({ ...event, date: e.target.value })} /></label>
          <label>Event<input required maxLength={500} value={event.event} onChange={(e) => setEvent({ ...event, event: e.target.value })} /></label>
          <label>Source document<input maxLength={255} value={event.source} onChange={(e) => setEvent({ ...event, source: e.target.value })} /></label>
          <label>Statute triggered<input maxLength={255} value={event.statute} onChange={(e) => setEvent({ ...event, statute: e.target.value })} /></label>
          <label>Exhibit<select value={event.exhibitId} onChange={(e) => setEvent({ ...event, exhibitId: e.target.value })}><option value="">None</option>{d.exhibits.map((x) => <option key={x.id} value={x.id}>{x.exhibitLabel} · {x.fileName}</option>)}</select></label>
        </div>
        <div className="form-actions"><button className="gold-button" disabled={addEvent.isPending}><Plus />Add row</button></div>
      </form>
      <section className="inset-form evidence-list">
        <h2>Master timeline</h2>
        <p className="muted-copy">Nothing enters a pleading that is not a timeline row.</p>
        {d.timeline.length === 0 ? <EmptyState title="No dates yet" text="Fill in Section D of the questionnaire or add a row." /> :
          <div className="evidence-table-wrap"><table className="evidence-table"><thead><tr><th>Date</th><th>Event</th><th>Source doc</th><th>Statute triggered</th><th>Exhibit</th><th /></tr></thead>
            <tbody>{d.timeline.map((r, i) => <tr key={i}><td>{r.date}</td><td>{r.event}</td><td>{r.source}</td><td>{r.statute || "—"}</td><td>{r.exhibit || "—"}</td>
              <td>{r.origin === "manual" && r.id ? <button type="button" className="icon-button danger" aria-label="Delete row" onClick={() => removeEvent.mutate({ id: r.id! })}><Trash2 /></button> : null}</td></tr>)}</tbody></table></div>}
        <div className="form-actions">
          <button type="button" className="outline-button" onClick={() => copy(d.timelineText, "Timeline")}><ClipboardCopy />Copy</button>
          <button type="button" className="outline-button" onClick={() => download("Master_Timeline.txt", d.timelineText)}><Download />Download .txt</button>
          <button type="button" className="outline-button" onClick={() => download("Master_Timeline.csv", d.timelineCsv, "text/csv")}><Download />Download .csv</button>
        </div>
      </section>
    </>}

    {tab === "routing" && <>
      <section className="inset-form">
        <h2>Routing decision</h2>
        {d.routes.length === 0 ? <p className="muted-copy">Fill in the questionnaire (Section C) to route the case.</p> :
          <ul className="audit-qc">{d.routes.map((r, i) => <li key={i} className={r.urgent ? "todo" : "ok"}><strong>{r.urgent ? <TriangleAlert size={14} /> : null} <Link to={r.link}>{r.module}</Link></strong><br />{r.why}</li>)}</ul>}
        {d.notes.map((n, i) => <p key={i} className="workspace-gap"><TriangleAlert />{n}</p>)}
      </section>
      <section className="inset-form">
        <h2>Missing documents</h2>
        {d.missingDocs.length === 0 ? <p className="muted-copy">Nothing missing for the theories you picked.</p> : <ul className="audit-qc">{d.missingDocs.map((m) => <li key={m} className="todo"><strong>{m}</strong></li>)}</ul>}
      </section>
      <section className="inset-form">
        <h2>Clocks (estimates)</h2>
        {d.clocks.length === 0 ? <p className="muted-copy">Enter dates in Section D to see clocks.</p> :
          d.clocks.map((c) => <p key={c.label} className="pos-clock"><DeadlineChip label={c.label} date={c.date} /><small className="evidence-statute">{c.basis}</small></p>)}
      </section>
    </>}
    <p className="muted-copy">{d.footer}</p>
  </>;
}
