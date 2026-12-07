import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Fingerprint, Menu, UserPlus, UserRound, X } from "lucide-react";
import { type SiteMenuItem as Item, SITE_MENU } from "@/lib/site-menu";

/** A menu link: router links for pages, plain links for tel:/sms:/mailto: and same-page anchors. */
export function MenuLink({ item, className, onClick, icon = true }: { item: Item; className?: string; onClick?: () => void; icon?: boolean }) {
  const Icon = item.icon;
  const body = <>{icon && <Icon aria-hidden="true" />}<span>{item.label}</span></>;
  if (item.external) return <a className={className} href={item.to} onClick={onClick}>{body}</a>;
  return <Link className={className} to={item.to} onClick={onClick}>{body}</Link>;
}

/** Public header: logo left, Sign up / Log in and the menu button right; the menu slides in from the right. */
export function PublicHeader() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("menu-locked");
    return () => { document.removeEventListener("keydown", onKey); document.documentElement.classList.remove("menu-locked"); };
  }, [open]);

  const close = () => setOpen(false);
  return <>
    <header className="site-header">
      <div className="site-header-inner">
        <Link to="/" className="site-logo" aria-label="Reputation Tenability home">
          <img src="/reputation-tenability-logo-600.webp" alt="" />
          <span>REPUTATION<br />TENABILITY</span>
        </Link>
        <nav className="site-nav" aria-label="Main navigation">
          <Link to="/#services">Services</Link>
          <Link to="/about">About us</Link>
          <Link to="/team">Our team</Link>
          <Link to="/#education">Education</Link>
        </nav>
        <div className="site-actions">
          <Link to="/signup" className="site-text-action"><UserPlus aria-hidden="true" />Sign up</Link>
          <Link to="/login" className="site-text-action"><Fingerprint aria-hidden="true" />Log in</Link>
          <button type="button" className="site-burger" aria-label="Open menu" aria-expanded={open} aria-controls="site-drawer" onClick={() => setOpen(true)}><Menu aria-hidden="true" /></button>
        </div>
      </div>
    </header>

    <div className={`site-overlay${open ? " open" : ""}`} onClick={close} aria-hidden="true" />
    <aside id="site-drawer" className={`site-drawer${open ? " open" : ""}`} aria-label="Menu" aria-hidden={!open} inert={!open}>
      <div className="site-drawer-top">
        <Link to="/" className="site-logo small" onClick={close}><img src="/reputation-tenability-logo-600.webp" alt="" /><span>REPUTATION<br />TENABILITY</span></Link>
        <button type="button" className="site-drawer-close" aria-label="Close menu" onClick={close}><X aria-hidden="true" /></button>
      </div>
      <div className="site-drawer-body">
        <div className="site-welcome">
          <span className="site-welcome-avatar"><UserRound aria-hidden="true" /></span>
          <span><strong>Welcome</strong><small>Sign in to your client portal</small></span>
        </div>
        <div className="site-auth">
          <Link to="/signup" className="site-auth-signup" onClick={close}><UserPlus aria-hidden="true" />Sign up</Link>
          <Link to="/login" className="site-auth-login" onClick={close}><Fingerprint aria-hidden="true" />Log in</Link>
        </div>
        {SITE_MENU.map((group) => <nav key={group.title} className="site-drawer-group" aria-label={group.title}>
          <p>{group.title}</p>
          {group.items.map((item) => <MenuLink key={item.label} item={item} className="site-drawer-link" onClick={close} />)}
        </nav>)}
      </div>
    </aside>
  </>;
}
