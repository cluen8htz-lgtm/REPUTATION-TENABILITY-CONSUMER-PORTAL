import { ArrowRight, BookOpen, FileSearch, FileStack, Landmark, Mail, Phone, Scale, ShieldCheck, Smartphone, Upload } from "lucide-react";
import { Link } from "react-router";
import { useState } from "react";
import { BRAND, SERVICE_AREAS } from "@contracts/portal";
import { MAIL_HREF, TEL_HREF } from "@/components/ContactMenu";
import { MenuLink } from "@/components/PublicHeader";
import { SITE_MENU } from "@/lib/site-menu";

const services = [
  { title: "Debt-collection case organization", text: "Keep the complaint, service papers, pleadings, court dates, and case notes together." },
  { title: "Credit-report review", text: "Organize reports, account histories, dispute records, and responses without promises of guaranteed deletion." },
  { title: "Credit-card billing-error analysis", text: "Each statement becomes a labeled exhibit, is screened against 13 Fair Credit Billing Act rules, and comes back marked — red triangles at summary fields, brackets under line items." },
  { title: "Repossession review", text: "Contract, Article 9 notices, title, UCC-1, and the trust's SEC filings, screened for notice, redemption, breach-of-peace, and deficiency issues in Florida and California." },
  { title: "Financial education", text: "Build practical knowledge about credit utilization, account records, and consumer finance." },
  { title: "Information and referrals", text: "Know when a court issue calls for a licensed attorney or qualified legal-aid organization." },
];

const FOUNDATION = [
  {
    icon: Landmark,
    title: "Informed Use of Credit",
    cite: "15 U.S.C. § 1601",
    text: "Promotes meaningful disclosure of credit terms so consumers can compare available credit, make informed decisions, and avoid the uninformed use of credit. It also addresses inaccurate and unfair credit-billing and credit-card practices.",
    message: "Understand the terms. Compare the costs. Make informed credit decisions.",
  },
  {
    icon: FileSearch,
    title: "Accuracy and Fairness in Credit Reporting",
    cite: "15 U.S.C. § 1681",
    text: "Recognizes that the banking system depends upon fair and accurate credit reporting. It calls for reasonable procedures concerning the confidentiality, accuracy, relevancy, and proper use of consumer information, with fairness, impartiality, and respect for consumer privacy.",
    message: "Review the record. Address inaccuracies. Expect fair treatment.",
  },
  {
    icon: ShieldCheck,
    title: "Protection From Abusive Debt Collection",
    cite: "15 U.S.C. § 1692",
    text: "Declares the purpose of eliminating abusive debt-collection practices and protecting consumers from conduct identified in the statute as abusive, deceptive, or unfair.",
    message: "Document the conduct. Understand your rights. Prepare your response.",
  },
] as const;

