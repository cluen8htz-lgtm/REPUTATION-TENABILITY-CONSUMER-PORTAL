/**
 * ProofOfService.tsx — Service-of-Process Register (workspace Stage 10) on the Billing error page:
 * log each certified letter, move it up the USPS status ladder, copy the service block onto the letter,
 * file the delivery confirmation (addendum) and the signed return receipt (sub-exhibit), export the register.
 */
import { useState } from "react";
import { Camera, ClipboardCopy, Download, ExternalLink, FileCheck2, Plus, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { trpc, type RouterOutputs } from "@/providers/trpc";
import { EmptyState } from "@/components/PortalComponents";
import { DeadlineChip } from "@/components/ModuleKit";
import { fileToBase64, photoToJpegBase64, todayIso } from "@/lib/files";
import {
  LETTER_TYPES, LETTER_TYPE_LABEL, SERVICE_ADDONS, SERVICE_ADDON_LABEL, SERVICE_STATUSES, SERVICE_STATUS_LABEL,
  formatTracking, isException, normalizeTracking, trackingCheckDigitOk, type LetterType, type ServiceAddon, type ServiceStatus,
} from "@contracts/service";

type Notify = (n: { tone: "info" | "success" | "warn"; text: string }) => void;
type ExhibitOption = { id: number; exhibitLabel: string; fileName: string; parentId: number | null };

function save(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copy(text: string, onNotice: Notify, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    onNotice({ tone: "success", text: `${what} copied.` });
  } catch {
    onNotice({ tone: "warn", text: "Copy was blocked by the browser. Select the text and copy it yourself." });
  }
}

const nowLocal = () => {
  const d = new Date();
  return `${todayIso()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export function ProofOfServicePanel({ exhibits, onNotice }: { exhibits: ExhibitOption[]; onNotice: Notify }) {
  const utils = trpc.useUtils();
  const register = trpc.service.register.useQuery();
  const refresh = () => Promise.all([utils.service.register.invalidate(), utils.fcba.listStatements.invalidate(), utils.fcba.listOfExhibits.invalidate()]);
  const blank = { letter: "", letterType: "fcba_billing_error" as LetterType, addressee: "", trackingNumber: "", mailedDate: todayIso(), addons: ["return_receipt"] as ServiceAddon[], letterExhibitId: "" };
  const [form, setForm] = useState(blank);
  const add = trpc.service.add.useMutation({
    onSuccess: async (r) => {
      onNotice({ tone: r.warning ? "warn" : "success", text: r.warning ?? "Certified letter added to the register. Copy its service block onto the letter before you mail it." });
      setForm(blank);
      await refresh();
    },
    onError: (e) => onNotice({ tone: "warn", text: e.message }),
  });
  const digits = normalizeTracking(form.trackingNumber);
  const topLevel = exhibits.filter((e) => !e.parentId);
  const entries = register.data?.entries ?? [];

  return <>
    <form className="inset-form evidence-violation-form" onSubmit={(e) => {
      e.preventDefault();
      add.mutate({
        letter: form.letter, letterType: form.letterType, addressee: form.addressee, trackingNumber: form.trackingNumber,
        mailedDate: form.mailedDate || undefined, addons: form.addons, letterExhibitId: form.letterExhibitId ? Number(form.letterExhibitId) : null,
      });
    }}>
      <h2>Log a certified letter</h2>
      <p className="muted-copy">Untracked means unserved: every letter goes out by certified mail with its number logged here and printed on the letter.</p>
      <div className="field-grid three-columns">
        <label>Letter<input required maxLength={255} value={form.letter} placeholder="e.g. Billing-error notice to Chase" onChange={(e) => setForm({ ...form, letter: e.target.value })} /></label>
        <label>Letter type<select value={form.letterType} onChange={(e) => setForm({ ...form, letterType: e.target.value as LetterType })}>{LETTER_TYPES.map((t) => <option key={t} value={t}>{LETTER_TYPE_LABEL[t]}</option>)}</select></label>
        <label>Letter's exhibit<select value={form.letterExhibitId} onChange={(e) => setForm({ ...form, letterExhibitId: e.target.value })}><option value="">Not filed yet</option>{topLevel.map((x) => <option key={x.id} value={x.id}>{x.exhibitLabel} · {x.fileName}</option>)}</select></label>
        <label>Certified number<input required inputMode="numeric" maxLength={40} value={form.trackingNumber} placeholder="9589 0710 5270 …" onChange={(e) => setForm({ ...form, trackingNumber: e.target.value })} /></label>
        <label>Date mailed<input type="date" max={todayIso()} value={form.mailedDate} onChange={(e) => setForm({ ...form, mailedDate: e.target.value })} /></label>
        <fieldset className="pos-addons"><legend>Extras</legend>{SERVICE_ADDONS.map((a) => <label key={a}><input type="checkbox" checked={form.addons.includes(a)} onChange={(e) => setForm({ ...form, addons: e.target.checked ? [...form.addons, a] : form.addons.filter((x) => x !== a) })} />{SERVICE_ADDON_LABEL[a]}</label>)}</fieldset>
      </div>
      <label className="wide">Addressee (name and full mailing address)<textarea required rows={2} maxLength={500} value={form.addressee} onChange={(e) => setForm({ ...form, addressee: e.target.value })} /></label>
      {digits.length >= 20 && <p className="muted-copy">{formatTracking(digits)} · {trackingCheckDigitOk(digits) ? "check digit OK" : "the last digit doesn't match the USPS check digit; compare it with your receipt"}</p>}
      <div className="form-actions"><button className="gold-button" disabled={add.isPending}><Plus />{add.isPending ? "Adding…" : "Add to register"}</button></div>
    </form>

    {(register.data?.untracked.length ?? 0) > 0 && <p className="workspace-gap"><TriangleAlert />Not served yet (no certified number logged): {register.data!.untracked.map((u) => `${u.label} · ${u.fileName}`).join("; ")}.</p>}

    {entries.length === 0 ? <EmptyState title="No certified letters yet" text="Log each letter here when you buy its certified label." /> :
      <div className="pos-list">{entries.map((e) => <ServiceEntryCard key={e.id} entry={e} exhibits={exhibits} onNotice={onNotice} />)}</div>}

    <section className="inset-form evidence-list">
      <h2>Service-of-Process Register</h2>
      <p className="muted-copy">Your proof-of-service index for motions, summary judgment and trial notebooks.</p>
      <pre className="evidence-pre">{register.isLoading ? "Loading…" : register.data?.registerText}</pre>
      <div className="form-actions">
        <button type="button" className="outline-button" disabled={!register.data} onClick={() => copy(register.data!.registerText, onNotice, "Register")}><ClipboardCopy />Copy</button>
        <button type="button" className="outline-button" disabled={!register.data} onClick={() => save("Service_of_Process_Register.txt", register.data!.registerText, "text/plain")}><Download />Download .txt</button>
        <button type="button" className="outline-button" disabled={!register.data} onClick={() => save("Service_of_Process_Register.csv", register.data!.registerCsv, "text/csv")}><Download />Download .csv</button>
      </div>
    </section>
    <p className="muted-copy">{register.data?.autoTracking
      ? "USPS tracking updates each letter automatically about every hour: the status moves on its own, and on delivery the delivery date is recorded and the USPS tracking record is filed as the delivery confirmation."
      : "Update each status from USPS tracking; automatic USPS tracking is not set up yet."} Response clocks are estimates that start on delivery; mail rules, tolling and state law can change them. Confirm with an attorney. Reputation Tenability is not a law firm.</p>
  </>;
}

type Entry = RouterOutputs["service"]["register"]["entries"][number];

/** One certified letter: status, USPS tracking, delivery clocks, and the delivery confirmation and green card filed as evidence. */
export function ServiceEntryCard({ entry: e, exhibits, onNotice }: { entry: Entry; exhibits: ExhibitOption[]; onNotice: Notify }) {
  const utils = trpc.useUtils();
  const autoTracking = trpc.service.register.useQuery().data?.autoTracking ?? false;
  const refresh = () => Promise.all([utils.service.register.invalidate(), utils.fcba.listStatements.invalidate(), utils.fcba.listOfExhibits.invalidate(), utils.audit.load.invalidate()]);
  const update = trpc.service.update.useMutation({ onSuccess: refresh, onError: (err) => onNotice({ tone: "warn", text: err.message }) });
  const remove = trpc.service.remove.useMutation({ onSuccess: refresh });
  const track = trpc.service.track.useMutation({
    onSuccess: async (r) => {
      onNotice({ tone: r.note ? "warn" : "success", text: r.note ?? (r.filed ? `USPS: ${SERVICE_STATUS_LABEL[r.status]}. Tracking record filed as ${r.filed}.` : r.changed ? `USPS: ${SERVICE_STATUS_LABEL[r.status]}.` : "No change from USPS.") });
      await refresh();
    },
    onError: (err) => onNotice({ tone: "warn", text: err.message }),
  });
  const attach = trpc.service.attachProof.useMutation({
    onSuccess: async (r) => { onNotice({ tone: "success", text: r.message }); await refresh(); },
    onError: (err) => onNotice({ tone: "warn", text: err.message }),
  });
  const [photoV, setPhotoV] = useState(0);
  const attachPhoto = trpc.service.attachLabelPhoto.useMutation({
    onSuccess: async (r) => { onNotice({ tone: r.verdict === "match" ? "success" : "warn", text: r.message }); setPhotoV(Date.now()); await refresh(); },
    onError: (err) => onNotice({ tone: "warn", text: err.message }),
  });
  const removePhoto = trpc.service.removeLabelPhoto.useMutation({ onSuccess: refresh, onError: (err) => onNotice({ tone: "warn", text: err.message }) });
  async function uploadPhoto(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return onNotice({ tone: "warn", text: "Choose a photo of the label." });
    const { base64, contentType } = await photoToJpegBase64(file);
    attachPhoto.mutate({ id: e.id, contentBase64: base64, contentType });
  }
  const topLevel = exhibits.filter((x) => !x.parentId);
  async function upload(id: number, kind: "delivery" | "receipt", file: File | undefined) {
    if (!file) return;
    if (file.size > 15_000_000) return onNotice({ tone: "warn", text: `${file.name} is larger than 15 MB.` });
    attach.mutate({ id, kind, name: file.name, contentBase64: await fileToBase64(file), contentType: file.type || undefined, docDate: todayIso() });
  }
  return <article className={`pos-card ${e.served ? "served" : isException(e.status) ? "exception" : ""}`}>
        <header>
          <div>
            <h3>{e.letter}{e.letterExhibit ? <small> · {e.letterExhibit}</small> : null}</h3>
            <p className="muted-copy">{e.letterTypeLabel} · to {e.addressee}</p>
          </div>
          <span className="pos-status">{e.served ? "SERVED" : e.statusLabel}{e.statusAt ? ` · ${e.statusAt}` : ""}</span>
        </header>
        <p className="pos-number">Certified No. {formatTracking(e.trackingNumber)} · mailed {e.mailedDate ?? "[date]"}{e.checkDigitOk ? "" : " · check this number"}</p>
        <div className="pos-block"><code>{e.serviceBlock}</code><button type="button" className="outline-button" onClick={() => copy(e.serviceBlock, onNotice, "Service block")}><ClipboardCopy />Copy for the letter</button></div>
        <div className="pos-label">
          {e.hasLabelPhoto
            ? <img src={`/api/service/${e.id}/label-photo?v=${photoV}`} alt={`Certified mail label ${formatTracking(e.trackingNumber)}`} />
            : <p className="workspace-gap"><TriangleAlert />No label photo yet. Take a photo of the sticker that goes on this envelope: it is checked against No. {formatTracking(e.trackingNumber)} and printed on the letter.</p>}
          {e.labelPhotoCheck && <p className={e.labelPhotoCheck.verdict === "match" ? "muted-copy" : "workspace-gap"}>{e.labelPhotoCheck.verdict !== "match" && <TriangleAlert />}{e.labelPhotoCheck.message}</p>}
          <div className="form-actions">
            <label className="outline-button pos-upload"><Camera />{attachPhoto.isPending ? "Checking the photo…" : e.hasLabelPhoto ? "Replace label photo" : "Add label photo"}<input type="file" accept="image/*" capture="environment" hidden disabled={attachPhoto.isPending} onChange={(ev) => { uploadPhoto(ev.target.files?.[0]); ev.target.value = ""; }} /></label>
            {e.hasLabelPhoto && <button type="button" className="outline-button" disabled={removePhoto.isPending} onClick={() => { if (confirm("Remove the label photo? The letter will print without it.")) removePhoto.mutate({ id: e.id }); }}><Trash2 />Remove photo</button>}
          </div>
        </div>
        {e.exceptionFix && <p className="workspace-gap"><TriangleAlert />{e.exceptionFix}</p>}
        {e.clocks.map((c) => <p key={c.label} className="pos-clock">{c.deadline ? <DeadlineChip label={c.label} date={c.deadline} /> : <strong>{c.label}</strong>}<small className="evidence-statute">Clock triggered by delivery {e.deliveredDate}: {c.basis}</small></p>)}
        <div className="pos-actions">
          <label>Status<select value={e.status} onChange={(ev) => update.mutate({ id: e.id, status: ev.target.value as ServiceStatus, statusAt: nowLocal() })}>{SERVICE_STATUSES.map((s) => <option key={s} value={s}>{SERVICE_STATUS_LABEL[s]}</option>)}</select></label>
          <a className="outline-button" href={e.trackUrl} target="_blank" rel="noreferrer"><ExternalLink />Track on USPS</a>
          {autoTracking && <button type="button" className="outline-button" disabled={track.isPending} onClick={() => track.mutate({ id: e.id })}><RefreshCw />{track.isPending ? "Checking USPS…" : "Check USPS now"}</button>}
          <label className="outline-button pos-upload"><FileCheck2 />{e.deliveryExhibit ? `Delivery: ${e.deliveryExhibit}` : "File delivery confirmation"}<input type="file" accept="application/pdf,image/*" hidden disabled={attach.isPending} onChange={(ev) => { upload(e.id, "delivery", ev.target.files?.[0]); ev.target.value = ""; }} /></label>
          <label className="outline-button pos-upload"><FileCheck2 />{e.receiptExhibit ? `Green card: ${e.receiptExhibit}` : "File signed return receipt"}<input type="file" accept="application/pdf,image/*" hidden disabled={attach.isPending} onChange={(ev) => { upload(e.id, "receipt", ev.target.files?.[0]); ev.target.value = ""; }} /></label>
          <button type="button" className="icon-button danger" aria-label="Remove from register" onClick={() => { if (confirm("Remove this letter from the register? Its filed exhibits stay.")) remove.mutate({ id: e.id }); }}><Trash2 /></button>
        </div>
        {!e.letterExhibitId && <p className="muted-copy">Pick the letter's exhibit so the delivery confirmation files as its addendum ({"Exhibit C-A1"}) and the green card as its sub-exhibit ({"Exhibit C-1"}):{" "}
          <select aria-label="Letter's exhibit" value="" onChange={(ev) => ev.target.value && update.mutate({ id: e.id, letterExhibitId: Number(ev.target.value) })}><option value="">Choose…</option>{topLevel.map((x) => <option key={x.id} value={x.id}>{x.exhibitLabel} · {x.fileName}</option>)}</select></p>}
      </article>;
}
