import { useState } from "react";
import { Check, CircleAlert, FileUp, Save, Send } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { DOCUMENT_CATEGORIES, SERVICE_AREAS, SERVICE_INTERESTS } from "@contracts/portal";
import { trpc } from "@/providers/trpc";
import { useAuth } from "@/hooks/useAuth";
import { LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { Tabs } from "@/components/ModuleKit";
import { IntakeModule, type IntakeTab } from "@/components/IntakeModule";
import { Scanner } from "@/components/scanner/Scanner";
import { fileToBase64 } from "@/lib/files";
import { formatDate } from "@/lib/format";

type IntakeProfile = {
  fullName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  state: string | null;
  county: string | null;
  serviceInterest: string | null;
  contactPreference: string | null;
  intakeNotes: string | null;
  submittedAt?: Date | string | null;
};

type ContactPreference = "Email" | "Phone" | "Text" | "Secure message";

type Tab = "contact" | "upload" | "scan" | IntakeTab;

/**
 * Client intake. Clients fill in their contact details, upload or scan their documents, and press Submit, which sends
 * the file to the back office and has the AI agent read the documents. In the back office (`office`), staff also see
 * the case questionnaire, extraction sheets, master timeline and routing for the selected client.
 */
export default function IntakePage({ office = false }: { office?: boolean }) {
  const { data, isLoading, error } = trpc.portal.dashboard.useQuery();
  const intake = trpc.intake.load.useQuery();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab | null) ?? "contact";
  const setTab = (next: Tab) => setParams(next === "contact" ? {} : { tab: next }, { replace: true });
  if (isLoading) return <LoadingPanel />;
  if (error) return <div className="error-panel">The intake could not be loaded. Refresh the page or contact support.</div>;
  const i = intake.data;
  // Clients see a clean slate after Submit: documents already sent stay in the back office, out of their list.
  const sentAt = data?.profile?.submittedAt ? new Date(data.profile.submittedAt).getTime() : 0;
  const fresh = (data?.documents ?? []).filter((d) => new Date(d.createdAt).getTime() > sentAt);
  const sent = (data?.documents.length ?? 0) - fresh.length;
  const tabs: Array<{ value: Tab; label: string; count?: number }> = [
    { value: "contact", label: "Contact" },
    ...(office ? [{ value: "questionnaire" as const, label: "Case questionnaire" }] : []),
    { value: "upload", label: "Upload documents", count: (office ? data?.documents.length : fresh.length) || undefined },
    { value: "scan", label: "Scan documents" },
    ...(office ? [
      { value: "sheets" as const, label: "Extraction sheets", count: i?.sheets.length },
      { value: "timeline" as const, label: "Master timeline", count: i?.timeline.length },
      { value: "routing" as const, label: "Routing", count: i ? i.routes.filter((r) => r.urgent).length || undefined : undefined },
    ] : []),
  ];
  const shown: Tab = tabs.some((t) => t.value === tab) ? tab : "contact";
  return <>
    {office
      ? <PageTitle eyebrow="BACK OFFICE · INTAKE REVIEW" title="Intake review" description="The client's contact details, questionnaire and scanned documents, plus the extraction sheets, master timeline and routing built from them." />
      : <PageTitle eyebrow="CLIENT INTAKE" title="Tell us what brings you here." description="1. Fill in your contact details. 2. Upload your PDFs or scan your papers. 3. Press Submit. Your file goes to our back office, where it is reviewed. Do not enter a full Social Security number." />}
    <Tabs<Tab> value={shown} onChange={setTab} tabs={tabs} />
    {shown === "contact" ? <IntakeForm profile={data?.profile} onSaved={office ? undefined : () => setTab("upload")} />
      : shown === "upload" ? <UploadToFile office={office} sentAt={office ? 0 : sentAt} sent={office ? 0 : sent} />
      : shown === "scan" ? <ScanToFile office={office} />
      : <IntakeModule tab={shown} />}
    <SubmitPanel profile={data?.profile} documents={fresh.length} sent={sent} office={office} />
  </>;
}

const MAX_UPLOAD = 15 * 1024 * 1024;

