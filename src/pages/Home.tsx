import { Link } from "react-router";
import { ArrowRight, BellRing, CalendarClock, CircleCheck, FileSearch, FolderLock, Gavel, Landmark, Lock, MapPin, MessagesSquare, Phone, Receipt, ScanLine, ShieldCheck, Car } from "lucide-react";
import { BRAND, SERVICE_AREAS } from "@contracts/portal";
import { TEL_HREF } from "@/components/ContactMenu";
import { PublicPage } from "@/components/PublicPage";
import { CheckList, CtaBand, Faqs, SectionHead, ServiceCards, Steps } from "@/components/PageBlocks";
import { FOUNDATION } from "@/lib/foundation";
import { SERVICES } from "@/lib/services";

const counties = SERVICE_AREAS.reduce((n, a) => n + a.counties.length, 0);

/** A made-up sample file, to show what the client portal looks like. */
function SampleFile() {
  return <div className="home-file" aria-label="Sample client file (example only)">
    <div className="home-file-bar"><span /><span /><span /><p>Client portal</p></div>
    <div className="home-file-body">
      <div className="home-file-who">
        <span className="home-file-avatar">JS</span>
        <div><strong>Jane Sample</strong><small>Sample client file</small></div>
        <span className="home-file-tag">Active</span>
      </div>
      <ul>
        <li><FileSearch aria-hidden="true" /><div><b>Credit report audit</b><small>3 bureaus reviewed · findings ready</small></div><CircleCheck className="ok" aria-hidden="true" /></li>
        <li><Receipt aria-hidden="true" /><div><b>Billing-error notice</b><small>Signed · certified mail delivered</small></div><CircleCheck className="ok" aria-hidden="true" /></li>
        <li><Landmark aria-hidden="true" /><div><b>Court papers</b><small>Complaint, summons, proof of service</small></div><CircleCheck className="ok" aria-hidden="true" /></li>
        <li className="due"><CalendarClock aria-hidden="true" /><div><b>Estimated response date</b><small>Check the summons · tracked daily</small></div><BellRing aria-hidden="true" /></li>
      </ul>
      <div className="home-file-progress"><span>File organized</span><div><i style={{ width: "78%" }} /></div></div>
    </div>
    <div className="home-chip one"><ShieldCheck aria-hidden="true" />Staff-reviewed</div>
    <div className="home-chip two"><ScanLine aria-hidden="true" />Phone scanner</div>
  </div>;
}

const why = [
  { icon: FolderLock, title: "Everything in one place", text: "Reports, statements, letters and court papers in a private portal, labeled and dated." },
  { icon: FileSearch, title: "Findings tied to the law", text: "Every finding names the statute or reporting rule it comes from. No guesswork." },
  { icon: CalendarClock, title: "Deadlines never slip", text: "Response windows and court dates tracked from the day your papers arrive." },
  { icon: MessagesSquare, title: "A team you can reach", text: "Call, text or email. You always know who is working on your file." },
];

const docs = [
  { icon: Gavel, title: "Got court papers?", text: "Keep the summons, complaint and envelope. A response deadline is running.", to: "/services/debt-collection-lawsuits" },
  { icon: FileSearch, title: "Errors on your credit report?", text: "Pull all three reports. Differences between bureaus are where errors hide.", to: "/services/credit-report-audit" },
  { icon: Receipt, title: "A charge you didn't make?", text: "The 60-day window to send a written billing-error notice starts with the statement date.", to: "/services/billing-errors" },
  { icon: Car, title: "Car repossessed?", text: "Save every notice and write down how the car was taken, while it's fresh.", to: "/services/repossession" },
];

