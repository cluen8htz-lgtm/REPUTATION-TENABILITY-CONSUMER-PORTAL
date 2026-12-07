import { BookOpen, Car, CircleHelp, FileSearch, Gavel, Info, Landmark, Mail, MapPin, MessageSquareText, Phone, Receipt, Scale, Users, type LucideIcon } from "lucide-react";
import { MAIL_HREF, SMS_HREF, TEL_HREF } from "@/components/ContactMenu";

export type SiteMenuItem = { label: string; to: string; icon: LucideIcon; external?: boolean };

/** The public site's menu: one list for the desktop bar, the slide-out drawer and the footer. */
export const SITE_MENU: Array<{ title: string; items: SiteMenuItem[] }> = [
  {
    title: "Services",
    items: [
      { label: "Credit report audit", to: "/services/credit-report-audit", icon: FileSearch },
      { label: "Debt-collection lawsuits", to: "/services/debt-collection-lawsuits", icon: Landmark },
      { label: "Billing errors", to: "/services/billing-errors", icon: Receipt },
      { label: "Disputes", to: "/services/disputes", icon: Gavel },
      { label: "Repossession", to: "/services/repossession", icon: Car },
    ],
  },
  {
    title: "Company",
    items: [
      { label: "About us", to: "/about", icon: Info },
      { label: "Our team", to: "/team", icon: Users },
      { label: "Service areas", to: "/about#areas", icon: MapPin },
    ],
  },
  {
    title: "Resources",
    items: [
      { label: "Your rights", to: "/#foundation", icon: Scale },
      { label: "Education", to: "/#education", icon: BookOpen },
      { label: "FAQs", to: "/#faq", icon: CircleHelp },
    ],
  },
  {
    title: "Connect",
    items: [
      { label: "Call us", to: TEL_HREF, icon: Phone, external: true },
      { label: "Text us", to: SMS_HREF, icon: MessageSquareText, external: true },
      { label: "Email us", to: MAIL_HREF, icon: Mail, external: true },
    ],
  },
];

