import { NextResponse, type NextRequest } from "next/server";

/**
 * Proxy (formerly middleware). Not a security boundary: it only
 *  - sets a per-request CSP nonce and request id,
 *  - redirects visitors without a session cookie away from /app and /admin.
 * Every page, action and route still validates the session and role itself.
 */

const SESSION_COOKIES = ["__Host-session", "session"];

/** Origin the browser uploads media to (S3/R2 presigned PUT), if storage is S3-compatible. */
function uploadOrigin(): string {
  try {
    if (process.env.S3_ENDPOINT) return ` ${new URL(process.env.S3_ENDPOINT).origin}`;
    if (process.env.S3_BUCKET && process.env.S3_REGION) return ` https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com`;
  } catch {
    /* invalid endpoint: env validation reports it */
  }
  return "";
}

function buildCsp(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are needed by positioning libraries (Radix). Scripts stay nonce-only.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${uploadOrigin()}${isDev ? " ws: wss:" : ""}`,
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isDev = process.env.NODE_ENV !== "production";

  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (!hasSession && (pathname === "/app" || pathname.startsWith("/app/") || pathname === "/admin" || pathname.startsWith("/admin/"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce, isDev);
  // Accept a caller request id only if it is short and plain, so it is safe to log and echo.
  const given = request.headers.get("x-request-id");
  const requestId = given && /^[A-Za-z0-9_-]{8,64}$/.test(given) ? given : crypto.randomUUID();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("content-security-policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  matcher: [
    // Skip static files, images and the Meta webhook (which must answer fast and is signature-checked).
    {
      source: "/((?!_next/static|_next/image|favicon.ico|robots.txt|api/webhooks|api/health).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
