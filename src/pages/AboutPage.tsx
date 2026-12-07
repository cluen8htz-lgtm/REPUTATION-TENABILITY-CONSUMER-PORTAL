import { Link } from "react-router";
import { ArrowRight, Ban, CircleCheck, ClipboardList, FileSearch, MapPin, Quote, Scale, ShieldCheck } from "lucide-react";
import { BRAND, SERVICE_AREAS } from "@contracts/portal";
import { PublicPage } from "@/components/PublicPage";
import { CtaBand, PageHero, SectionHead, ServiceCards, Steps } from "@/components/PageBlocks";
import { SERVICES } from "@/lib/services";

const values = [
  { icon: ClipboardList, title: "Organized", text: "Every summons, statement, report and letter filed in one private workspace, labeled and dated, so nothing gets lost." },
  { icon: FileSearch, title: "Accurate", text: "We check reports and statements against published rules, and every finding names the statute it comes from." },
  { icon: Scale, title: "Fair", text: "We help consumers use the rights Congress wrote for them: fair credit reporting, fair billing and fair debt collection." },
  { icon: ShieldCheck, title: "Honest", text: "We never promise deletions, score increases or lawsuit outcomes, and we tell you when you need a licensed attorney." },
];

const counties = SERVICE_AREAS.reduce((n, a) => n + a.counties.length, 0);
const stats = [
  { value: "3", label: "Federal consumer laws at the core of our work" },
  { value: String(SERVICES.length), label: "Services under one secure client portal" },
  { value: "2", label: "States served: Florida and California" },
  { value: String(counties), label: "Counties in our service areas" },
];

const promises = [
  "A private client portal for every document and reply",
  "Plain-language explanations of every finding",
  "Drafts you review and sign before anything is sent",
  "Deadlines and response windows tracked for you",
  "Referrals to licensed attorneys when you need one",
];
const never = [
  "Promise deletions or a higher credit score",
  "Give legal advice or represent you in court",
  "Dispute information you tell us is accurate",
  "Record a call without everyone's consent",
  "Share your file outside our team without your permission",
];

export default function AboutPage() {
  return <PublicPage className="pg">
    <PageHero crumbs={[{ label: "About us" }]} art="about" eyebrow="About Us" title="Informed choices. Accurate reports." accent="Fair treatment."
      lede={<>{BRAND.name} is a credit-repair and financial-consulting business. We help consumers dealing with credit-report errors, billing errors, debt collectors and debt-collection lawsuits get organized, understand their rights and take their next step with confidence.</>}>
      <Link to="/signup" className="site-btn primary">Get started <ArrowRight aria-hidden="true" /></Link>
      <Link to="/team" className="site-btn ghost">Meet our team <ArrowRight aria-hidden="true" /></Link>
    </PageHero>

    <section className="pg-band white">
      <div className="pg-split">
        <div>
          <SectionHead align="left" kicker="Our mission" title="Financial intervention. Restoration. Forward motion." />
          <div className="pg-prose">
            <p>Most people facing a credit problem are not short on effort. They are short on organization and time. Letters arrive from companies they never dealt with, reports disagree with each other, and court papers come with deadlines measured in days.</p>
            <p>We built {BRAND.name} to change that. Every client gets a private workspace where each document is labeled, dated and reviewed, and a team that reads the fine print against the federal laws written to protect consumers: the Truth in Lending Act, the Fair Credit Reporting Act and the Fair Debt Collection Practices Act.</p>
            <p>The result is a file you understand, deadlines you can see, and a clear next step that you approve.</p>
          </div>
        </div>
        <figure className="pg-quote">
          <Quote aria-hidden="true" />
          <blockquote>Know your rights. Protect your credit. Restore your name.</blockquote>
          <figcaption>The promise behind every file we open</figcaption>
        </figure>
      </div>
    </section>

    <section className="pg-stats" aria-label="By the numbers">
      {stats.map((s) => <div key={s.label}><strong>{s.value}</strong><span>{s.label}</span></div>)}
    </section>

    <section className="pg-band tint">
      <SectionHead kicker="Our values" title="What we stand for" intro="Four principles guide every file we open and every letter we draft." />
      <div className="pg-features four">
        {values.map(({ icon: Icon, title, text }) => <article key={title}><span className="pg-service-icon"><Icon aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p></article>)}
      </div>
    </section>

    <section className="pg-band white">
      <SectionHead kicker="How we work" title="A clear process, start to finish" />
      <Steps steps={[
        { title: "Send us your papers", text: "Upload reports, statements, letters or court papers in the portal, or scan them with your phone." },
        { title: "We organize everything", text: "Each document becomes a labeled exhibit on a timeline, with every deadline tracked." },
        { title: "We review against the law", text: "Reports, statements and notices are checked against the rules that apply to them." },
        { title: "You decide the next step", text: "We prepare drafts for you to approve, and refer you to an attorney when it calls for one." },
      ]} />
    </section>

    <section className="pg-band tint">
      <SectionHead kicker="Our commitments" title="What you can expect, and what we will never do" />
      <div className="pg-compare">
        <article className="yes"><h3><CircleCheck aria-hidden="true" />You can count on</h3><ul>{promises.map((p) => <li key={p}>{p}</li>)}</ul></article>
        <article className="no"><h3><Ban aria-hidden="true" />We will never</h3><ul>{never.map((p) => <li key={p}>{p}</li>)}</ul></article>
      </div>
    </section>

    <section className="pg-band white">
      <SectionHead kicker="What we do" title="Our services" />
      <ServiceCards />
    </section>

    <section className="pg-band tint" id="areas">
      <SectionHead kicker="Where we serve" title="South Florida and Southern California" />
      <div className="pg-areas">
        {SERVICE_AREAS.map((area) => <article key={area.state}>
          <h3><MapPin aria-hidden="true" />{area.state === "FL" ? "South Florida" : "Southern California"}</h3>
          <ul>{area.counties.map((c) => <li key={c}>{c} County</li>)}</ul>
        </article>)}
      </div>
    </section>

    <CtaBand title={<>Let's get your file <em>in order.</em></>} text="Create your account and upload your first document. Our team takes it from there." />
  </PublicPage>;
}
