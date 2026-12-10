import { Mail, Phone } from "lucide-react";
import { Link } from "react-router";
import { BRAND } from "@contracts/portal";
import { MAIL_HREF, TEL_HREF } from "@/components/ContactMenu";
import { MenuLink } from "@/components/PublicHeader";
import { SITE_MENU } from "@/lib/site-menu";

/** Copyright line shown in the website footer and at the bottom of the portal app. */
export function CopyrightNotice() {
  const year = new Date().getFullYear();
  return <>© 2026{year > 2026 ? `–${year}` : ""} {BRAND.name}. All rights reserved. Website, portal and app software are proprietary and protected by copyright.</>;
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <Link to="/" className="site-logo light" aria-label="Reputation Tenability home"><img src="/rt-badge-gold-on-dark.webp" alt="Reputation Tenability" width="720" height="448" /></Link>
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
        <p><CopyrightNotice /></p>
        <p><Link to="/login">Log in</Link> · <Link to="/signup">Sign up</Link> · <a href={`https://${BRAND.website}`}>{BRAND.website}</a></p>
        <p className="legal-note">Reputation Tenability is a credit-repair and financial-consulting business, not a law firm. Information is general education, not legal advice. No credit-report deletion, score improvement, debt elimination, or lawsuit outcome is guaranteed.</p>
      </div>
    </footer>
  );
}
