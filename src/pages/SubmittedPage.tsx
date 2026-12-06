import { Link, useSearchParams } from "react-router";
import { BRAND } from "@contracts/portal";

/** Shown after a client submits: they are signed out so the next person on this device starts with a blank form. */
export default function SubmittedPage() {
  const [params] = useSearchParams();
  const n = Number(params.get("n") ?? 0);
  return (
    <main className="not-found">
      <p className="not-found-code">Sent</p>
      <h1>Your file is with our back office.</h1>
      <p>{n > 0 ? `${n} new document${n === 1 ? " is" : "s are"} being reviewed. ` : ""}For your privacy you have been signed out of {BRAND.name}, so nobody else on this device sees your details. Sign in again any time to add documents.</p>
      <div className="not-found-actions">
        <Link className="gold-button" to="/signup">Start a new client intake</Link>
        <Link className="outline-button" to="/login">Sign in</Link>
      </div>
    </main>
  );
}
