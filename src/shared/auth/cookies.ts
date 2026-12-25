/**
 * Session cookie settings. `__Host-` requires Secure, Path=/ and no Domain,
 * which pins the cookie to this exact origin. Plain http (local development)
 * cannot use the prefix.
 */
export function sessionCookieName(appUrl: string): string {
  return appUrl.startsWith("https://") ? "__Host-session" : "session";
}

export function sessionCookieOptions(appUrl: string, expiresAt: Date) {
  return {
    httpOnly: true,
    secure: appUrl.startsWith("https://"),
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

/** Both names, for the proxy, which only checks presence. */
export const SESSION_COOKIE_NAMES = ["__Host-session", "session"] as const;
export const LOCALE_COOKIE = "locale";
