import { useState, type FormEvent } from "react";
import { Download, Mic, PhoneForwarded, PhoneIncoming, PhoneOutgoing, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { trpc } from "@/providers/trpc";

type Call = { id: number; collectorName: string; calledAt: string };

const formatPhone = (e164: string) => {
  const m = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
};
const formatDuration = (s: number | null) => (s == null ? "" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
const STATUS: Record<string, string> = {
  waiting: "Waiting for you to press 1", recording: "Recording now", processing: "Saving audio…",
  ready: "Ready", failed: "Recording failed", not_recorded: "Not recorded",
};

/** RT Call Recorder: register your phone, how-to, and your recordings with player and transcript. */
export function CallRecorder({ calls }: { calls: Call[] }) {
  const utils = trpc.useUtils();
  const state = trpc.portal.recorderState.useQuery(undefined, { refetchInterval: 60_000 });
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = () => utils.portal.recorderState.invalidate();
  const addPhone = trpc.portal.addRecorderPhone.useMutation({ onSuccess: async () => { setPhone(""); setConsent(false); setMessage("Number saved. You can now use the recording line from it."); await refresh(); }, onError: (e) => setMessage(e.message) });
  const removePhone = trpc.portal.removeRecorderPhone.useMutation({ onSuccess: refresh });
  const update = trpc.portal.updateRecording.useMutation({ onSuccess: refresh, onError: (e) => setMessage(e.message) });
  const remove = trpc.portal.deleteRecording.useMutation({ onSuccess: async () => { setMessage("Recording deleted."); await refresh(); }, onError: (e) => setMessage(e.message) });

  const data = state.data;
  if (!data) return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!consent) return setMessage("Please confirm you'll make sure everyone knows the call is recorded.");
    addPhone.mutate({ phone, consentAcknowledged: true });
  }

  return (
    <section className="recorder-panel" aria-labelledby="recorder-title">
      <div className="recorder-heading"><Mic /><span>RT CALL RECORDER</span></div>
      <h2 id="recorder-title">Record a call, with notice to everyone on it.</h2>
      {!data.enabled ? (
        <p className="recorder-muted">The recording line is being set up. This section will show your recording number once it's ready.</p>
      ) : (
        <>
          <p className="recorder-muted">
            Merge the RT recording line <strong className="recorder-line">{formatPhone(data.lineNumber!)}</strong> into a call from a registered phone, then press <strong>1</strong>.
            Everyone hears <em>"This call is being recorded"</em> before recording starts. The recording and {data.transcripts ? "its written transcript" : "audio"} appear below.
          </p>
          <div className="recorder-steps">
            <div><PhoneIncoming /><strong>Incoming call</strong><ol><li>Answer the call.</li><li>Tap <b>Add call</b> and dial the recording line.</li><li>Tap <b>Merge</b>, then press <b>1</b>.</li></ol></div>
            <div><PhoneOutgoing /><strong>Outgoing call</strong><ol><li>Call the recording line first.</li><li>Tap <b>Add call</b> and dial the other person.</li><li>Tap <b>Merge</b>, then press <b>1</b>.</li></ol></div>
          </div>
          <div className="recorder-phones">
            <strong>Phones that can use the line</strong>
            {data.phones.length === 0 && <p className="recorder-muted">Add the mobile number you'll call from.</p>}
            {data.phones.map((p) => (
              <span className="recorder-chip" key={p.id}>{formatPhone(p.phone)}<button type="button" aria-label={`Remove ${p.phone}`} onClick={() => removePhone.mutate({ id: p.id })}>×</button></span>
            ))}
            {data.phones.length < 3 && (
              <form className="recorder-add" onSubmit={submit}>
                <input inputMode="tel" placeholder="(305) 555-0123" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Your mobile number" required />
                <label className="check-consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>I'll only record calls where everyone hears the announcement or has agreed. Florida, California and several other states require every person's consent.</span></label>
                <button className="gold-button" disabled={addPhone.isPending}><Plus />Add number</button>
              </form>
            )}
          </div>
        </>
      )}
      {message && <p className="form-message" role="status">{message}</p>}

      {data.recordings.length > 0 && (
        <div className="recorder-list">
          {data.recordings.map((r) => (
            <article className="recording" key={r.id}>
              <div className="call-meta"><span>{STATUS[r.status] ?? r.status}{r.announced ? " · NOTICE PLAYED" : ""}</span><time>{new Date(r.createdAt).toLocaleString()}{r.durationSec ? ` · ${formatDuration(r.durationSec)}` : ""}</time></div>
              <input className="recording-title" defaultValue={r.title ?? ""} aria-label="Recording name" onBlur={(e) => e.target.value !== (r.title ?? "") && update.mutate({ id: r.id, title: e.target.value || null })} />
              {r.hasAudio && <audio controls preload="none" src={`/api/recordings/${r.id}/audio`} />}
              {r.transcriptStatus === "pending" && <p className="recorder-muted">Transcript is being written. It usually takes about as long as the call.</p>}
              {r.transcriptStatus === "ready" && <details><summary>Transcript</summary><p className="recording-transcript">{r.transcript}</p></details>}
              {r.transcriptStatus === "failed" && <p className="recorder-muted">A transcript couldn't be made for this recording.</p>}
              <div className="call-actions">
                <label className="recording-link"><PhoneForwarded />
                  <select value={r.callLogId ?? ""} onChange={(e) => update.mutate({ id: r.id, callLogId: e.target.value ? Number(e.target.value) : null })} aria-label="Attach to a call log entry">
                    <option value="">Not attached to a call entry</option>
                    {calls.map((c) => <option key={c.id} value={c.id}>{c.collectorName} · {new Date(c.calledAt).toLocaleDateString()}</option>)}
                  </select>
                </label>
                {r.hasAudio && <a className="text-switch" href={`/api/recordings/${r.id}/audio?download=1`}><Download />MP3</a>}
                <button type="button" className="text-switch danger" onClick={() => window.confirm("Delete this recording and its transcript for good?") && remove.mutate({ id: r.id })}><Trash2 />Delete</button>
              </div>
            </article>
          ))}
        </div>
      )}
      <p className="recorder-fine"><ShieldCheck />Recordings are private to your account. Reputation Tenability is not a law firm and this is not legal advice; check the recording law for every state involved before you record.</p>
    </section>
  );
}
