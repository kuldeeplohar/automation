"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog as Primitive } from "radix-ui";
import { useEffect, useMemo, useState } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import { cn } from "@/shared/ui/cn";
import type { NavItem } from "./nav-config";

/** Ctrl/Cmd+K: jump to any screen by typing. */
export function CommandMenu({ items }: { items: NavItem[] }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) => !q || t(i.labelKey).toLowerCase().includes(q) || i.href.includes(q));
  }, [items, query, t]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  return (
    <Primitive.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setActive(0);
      }}
    >
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Primitive.Content className="fixed top-[15%] left-1/2 z-50 w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 rounded-lg border border-border bg-surface shadow-xl" aria-describedby={undefined}>
          <Primitive.Title className="sr-only">{t("common.commandMenu")}</Primitive.Title>
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="size-4 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, results.length - 1));
                if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
                if (e.key === "Enter" && results[active]) go(results[active].href);
              }}
              role="combobox"
              aria-expanded="true"
              aria-controls="command-results"
              aria-activedescendant={results[active] ? `cmd-${active}` : undefined}
              aria-label={t("common.commandSearch")}
              className="min-h-12 w-full bg-transparent text-base outline-none sm:text-sm"
              placeholder={t("common.commandSearch")}
            />
          </div>
          <ul id="command-results" role="listbox" className="max-h-80 overflow-y-auto p-1">
            {results.length === 0 ? <li className="px-3 py-6 text-center text-sm text-muted-foreground">{t("common.commandEmpty")}</li> : null}
            {results.map((item, i) => (
              <li key={item.href} id={`cmd-${i}`} role="option" aria-selected={i === active}>
                <button type="button" onMouseEnter={() => setActive(i)} onClick={() => go(item.href)} className={cn("flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm", i === active && "bg-surface-muted")}>
                  <item.icon className="size-4 text-muted-foreground" aria-hidden />
                  {t(item.labelKey)}
                </button>
              </li>
            ))}
          </ul>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
