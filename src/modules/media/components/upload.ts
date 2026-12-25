"use client";

import type { ErrorBody } from "@/shared/result";
import type { MediaActions, MediaItemView } from "./types";

/** Upload one file: get a signed URL, PUT the bytes straight to storage, then let the server check them. */
export async function uploadFile(file: File, actions: Pick<MediaActions, "requestUpload" | "completeUpload">, onStage: (stage: "uploading" | "processing") => void): Promise<{ ok: true; item: MediaItemView } | { ok: false; error: ErrorBody["error"] }> {
  onStage("uploading");
  const req = await actions.requestUpload({ fileName: file.name, contentType: file.type, bytes: file.size });
  if (!req.ok) return { ok: false, error: req.error };
  const put = await fetch(req.data.upload.url, { method: "PUT", headers: req.data.upload.headers, body: file }).catch(() => null);
  if (!put || !put.ok) return { ok: false, error: { code: "INTERNAL", message: "The upload did not finish. Check your connection and try again.", requestId: "upload" } };
  onStage("processing");
  const done = await actions.completeUpload(req.data.assetId);
  return done.ok ? { ok: true, item: done.data } : { ok: false, error: done.error };
}
