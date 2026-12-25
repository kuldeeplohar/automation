import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { MediaActions } from "@/modules/media/components/types";
import { Composer } from "@/modules/posts/components/composer";
import type { ComposerAccount, ComposerActions } from "@/modules/posts/components/types";
import { EDITABLE_STATUSES } from "@/modules/posts/domain/post";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import { completeUploadAction, cropMediaAction, deleteMediaAction, listMediaAction, requestUploadAction } from "../media/actions";
import { publishNowAction, saveDraftAction, schedulePostAction, validatePostAction } from "./actions";
import { toPostView } from "./post-view";

export const metadata: Metadata = { title: "Create post" };

const actions = { saveDraft: saveDraftAction, validate: validatePostAction, schedule: schedulePostAction, publishNow: publishNowAction } as ComposerActions;
const mediaActions = { requestUpload: requestUploadAction, completeUpload: completeUploadAction, list: listMediaAction, crop: cropMediaAction, remove: deleteMediaAction } as MediaActions;

export default async function ComposePage({ searchParams }: { searchParams: Promise<{ post?: string }> }) {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, { post: postId }, overview, library] = await Promise.all([getT(), searchParams, services.connections.overview(actor), listMediaAction({ cursor: null, kind: null })]);

  let post = null;
  if (typeof postId === "string" && /^[a-f\d]{24}$/i.test(postId)) {
    post = await services.posts.get(actor, postId).catch(() => null);
    if (post && !EDITABLE_STATUSES.includes(post.status)) redirect(`/app/posts/${post.id}`);
  }
  const media = post ? await Promise.all(post.mediaIds.map((id) => services.media.get(actor, id).catch(() => null))) : [];

  const accounts: ComposerAccount[] = overview.accounts
    .filter((a) => a.status !== "REMOVED")
    .map((a) => {
      const cap = a.capabilities[a.platform === "INSTAGRAM" ? "IG_PUBLISH" : "PAGE_PUBLISH"];
      return {
        id: a.id,
        platform: a.platform,
        name: a.name,
        username: a.username,
        avatarUrl: a.avatarUrl,
        connected: a.status === "ACTIVE",
        publishState: a.status === "ACTIVE" ? (cap?.state ?? null) : "BLOCKED",
        publishReason: a.status === "ACTIVE" ? (cap?.reason ?? "Turn on publishing for this account in Connections.") : "Reconnect Meta in Connections.",
      };
    });

  return (
    <>
      <PageHeader title={post ? t("composer.editTitle") : t("composer.title")} />
      <Composer
        key={post?.id ?? "new"}
        accounts={accounts}
        initialPost={post ? toPostView(post) : null}
        initialMedia={media
          .filter((m): m is NonNullable<typeof m> => !!m)
          .map((m) => ({
            id: m.id,
            kind: m.kind,
            mime: m.mime,
            bytes: m.bytes,
            width: m.width,
            height: m.height,
            durationSec: m.durationSec,
            fps: m.fps,
            videoCodec: m.videoCodec,
            audioCodec: m.audioCodec,
            colorSpace: m.colorSpace,
            originalName: m.originalName,
            convertedFrom: m.convertedFrom,
            previewUrl: m.previewUrl,
            thumbUrl: m.thumbUrl,
            createdAt: m.createdAt.toISOString(),
          }))}
        library={library.ok ? library.data : { items: [], nextCursor: null }}
        timezone={current.workspace.timezone}
        actions={actions}
        mediaActions={mediaActions}
      />
    </>
  );
}