/** Upload PDFs or photos from the device; each file goes to the client's documents. */
function UploadToFile({ office, sentAt, sent }: { office: boolean; sentAt: number; sent: number }) {
  const utils = trpc.useUtils();
  const docs = trpc.portal.listDocuments.useQuery();
  const [category, setCategory] = useState<string>("other");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const upload = trpc.portal.uploadDocument.useMutation();
  async function send(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    const notSent: string[] = [];
    let sent = 0;
    for (const f of Array.from(files)) {
      setMessage(`Uploading ${f.name}…`);
      if (f.size > MAX_UPLOAD) { notSent.push(`${f.name} (over 15 MB)`); continue; }
      try {
        await upload.mutateAsync({ name: f.name, contentBase64: await fileToBase64(f), contentType: f.type || undefined, category });
        sent++;
      } catch (e) {
        notSent.push(`${f.name} (${e instanceof Error ? e.message : "failed"})`);
      }
    }
    await Promise.all([utils.portal.listDocuments.invalidate(), utils.portal.dashboard.invalidate()]);
    setBusy(false);
    setMessage(`${sent} file${sent === 1 ? "" : "s"} uploaded.${notSent.length ? ` Not uploaded: ${notSent.join("; ")}.` : ""}${!office && sent ? " Press Submit below when you're done." : ""}`);
  }
  const shownDocs = (docs.data ?? []).filter((d) => new Date(d.createdAt).getTime() > sentAt);
  return <section className="upload-panel">
    <label className="scan-category">What is this document?<select value={category} onChange={(e) => setCategory(e.target.value)}>{DOCUMENT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
    <label className={`upload-drop ${busy ? "busy" : ""}`}>
      <FileUp aria-hidden="true" />
      <strong>{busy ? "Uploading…" : "Choose PDF files or photos"}</strong>
      <small>PDF, JPG, PNG · up to 15 MB each · you can pick several</small>
      <input type="file" accept="application/pdf,image/*" multiple disabled={busy} onChange={(e) => { void send(e.target.files); e.target.value = ""; }} />
    </label>
    {message && <p className="form-message" role="status">{message}</p>}
    <h3 className="upload-list-title">{office ? "This client's documents" : sent ? "New documents" : "Your documents"}</h3>
    {sent > 0 && <p className="muted-copy">{sent} document{sent === 1 ? " was" : "s were"} already sent to our back office. Only new uploads are listed here.</p>}
    {shownDocs.length === 0 ? <p className="muted-copy">{sent ? "No new documents yet." : "No documents yet."}</p>
      : <ul className="upload-list">{shownDocs.map((d) => <li key={d.id}><span>{d.fileName}</span><small>{d.folder} · {formatDate(d.createdAt)}</small></li>)}</ul>}
  </section>;
}

/** Client only: checks the file is ready and sends it to the back office and the AI agent. */
function SubmitPanel({ profile, documents, sent, office }: { profile?: IntakeProfile | null; documents: number; sent: number; office: boolean }) {
  const utils = trpc.useUtils();
  const [message, setMessage] = useState("");
  const navigate = useNavigate();
  const signOut = trpc.auth.logout.useMutation();
  const submit = trpc.agent.submit.useMutation({
    onSuccess: async (r) => {
      await utils.portal.dashboard.invalidate();
      if (office) { setMessage(r.agent ? `Sent. The AI agent is reading ${r.unread} new document${r.unread === 1 ? "" : "s"}; open AI agent to follow it.` : r.unread ? "Marked as submitted. The AI agent is not set up on this server." : "Marked as submitted. No new documents to read."); return; }
      // Sign the client out so the next person on this phone or computer starts with a blank form.
      setMessage("Submitted. Signing you out…");
      try { await signOut.mutateAsync(); } catch { /* the Sent page still shows; the session ends when it expires */ }
      await utils.invalidate();
      navigate(`/submitted?n=${r.unread}`, { replace: true });
    },
    onError: (e) => setMessage(e.message),
  });
  // Staff can send a file with just the name and service area; clients fill in every contact detail.
  const contactDone = office ? Boolean(profile?.fullName && profile.state && profile.county) : Boolean(profile?.fullName && profile.email && profile.phone && profile.address && profile.state && profile.county);
  return <section className="submit-panel" aria-label={office ? "Send to the AI agent" : "Submit your intake"}>
    <h2>{office ? "Send to the AI agent" : "Submit to our back office"}</h2>
    <ul>
      <li className={contactDone ? "done" : ""}>{contactDone ? <Check /> : <CircleAlert />}Contact details: {contactDone ? "saved" : "fill in and save name, email, phone, address, state and county"}</li>
      <li className={documents || sent ? "done" : ""}>{documents || sent ? <Check /> : <CircleAlert />}Documents: {documents ? `${documents} new, ready to send` : sent ? `${sent} already sent (add more if you have them)` : "none yet (upload or scan them)"}</li>
    </ul>
    {profile?.submittedAt && <p className="muted-copy">Last submitted {formatDate(profile.submittedAt)}.</p>}
    {message && <p className="form-message" role="status">{message}</p>}
    <button type="button" className="gold-button" disabled={submit.isPending || !contactDone} onClick={() => { setMessage(""); submit.mutate(); }}><Send />{submit.isPending ? "Sending…" : office ? "Send to the AI agent" : profile?.submittedAt ? "Submit again" : "Submit"}</button>
    {!office && <p className="submit-note">Reputation Tenability is not a law firm. Submitting does not create an attorney-client relationship or guarantee any outcome. Staff review everything, including any AI-assisted summaries. After you submit you are signed out for your privacy.</p>}
  </section>;
}

/** The scanner, filing each finished scan to the client's documents for staff review. */
function ScanToFile({ office }: { office: boolean }) {
  const utils = trpc.useUtils();
  const [category, setCategory] = useState<string>("other");
  const [message, setMessage] = useState("");
  const upload = trpc.portal.uploadDocument.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.portal.listDocuments.invalidate(), utils.portal.dashboard.invalidate()]);
      setMessage(office ? "Scan filed to this client's documents." : "Scan saved to your file. Press Submit below when you're done.");
    },
    onError: (e) => setMessage(e.message),
  });
  async function file(scan: File) {
    setMessage("Sending…");
    try {
      upload.mutate({ name: scan.name, contentBase64: await fileToBase64(scan), contentType: scan.type || "application/pdf", category });
    } catch {
      setMessage("The scan could not be read. Try again.");
    }
  }
  return <section className="scanner-panel">
    <label className="scan-category">What is this document?<select value={category} onChange={(e) => setCategory(e.target.value)}>{DOCUMENT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
    {message && <p className="form-message" role="status">{message}</p>}
    <Scanner useLabel={upload.isPending ? "Sending…" : office ? "File to this client" : "Send to my file"} onUse={(f) => { void file(f); }} onError={setMessage} />
    {!office && <p className="scanner-footnote">On Android, the <Link to="/app">RT Scanner app</Link> does the same on your phone.</p>}
  </section>;
}

