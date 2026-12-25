import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarView, type CalendarPost } from "@/modules/posts/components/calendar-view";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { buttonVariants } from "@/shared/ui/button";
import { cn } from "@/shared/ui/cn";
import { PageHeader } from "@/shared/ui/section";
import { dayKey, localToUtc, utcToLocalInput } from "@/shared/time";

export const metadata: Metadata = { title: "Calendar" };

const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekStart = (key: string) => addDays(key, -((new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7)); // Monday

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const tz = current.workspace.timezone;
  const [{ t }, sp] = await Promise.all([getT(), searchParams]);
  const view = sp.view === "week" || sp.view === "list" ? sp.view : "month";
  const todayKey = dayKey(new Date(), tz);
  const anchor = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : todayKey;

  let days: string[];
  let prev: string;
  let next: string;
  if (view === "month") {
    const first = `${anchor.slice(0, 7)}-01`;
    const start = weekStart(first);
    days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
    const d = new Date(`${first}T00:00:00Z`);
    prev = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
    next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
  } else if (view === "week") {
    const start = weekStart(anchor);
    days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    prev = addDays(start, -7);
    next = addDays(start, 7);
  } else {
    days = Array.from({ length: 31 }, (_, i) => addDays(anchor, i));
    prev = addDays(anchor, -31);
    next = addDays(anchor, 31);
  }

  const from = localToUtc(`${days[0]}T00:00`, tz)!;
  const to = localToUtc(`${addDays(days.at(-1)!, 1)}T00:00`, tz)!;
  const [posts, overview] = await Promise.all([container().services.posts.calendar(actor, { from, to }), container().services.connections.overview(actor)]);
  const accountName = Object.fromEntries(overview.accounts.map((a) => [a.id, a.platform === "INSTAGRAM" ? "IG" : "FB"]));
  const items: CalendarPost[] = posts
    .map((p) => {
      const at = p.scheduledAt ?? p.publishedAt ?? p.updatedAt;
      return {
        id: p.id,
        dayKey: dayKey(at, tz),
        time: utcToLocalInput(at, tz).slice(11),
        status: p.status,
        summary: p.content.slice(0, 80),
        platforms: [...new Set(p.targets.map((x) => accountName[x.socialAccountId] ?? "?"))],
      };
    })
    .sort((a, b) => (a.dayKey + a.time).localeCompare(b.dayKey + b.time));

  const title = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${view === "month" ? `${anchor.slice(0, 7)}-01` : days[0]}T00:00:00Z`));
  const href = (v: string, d: string) => `/app/calendar?view=${v}&date=${d}`;

  return (
    <>
      <PageHeader
        title={t("calendar.title")}
        actions={
          <Link href="/app/compose" className={buttonVariants()}>
            <Plus aria-hidden /> {t("nav.compose")}
          </Link>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Link href={href(view, prev)} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label={t("calendar.prev")}>
            <ChevronLeft aria-hidden />
          </Link>
          <Link href={href(view, todayKey)} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            {t("calendar.today")}
          </Link>
          <Link href={href(view, next)} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label={t("calendar.next")}>
            <ChevronRight aria-hidden />
          </Link>
          <h2 className="ml-2 text-base font-semibold">{title}</h2>
        </div>
        <nav className="flex gap-1" aria-label={t("calendar.title")}>
          {(["month", "week", "list"] as const).map((v) => (
            <Link key={v} href={href(v, anchor)} aria-current={view === v ? "page" : undefined} className={cn(buttonVariants({ variant: view === v ? "primary" : "secondary", size: "sm" }), v !== "list" && "hidden md:inline-flex")}>
              {t(`calendar.${v}`)}
            </Link>
          ))}
        </nav>
      </div>
      <CalendarView view={view} days={days} monthKey={anchor.slice(0, 7)} todayKey={todayKey} posts={items} t={t} />
    </>
  );
}
