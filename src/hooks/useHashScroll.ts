import { useEffect } from "react";
import { useLocation } from "react-router";

/** Scrolls to "#section" after navigating to a link like "/#services" (the router does not do it by itself). */
export function useHashScroll() {
  const { hash, pathname } = useLocation();
  useEffect(() => {
    if (!hash) { window.scrollTo({ top: 0 }); return; }
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [hash, pathname]);
}
