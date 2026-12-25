import { NextResponse } from "next/server";
import { pingDb } from "@/shared/db/connection";

export const dynamic = "force-dynamic";

/** Liveness/readiness for Docker and load balancers. Reveals nothing beyond up/down. */
export async function GET() {
  const db = await pingDb();
  return NextResponse.json({ status: db ? "ok" : "degraded", db }, { status: db ? 200 : 503, headers: { "cache-control": "no-store" } });
}
