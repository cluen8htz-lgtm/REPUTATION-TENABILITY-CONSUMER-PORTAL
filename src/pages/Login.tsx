import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Lock, ShieldCheck } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { trpc } from "@/providers/trpc";
import { BRAND } from "@contracts/portal";
import { GoogleButton } from "@/components/GoogleButton";
import { AUTH_ERRORS } from "@/lib/auth-errors";
import { PublicPage } from "@/components/PublicPage";
import { AuthFrame } from "@/components/AuthFrame";
import { CtaBand, Faqs, SectionHead, ServiceCards } from "@/components/PageBlocks";

function kimiOAuthUrl() {
  const kimiAuthUrl = import.meta.env.VITE_KIMI_AUTH_URL;
  const appID = import.meta.env.VITE_APP_ID;
  if (!kimiAuthUrl || !appID) return null;
  const redirectUri = `${window.location.origin}/api/oauth/callback`;
  const url = new URL(`${kimiAuthUrl}/api/oauth/authorize`);
  url.searchParams.set("client_id", appID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "profile");
  url.searchParams.set("state", btoa(redirectUri));
  return url.toString();
}

export default function Login() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const config = trpc.auth.config.useQuery();
  const [params] = useSearchParams();
  const setup = params.has("setup");
  const [mode, setMode] = useState<"signin" | "register">(setup ? "register" : "signin");
  const [form, setForm] = useState({ name: "", username: "", identifier: "", email: "", password: "" });
  const [error, setError] = useState(AUTH_ERRORS[params.get("error") ?? ""] ?? "");
  const onDone = async () => { await utils.auth.me.invalidate(); navigate("/portal"); };
  // Second step for accounts with two-factor sign-in (after a password, Google or Kimi sign-in).
  const [twoFactor, setTwoFactor] = useState(params.has("twofactor"));
  const [code, setCode] = useState("");
  const login = trpc.auth.login.useMutation({
    onSuccess: (data) => { if (data.twoFactor) { setTwoFactor(true); setForm((f) => ({ ...f, password: "" })); } else void onDone(); },
    onError: (e) => setError(e.message),
  });
  const register = trpc.auth.register.useMutation({ onSuccess: onDone, onError: (e) => setError(e.message) });
  const verify = trpc.auth.verifyTwoFactor.useMutation({
    onSuccess: (data) => {
      if (data.via === "recovery") window.alert(`You used a recovery code. ${data.recoveryLeft} left. If you've lost your phone, set up two-factor again from your Account page.`);
      void onDone();
    },
    onError: (e) => { setError(e.message); setCode(""); if (e.message.startsWith("Your sign-in timed out")) setTwoFactor(false); },
  });
  const busy = login.isPending || register.isPending || verify.isPending;
  const oauth = config.data?.kimiOAuth ? kimiOAuthUrl() : null;

  useEffect(() => { if (me.data) navigate("/portal", { replace: true }); }, [me.data, navigate]);

  function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (twoFactor) { verify.mutate({ code }); return; }
    if (mode === "signin") login.mutate({ identifier: form.identifier, password: form.password });
    else register.mutate({ name: form.name, username: form.username, email: form.email, password: form.password });
  }

  return (
    <PublicPage className="pg auth-page">
      <AuthFrame crumb="Log in" pill="Client Portal" title="Welcome back to" accent="your file."
        lede={<>Sign in to see your documents, findings, letters and deadlines in one place. Reputation Tenability staff use the same sign-in for the back office.</>}
        points={["Every document labeled and dated", "Findings tied to the statute behind them", "Deadlines and replies tracked for you"]}>
        {twoFactor ? (
        <form onSubmit={submit} className="auth-form" aria-labelledby="auth-title">
          <p className="overline"><ShieldCheck aria-hidden="true" />TWO-FACTOR SIGN-IN</p>
          <h1 id="auth-title">Enter your code</h1>
          <p className="hint">Open your authenticator app and enter the 6-digit code for Reputation Tenability. Lost your phone? Enter one of your recovery codes instead.</p>
          <label>Authentication code<input autoComplete="one-time-code" autoFocus required minLength={6} maxLength={20} spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="gold-button wide" disabled={busy}>{busy ? "Please wait…" : "Verify and sign in"}<ArrowRight /></button>
          <button type="button" className="text-switch" onClick={() => { setTwoFactor(false); setCode(""); setError(""); navigate("/login", { replace: true }); }}>Start over</button>
          <p className="hint">No phone and no recovery codes? Call or text {BRAND.phone} and staff can turn two-factor off after confirming who you are.</p>
        </form>
        ) : (
        <form onSubmit={submit} className="auth-form" aria-labelledby="auth-title">
          <p className="overline"><Lock aria-hidden="true" />SECURE ACCESS</p>
          <h1 id="auth-title">{mode === "signin" ? "Log in" : "Create your workspace"}</h1>
          {mode === "signin" && config.data?.google && <><GoogleButton intent="signin" /><div className="divider"><span>or</span></div></>}
          {mode === "register" && <label>Full name<input autoComplete="name" required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>}
          {mode === "register" && <label>Username<input autoComplete="username" required minLength={3} maxLength={30} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.trim().toLowerCase() })} /></label>}
          {mode === "signin"
            ? <label>Username or email<input autoComplete="username" required value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} /></label>
            : <label>Email<input type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>}
          <label>Password<input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={mode === "register" ? 10 : 1} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
          {mode === "register" && <small className="hint">At least 10 characters, mixing three of: lowercase, uppercase, numbers, symbols.</small>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="gold-button wide" disabled={busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}<ArrowRight /></button>
          {mode === "signin" && config.data?.registration === true && <p className="switch-line">New client? <Link to="/signup">Create an account</Link></p>}
          {setup && <button type="button" className="text-switch" onClick={() => { setMode(mode === "signin" ? "register" : "signin"); setError(""); }}>{mode === "signin" ? "First-time staff setup" : "Already have an account? Sign in"}</button>}
          {config.data?.registration === false && !setup && <p className="hint">New clients receive their sign-in details from Reputation Tenability staff.</p>}
          {oauth && <><div className="divider"><span>or</span></div><a className="outline-button wide" href={oauth}>Continue with Kimi</a></>}
          <a href="#services" className="login-more">New here? See what we do <ArrowRight aria-hidden="true" /></a>
          <p className="legal-note">By continuing you agree that the workspace provides education and organization, not legal advice.</p>
        </form>
        )}
      </AuthFrame>

      <section id="services" className="pg-band white">
        <SectionHead kicker="New here?" title={<>See what we do <em className="gold">before you sign up.</em></>} intro="Five services in one secure client portal. Each service has its own page with how it works and the law behind it." />
        <ServiceCards />
      </section>

      <section className="pg-band tint">
        <SectionHead kicker="Sign-in help" title="Trouble signing in?" />
        <div className="pg-narrow"><Faqs items={[
          { q: "I forgot my password.", a: `Call or text us at ${BRAND.phone} or email ${BRAND.email} and our staff will help you reset it after confirming who you are.` },
          { q: "Can I sign in with my username or my email?", a: "Either one works in the first box." },
          { q: "I signed up with Google.", a: "Use the Google button above, with the same Google account you signed up with." },
          { q: "It's asking for a code.", a: "Your account has two-factor sign-in turned on. Enter the 6-digit code from your authenticator app, or one of the recovery codes you saved when you turned it on." },
          { q: "Who can see my documents?", a: "Only you and the staff assigned to your file. There are no shareable links." },
        ]} /></div>
      </section>

      <CtaBand title={<>Don't have an account <em>yet?</em></>} text="Create your account in a minute and upload your first document. Our team takes it from there." />
    </PublicPage>
  );
}
