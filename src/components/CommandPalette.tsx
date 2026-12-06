import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type { LucideIcon } from "lucide-react";
import { CalendarPlus, Download } from "lucide-react";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";

export type PaletteLink = { to: string; label: string; icon: LucideIcon };

/** ⌘K / Ctrl+K quick navigation and actions, for the pages of the current portal. */
export function CommandPalette({ pages }: { pages: PaletteLink[] }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const office = pages[0]?.to.startsWith("/office");
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setOpen((v) => !v); }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("open-command-palette", onOpen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("open-command-palette", onOpen); };
  }, []);
  const go = (to: string) => { setOpen(false); navigate(to); };
  const download = (href: string) => { setOpen(false); window.location.href = href; };
  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Jump to a page or run an action">
      <CommandInput placeholder="Type a page or action…" />
      <CommandList>
        <CommandEmpty>No matches.</CommandEmpty>
        <CommandGroup heading="Go to">
          {pages.map(({ to, label, icon: Icon }) => <CommandItem key={to} onSelect={() => go(to)}><Icon />{label}</CommandItem>)}
        </CommandGroup>
        {office && <CommandGroup heading="Actions (selected client)">
          <CommandItem onSelect={() => download("/api/bundles/fcba.zip")}><Download />Download FCBA exhibit bundle<CommandShortcut>.zip</CommandShortcut></CommandItem>
          <CommandItem onSelect={() => download("/api/calendar/deadlines.ics")}><CalendarPlus />Add deadlines to my calendar<CommandShortcut>.ics</CommandShortcut></CommandItem>
        </CommandGroup>}
      </CommandList>
    </CommandDialog>
  );
}
