import { useState } from "react";
import { Link } from "react-router";
import { Camera, FileUp, KeyRound, UserPlus } from "lucide-react";
import { SERVICE_AREAS, SERVICE_INTERESTS } from "@contracts/portal";
import { trpc } from "@/providers/trpc";
import { PageTitle } from "@/components/PortalComponents";

/** Back office: start a new client's file (their own account), then upload their documents for the AI agent. */
export default function NewClientPage() {
  const utils = trpc.useUtils();
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", address: "", state: "FL" as "FL" | "CA", county: "Miami-Dade", serviceInterest: SERVICE_INTERESTS[0] as string });
  const [message, setMessage] = useState("");
  const create = trpc.office.newClient.useMutation({
    onSuccess: async () => { setMessage(""); await utils.invalidate(); },
    onError: (e) => setMessage(e.message),
  });
  const counties = SERVICE_AREAS.find((a) => a.state === form.state)?.counties ?? [];
  const done = create.data;

  if (done) return <>
    <PageTitle eyebrow="BACK OFFICE · NEW CLIENT" title={`${form.fullName}'s file is open`} description="The client has their own account and file, so nothing mixes with another client. Next, add their documents, then send them to the AI agent." />
    <section className="new-client-done">
      <div className="new-client-login"><KeyRound aria-hidden="true" /><div><strong>Their sign-in</strong><p>Email: {done.email}<br />Temporary password: <code>{done.temporaryPassword}</code></p><small>Give these to the client in person or by phone; they can change the password under Account. This password is shown only once.</small></div></div>
      <div className="form-actions">
        <Link className="gold-button" to="/office/intake?tab=upload"><FileUp />Upload their documents</Link>
        <Link className="outline-button" to="/office/intake?tab=scan"><Camera />Scan their documents</Link>
      </div>
      <p className="muted-copy">After uploading, press <strong>Send to the AI agent</strong> at the bottom of the page. The agent files the evidence, loads the credit reports into the audit, drafts the letters and logs certified-mail numbers.</p>
      <button type="button" className="text-switch" onClick={() => { create.reset(); setForm({ fullName: "", email: "", phone: "", address: "", state: "FL", county: "Miami-Dade", serviceInterest: SERVICE_INTERESTS[0] }); }}><UserPlus />Start another new client</button>
    </section>
  </>;

  return <>
    <PageTitle eyebrow="BACK OFFICE · NEW CLIENT" title="New client" description="Every client gets their own account and file, so their documents, letters and evidence never mix with another client's. Fill this in, then upload their documents." />
    <form className="form-layout" onSubmit={(e) => { e.preventDefault(); create.mutate({ ...form, phone: form.phone || undefined, address: form.address || undefined }); }}>
      <section className="form-section"><div><span>01</span><h2>Client details</h2></div><div className="field-grid">
        <label className="field-wide">Full name<input required minLength={2} maxLength={160} autoComplete="off" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></label>
        <label>Email<input required type="email" maxLength={320} autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
        <label>Phone number<input type="tel" maxLength={40} autoComplete="off" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
        <label className="field-wide">Mailing address<input maxLength={300} autoComplete="off" placeholder="Street, city, state, ZIP" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
        <label>State<select value={form.state} onChange={(e) => { const state = e.target.value as "FL" | "CA"; setForm({ ...form, state, county: SERVICE_AREAS.find((a) => a.state === state)!.counties[0] }); }}><option value="FL">Florida</option><option value="CA">California</option></select></label>
        <label>County<select value={form.county} onChange={(e) => setForm({ ...form, county: e.target.value })}>{counties.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field-wide">Primary concern<select value={form.serviceInterest} onChange={(e) => setForm({ ...form, serviceInterest: e.target.value })}>{SERVICE_INTERESTS.map((s) => <option key={s}>{s}</option>)}</select></label>
      </div></section>
      {message && <p className="form-message" role="status">{message}</p>}
      <div className="form-actions"><button type="submit" className="gold-button" disabled={create.isPending}><UserPlus />{create.isPending ? "Creating…" : "Create client and open file"}</button></div>
    </form>
  </>;
}
