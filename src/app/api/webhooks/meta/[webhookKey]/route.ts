import type { NextRequest } from "next/server";
import { container } from "@/server/container";
import { connectDb } from "@/shared/db/connection";
import { logger } from "@/shared/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Meta's subscription check: echo hub.challenge as plain text when the verify token matches. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/webhooks/meta/[webhookKey]">) {
  const { webhookKey } = await ctx.params;
  const q = req.nextUrl.searchParams;
  try {
    await connectDb();
    const challenge = await container().services.webhookVerification.verifySubscription(webhookKey, {
      mode: q.get("hub.mode"),
      verifyToken: q.get("hub.verify_token"),
      challenge: q.get("hub.challenge"),
    });
    if (challenge === null) return new Response("Forbidden", { status: 403, headers: { "content-type": "text/plain" } });
    return new Response(challenge, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  } catch (err) {
    logger.error({ err }, "Webhook verification failed");
    return new Response("Error", { status: 500, headers: { "content-type": "text/plain" } });
  }
}

const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Event delivery: verify X-Hub-Signature-256 over the raw body with this
 * connection's App Secret, store, enqueue and answer 200 quickly.
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/webhooks/meta/[webhookKey]">) {
  const { webhookKey } = await ctx.params;
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  const raw = Buffer.from(await req.arrayBuffer());
  if (raw.length > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  try {
    await connectDb();
    const res = await container().services.webhookIngest.ingest(webhookKey, raw, req.headers.get("x-hub-signature-256"));
    if (res.status === "UNKNOWN_KEY") return new Response("Not found", { status: 404 });
    if (res.status === "BAD_SIGNATURE") return new Response("Invalid signature", { status: 401 });
    if (res.status === "BAD_PAYLOAD") return new Response("Bad request", { status: 400 });
    return new Response("EVENT_RECEIVED", { status: 200, headers: { "content-type": "text/plain" } });
  } catch (err) {
    logger.error({ err }, "Webhook delivery failed");
    // 500 makes Meta retry later (it retries for up to 36 hours).
    return new Response("Error", { status: 500 });
  }
}
