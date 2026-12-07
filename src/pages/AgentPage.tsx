import { useState } from "react";
import { Link } from "react-router";
import { Bot, Download, FileSearch, FileText, Mail, RotateCcw, Send, X } from "lucide-react";
import { formatTracking } from "@contracts/service";
import { trpc, type RouterOutputs } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { Notice } from "@/components/ModuleKit";

type Proposal = RouterOutputs["agent"]["load"]["proposals"][number];

const PAGE: Record<string, { to: string; label: string }> = {
  cases: { to: "/office/cases", label: "Court cases" },
  audit: { to: "/office/audit", label: "Credit report audit" },
  billing_error: { to: "/office/billing-error", label: "Billing error" },
  disputes: { to: "/office/disputes", label: "Dispute Center" },
  repossession: { to: "/office/repossession", label: "Repossession" },
  documents: { to: "/office/documents", label: "Documents" },
};
const KIND: Record<string, string> = {
  exhibit: "Evidence log", sheet: "Intake review → Extraction sheets", case: "Court cases", tradeline: "Credit report audit",
  identity: "Credit report audit", mail: "Billing error → Proof of service", event: "Intake review → Master timeline",
};

/** Back office: the AI agent reads the selected client's documents and does the work on the back-office pages. */
export default function AgentPage() {
  const utils = trpc.useUtils();
  const data = trpc.agent.load.useQuery();
  const [message, setMessage] = useState("");
  const [running, setRunning] = useState(false);
  const refresh = () => Promise.all([utils.agent.load.invalidate(), utils.intake.load.invalidate(), utils.audit.load.invalidate(), utils.portal.listCases.invalidate()]);
  const readNext = trpc.agent.readNext.useMutation();
  const decide = trpc.agent.decide.useMutation({ onSuccess: refresh, onError: (e) => setMessage(e.message) });
  const retryAll = trpc.agent.acceptAll.useMutation({
    onSuccess: async (r) => { await refresh(); setMessage(`${r.accepted} saved.${r.failed.length ? ` Still not saved: ${r.failed.join(" ")}` : ""}`); },
    onError: (e) => setMessage(e.message),
  });
  // Read again reads the document straight away, so staff don't need a second tap.
  const reread = trpc.agent.reread.useMutation({ onSuccess: async () => { await refresh(); await run(); }, onError: (e) => setMessage(e.message) });

  async function run() {
    setRunning(true);
    setMessage("");
    try {
      for (let i = 0; i < 50; i++) {
        const r = await readNext.mutateAsync();
        await refresh();
        if (!r.read) break;
        setMessage(`Worked on ${r.read}. ${r.remaining} left.`);
        if (r.remaining === 0) break;
      }
      setMessage((m) => (m ? `${m} Done.` : "Nothing new to read."));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "The agent stopped.");
    } finally {
      setRunning(false);
    }
  }

  if (data.isLoading) return <LoadingPanel />;
  if (data.error) return <div className="error-panel">{data.error.message}</div>;
  const d = data.data!;
  const w = d.work;
  const byDoc = new Map<number | null, Proposal[]>();
  for (const p of d.proposals) byDoc.set(p.documentId, [...(byDoc.get(p.documentId) ?? []), p]);
  const open = d.proposals.filter((p) => p.status === "proposed").length;

  return <>
    <PageTitle eyebrow="BACK OFFICE · AI AGENT" title="AI agent" description="When the client submits, the agent reads every document and does the work: it files each one in the evidence log, loads credit-report accounts into the Credit report audit (which drafts the furnisher and bureau dispute letters), logs certified-mail numbers in Proof of service, and adds court cases and dated facts. It copies what is printed and does not calculate legal deadlines. Letters are drafts: review, sign and mail them yourself." action={
      <button className="gold-button" type="button" disabled={running || !d.aiReady || d.unread === 0} onClick={() => void run()}><Bot />{running ? "Working…" : d.unread ? `Read ${d.unread} new document${d.unread === 1 ? "" : "s"}` : "No new documents"}</button>} />
    {!d.aiReady && <Notice tone="warn">The AI agent is not set up on this server yet. Add <strong>ANTHROPIC_API_KEY</strong> to the portal service's Variables in Railway, then redeploy. Never paste the key into chat or a document.</Notice>}
    {message && <p className="form-message" role="status">{message}</p>}

    <section className="agent-work" aria-label="Work done">
      <div className="agent-card">
        <FileText aria-hidden="true" /><strong>{w.exhibits}</strong><span>document{w.exhibits === 1 ? "" : "s"} filed as evidence</span>
        <a className="outline-button" href="/api/bundles/fcba.zip"><Download />Evidence file (.zip)</a>
      </div>
      <div className="agent-card">
        <FileSearch aria-hidden="true" /><strong>{w.tradelines}</strong><span>credit-report account{w.tradelines === 1 ? "" : "s"} · {w.findings} finding{w.findings === 1 ? "" : "s"}</span>
        <Link className="outline-button" to="/office/audit">Open Credit report audit</Link>
      </div>
      <div className="agent-card wide">
        <Send aria-hidden="true" /><strong>{w.letters.length}</strong><span>dispute letter{w.letters.length === 1 ? "" : "s"} ready to review</span>
        {w.letters.length > 0 && <ul>{w.letters.map((l, i) => <li key={i}><small>{l.kind === "bureau_dispute" ? "Credit bureau" : "Furnisher"}</small>{l.title}</li>)}</ul>}
        <Link className="outline-button" to="/office/audit">Review and print letters</Link>
      </div>
      <div className="agent-card wide">
        <Mail aria-hidden="true" /><strong>{w.certifiedMail.length}</strong><span>certified-mail number{w.certifiedMail.length === 1 ? "" : "s"}</span>
        {w.certifiedMail.length > 0 && <ul>{w.certifiedMail.map((m) => <li key={m.id}><small>{m.addressee.split("\n")[0]}{m.mailedDate ? ` · mailed ${m.mailedDate}` : ""}{m.deliveredDate ? ` · delivered ${m.deliveredDate}` : ""}</small><code>{formatTracking(m.trackingNumber)}</code></li>)}</ul>}
        <Link className="outline-button" to="/office/billing-error">Proof of service (Billing error)</Link>
      </div>
    </section>

    {open > 0 && <div className="agent-attention">
      <p><strong>{open} entr{open === 1 ? "y" : "ies"} need{open === 1 ? "s" : ""} you.</strong> The page rejected {open === 1 ? "it" : "them"}; the reason is shown below. Fix the client's details and retry, or enter it by hand.</p>
      <button className="outline-button" type="button" disabled={retryAll.isPending} onClick={() => retryAll.mutate({})}><RotateCcw />Retry all</button>
    </div>}

    <h2 className="agent-log-title">Activity</h2>
    {d.proposals.length === 0 ? <EmptyState title="Nothing read yet" text={d.unread ? "The agent starts when the client presses Submit, or press Read." : "This client has no documents yet. They appear here once the client uploads or scans them under Client intake."} />
      : <div className="agent-docs">{[...byDoc.entries()].map(([docId, rows]) => {
        const note = rows.find((r) => r.kind === "note");
        const page = PAGE[String(note?.payload.suggestedPage ?? "")];
        return <section className="agent-doc" key={docId ?? "none"}>
          <header><div><h2>{String(note?.payload.fileName ?? "Document")}</h2>{note && <p>{note.summary}</p>}</div>
            <div className="agent-doc-actions">{page && <Link className="text-switch" to={page.to}>Open {page.label}</Link>}{docId && <button type="button" className="text-switch" disabled={reread.isPending} title="Anything already saved stays; only new findings are added." onClick={() => reread.mutate({ documentId: docId })}><RotateCcw />Read again</button>}</div></header>
          <ul>{rows.filter((r) => r.kind !== "note").map((p) => <li key={p.id} className={`agent-row ${p.status}`}>
            <div><small>{KIND[p.kind]}</small><strong>{p.summary}</strong>{p.error && <em>{p.error}</em>}</div>
            {p.status === "proposed" ? <span className="agent-row-actions">
              <button type="button" className="gold-button" disabled={decide.isPending} onClick={() => decide.mutate({ id: p.id, accept: true })}><RotateCcw />Retry</button>
              <button type="button" className="outline-button" disabled={decide.isPending} onClick={() => decide.mutate({ id: p.id, accept: false })}><X />Dismiss</button>
            </span> : <span className="agent-status">{p.status === "accepted" ? "Saved" : "Dismissed"}</span>}
          </li>)}</ul>
        </section>;
      })}</div>}
  </>;
}
