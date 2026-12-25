import { isSafeKey, type ObjectStorage, type StoredObjectInfo, type UploadTarget } from "./storage";

/** In-memory storage for tests. */
export class MemoryStorage implements ObjectStorage {
  readonly kind = "memory" as const;
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  constructor(private readonly baseUrl = "https://media.example.test") {}

  async createUploadUrl(key: string, contentType: string): Promise<UploadTarget> {
    if (!isSafeKey(key)) throw new Error("Unsafe storage key");
    return { url: `${this.baseUrl}/upload/${key}`, method: "PUT", headers: { "Content-Type": contentType }, expiresAt: new Date(Date.now() + 900_000) };
  }

  /** Test helper: what the browser's PUT would do. */
  simulateUpload(key: string, body: Buffer, contentType: string): void {
    this.objects.set(key, { body, contentType });
  }

  async head(key: string): Promise<StoredObjectInfo | null> {
    const o = this.objects.get(key);
    return o ? { bytes: o.body.length, contentType: o.contentType } : null;
  }

  async read(key: string, maxBytes: number): Promise<Buffer> {
    const o = this.objects.get(key);
    if (!o) throw new Error("Object not found");
    if (o.body.length > maxBytes) throw new Error("Object is larger than allowed");
    return o.body;
  }

  async write(key: string, body: Buffer, contentType: string): Promise<void> {
    this.objects.set(key, { body, contentType });
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  async url(key: string): Promise<string> {
    return `${this.baseUrl}/${key}`;
  }
}
