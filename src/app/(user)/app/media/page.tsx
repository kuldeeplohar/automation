import type { Metadata } from "next";
import { MediaLibrary } from "@/modules/media/components/media-library";
import type { MediaActions } from "@/modules/media/components/types";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import { completeUploadAction, cropMediaAction, deleteMediaAction, listMediaAction, requestUploadAction } from "./actions";

export const metadata: Metadata = { title: "Media" };

const actions = {
  requestUpload: requestUploadAction,
  completeUpload: completeUploadAction,
  list: listMediaAction,
  crop: cropMediaAction,
  remove: deleteMediaAction,
} as MediaActions;

export default async function MediaPage() {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const [{ t }, first, usage] = await Promise.all([getT(), listMediaAction({ cursor: null, kind: null }), container().services.media.usage(actor)]);
  const page = first.ok ? first.data : { items: [], nextCursor: null };
  return (
    <>
      <PageHeader title={t("media.title")} description={t("media.subtitle")} />
      <MediaLibrary initial={page.items} nextCursor={page.nextCursor} actions={actions} usage={usage} />
    </>
  );
}
