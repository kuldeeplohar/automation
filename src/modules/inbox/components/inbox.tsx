"use client";

import { ArrowLeft, Clock, MessageSquare, Send, UserRound } from "lucide-react";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/ui/cn";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Input } from "@/shared/ui/input";
import type { ConversationItem, InboxActions, MessageItem } from "./types";

function left(ms: number): string {
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function Inbox({
  conversations,
  accounts,
  initialId,
  humanTagApproved,
  timezone,
  actions,
}: {
  conversations: ConversationItem[];
  accounts: Array<{ id: string; label: string }>;
  initialId: string | null;
  humanTagApproved: boolean;
  timezone: string;
  actions: InboxActions;
}) {
  const t = useT();
  const [list, setList] = useState(conversations);
  const [accountFilter, setAccountFilter] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [thread, setThread] = useState<{ conversation: ConversationItem; messages: MessageItem[] } | null>(null);
  const [text, setText] = useState("");
  const [useTag, setUseTag] = useState(false);
  const [tags, setTags] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const fmt = useMemo(() => new Intl.DateTimeFormat("en-IN", { dateStyle: "short", timeStyle: "short", timeZone: timezone }), [timezone]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const open = (id: string) =>
    startTransition(async () => {
      setError(null);
      setSelectedId(id);
      const res = await actions.thread(id);
      if (res.ok) {
        setThread(res.data);
        setLoadedAt(Date.now());
        setTags(res.data.conversation.tags.join(", "));
        setList((cur) => cur.map((c) => (c.id === id ? { ...c, unread: 0 } : c)));
      } else setError(res.error);
    });

  useEffect(() => {
    if (initialId) open(initialId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const conv = thread?.conversation ?? null;
  const windowLeft = conv ? Math.max(0, conv.windowMsLeft - (now - loadedAt)) : 0;
  const visible = list.filter((c) => !accountFilter || c.accountId === accountFilter);

  const refresh = async () => {
    if (!selectedId) return;
    const res = await actions.thread(selectedId);
    if (res.ok) {
      setThread(res.data);
        setLoadedAt(Date.now());
      setList((cur) => cur.map((c) => (c.id === selectedId ? res.data.conversation : c)));
    }
  };

  return (
    <div className="grid min-h-[60dvh] gap-4 md:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)_16rem]">
      <section aria-label={t("inbox.title")} className={cn("space-y-2", selectedId && "hidden md:block")}>
        <select aria-label={t("inbox.all")} className="block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm" value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)}>
          <option value="">{t("inbox.all")}</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
        {visible.length === 0 ? (
          <EmptyState icon={MessageSquare} title={t("inbox.empty")} body={t("inbox.emptyBody")} />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-md border border-border bg-surface">
            {visible.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => open(c.id)} aria-current={c.id === selectedId ? "true" : undefined} className={cn("block min-h-11 w-full px-3 py-2 text-left", c.id === selectedId ? "bg-accent-soft" : "hover:bg-surface-muted")}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{c.contactName}</span>
                    {c.unread ? <Badge tone="accent">{c.unread}</Badge> : null}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{c.lastPreview}</span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{c.platform === "INSTAGRAM" ? "IG" : "FB"}</span>
                    <span>{fmt.format(new Date(c.lastMessageAt))}</span>
                    {c.windowMsLeft > 0 ? <Clock className="size-3 text-accent" aria-label="Window open" /> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label={conv?.contactName ?? t("inbox.select")} className={cn("flex min-w-0 flex-col rounded-md border border-border bg-surface", !selectedId && "hidden md:flex")}>
        {!conv ? (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">{pending ? t("common.loading") : t("inbox.select")}</div>
        ) : (
          <>
            <header className="flex flex-wrap items-center gap-2 border-b border-border p-3">
              <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setSelectedId(null)} aria-label={t("inbox.back")}>
                <ArrowLeft aria-hidden />
              </Button>
              <span className="font-medium">{conv.contactName}</span>
              {conv.optedOut ? <Badge tone="warning">{t("inbox.optedOut")}</Badge> : null}
              <span className="ml-auto text-xs text-muted-foreground" aria-live="polite">
                {windowLeft > 0 ? t("inbox.windowOpen", { time: left(windowLeft) }) : null}
              </span>
            </header>
            <ol className="flex max-h-[55dvh] flex-1 flex-col gap-2 overflow-y-auto p-3" aria-live="polite">
              {thread!.messages.map((m) => (
                <li key={m.id} className={cn("max-w-[85%] rounded-lg px-3 py-2 text-sm", m.direction === "IN" ? "self-start bg-surface-muted" : "self-end bg-accent-soft text-accent-soft-foreground")}>
                  <p className="break-words whitespace-pre-wrap">{m.body}</p>
                  <p className="mt-1 text-[11px] opacity-75">
                    {m.direction === "OUT" ? (m.sentBy === "AUTOMATION" ? t("inbox.automation") : t("inbox.you")) : null} {fmt.format(new Date(m.createdAt))}
                    {m.kind === "COMMENT" ? " · comment" : ""}
                    {m.status === "FAILED" ? ` · ${t("inbox.failed")}: ${m.error ?? ""}` : ""}
                  </p>
                </li>
              ))}
            </ol>
            <div className="space-y-2 border-t border-border p-3">
              <ErrorNotice error={error} />
              {windowLeft <= 0 ? <Alert tone="info">{t("inbox.windowClosed")}</Alert> : null}
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  startTransition(async () => {
                    setError(null);
                    const res = await actions.send({ conversationId: conv.id, text, useHumanAgentTag: useTag });
                    if (res.ok) {
                      setText("");
                      await refresh();
                    } else setError(res.error);
                  });
                }}
              >
                <Input aria-label={t("inbox.type")} placeholder={t("inbox.type")} value={text} onChange={(e) => setText(e.target.value)} />
                <Button type="submit" loading={pending} disabled={!text.trim()} aria-label={t("inbox.send")}>
                  <Send aria-hidden />
                </Button>
              </form>
              {humanTagApproved && conv.platform === "FACEBOOK" && windowLeft <= 0 ? (
                <label className="flex min-h-11 items-center gap-2 text-xs">
                  <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={useTag} onChange={(e) => setUseTag(e.target.checked)} />
                  {t("inbox.humanTag")}
                </label>
              ) : null}
            </div>
          </>
        )}
      </section>

      {conv ? (
        <aside className="hidden space-y-4 rounded-md border border-border bg-surface p-3 xl:block" aria-label={conv.contactName}>
          <p className="flex items-center gap-2 font-medium">
            <UserRound className="size-4" aria-hidden /> {conv.contactName}
          </p>
          {conv.pausedUntil ? <p className="text-xs text-muted-foreground">{t("inbox.paused", { time: fmt.format(new Date(conv.pausedUntil)) })}</p> : null}
          <div className="flex flex-col gap-2">
            {conv.pausedUntil ? (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => startTransition(async () => void ((await actions.takeover(conv.contactId, 0)).ok && (await refresh())))}>
                {t("inbox.release")}
              </Button>
            ) : (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => startTransition(async () => void ((await actions.takeover(conv.contactId, 12)).ok && (await refresh())))}>
                {t("inbox.takeover")}
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => startTransition(async () => void ((await actions.setStatus(conv.id, conv.status === "OPEN" ? "CLOSED" : "OPEN")).ok && (await refresh())))}>
              {conv.status === "OPEN" ? t("inbox.close") : t("inbox.reopen")}
            </Button>
          </div>
          <div className="space-y-2">
            <label htmlFor="tags" className="text-sm font-medium">
              {t("inbox.tags")}
            </label>
            <Input id="tags" value={tags} onChange={(e) => setTags(e.target.value)} />
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const res = await actions.setTags(conv.contactId, tags.split(",").map((x) => x.trim()).filter(Boolean));
                  if (res.ok) await refresh();
                  else setError(res.error);
                })
              }
            >
              {t("inbox.saveTags")}
            </Button>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
