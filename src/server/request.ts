import "server-only";
import { headers } from "next/headers";
import { getEnv } from "@/shared/env";
import { requestMetaFrom, type RequestMeta } from "@/shared/http/request-meta";

export async function getRequestMeta(): Promise<RequestMeta> {
  return requestMetaFrom(await headers(), getEnv().TRUST_PROXY_HOPS);
}