/** The public site's sections (what we do, your rights, service areas, FAQ, education), shared by Home and the sign-in page. */
export function SiteSections() {
  const [shared, setShared] = useState(false);

  async function sharePage() {
    const data = { title: BRAND.name, text: "Consumer credit and case-record education", url: window.location.origin };
    if (navigator.share) {
      await navigator.share(data).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(window.location.origin);
    setShared(true);
    window.setTimeout(() => setShared(false), 2200);
  }

  return <>
    <section id="services" className="editorial-section">
      <div className="section-label"><span>WHAT WE ORGANIZE</span><FileStack aria-hidden="true" /></div>
      <div className="service-list">
        {services.map((service, index) => (
          <article key={service.title} className="service-row">
            <span className="service-index">{String(index + 1).padStart(2, "0")}</span>
            <h2>{service.title}</h2>
            <p>{service.text}</p>
          </article>
        ))}
      </div>
    </section>

    <section id="foundation" className="foundation-section" aria-labelledby="foundation-title">
      <div className="foundation-head">
        <p className="overline">CONSUMER ADVOCACY</p>
        <h2 id="foundation-title">The Legal Foundation for Consumer Advocacy</h2>
        <p>Three statutory purposes guide the portal: helping consumers understand credit, addressing inaccurate or unfair reporting, and organizing information concerning abusive debt-collection practices.</p>
      </div>
      <div className="foundation-grid">
        {FOUNDATION.map(({ icon: Icon, title, cite, text, message }) => (
          <article key={cite} className="foundation-card">
            <Icon aria-hidden="true" />
            <p className="foundation-cite">{cite}</p>
            <h3>{title}</h3>
            <p>{text}</p>
            <div className="core-message"><span>Core message</span><blockquote>{message}</blockquote></div>
          </article>
        ))}
      </div>
    </section>

    <section id="areas" className="area-section">
      <div>
        <p className="overline">INITIAL COVERAGE</p>
        <h2>Local focus.<br /><em>One organized record.</em></h2>
      </div>
      <div className="area-grid">
        {SERVICE_AREAS.map((area) => (
          <div key={area.state} className="area-column">
            <strong>{area.state === "FL" ? "South Florida" : "Southern California"}</strong>
            <span>{area.state}</span>
            <ul>{area.counties.map((county) => <li key={county}>{county} County</li>)}</ul>
          </div>
        ))}
      </div>
    </section>

    <section id="faq" className="faq-section" aria-labelledby="faq-title">
      <h2 id="faq-title">Questions clients ask first</h2>
      {[
        ["Is this legal advice?", "No. Reputation Tenability is a credit-repair and financial-consulting business, not a law firm. The workspace organizes your records and prepares drafts for review by a licensed attorney or legal-aid organization."],
        ["Who can see my documents?", "Only you and assigned staff. Files are stored privately and are streamed through your signed-in session; there are no shareable links."],
        ["Does the AI decide whether there is a violation?", "No. AI may help read figures from a statement, which you can review and correct. Whether a rule applies is decided by published, testable rules that cite the statute for each finding."],
        ["What do I need to start?", "Your most recent statement or notice is enough. For billing errors, the first statement after the account opened matters most; for repossession, every notice you received after the vehicle was taken."],
      ].map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
    </section>

    <section className="closing-statement" aria-labelledby="closing-title">
      <h2 id="closing-title"><em>Your reputation deserves a clear path forward.</em></h2>
      <p>Reputation Tenability brings documents, credit-report concerns, and debt-collection records into an organized workspace—helping consumers move from uncertainty to informed action.</p>
      <p className="closing-motto">Informed choices. Accurate reports. Fair treatment.</p>
      <p className="statute-disclaimer">These statutory summaries describe congressional findings and purposes. They are provided for general information and do not promise a particular legal outcome.</p>
    </section>

    <section id="education" className="education-section">
      <div className="education-title"><BookOpen aria-hidden="true" /><h2>Start with the document in front of you.</h2></div>
      <div className="education-grid">
        <article><Scale /><h3>Received a lawsuit?</h3><p>Preserve the summons, complaint, every envelope, and any service information. Court-response deadlines require qualified review.</p></article>
        <article><Upload /><h3>Gather the account story.</h3><p>Periodic statements, payment records, collection letters, and credit reports can help explain what changed and when.</p></article>
        <article><Smartphone /><h3>Document collection calls.</h3><p>Record the date, caller, company, and what was said. Only make or share recordings when legally permitted.</p></article>
      </div>
      <button type="button" className="share-button" onClick={sharePage}>{shared ? "Link copied" : "Share this educational page"}<ArrowRight /></button>
    </section>
  </>;
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <Link to="/" className="site-logo light" aria-label="Reputation Tenability home"><img src="/reputation-tenability-logo-600.webp" alt="" /><span>REPUTATION<br />TENABILITY</span></Link>
          <p>Credit repair, financial consulting and consumer education. We organize your records, track your deadlines and help you understand your rights.</p>
          <div className="site-footer-contact">
            <a href={TEL_HREF}><Phone aria-hidden="true" />{BRAND.phone}</a>
            <a href={MAIL_HREF}><Mail aria-hidden="true" />{BRAND.email}</a>
          </div>
        </div>
        {SITE_MENU.map((group) => <nav key={group.title} className="site-footer-col" aria-label={group.title}>
          <p>{group.title}</p>
          {group.items.map((item) => <MenuLink key={item.label} item={item} icon={false} />)}
        </nav>)}
      </div>
      <div className="site-footer-bottom">
        <p>© {new Date().getFullYear()} {BRAND.name} · <Link to="/login">Log in</Link> · <Link to="/signup">Sign up</Link> · <a href={`https://${BRAND.website}`}>{BRAND.website}</a></p>
        <p className="legal-note">Reputation Tenability is a credit-repair and financial-consulting business, not a law firm. Information is general education, not legal advice. No credit-report deletion, score improvement, debt elimination, or lawsuit outcome is guaranteed.</p>
      </div>
    </footer>
  );
}
