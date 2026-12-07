import { FileSearch, FolderLock, MessagesSquare, Smartphone } from "lucide-react";
import { PublicPage } from "@/components/PublicPage";
import { CtaBand, Faqs, PageHero, SectionHead, ServiceCards, Steps } from "@/components/PageBlocks";

const platform = [
  { icon: FolderLock, title: "Private client portal", text: "Every document, letter and reply in one place, labeled and dated." },
  { icon: Smartphone, title: "Phone scanner", text: "Photograph statements and court papers; each page is cleaned up and filed." },
  { icon: FileSearch, title: "Rule-based review", text: "Findings tied to the statute or reporting rule they come from." },
  { icon: MessagesSquare, title: "A team you can reach", text: "Call, text or email. You always know who is working on your file." },
];

export default function ServicesPage() {
  return <PublicPage className="pg">
    <PageHero crumbs={[{ label: "Services" }]} art="services" eyebrow="Our Services" title="Credit, collections and consumer rights," accent="organized in one place."
      lede="From the first credit report to the last letter, we organize your records, review them against the rules that protect consumers, and prepare your next step for you to approve." />

    <section className="pg-band white">
      <SectionHead kicker="What we do" title="Choose where to start" intro="Most clients start with one service and add others as their file grows. Every service shares the same secure portal." />
      <ServiceCards />
    </section>

    <section className="pg-band tint">
      <SectionHead kicker="Built in" title="Every service comes with" />
      <div className="pg-features four">
        {platform.map(({ icon: Icon, title, text }) => <article key={title}><span className="pg-service-icon"><Icon aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p></article>)}
      </div>
    </section>

    <section className="pg-band white">
      <SectionHead kicker="Getting started" title="From sign-up to your first finding" />
      <Steps steps={[
        { title: "Create your account", text: "Sign up in a minute. Your portal opens right away." },
        { title: "Upload your documents", text: "Reports, statements, letters or court papers, by upload or phone scan." },
        { title: "We review your file", text: "Our team organizes everything and records what we find." },
        { title: "You approve each step", text: "Nothing goes out without your review and signature." },
      ]} />
    </section>

    <section className="pg-band tint">
      <SectionHead kicker="FAQs" title="Before you sign up" />
      <div className="pg-narrow"><Faqs items={[
        { q: "Are you a law firm?", a: "No. We are a credit-repair and financial-consulting business. We do not give legal advice or represent anyone in court. When you need a lawyer, we refer you to consumer attorneys and legal-aid organizations." },
        { q: "Do you guarantee results?", a: "No. No one can honestly guarantee deletions, score increases or court outcomes. What we can promise is a file that is organized, reviewed with care and explained in plain words." },
        { q: "Where do you work?", a: "We serve clients in South Florida (Miami-Dade, Broward and Palm Beach) and Southern California (San Diego, Orange, Riverside, Los Angeles and San Bernardino counties)." },
        { q: "Is my information private?", a: "Your documents live in your private client portal and are seen only by you and our staff working on your file." },
      ]} /></div>
    </section>

    <CtaBand title={<>Your file, <em>finally organized.</em></>} text="Create your account and upload your first document today." />
  </PublicPage>;
}
