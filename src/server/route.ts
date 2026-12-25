import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { connectDb } from "@/shared/db/connection";
import { getEnv } from "@/shared/env";
import { assertSameOrigin } from "@/shared/http/csrf";
import { mapError } from "@/shared/http/error-mapper";
import { requestMetaFrom, type RequestMeta } from "@/shared/http/request-meta";

type Handler<C> = (req: NextRequest, meta: RequestMeta, ctx: C) => Promise<Response>;

/**
 * Wraps a route handler: same-origin check for state-changing methods,
 * database connection and the single error mapper.
 */
export function route<C = unknown>(handler: Handler<C>, options: { csrf?: boolean } = {}) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    const env = getEnv();
    const meta = requestMetaFrom(req.headers, env.TRUST_PROXY_HOPS);
    try {
      const mutating = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      if (options.csrf ?? mutating) assertSameOrigin(req.headers, env.APP_URL);
      await connectDb();
      const res = await handler(req, meta, ctx);
      res.headers.set("x-request-id", meta.requestId);
      return res;
    } catch (err) {
      const mapped = mapError(err, meta.requestId, { route: req.nextUrl.pathname });
      return NextResponse.json(mapped.body, { status: mapped.status, headers: { ...mapped.headers, "x-request-id": meta.requestId } });
    }
  };
}
