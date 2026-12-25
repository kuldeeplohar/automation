import { createHmac } from "node:crypto";
import { MetaApiError, MetaNetworkError, type MetaRawError } from "./errors";
import { parseUsageHeaders, type MetaUsage } from "./usage";

export const GRAPH_HOST = "https://graph.facebook.com";
/** Facebook resumable upload host, used only for Reels uploads by URL. */
export const RUPLOAD_HOST = "https://rupload.facebook.com";
export const DEFAULT_GRAPH_VERSION = "v26.0";

export type GraphParams = Record<string, string | number | boolean | undefined | null>;

export interface GraphClientOptions {
  version: string;
  /** App secret of the connection the token belongs to; used for appsecret_proof. */
  appSecret?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  onUsage?: (usage: MetaUsage, path: string) => void;
}

/** HMAC-SHA256 of the access token keyed with the app secret, lowercase hex. */
export function appSecretProof(accessToken: string, appSecret: string): string {
  return createHmac("sha256", appSecret).update(accessToken).digest("hex");
}

/**
 * Minimal Graph API client for graph.facebook.com. The host is fixed (no
 * user-supplied URLs). Every call with a token includes appsecret_proof when
 * the app secret is known. Tokens travel in the request body or Authorization
 * header, never in logged URLs.
 */
export class MetaGraphClient {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: GraphClientOptions) {
    if (!/^v\d+\.\d+$/.test(options.version)) throw new Error("Invalid Graph API version");
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  get version(): string {
    return this.options.version;
  }

  async get<T>(path: string, params: GraphParams, accessToken: string): Promise<T> {
    return this.request<T>("GET", path, params, accessToken);
  }

  async post<T>(path: string, params: GraphParams, accessToken: string): Promise<T> {
    return this.request<T>("POST", path, params, accessToken);
  }

  async delete<T>(path: string, params: GraphParams, accessToken: string): Promise<T> {
    return this.request<T>("DELETE", path, params, accessToken);
  }

  /**
   * Reels upload phase: tells Facebook to fetch the video from a hosted URL.
   * Fixed host; the video id comes from the start phase.
   */
  async ruploadFromUrl(videoId: string, fileUrl: string, accessToken: string): Promise<{ success?: boolean }> {
    if (!/^\d{1,30}$/.test(videoId)) throw new Error("Invalid video id");
    const url = new URL(`${RUPLOAD_HOST}/video-upload/${this.options.version}/${videoId}`);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: { Authorization: `OAuth ${accessToken}`, file_url: fileUrl },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 120_000),
        redirect: "error",
      });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new MetaNetworkError(timedOut ? "Meta did not answer in time" : "Could not reach Meta", timedOut);
    }
    const json = (await res.json().catch(() => null)) as { success?: boolean; error?: MetaRawError; debug_info?: { message?: string } } | null;
    if (!res.ok || json?.error) throw new MetaApiError(json?.error ?? { message: json?.debug_info?.message }, res.status);
    return json ?? {};
  }

  private buildUrl(path: string): URL {
    if (!/^\/[A-Za-z0-9_./-]*$/.test(path) || path.includes("..")) throw new Error("Invalid Graph path");
    return new URL(`${GRAPH_HOST}/${this.options.version}${path}`);
  }

  private async request<T>(method: "GET" | "POST" | "DELETE", path: string, params: GraphParams, accessToken: string): Promise<T> {
    const url = this.buildUrl(path);
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) continue;
      body.set(key, String(value));
    }
    if (this.options.appSecret) body.set("appsecret_proof", appSecretProof(accessToken, this.options.appSecret));

    const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}`, Accept: "application/json" };
    let init: RequestInit;
    if (method === "GET") {
      url.search = body.toString();
      init = { method, headers };
    } else {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      init = { method, headers, body: body.toString() };
    }

    let res: Response;
    try {
      res = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(this.options.timeoutMs ?? 30_000), redirect: "error" });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new MetaNetworkError(timedOut ? "Meta did not answer in time" : "Could not reach Meta", timedOut);
    }

    this.options.onUsage?.(parseUsageHeaders(res.headers), path);
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      if (!res.ok) throw new MetaApiError(null, res.status);
      throw new MetaApiError({ message: "Invalid JSON from Meta" }, res.status);
    }
    if (!res.ok || (json && typeof json === "object" && "error" in json)) {
      const raw = (json as { error?: MetaRawError } | null)?.error ?? null;
      throw new MetaApiError(raw, res.status);
    }
    return json as T;
  }
}
