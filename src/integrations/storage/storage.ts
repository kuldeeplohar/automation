/**
 * Object storage for media. S3-compatible in production (AWS S3 or
 * Cloudflare R2); a local folder in development; memory in tests.
 */

export interface UploadTarget {
  url: string;
  method: "PUT";
  /** Headers the browser must send unchanged (they are part of the signature). */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface StoredObjectInfo {
  bytes: number;
  contentType: string | null;
}

export interface ObjectStorage {
  readonly kind: "s3" | "local" | "memory";
  /** A short-lived URL the browser uploads one file to, with exact size and type. */
  createUploadUrl(key: string, contentType: string, contentLength: number, expiresInSec: number): Promise<UploadTarget>;
  head(key: string): Promise<StoredObjectInfo | null>;
  /** Reads an object fully; refuses objects larger than maxBytes. */
  read(key: string, maxBytes: number): Promise<Buffer>;
  write(key: string, body: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  /**
   * HTTPS URL that third parties (Meta) and the browser can fetch. With a
   * public bucket domain this is permanent (keys are unguessable); otherwise
   * a presigned URL valid for `expiresInSec`.
   */
  url(key: string, expiresInSec: number): Promise<string>;
}

/** Keys contain a 192-bit random segment, so public URLs cannot be guessed. */
export function isSafeKey(key: string): boolean {
  return /^[A-Za-z0-9/_.-]{10,300}$/.test(key) && !key.includes("..") && !key.startsWith("/");
}
