import { describe, expect, it } from "vitest";
import { CsrfRejectedError } from "@/shared/errors";
import { assertSameOrigin } from "@/shared/http/csrf";

const h = (values: Record<string, string>) => ({ get: (name: string) => values[name.toLowerCase()] ?? null });
const APP = "https://panel.example.com";

describe("assertSameOrigin", () => {
  it("accepts the app origin", () => {
    expect(() => assertSameOrigin(h({ origin: APP }), APP)).not.toThrow();
    expect(() => assertSameOrigin(h({ "sec-fetch-site": "same-origin", referer: `${APP}/app` }), APP)).not.toThrow();
  });

  it("rejects other origins and lookalikes", () => {
    expect(() => assertSameOrigin(h({ origin: "https://evil.example" }), APP)).toThrow(CsrfRejectedError);
    expect(() => assertSameOrigin(h({ origin: "https://panel.example.com.evil.io" }), APP)).toThrow(CsrfRejectedError);
    expect(() => assertSameOrigin(h({ "sec-fetch-site": "cross-site" }), APP)).toThrow(CsrfRejectedError);
    expect(() => assertSameOrigin(h({ referer: "https://evil.example/x" }), APP)).toThrow(CsrfRejectedError);
  });

  it("rejects requests with no origin signals at all", () => {
    expect(() => assertSameOrigin(h({}), APP)).toThrow(CsrfRejectedError);
  });
});
