import { useState, type FormEvent } from "react";
import { KeyRound, Trash2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { useAuth } from "@/hooks/useAuth";
import { PageTitle } from "@/components/PortalComponents";

export default function AccountPage() {
  const { user } = useAuth();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const change = trpc.auth.changePassword.useMutation({
    onSuccess: () => { setForm({ current: "", next: "", confirm: "" }); setMessage({ ok: true, text: "Password changed." }); },
    onError: (error) => setMessage({ ok: false, text: error.message }),
  });
  const localAccount = user?.unionId?.startsWith("local:");
  const utils = trpc.useUtils();
  const [uname, setUname] = useState(user?.username ?? "");
  const [unameMsg, setUnameMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const setUsername = trpc.auth.setUsername.useMutation({
    onSuccess: async () => { setUnameMsg({ ok: true, text: "Username saved. You can now sign in with it." }); await utils.auth.me.invalidate(); },
    onError: (error) => setUnameMsg({ ok: false, text: error.message }),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (form.next !== form.confirm) return setMessage({ ok: false, text: "The new passwords do not match." });
    change.mutate({ current: form.current, next: form.next });
  }
  return <>
    <PageTitle eyebrow="ACCOUNT" title="Your sign-in." description={`Signed in as ${user?.email ?? user?.name ?? "client"}. If staff gave you a temporary password, replace it here.`} />
    <form className="form-layout inset-form" onSubmit={(e) => { e.preventDefault(); setUsername.mutate({ username: uname.trim().toLowerCase() }); }}>
      <section className="form-section"><div><span>01</span><h2>Username</h2></div><div className="field-grid">
        <label className="field-wide">Username<input autoComplete="username" required minLength={3} maxLength={30} value={uname} onChange={(e) => setUname(e.target.value.replace(/\s/g, ""))} /></label>
        <small className="field-wide hint">{user?.username ? `You can sign in as “${user.username}” or with your email.` : "Choose a username to sign in without typing your email."} 3–30 letters, numbers, dots or underscores.</small>
      </div></section>
      {unameMsg && <p className={unameMsg.ok ? "form-message" : "form-error"} role="status">{unameMsg.text}</p>}
      <div className="form-actions"><button className="gold-button" disabled={setUsername.isPending || !uname || uname === user?.username}>{setUsername.isPending ? "Saving…" : "Save username"}</button></div>
    </form>
    {!localAccount ? <p className="muted-copy">This account signs in through an external provider, so there is no password to change here.</p> :
      <form className="form-layout inset-form" onSubmit={submit}>
        <section className="form-section"><div><span>02</span><h2>Change password</h2></div><div className="field-grid">
          <label className="field-wide">Current password<input type="password" autoComplete="current-password" required value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} /></label>
          <label>New password<input type="password" autoComplete="new-password" required minLength={10} value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} /></label>
          <label>Confirm new password<input type="password" autoComplete="new-password" required minLength={10} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} /></label>
          <small className="field-wide hint">At least 10 characters, mixing three of: lowercase, uppercase, numbers, symbols.</small>
        </div></section>
        {message && <p className={message.ok ? "form-message" : "form-error"} role="status">{message.text}</p>}
        <div className="form-actions"><button className="gold-button" disabled={change.isPending}><KeyRound />{change.isPending ? "Saving…" : "Change password"}</button></div>
      </form>}
    {user?.role !== "admin" && <DeleteAccount localAccount={!!localAccount} />}
  </>;
}

/** Permanently deletes the account, every record and every stored file. */
function DeleteAccount({ localAccount }: { localAccount: boolean }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const remove = trpc.auth.deleteAccount.useMutation({
    onSuccess: () => window.location.assign("/?account=deleted"),
    onError: (e) => setError(e.message),
  });
  return <form className="form-layout inset-form danger-zone" onSubmit={(e) => { e.preventDefault(); setError(null); remove.mutate(localAccount ? { password } : { typed }); }}>
    <section className="form-section"><div><span>03</span><h2>Delete my account</h2></div><div className="field-grid">
      <p className="field-wide hint">This permanently deletes your account, every record in every module (exhibits, logs, letters, disputes, intake, case-law bank) and every uploaded file and call recording. It can't be undone. Export a backup first from <a href="/portal/operator">The Operator</a> if you want a copy.</p>
      {!open ? <div className="field-wide"><button type="button" className="outline-button danger" onClick={() => setOpen(true)}><Trash2 />I want to delete my account</button></div> : localAccount
        ? <label className="field-wide">Enter your password to confirm<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        : <label className="field-wide">Type DELETE to confirm<input required value={typed} onChange={(e) => setTyped(e.target.value)} /></label>}
    </div></section>
    {error && <p className="form-error" role="alert">{error}</p>}
    {open && <div className="form-actions">
      <button className="gold-button danger" disabled={remove.isPending || (localAccount ? !password : typed.trim() !== "DELETE")}><Trash2 />{remove.isPending ? "Deleting…" : "Delete everything permanently"}</button>
      <button type="button" className="outline-button" onClick={() => { setOpen(false); setPassword(""); setTyped(""); setError(null); }}>Cancel</button>
    </div>}
  </form>;
}
