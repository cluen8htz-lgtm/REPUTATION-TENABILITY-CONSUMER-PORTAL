import { useState } from "react";
import { Check, Save } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { DOCUMENT_CATEGORIES, SERVICE_AREAS, SERVICE_INTERESTS } from "@contracts/portal";
import { trpc } from "@/providers/trpc";
import { useAuth } from "@/hooks/useAuth";
import { LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { Tabs } from "@/components/ModuleKit";
import { IntakeModule, type IntakeTab } from "@/components/IntakeModule";
import { Scanner } from "@/components/scanner/Scanner";
import { fileToBase64 } from "@/lib/files";

type IntakeProfile = {
  fullName: string | null;
  email: string | null;
  phone: string | null;
  state: string | null;
  county: string | null;
  serviceInterest: string | null;
  contactPreference: string | null;
  intakeNotes: string | null;
};

type ContactPreference = "Email" | "Phone" | "Text" | "Secure message";

type Tab = "contact" | "scan" | IntakeTab;

/**
 * Client intake. Clients see their contact details, the case questionnaire and the document scanner (scans are filed
 * to their record for staff). In the back office (`office`), staff also see the extraction sheets, master timeline
 * and routing for the selected client.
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
  const tabs: Array<{ value: Tab; label: string; count?: number }> = [
    { value: "contact", label: "Contact" },
    { value: "questionnaire", label: "Case questionnaire" },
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
      : <PageTitle eyebrow="CLIENT INTAKE" title="Tell us what brings you here." description="Start with your contact details, then the case questionnaire. Scan or upload your papers under Scan documents; they go straight to your file for staff review. Do not enter a full Social Security number." />}
    <Tabs<Tab> value={shown} onChange={setTab} tabs={tabs} />
    {shown === "contact" ? <IntakeForm profile={data?.profile} />
      : shown === "scan" ? <ScanToFile office={office} />
      : <IntakeModule tab={shown} />}
  </>;
}

/** The scanner, filing each finished scan to the client's documents for staff review. */
function ScanToFile({ office }: { office: boolean }) {
  const utils = trpc.useUtils();
  const [category, setCategory] = useState<string>("other");
  const [message, setMessage] = useState("");
  const upload = trpc.portal.uploadDocument.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.portal.listDocuments.invalidate(), utils.portal.dashboard.invalidate()]);
      setMessage(office ? "Scan filed to this client's documents." : "Scan sent to your file. Staff will review it.");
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

function IntakeForm({ profile }: { profile?: IntakeProfile | null }) {
  const utils = trpc.useUtils();
  const { user } = useAuth();
  const account = user?.officeClient ?? user; // in the back office, the picked client's account
  const [form, setForm] = useState(() => ({
    fullName: profile?.fullName || account?.name || "",
    email: profile?.email || account?.email || "",
    phone: profile?.phone ?? "",
    state: (profile?.state === "CA" ? "CA" : "FL") as "FL" | "CA",
    county: profile?.county || "Miami-Dade",
    serviceInterest: profile?.serviceInterest || SERVICE_INTERESTS[0] as string,
    contactPreference: (["Email", "Phone", "Text", "Secure message"].includes(profile?.contactPreference ?? "") ? profile?.contactPreference : "Secure message") as ContactPreference,
    intakeNotes: profile?.intakeNotes ?? "",
  }));
  const [message, setMessage] = useState("");
  const saveIntake = trpc.portal.saveIntake.useMutation({
    onSuccess: async (_, variables) => {
      await utils.portal.dashboard.invalidate();
      setMessage(variables.intakeCompleted ? "Intake submitted. Next: answer the case questionnaire and scan your documents." : "Draft saved securely. Return whenever you are ready.");
    },
    onError: (error) => setMessage(error.message),
  });

  const counties = SERVICE_AREAS.find((area) => area.state === form.state)?.counties ?? [];

  function save(intakeCompleted: boolean) {
    setMessage("");
    saveIntake.mutate({ ...form, intakeCompleted });
  }

  return <>
    <form className="form-layout" onSubmit={(event) => { event.preventDefault(); save(true); }}>
      <section className="form-section"><div><span>01</span><h2>Contact and location</h2></div><div className="field-grid">
        <label className="field-wide">Full name<input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoComplete="name" required maxLength={160} /></label>
        <label>Email<input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" autoComplete="email" required maxLength={320} /></label>
        <label>Phone number<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} type="tel" autoComplete="tel" required maxLength={40} /></label>
        <label>Preferred contact<select value={form.contactPreference} onChange={(e) => setForm({ ...form, contactPreference: e.target.value as ContactPreference })}><option>Secure message</option><option>Email</option><option>Phone</option><option>Text</option></select></label>
        <label>State<select value={form.state} onChange={(e) => { const state = e.target.value as "FL" | "CA"; setForm({ ...form, state, county: SERVICE_AREAS.find((area) => area.state === state)!.counties[0] }); }}><option value="FL">Florida</option><option value="CA">California</option></select></label>
        <label>County<select value={form.county} onChange={(e) => setForm({ ...form, county: e.target.value })}>{counties.map((county) => <option key={county}>{county}</option>)}</select></label>
      </div></section>
      <section className="form-section"><div><span>02</span><h2>Type of assistance</h2></div><div className="field-grid">
        <label className="field-wide">Primary concern<select value={form.serviceInterest} onChange={(e) => setForm({ ...form, serviceInterest: e.target.value })}>{SERVICE_INTERESTS.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="field-wide">What happened?<textarea value={form.intakeNotes} onChange={(e) => setForm({ ...form, intakeNotes: e.target.value })} rows={7} placeholder="List the companies involved, documents you received, and any dates you want staff to review. Do not guess at legal deadlines." /></label>
      </div></section>
      <div className="form-consent"><p>Submitting this form does not create an attorney-client relationship or guarantee services or outcomes. Court deadlines must be verified independently.</p></div>
      {message && <p className="form-message" role="status">{message}</p>}
      <div className="form-actions"><button type="button" className="outline-button" disabled={saveIntake.isPending} onClick={() => save(false)}><Save />Save draft</button><button type="submit" className="gold-button" disabled={saveIntake.isPending}><Check />{saveIntake.isPending ? "Saving…" : "Complete intake"}</button></div>
    </form>
  </>;
}
