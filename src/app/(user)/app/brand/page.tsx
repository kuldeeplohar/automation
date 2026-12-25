import type { Metadata } from "next";
import type { MediaActions } from "@/modules/media/components/types";
import { BrandForm } from "@/modules/users/components/brand-form";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import { completeUploadAction, cropMediaAction, deleteMediaAction, listMediaAction, requestUploadAction } from "../media/actions";
import { saveBrandProfileAction, saveWorkspaceSettingsAction } from "./actions";

export const metadata: Metadata = { title: "Brand profile" };

const mediaActions = { requestUpload: requestUploadAction, completeUpload: completeUploadAction, list: listMediaAction, crop: cropMediaAction, remove: deleteMediaAction } as MediaActions;

export default async function BrandPage() {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const [{ t }, library] = await Promise.all([getT(), listMediaAction({ cursor: null, kind: "image" })]);
  const bp = current.workspace.brandProfile ?? {};
  const logo = bp.logoMediaId ? await container().services.media.get(actor, bp.logoMediaId).catch(() => null) : null;
  const timezones = Intl.supportedValuesOf("timeZone");
  return (
    <>
      <PageHeader title={t("nav.brand")} />
      <BrandForm
        brand={{
          businessName: bp.businessName ?? "",
          industry: bp.industry ?? "",
          products: bp.products ?? "",
          audience: bp.audience ?? "",
          tone: bp.tone ?? "",
          language: bp.language ?? "hinglish",
          colours: bp.colours ?? [],
          logoMediaId: logo ? logo.id : null,
          bannedWords: bp.bannedWords ?? [],
          requiredDisclaimers: bp.requiredDisclaimers ?? [],
        }}
        logoUrl={logo?.thumbUrl ?? logo?.previewUrl ?? null}
        workspace={{ name: current.workspace.name, timezone: current.workspace.timezone }}
        timezones={timezones.includes(current.workspace.timezone) ? timezones : [current.workspace.timezone, ...timezones]}
        library={library.ok ? library.data : { items: [], nextCursor: null }}
        mediaActions={mediaActions}
        saveBrand={saveBrandProfileAction}
        saveWorkspace={saveWorkspaceSettingsAction}
      />
    </>
  );
}