function IntakeForm({ profile, onSaved }: { profile?: IntakeProfile | null; onSaved?: () => void }) {
  const utils = trpc.useUtils();
  const { user } = useAuth();
  const account = user?.officeClient ?? user; // in the back office, the picked client's account
  const [form, setForm] = useState(() => ({
    fullName: profile?.fullName || account?.name || "",
    email: profile?.email || account?.email || "",
    phone: profile?.phone ?? "",
    address: profile?.address ?? "",
    state: (profile?.state === "CA" ? "CA" : "FL") as "FL" | "CA",
    county: profile?.county || "Miami-Dade",
    serviceInterest: profile?.serviceInterest || SERVICE_INTERESTS[0] as string,
    contactPreference: (["Email", "Phone", "Text", "Secure message"].includes(profile?.contactPreference ?? "") ? profile?.contactPreference : "Secure message") as ContactPreference,
    intakeNotes: profile?.intakeNotes ?? "",
  }));
  const [message, setMessage] = useState("");
  const saveIntake = trpc.portal.saveIntake.useMutation({
    onSuccess: async () => {
      await utils.portal.dashboard.invalidate();
      setMessage("Saved.");
      onSaved?.();
    },
    onError: (error) => setMessage(error.message),
  });

  const counties = SERVICE_AREAS.find((area) => area.state === form.state)?.counties ?? [];

  function save() {
    setMessage("");
    saveIntake.mutate(form);
  }

  return <>
    <form className="form-layout" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <section className="form-section"><div><span>01</span><h2>Contact and location</h2></div><div className="field-grid">
        <label className="field-wide">Full name<input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoComplete="name" required maxLength={160} /></label>
        <label>Email<input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" autoComplete="email" required maxLength={320} /></label>
        <label>Phone number<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} type="tel" autoComplete="tel" required maxLength={40} /></label>
        <label className="field-wide">Mailing address<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} autoComplete="street-address" required maxLength={300} placeholder="Street, city, state, ZIP" /></label>
        <label>Preferred contact<select value={form.contactPreference} onChange={(e) => setForm({ ...form, contactPreference: e.target.value as ContactPreference })}><option>Secure message</option><option>Email</option><option>Phone</option><option>Text</option></select></label>
        <label>State<select value={form.state} onChange={(e) => { const state = e.target.value as "FL" | "CA"; setForm({ ...form, state, county: SERVICE_AREAS.find((area) => area.state === state)!.counties[0] }); }}><option value="FL">Florida</option><option value="CA">California</option></select></label>
        <label>County<select value={form.county} onChange={(e) => setForm({ ...form, county: e.target.value })}>{counties.map((county) => <option key={county}>{county}</option>)}</select></label>
      </div></section>
      <section className="form-section"><div><span>02</span><h2>Type of assistance</h2></div><div className="field-grid">
        <label className="field-wide">Primary concern<select value={form.serviceInterest} onChange={(e) => setForm({ ...form, serviceInterest: e.target.value })}>{SERVICE_INTERESTS.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="field-wide">What happened?<textarea value={form.intakeNotes} onChange={(e) => setForm({ ...form, intakeNotes: e.target.value })} rows={7} placeholder="List the companies involved, documents you received, and any dates you want staff to review. Do not guess at legal deadlines." /></label>
      </div></section>
            {message && <p className="form-message" role="status">{message}</p>}
      <div className="form-actions"><button type="submit" className="gold-button" disabled={saveIntake.isPending}><Save />{saveIntake.isPending ? "Saving…" : onSaved ? "Save and continue" : "Save"}</button></div>
    </form>
  </>;
}
