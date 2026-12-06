/**
 * CaselawPage.tsx — Case-law bank (workspace Stage 09): the 8-part dissection of each opinion, the review gate,
 * append-only corrections, binding weight from the Intake state (Doctrine 12), retrieval, and PRECEDENT ATTACHED blocks.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { BookOpen, CheckCircle2, ClipboardCopy, Download, Lock, Pencil, Plus, Save, Search, Trash2, TriangleAlert, X } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { Notice, Tabs } from "@/components/ModuleKit";
import type { RouterOutputs } from "@/providers/trpc";

type Data = RouterOutputs["caselaw"]["load"];
type EntryView = Data["entries"][number];
type NoticeState = { tone: "info" | "success" | "warn"; text: string } | null;
type Tab = "bank" | "retrieve" | "attached" | "patterns";
type QuoteForm = { text: string; pinpoint: string; topic: string };
type Form = {
  id: number | null; supersedesId: number | null; caseName: string; citation: string; court: string; year: string; judge: string; posture: string; level: string;
  circuit: string; state: string; holding: string; statutes: string[]; elements: string[]; issue: string; side: string; winningFacts: string; losingFacts: string;
  damages: string; quotes: QuoteForm[];
};

const blankQuote = (): QuoteForm => ({ text: "", pinpoint: "", topic: "" });
const blank = (): Form => ({
  id: null, supersedesId: null, caseName: "", citation: "", court: "", year: "", judge: "", posture: "msj", level: "circuit", circuit: "", state: "", holding: "",
  statutes: [], elements: [], issue: "", side: "consumer", winningFacts: "", losingFacts: "", damages: "", quotes: [blankQuote()],
});
const toForm = (e: EntryView, correction: boolean): Form => ({
  id: correction ? null : e.id, supersedesId: correction ? e.id : null, caseName: e.caseName, citation: e.citation, court: e.court, year: String(e.year),
  judge: e.judge ?? "", posture: e.posture, level: e.level, circuit: e.circuit ?? "", state: e.state ?? "", holding: e.holding, statutes: e.statutes,
  elements: e.elements, issue: e.issue, side: e.side, winningFacts: e.winningFacts, losingFacts: e.losingFacts, damages: e.damages,
  quotes: e.quotes.length ? e.quotes.map((q) => ({ text: q.text, pinpoint: q.pinpoint, topic: q.topic ?? "" })) : [blankQuote()],
});

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function CaselawPage() {
  const utils = trpc.useUtils();
  const data = trpc.caselaw.load.useQuery();
  const [tab, setTab] = useState<Tab>("bank");
  const [notice, setNotice] = useState<NoticeState>(null);
  const [form, setForm] = useState<Form | null>(null);
  const refresh = () => Promise.all([utils.caselaw.load.invalidate(), utils.caselaw.retrieve.invalidate()]);
  const fail = (e: { message: string }) => setNotice({ tone: "warn", text: e.message });
  const save = trpc.caselaw.save.useMutation({
    onSuccess: async () => { setNotice({ tone: "success", text: "Draft saved. Read it once against the opinion, then mark it reviewed to add it to the bank." }); setForm(null); await refresh(); },
    onError: fail,
  });

  if (data.isLoading) return <LoadingPanel />;
  if (!data.data) return <div className="error-panel">The case-law bank could not be loaded. Refresh the page.</div>;
  const d = data.data;
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setNotice({ tone: "success", text: "Copied." }); } catch { setNotice({ tone: "warn", text: "Copy was blocked by the browser. Use Download instead." }); }
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    save.mutate({
      id: form.id, supersedesId: form.supersedesId, caseName: form.caseName, citation: form.citation, court: form.court, year: Number(form.year) || 0,
      judge: form.judge || null, posture: form.posture as never, level: form.level as never, circuit: (form.circuit || null) as never, state: form.state || null,
      holding: form.holding, statutes: form.statutes as never, elements: form.elements, issue: form.issue, side: form.side as never,
      winningFacts: form.winningFacts, losingFacts: form.losingFacts, damages: form.damages,
      quotes: form.quotes.map((q) => ({ text: q.text, pinpoint: q.pinpoint, topic: (q.topic || null) as never })),
    });
  }

  const reviewed = d.entries.filter((e) => e.reviewed).length;
  return <>
    <PageTitle eyebrow="CASE-LAW BANK · STAGE 09" title="Case-law bank" description="Every opinion you read is dissected once into eight parts and kept for good. Once you've reviewed an entry it's locked; a correction is a new entry that replaces it, and both stay. Only reviewed entries with a pinpoint on every quote can be cited." />
    {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
    {!d.caseState && <p className="workspace-gap"><TriangleAlert /><span>Your case state isn't set, so binding weight can't be checked (Doctrine 12). Add it in <Link to="/portal/intake">My intake → Case questionnaire</Link>.</span></p>}
    {d.caseState && <p className="muted-copy">Weight is checked for a case in <strong>{d.caseState}</strong>{d.forum ? <> in <strong>{d.forum === "arbitration" ? "AAA arbitration" : `${d.forum} court`}</strong></> : null} (from your intake).</p>}
    {d.caseState && !d.forum && <p className="workspace-gap"><TriangleAlert /><span>Choose state court, federal court or AAA arbitration in <Link to="/portal/intake">My intake → Forum</Link>. Until then, only U.S. Supreme Court decisions are marked binding: a federal circuit binds federal courts but not state courts, where most collection suits are.</span></p>}
    <Tabs<Tab> value={tab} onChange={setTab} tabs={[
      { value: "bank", label: "Bank", count: d.entries.length || undefined },
      { value: "retrieve", label: "Find precedent" },
      { value: "attached", label: "Attached to evidence", count: d.uses.length || undefined },
      { value: "patterns", label: "Pattern banks" },
    ]} />

    {tab === "bank" && <>
      {form ? <EntryForm form={form} setForm={setForm} data={d} pending={save.isPending} onSubmit={submit} /> :
        <div className="form-actions"><button type="button" className="gold-button" onClick={() => setForm(blank())}><Plus />Add an opinion</button></div>}
      {d.entries.length === 0 ? <EmptyState title="The bank is empty" text="Add the first opinion you've read. The Pattern banks tab lists the topics to research first." /> : <>
        <p className="muted-copy">{reviewed} reviewed · {d.entries.length - reviewed} draft(s). Newest first.</p>
        <div className="pos-list">{d.entries.map((e) => <EntryCard key={e.id} e={e} onNotice={setNotice} refresh={refresh} copy={copy}
          onEdit={(correction) => { setForm(toForm(e, correction)); window.scrollTo({ top: 0, behavior: "smooth" }); }} />)}</div>
      </>}
    </>}
    {tab === "retrieve" && <Retrieve data={d} />}
    {tab === "attached" && <Attached data={d} onNotice={setNotice} refresh={refresh} copy={copy} />}
    {tab === "patterns" && <Patterns data={d} />}
    <p className="muted-copy">{d.footer}</p>
  </>;
}

function EntryForm({ form, setForm, data, pending, onSubmit }: { form: Form; setForm: (f: Form | null) => void; data: Data; pending: boolean; onSubmit: (e: FormEvent) => void }) {
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const federal = ["circuit", "district", "magistrate"].includes(form.level);
  const stateCourt = form.level.startsWith("state_");
  const elementChoices = data.options.statutes.filter((s) => form.statutes.includes(s.value)).flatMap((s) => s.elements.map((el) => ({ el, statute: s.label })));
  return <form className="inset-form" onSubmit={onSubmit}>
    <h2>{form.supersedesId ? `Correction to entry ${form.supersedesId}` : form.id ? `Edit draft ${form.id}` : "New bank entry"}</h2>
    <p className="muted-copy">{form.supersedesId ? "The original stays in the bank, marked superseded once you review this correction." : "Copy from the opinion itself. Quotes must be verbatim with a pinpoint page."}</p>
    <h3>1. Cite-block</h3>
    <div className="field-grid three-columns">
      <label className="wide">Case name<input maxLength={300} value={form.caseName} placeholder="e.g. Smith v. Jones Bank, N.A." onChange={(e) => set({ caseName: e.target.value })} /></label>
      <label>Reporter citation<input maxLength={120} value={form.citation} placeholder="e.g. 123 F.4th 456" onChange={(e) => set({ citation: e.target.value })} /></label>
      <label>Court (as cited)<input maxLength={120} value={form.court} placeholder="e.g. 11th Cir." onChange={(e) => set({ court: e.target.value })} /></label>
      <label>Year<input inputMode="numeric" maxLength={4} value={form.year} onChange={(e) => set({ year: e.target.value.replace(/\D/g, "") })} /></label>
      <label>Judge<input maxLength={200} value={form.judge} onChange={(e) => set({ judge: e.target.value })} /></label>
      <label>Posture<select value={form.posture} onChange={(e) => set({ posture: e.target.value })}>{data.options.postures.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
      <label>Court level<select value={form.level} onChange={(e) => set({ level: e.target.value })}>{data.options.levels.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
      {federal && <label>Circuit<select value={form.circuit} onChange={(e) => set({ circuit: e.target.value })}><option value="">Pick…</option>{data.options.circuits.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>}
      {stateCourt && <label>State<input maxLength={2} value={form.state} placeholder="FL" onChange={(e) => set({ state: e.target.value.toUpperCase() })} /></label>}
    </div>
    <h3>2. Holding</h3>
    <label className="wide">The one-sentence rule of decision<textarea rows={2} maxLength={2000} value={form.holding} onChange={(e) => set({ holding: e.target.value })} /></label>
    <h3>3. Elements applied</h3>
    <div className="field-grid three-columns">
      <label className="wide">Issue<input maxLength={500} value={form.issue} placeholder="e.g. Furnisher verified without reviewing documents" onChange={(e) => set({ issue: e.target.value })} /></label>
      <label>Holding favors<select value={form.side} onChange={(e) => set({ side: e.target.value })}><option value="consumer">Consumer</option><option value="defense">Defense</option></select></label>
    </div>
    <fieldset className="intake-multi"><legend>Statutes</legend>{data.options.statutes.map((s) => <label key={s.value} className="intake-check">
      <input type="checkbox" checked={form.statutes.includes(s.value)} onChange={(e) => {
        const statutes = e.target.checked ? [...form.statutes, s.value] : form.statutes.filter((x) => x !== s.value);
        const allowed = new Set(data.options.statutes.filter((x) => statutes.includes(x.value)).flatMap((x) => x.elements));
        set({ statutes, elements: form.elements.filter((el) => allowed.has(el)) });
      }} />{s.label}</label>)}</fieldset>
    {elementChoices.length > 0 && <fieldset className="intake-multi"><legend>Elements the court required, found or rejected</legend>{elementChoices.map(({ el, statute }) => <label key={`${statute}-${el}`} className="intake-check">
      <input type="checkbox" checked={form.elements.includes(el)} onChange={(e) => set({ elements: e.target.checked ? [...form.elements, el] : form.elements.filter((x) => x !== el) })} />{el}</label>)}</fieldset>}
    <h3>4. Winning / losing facts</h3>
    <div className="field-grid">
      <label className="wide">Facts that carried the day<textarea rows={2} maxLength={4000} value={form.winningFacts} onChange={(e) => set({ winningFacts: e.target.value })} /></label>
      <label className="wide">Facts that lost<textarea rows={2} maxLength={4000} value={form.losingFacts} onChange={(e) => set({ losingFacts: e.target.value })} /></label>
    </div>
    <h3>5. Damages standard</h3>
    <label className="wide">Statutory vs. actual, willfulness, fees (or "Not reached")<textarea rows={2} maxLength={2000} value={form.damages} onChange={(e) => set({ damages: e.target.value })} /></label>
    <h3>6. Quotable language</h3>
    {form.quotes.map((q, i) => <div key={i} className="dispute-item">
      <label className="wide">Verbatim sentence<textarea rows={2} maxLength={3000} value={q.text} onChange={(e) => set({ quotes: form.quotes.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} /></label>
      <div className="field-grid three-columns">
        <label>Pinpoint page<input maxLength={40} value={q.pinpoint} placeholder="e.g. 435" onChange={(e) => set({ quotes: form.quotes.map((x, j) => (j === i ? { ...x, pinpoint: e.target.value } : x)) })} /></label>
        <label>Topic<select value={q.topic} onChange={(e) => set({ quotes: form.quotes.map((x, j) => (j === i ? { ...x, topic: e.target.value } : x)) })}><option value="">None</option>{data.options.topics.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
      </div>
      {form.quotes.length > 1 && <button type="button" className="outline-button" onClick={() => set({ quotes: form.quotes.filter((_, j) => j !== i) })}><Trash2 />Remove quote</button>}
    </div>)}
    <div className="form-actions"><button type="button" className="outline-button" onClick={() => set({ quotes: [...form.quotes, blankQuote()] })}><Plus />Add a quote</button></div>
    <p className="muted-copy">7. Weight and 8. the bank line are worked out for you from the court and your case state.</p>
    <div className="form-actions">
      <button className="gold-button" disabled={pending}><Save />{pending ? "Saving…" : "Save draft"}</button>
      <button type="button" className="outline-button" onClick={() => setForm(null)}><X />Cancel</button>
    </div>
  </form>;
}

function EntryCard({ e, onEdit, onNotice, refresh, copy }: { e: EntryView; onEdit: (correction: boolean) => void; onNotice: (n: NoticeState) => void; refresh: () => Promise<unknown>; copy: (t: string) => void }) {
  const [open, setOpen] = useState(!e.reviewed);
  const fail = (x: { message: string }) => onNotice({ tone: "warn", text: x.message });
  const review = trpc.caselaw.review.useMutation({ onSuccess: async () => { onNotice({ tone: "success", text: "Reviewed and locked. It's in the bank and can be cited." }); await refresh(); }, onError: fail });
  const remove = trpc.caselaw.remove.useMutation({ onSuccess: refresh, onError: fail });
  const status = e.supersededById ? `SUPERSEDED BY ${e.supersededById}` : e.reviewed ? "IN THE BANK" : "DRAFT — NOT REVIEWED";
  return <article className={`pos-card ${e.supersededById ? "caselaw-superseded" : ""}`}>
    <header>
      <div>
        <h3>{e.cite}</h3>
        <p className="muted-copy">Entry {e.id} · {e.levelLabel} · {e.postureLabel} · {e.statuteLabels.join("; ")} · favors {e.side}{e.supersedesId ? ` · corrects entry ${e.supersedesId}` : ""}</p>
      </div>
      <span className="pos-status">{status}</span>
    </header>
    <p className="caselaw-holding">{e.holding}</p>
    <p className={e.weight.outside ? "workspace-gap" : "muted-copy"}>{e.weight.outside && <TriangleAlert />}<strong>{e.weight.label}.</strong> {e.weight.note}</p>
    {!e.reviewed && e.missing.length > 0 && <p className="workspace-gap"><TriangleAlert />To finish before review: {e.missing.join(" · ")}</p>}
    {!e.reviewed && e.warnings.map((w) => <p key={w} className="muted-copy">{w}</p>)}
    <div className="pos-actions">
      <button type="button" className="outline-button" onClick={() => setOpen(!open)}><BookOpen />{open ? "Hide dissection" : "Show 8-part dissection"}</button>
      {!e.reviewed && <button type="button" className="gold-button" disabled={e.missing.length > 0 || review.isPending}
        onClick={() => { if (confirm("Have you read this entry once against the opinion — citation, holding, quotes and pinpoints? Reviewed entries are locked.")) review.mutate({ id: e.id }); }}><CheckCircle2 />Mark reviewed</button>}
      {!e.reviewed && <button type="button" className="outline-button" onClick={() => onEdit(false)}><Pencil />Edit draft</button>}
      {e.reviewed && !e.supersededById && <button type="button" className="outline-button" onClick={() => onEdit(true)}><Lock />Add a correction</button>}
      {!e.reviewed && <button type="button" className="icon-button danger" aria-label="Delete draft" onClick={() => { if (confirm("Delete this draft? It was never reviewed, so it isn't in the bank yet.")) remove.mutate({ id: e.id }); }}><Trash2 /></button>}
    </div>
    {open && <>
      <pre className="evidence-pre">{e.text}</pre>
      <div className="form-actions">
        <button type="button" className="outline-button" onClick={() => copy(e.bankLine)}><ClipboardCopy />Copy bank line</button>
        <button type="button" className="outline-button" onClick={() => download(`caselaw_entry_${e.id}.txt`, e.text)}><Download />Download .txt</button>
      </div>
    </>}
  </article>;
}

function Retrieve({ data }: { data: Data }) {
  const [statute, setStatute] = useState("fcra_s2b");
  const [topic, setTopic] = useState("");
  const r = trpc.caselaw.retrieve.useQuery({ statute: statute as never, topic: (topic || null) as never });
  const slot = (title: string, x: NonNullable<typeof r.data>["binding"]) => <div className="dispute-round">
    <div className="dispute-round-head"><strong>{title}</strong>{x && <span className="muted-copy">Entry {x.id} · {x.weight.label}</span>}</div>
    {x ? <>
      <p><strong>{x.cite}</strong></p>
      <p className="muted-copy">{x.holding}</p>
      {x.quote && <blockquote className="caselaw-quote">"{x.quote.text}" (at {x.quote.pinpoint})</blockquote>}
      <small className="evidence-statute">{x.weight.note}</small>
    </> : <p className="muted-copy">None in the bank yet.</p>}
  </div>;
  return <section className="inset-form">
    <h2>Find precedent</h2>
    <p className="muted-copy">Returns the strongest binding case, the strongest persuasive case and one defense-side case, from reviewed entries only. Attach one to an exhibit in the next tab to get the PRECEDENT ATTACHED block.</p>
    <div className="field-grid three-columns">
      <label>Statute<select value={statute} onChange={(e) => setStatute(e.target.value)}>{data.options.statutes.filter((s) => s.value !== "other").map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
      <label>Topic (optional)<select value={topic} onChange={(e) => setTopic(e.target.value)}><option value="">Any</option>{data.options.topics.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
    </div>
    {r.isLoading ? <p className="muted-copy"><Search />Searching…</p> : r.data && <>
      <div className="dispute-rounds">{slot("Strongest binding", r.data.binding)}{slot("Strongest persuasive", r.data.persuasive)}{slot("Defense-side (anticipate it)", r.data.defense)}</div>
      {r.data.gaps.map((g) => <p key={g} className="workspace-gap"><TriangleAlert />{g}</p>)}
    </>}
  </section>;
}

function Attached({ data, onNotice, refresh, copy }: { data: Data; onNotice: (n: NoticeState) => void; refresh: () => Promise<unknown>; copy: (t: string) => void }) {
  const live = data.entries.filter((e) => e.current);
  const [entryId, setEntryId] = useState<number>(live[0]?.id ?? 0);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [exhibitId, setExhibitId] = useState<number>(0);
  const [because, setBecause] = useState("");
  const fail = (x: { message: string }) => onNotice({ tone: "warn", text: x.message });
  const attach = trpc.caselaw.attach.useMutation({ onSuccess: async () => { onNotice({ tone: "success", text: "Precedent attached. Copy the block into the deliverable that cites it." }); setBecause(""); await refresh(); }, onError: fail });
  const removeUse = trpc.caselaw.removeUse.useMutation({ onSuccess: refresh, onError: fail });
  const entry = live.find((e) => e.id === entryId) ?? live[0];
  return <>
    {live.length === 0 ? <EmptyState title="Nothing to attach yet" text="Review at least one bank entry first. Only reviewed, current entries can be cited." /> :
      data.exhibits.length === 0 ? <EmptyState title="No exhibits yet" text="Precedent is tied to an Evidence Log row. File an exhibit on the Billing error page first." /> :
      <form className="inset-form" onSubmit={(ev) => { ev.preventDefault(); if (entry) attach.mutate({ entryId: entry.id, quoteIndex, exhibitId, because }); }}>
        <h2>Attach precedent to an exhibit</h2>
        <div className="field-grid three-columns">
          <label className="wide">Bank entry<select value={entry?.id ?? 0} onChange={(e) => { setEntryId(Number(e.target.value)); setQuoteIndex(0); }}>{live.map((e) => <option key={e.id} value={e.id}>{e.cite}</option>)}</select></label>
          <label className="wide">Quote<select value={quoteIndex} onChange={(e) => setQuoteIndex(Number(e.target.value))}>{entry?.quotes.map((q, i) => <option key={i} value={i}>at {q.pinpoint}: {q.text.slice(0, 90)}{q.text.length > 90 ? "…" : ""}</option>)}</select></label>
          <label className="wide">Evidence Log row<select value={exhibitId} onChange={(e) => setExhibitId(Number(e.target.value))}><option value={0}>Pick an exhibit…</option>{data.exhibits.map((x) => <option key={x.id} value={x.id}>{x.exhibitLabel} · {x.fileName}{x.proves ? ` — ${x.proves.slice(0, 60)}` : ""}</option>)}</select></label>
        </div>
        <label className="wide">Use here because (one line tying it to the exhibit)<input maxLength={500} value={because} placeholder="e.g. Experian verified in 2 days without the statements (Exhibit D)" onChange={(e) => setBecause(e.target.value)} /></label>
        <div className="form-actions"><button className="gold-button" disabled={attach.isPending || !exhibitId || !because.trim()}><Plus />Attach</button></div>
      </form>}
    {data.uses.length > 0 && <div className="pos-list">{data.uses.map((u) => <article key={u.id} className="pos-card">
      <header><div><h3>{u.cite}</h3><p className="muted-copy">{u.exhibitLabel}</p></div><span className="pos-status">{u.problems.length ? "DON'T SHIP" : "READY"}</span></header>
      {u.problems.map((p) => <p key={p} className="workspace-gap"><TriangleAlert />{p}</p>)}
      {u.block && <pre className="evidence-pre">{u.block}</pre>}
      <div className="pos-actions">
        {u.block && !u.problems.length && <button type="button" className="outline-button" onClick={() => copy(u.block)}><ClipboardCopy />Copy block</button>}
        <button type="button" className="icon-button danger" aria-label="Remove attached precedent" onClick={() => removeUse.mutate({ id: u.id })}><Trash2 /></button>
      </div>
    </article>)}</div>}
  </>;
}

function Patterns({ data }: { data: Data }) {
  return <section className="inset-form">
    <h2>Seeded pattern banks</h2>
    <p className="muted-copy">Research topics from the workspace master (§ 7B). These are not citations: find the opinions, read them, and add each one to the bank. Anything marked [VERIFY] must be checked against the reporter.</p>
    {data.coverage.map((b) => <div key={b.bank} className="dispute-item">
      <h3>{b.bank} <span className="muted-copy">· {b.count} reviewed entr{b.count === 1 ? "y" : "ies"}</span></h3>
      <ul className="audit-qc">{b.topics.map((t) => <li key={t.label} className={t.count ? "ok" : "todo"}>{t.label}{t.count !== null ? ` — ${t.count} with a quote on this topic` : ""}</li>)}</ul>
    </div>)}
  </section>;
}
