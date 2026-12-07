/**
 * The site is installable (service worker). After a deploy, the browser first shows the cached copy and installs the
 * new version in the background; without this, staff kept seeing the old pages until a second refresh.
 * When the new version takes over, reload once — straight away unless someone is typing, else when they next
 * come back to the tab. Also checks for a new version whenever the tab is reopened.
 */
export function reloadOnNewVersion() {
  if (!("serviceWorker" in navigator) || !navigator.serviceWorker.controller) return; // first visit: nothing stale
  let done = false;
  const typing = () => { const el = document.activeElement; return !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); };
  const reload = () => { if (!done) { done = true; window.location.reload(); } };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!typing()) return reload();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reload(); });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => undefined);
  });
}
