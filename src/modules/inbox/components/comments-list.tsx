"use client";

import { MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Input } from "@/shared/ui/input";

export interface CommentItem {
  id: string;
  platform: "FACEBOOK" | "INSTAGRAM";
  accountLabel: string;
  author: string;
  body: string;
  postId: string | null;
  createdAt: string;
  privateReplied: boolean;
  publicReplied: boolean;
}

export function CommentsList({ comments, timezone, reply }: { comments: CommentItem[]; timezone: string; reply: (input: { messageId: string; kind: "PUBLIC_REPLY" | "PRIVATE_REPLY"; text: string }) => Promise<ActionResult<undefined>> }) {
  const t = useT();
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: timezone });
  if (!comments.length) return <EmptyState icon={MessageCircle} title={t("comments.empty")} body={t("inbox.emptyBody")} />;
  return (
    <ul className="space-y-3">
      {comments.map((c) => (
        <CommentRow key={c.id} c={c} fmt={fmt} reply={reply} />
      ))}
    </ul>
  );
}

function CommentRow({ c, fmt, reply }: { c: CommentItem; fmt: Intl.DateTimeFormat; reply: (input: { messageId: string; kind: "PUBLIC_REPLY" | "PRIVATE_REPLY"; text: string }) => Promise<ActionResult<undefined>> }) {
  const t = useT();
  const router = useRouter();
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const send = (kind: "PUBLIC_REPLY" | "PRIVATE_REPLY") =>
    startTransition(async () => {
      setError(null);
      const res = await reply({ messageId: c.id, kind, text });
      if (res.ok) {
        setText("");
        router.refresh();
      } else setError(res.error);
    });
  return (
    <li className="space-y-2 rounded-md border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{c.author}</span>
        <Badge>{c.accountLabel}</Badge>
        {c.postId ? <span className="text-xs text-muted-foreground">{t("comments.on", { id: c.postId })}</span> : null}
        <span className="ml-auto text-xs text-muted-foreground">{fmt.format(new Date(c.createdAt))}</span>
      </div>
      <p className="text-sm break-words whitespace-pre-wrap">{c.body}</p>
      <div className="flex flex-wrap gap-2">
        {c.publicReplied ? <Badge tone="success">{t("comments.publicSent")}</Badge> : null}
        {c.privateReplied ? <Badge tone="success">{t("comments.privateSent")}</Badge> : null}
      </div>
      <ErrorNotice error={error} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input aria-label={t("comments.reply")} placeholder={t("comments.reply")} value={text} onChange={(e) => setText(e.target.value)} />
        <Button variant="secondary" disabled={!text.trim() || pending} onClick={() => send("PUBLIC_REPLY")}>
          {t("comments.public")}
        </Button>
        <Button variant="secondary" disabled={!text.trim() || pending || c.privateReplied} onClick={() => send("PRIVATE_REPLY")}>
          {t("comments.private")}
        </Button>
      </div>
    </li>
  );
}
