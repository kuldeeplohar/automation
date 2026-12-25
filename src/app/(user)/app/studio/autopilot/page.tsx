import type { Metadata } from "next";
import { AutopilotForm } from "@/modules/ai/components/autopilot-form";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import { utcToLocalInput } from "@/shared/time";
import { saveAutopilotAction, setAutopilotPausedAction } from "./actions";

export const metadata: Metadata = { title: "Autopilot" };

export default async function AutopilotPage() {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, cfg, overview] = await Promise.all([getT(), services.autopilot.get(actor), services.connections.overview(actor)]);
  return (
    <>
      <PageHeader title={t("autopilot.title")} description={t("autopilot.subtitle")} />
      <AutopilotForm
        config={{
          enabled: cfg.enabled,
          paused: cfg.paused,
          topics: cfg.topics,
          days: cfg.days,
          times: cfg.times,
          targets: cfg.targets,
          mode: cfg.mode,
          dailyCap: cfg.dailyCap,
          language: cfg.language,
          nextSlot: cfg.nextSlotAt ? `${utcToLocalInput(cfg.nextSlotAt, current.workspace.timezone).replace("T", " ")} (${current.workspace.timezone})` : null,
          lastError: cfg.lastError,
        }}
        accounts={overview.accounts.filter((a) => a.status === "ACTIVE").map((a) => ({ id: a.id, platform: a.platform, label: a.platform === "INSTAGRAM" && a.username ? `@${a.username}` : a.name }))}
        save={saveAutopilotAction}
        setPaused={setAutopilotPausedAction}
      />
    </>
  );
}
