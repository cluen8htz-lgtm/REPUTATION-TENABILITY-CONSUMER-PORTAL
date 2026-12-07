import { Navigate, useParams } from "react-router";
import { BookOpen, Info } from "lucide-react";
import { BRAND } from "@contracts/portal";
import { PublicPage } from "@/components/PublicPage";
import { CheckList, CtaBand, Faqs, PageHero, SectionHead, ServiceCards, Steps } from "@/components/PageBlocks";
import type { IllustrationName } from "@/components/Illustrations";
import { serviceBySlug, type ServiceSlug } from "@/lib/services";

const ART: Record<ServiceSlug, IllustrationName> = {
  "credit-report-audit": "audit",
  "debt-collection-lawsuits": "lawsuit",
  "billing-errors": "billing",
  disputes: "disputes",
  repossession: "repo",
};

/** /services/:slug — one detailed page per service. */
export default function ServicePage() {
  const s = serviceBySlug(useParams().slug);
  if (!s) return <Navigate to="/services" replace />;
  return <PublicPage className="pg">
    <PageHero crumbs={[{ label: "Services", to: "/services" }, { label: s.name }]} art={ART[s.slug]} eyebrow={s.eyebrow} title={s.heading} accent={s.accent} lede={s.lede} />

    <section className="pg-glance" aria-label="At a glance">
      {s.glance.map((g) => <div key={g.label}><strong>{g.value}</strong><span>{g.label}</span></div>)}
    </section>

    <section className="pg-band white">
      <div className="pg-split">
        <SectionHead align="left" kicker="Is this for you?" title={<>Who we help with {s.name.toLowerCase()}</>} intro="If any of these sound familiar, this service was built for you." />
        <CheckList items={s.forWho} />
      </div>
    </section>

    <section className="pg-band tint">
      <SectionHead kicker="What's included" title="Everything handled in one place" intro="Each item lives in your private client portal, so you can see your file whenever you want." />
      <div className="pg-features">
        {s.included.map((f, i) => <article key={f.title}><span className="pg-feature-num">{String(i + 1).padStart(2, "0")}</span><h3>{f.title}</h3><p>{f.text}</p></article>)}
      </div>
    </section>

    <section className="pg-band white">
      <SectionHead kicker="How it works" title="Four clear steps" />
      <Steps steps={s.steps} />
    </section>

    <section className="pg-band ink">
      <SectionHead kicker="The law behind it" title="Your rights, in the statute's own terms" intro="Every finding we show you names the rule it comes from. These are the main ones for this service." />
      <div className="pg-laws">
        {s.laws.map((l) => <article key={l.cite}><BookOpen aria-hidden="true" /><p className="pg-cite">{l.cite}</p><h3>{l.title}</h3><p>{l.text}</p></article>)}
      </div>
    </section>

    <section className="pg-band white">
      <div className="pg-split">
        <div>
          <SectionHead align="left" kicker="Straight talk" title="What we don't do" />
          <div className="pg-limits">
            <Info aria-hidden="true" />
            <div>{s.limits.map((t) => <p key={t}>{t}</p>)}<p>{BRAND.name} is not a law firm and does not provide legal advice.</p></div>
          </div>
        </div>
        <div>
          <SectionHead align="left" kicker="FAQs" title="Questions clients ask" />
          <Faqs items={s.faqs} />
        </div>
      </div>
    </section>

    <section className="pg-band tint">
      <SectionHead kicker="More services" title="We can help with the rest of your file, too" />
      <ServiceCards except={s.slug} />
    </section>

    <CtaBand title={<>Ready to start your <em>{s.name.toLowerCase()}</em>?</>} text="Create your account, upload your first document, and our team takes it from there." />
  </PublicPage>;
}
