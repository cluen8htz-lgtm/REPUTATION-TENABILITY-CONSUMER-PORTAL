import { type ReactNode, useEffect, useState } from "react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router";
import { BookOpen, FileSearch, Gavel, Scale, Bot, Library, ShieldCheck, FilePen, BriefcaseBusiness, KeyRound, Landmark, Car, ClipboardList, FileText, LayoutDashboard, LogOut, Menu, PhoneCall, TriangleAlert, UserRound, Sparkles, UserPlus, Users, Video, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { LOGIN_PATH } from "@/const";
import { trpc } from "@/providers/trpc";
import { useSelectClient } from "@/hooks/useSelectClient";
import { AuthLayoutSkeleton } from "./AuthLayoutSkeleton";
import { CommandPalette, type PaletteLink } from "./CommandPalette";
import { EmptyState } from "./PortalComponents";
import { CopyrightNotice } from "./SiteSections";

type NavItem = PaletteLink & { end?: boolean };

/** Client portal: only what the client fills in or uses themselves. */
const CLIENT_NAV: NavItem[] = [
  { to: "/portal/intake", label: "Client intake", icon: UserRound },
  { to: "/portal/lawsuit", label: "My lawsuit", icon: Landmark },
  { to: "/portal/calls", label: "Call log", icon: PhoneCall },
  { to: "/portal/learn", label: "Learn", icon: BookOpen },
  { to: "/portal/videos", label: "Video classes", icon: Video },
  { to: "/portal/account", label: "Account", icon: KeyRound },
];

/** Back office: staff work on one client's file at a time. */
const OFFICE_NAV: NavItem[] = [
  { to: "/office", label: "Clients", icon: Users, end: true },
  { to: "/office/new", label: "New client", icon: UserPlus },
  { to: "/office/overview", label: "Overview", icon: LayoutDashboard },
  { to: "/office/agent", label: "AI agent", icon: Sparkles },
  { to: "/office/intake", label: "Intake review", icon: ClipboardList },
  { to: "/office/cases", label: "Court cases", icon: BriefcaseBusiness },
  { to: "/office/lawsuit", label: "Debt-collection lawsuit", icon: Landmark },
  { to: "/office/documents", label: "Documents", icon: FileText },
  { to: "/office/billing-error", label: "Billing error", icon: TriangleAlert },
  { to: "/office/audit", label: "Credit report audit", icon: FileSearch },
  { to: "/office/disputes", label: "Dispute Center", icon: Gavel },
  { to: "/office/caselaw", label: "Case-law bank", icon: Scale },
  { to: "/office/operator", label: "The Operator", icon: Bot },
  { to: "/office/templates", label: "Template revision", icon: FilePen },
  { to: "/office/output", label: "Output contract", icon: ShieldCheck },
  { to: "/office/calls", label: "Call log", icon: PhoneCall },
  { to: "/office/repossession", label: "Repossession", icon: Car },
  { to: "/office/workspace", label: "Litigation Counsel workspace", icon: Library },
  { to: "/office/videos", label: "Video classes", icon: Video },
  { to: "/office/learn", label: "Learn", icon: BookOpen },
  { to: "/office/account", label: "Account", icon: KeyRound },
];

/** Client portal layout. Staff are sent to the same page in the back office. */
export function ClientLayout() {
  const auth = useAuth({ redirectOnUnauthenticated: true, redirectPath: LOGIN_PATH });
  const location = useLocation();
  if (auth.isLoading) return <AuthLayoutSkeleton />;
  if (!auth.user) return null;
  if (auth.user.role === "admin") return <Navigate to={location.pathname.replace(/^\/portal/, "/office") + location.search} replace />;
  return <Shell label="CLIENT PORTAL" nav={CLIENT_NAV} auth={auth} light client><Outlet /></Shell>;
}

/** Back-office layout (staff only), with the client picker at the top. */
export function OfficeLayout() {
  const auth = useAuth({ redirectOnUnauthenticated: true, redirectPath: LOGIN_PATH });
  if (auth.isLoading) return <AuthLayoutSkeleton />;
  if (!auth.user) return null;
  if (auth.user.role !== "admin") return <Navigate to="/portal/intake" replace />;
  return <Shell label="BACK OFFICE" nav={OFFICE_NAV} auth={auth} picker={<ClientPicker />} light client><Outlet /></Shell>;
}

/** Wraps back-office pages that show one client's file. */
export function RequireClient({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (!user?.officeClient) return <EmptyState title="Choose a client first" text="Pick a client at the top of the menu, or from the Clients page. This page then shows that client's file." link="/office" linkText="Go to Clients" />;
  return <>{children}</>;
}

function ClientPicker() {
  const { user } = useAuth();
  const clients = trpc.office.clients.useQuery();
  const select = useSelectClient();
  const current = user?.officeClient?.id ?? "";
  return <label className="office-picker">
    <span>Client file</span>
    <select value={current} disabled={select.isPending} onChange={(e) => select.mutate({ clientId: e.target.value ? Number(e.target.value) : null })}>
      <option value="">Choose a client</option>
      {(clients.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name || c.email || `Client ${c.id}`}</option>)}
    </select>
  </label>;
}

function Shell({ label, nav, auth, picker, light = false, client = false, children }: { label: string; nav: NavItem[]; auth: ReturnType<typeof useAuth>; picker?: ReactNode; light?: boolean; client?: boolean; children: ReactNode }) {
  const { user, logout } = auth;
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) { if (event.key === "Escape") setMenuOpen(false); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!user) return null;
  const home = nav[0].to;

  return (
    <div className={`workspace-shell${light ? " light" : ""}${client ? " client" : ""}`}>
      <aside className="workspace-sidebar">
        <NavLink to="/" className="workspace-brand">
          <img src={light ? "/rt-badge-gold.webp" : "/rt-badge-gold-on-dark.webp"} alt="Reputation Tenability" width="720" height="448" />
        </NavLink>
        <p className="workspace-label">{label}</p>
        {picker}
        <button type="button" className="palette-hint" onClick={() => window.dispatchEvent(new Event("open-command-palette"))}><span>Search & jump</span><kbd>⌘K</kbd></button>
        <nav aria-label={label}>
          {nav.map((item) => <WorkspaceLink key={item.to} {...item} />)}
        </nav>
        <div className="workspace-account">
          <span className="account-avatar">{user.name?.charAt(0).toUpperCase() ?? "C"}</span>
          <div><strong>{user.name || "Client"}</strong><small>{user.email}</small></div>
          <button type="button" onClick={logout} aria-label="Sign out"><LogOut /></button>
        </div>
      </aside>

      <header className="workspace-mobile-header">
        <NavLink to={home} className="workspace-brand"><img src={light ? "/rt-badge-gold.webp" : "/rt-badge-gold-on-dark.webp"} alt="Reputation Tenability" width="720" height="448" /></NavLink>
        <button type="button" onClick={() => setMenuOpen(true)} aria-label="Open navigation"><Menu /></button>
      </header>

      {menuOpen && <button className="menu-backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
      <div className={`mobile-menu ${menuOpen ? "open" : ""}`} aria-hidden={!menuOpen}>
        <div className="mobile-menu-top"><strong>{label}</strong><button type="button" onClick={() => setMenuOpen(false)} aria-label="Close navigation"><X /></button></div>
        <div className="mobile-menu-user">
          <span className="account-avatar">{user.name?.charAt(0).toUpperCase() ?? "C"}</span>
          <span><strong>{user.name || "Welcome"}</strong><small>{user.email}</small></span>
        </div>
        {picker}
        <nav aria-label={`Mobile ${label.toLowerCase()}`}>
          {nav.map((item) => <WorkspaceLink key={item.to} {...item} onSelect={() => setMenuOpen(false)} />)}
        </nav>
        <button type="button" className="mobile-signout" onClick={logout}><LogOut />Sign out</button>
      </div>

      <CommandPalette pages={nav} />
      <main className="workspace-main" id="main">{children}<footer className="workspace-footer"><p><CopyrightNotice /></p></footer></main>
    </div>
  );
}

function WorkspaceLink({ to, label, icon: Icon, end, onSelect }: NavItem & { onSelect?: () => void }) {
  return <NavLink to={to} end={end} onClick={onSelect} className={({ isActive }) => `workspace-link ${isActive ? "active" : ""}`}><Icon aria-hidden="true" /><span>{label}</span></NavLink>;
}
