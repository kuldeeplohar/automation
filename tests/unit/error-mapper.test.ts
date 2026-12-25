import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ForbiddenError, RateLimitedError, ValidationError } from "@/shared/errors";
import { mapError } from "@/shared/http/error-mapper";

describe("mapError", () => {
  it("maps a domain error to its code, status and public message", () => {
    const res = mapError(new ForbiddenError(), "req-1");
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: { code: "FORBIDDEN", message: "You do not have permission to do this.", requestId: "req-1" } });
  });

  it("keeps field errors", () => {
    const res = mapError(new ValidationError(undefined, { email: ["Enter a valid email address."] }), "req-2");
    expect(res.status).toBe(422);
    expect(res.body.error.fieldErrors).toEqual({ email: ["Enter a valid email address."] });
  });

  it("maps Zod errors to VALIDATION_FAILED with field paths", () => {
    const parsed = z.object({ a: z.object({ b: z.number() }) }).safeParse({ a: { b: "x" } });
    const res = mapError(parsed.error, "req-3");
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(Object.keys(res.body.error.fieldErrors ?? {})).toEqual(["a.b"]);
  });

  it("adds Retry-After for rate limits", () => {
    const res = mapError(new RateLimitedError(42), "req-4");
    expect(res.status).toBe(429);
    expect(res.headers["Retry-After"]).toBe("42");
  });

  it("never leaks internal error messages", () => {
    const res = mapError(new Error("connect ECONNREFUSED mongodb://user:pass@host"), "req-5");
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL");
    expect(res.body.error.message).not.toContain("ECONNREFUSED");
    expect(res.body.error.requestId).toBe("req-5");
  });
});
