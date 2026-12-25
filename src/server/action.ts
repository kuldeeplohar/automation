import "server-only";
import { connectDb } from "@/shared/db/connection";
import { mapError } from "@/shared/http/error-mapper";
import type { RequestMeta } from "@/shared/http/request-meta";
import type { ActionResult } from "@/shared/result";
import { getRequestMeta } from "./request";

/**
 * Wraps a Server Action body: connects the database, provides request
 * metadata and converts every thrown error into the public error shape.
 * (Next.js already rejects cross-origin Server Action calls.)
 */
export async function runAction<T>(name: string, body: (meta: RequestMeta) => Promise<T>): Promise<ActionResult<T>> {
  const meta = await getRequestMeta();
  try {
    await connectDb();
    const data = await body(meta);
    return { ok: true, data };
  } catch (err) {
    // `redirect()` and `notFound()` throw special errors that Next.js must handle.
    if (isNextControlFlow(err)) throw err;
    const mapped = mapError(err, meta.requestId, { action: name });
    return { ok: false, ...mapped.body };
  }
}

function isNextControlFlow(err: unknown): boolean {
  if (typeof err !== "object" || err === null || !("digest" in err)) return false;
  const digest = String((err as { digest: unknown }).digest);
  return digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_NOT_FOUND") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK");
}
