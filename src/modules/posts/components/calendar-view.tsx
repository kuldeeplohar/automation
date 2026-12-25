import Link from "next/link";
import type { Translator } from "@/shared/i18n/messages";
import type { MessageKey } from "@/shared/i18n/messages";
import { Badge } from "@/shared/ui/badge";
import { cn } from "@/shared/ui/cn";
import { STATUS_TONE } from "./status-tone";

export interface CalendarPost {
  id: string;
  dayKey: string;
  time: string;
  status: string;
  summary: string;
  platforms: string[];
}

/** Month grid / week columns on wide screens; an agenda list on phones (and in list view). */
export function CalendarView({
  view,
  days,
  monthKey,
  todayKey,
  posts,
  t,
}: {
  view: "month" | "week" | "list";
  days: string[];
  monthKey: string;
  todayKey: string;
  posts: CalendarPost[];
  t: Translator;
}) {
  const byDay = new Map<string, CalendarPost[]>();
  for (const p of posts) byDay.set(p.dayKey, [...(byDay.get(p.dayKey) ?? []), p]);
  const weekday = (key: string, style: "short" | "long") => new Intl.DateTimeFormat("en-IN", { weekday: style, timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));
  const dayLabel = (key: string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));

  const item = (p: CalendarPost, compact: boolean) => (
    <Link key={p.id} href={`/app/posts/${p.id}`} className={cn("block rounded border border-border bg-surface px-2 py-1 text-left hover:border-accent", compact ? "text-xs" : "text-sm")}>
      <span className="flex items-center gap-1">
        <span className="font-medium tabular-nums">{p.time}</span>
        <span className="truncate text-muted-foreground">{p.platforms.join(" · ")}</span>
      </span>
      <span className="block truncate">{p.summary || "—"}</span>
      {!compact ? <Badge tone={STATUS_TONE[p.status]}>{t(`posts.status_${p.status}` as MessageKey)}</Badge> : null}
    </Link>
  );

  const agenda = (
    <ol className={cn("space-y-4", view !== "list" && "md:hidden")}>
      {days.filter((d) => byDay.has(d)).length === 0 ? (
        <li className="rounded-md border border-dashed border-border p-8 text-center">
          <p className="font-medium">{t("calendar.empty")}</p>
          <p className="text-sm text-muted-foreground">{t("calendar.emptyBody")}</p>
        </li>
      ) : null}
      {days
        .filter((d) => byDay.has(d))
        .map((d) => (
          <li key={d}>
            <h3 className={cn("mb-2 text-sm font-medium", d === todayKey && "text-accent")}>{dayLabel(d)}</h3>
            <div className="space-y-2">{byDay.get(d)!.map((p) => item(p, false))}</div>
          </li>
        ))}
    </ol>
  );

  if (view === "list") return agenda;

  return (
    <>
      {agenda}
      <div className="hidden md:block">
        <div className="grid grid-cols-7 border-t border-l border-border text-sm">
          {days.slice(0, 7).map((d) => (
            <div key={`h-${d}`} className="border-r border-b border-border bg-surface-muted px-2 py-1 text-xs font-medium text-muted-foreground">
              {weekday(d, "short")}
            </div>
          ))}
          {days.map((d) => {
            const list = byDay.get(d) ?? [];
            const outside = view === "month" && !d.startsWith(monthKey);
            return (
              <div key={d} className={cn("space-y-1 border-r border-b border-border p-1.5", view === "week" ? "min-h-64" : "min-h-28", outside && "bg-surface-muted/50 text-muted-foreground")}>
                <div className={cn("text-xs tabular-nums", d === todayKey && "inline-flex size-6 items-center justify-center rounded-full bg-accent font-medium text-accent-foreground")}>{Number(d.slice(8))}</div>
                {list.slice(0, view === "week" ? 20 : 3).map((p) => item(p, true))}
                {view === "month" && list.length > 3 ? <p className="text-xs text-muted-foreground">+{list.length - 3}</p> : null}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
