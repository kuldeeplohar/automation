import type { NextRequest } from "next/server";
import { container } from "@/server/container";
import { connectDb } from "@/shared/db/connection";
import { logger } from "@/shared/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Meta data-deletion callback: form field `signed_request`, answered with { url, confirmation_code }. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/meta/data-deletion/[webhookKey]">) {
  const { webhookKey } = await ctx.params;
  try {
    const form = await req.formData();
    const signed = form.get("signed_request");
    if (typeof signed !== "string") return Response.json({ error: "signed_request is required" }, { status: 400 });
    await connectDb();
    const res = await container().services.dataDeletion.handle(webhookKey, signed);
    if (res.status === "UNKNOWN_KEY") return Response.json({ error: "Not found" }, { status: 404 });
    if (res.status !== "OK") return Response.json({ error: "Invalid signature" }, { status: 401 });
    return Response.json({ url: res.url, confirmation_code: res.confirmation_code });
  } catch (err) {
    logger.error({ err }, "Data deletion callback failed");
    return Response.json({ error: "Error" }, { status: 500 });
  }
}
