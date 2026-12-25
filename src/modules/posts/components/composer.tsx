"use client";

import { Eye, Film, Lock, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { MediaLibrary } from "@/modules/media/components/media-library";
import type { MediaActions, MediaItemView } from "@/modules/media/components/types";
import { captionStats, charCount, MEDIA_RULES, validateTarget, type PostFormat, type RuleIssue } from "@/modules/media/domain/media-rules";
import { useT } from "@/shared/i18n/i18n-provider";
import type { MessageKey } from "@/shared/i18n/messages";
import type { ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button, buttonVariants } from "@/shared/ui/button";
import { cn } from "@/shared/ui/cn";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Input } from "@/shared/ui/input";
import type { ComposerAccount, ComposerActions, DraftInput, PostView, ValidationView } from "./types";

const FORMATS: Record<"FACEBOOK" | "INSTAGRAM", PostFormat[]> = {
  FACEBOOK: ["FB_POST", "FB_REEL"],
  INSTAGRAM: ["IG_IMAGE", "IG_CAROUSEL", "IG_REEL", "IG_STORY"],
};

interface TargetState {
  format: PostFormat;
  captionOverride: string | null;
}

const toMeta = (m: MediaItemView) => ({ kind: m.kind, mime: m.mime, bytes: m.bytes, width: m.width, height: m.height, durationSec: m.durationSec, fps: m.fps, videoCodec: m.videoCodec, audioCodec: m.audioCodec, colorSpace: m.colorSpace });

function defaultFormat(platform: "FACEBOOK" | "INSTAGRAM", media: MediaItemView[]): PostFormat {
  if (platform === "FACEBOOK") return "FB_POST";
  if (media.length > 1) return "IG_CAROUSEL";
  if (media[0]?.kind === "video") return "IG_REEL";
  return "IG_IMAGE";
}

