import { useState } from "react";
import { Check, Save } from "lucide-react";
import { useNavigate } from "react-router";
import { SERVICE_AREAS, SERVICE_INTERESTS } from "@contracts/portal";
import { trpc } from "@/providers/trpc";
import { LoadingPanel, PageTitle } from "@/components/PortalComponents";
import { Tabs } from "@/components/ModuleKit";
import { IntakeModule, type IntakeTab } from "@/components/IntakeModule";

type IntakeProfile = {
  phone: string | null;
  state: string | null;
  county: string | null;
  serviceInterest: string | null;
  contactPreference: string | null;
  intakeNotes: string | null;
};

type ContactPreference = "Email" | "Phone" | "Text" | "Secure message";

type Tab = "contact" | IntakeTab;

/** My intake: the contact form plus the workspace Intake module (questionnaire, extraction sheets, timeline, routing). */
export default function IntakePage() {
  const { data, isLoading, error } = trpc.portal.dashboard.useQuery();
  const intake = trpc.intake.load.useQuery();
  const [tab, setTab] = useState<Tab>("contact");
  if (isLoading) return <LoadingPanel />;
  if (error) return <div className="error-panel">Your intake could not be loaded. Refresh the page or contact support.</div>;
  const i = intake.data;
  return <>
    <PageTitle eyebrow="SECURE INTAKE · STAGE 01" title="Tell us what brings you here." description="Start with your contact details, then the case questionnaire. Make an extraction sheet for each document; the master timeline and routing build themselves. Do not enter a full Social Security number." />
    <Tabs<Tab> value={tab} onChange={setTab} tabs={[
      { value: "contact", label: "Contact" },
      { value: "questionnaire", label: "Case questionnaire" },
      { value: "sheets", label: "Extraction sheets", count: i?.sheets.length },
      { value: "timeline", label: "Master timeline", count: i?.timeline.length },
      { value: "routing", label: "Routing", count: i ? i.routes.filter((r) => r.urgent).length || undefined : undefined },
    ]} />
    {tab === "contact" ? <IntakeForm profile={data?.profile} /> : <IntakeModule tab={tab} />}
  </>;
}

function IntakeForm({ profile }: { profile?: IntakeProfile | null }) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const [form, setForm] = useState(() => ({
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
      if (variables.intakeCompleted) navigate("/portal");
      else setMessage("Draft saved securely. Return whenever you are ready.");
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
        <label>Phone number<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} type="tel" autoComplete="tel" /></label>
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
