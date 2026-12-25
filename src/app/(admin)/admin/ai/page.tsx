import type { Metadata } from "next";
import { AiSettingsForm } from "@/modules/settings/components/ai-settings-form";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireAdminPage } from "@/server/session";
import { PageHeader, Section } from "@/shared/ui/section";
import { saveAiSettingsAction, testAiSettingsAction } from "./actions";

export const metadata: Metadata = { title: "AI settings" };

export default async function AdminAiPage() {
  const current = await requireAdminPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, settings, usage] = await Promise.all([getT(), services.aiSettings.view(actor), services.aiSettings.spend(actor, 30)]);
  const nf = new Intl.NumberFormat("en-IN");
  return (
    <>
      <PageHeader title={t("aiAdmin.title")} description={t("aiAdmin.subtitle")} />
      <Section id="models" title={t("aiAdmin.title")}>
        <AiSettingsForm settings={settings} save={saveAiSettingsAction} test={testAiSettingsAction} />
      </Section>
      <Section id="spend" title={t("aiAdmin.spend")}>
        {usage.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("aiAdmin.noUsage")}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-muted text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Model</th>
                  <th scope="col" className="px-3 py-2 font-medium">Type</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">{t("aiAdmin.calls")}</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">{t("aiAdmin.tokensIn")}</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">{t("aiAdmin.tokensOut")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {usage.map((u) => (
                  <tr key={`${u.model}-${u.type}`}>
                    <td className="px-3 py-2 font-mono text-xs">{u.model}</td>
                    <td className="px-3 py-2">{u.type}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{nf.format(u.count)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{nf.format(u.inputTokens)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{nf.format(u.outputTokens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}