export function Composer({
  accounts,
  initialPost,
  initialMedia,
  library,
  timezone,
  actions,
  mediaActions,
}: {
  accounts: ComposerAccount[];
  initialPost: PostView | null;
  initialMedia: MediaItemView[];
  library: { items: MediaItemView[]; nextCursor: string | null };
  timezone: string;
  actions: ComposerActions;
  mediaActions: MediaActions;
}) {
  const t = useT();
  const router = useRouter();
  const [postId, setPostId] = useState<string | null>(initialPost?.id ?? null);
  const [content, setContent] = useState(initialPost?.content ?? "");
  const [link, setLink] = useState(initialPost?.link ?? "");
  const [altText, setAltText] = useState(initialPost?.altText ?? "");
  const [media, setMedia] = useState<MediaItemView[]>(initialMedia);
  const [targets, setTargets] = useState<Record<string, TargetState>>(() =>
    Object.fromEntries((initialPost?.targets ?? []).map((x) => [x.socialAccountId, { format: x.format, captionOverride: x.captionOverride }])),
  );
  const [when, setWhen] = useState<"now" | "later">(initialPost?.scheduledLocal ? "later" : "later");
  const [scheduledLocal, setScheduledLocal] = useState(initialPost?.scheduledLocal ?? "");
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [serverValidation, setServerValidation] = useState<ValidationView | null>(null);
  const [pending, startTransition] = useTransition();
  const saving = useRef(false);

  const touch = () => {
    setDirty(true);
    setServerValidation(null);
  };

  const draft = useCallback(
    (): DraftInput => ({
      postId,
      content,
      link: link.trim() || null,
      mediaIds: media.map((m) => m.id),
      altText: altText.trim() || null,
      targets: Object.entries(targets).map(([socialAccountId, v]) => ({ socialAccountId, format: v.format, captionOverride: v.captionOverride })),
      scheduledLocal: when === "later" && scheduledLocal ? scheduledLocal : null,
    }),
    [postId, content, link, media, altText, targets, when, scheduledLocal],
  );

  const save = useCallback(async (): Promise<PostView | null> => {
    if (saving.current) return null;
    saving.current = true;
    setSaveState("saving");
    try {
      const res = await actions.saveDraft(draft());
      if (!res.ok) {
        setError(res.error);
        setSaveState("idle");
        return null;
      }
      setPostId(res.data.id);
      setDirty(false);
      setSaveState("saved");
      if (!postId) window.history.replaceState(null, "", `/app/compose?post=${res.data.id}`);
      return res.data;
    } finally {
      saving.current = false;
    }
  }, [actions, draft, postId]);

  // Autosave drafts a moment after the last change.
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => void save(), 1500);
    return () => clearTimeout(timer);
  }, [dirty, save]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const selected = accounts.filter((a) => targets[a.id]);
  const hasIg = selected.some((a) => a.platform === "INSTAGRAM");
  const stats = captionStats(content);
  const ig = MEDIA_RULES.instagram.caption;

  /** Same rules as the server, for instant feedback next to each account. */
  const clientIssues = useMemo(() => {
    const out: Record<string, RuleIssue[]> = {};
    for (const a of selected) {
      const tgt = targets[a.id]!;
      const issues = validateTarget({ format: tgt.format, caption: tgt.captionOverride ?? content, altText, link, media: media.map(toMeta) });
      if (a.publishState !== "AVAILABLE") issues.unshift({ code: "FEATURE_LOCKED", field: "account", message: a.publishReason ?? "Publishing is locked for this account.", severity: "error" });
      out[a.id] = issues;
    }
    return out;
  }, [selected, targets, content, altText, link, media]);

  const issuesFor = (accountId: string): RuleIssue[] => {
    const server = serverValidation?.targets.find((x) => x.socialAccountId === accountId)?.issues ?? [];
    const merged = [...(clientIssues[accountId] ?? [])];
    for (const s of server) if (!merged.some((m) => m.code === s.code)) merged.push(s);
    return merged;
  };

  const blocking = selected.some((a) => issuesFor(a.id).some((i) => i.severity === "error")) || !selected.length || (when === "later" && !scheduledLocal);

  const toggleAccount = (a: ComposerAccount) => {
    touch();
    setTargets((cur) => {
      const next = { ...cur };
      if (next[a.id]) delete next[a.id];
      else next[a.id] = { format: defaultFormat(a.platform, media), captionOverride: null };
      return next;
    });
  };

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const saved = await save();
      if (!saved) return;
      const res = when === "now" ? await actions.publishNow(saved.id) : await actions.schedule({ postId: saved.id, scheduledLocal });
      if (res.ok) {
        router.push(`/app/posts/${res.data.id}`);
        return;
      }
      setError(res.error);
      const v = await actions.validate(saved.id, when === "later" ? scheduledLocal : null);
      if (v.ok) setServerValidation(v.data);
    });

  if (!accounts.length) {
    return (
      <Alert tone="info" title={t("composer.noAccounts")}>
        <Link href="/app/connections" className="font-medium underline">
          {t("composer.connect")}
        </Link>
      </Alert>
    );
  }

  return (
    <div className="grid gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:pb-6">
      <div className={cn("min-w-0 space-y-6", showPreview && "hidden lg:block")}>
        <ErrorNotice error={error} />
        {serverValidation?.post.filter((i) => i.severity === "error").map((i) => (
          <Alert key={i.code} tone="danger">
            {i.message}
          </Alert>
        ))}

        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">{t("composer.accounts")}</legend>
          <ul className="grid gap-2 sm:grid-cols-2">
            {accounts.map((a) => {
              const on = !!targets[a.id];
              const locked = a.publishState !== "AVAILABLE";
              return (
                <li key={a.id}>
                  <label className={cn("flex min-h-11 items-center gap-3 rounded-md border p-3 text-sm", on ? "border-accent bg-accent-soft" : "border-border bg-surface")}>
                    <input type="checkbox" className="size-5 shrink-0 accent-[var(--accent)]" checked={on} onChange={() => toggleAccount(a)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{a.platform === "INSTAGRAM" && a.username ? `@${a.username}` : a.name}</span>
                      <span className="block text-xs text-muted-foreground">{a.platform === "INSTAGRAM" ? "Instagram" : "Facebook Page"}</span>
                    </span>
                    {locked ? (
                      <Badge tone="warning">
                        <Lock className="mr-1 size-3" aria-hidden />
                        {t("composer.locked")}
                      </Badge>
                    ) : null}
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label htmlFor="caption" className="text-sm font-medium">
              {t("composer.caption")}
            </label>
            <span className="flex flex-wrap gap-3 text-xs text-muted-foreground tabular-nums" aria-live="polite">
              {hasIg ? (
                <>
                  <span className={cn(stats.chars > ig.maxChars && "font-medium text-danger")}>{t("composer.chars", { n: stats.chars.toLocaleString("en-IN"), max: ig.maxChars.toLocaleString("en-IN") })}</span>
                  <span className={cn(stats.hashtags > ig.maxHashtags && "font-medium text-danger")}>{t("composer.hashtags", { n: stats.hashtags, max: ig.maxHashtags })}</span>
                  <span className={cn(stats.mentions > ig.maxMentions && "font-medium text-danger")}>{t("composer.mentions", { n: stats.mentions, max: ig.maxMentions })}</span>
                </>
              ) : (
                <span>{t("composer.chars", { n: charCount(content).toLocaleString("en-IN"), max: MEDIA_RULES.facebook.post.maxChars.toLocaleString("en-IN") })}</span>
              )}
            </span>
          </div>
          <textarea
            id="caption"
            rows={7}
            value={content}
            placeholder={t("composer.captionPlaceholder")}
            onChange={(e) => {
              setContent(e.target.value);
              touch();
            }}
            className="block w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">{t("composer.media")}</span>
            <Button size="sm" variant="secondary" onClick={() => setPickerOpen(true)}>
              <Plus aria-hidden /> {t("composer.addMedia")}
            </Button>
          </div>
          {media.length ? (
            <ol className="flex gap-2 overflow-x-auto pb-1">
              {media.map((m, i) => (
                <li key={m.id} className="relative size-24 shrink-0 overflow-hidden rounded-md border border-border bg-surface-muted">
                  {m.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.thumbUrl ?? m.previewUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full items-center justify-center text-muted-foreground">
                      <Film className="size-6" aria-hidden />
                    </span>
                  )}
                  <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-xs text-white">{i + 1}</span>
                  <button
                    type="button"
                    className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full bg-black/60 text-white"
                    aria-label={`${t("composer.removeMedia")} ${i + 1}`}
                    onClick={() => {
                      setMedia((cur) => cur.filter((x) => x.id !== m.id));
                      touch();
                    }}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ol>
          ) : null}
        </div>

        {selected.some((a) => a.platform === "FACEBOOK") ? (
          <div className="space-y-1.5">
            <label htmlFor="link" className="text-sm font-medium">
              {t("composer.link")}
            </label>
            <Input id="link" type="url" inputMode="url" placeholder="https://" value={link} onChange={(e) => (setLink(e.target.value), touch())} />
          </div>
        ) : null}

        {hasIg && media.some((m) => m.kind === "image") ? (
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between">
              <label htmlFor="altText" className="text-sm font-medium">
                {t("composer.altText")}
              </label>
              <span className="text-xs text-muted-foreground tabular-nums">
                {charCount(altText)} / {MEDIA_RULES.instagram.altText.maxChars}
              </span>
            </div>
            <Input id="altText" value={altText} onChange={(e) => (setAltText(e.target.value), touch())} />
          </div>
        ) : null}

        {selected.length ? (
          <section aria-label={t("composer.format")} className="space-y-3">
            {selected.map((a) => {
              const tgt = targets[a.id]!;
              const issues = issuesFor(a.id);
              return (
                <div key={a.id} className="space-y-3 rounded-md border border-border bg-surface p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium">{a.platform === "INSTAGRAM" && a.username ? `@${a.username}` : a.name}</span>
                    <select
                      aria-label={`${t("composer.format")}: ${a.name}`}
                      className="min-h-11 rounded-md border border-input bg-surface px-3 text-sm"
                      value={tgt.format}
                      onChange={(e) => {
                        setTargets((cur) => ({ ...cur, [a.id]: { ...tgt, format: e.target.value as PostFormat } }));
                        touch();
                      }}
                    >
                      {FORMATS[a.platform].map((f) => (
                        <option key={f} value={f}>
                          {t(`composer.fmt_${f}` as MessageKey)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="size-5 accent-[var(--accent)]"
                      checked={tgt.captionOverride !== null}
                      onChange={(e) => {
                        setTargets((cur) => ({ ...cur, [a.id]: { ...tgt, captionOverride: e.target.checked ? content : null } }));
                        touch();
                      }}
                    />
                    {t("composer.customise")}
                  </label>
                  {tgt.captionOverride !== null ? (
                    <textarea
                      rows={4}
                      aria-label={`${t("composer.caption")}: ${a.name}`}
                      value={tgt.captionOverride}
                      onChange={(e) => {
                        setTargets((cur) => ({ ...cur, [a.id]: { ...tgt, captionOverride: e.target.value } }));
                        touch();
                      }}
                      className="block w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm"
                    />
                  ) : null}
                  {issues.length ? (
                    <ul className="space-y-1" aria-live="polite">
                      {issues.map((i) => (
                        <li key={`${i.code}-${i.field}`} className={cn("text-sm", i.severity === "error" ? "text-danger" : "text-warning-soft-foreground")}>
                          {i.message}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </section>
        ) : null}

        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-medium">{t("composer.when")}</legend>
          <div className="flex flex-wrap gap-2">
            {(["later", "now"] as const).map((w) => (
              <Button key={w} size="sm" variant={when === w ? "primary" : "secondary"} aria-pressed={when === w} onClick={() => (setWhen(w), touch())}>
                {w === "now" ? t("composer.now") : t("composer.later")}
              </Button>
            ))}
          </div>
          {when === "later" ? (
            <div className="max-w-xs space-y-1.5">
              <label htmlFor="scheduledLocal" className="text-sm font-medium">
                {t("composer.time", { tz: timezone })}
              </label>
              <Input id="scheduledLocal" type="datetime-local" value={scheduledLocal} onChange={(e) => (setScheduledLocal(e.target.value), touch())} />
              {serverValidation?.post.find((i) => i.field === "scheduledAt") ? <p className="text-sm text-danger">{serverValidation.post.find((i) => i.field === "scheduledAt")!.message}</p> : null}
            </div>
          ) : null}
        </fieldset>
      </div>

      <aside className={cn("space-y-3", !showPreview && "hidden lg:block")} aria-label={t("composer.preview")}>
        <h2 className="text-sm font-medium">{t("composer.preview")}</h2>
        {selected.length === 0 ? <p className="text-sm text-muted-foreground">—</p> : null}
        {selected.map((a) => {
          const tgt = targets[a.id]!;
          const first = media[0];
          return (
            <article key={a.id} className="overflow-hidden rounded-xl border border-border bg-surface">
              <header className="flex items-center gap-2 p-3">
                <span className="flex size-8 items-center justify-center rounded-full bg-surface-muted text-xs font-medium" aria-hidden>
                  {a.name.charAt(0)}
                </span>
                <span className="truncate text-sm font-medium">{a.platform === "INSTAGRAM" && a.username ? a.username : a.name}</span>
                <Badge className="ml-auto">{t(`composer.fmt_${tgt.format}` as MessageKey)}</Badge>
              </header>
              {first ? (
                <div className={cn("bg-surface-muted", tgt.format === "IG_REEL" || tgt.format === "IG_STORY" || tgt.format === "FB_REEL" ? "aspect-[9/16]" : "aspect-square")}>
                  {first.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={first.previewUrl} alt={altText || ""} className="h-full w-full object-cover" />
                  ) : (
                    <video src={first.previewUrl} className="h-full w-full object-cover" muted playsInline controls preload="metadata" />
                  )}
                </div>
              ) : null}
              {tgt.format !== "IG_STORY" ? <p className="p-3 text-sm break-words whitespace-pre-wrap">{tgt.captionOverride ?? content}</p> : null}
            </article>
          );
        })}
      </aside>

      {/* Sticky primary action: above the phone bottom bar, inline on desktop. */}
      <div className="fixed inset-x-0 bottom-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom))] z-20 border-t border-border bg-surface/95 p-3 backdrop-blur md:bottom-0 md:left-(--sidebar-collapsed) lg:static lg:col-span-2 lg:border-0 lg:bg-transparent lg:p-0">
        <div className="mx-auto flex max-w-6xl items-center gap-2">
          <span className="mr-auto text-xs text-muted-foreground" aria-live="polite">
            {saveState === "saving" ? t("composer.saving") : dirty ? t("composer.unsaved") : saveState === "saved" ? t("composer.saved") : ""}
          </span>
          <Button variant="ghost" className="lg:hidden" onClick={() => setShowPreview((v) => !v)} aria-pressed={showPreview}>
            <Eye aria-hidden /> {t("composer.preview")}
          </Button>
          <Button variant="secondary" onClick={() => void save()} disabled={pending}>
            {t("composer.saveDraft")}
          </Button>
          <Button onClick={submit} loading={pending} disabled={blocking}>
            {when === "now" ? t("composer.publishNow") : t("composer.schedule")}
          </Button>
        </div>
      </div>

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent title={t("composer.chooseMedia")} className="sm:max-w-3xl">
          <MediaLibrary
            initial={library.items}
            nextCursor={library.nextCursor}
            actions={mediaActions}
            selectable
            selectedIds={media.map((m) => m.id)}
            onToggleSelect={(item) => {
              setMedia((cur) => (cur.some((x) => x.id === item.id) ? cur.filter((x) => x.id !== item.id) : cur.length >= 10 ? cur : [...cur, item]));
              touch();
            }}
          />
          <div className="mt-4 flex justify-end">
            <button type="button" className={buttonVariants()} onClick={() => setPickerOpen(false)}>
              {t("composer.done")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
