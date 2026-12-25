"use client";

import { Bell, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Shield, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/ui/cn";
import { Dialog, DialogContent, DialogTrigger } from "@/shared/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { logoutAction } from "../../_actions/session.actions";
import { OfflineBanner } from "../offline-banner";
import { CommandMenu } from "./command-menu";
import { ThemeToggle } from "../theme-toggle";
import { ADMIN_NAV, isActive, USER_NAV, type NavItem } from "./nav-config";

interface ShellUser {
  name: string;
  email: string;
  isAdmin: boolean;
}

const COLLAPSE_KEY = "sidebar-collapsed";

export function AppShell({
  appName,
  user,
  area,
  unread = 0,
  announcement = null,
  children,
}: {
  appName: string;
  user: ShellUser;
  area: "user" | "admin";
  unread?: number;
  announcement?: { title: string; body: string; tone: "info" | "warning" } | null;
  children: ReactNode;
}) {
  const t = useT();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  // Nav items hold icon components, so they are read here rather than passed from the server.
  const nav = area === "admin" ? ADMIN_NAV : USER_NAV;

  useEffect(() => {
    // Restore the tablet/desktop sidebar preference after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
  }, []);

  const toggle = () => {
    setCollapsed((c) => {
      window.localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      return !c;
    });
  };

  const primary = nav.slice(0, 4);
  const overflow = nav.slice(4);

  return (
    <div className="min-h-dvh">
      <CommandMenu items={nav} />
      <a href="#main" className="sr-only z-50 rounded-md bg-surface px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        {t("common.skipToContent")}
      </a>

      {/* Sidebar: icons only on tablet (or when collapsed), full on desktop. */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-surface md:flex",
          collapsed ? "w-(--sidebar-collapsed)" : "w-(--sidebar-collapsed) lg:w-(--sidebar-width)",
        )}
      >
        <div className="flex h-16 items-center gap-2 px-4">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-sm font-bold text-accent-foreground" aria-hidden>
            {appName.charAt(0)}
          </span>
          <span className={cn("truncate font-semibold", collapsed ? "sr-only" : "sr-only lg:not-sr-only")}>{appName}</span>
        </div>
        <nav aria-label={t("nav.mainNavigation")} className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {nav.map((item) => (
            <SidebarLink key={item.href} item={item} active={isActive(pathname, item)} collapsed={collapsed} label={t(item.labelKey)} />
          ))}
          {area === "user" && user.isAdmin ? (
            <SidebarLink
              item={{ href: "/admin", labelKey: "nav.admin", icon: Shield }}
              active={false}
              collapsed={collapsed}
              label={t("nav.admin")}
            />
          ) : null}
          {area === "admin" ? (
            <SidebarLink
              item={{ href: "/app", labelKey: "nav.backToApp", icon: UserRound }}
              active={false}
              collapsed={collapsed}
              label={t("nav.backToApp")}
            />
          ) : null}
        </nav>
        <div className="hidden border-t border-border p-3 lg:block">
          <Button variant="ghost" size="sm" onClick={toggle} aria-label={collapsed ? t("nav.expand") : t("nav.collapse")} block>
            {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
            <span className={cn(collapsed && "sr-only")}>{collapsed ? t("nav.expand") : t("nav.collapse")}</span>
          </Button>
        </div>
      </aside>

      <div className={cn("flex min-h-dvh flex-col md:pl-(--sidebar-collapsed)", !collapsed && "lg:pl-(--sidebar-width)")}>
        <header className="pt-safe sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
            <span className="truncate font-semibold md:hidden">{appName}</span>
            <span className="hidden md:block" />
            <div className="flex items-center gap-1">
              {area === "user" ? (
                <Link href="/app/notifications" className="relative inline-flex size-11 items-center justify-center rounded-md hover:bg-surface-muted" aria-label={unread ? t("notifications.unread", { n: unread }) : t("notifications.title")}>
                  <Bell className="size-5" aria-hidden />
                  {unread ? <span className="absolute top-2 right-2 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-medium text-white">{unread > 9 ? "9+" : unread}</span> : null}
                </Link>
              ) : null}
              <ThemeToggle />
              <UserMenu user={user} />
            </div>
          </div>
          <OfflineBanner />
          {announcement ? (
            <div role="status" className={cn("px-4 py-2 text-sm", announcement.tone === "warning" ? "bg-warning-soft text-warning-soft-foreground" : "bg-accent-soft text-accent-soft-foreground")}>
              <span className="font-medium">{announcement.title}</span> {announcement.body}
            </div>
          ) : null}
        </header>

        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom)+1.5rem)] sm:px-6 md:pb-10">
          {children}
        </main>
      </div>

      {/* Phone bottom navigation: four main items and "More". */}
      <nav
        aria-label={t("nav.mainNavigation")}
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface md:hidden"
      >
        <ul className="grid h-(--bottom-nav-height) grid-cols-5">
          {primary.map((item) => {
            const active = isActive(pathname, item);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-full flex-col items-center justify-center gap-1 text-xs",
                    active ? "font-medium text-accent" : "text-muted-foreground",
                  )}
                >
                  <item.icon className="size-5" aria-hidden />
                  <span className="max-w-full truncate px-1">{t(item.labelKey)}</span>
                </Link>
              </li>
            );
          })}
          <li className="col-start-5">
            <MoreSheet overflow={overflow} user={user} area={area} />
          </li>
        </ul>
      </nav>
    </div>
  );
}

function SidebarLink({ item, active, collapsed, label }: { item: NavItem; active: boolean; collapsed: boolean; label: string }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      title={label}
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-md px-3 text-sm",
        active ? "bg-accent-soft font-medium text-accent-soft-foreground" : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
      )}
    >
      <item.icon className="size-5 shrink-0" aria-hidden />
      <span className={cn("truncate", collapsed ? "sr-only" : "sr-only lg:not-sr-only")}>{label}</span>
    </Link>
  );
}

function MoreSheet({ overflow, user, area }: { overflow: NavItem[]; user: ShellUser; area: "user" | "admin" }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setOpen(false), [pathname]);
  const extra: NavItem[] = [
    ...overflow,
    ...(area === "user" && user.isAdmin ? [{ href: "/admin", labelKey: "nav.admin" as const, icon: Shield }] : []),
    ...(area === "admin" ? [{ href: "/app", labelKey: "nav.backToApp" as const, icon: UserRound }] : []),
  ];
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-muted-foreground">
        <Menu className="size-5" aria-hidden />
        {t("common.more")}
      </DialogTrigger>
      <DialogContent title={t("common.more")}>
        <ul className="space-y-1">
          {extra.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="flex min-h-11 items-center gap-3 rounded-md px-3 hover:bg-surface-muted">
                <item.icon className="size-5" aria-hidden />
                {t(item.labelKey)}
              </Link>
            </li>
          ))}
          <li>
            <form action={logoutAction}>
              <button type="submit" className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left hover:bg-surface-muted">
                <LogOut className="size-5" aria-hidden />
                {t("common.signOut")}
              </button>
            </form>
          </li>
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  const t = useT();
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <>
    <form ref={formRef} action={logoutAction} className="hidden" aria-hidden />
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("nav.account")}>
          <span className="flex size-8 items-center justify-center rounded-full bg-surface-muted text-sm font-medium" aria-hidden>
            {user.name.charAt(0).toUpperCase()}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="space-y-0.5">
          <span className="block truncate text-sm font-medium text-foreground">{user.name}</span>
          <span className="block truncate">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/app/settings">{t("nav.settings")}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => formRef.current?.requestSubmit()}>
          <LogOut aria-hidden />
          {t("common.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}
