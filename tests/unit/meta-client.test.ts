import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { appSecretProof, MetaGraphClient } from "@/integrations/meta/graph-client";
import { mapMetaError, MetaApiError, MetaNetworkError } from "@/integrations/meta/errors";
import { parseUsageHeaders } from "@/integrations/meta/usage";

describe("appsecret_proof", () => {
  it("is HMAC-SHA256 of the token keyed by the app secret, in hex", () => {
    expect(appSecretProof("tok", "sec")).toBe(createHmac("sha256", "sec").update("tok").digest("hex"));
  });
});

describe("MetaGraphClient", () => {
  it("adds appsecret_proof, keeps the token out of the URL, and pins the host and version", async () => {
    let seen: { url: string; auth: string | null } | null = null;
    const client = new MetaGraphClient({
      version: "v26.0",
      appSecret: "secret",
      fetchImpl: (async (url: URL, init: RequestInit) => {
        seen = { url: String(url), auth: new Headers(init.headers).get("authorization") };
        return new Response(JSON.stringify({ id: "1" }), { status: 200 });
      }) as typeof fetch,
    });
    await client.get("/me", { fields: "id" }, "TOKEN123");
    expect(seen!.url.startsWith("https://graph.facebook.com/v26.0/me?")).toBe(true);
    expect(seen!.url).toContain(`appsecret_proof=${appSecretProof("TOKEN123", "secret")}`);
    expect(seen!.url).not.toContain("TOKEN123");
    expect(seen!.auth).toBe("Bearer TOKEN123");
  });

  it("refuses path traversal and odd paths", async () => {
    const client = new MetaGraphClient({ version: "v26.0", fetchImpl: (async () => new Response("{}")) as unknown as typeof fetch });
    await expect(client.get("/../evil", {}, "t")).rejects.toThrow(/Invalid Graph path/);
    await expect(client.get("https://evil.example/x", {}, "t")).rejects.toThrow(/Invalid Graph path/);
  });

  it("turns Graph errors into MetaApiError with trace id", async () => {
    const client = new MetaGraphClient({
      version: "v26.0",
      fetchImpl: (async () => new Response(JSON.stringify({ error: { message: "x", code: 190, error_subcode: 463, fbtrace_id: "ABC" } }), { status: 400 })) as unknown as typeof fetch,
    });
    const err = await client.get("/me", {}, "t").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MetaApiError);
    expect((err as MetaApiError).info.category).toBe("AUTH");
    expect((err as MetaApiError).fbtraceId).toBe("ABC");
    expect((err as MetaApiError).retryable).toBe(false);
  });

  it("reports timeouts as network errors (outcome unknown)", async () => {
    const client = new MetaGraphClient({
      version: "v26.0",
      timeoutMs: 10,
      fetchImpl: ((_u: URL, init: RequestInit) =>
        new Promise((_r, reject) => init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("t"), { name: "TimeoutError" }))))) as typeof fetch,
    });
    const err = await client.post("/1/media_publish", {}, "t").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MetaNetworkError);
    expect((err as MetaNetworkError).timedOut).toBe(true);
  });
});

describe("mapMetaError", () => {
  it.each([
    [{ code: 190, error_subcode: 463 }, "AUTH", false],
    [{ code: 10 }, "PERMISSION", false],
    [{ code: 200 }, "PERMISSION", false],
    [{ code: 4 }, "RATE_LIMIT", true],
    [{ code: 32 }, "RATE_LIMIT", true],
    [{ code: 80002 }, "RATE_LIMIT", true],
    [{ code: 2 }, "TEMPORARY", true],
    [{ code: 368 }, "POLICY", false],
    [{ code: 100 }, "VALIDATION", false],
    [{ code: 9004 }, "VALIDATION", false],
    [{ code: 9, error_subcode: 2207042 }, "RATE_LIMIT", false],
  ])("%o -> %s (retryable %s)", (raw, category, retryable) => {
    const info = mapMetaError(raw, 400);
    expect(info.category).toBe(category);
    expect(info.retryable).toBe(retryable);
    expect(info.friendly.length).toBeGreaterThan(5);
    expect(info.fix.length).toBeGreaterThan(5);
  });

  it("treats 5xx without a body as temporary", () => {
    expect(mapMetaError(null, 503)).toMatchObject({ category: "TEMPORARY", retryable: true });
  });
});

describe("usage headers", () => {
  it("reads app and business use case usage", () => {
    const h = new Headers({
      "x-app-usage": JSON.stringify({ call_count: 40, total_cputime: 10, total_time: 12 }),
      "x-business-use-case-usage": JSON.stringify({ "111": [{ type: "pages", call_count: 85, total_cputime: 5, total_time: 6, estimated_time_to_regain_access: 3 }] }),
    });
    const u = parseUsageHeaders(h);
    expect(u.app?.callCount).toBe(40);
    expect(u.maxPercent).toBe(85);
    expect(u.regainAccessMinutes).toBe(3);
  });

  it("ignores malformed headers", () => {
    expect(parseUsageHeaders(new Headers({ "x-app-usage": "{not json" })).maxPercent).toBe(0);
  });
});
