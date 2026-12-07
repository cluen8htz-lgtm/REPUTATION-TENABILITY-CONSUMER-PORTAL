import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowRight, ChevronRight, CircleCheck, Lock, MapPin, Phone, ShieldCheck, Plus } from "lucide-react";
import { BRAND } from "@contracts/portal";
import { TEL_HREF } from "@/components/ContactMenu";
import { Illustration, type IllustrationName } from "@/components/Illustrations";
import { SERVICES } from "@/lib/services";

export type Crumb = { label: string; to?: string };

/** Breadcrumb strip + tinted hero: illustration in a white blob, pill label, big heading, lede, buttons, trust row. */
export function PageHero({ crumbs, art, eyebrow, title, accent, lede, children }: {
  crumbs: Crumb[]; art: IllustrationName; eyebrow: string; title: ReactNode; accent?: ReactNode; lede: ReactNode; children?: ReactNode;
}) {
  return <>
    <nav className="pg-crumbs" aria-label="Breadcrumb">
      <ol>
        <li><Link to="/">Home</Link></li>
        {crumbs.map((c) => <li key={c.label}><ChevronRight aria-hidden="true" />{c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}</li>)}
      </ol>
    </nav>
    <section className="pg-hero">
      <div className="pg-hero-art"><Illustration name={art} /></div>
      <p className="pg-pill">{eyebrow}</p>
      <h1>{title}{accent && <> <em>{accent}</em></>}</h1>
      <p className="pg-lede">{lede}</p>
      <div className="pg-actions">
        {children ?? <>
          <Link to="/signup" className="site-btn primary">Get started <ArrowRight aria-hidden="true" /></Link>
          <a href={TEL_HREF} className="site-btn ghost"><Phone aria-hidden="true" />Call {BRAND.phone}</a>
        </>}
      </div>
      <ul className="pg-trust">
        <li><Lock aria-hidden="true" />Private client portal</li>
        <li><ShieldCheck aria-hidden="true" />Staff-reviewed files</li>
        <li><MapPin aria-hidden="true" />Florida and California</li>
      </ul>
    </section>
  </>;
}

/** Section heading: small gold kicker, big ink title, optional intro. */
export function SectionHead({ kicker, title, intro, align = "center" }: { kicker: string; title: ReactNode; intro?: ReactNode; align?: "center" | "left" }) {
  return <header className={`pg-head ${align}`}>
    <p className="pg-kicker">{kicker}</p>
    <h2>{title}</h2>
    {intro && <p>{intro}</p>}
  </header>;
}

/** Numbered steps joined by a gold line. */
export function Steps({ steps }: { steps: Array<{ title: string; text: string }> }) {
  return <ol className="pg-steps">
    {steps.map((s, i) => <li key={s.title}><span className="pg-step-num">{String(i + 1).padStart(2, "0")}</span><h3>{s.title}</h3><p>{s.text}</p></li>)}
  </ol>;
}

export function CheckList({ items }: { items: string[] }) {
  return <ul className="pg-checks">{items.map((t) => <li key={t}><CircleCheck aria-hidden="true" />{t}</li>)}</ul>;
}

/** Questions that open in place. */
export function Faqs({ items }: { items: Array<{ q: string; a: string }> }) {
  return <div className="pg-faqs">
    {items.map((f) => <details key={f.q}><summary>{f.q}<Plus aria-hidden="true" /></summary><p>{f.a}</p></details>)}
  </div>;
}

/** Dark closing band. */
export function CtaBand({ title, text }: { title: ReactNode; text: ReactNode }) {
  return <section className="pg-cta">
    <div>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="pg-actions">
        <Link to="/signup" className="site-btn gold">Create your account <ArrowRight aria-hidden="true" /></Link>
        <a href={TEL_HREF} className="site-btn outline-light"><Phone aria-hidden="true" />{BRAND.phone}</a>
      </div>
      <p className="pg-fine">{BRAND.name} is not a law firm and does not provide legal advice. We do not promise any result.</p>
    </div>
  </section>;
}

/** The five service cards (Home, Services, and "related" on each service page). */
export function ServiceCards({ except }: { except?: string }) {
  const list = SERVICES.filter((s) => s.slug !== except);
  return <div className={`pg-service-grid${list.length === 4 ? " four" : ""}`}>
    {list.map(({ slug, name, short, icon: Icon }) => <Link key={slug} to={`/services/${slug}`} className="pg-service">
      <span className="pg-service-icon"><Icon aria-hidden="true" /></span>
      <h3>{name}</h3>
      <p>{short}</p>
      <span className="pg-more">Learn more <ArrowRight aria-hidden="true" /></span>
    </Link>)}
  </div>;
}
