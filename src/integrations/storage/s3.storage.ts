import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { isSafeKey, type ObjectStorage, type StoredObjectInfo, type UploadTarget } from "./storage";

export interface S3StorageConfig {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Public base URL of the bucket (custom domain / r2.dev / CloudFront), if objects are public. */
  publicBaseUrl?: string;
}

export class S3Storage implements ObjectStorage {
  readonly kind = "s3" as const;
  private readonly client: S3Client;

  constructor(private readonly config: S3StorageConfig) {
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: !!config.endpoint,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  /** Origin the browser uploads to; added to the CSP connect-src. */
  uploadOrigin(): string {
    if (this.config.endpoint) return new URL(this.config.endpoint).origin;
    return `https://${this.config.bucket}.s3.${this.config.region}.amazonaws.com`;
  }

  private assertKey(key: string) {
    if (!isSafeKey(key)) throw new Error("Unsafe storage key");
  }

  async createUploadUrl(key: string, contentType: string, contentLength: number, expiresInSec: number): Promise<UploadTarget> {
    this.assertKey(key);
    const command = new PutObjectCommand({ Bucket: this.config.bucket, Key: key, ContentType: contentType, ContentLength: contentLength });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSec, signableHeaders: new Set(["content-type", "content-length"]) });
    return { url, method: "PUT", headers: { "Content-Type": contentType }, expiresAt: new Date(Date.now() + expiresInSec * 1000) };
  }

  async head(key: string): Promise<StoredObjectInfo | null> {
    this.assertKey(key);
    try {
      const res = await this.client.send(new HeadObjectCommand({ Bucket: this.config.bucket, Key: key }));
      return { bytes: res.ContentLength ?? 0, contentType: res.ContentType ?? null };
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 404 || status === 403) return null;
      throw err;
    }
  }

  async read(key: string, maxBytes: number): Promise<Buffer> {
    this.assertKey(key);
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }));
    if ((res.ContentLength ?? 0) > maxBytes) throw new Error("Object is larger than allowed");
    const bytes = await res.Body?.transformToByteArray();
    if (!bytes) throw new Error("Empty object");
    if (bytes.byteLength > maxBytes) throw new Error("Object is larger than allowed");
    return Buffer.from(bytes);
  }

  async write(key: string, body: Buffer, contentType: string): Promise<void> {
    this.assertKey(key);
    await this.client.send(new PutObjectCommand({ Bucket: this.config.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: "public, max-age=31536000, immutable" }));
  }

  async delete(key: string): Promise<void> {
    this.assertKey(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }

  async url(key: string, expiresInSec: number): Promise<string> {
    this.assertKey(key);
    if (this.config.publicBaseUrl) return `${this.config.publicBaseUrl.replace(/\/+$/, "")}/${key}`;
    // S3 presigned URLs last at most 7 days.
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.config.bucket, Key: key }), { expiresIn: Math.min(expiresInSec, 7 * 24 * 3600) });
  }
}
