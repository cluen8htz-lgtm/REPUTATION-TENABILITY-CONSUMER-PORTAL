import { useState, type FormEvent } from "react";
import { KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import QRCode from "qrcode";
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
    <TwoFactor localAccount={!!localAccount} />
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
    <section className="form-section"><div><span>04</span><h2>Delete my account</h2></div><div className="field-grid">
      <p className="field-wide hint">This permanently deletes your account, every record in every module (exhibits, logs, letters, disputes, intake, case-law bank) and every uploaded file and call recording. It can't be undone. If you want a copy of your records, ask us for one before you delete.</p>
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

/** Two-factor sign-in with an authenticator app (TOTP), plus one-time recovery codes. */
function TwoFactor({ localAccount }: { localAccount: boolean }) {
  const utils = trpc.useUtils();
  const status = trpc.auth.twoFactorStatus.useQuery();
  const [pending, setPending] = useState<{ secret: string; uri: string } | null>(null);
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = async () => { await utils.auth.twoFactorStatus.invalidate(); await utils.auth.me.invalidate(); };
  const fail = (e: { message: string }) => setMsg({ ok: false, text: e.message });
  const setup = trpc.auth.twoFactorSetup.useMutation({ onSuccess: (d) => { setPending(d); setQr(""); setCode(""); setMsg(null); QRCode.toDataURL(d.uri, { margin: 1, width: 200 }).then(setQr).catch(() => setQr("")); }, onError: fail });
  const enable = trpc.auth.twoFactorEnable.useMutation({
    onSuccess: async (d) => { setCodes(d.recoveryCodes); setPending(null); setCode(""); setMsg({ ok: true, text: "Two-factor sign-in is on." }); await refresh(); },
    onError: fail,
  });
  const disable = trpc.auth.twoFactorDisable.useMutation({
    onSuccess: async () => { setTurningOff(false); setCode(""); setPassword(""); setCodes(null); setMsg({ ok: true, text: "Two-factor sign-in is off." }); await refresh(); },
    onError: fail,
  });
  const newCodes = trpc.auth.twoFactorNewRecoveryCodes.useMutation({
    onSuccess: async (d) => { setCodes(d.recoveryCodes); setCode(""); setMsg({ ok: true, text: "New recovery codes made. The old ones no longer work." }); await refresh(); },
    onError: fail,
  });
  const on = status.data?.enabled;
  const busy = setup.isPending || enable.isPending || disable.isPending || newCodes.isPending;
  const codeInput = <label>Code from your app{" "}<input autoComplete="one-time-code" inputMode="text" required minLength={6} maxLength={20} spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} /></label>;

  return <form className="form-layout inset-form" onSubmit={(e) => {
    e.preventDefault(); setMsg(null);
    if (pending) enable.mutate({ code });
    else if (turningOff) disable.mutate({ code, password: localAccount ? password : null });
    else newCodes.mutate({ code });
  }}>
    <section className="form-section"><div><span>03</span><h2>Two-factor sign-in</h2></div><div className="field-grid">
      <p className="field-wide hint">{on
        ? <>On since {status.data?.enabledAt ? new Date(status.data.enabledAt).toLocaleDateString() : "—"}. Signing in asks for a code from your authenticator app. {status.data?.recoveryCodesLeft ?? 0} recovery codes left.</>
        : <>Off. Turn it on so a stolen password alone can't open your file: signing in will also ask for a 6-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password, Authy and others).</>}</p>

      {codes && <div className="field-wide">
        <p><strong>Save these recovery codes now.</strong> Each one works once if you lose your phone. They won't be shown again.</p>
        <pre className="recovery-codes">{codes.join("\n")}</pre>
        <button type="button" className="outline-button" onClick={() => void navigator.clipboard?.writeText(codes.join("\n"))}>Copy codes</button>{" "}
        <button type="button" className="outline-button" onClick={() => setCodes(null)}>I've saved them</button>
      </div>}

      {!on && !pending && <div className="field-wide"><button type="button" className="gold-button" disabled={busy} onClick={() => setup.mutate()}><ShieldCheck />{setup.isPending ? "Preparing…" : "Turn on two-factor sign-in"}</button></div>}

      {pending && <>
        <div className="field-wide">
          <p>1. In your authenticator app, add an account by scanning this code{qr ? "" : " (or entering the key below)"}.</p>
          {qr && <img src={qr} width={200} height={200} alt="QR code to add Reputation Tenability to your authenticator app" />}
          <p>On this phone? <a href={pending.uri}>Open in authenticator app</a>. Or type this key: <code>{pending.secret.match(/.{1,4}/g)?.join(" ")}</code></p>
          <p>2. Enter the 6-digit code the app shows.</p>
        </div>
        {codeInput}
      </>}

      {on && turningOff && <>
        {codeInput}
        {localAccount && <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
      </>}
      {on && !turningOff && !codes && codeInput}
    </div></section>
    {msg && <p className={msg.ok ? "form-message" : "form-error"} role="status">{msg.text}</p>}
    {pending && <div className="form-actions">
      <button className="gold-button" disabled={busy || code.trim().length < 6}><ShieldCheck />{enable.isPending ? "Checking…" : "Confirm and turn on"}</button>
      <button type="button" className="outline-button" onClick={() => { setPending(null); setCode(""); }}>Cancel</button>
    </div>}
    {on && !codes && <div className="form-actions">
      {turningOff
        ? <><button className="gold-button danger" disabled={busy || code.trim().length < 6}>{disable.isPending ? "Turning off…" : "Turn off two-factor sign-in"}</button>
            <button type="button" className="outline-button" onClick={() => { setTurningOff(false); setCode(""); setPassword(""); }}>Cancel</button></>
        : <><button className="outline-button" disabled={busy || code.trim().length < 6}>{newCodes.isPending ? "Making…" : "Make new recovery codes"}</button>
            <button type="button" className="outline-button danger" onClick={() => { setTurningOff(true); setCode(""); setMsg(null); }}>Turn off…</button></>}
    </div>}
  </form>;
}
