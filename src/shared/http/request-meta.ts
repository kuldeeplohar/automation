import { randomUUID } from "node:crypto";

export interface RequestMeta {
  requestId: string;
  ip: string;
  userAgent: string;
}

type HeaderBag = { get(name: string): string | null };

/**
 * Client IP. `X-Forwarded-For` is trusted only for the number of proxy hops
 * configured in TRUST_PROXY_HOPS; otherwise it is ignored (it can be spoofed).
 */
export function clientIp(headers: HeaderBag, trustProxyHops: number): string {
  if (trustProxyHops > 0) {
    const chain = (headers.get("x-forwarded-for") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const candidate = chain[chain.length - trustProxyHops];
    if (candidate && /^[0-9a-fA-F:.]{3,45}$/.test(candidate)) return candidate;
  }
  const real = headers.get("x-real-ip");
  if (trustProxyHops > 0 && real && /^[0-9a-fA-F:.]{3,45}$/.test(real)) return real;
  return "unknown";
}

export function requestMetaFrom(headers: HeaderBag, trustProxyHops: number): RequestMeta {
  const incoming = headers.get("x-request-id");
  return {
    requestId: incoming && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : randomUUID(),
    ip: clientIp(headers, trustProxyHops),
    userAgent: (headers.get("user-agent") ?? "").slice(0, 300),
  };
}
