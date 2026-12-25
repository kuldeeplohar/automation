import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PostDetail } from "@/modules/posts/components/post-detail";
import { container } from "@/server/container";
import { actorForPage, requireUserPage } from "@/server/session";
import { toPostView } from "../../compose/post-view";
import { approvePostAction, cancelPostAction, deletePostAction, duplicatePostAction, resolveReviewAction, retryTargetAction, unschedulePostAction } from "./actions";

export const metadata: Metadata = { title: "Post" };

export default async function PostPage({ params }: { params: Promise<{ postId: string }> }) {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const { postId } = await params;
  const { services } = container();
  const post = await services.posts.get(actor, postId).catch(() => null);
  if (!post) notFound();
  const overview = await services.connections.overview(actor);
  const names = Object.fromEntries(overview.accounts.map((a) => [a.id, a.platform === "INSTAGRAM" && a.username ? `@${a.username}` : a.name]));
  const media = await Promise.all(post.mediaIds.map((id) => services.media.get(actor, id).catch(() => null)));
  return (
    <PostDetail
      post={toPostView(post)}
      accountNames={names}
      timezone={current.workspace.timezone}
      media={media.filter((m): m is NonNullable<typeof m> => !!m).map((m) => ({ id: m.id, kind: m.kind, url: m.thumbUrl ?? m.previewUrl }))}
      actions={{
        unschedule: unschedulePostAction,
        approve: approvePostAction,
        cancel: cancelPostAction,
        duplicate: duplicatePostAction,
        remove: deletePostAction,
        retryTarget: retryTargetAction,
        resolveReview: resolveReviewAction,
      }}
    />
  );
}
