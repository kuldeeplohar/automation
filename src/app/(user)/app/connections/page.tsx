import type { Metadata } from "next";
import { ConnectionStatus } from "@/modules/connections/components/connection-status";
import { ConnectionWizard } from "@/modules/connections/components/connection-wizard";
import { StartConnection } from "@/modules/connections/components/start-connection";
import type { AccountView, ConnectionActions, ConnectionView, WebhookView } from "@/modules/connections/components/types";
import type { Feature } from "@/modules/connections/domain/features";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import {
  startConnectionAction,
  saveChecklistAction,
  goToStepAction,
  saveFeaturesAction,
  saveCredentialsAction,
  validateConnectionAction,
  selectAssetsAction,
  subscribeWebhooksAction,
  configureAppWebhookAction,
  runCapabilityTestAction,
  declareAdvancedAccessAction,
  updateTokenAction,
  disconnectAction,
  startLiveTestAction,
} from "./actions";

export const metadata: Metadata = { title: "Connections" };

const actions = {
  start: startConnectionAction,
  saveChecklist: saveChecklistAction,
  goToStep: goToStepAction,
  saveFeatures: saveFeaturesAction,
  saveCredentials: saveCredentialsAction,
  validate: validateConnectionAction,
  selectAssets: selectAssetsAction,
  subscribeWebhooks: subscribeWebhooksAction,
  configureAppWebhook: configureAppWebhookAction,
  runTest: runCapabilityTestAction,
  declareAdvancedAccess: declareAdvancedAccessAction,
  updateToken: updateTokenAction,
  disconnect: disconnectAction,
  startLiveTest: startLiveTestAction,
} as ConnectionActions;

export default async function ConnectionsPage() {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, overview] = await Promise.all([getT(), services.connections.overview(actor)]);
  const conn = overview.connection;

  if (!conn) {
    return (
      <>
        <PageHeader title={t("connections.title")} description={t("connections.subtitle")} />
        <StartConnection start={actions.start} />
      </>
    );
  }

  const view: ConnectionView = {
    status: conn.status,
    statusReason: conn.statusReason,
    appId: conn.appId,
    appSecretMask: conn.appSecretMask,
    tokenMask: conn.tokenMask,
    scopes: conn.scopes,
    tokenExpiresAt: conn.tokenExpiresAt?.toISOString() ?? null,
    lastCheckedAt: conn.lastCheckedAt?.toISOString() ?? null,
    step: conn.wizard.step,
    reached: conn.wizard.reached,
    checklist: conn.wizard.checklist,
    features: conn.wizard.features,
    validation: conn.wizard.validation ? { ...conn.wizard.validation, ranAt: conn.wizard.validation.ranAt.toISOString() } : null,
    discovered: conn.wizard.discovered,
    webhookSubscribedAt: conn.wizard.webhookSubscribedAt?.toISOString() ?? null,
  };
  const accounts: AccountView[] = overview.accounts.map((acc) => ({
    id: acc.id,
    platform: acc.platform,
    externalId: acc.externalId,
    name: acc.name,
    username: acc.username,
    avatarUrl: acc.avatarUrl,
    status: acc.status,
    capabilities: (Object.entries(acc.capabilities) as Array<[Feature, NonNullable<(typeof acc.capabilities)[Feature]>]>).map(([feature, rec]) => ({
      feature,
      state: rec.state,
      reason: rec.reason,
      declared: !!rec.advancedAccessDeclaredAt,
      testRunning: !!rec.liveTestStartedAt,
    })),
  }));
  const showWizard = conn.status === "DRAFT" || conn.wizard.step !== "test";
  const webhook: WebhookView | null = showWizard && conn.wizard.step === "webhook" ? await services.connections.webhookDetails(actor) : null;

  return (
    <>
      <PageHeader title={t("connections.title")} description={t("connections.subtitle")} />
      {showWizard ? (
        <ConnectionWizard view={view} accounts={accounts} webhook={webhook} actions={actions} />
      ) : (
        <ConnectionStatus view={view} accounts={accounts} actions={actions} timezone={current.workspace.timezone} />
      )}
    </>
  );
}
