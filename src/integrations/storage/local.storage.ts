import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { isSafeKey, type ObjectStorage, type StoredObjectInfo, type UploadTarget } from "./storage";

/**
 * Development storage in a local folder (kept outside the project so the
 * Next.js watcher ignores it). Upload and download go through signed routes
 * under /api/media/local. Meta cannot fetch these URLs: publishing needs S3.
 */
export class LocalDiskStorage implements ObjectStorage {
  readonly kind = "local" as const;

  constructor(
    private readonly dir: string,
    private readonly appUrl: string,
    private readonly signingKey: Buffer,
  ) {}

  private file(key: string): string {
    if (!isSafeKey(key)) throw new Error("Unsafe storage key");
    return path.join(this.dir, ...key.split("/"));
  }

  sign(payload: Record<string, string | number>): string {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const mac = createHmac("sha256", this.signingKey).update(body).digest("base64url");
    return `${body}.${mac}`;
  }

  verify(token: string): Record<string, string | number> | null {
    const [body, mac] = token.split(".");
    if (!body || !mac) return null;
    const expected = createHmac("sha256", this.signingKey).update(body).digest();
    const given = Buffer.from(mac, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<string, string | number>;
      if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
      return payload;
    } catch {
      return null;
    }
  }

  async createUploadUrl(key: string, contentType: string, contentLength: number, expiresInSec: number): Promise<UploadTarget> {
    this.file(key);
    const exp = Date.now() + expiresInSec * 1000;
    const token = this.sign({ op: "put", key, ct: contentType, len: contentLength, exp });
    return { url: `${this.appUrl}/api/media/local/${token}`, method: "PUT", headers: { "Content-Type": contentType }, expiresAt: new Date(exp) };
  }

  async head(key: string): Promise<StoredObjectInfo | null> {
    try {
      const s = await stat(this.file(key));
      return { bytes: s.size, contentType: null };
    } catch {
      return null;
    }
  }

  async read(key: string, maxBytes: number): Promise<Buffer> {
    const info = await this.head(key);
    if (!info) throw new Error("Object not found");
    if (info.bytes > maxBytes) throw new Error("Object is larger than allowed");
    return readFile(this.file(key));
  }

  async write(key: string, body: Buffer): Promise<void> {
    const file = this.file(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
  }

  async delete(key: string): Promise<void> {
    await rm(this.file(key), { force: true });
  }

  async url(key: string, expiresInSec: number): Promise<string> {
    this.file(key);
    return `${this.appUrl}/api/media/local/${this.sign({ op: "get", key, exp: Date.now() + expiresInSec * 1000 })}`;
  }
}
