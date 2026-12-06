import { useState } from "react";
import { Link } from "react-router";
import { Bot, Check, CheckCheck, RotateCcw, X } from "lucide-react";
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
const KIND: Record<string, string> = { sheet: "Intake review → Extraction sheets", case: "Court cases", tradeline: "Credit report audit", event: "Intake review → Master timeline" };

/** Back office: the AI agent reads the selected client's documents and drafts entries for staff to accept. */
export default function AgentPage() {
  const utils = trpc.useUtils();
  const data = trpc.agent.load.useQuery();
  const [message, setMessage] = useState("");
  const [running, setRunning] = useState(false);
  const refresh = () => Promise.all([utils.agent.load.invalidate(), utils.intake.load.invalidate(), utils.audit.load.invalidate(), utils.portal.listCases.invalidate()]);
  const readNext = trpc.agent.readNext.useMutation();
  const decide = trpc.agent.decide.useMutation({ onSuccess: refresh, onError: (e) => setMessage(e.message) });
  const acceptAll = trpc.agent.acceptAll.useMutation({
    onSuccess: async (r) => { await refresh(); setMessage(`${r.accepted} accepted.${r.failed.length ? ` Not saved: ${r.failed.join(" ")}` : ""}`); },
    onError: (e) => setMessage(e.message),
  });
  const reread = trpc.agent.reread.useMutation({ onSuccess: refresh, onError: (e) => setMessage(e.message) });

  async function run() {
    setRunning(true);
    setMessage("");
    try {
      for (let i = 0; i < 50; i++) {
        const r = await readNext.mutateAsync();
        await utils.agent.load.invalidate();
        if (!r.read) break;
        setMessage(`Read ${r.read}. ${r.remaining} left.`);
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
  const byDoc = new Map<number | null, Proposal[]>();
  for (const p of d.proposals) byDoc.set(p.documentId, [...(byDoc.get(p.documentId) ?? []), p]);
  const open = d.proposals.filter((p) => p.status === "proposed").length;

  return <>
    <PageTitle eyebrow="BACK OFFICE · AI AGENT" title="AI agent" description="The agent reads this client's uploaded and scanned documents with their intake, and drafts entries for the back-office pages: extraction sheets, court cases, credit-report tradelines and timeline events. Nothing is saved to a page until you accept it. It copies what is printed and does not calculate legal deadlines; verify every date." action={
      <button className="gold-button" type="button" disabled={running || !d.aiReady || d.unread === 0} onClick={() => void run()}><Bot />{running ? "Reading…" : d.unread ? `Read ${d.unread} new document${d.unread === 1 ? "" : "s"}` : "No new documents"}</button>} />
    {!d.aiReady && <Notice tone="warn">The AI agent is not set up on this server yet. Add <strong>ANTHROPIC_API_KEY</strong> to the portal service's Variables in Railway, then redeploy. Never paste the key into chat or a document.</Notice>}
    {message && <p className="form-message" role="status">{message}</p>}
    {open > 0 && <div className="form-actions"><button className="outline-button" type="button" disabled={acceptAll.isPending} onClick={() => { if (confirm(`Accept all ${open} open entries? Check them first; each one is saved to its page.`)) acceptAll.mutate({}); }}><CheckCheck />Accept all {open}</button></div>}
    {d.proposals.length === 0 ? <EmptyState title="Nothing read yet" text={d.unread ? "Press Read to have the agent go through this client's documents." : "This client has no documents yet. They appear here once the client scans or uploads them under Client intake."} />
      : <div className="agent-docs">{[...byDoc.entries()].map(([docId, rows]) => {
        const note = rows.find((r) => r.kind === "note");
        const page = PAGE[String(note?.payload.suggestedPage ?? "")];
        return <section className="agent-doc" key={docId ?? "none"}>
          <header><div><h2>{String(note?.payload.fileName ?? "Document")}</h2>{note && <p>{note.summary}</p>}</div>
            <div className="agent-doc-actions">{page && <Link className="text-switch" to={page.to}>Open {page.label}</Link>}{docId && <button type="button" className="text-switch" disabled={reread.isPending} onClick={() => reread.mutate({ documentId: docId })}><RotateCcw />Read again</button>}</div></header>
          <ul>{rows.filter((r) => r.kind !== "note").map((p) => <li key={p.id} className={`agent-row ${p.status}`}>
            <div><small>{KIND[p.kind]}</small><strong>{p.summary}</strong>{p.error && <em>{p.error}</em>}</div>
            {p.status === "proposed" ? <span className="agent-row-actions">
              <button type="button" className="gold-button" disabled={decide.isPending} onClick={() => decide.mutate({ id: p.id, accept: true })}><Check />Accept</button>
              <button type="button" className="outline-button" disabled={decide.isPending} onClick={() => decide.mutate({ id: p.id, accept: false })}><X />Reject</button>
            </span> : <span className="agent-status">{p.status === "accepted" ? "Accepted" : "Rejected"}</span>}
          </li>)}</ul>
        </section>;
      })}</div>}
  </>;
}
