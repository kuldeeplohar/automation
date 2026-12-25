import { NextResponse } from "next/server";
import { container } from "@/server/container";
import { route } from "@/server/route";
import { requireActor } from "@/server/session";

export const dynamic = "force-dynamic";

export const GET = route(async (_req, meta) => {
  const { actor } = await requireActor();
  const data = await container().services.account.exportData(actor.userId, meta);
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="my-data-${date}.json"`,
      "cache-control": "no-store",
    },
  });
});
