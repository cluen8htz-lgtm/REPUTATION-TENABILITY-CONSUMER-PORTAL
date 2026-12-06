import { ArrowRight, ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import HeroBackdrop from "@/components/HeroBackdrop";
import { ContactMenu } from "@/components/ContactMenu";
import { SiteFooter, SiteSections } from "@/components/SiteSections";

export default function Home() {
  return (
    <div className="public-shell">
      <header className="public-header">
        <Link to="/" className="brand-lockup" aria-label="Reputation Tenability home">
          <img src="/reputation-tenability-logo-600.webp" alt="" />
          <span><strong>REPUTATION TENABILITY</strong><small>FINANCIAL INTERVENTION AND RESTORATION</small></span>
        </Link>
        <nav className="public-nav" aria-label="Main navigation">
          <a href="#services">Services</a>
          <a href="#foundation">Your rights</a>
          <a href="#areas">Service areas</a>
          <a href="#education">Education</a>
        </nav>
        <div className="header-actions">
          <Link to="/login" className="text-link">Client sign in <ArrowRight aria-hidden="true" /></Link>
          <Link to="/signup" className="signup-pill">Sign up</Link>
        </div>
      </header>

      <main>
        <section className="portal-hero">
          <HeroBackdrop />
          <div className="hero-copy">
            <p className="overline">FINANCIAL INTERVENTION AND RESTORATION</p>
            <h1>Informed Choices.<br />Accurate Reports.<br /><em>Fair Treatment.</em></h1>
            <p className="hero-tagline">Know your rights. Protect your credit. Restore your name.</p>
            <p className="hero-intro">A consumer-advocacy portal grounded in the purposes of <strong>15 U.S.C. §§ 1601, 1681, and 1692</strong>—meaningful disclosure of credit terms, fair and accurate credit reporting, and protection from abusive debt-collection practices.</p>
            <div className="hero-proof"><ShieldCheck aria-hidden="true" /><span>Private document storage<br />Staff-reviewed case organization</span></div>
            <p className="hero-note">Organize your records, understand your rights, and prepare your next step through one secure client workspace.</p>
          </div>
          <div className="hero-portal">
            <div className="logo-orbit"><img src="/reputation-tenability-logo-600.webp" alt="Reputation Tenability" /></div>
            <div className="portal-actions">
              <Link to="/portal/intake" className="portal-action primary"><span>Start secure intake</span><ArrowRight /></Link>
              <Link to="/portal" className="portal-action"><span>Open client workspace</span><ArrowRight /></Link>
              <a href="#education" className="portal-action"><span>Learn before you upload</span><ArrowRight /></a>
            </div>
          </div>
        </section>

        <SiteSections />
      </main>

      <ContactMenu />

      <SiteFooter />
    </div>
  );
}

