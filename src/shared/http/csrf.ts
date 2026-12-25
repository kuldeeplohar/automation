import { CsrfRejectedError } from "../errors";

type HeaderBag = { get(name: string): string | null };

/**
 * Origin check for state-changing route handlers. (Server Actions get the
 * same check from Next.js itself.) Webhook routes do not use this: they are
 * authenticated by signature instead.
 */
export function assertSameOrigin(headers: HeaderBag, appUrl: string): void {
  const expected = new URL(appUrl).origin;
  const origin = headers.get("origin");
  if (origin) {
    if (origin !== expected) throw new CsrfRejectedError();
    return;
  }
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new CsrfRejectedError();
  const referer = headers.get("referer");
  if (referer) {
    try {
      if (new URL(referer).origin !== expected) throw new CsrfRejectedError();
      return;
    } catch {
      throw new CsrfRejectedError();
    }
  }
  if (!site) throw new CsrfRejectedError();
}
