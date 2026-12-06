import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Download, Library, Search, TriangleAlert } from "lucide-react";
import { EmptyState, LoadingPanel, PageTitle } from "@/components/PortalComponents";

type Section = { id: string; path: string; group: string; title: string; module: string | null; text: string };
type Workspace = { build: string; title: string; compiled: string; pages: number; knownGaps: string[]; sections: Section[] };

/** Platform modules named in the document's incorporation map, and where each one stands today. */
const MODULES: { name: string; status: string; link?: string }[] = [
  { name: "Evidence engine", status: "On the website and app: Billing error → Evidence log, Violation log, List of exhibits", link: "/portal/billing-error" },
  { name: "Intake", status: "On the website and app: My intake → case questionnaire, extraction sheets with red flags, master timeline, routing", link: "/portal/intake" },
  { name: "Dispute Center", status: "On the website and app: bureau-first packets, furnisher escalation by playbook, 30-day clocks, violation rows", link: "/portal/disputes" },
  { name: "Proof of Service", status: "On the website and app: Billing error → Proof of service (certified-mail register)", link: "/portal/billing-error" },
  { name: "Audit", status: "On the website and app: Credit report audit (12-flag Metro 2 matrix, field verdicts, letters)", link: "/portal/audit" },
  { name: "Case-law bank", status: "On the website and app: 8-part entries, review gate, append-only corrections, binding weight by state, retrieval, PRECEDENT ATTACHED blocks", link: "/portal/caselaw" },
  { name: "The Operator", status: "On the website and app: the ten Blueprint rules checked live, per-file output contract, injury question, suggested violation rows, JSON backup", link: "/portal/operator" },
  { name: "Template revision", status: "On the website and app: six locks (fact, doctrine, statute, specificity, exhibit, clock), accept/reject each change, logged review gate, hand-off to the Output contract", link: "/portal/templates" },
  { name: "Output contract", status: "On the website and app: Section 13 block on every document, THE CHIEF quality gates, FL/CA state conversion note, ship-and-freeze", link: "/portal/output" },
];

const GROUP_ORDER = ["Workspace", "Setup", "Rules", "Stages", "References"];

function count(text: string, q: string) {
  if (!q) return 0;
  let n = 0;
  for (let i = text.toLowerCase().indexOf(q); i !== -1; i = text.toLowerCase().indexOf(q, i + q.length)) n++;
  return n;
}

function Highlighted({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi"));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

/** The ICM workspace document, split into its files: read, search, download the original PDF. */
export default function WorkspacePage() {
  const [doc, setDoc] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState("build-header");

  useEffect(() => {
    fetch("/api/workspace", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setDoc)
      .catch(() => setError("The workspace could not be loaded. Refresh the page to try again."));
  }, []);

  const q = query.trim().toLowerCase();
  const hits = useMemo(() => new Map((doc?.sections ?? []).map((s) => [s.id, count(`${s.title}\n${s.text}`, q)])), [doc, q]);
  const visible = (doc?.sections ?? []).filter((s) => !q || (hits.get(s.id) ?? 0) > 0);
  const current = visible.find((s) => s.id === openId) ?? visible[0];

  if (error) return <EmptyState title="Workspace unavailable" text={error} />;
  if (!doc) return <LoadingPanel />;

  return <>
    <PageTitle
      eyebrow={`WORKSPACE · BUILD ${doc.build}`}
      title="The Litigation Counsel workspace"
      description={`The full ${doc.pages}-page workspace document (compiled ${doc.compiled}), split into its ${doc.sections.length} files. Educational litigation-support material, not legal advice.`}
      action={<a className="gold-button" href="/api/workspace/pdf"><Download />Original PDF</a>}
    />

    {doc.knownGaps.map((gap) => <p key={gap} className="workspace-gap"><TriangleAlert />{gap}</p>)}

    <div className="workspace-doc">
      <aside className="workspace-toc" aria-label="Workspace files">
        <label className="workspace-search"><Search /><span className="visually-hidden">Search the workspace</span><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search: DOFD, §1681i, Doctrine 3…" /></label>
        {q && <p className="workspace-hits">{visible.length ? `${visible.reduce((n, s) => n + (hits.get(s.id) ?? 0), 0)} matches in ${visible.length} files` : "No matches"}</p>}
        {GROUP_ORDER.map((group) => {
          const items = visible.filter((s) => s.group === group);
          if (!items.length) return null;
          return <div key={group}>
            <p className="overline">{group}</p>
            {items.map((s) => <button key={s.id} type="button" className={s.id === current?.id ? "active" : ""} onClick={() => { setOpenId(s.id); if (window.innerWidth < 960) document.querySelector(".workspace-reader")?.scrollIntoView({ behavior: "smooth" }); }}>
              <span>{s.title}</span>
              <small>{s.path}{q ? ` · ${hits.get(s.id)}` : ""}</small>
            </button>)}
          </div>;
        })}
      </aside>

      <article className="workspace-reader">
        {current ? <>
          <p className="overline">{current.path}{current.module ? ` · feeds ${current.module}` : ""}</p>
          <h2>{current.title}</h2>
          {current.text.split("\n\n").map((para, i) => <p key={i}><Highlighted text={para} q={q} /></p>)}
        </> : <p>No file matches “{query}”.</p>}
      </article>
    </div>

    <section className="learning-section">
      <div className="section-heading"><div><p className="overline">INCORPORATION MAP</p><h2>Where each part lives on the platform</h2></div><Library /></div>
      <ul className="workspace-modules">
        {MODULES.map((m) => <li key={m.name}><strong>{m.name}</strong><span>{m.link ? <Link to={m.link}>{m.status}</Link> : m.status}</span></li>)}
      </ul>
    </section>
  </>;
}
