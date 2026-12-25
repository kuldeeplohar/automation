import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseSignedRequest } from "@/integrations/meta/signed-request";

const SECRET = "0123456789abcdef0123456789abcdef";

function sign(payload: object, secret = SECRET): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${sig}.${body}`;
}

describe("parseSignedRequest", () => {
  it("accepts a request signed with the app secret", () => {
    expect(parseSignedRequest(sign({ algorithm: "HMAC-SHA256", user_id: "123", issued_at: 1 }), SECRET)).toMatchObject({ user_id: "123" });
  });

  it("rejects a wrong secret, a changed payload, other algorithms and junk", () => {
    expect(parseSignedRequest(sign({ algorithm: "HMAC-SHA256", user_id: "1" }, "other-secret"), SECRET)).toBeNull();
    const [sig] = sign({ algorithm: "HMAC-SHA256", user_id: "1" }).split(".");
    const tampered = `${sig}.${Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", user_id: "2" })).toString("base64url")}`;
    expect(parseSignedRequest(tampered, SECRET)).toBeNull();
    expect(parseSignedRequest(sign({ algorithm: "none", user_id: "1" }), SECRET)).toBeNull();
    expect(parseSignedRequest("not-a-request", SECRET)).toBeNull();
    expect(parseSignedRequest(".", SECRET)).toBeNull();
    expect(parseSignedRequest("x".repeat(9000), SECRET)).toBeNull();
  });
});
