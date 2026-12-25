"use client";

import { Check, Crop, Film, ImageIcon, Trash2, Upload } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/ui/cn";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { MEDIA_RULES } from "../domain/media-rules";
import type { MediaActions, MediaItemView } from "./types";
import { uploadFile } from "./upload";

const ACCEPT = [...MEDIA_RULES.upload.imageMimes, ...MEDIA_RULES.upload.videoMimes].join(",");
const fmtMb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${Math.round((b / (1024 * 1024)) * 10) / 10} MB`);

export function MediaLibrary({
  initial,
  nextCursor: initialCursor,
  actions,
  usage,
  selectable,
  selectedIds = [],
  onToggleSelect,
}: {
  initial: MediaItemView[];
  nextCursor: string | null;
  actions: MediaActions;
  usage?: { usedBytes: number; limitBytes: number | null };
  selectable?: boolean;
  selectedIds?: string[];
  onToggleSelect?: (item: MediaItemView) => void;
}) {
  const t = useT();
  const [items, setItems] = useState(initial);
  const [cursor, setCursor] = useState(initialCursor);
  const [kind, setKind] = useState<"image" | "video" | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [pending, startTransition] = useTransition();
  const [cropItem, setCropItem] = useState<MediaItemView | null>(null);
  const [deleteItem, setDeleteItem] = useState<MediaItemView | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const reload = (k: typeof kind) =>
    startTransition(async () => {
      const res = await actions.list({ cursor: null, kind: k });
      if (res.ok) {
        setItems(res.data.items);
        setCursor(res.data.nextCursor);
      } else setError(res.error);
    });

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    for (const file of Array.from(files)) {
      const res = await uploadFile(file, actions, (stage) => setStatus(t(stage === "uploading" ? "media.uploading" : "media.processing", { name: file.name })));
      if (res.ok) setItems((cur) => [res.item, ...cur]);
      else setError(res.error);
    }
    setStatus(null);
    if (input.current) input.current.value = "";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1" role="group" aria-label={t("media.title")}>
          {([null, "image", "video"] as const).map((k) => (
            <Button
              key={k ?? "all"}
              size="sm"
              variant={kind === k ? "primary" : "secondary"}
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                reload(k);
              }}
            >
              {k === null ? t("media.all") : k === "image" ? t("media.images") : t("media.videos")}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {usage ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {t("media.storage")}: {fmtMb(usage.usedBytes)}
              {usage.limitBytes !== null ? ` ${t("media.of")} ${fmtMb(usage.limitBytes)}` : ""}
            </span>
          ) : null}
          <input ref={input} type="file" accept={ACCEPT} multiple className="sr-only" id="media-upload" onChange={(e) => void onFiles(e.target.files)} />
          <Button onClick={() => input.current?.click()} loading={!!status}>
            <Upload aria-hidden /> {t("media.upload")}
          </Button>
        </div>
      </div>

      {status ? (
        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>
      ) : null}
      <ErrorNotice error={error} />

      {items.length === 0 ? (
        <div className="rounded-md border border-dashed border-border">
          <EmptyState icon={ImageIcon} title={t("media.empty")} body={t("media.emptyBody")} />
        </div>
      ) : (
        <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(9rem,1fr))]">
          {items.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            return (
              <li key={item.id} className={cn("@container overflow-hidden rounded-md border bg-surface", isSelected ? "border-accent ring-2 ring-accent" : "border-border")}>
                <button
                  type="button"
                  className="relative block aspect-square w-full bg-surface-muted"
                  onClick={() => (selectable ? onToggleSelect?.(item) : undefined)}
                  aria-pressed={selectable ? isSelected : undefined}
                  aria-label={selectable ? `${isSelected ? t("media.selected") : t("media.select")}: ${item.originalName}` : item.originalName}
                  tabIndex={selectable ? 0 : -1}
                >
                  {item.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.thumbUrl ?? item.previewUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                      <Film className="size-8" aria-hidden />
                    </span>
                  )}
                  {isSelected ? (
                    <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <Check className="size-4" aria-hidden />
                    </span>
                  ) : null}
                </button>
                <div className="space-y-1 p-2">
                  <p className="truncate text-xs font-medium" title={item.originalName}>
                    {item.originalName}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {item.width}×{item.height}
                    {item.durationSec ? ` · ${Math.round(item.durationSec)} s` : ""} · {fmtMb(item.bytes)}
                  </p>
                  {item.kind === "video" ? <Badge>{t("media.video")}</Badge> : null}
                  {!selectable ? (
                    <div className="flex gap-1 pt-1">
                      {item.kind === "image" ? (
                        <Button size="sm" variant="ghost" className="px-2" onClick={() => setCropItem(item)} aria-label={`${t("media.crop")}: ${item.originalName}`}>
                          <Crop aria-hidden />
                        </Button>
                      ) : null}
                      <Button size="sm" variant="ghost" className="px-2" onClick={() => setDeleteItem(item)} aria-label={`${t("media.delete")}: ${item.originalName}`}>
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {cursor ? (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                const res = await actions.list({ cursor, kind });
                if (res.ok) {
                  setItems((cur) => [...cur, ...res.data.items]);
                  setCursor(res.data.nextCursor);
                } else setError(res.error);
              })
            }
          >
            {t("media.loadMore")}
          </Button>
        </div>
      ) : null}

      {cropItem ? <CropDialog item={cropItem} onClose={() => setCropItem(null)} actions={actions} onCropped={(m) => setItems((cur) => [m, ...cur])} /> : null}
      <Dialog open={!!deleteItem} onOpenChange={(o) => !o && setDeleteItem(null)}>
        {deleteItem ? (
          <DialogContent title={t("media.deleteTitle")} description={t("media.deleteBody")}>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={() => setDeleteItem(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="danger"
                loading={pending}
                onClick={() =>
                  startTransition(async () => {
                    const res = await actions.remove(deleteItem.id);
                    if (res.ok) setItems((cur) => cur.filter((x) => x.id !== deleteItem.id));
                    else setError(res.error);
                    setDeleteItem(null);
                  })
                }
              >
                {t("media.delete")}
              </Button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

const RATIOS: Array<{ label: string; value: number }> = [
  { label: "1:1", value: 1 },
  { label: "4:5", value: 4 / 5 },
  { label: "1.91:1", value: 1.91 },
  { label: "9:16", value: 9 / 16 },
];

/** Crop by shape + position. Saves a new copy; nothing is cropped silently. */
function CropDialog({ item, onClose, actions, onCropped }: { item: MediaItemView; onClose: () => void; actions: MediaActions; onCropped: (m: MediaItemView) => void }) {
  const t = useT();
  const [ratio, setRatio] = useState(RATIOS[0]!.value);
  const [x, setX] = useState(50);
  const [y, setY] = useState(50);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);

  const W = item.width;
  const H = item.height;
  const cw = W / H > ratio ? Math.floor(H * ratio) : W;
  const ch = W / H > ratio ? H : Math.floor(W / ratio);
  const left = Math.round(((W - cw) * x) / 100);
  const top = Math.round(((H - ch) * y) / 100);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={t("media.cropTitle")} description={t("media.cropBody")} className="sm:max-w-lg">
        <div className="space-y-4">
          <ErrorNotice error={error} />
          <div className="mx-auto max-h-80 overflow-hidden rounded-md bg-surface-muted" style={{ aspectRatio: String(ratio), maxWidth: ratio < 1 ? "14rem" : "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.previewUrl} alt="" className="h-full w-full object-cover" style={{ objectPosition: `${x}% ${y}%` }} />
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t("media.ratio")}</legend>
            <div className="flex flex-wrap gap-2">
              {RATIOS.map((r) => (
                <Button key={r.label} size="sm" variant={ratio === r.value ? "primary" : "secondary"} aria-pressed={ratio === r.value} onClick={() => setRatio(r.value)}>
                  {r.label}
                </Button>
              ))}
            </div>
          </fieldset>
          <label className="block space-y-1 text-sm">
            <span>{t("media.horizontal")}</span>
            <input type="range" min={0} max={100} value={x} onChange={(e) => setX(Number(e.target.value))} className="w-full accent-[var(--accent)]" disabled={cw === W} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>{t("media.vertical")}</span>
            <input type="range" min={0} max={100} value={y} onChange={(e) => setY(Number(e.target.value))} className="w-full accent-[var(--accent)]" disabled={ch === H} />
          </label>
          <p className="text-xs text-muted-foreground tabular-nums">
            {cw}×{ch}px
          </p>
          {cw < MEDIA_RULES.instagram.image.minWidth ? <Alert tone="warning">{`Narrower than ${MEDIA_RULES.instagram.image.minWidth}px: too small for Instagram.`}</Alert> : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                startTransition(async () => {
                  const res = await actions.crop({ assetId: item.id, left, top, width: cw, height: ch });
                  if (res.ok) {
                    onCropped(res.data);
                    onClose();
                  } else setError(res.error);
                })
              }
            >
              {t("media.saveCrop")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
