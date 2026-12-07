import type { ReactNode } from "react";
import { useHashScroll } from "@/hooks/useHashScroll";
import { PublicHeader } from "./PublicHeader";
import { SiteFooter } from "./SiteSections";
import { ContactMenu } from "./ContactMenu";

/** Light public page: fixed header with the right-hand menu, content, dark footer. */
export function PublicPage({ children, className = "" }: { children: ReactNode; className?: string }) {
  useHashScroll();
  return <div className={`site-page ${className}`}>
    <PublicHeader />
    <main id="main">{children}</main>
    <ContactMenu />
    <SiteFooter />
  </div>;
}
