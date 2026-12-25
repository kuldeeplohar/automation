/**
 * Meta Graph API errors, mapped to a friendly message, a suggested fix and
 * whether a retry can help. `fbtraceId` is kept for Meta support.
 */

export type MetaErrorCategory =
  | "AUTH" // token invalid/expired/revoked
  | "PERMISSION" // missing scope, task or access level
  | "RATE_LIMIT"
  | "TEMPORARY" // Meta-side or network problem
  | "VALIDATION" // bad parameter, unsupported media
  | "POLICY" // blocked for policy/spam reasons
  | "NOT_FOUND"
  | "UNKNOWN";

export interface MetaErrorInfo {
  category: MetaErrorCategory;
  retryable: boolean;
  friendly: string;
  fix: string;
}

export interface MetaRawError {
  message?: string;
  type?: string;
  code?: number;
  error_subcode?: number;
  error_user_title?: string;
  error_user_msg?: string;
  fbtrace_id?: string;
  is_transient?: boolean;
}

export class MetaApiError extends Error {
  readonly code: number | null;
  readonly subcode: number | null;
  readonly fbtraceId: string | null;
  readonly httpStatus: number;
  readonly info: MetaErrorInfo;

  constructor(raw: MetaRawError | null, httpStatus: number, info?: MetaErrorInfo) {
    const mapped = info ?? mapMetaError(raw, httpStatus);
    super(`Meta API error ${raw?.code ?? httpStatus}${raw?.error_subcode ? `/${raw.error_subcode}` : ""}: ${mapped.friendly}`);
    this.name = "MetaApiError";
    this.code = raw?.code ?? null;
    this.subcode = raw?.error_subcode ?? null;
    this.fbtraceId = raw?.fbtrace_id ?? null;
    this.httpStatus = httpStatus;
    this.info = mapped;
  }

  get retryable(): boolean {
    return this.info.retryable;
  }
}

/** Network failure or timeout before Meta answered. The outcome of a write is unknown. */
export class MetaNetworkError extends Error {
  constructor(message: string, readonly timedOut: boolean) {
    super(message);
    this.name = "MetaNetworkError";
  }
}

const info = (category: MetaErrorCategory, retryable: boolean, friendly: string, fix: string): MetaErrorInfo => ({
  category,
  retryable,
  friendly,
  fix,
});

const RECONNECT_FIX = "Generate a new System User token in Business Settings and update the connection.";

export function mapMetaError(raw: MetaRawError | null, httpStatus: number): MetaErrorInfo {
  const code = raw?.code;
  const sub = raw?.error_subcode;

  if (code === 190 || code === 102) {
    if (sub === 463 || sub === 467) return info("AUTH", false, "The access token has expired.", RECONNECT_FIX);
    if (sub === 460) return info("AUTH", false, "The token stopped working because a password was changed.", RECONNECT_FIX);
    if (sub === 458) return info("AUTH", false, "The app is no longer installed for this account.", "Re-assign the app and assets to the System User, then reconnect.");
    if (sub === 492) return info("AUTH", false, "The System User no longer has access to this Page.", "Assign the Page to the System User again in Business Settings.");
    return info("AUTH", false, "The access token is invalid or was revoked.", RECONNECT_FIX);
  }
  if (code === 10 || (code !== undefined && code >= 200 && code <= 299)) {
    return info(
      "PERMISSION",
      false,
      "Meta refused this action because a permission is missing.",
      "Check the token has the scopes for this feature, the System User has the right Page tasks, and the app has the needed access level.",
    );
  }
  if (code === 3) return info("PERMISSION", false, "The app does not have the capability for this call.", "Add the product or feature to your app in the Meta dashboard.");
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80001 || code === 80002 || code === 80006 || code === 80004) {
    return info("RATE_LIMIT", true, "Meta's rate limit was reached.", "The panel will slow down and retry automatically.");
  }
  if (code === 9 && sub === 2207042) return info("RATE_LIMIT", false, "This Instagram account reached its daily publishing limit.", "Try again after 24 hours from the oldest of today's posts.");
  if (code === 368) return info("POLICY", false, "Meta temporarily blocked this action for policy reasons.", "Review the content and wait before trying again.");
  if (code === 1 || code === 2 || raw?.is_transient) return info("TEMPORARY", true, "Meta had a temporary problem.", "The panel will retry automatically.");
  if (code === 9007 || sub === 2207027) return info("TEMPORARY", true, "Instagram is still processing the media.", "The panel will wait and retry.");
  if (code === 9004 || sub === 2207052 || sub === 2207003) {
    return info("VALIDATION", false, "Meta could not download the media file.", "Check the media URL is public HTTPS and the file is in a supported format.");
  }
  if (sub === 2207026) return info("VALIDATION", false, "The video format is not supported by Instagram.", "Use MP4/MOV with H.264 or HEVC video and AAC audio.");
  if (sub === 2207004 || sub === 2207005) return info("VALIDATION", false, "The image is too large or in an unsupported format.", "Use a JPEG under 8 MB.");
  if (sub === 2207008) return info("VALIDATION", false, "The media container expired before publishing.", "The panel will create a new container.");
  if (code === 803 || (code === 100 && sub === 33)) return info("NOT_FOUND", false, "The object does not exist or the token cannot see it.", "Check the Page or account is still assigned to the System User.");
  if (code === 100) return info("VALIDATION", false, raw?.error_user_msg ?? "Meta rejected a parameter of this request.", "Check the content and settings of this post.");
  if (code === 506) return info("VALIDATION", false, "This looks like a duplicate post.", "Change the text before posting again.");
  if (httpStatus >= 500) return info("TEMPORARY", true, "Meta's servers returned an error.", "The panel will retry automatically.");
  if (httpStatus === 429) return info("RATE_LIMIT", true, "Meta's rate limit was reached.", "The panel will slow down and retry automatically.");
  return info("UNKNOWN", false, raw?.error_user_msg ?? "Meta returned an unexpected error.", "Try again. If it keeps happening, contact support with the trace ID.");
}
