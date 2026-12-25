import type { Metadata } from "next";
import { AutomationsManager } from "@/modules/automations/components/automations-manager";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import { deleteRuleAction, saveAutomationSettingsAction, saveRuleAction, setAutomationStoppedAction, simulateRuleAction } from "./actions";

export const metadata: Metadata = { title: "Automations" };

export default async function AutomationsPage() {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, rules, overview, runs, settings] = await Promise.all([
    getT(),
    services.automations.list(actor),
    services.connections.overview(actor),
    services.automations.runs(actor),
    services.automations.getSettings(actor),
  ]);
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "short", timeStyle: "short", timeZone: current.workspace.timezone });
  const names = Object.fromEntries(rules.map((r) => [r.id, r.name]));
  return (
    <>
      <PageHeader title={t("automations.title")} description={t("automations.subtitle")} />
      <AutomationsManager
        rules={rules.map((r) => ({ id: r.id, accountId: r.accountId, name: r.name, trigger: r.trigger, conditions: r.conditions, actions: r.actions, enabled: r.enabled, priority: r.priority }))}
        accounts={overview.accounts
          .filter((a) => a.status !== "REMOVED")
          .map((a) => {
            const cap = a.platform === "INSTAGRAM" ? a.capabilities.IG_COMMENT_WEBHOOKS : a.capabilities.PAGE_COMMENTS;
            return { id: a.id, platform: a.platform, label: a.platform === "INSTAGRAM" && a.username ? `@${a.username}` : a.name, locked: cap && cap.state !== "AVAILABLE" ? cap.reason : null };
          })}
        runs={runs.map((r) => ({ id: r.id, ruleName: names[r.automationId] ?? "—", result: r.result, reason: r.reason, at: fmt.format(r.createdAt) }))}
        settings={{
          stopped: settings.stopped,
          optOutWords: settings.optOutWords,
          humanPauseHours: settings.humanPauseHours,
          disclosureText: settings.disclosureText,
          disclosureGapHours: settings.disclosureGapHours,
          perAccountPerMinute: settings.perAccountPerMinute,
          humanAgentTagApproved: settings.humanAgentTagApproved,
          knowledgeBase: settings.knowledgeBase,
        }}
        actions={{ save: saveRuleAction, remove: deleteRuleAction, simulate: simulateRuleAction, saveSettings: saveAutomationSettingsAction, setStopped: setAutomationStoppedAction }}
      />
    </>
  );
}
