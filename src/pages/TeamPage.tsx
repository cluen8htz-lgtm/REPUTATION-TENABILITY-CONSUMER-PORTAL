import { Link } from "react-router";
import { ArrowRight, CalendarClock, ClipboardCheck, FileSearch, Headset, UserRound } from "lucide-react";
import { BRAND } from "@contracts/portal";
import { TEL_HREF } from "@/components/ContactMenu";
import { PublicPage } from "@/components/PublicPage";

/**
 * Team members shown on /team. Add a person here (name, title, short bio, optional photo in /public) to show their card.
 * Only real people, with their permission.
 */
type Member = { name: string; title: string; bio: string; photo?: string };
const TEAM: Member[] = [];

const roles = [
  { icon: Headset, title: "Client success", text: "Your first call. Answers questions, walks you through the client portal and keeps you updated." },
  { icon: ClipboardCheck, title: "Intake and case organization", text: "Files every document as a labeled exhibit, builds your timeline and checks nothing is missing." },
  { icon: FileSearch, title: "Credit report audit", text: "Reviews your Experian, Equifax and TransUnion reports account by account and prepares dispute letters for you to sign." },
  { icon: CalendarClock, title: "Deadlines and service", text: "Tracks court and response dates, certified-mail receipts and every reply from bureaus and furnishers." },
];

export default function TeamPage() {
  return <PublicPage>
    <section className="site-hero">
      <p className="site-eyebrow">Our team</p>
      <h1>The people behind <em>your file.</em></h1>
      <p className="site-lede">When you work with {BRAND.name}, a small team handles your file from the first upload to the last letter, and you always know who to call.</p>
      <div className="site-hero-actions">
        <a href={TEL_HREF} className="site-btn primary">Call {BRAND.phone} <ArrowRight aria-hidden="true" /></a>
        <Link to="/about" className="site-btn ghost">About us <ArrowRight aria-hidden="true" /></Link>
      </div>
    </section>

    {TEAM.length > 0 && <section className="site-band white">
      <h2 className="site-h2">Meet the team</h2>
      <div className="site-cards three">
        {TEAM.map((m) => <article key={m.name} className="site-card team-card">
          {m.photo ? <img src={m.photo} alt="" /> : <span className="team-avatar"><UserRound aria-hidden="true" /></span>}
          <h3>{m.name}</h3><p className="team-title">{m.title}</p><p>{m.bio}</p>
        </article>)}
      </div>
    </section>}

    <section className={`site-band ${TEAM.length ? "tint" : "white"}`}>
      <h2 className="site-h2">Who does what</h2>
      <div className="site-cards four">
        {roles.map(({ icon: Icon, title, text }) => <article key={title} className="site-card"><span className="site-card-icon"><Icon aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p></article>)}
      </div>
    </section>

    <section className="site-band tint">
      <div className="site-cta">
        <h2>Ready to get organized?</h2>
        <p>Create your account and upload your first document. We will take it from there.</p>
        <Link to="/signup" className="site-btn primary">Sign up <ArrowRight aria-hidden="true" /></Link>
      </div>
    </section>
  </PublicPage>;
}
