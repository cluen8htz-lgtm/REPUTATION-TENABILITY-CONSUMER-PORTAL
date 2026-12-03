import { Link } from "react-router";
import { BRAND } from "@contracts/portal";

export default function NotFound() {
  return (
    <main className="not-found">
      <p className="not-found-code">404</p>
      <h1>We couldn’t find that page.</h1>
      <p>The link may be old or mistyped. Head back to {BRAND.name} or sign in to your portal.</p>
      <div className="not-found-actions">
        <Link className="gold-button" to="/">Back to home</Link>
        <Link className="outline-button" to="/login">Sign in</Link>
      </div>
    </main>
  );
}
