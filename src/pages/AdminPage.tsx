import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { BookPlus, Check, Download, FileCheck2, FolderOpen, KeyRound, Play, Trash2, UserPlus, Users, Video } from "lucide-react";
import { useSelectClient } from "@/hooks/useSelectClient";
import { useAuth } from "@/hooks/useAuth";
import { trpc } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle, StatusBadge } from "@/components/PortalComponents";
import { formatDate } from "@/lib/format";

const blankVideo = { title: "", description: "", videoUrl: "", category: "Credit reports", duration: "" };
type AdminTab = "documents" | "videos" | "cases" | "clients";

export default function AdminPage() {
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const selectClient = useSelectClient();
  const openFile = (clientId: number) => selectClient.mutate({ clientId }, { onSuccess: () => navigate("/office/overview") });
  const utils = trpc.useUtils();
  const overview = trpc.portal.adminOverview.useQuery(undefined, { enabled: user?.role === "admin" });
  const [tab, setTab] = useState<AdminTab>("clients");
  const [docFilter, setDocFilter] = useState("pending");
  const [summaries, setSummaries] = useState<Record<number, string>>({});
  const [video, setVideo] = useState(blankVideo);
  const [message, setMessage] = useState("");
  const [openingId, setOpeningId] = useState<number | null>(null);

  const review = trpc.portal.adminReviewDocument.useMutation({
    onSuccess: async () => {
      await utils.portal.adminOverview.invalidate();
      setMessage("Document marked reviewed. The summary is now visible in the client’s file cabinet.");
    },
    onError: (error) => setMessage(error.message),
  });
  const addVideo = trpc.portal.adminAddVideo.useMutation({
    onSuccess: async () => {
      await utils.portal.adminOverview.invalidate();
      setVideo(blankVideo);
      setMessage("Video class published to client learning centers.");
    },
    onError: (error) => setMessage(error.message),
  });

  const [invite, setInvite] = useState({ name: "", email: "", role: "user" as "user" | "admin" });
  const [issued, setIssued] = useState<{ email: string | null; temporaryPassword: string } | null>(null);
  const inviteClient = trpc.auth.inviteClient.useMutation({
    onSuccess: async (result) => { setIssued(result); setInvite({ name: "", email: "", role: "user" }); await utils.portal.adminOverview.invalidate(); },
    onError: (error) => setMessage(error.message),
  });
  const orphans = trpc.office.orphans.useQuery(undefined, { enabled: user?.role === "admin" && tab === "clients" });
  const removeOrphans = trpc.office.removeOrphans.useMutation({
    onSuccess: async (r) => { setConfirmLeftovers(false); await orphans.refetch(); setCleanup(`Deleted ${r.total} leftover record${r.total === 1 ? "" : "s"} and ${r.files} file${r.files === 1 ? "" : "s"}.`); },
    onError: (error) => setCleanup(`Not deleted: ${error.message}`),
  });
  const deleteClient = trpc.office.deleteClient.useMutation({
    onSuccess: async (r) => { setPendingDelete(null); setTyped(""); await Promise.all([utils.portal.adminOverview.invalidate(), utils.office.clients.invalidate(), utils.auth.me.invalidate(), orphans.refetch()]); setCleanup(`Client deleted with ${r.rows} record${r.rows === 1 ? "" : "s"} and ${r.files} file${r.files === 1 ? "" : "s"}.`); },
    onError: (error) => setCleanup(`Not deleted: ${error.message}`),
  });
  // Confirmations are shown on the page, not as browser pop-ups (phones can block those silently).
  const [pendingDelete, setPendingDelete] = useState<{ id: number; name: string | null; email: string | null } | null>(null);
  const [typed, setTyped] = useState("");
  const [confirmLeftovers, setConfirmLeftovers] = useState(false);
  const [cleanup, setCleanup] = useState("");
  const resetPassword = trpc.auth.resetClientPassword.useMutation({ onSuccess: setIssued, onError: (error) => setMessage(error.message) });

  if (authLoading || (user?.role === "admin" && overview.isLoading)) return <LoadingPanel />;
  if (user?.role !== "admin") return <><PageTitle eyebrow="STAFF REVIEW" title="Administrator access required." description="This workspace is restricted to authorized Reputation Tenability staff." /><div className="error-panel">Your current account does not have staff-review permission.</div></>;
  if (overview.error) return <div className="error-panel">Staff records could not be loaded. Please refresh or check the server connection.</div>;

  const data = overview.data ?? { clients: [], cases: [], documents: [], videos: [] };
  const clientsById = new Map(data.clients.map((client) => [client.id, client]));
  const documents = docFilter === "all" ? data.documents : data.documents.filter((item) => item.reviewStatus === docFilter);
  const pendingCount = data.documents.filter((item) => item.reviewStatus === "pending").length;

  async function openDocument(id: number) {
    setOpeningId(id);
    const preview = window.open("about:blank", "_blank");
    if (preview) preview.opener = null;
    try {
      const { url } = await utils.portal.adminDocumentUrl.fetch({ id });
      if (preview) preview.location.href = url;
      else window.location.assign(url);
    } catch {
      preview?.close();
      setMessage("Could not open that document. Check storage provisioning and try again.");
    } finally {
      setOpeningId(null);
    }
  }

  return <>
    <PageTitle eyebrow="BACK OFFICE · AUTHORIZED STAFF ONLY" title="Clients" description="Open a client's file to work on their overview, intake, cases, documents, billing errors, credit report audit and disputes. Review uploads, write factual client-facing summaries, and publish educational videos. Review does not establish legal conclusions or guarantee an outcome." />

    <section className="admin-metrics" aria-label="Staff overview"><div><span>PENDING REVIEW</span><strong>{pendingCount}</strong></div><div><span>CLIENT ACCOUNTS</span><strong>{data.clients.length}</strong></div><div><span>CASE RECORDS</span><strong>{data.cases.length}</strong></div><div><span>VIDEO CLASSES</span><strong>{data.videos.length}</strong></div></section>
    {message && <p className="form-message" role="status">{message}</p>}

    <div className="admin-tabs" role="tablist" aria-label="Staff records">
      <button role="tab" aria-selected={tab === "clients"} className={tab === "clients" ? "active" : ""} onClick={() => setTab("clients")}><Users />Clients</button>
      <button role="tab" aria-selected={tab === "documents"} className={tab === "documents" ? "active" : ""} onClick={() => setTab("documents")}><FileCheck2 />Documents</button>
      <button role="tab" aria-selected={tab === "videos"} className={tab === "videos" ? "active" : ""} onClick={() => setTab("videos")}><Video />Video classes</button>
      <button role="tab" aria-selected={tab === "cases"} className={tab === "cases" ? "active" : ""} onClick={() => setTab("cases")}><BookPlus />Cases</button>
    </div>

    {tab === "documents" && <section className="admin-section">
      <div className="admin-section-heading"><div><h2>Document review queue</h2><p>Summaries should describe the document and organizing steps, not promise an outcome.</p></div><select aria-label="Filter review queue" value={docFilter} onChange={(event) => setDocFilter(event.target.value)}><option value="pending">Pending</option><option value="reviewed">Reviewed</option><option value="all">All documents</option></select></div>
      {documents.length === 0 ? <EmptyState title="No documents in this view" text="New client uploads will appear here for authorized staff review." /> : <div className="review-list">{documents.map((item) => {
        const owner = clientsById.get(item.userId);
        const summary = summaries[item.id] ?? item.staffSummary ?? "";
        return <article className="review-card" key={item.id}><div className="review-card-heading"><div><StatusBadge status={item.reviewStatus} /><h3>{item.fileName}</h3><p>{owner?.name || owner?.email || `Client #${item.userId}`} · {item.folder} · {formatDate(item.createdAt)}</p></div><button className="outline-button" type="button" onClick={() => openDocument(item.id)} disabled={openingId === item.id}><Download />{openingId === item.id ? "Opening…" : "Open original"}</button></div><label>Client-facing staff summary<textarea rows={4} value={summary} onChange={(event) => setSummaries({ ...summaries, [item.id]: event.target.value })} placeholder="Example: This upload is a periodic billing statement dated… Compare the balance and transactions with the prior statement. No legal deadline has been verified from this document." /></label><div className="review-card-footer"><small>Do not state that accurate information will be removed or that a debt is eliminated.</small><button className="gold-button" type="button" disabled={review.isPending || summary.trim().length < 3} onClick={() => review.mutate({ id: item.id, staffSummary: summary.trim() })}><Check />{review.isPending ? "Saving…" : "Save and mark reviewed"}</button></div></article>;
      })}</div>}
    </section>}

    {tab === "videos" && <section className="admin-section">
      <div className="admin-two-column"><form className="video-publish-form" onSubmit={(event) => { event.preventDefault(); addVideo.mutate({ ...video, duration: video.duration || undefined }); }}><div className="admin-section-heading"><div><h2>Publish a video class</h2><p>Use a reviewed educational link. It becomes visible to all signed-in clients.</p></div><Play /></div><label>Class title<input required minLength={3} value={video.title} onChange={(event) => setVideo({ ...video, title: event.target.value })} /></label><label>Category<input required value={video.category} onChange={(event) => setVideo({ ...video, category: event.target.value })} /></label><label>Video URL<input required type="url" value={video.videoUrl} onChange={(event) => setVideo({ ...video, videoUrl: event.target.value })} placeholder="https://…" /></label><label>Duration<input value={video.duration} onChange={(event) => setVideo({ ...video, duration: event.target.value })} placeholder="Example: 12 minutes" /></label><label>Description<textarea required minLength={10} rows={5} value={video.description} onChange={(event) => setVideo({ ...video, description: event.target.value })} /></label><button className="gold-button" disabled={addVideo.isPending}><Video />{addVideo.isPending ? "Publishing…" : "Publish class"}</button></form>
      <div className="published-videos"><h2>Published library</h2>{data.videos.length === 0 ? <p>No classes have been published yet.</p> : data.videos.map((item) => <article key={item.id}><span>{item.category}</span><h3>{item.title}</h3><p>{item.description}</p><a href={item.videoUrl} target="_blank" rel="noopener noreferrer">Review source link</a></article>)}</div></div>
    </section>}

    {tab === "cases" && <section className="admin-section"><div className="admin-section-heading"><div><h2>Client-entered case records</h2><p>Dates and allegations are client-supplied until independently reviewed.</p></div></div>{data.cases.length === 0 ? <EmptyState title="No case records" text="Client-entered court records will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Client</th><th>Case</th><th>Court / number</th><th>Date to verify</th><th>Status</th></tr></thead><tbody>{data.cases.map((item) => <tr key={item.id}><td>{clientsById.get(item.userId)?.name || `Client #${item.userId}`}</td><td><strong>{item.title}</strong><small>{item.plaintiff} v. {item.defendant}</small></td><td>{item.court || "Not entered"}<small>{item.caseNumber || "No case number"}</small></td><td>{formatDate(item.nextDeadline)}<small>{item.deadlineLabel || "Unverified entry"}</small></td><td><StatusBadge status={item.status} /></td></tr>)}</tbody></table></div>}</section>}

    {tab === "clients" && <section className="admin-section"><div className="admin-section-heading"><div><h2>Client accounts</h2><p>Authorized staff access only. Do not export or reuse client information for unsolicited marketing.</p></div><Link className="gold-button" to="/office/new"><UserPlus />New client</Link></div><form className="invite-form" onSubmit={(event) => { event.preventDefault(); inviteClient.mutate(invite); }}>
        <label>Client name<input required minLength={2} value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} /></label>
        <label>Email<input required type="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} /></label>
        <label>Access<select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value as "user" | "admin" })}><option value="user">Client</option><option value="admin">Staff</option></select></label>
        <button className="gold-button" disabled={inviteClient.isPending}><UserPlus />{inviteClient.isPending ? "Creating…" : "Create account"}</button>
      </form>
      {issued && <div className="temp-password" role="status"><p><strong>Temporary password for {issued.email}</strong> — shown once. Share it securely (phone or in person, not in the same email as the sign-in link). Ask the client to change it under Account after signing in.</p><code>{issued.temporaryPassword}</code><button type="button" className="outline-button" onClick={() => navigator.clipboard.writeText(issued.temporaryPassword)}>Copy</button><button type="button" className="text-switch" onClick={() => setIssued(null)}>Done</button></div>}
      {cleanup && <p className="form-message" role="status">{cleanup}</p>}
      {pendingDelete && <div className="confirm-panel" role="alertdialog" aria-label="Confirm delete client">
        <p><strong>Permanently delete {pendingDelete.name || pendingDelete.email || `Client #${pendingDelete.id}`}{pendingDelete.email ? ` (${pendingDelete.email})` : ""}?</strong> Their login, documents, letters and every record in their file are erased. This cannot be undone.</p>
        <label>Type DELETE to confirm<input autoFocus autoCapitalize="characters" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
        <div className="confirm-actions">
          <button type="button" className="outline-button danger" disabled={typed.trim().toUpperCase() !== "DELETE" || deleteClient.isPending} onClick={() => deleteClient.mutate({ clientId: pendingDelete.id, confirm: "DELETE" })}><Trash2 />{deleteClient.isPending ? "Deleting…" : "Delete permanently"}</button>
          <button type="button" className="text-switch" onClick={() => { setPendingDelete(null); setTyped(""); }}>Cancel</button>
        </div>
      </div>}
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Client</th><th>Email</th><th>Role</th><th>Joined</th><th>Intake</th><th>Last sign-in</th><th></th></tr></thead><tbody>{data.clients.map((client) => <tr key={client.id}><td><strong>{client.name || "Unnamed client"}</strong></td><td>{client.email || "Not provided"}</td><td>{client.role}</td><td>{formatDate(client.createdAt)}</td><td>{client.role !== "user" ? "" : client.submittedAt ? `Submitted ${formatDate(client.submittedAt)}` : "Not submitted"}</td><td>{formatDate(client.lastSignInAt)}</td><td className="admin-actions">{client.role === "user" && <button type="button" className="gold-button" disabled={selectClient.isPending} onClick={() => openFile(client.id)}><FolderOpen />Open file</button>}<button type="button" className="outline-button" disabled={resetPassword.isPending} onClick={() => { if (confirm(`Issue a new temporary password for ${client.email ?? client.name}? Their current password stops working.`)) resetPassword.mutate({ userId: client.id }); }}><KeyRound />Reset password</button>{client.role === "user" && <button type="button" className="outline-button danger" disabled={deleteClient.isPending} onClick={() => { setCleanup(""); setTyped(""); setPendingDelete(client); }}><Trash2 />Delete client</button>}</td></tr>)}</tbody></table></div>
      <div className="admin-maintenance"><h3>Leftover records</h3>{orphans.isLoading ? <p>Checking…</p> : !orphans.data?.total ? <p>No records left behind by deleted accounts.</p> : <>
        <p>{orphans.data.total} record{orphans.data.total === 1 ? "" : "s"} belong to accounts that were deleted: {orphans.data.tables.map((t) => `${t.table} (${t.rows})`).join(", ")}.</p>
        {confirmLeftovers ? <div className="confirm-panel" role="alertdialog" aria-label="Confirm delete leftovers"><p><strong>Permanently delete these {orphans.data.total} leftover records and their files?</strong> This cannot be undone.</p><div className="confirm-actions"><button type="button" className="outline-button danger" disabled={removeOrphans.isPending} onClick={() => removeOrphans.mutate()}><Trash2 />{removeOrphans.isPending ? "Deleting…" : "Yes, delete leftovers"}</button><button type="button" className="text-switch" onClick={() => setConfirmLeftovers(false)}>Cancel</button></div></div>
          : <button type="button" className="outline-button" onClick={() => { setCleanup(""); setConfirmLeftovers(true); }}><Trash2 />Delete leftovers</button>}</>}{cleanup && <p className="form-message" role="status">{cleanup}</p>}</div></section>}
  </>;
}
