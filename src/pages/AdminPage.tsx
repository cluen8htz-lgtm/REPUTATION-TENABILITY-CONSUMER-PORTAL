import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Archive, ArchiveRestore, BookPlus, Check, Download, FileCheck2, FolderOpen, History, KeyRound, Scale, ShieldOff, Trash2, UserPlus, Users } from "lucide-react";
import { useSelectClient } from "@/hooks/useSelectClient";
import { useAuth } from "@/hooks/useAuth";
import { trpc } from "@/providers/trpc";
import { EmptyState, LoadingPanel, PageTitle, StatusBadge } from "@/components/PortalComponents";
import { formatDate } from "@/lib/format";

type AdminTab = "documents" | "cases" | "clients" | "activity";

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
  const [message, setMessage] = useState("");
  const [openingId, setOpeningId] = useState<number | null>(null);

  const review = trpc.portal.adminReviewDocument.useMutation({
    onSuccess: async () => {
      await utils.portal.adminOverview.invalidate();
      setMessage("Document marked reviewed. The summary is now visible in the client’s file cabinet.");
    },
    onError: (error) => setMessage(error.message),
  });

  const [invite, setInvite] = useState({ name: "", email: "", role: "user" as "user" | "admin" });
  const [issued, setIssued] = useState<{ email: string | null; temporaryPassword: string } | null>(null);
  const inviteClient = trpc.auth.inviteClient.useMutation({
    onSuccess: async (result) => { setIssued(result); setInvite({ name: "", email: "", role: "user" }); await utils.portal.adminOverview.invalidate(); },
    onError: (error) => setMessage(error.message),
  });
  const auditLog = trpc.office.auditLog.useQuery({ limit: 200 }, { enabled: user?.role === "admin" && tab === "activity" });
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
  const afterRetention = async (text: string) => { setMessage(text); await utils.portal.adminOverview.invalidate(); };
  const closeFile = trpc.office.closeFile.useMutation({ onSuccess: (r) => afterRetention(r.legalHold ? `File closed. It is on legal hold, so it won't be deleted while the hold stays on.` : `File closed. Everything in it will be deleted automatically on ${formatDate(r.deletionDue)} (${r.retentionDays} days) unless you reopen it.`), onError: (error) => setMessage(error.message) });
  const reopenFile = trpc.office.reopenFile.useMutation({ onSuccess: () => afterRetention("File reopened. Automatic deletion is cancelled."), onError: (error) => setMessage(error.message) });
  const setLegalHold = trpc.office.setLegalHold.useMutation({ onSuccess: (r) => afterRetention(r.legalHold ? "Legal hold on: this file won't be deleted automatically." : "Legal hold off."), onError: (error) => setMessage(error.message) });
  const resetPassword = trpc.auth.resetClientPassword.useMutation({ onSuccess: setIssued, onError: (error) => setMessage(error.message) });
  const resetTwoFactor = trpc.auth.resetClientTwoFactor.useMutation({ onSuccess: async (r) => { setMessage(`Two-factor sign-in turned off for ${r.email ?? "that account"}.`); await utils.portal.adminOverview.invalidate(); }, onError: (error) => setMessage(error.message) });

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
    <PageTitle eyebrow="BACK OFFICE · AUTHORIZED STAFF ONLY" title="Clients" description="Open a client's file to work on their overview, intake, cases, documents, billing errors, credit report audit and disputes. Review uploads and write factual client-facing summaries. Video classes are published from Video classes in the menu. Review does not establish legal conclusions or guarantee an outcome." />

    <section className="admin-metrics" aria-label="Staff overview"><div><span>PENDING REVIEW</span><strong>{pendingCount}</strong></div><div><span>CLIENT ACCOUNTS</span><strong>{data.clients.length}</strong></div><div><span>CASE RECORDS</span><strong>{data.cases.length}</strong></div></section>
    {message && <p className="form-message" role="status">{message}</p>}

    <div className="admin-tabs" role="tablist" aria-label="Staff records">
      <button role="tab" aria-selected={tab === "clients"} className={tab === "clients" ? "active" : ""} onClick={() => setTab("clients")}><Users />Clients</button>
      <button role="tab" aria-selected={tab === "documents"} className={tab === "documents" ? "active" : ""} onClick={() => setTab("documents")}><FileCheck2 />Documents</button>
      <button role="tab" aria-selected={tab === "cases"} className={tab === "cases" ? "active" : ""} onClick={() => setTab("cases")}><BookPlus />Cases</button>
      <button role="tab" aria-selected={tab === "activity"} className={tab === "activity" ? "active" : ""} onClick={() => setTab("activity")}><History />Staff activity</button>
    </div>

    {tab === "documents" && <section className="admin-section">
      <div className="admin-section-heading"><div><h2>Document review queue</h2><p>Summaries should describe the document and organizing steps, not promise an outcome.</p></div><select aria-label="Filter review queue" value={docFilter} onChange={(event) => setDocFilter(event.target.value)}><option value="pending">Pending</option><option value="reviewed">Reviewed</option><option value="all">All documents</option></select></div>
      {documents.length === 0 ? <EmptyState title="No documents in this view" text="New client uploads will appear here for authorized staff review." /> : <div className="review-list">{documents.map((item) => {
        const owner = clientsById.get(item.userId);
        const summary = summaries[item.id] ?? item.staffSummary ?? "";
        return <article className="review-card" key={item.id}><div className="review-card-heading"><div><StatusBadge status={item.reviewStatus} /><h3>{item.fileName}</h3><p>{owner?.name || owner?.email || `Client #${item.userId}`} · {item.folder} · {formatDate(item.createdAt)}</p></div><button className="outline-button" type="button" onClick={() => openDocument(item.id)} disabled={openingId === item.id}><Download />{openingId === item.id ? "Opening…" : "Open original"}</button></div><label>Client-facing staff summary<textarea rows={4} value={summary} onChange={(event) => setSummaries({ ...summaries, [item.id]: event.target.value })} placeholder="Example: This upload is a periodic billing statement dated… Compare the balance and transactions with the prior statement. No legal deadline has been verified from this document." /></label><div className="review-card-footer"><small>Do not state that accurate information will be removed or that a debt is eliminated.</small><button className="gold-button" type="button" disabled={review.isPending || summary.trim().length < 3} onClick={() => review.mutate({ id: item.id, staffSummary: summary.trim() })}><Check />{review.isPending ? "Saving…" : "Save and mark reviewed"}</button></div></article>;
      })}</div>}
    </section>}


    {tab === "cases" && <section className="admin-section"><div className="admin-section-heading"><div><h2>Client-entered case records</h2><p>Dates and allegations are client-supplied until independently reviewed.</p></div></div>{data.cases.length === 0 ? <EmptyState title="No case records" text="Client-entered court records will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Client</th><th>Case</th><th>Court / number</th><th>Date to verify</th><th>Status</th></tr></thead><tbody>{data.cases.map((item) => <tr key={item.id}><td>{clientsById.get(item.userId)?.name || `Client #${item.userId}`}</td><td><strong>{item.title}</strong><small>{item.plaintiff} v. {item.defendant}</small></td><td>{item.court || "Not entered"}<small>{item.caseNumber || "No case number"}</small></td><td>{formatDate(item.nextDeadline)}<small>{item.deadlineLabel || "Unverified entry"}</small></td><td><StatusBadge status={item.status} /></td></tr>)}</tbody></table></div>}</section>}

    {tab === "activity" && <section className="admin-section"><div className="admin-section-heading"><div><h2>Staff activity</h2><p>Every change staff make and every file staff open, newest first (last 200). Entries can't be edited or deleted.</p></div></div>
      {auditLog.isLoading ? <p>Loading…</p> : !auditLog.data?.length ? <EmptyState title="No staff activity yet" text="Opening a client's file, resetting a password or downloading a document will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>When</th><th>Staff</th><th>Action</th><th>Client</th><th>Details</th></tr></thead><tbody>{auditLog.data.map((entry) => <tr key={entry.id}><td>{new Date(entry.createdAt).toLocaleString()}</td><td>{entry.staffName}</td><td><strong>{entry.label}</strong>{entry.label !== entry.action && <small>{entry.action}</small>}</td><td>{entry.clientName ?? "—"}</td><td>{[entry.detail, entry.targetType && entry.targetId ? `${entry.targetType} #${entry.targetId}` : null, entry.ip].filter(Boolean).join(" · ") || "—"}</td></tr>)}</tbody></table></div>}
    </section>}

    {tab === "clients" && <section className="admin-section"><div className="admin-section-heading"><div><h2>Client accounts</h2><p>Authorized staff access only. Do not export or reuse client information for unsolicited marketing.</p></div><Link className="gold-button" to="/office/new"><UserPlus />New client</Link></div><form className="invite-form" onSubmit={(event) => { event.preventDefault(); inviteClient.mutate(invite); }}>
        <label>Client name<input required minLength={2} value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} /></label>
        <label>Email<input required type="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} /></label>
        <label>Access<select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value as "user" | "admin" })}><option value="user">Client</option><option value="admin">Staff</option></select></label>
        <button className="gold-button" disabled={inviteClient.isPending}><UserPlus />{inviteClient.isPending ? "Creating…" : "Create account"}</button>
      </form>
      {issued && <div className="temp-password" role="status"><p><strong>Temporary password for {issued.email}</strong> (shown once). Share it securely (phone or in person, not in the same email as the sign-in link). Ask the client to change it under Account after signing in.</p><code>{issued.temporaryPassword}</code><button type="button" className="outline-button" onClick={() => navigator.clipboard.writeText(issued.temporaryPassword)}>Copy</button><button type="button" className="text-switch" onClick={() => setIssued(null)}>Done</button></div>}
      {cleanup && <p className="form-message" role="status">{cleanup}</p>}
      {pendingDelete && <div className="confirm-panel" role="alertdialog" aria-label="Confirm delete client">
        <p><strong>Permanently delete {pendingDelete.name || pendingDelete.email || `Client #${pendingDelete.id}`}{pendingDelete.email ? ` (${pendingDelete.email})` : ""}?</strong> Their login, documents, letters and every record in their file are erased. This cannot be undone.</p>
        <label>Type DELETE to confirm<input autoFocus autoCapitalize="characters" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
        <div className="confirm-actions">
          <button type="button" className="outline-button danger" disabled={typed.trim().toUpperCase() !== "DELETE" || deleteClient.isPending} onClick={() => deleteClient.mutate({ clientId: pendingDelete.id, confirm: "DELETE" })}><Trash2 />{deleteClient.isPending ? "Deleting…" : "Delete permanently"}</button>
          <button type="button" className="text-switch" onClick={() => { setPendingDelete(null); setTyped(""); }}>Cancel</button>
        </div>
      </div>}
      <div className="admin-table-wrap"><table className="admin-table clients-table"><thead><tr><th>Client</th><th>Email</th><th>Role</th><th>Joined</th><th>Intake</th><th>Last sign-in</th><th>Two-factor</th><th>File</th><th></th></tr></thead><tbody>{data.clients.map((client) => <tr key={client.id}><td className="client-name"><strong>{client.name || "Unnamed client"}</strong></td><td data-label="Email">{client.email || "Not provided"}</td><td data-label="Role">{client.role}</td><td data-label="Joined">{formatDate(client.createdAt)}</td><td data-label="Intake">{client.role !== "user" ? "" : client.submittedAt ? `Submitted ${formatDate(client.submittedAt)}` : "Not submitted"}</td><td data-label="Last sign-in">{formatDate(client.lastSignInAt)}</td><td data-label="Two-factor">{client.twoFactorSince ? "On" : "Off"}</td><td data-label="File">{client.role !== "user" ? "" : <>{client.fileClosedAt ? `Closed ${formatDate(client.fileClosedAt)}` : "Open"}{client.legalHold ? <small>Legal hold</small> : client.fileClosedAt ? <small>Deletes {formatDate(new Date(new Date(client.fileClosedAt).getTime() + 90 * 86_400_000))}</small> : null}</>}</td><td className="admin-actions">{client.role === "user" && <button type="button" className="gold-button" disabled={selectClient.isPending} onClick={() => openFile(client.id)}><FolderOpen />Open file</button>}<button type="button" className="outline-button" disabled={resetPassword.isPending} onClick={() => { if (confirm(`Issue a new temporary password for ${client.email ?? client.name}? Their current password stops working.`)) resetPassword.mutate({ userId: client.id }); }}><KeyRound />Reset password</button>{client.twoFactorSince && client.id !== user?.id && <button type="button" className="outline-button" disabled={resetTwoFactor.isPending} onClick={() => { if (confirm(`Turn off two-factor sign-in for ${client.email ?? client.name}? Only do this after confirming who they are (e.g. by phone). They can turn it on again from their Account page.`)) resetTwoFactor.mutate({ userId: client.id }); }}><ShieldOff />Turn off 2FA</button>}{client.role === "user" && (client.fileClosedAt
        ? <button type="button" className="outline-button" disabled={reopenFile.isPending} onClick={() => reopenFile.mutate({ clientId: client.id })}><ArchiveRestore />Reopen file</button>
        : <button type="button" className="outline-button" disabled={closeFile.isPending} onClick={() => { if (confirm(`Close the file for ${client.name ?? client.email}? Their account, documents and records will be deleted automatically in 90 days unless you reopen it or put it on legal hold.`)) closeFile.mutate({ clientId: client.id }); }}><Archive />Close file</button>)}{client.role === "user" && <button type="button" className="outline-button" disabled={setLegalHold.isPending} onClick={() => setLegalHold.mutate({ clientId: client.id, on: !client.legalHold })}><Scale />{client.legalHold ? "Remove hold" : "Legal hold"}</button>}{client.role === "user" && <button type="button" className="outline-button danger" disabled={deleteClient.isPending} onClick={() => { setCleanup(""); setTyped(""); setPendingDelete(client); }}><Trash2 />Delete client</button>}</td></tr>)}</tbody></table></div>
      <div className="admin-maintenance"><h3>Leftover records</h3>{orphans.isLoading ? <p>Checking…</p> : !orphans.data?.total ? <p>No records left behind by deleted accounts.</p> : <>
        <p>{orphans.data.total} record{orphans.data.total === 1 ? "" : "s"} belong to accounts that were deleted: {orphans.data.tables.map((t) => `${t.table} (${t.rows})`).join(", ")}.</p>
        {confirmLeftovers ? <div className="confirm-panel" role="alertdialog" aria-label="Confirm delete leftovers"><p><strong>Permanently delete these {orphans.data.total} leftover records and their files?</strong> This cannot be undone.</p><div className="confirm-actions"><button type="button" className="outline-button danger" disabled={removeOrphans.isPending} onClick={() => removeOrphans.mutate()}><Trash2 />{removeOrphans.isPending ? "Deleting…" : "Yes, delete leftovers"}</button><button type="button" className="text-switch" onClick={() => setConfirmLeftovers(false)}>Cancel</button></div></div>
          : <button type="button" className="outline-button" onClick={() => { setCleanup(""); setConfirmLeftovers(true); }}><Trash2 />Delete leftovers</button>}</>}{cleanup && <p className="form-message" role="status">{cleanup}</p>}</div></section>}
  </>;
}
