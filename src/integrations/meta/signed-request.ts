import { createHmac, timingSafeEqual } from "node:crypto";

export interface SignedRequestPayload {
  algorithm: string;
  user_id?: string;
  issued_at?: number;
  [key: string]: unknown;
}

/**
 * Verifies Meta's signed_request (used by the data-deletion callback):
 * "<base64url signature>.<base64url JSON payload>", HMAC-SHA256 with the app secret.
 */
export function parseSignedRequest(signedRequest: string, appSecret: string): SignedRequestPayload | null {
  if (typeof signedRequest !== "string" || signedRequest.length > 8192) return null;
  const [sigPart, payloadPart] = signedRequest.split(".", 2);
  if (!sigPart || !payloadPart) return null;
  let payload: SignedRequestPayload;
  try {
    payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as SignedRequestPayload;
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null || String(payload.algorithm).toUpperCase() !== "HMAC-SHA256") return null;
  const expected = createHmac("sha256", appSecret).update(payloadPart).digest();
  const given = Buffer.from(sigPart, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return payload;
}
