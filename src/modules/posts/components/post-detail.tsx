"use client";

import { ExternalLink, Film } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { MessageKey } from "@/shared/i18n/messages";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Badge } from "@/shared/ui/badge";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Input } from "@/shared/ui/input";
import { PageHeader, Section } from "@/shared/ui/section";
import { STATUS_TONE } from "./status-tone";
import type { PostView, TargetView } from "./types";

type R = Promise<ActionResult<undefined>>;

export interface PostDetailActions {
  unschedule: (postId: string) => R;
  approve: (postId: string, scheduledLocal: string) => R;
  cancel: (postId: string) => R;
  duplicate: (postId: string) => R;
  remove: (postId: string) => R;
  retryTarget: (postId: string, targetId: string) => R;
  resolveReview: (postId: string, input: { targetId: string; resolution: "MARK_PUBLISHED" | "RETRY"; permalink: string | null; confirm: true }) => R;
}


export function PostDetail({
  post,
  accountNames,
  timezone,
  media,
  actions,
}: {
  post: PostView;
  accountNames: Record<string, string>;
  timezone: string;
  media: Array<{ id: string; kind: "image" | "video"; url: string }>;
  actions: PostDetailActions;
}) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: timezone });
  const run = (fn: () => R) =>
    startTransition(async () => {
      setError(null);
      const res = await fn();
      if (res && !res.ok) setError(res.error);
      else router.refresh();
    });

  return (
    <>
      <PageHeader
        title={t("posts.detail")}
        description={
          post.status === "SCHEDULED" && post.scheduledAt
            ? t("posts.scheduledFor", { time: fmt.format(new Date(post.scheduledAt)) })
            : post.publishedAt
              ? t("posts.publishedAt", { time: fmt.format(new Date(post.publishedAt)) })
              : undefined
        }
        actions={<Badge tone={STATUS_TONE[post.status]}>{t(`posts.status_${post.status}` as MessageKey)}</Badge>}
      />
      <ErrorNotice error={error} />

      <div className="mb-6 flex flex-wrap gap-2">
        {post.status === "PENDING_APPROVAL" && post.scheduledLocal ? (
          <Button loading={pending} onClick={() => run(() => actions.approve(post.id, post.scheduledLocal!))}>
            {t("posts.approve")}
          </Button>
        ) : null}
        {post.status === "DRAFT" || post.status === "PENDING_APPROVAL" ? (
          <Button onClick={() => router.push(`/app/compose?post=${post.id}`)}>{t("posts.edit")}</Button>
        ) : null}
        {post.status === "SCHEDULED" ? (
          <Button variant="secondary" loading={pending} onClick={() => run(() => actions.unschedule(post.id))}>
            {t("posts.unschedule")}
          </Button>
        ) : null}
        <Button variant="secondary" disabled={pending} onClick={() => run(() => actions.duplicate(post.id))}>
          {t("posts.duplicate")}
        </Button>
        {["DRAFT", "PENDING_APPROVAL", "SCHEDULED"].includes(post.status) ? (
          <Button variant="secondary" onClick={() => setCancelOpen(true)}>
            {t("posts.cancel")}
          </Button>
        ) : null}
        {["DRAFT", "CANCELLED", "FAILED"].includes(post.status) ? (
          <Button variant="danger" disabled={pending} onClick={() => run(() => actions.remove(post.id))}>
            {t("posts.delete")}
          </Button>
        ) : null}
      </div>

      <Section id="content" title={t("composer.caption")}>
        {media.length ? (
          <ul className="mb-3 flex gap-2 overflow-x-auto">
            {media.map((m) => (
              <li key={m.id} className="size-20 shrink-0 overflow-hidden rounded-md bg-surface-muted">
                {m.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full items-center justify-center">
                    <Film className="size-6 text-muted-foreground" aria-hidden />
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="text-sm break-words whitespace-pre-wrap">{post.content || "—"}</p>
        {post.link ? <p className="mt-2 text-sm break-all text-accent">{post.link}</p> : null}
      </Section>

      <Section id="targets" title={t("posts.targets")}>
        <ul className="space-y-3">
          {post.targets.map((target) => (
            <TargetRow key={target.id} post={post} target={target} name={accountNames[target.socialAccountId] ?? "—"} fmt={fmt} actions={actions} onError={setError} />
          ))}
        </ul>
      </Section>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent title={t("posts.cancelTitle")} description={t("posts.cancelBody")}>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>
              {t("common.back")}
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() => {
                setCancelOpen(false);
                run(() => actions.cancel(post.id));
              }}
            >
              {t("posts.cancel")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function TargetRow({
  post,
  target,
  name,
  fmt,
  actions,
  onError,
}: {
  post: PostView;
  target: TargetView;
  name: string;
  fmt: Intl.DateTimeFormat;
  actions: PostDetailActions;
  onError: (e: ErrorBody["error"]) => void;
}) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [checked, setChecked] = useState(false);
  const [permalink, setPermalink] = useState("");
  const run = (fn: () => R) =>
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) onError(res.error);
      else router.refresh();
    });

  return (
    <li className="space-y-2 rounded-md border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{name}</span>
        <span className="flex items-center gap-2">
          <Badge>{t(`composer.fmt_${target.format}` as MessageKey)}</Badge>
          <Badge tone={STATUS_TONE[target.status]}>{t(`posts.status_${target.status}` as MessageKey)}</Badge>
        </span>
      </div>
      {target.publishedAt ? <p className="text-xs text-muted-foreground">{t("posts.publishedAt", { time: fmt.format(new Date(target.publishedAt)) })}</p> : null}
      {target.permalink ? (
        <a href={target.permalink} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "link" })}>
          <ExternalLink aria-hidden /> {t("posts.viewLive")}
        </a>
      ) : null}
      {target.lastError && target.status !== "PUBLISHED" ? (
        <div className="space-y-1 rounded-md bg-danger-soft p-3 text-sm text-danger-soft-foreground">
          <p>
            <span className="font-medium">{t("posts.error")}:</span> {target.lastError.message}
          </p>
          {target.lastError.fix ? (
            <p>
              <span className="font-medium">{t("posts.fix")}:</span> {target.lastError.fix}
            </p>
          ) : null}
          {target.lastError.traceId ? (
            <p className="text-xs">
              {t("posts.trace")}: <span className="font-mono">{target.lastError.traceId}</span>
            </p>
          ) : null}
          <p className="text-xs">
            {t("posts.attempts")}: {target.attempts}
          </p>
        </div>
      ) : null}
      {target.status === "FAILED" && post.status !== "CANCELLED" ? (
        <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => actions.retryTarget(post.id, target.id))}>
          {t("posts.retry")}
        </Button>
      ) : null}
      {target.status === "NEEDS_REVIEW" ? (
        <div className="space-y-3 rounded-md border border-border p-3">
          <p className="text-sm font-medium">{t("posts.reviewTitle")}</p>
          <p className="text-sm text-muted-foreground">{t("posts.reviewBody")}</p>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            {t("posts.reviewConfirm")}
          </label>
          <Input type="url" placeholder="https://www.instagram.com/p/…" value={permalink} onChange={(e) => setPermalink(e.target.value)} aria-label={t("posts.viewLive")} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!checked || pending} onClick={() => run(() => actions.resolveReview(post.id, { targetId: target.id, resolution: "MARK_PUBLISHED", permalink: permalink || null, confirm: true }))}>
              {t("posts.markPublished")}
            </Button>
            <Button size="sm" variant="secondary" disabled={!checked || pending} onClick={() => run(() => actions.resolveReview(post.id, { targetId: target.id, resolution: "RETRY", permalink: null, confirm: true }))}>
              {t("posts.retryAnyway")}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
