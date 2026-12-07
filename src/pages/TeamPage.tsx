import { Link } from "react-router";
import { ArrowRight, CalendarClock, ClipboardCheck, FileSearch, GraduationCap, Headset, LockKeyhole, Mic, Scale, UserRound } from "lucide-react";
import { BRAND } from "@contracts/portal";
import { TEL_HREF } from "@/components/ContactMenu";
import { PublicPage } from "@/components/PublicPage";
import { CtaBand, PageHero, SectionHead, Steps } from "@/components/PageBlocks";

/**
 * Team members shown on /team. Add a person here (name, title, short bio, optional photo in /public) to show their card.
 * Only real people, with their permission.
 */
type Member = { name: string; title: string; bio: string; photo?: string };
const TEAM: Member[] = [];

const roles = [
  { icon: Headset, title: "Client success", text: "Your first call and your main contact. Answers questions, walks you through the client portal and keeps you updated as your file moves.", tasks: ["Welcome call", "Portal walkthrough", "Status updates"] },
  { icon: ClipboardCheck, title: "Intake and case organization", text: "Files every document as a labeled exhibit, builds your timeline and checks that nothing is missing before review starts.", tasks: ["Exhibit labels", "Timeline", "Missing-paper checks"] },
  { icon: FileSearch, title: "Credit report audit", text: "Reviews your Experian, Equifax and TransUnion reports account by account and prepares dispute letters for you to sign.", tasks: ["Three-bureau review", "Findings", "Letter drafts"] },
  { icon: CalendarClock, title: "Deadlines and service", text: "Tracks court dates, response windows, certified-mail receipts and every reply from bureaus, creditors and collectors.", tasks: ["Deadline calendar", "Mail tracking", "Reply log"] },
];

const standards = [
  { icon: LockKeyhole, title: "Privacy first", text: "Your file is seen only by the staff working on it. We never share it outside our team without your permission." },
  { icon: Mic, title: "Consent before recording", text: "We never record a call without the consent of everyone on it, as Florida and California law require." },
  { icon: GraduationCap, title: "Trained on the statutes", text: "Our staff work from the text of the Fair Credit Reporting Act, the Fair Debt Collection Practices Act and the Fair Credit Billing Act." },
  { icon: Scale, title: "Honest about limits", text: "We are not a law firm. When your situation calls for a licensed attorney, we tell you, and help you find one." },
];

export default function TeamPage() {
  return <PublicPage className="pg">
    <PageHero crumbs={[{ label: "Our team" }]} art="team" eyebrow="Our Team" title="The people behind" accent="your file."
      lede={<>When you work with {BRAND.name}, a dedicated team handles your file from the first upload to the last letter, and you always know who to call.</>}>
      <a href={TEL_HREF} className="site-btn primary">Call {BRAND.phone} <ArrowRight aria-hidden="true" /></a>
      <Link to="/about" className="site-btn ghost">About us <ArrowRight aria-hidden="true" /></Link>
    </PageHero>

    {TEAM.length > 0 && <section className="pg-band white">
      <SectionHead kicker="Meet the team" title="Who you'll work with" />
      <div className="pg-features three">
        {TEAM.map((m) => <article key={m.name} className="pg-member">
          {m.photo ? <img src={m.photo} alt="" /> : <span className="pg-member-avatar"><UserRound aria-hidden="true" /></span>}
          <h3>{m.name}</h3><p className="pg-member-title">{m.title}</p><p>{m.bio}</p>
        </article>)}
      </div>
    </section>}

    <section className={`pg-band ${TEAM.length ? "tint" : "white"}`}>
      <SectionHead kicker="Who does what" title="Four roles, one file" intro="Every client file passes through the same four roles, so each part of your case has someone accountable for it." />
      <div className="pg-roles">
        {roles.map(({ icon: Icon, title, text, tasks }) => <article key={title}>
          <span className="pg-service-icon"><Icon aria-hidden="true" /></span>
          <div><h3>{title}</h3><p>{text}</p><ul>{tasks.map((t) => <li key={t}>{t}</li>)}</ul></div>
        </article>)}
      </div>
    </section>

    <section className={`pg-band ${TEAM.length ? "white" : "tint"}`}>
      <SectionHead kicker="Your file's journey" title="How your file moves through the team" />
      <Steps steps={[
        { title: "Welcome", text: "Client success calls you, sets up your portal and answers first questions." },
        { title: "Organize", text: "Intake labels every document and builds your timeline." },
        { title: "Review", text: "Your reports, statements or papers are reviewed and findings recorded." },
        { title: "Follow through", text: "Letters go out with your signature; every reply and deadline is tracked." },
      ]} />
    </section>

    <section className="pg-band ink">
      <SectionHead kicker="Our standards" title="How our team works" />
      <div className="pg-laws">
        {standards.map(({ icon: Icon, title, text }) => <article key={title}><Icon aria-hidden="true" /><h3>{title}</h3><p>{text}</p></article>)}
      </div>
    </section>

    <CtaBand title={<>Ready to meet <em>your team?</em></>} text="Create your account and upload your first document. We'll call to welcome you." />
  </PublicPage>;
}
