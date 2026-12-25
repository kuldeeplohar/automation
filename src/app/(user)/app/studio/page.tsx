import type { Metadata } from "next";
import { Studio } from "@/modules/ai/components/studio";
import type { StudioActions } from "@/modules/ai/components/types";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import { generateAction, generateImageAction, regeneratePartAction, useVariantAction } from "./actions";

export const metadata: Metadata = { title: "AI studio" };

const actions = { generate: generateAction, regeneratePart: regeneratePartAction, generateImage: generateImageAction, useVariant: useVariantAction } as StudioActions;

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, { template }, templates, overview, configured, usage] = await Promise.all([
    getT(),
    searchParams,
    services.templates.list(actor),
    services.connections.overview(actor),
    services.aiSettings.isConfigured(),
    services.usage.summary(current.workspace),
  ]);
  const ai = usage.metrics.filter((m) => m.metric !== "posts");
  return (
    <>
      <PageHeader
        title={t("studio.title")}
        description={t("studio.subtitle")}
        actions={
          <p className="text-xs text-muted-foreground tabular-nums">
            {t("studio.usage")}: {ai.map((m) => `${t(`usage.${m.metric}`)} ${m.used}/${m.limit ?? "∞"}`).join(" · ")}
          </p>
        }
      />
      <Studio
        templates={templates.map((x) => ({ id: x.id, name: x.name, body: x.body, defaults: x.defaults }))}
        initialTemplateId={typeof template === "string" && templates.some((x) => x.id === template) ? template : null}
        accounts={overview.accounts
          .filter((a) => a.status !== "REMOVED")
          .map((a) => ({
            id: a.id,
            platform: a.platform,
            label: a.platform === "INSTAGRAM" && a.username ? `@${a.username}` : a.name,
            publishable: a.status === "ACTIVE" && a.capabilities[a.platform === "INSTAGRAM" ? "IG_PUBLISH" : "PAGE_PUBLISH"]?.state === "AVAILABLE",
          }))}
        configured={configured}
        actions={actions}
      />
    </>
  );
}
