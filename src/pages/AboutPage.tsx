import { Link } from "react-router";
import { ArrowRight, ClipboardList, FileSearch, Scale, ShieldCheck } from "lucide-react";
import { BRAND, SERVICE_AREAS } from "@contracts/portal";
import { PublicPage } from "@/components/PublicPage";

const values = [
  { icon: ClipboardList, title: "Organized", text: "Every summons, statement, report and letter is filed in one secure client workspace, labeled and dated." },
  { icon: FileSearch, title: "Accurate", text: "We check credit reports and statements against published rules, and every finding names the statute it comes from." },
  { icon: Scale, title: "Fair", text: "We help consumers understand the rights Congress wrote for them: fair credit reporting, fair billing and fair debt collection." },
  { icon: ShieldCheck, title: "Honest", text: "We are not a law firm and we never promise deletions, score increases or lawsuit outcomes. We tell you when you need a licensed attorney." },
];

export default function AboutPage() {
  return <PublicPage>
    <section className="site-hero">
      <p className="site-eyebrow">About us</p>
      <h1>Informed choices. Accurate reports. <em>Fair treatment.</em></h1>
      <p className="site-lede">{BRAND.name} is a credit-repair and financial-consulting business. We help consumers who are dealing with credit-report errors, billing errors, debt collectors and debt-collection lawsuits get organized, understand their rights and take their next step with confidence.</p>
      <div className="site-hero-actions">
        <Link to="/signup" className="site-btn primary">Get started <ArrowRight aria-hidden="true" /></Link>
        <Link to="/team" className="site-btn ghost">Meet our team <ArrowRight aria-hidden="true" /></Link>
      </div>
    </section>

    <section className="site-band white">
      <h2 className="site-h2">What we stand for</h2>
      <div className="site-cards four">
        {values.map(({ icon: Icon, title, text }) => <article key={title} className="site-card"><span className="site-card-icon"><Icon aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p></article>)}
      </div>
    </section>

    <section className="site-band tint">
      <h2 className="site-h2">How we work</h2>
      <div className="site-cards three">
        <article className="site-card"><span className="site-step">1</span><h3>Send us your papers</h3><p>Upload your credit reports, statements, collection letters or court papers through the secure client portal, or snap photos with the scanner.</p></article>
        <article className="site-card"><span className="site-step">2</span><h3>We organize and review</h3><p>Our team files each document as an exhibit, builds your timeline, audits your reports and tracks every deadline.</p></article>
        <article className="site-card accent"><span className="site-step">3</span><h3>You decide the next step</h3><p>We prepare drafts for you to review and sign, and point you to consumer attorneys or legal aid when your situation calls for one.</p><Link to="/signup" className="site-btn light">Create your account <ArrowRight aria-hidden="true" /></Link></article>
      </div>
    </section>

    <section className="site-band white">
      <h2 className="site-h2">Where we serve</h2>
      <div className="site-cards two">
        {SERVICE_AREAS.map((area) => <article key={area.state} className="site-card"><h3>{area.state === "FL" ? "South Florida" : "Southern California"}</h3><p>{area.counties.map((c) => `${c} County`).join(" · ")}</p></article>)}
      </div>
    </section>
  </PublicPage>;
}
