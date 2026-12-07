import { ArrowRight, ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import HeroBackdrop from "@/components/HeroBackdrop";
import { ContactMenu } from "@/components/ContactMenu";
import { SiteFooter, SiteSections } from "@/components/SiteSections";
import { PublicHeader } from "@/components/PublicHeader";
import { useHashScroll } from "@/hooks/useHashScroll";

export default function Home() {
  useHashScroll();
  return (
    <div className="public-shell site-light">
      <PublicHeader />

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
            <div className="logo-orbit badge"><img src="/rt-badge-gold.webp" alt="Reputation Tenability" width="720" height="448" /></div>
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