export default function Home() {
  return <PublicPage className="pg home">
    <section className="home-hero">
      <div className="home-hero-copy">
        <p className="pg-pill">Financial Intervention and Restoration</p>
        <h1>Informed choices. Accurate reports. <em>Fair treatment.</em></h1>
        <p className="pg-lede">Know your rights. Protect your credit. Restore your name. {BRAND.name} organizes your credit reports, statements, collection letters and court papers, reviews them against the federal laws that protect consumers, and prepares your next step for you to approve.</p>
        <div className="pg-actions">
          <Link to="/signup" className="site-btn primary">Get started <ArrowRight aria-hidden="true" /></Link>
          <a href={TEL_HREF} className="site-btn ghost"><Phone aria-hidden="true" />Call {BRAND.phone}</a>
        </div>
        <ul className="pg-trust">
          <li><Lock aria-hidden="true" />Private client portal</li>
          <li><ShieldCheck aria-hidden="true" />Staff-reviewed files</li>
          <li><MapPin aria-hidden="true" />Florida and California</li>
        </ul>
      </div>
      <SampleFile />
    </section>

    <section className="pg-glance" aria-label="At a glance">
      <div><strong>{SERVICES.length} services</strong><span>One secure portal</span></div>
      <div><strong>3 federal laws</strong><span>Behind every finding</span></div>
      <div><strong>{counties} counties</strong><span>In Florida and California</span></div>
    </section>

    <section id="services" className="pg-band white">
      <SectionHead kicker="What we do" title={<>Five services. <em className="gold">One secure portal.</em></>} intro="Pick the service that fits your situation. Each one has its own page with how it works, what's included and the law behind it." />
      <ServiceCards />
      <p className="home-services-all"><Link to="/services" className="site-btn ghost">See all services <ArrowRight aria-hidden="true" /></Link></p>
    </section>

    <section className="pg-band tint">
      <SectionHead kicker="How it works" title="From first upload to next step" />
      <Steps steps={[
        { title: "Create your account", text: "Sign up in a minute. Your private portal opens right away." },
        { title: "Upload your papers", text: "Reports, statements, letters or court papers, by upload or phone scan." },
        { title: "We review your file", text: "Our team organizes everything and records each finding with its rule." },
        { title: "You approve each step", text: "Nothing is sent without your review and signature." },
      ]} />
    </section>

    <section className="pg-band white">
      <div className="pg-split">
        <div>
          <SectionHead align="left" kicker="Why Reputation Tenability" title="Organized, accurate and honest about limits" intro="Most people facing a credit problem are not short on effort. They are short on organization and time. That is the part we take off your plate." />
          <CheckList items={[
            "Drafts you review and sign before anything is sent",
            "Plain-language explanations of every finding",
            "Referrals to licensed attorneys when you need one",
            "No promised deletions, scores or outcomes, ever",
          ]} />
        </div>
        <div className="pg-features two">
          {why.map(({ icon: Icon, title, text }) => <article key={title}><span className="pg-service-icon"><Icon aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p></article>)}
        </div>
      </div>
    </section>

    <section id="foundation" className="pg-band ink">
      <SectionHead kicker="Your rights" title="The legal foundation for consumer advocacy" intro="Three federal statutes guide our work: understanding credit, accurate credit reporting, and protection from abusive debt collection." />
      <div className="pg-laws">
        {FOUNDATION.map(({ icon: Icon, title, cite, text, message }) => <article key={cite}>
          <Icon aria-hidden="true" /><p className="pg-cite">{cite}</p><h3>{title}</h3><p className="pg-law-text">{text}</p><p className="pg-law-msg">{message}</p>
        </article>)}
      </div>
      <p className="pg-band-note">Summaries of congressional findings and purposes, for general information. They do not promise any legal outcome.</p>
    </section>

    <section id="education" className="pg-band tint">
      <SectionHead kicker="Start here" title="Start with the document in front of you" intro="Not sure where to begin? Find your situation below." />
      <div className="pg-service-grid four">
        {docs.map(({ icon: Icon, title, text, to }) => <Link key={title} to={to} className="pg-service">
          <span className="pg-service-icon"><Icon aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p>
          <span className="pg-more">What to do next <ArrowRight aria-hidden="true" /></span>
        </Link>)}
      </div>
    </section>

    <section id="areas" className="pg-band white">
      <SectionHead kicker="Where we serve" title="South Florida and Southern California" />
      <div className="pg-areas">
        {SERVICE_AREAS.map((area) => <article key={area.state}>
          <h3><MapPin aria-hidden="true" />{area.state === "FL" ? "South Florida" : "Southern California"}</h3>
          <ul>{area.counties.map((c) => <li key={c}>{c} County</li>)}</ul>
        </article>)}
      </div>
    </section>

    <section id="faq" className="pg-band tint">
      <SectionHead kicker="FAQs" title="Questions clients ask first" />
      <div className="pg-narrow"><Faqs items={[
        { q: "Is this legal advice?", a: "No. Reputation Tenability is a credit-repair and financial-consulting business, not a law firm. We organize your records and prepare drafts, and refer you to a licensed attorney or legal-aid organization when you need one." },
        { q: "Who can see my documents?", a: "Only you and assigned staff. Files are stored privately and streamed through your signed-in session; there are no shareable links." },
        { q: "Do you guarantee results?", a: "No. No one can honestly guarantee deletions, score increases or court outcomes. We guarantee that your file will be organized, reviewed carefully and explained plainly." },
        { q: "Does AI decide whether there is a violation?", a: "No. AI may help read figures from a statement, which you can review and correct. Whether a rule applies is decided by published, testable rules that cite the statute for each finding." },
        { q: "What do I need to start?", a: "Your most recent statement, notice or court paper is enough. For billing errors, the first statement showing the error matters most; for repossession, every notice you received after the car was taken." },
      ]} /></div>
    </section>

    <CtaBand title={<>Your reputation deserves <em>a clear path forward.</em></>} text="Create your account and upload your first document. Our team takes it from there." />
  </PublicPage>;
}
