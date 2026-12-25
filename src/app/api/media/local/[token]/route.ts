import type { NextRequest } from "next/server";
import { LocalDiskStorage } from "@/integrations/storage/local.storage";
import { container } from "@/server/container";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Development-only storage endpoints (used when S3 is not configured). The
 * signed token fixes the key, content type, exact size and expiry.
 */
function local(): LocalDiskStorage | null {
  const storage = container().storage;
  return storage instanceof LocalDiskStorage ? storage : null;
}

export async function PUT(req: NextRequest, ctx: RouteContext<"/api/media/local/[token]">) {
  const storage = local();
  if (!storage) return new Response("Not found", { status: 404 });
  const payload = storage.verify((await ctx.params).token);
  if (!payload || payload.op !== "put") return new Response("Forbidden", { status: 403 });
  if (req.headers.get("content-type") !== payload.ct) return new Response("Wrong content type", { status: 400 });
  const length = Number(req.headers.get("content-length") ?? -1);
  if (length !== payload.len) return new Response("Wrong size", { status: 400 });
  const body = Buffer.from(await req.arrayBuffer());
  if (body.length !== payload.len) return new Response("Wrong size", { status: 400 });
  await storage.write(String(payload.key), body);
  return new Response(null, { status: 200 });
}

const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4", mov: "video/quicktime" };

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/media/local/[token]">) {
  const storage = local();
  if (!storage) return new Response("Not found", { status: 404 });
  const payload = storage.verify((await ctx.params).token);
  if (!payload || payload.op !== "get") return new Response("Forbidden", { status: 403 });
  const key = String(payload.key);
  try {
    const body = await storage.read(key, 1024 * 1024 * 1024);
    return new Response(new Uint8Array(body), {
      headers: {
        "content-type": TYPES[key.split(".").pop() ?? ""] ?? "application/octet-stream",
        "cache-control": "private, max-age=3600",
        "x-content-type-options": "nosniff",
        "content-disposition": "inline",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
