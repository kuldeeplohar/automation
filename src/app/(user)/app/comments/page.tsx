import type { Metadata } from "next";
import { CommentsList } from "@/modules/inbox/components/comments-list";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import { replyToCommentAction } from "./actions";

export const metadata: Metadata = { title: "Comments" };

export default async function CommentsPage() {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, page, overview] = await Promise.all([getT(), services.inbox.comments(actor, {}, { limit: 50 }), services.connections.overview(actor)]);
  const label = Object.fromEntries(overview.accounts.map((a) => [a.id, a.platform === "INSTAGRAM" && a.username ? `@${a.username}` : a.name]));
  return (
    <>
      <PageHeader title={t("comments.title")} />
      <CommentsList
        timezone={current.workspace.timezone}
        reply={replyToCommentAction}
        comments={page.items.map((m) => ({
          id: m.id,
          platform: overview.accounts.find((a) => a.id === m.accountId)?.platform ?? "FACEBOOK",
          accountLabel: label[m.accountId] ?? "—",
          author: m.contactName ?? "—",
          body: m.body,
          postId: m.postId,
          createdAt: m.createdAt.toISOString(),
          privateReplied: !!m.privateReplySentAt,
          publicReplied: !!m.publicReplySentAt,
        }))}
      />
    </>
  );
}
