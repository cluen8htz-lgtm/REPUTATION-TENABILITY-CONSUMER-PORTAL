import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRight, CircleCheck, Lock, MapPin, ShieldCheck } from "lucide-react";

/** Sign-in / sign-up hero: breadcrumb, tinted band, pitch on the left, the form card on the right. */
export function AuthFrame({ crumb, pill, title, accent, lede, points, children }: {
  crumb: string; pill: string; title: ReactNode; accent: ReactNode; lede: ReactNode; points: string[]; children: ReactNode;
}) {
  return <>
    <nav className="pg-crumbs" aria-label="Breadcrumb">
      <ol>
        <li><Link to="/">Home</Link></li>
        <li><ChevronRight aria-hidden="true" /><span aria-current="page">{crumb}</span></li>
      </ol>
    </nav>
    <section className="auth-hero">
      <div className="auth-hero-copy">
        <p className="pg-pill">{pill}</p>
        <h2 className="auth-hero-title">{title} <em>{accent}</em></h2>
        <p className="pg-lede">{lede}</p>
        <ul className="auth-points">{points.map((p) => <li key={p}><CircleCheck aria-hidden="true" />{p}</li>)}</ul>
        <ul className="pg-trust">
          <li><Lock aria-hidden="true" />Private client portal</li>
          <li><ShieldCheck aria-hidden="true" />Staff-reviewed files</li>
          <li><MapPin aria-hidden="true" />Florida and California</li>
        </ul>
      </div>
      <div className="auth-card">{children}</div>
    </section>
  </>;
}
