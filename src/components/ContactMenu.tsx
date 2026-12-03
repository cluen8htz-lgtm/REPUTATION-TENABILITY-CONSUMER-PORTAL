import { useEffect, useRef, useState } from "react";
import { Mail, MessageCircle, MessageSquareText, Phone, X } from "lucide-react";
import { BRAND } from "@contracts/portal";

const digits = BRAND.phone.replace(/\D/g, "");
export const TEL_HREF = `tel:+1${digits}`;
export const SMS_HREF = `sms:+1${digits}`;
export const MAIL_HREF = `mailto:${BRAND.email}`;

/** Floating contact button: opens Call / Text / Email choices (works in in-app browsers too). */
export function ContactMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onClick); };
  }, [open]);

  return (
    <div className="contact-menu" ref={root}>
      {open && (
        <div className="contact-sheet" role="menu" aria-label="Contact Reputation Tenability">
          <p className="contact-sheet-title">Contact us</p>
          <a role="menuitem" href={TEL_HREF}><Phone aria-hidden="true" /><span><strong>Call</strong><small>{BRAND.phone}</small></span></a>
          <a role="menuitem" href={SMS_HREF}><MessageSquareText aria-hidden="true" /><span><strong>Text</strong><small>{BRAND.phone}</small></span></a>
          <a role="menuitem" href={MAIL_HREF}><Mail aria-hidden="true" /><span><strong>Email</strong><small>{BRAND.email}</small></span></a>
        </div>
      )}
      <button type="button" className="float-contact" aria-expanded={open} aria-haspopup="menu" aria-label={open ? "Close contact options" : "Contact Reputation Tenability"} onClick={() => setOpen((v) => !v)}>
        {open ? <X aria-hidden="true" /> : <MessageCircle aria-hidden="true" />}
      </button>
    </div>
  );
}
