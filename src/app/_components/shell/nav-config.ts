import { Activity, BarChart3, Bot, Briefcase, CalendarDays, Flag, Gauge, ListChecks, ScrollText, Users, Webhook, Inbox, MessageCircle, Workflow, FileText, ImageIcon, LayoutDashboard, Link2, Palette, PenSquare, Settings, Shield, Sparkles, type LucideIcon } from "lucide-react";
import type { MessageKey } from "@/shared/i18n/messages";

export interface NavItem {
  href: string;
  labelKey: MessageKey;
  icon: LucideIcon;
  /** Exact match only (for index routes). */
  exact?: boolean;
}

/** Grows phase by phase as screens ship. The first four go in the phone bottom bar. */
export const USER_NAV: NavItem[] = [
  { href: "/app", labelKey: "nav.dashboard", icon: LayoutDashboard, exact: true },
  { href: "/app/calendar", labelKey: "nav.calendar", icon: CalendarDays },
  { href: "/app/compose", labelKey: "nav.compose", icon: PenSquare },
  { href: "/app/studio", labelKey: "nav.studio", icon: Sparkles },
  { href: "/app/inbox", labelKey: "nav.inbox", icon: Inbox },
  { href: "/app/media", labelKey: "nav.media", icon: ImageIcon },
  { href: "/app/comments", labelKey: "nav.comments", icon: MessageCircle },
  { href: "/app/automations", labelKey: "nav.automations", icon: Workflow },
  { href: "/app/templates", labelKey: "nav.templates", icon: FileText },
  { href: "/app/brand", labelKey: "nav.brand", icon: Palette },
  { href: "/app/analytics", labelKey: "nav.analytics", icon: BarChart3 },
  { href: "/app/connections", labelKey: "nav.connections", icon: Link2 },
  { href: "/app/usage", labelKey: "nav.usage", icon: Gauge },
  { href: "/app/settings", labelKey: "nav.settings", icon: Settings },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", labelKey: "nav.adminOverview", icon: Shield, exact: true },
  { href: "/admin/users", labelKey: "nav.adminUsers", icon: Users },
  { href: "/admin/plans", labelKey: "nav.adminPlans", icon: Briefcase },
  { href: "/admin/connections", labelKey: "nav.adminConnections", icon: Activity },
  { href: "/admin/jobs", labelKey: "nav.adminJobs", icon: ListChecks },
  { href: "/admin/webhooks", labelKey: "nav.adminWebhooks", icon: Webhook },
  { href: "/admin/ai", labelKey: "nav.aiSettings", icon: Bot },
  { href: "/admin/flags", labelKey: "nav.adminFlags", icon: Flag },
  { href: "/admin/audit", labelKey: "nav.adminAudit", icon: ScrollText },
];

export function isActive(pathname: string, item: NavItem): boolean {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}
