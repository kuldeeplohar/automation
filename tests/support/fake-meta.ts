import { createHmac } from "node:crypto";
import { delay, http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

/**
 * An in-process fake of the Graph API endpoints the panel uses. Tests never
 * reach the real graph.facebook.com: unhandled requests fail the test.
 */

export interface FakePage {
  id: string;
  name: string;
  tasks: string[];
  accessToken: string;
  instagram?: { id: string; username: string };
}

export interface FakeMetaState {
  appId: string;
  appSecret: string;
  token: string;
  tokenAppId: string;
  tokenValid: boolean;
  expiresAt: number;
  scopes: string[];
  pages: FakePage[];
  subscribed: Map<string, string[]>;
  appSubscriptions: Array<{ object: string; callbackUrl: string; fields: string }>;
  failInsights: boolean;
  calls: string[];
  /** Publishing simulation. */
  containers: Map<string, { igId: string; status: string; caption: string; pollsLeft: number; children?: string[] }>;
  igMedia: Array<{ id: string; igId: string; caption: string; timestamp: string; permalink: string }>;
  fbPosts: Array<{ id: string; pageId: string; message: string; created_time: string; permalink_url: string }>;
  containerPolls: number;
  publishBehaviour: "ok" | "timeout-after-create" | "timeout-before-create" | "permission-error";
  feedBehaviour: "ok" | "timeout-after-create";
  publishCalls: number;
  quotaUsed: number;
  hangMs: number;
  nextId: number;
  now: () => Date;
  sent: Array<{ pageId: string; recipient: Record<string, string>; message: Record<string, unknown>; tag: string | null }>;
  replies: Array<{ commentId: string; message: string }>;
  sendFails: boolean;
}

export const ALL_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "instagram_basic",
  "pages_manage_posts",
  "instagram_content_publish",
  "instagram_manage_insights",
  "pages_manage_engagement",
  "pages_read_user_content",
  "instagram_manage_comments",
  "pages_messaging",
  "pages_manage_metadata",
  "instagram_manage_messages",
];

export function defaultState(overrides: Partial<FakeMetaState> = {}): FakeMetaState {
  return {
    appId: "1234567890123",
    appSecret: "0123456789abcdef0123456789abcdef",
    token: `EAA${"T".repeat(60)}`,
    tokenAppId: "1234567890123",
    tokenValid: true,
    expiresAt: 0,
    scopes: [...ALL_SCOPES],
    pages: [
      { id: "111", name: "Chai Corner", tasks: ["MANAGE", "CREATE_CONTENT", "MODERATE", "MESSAGING", "ANALYZE", "ADVERTISE"], accessToken: `EAAPAGE${"1".repeat(40)}`, instagram: { id: "17841400000000001", username: "chaicorner" } },
      { id: "222", name: "Second Page", tasks: ["CREATE_CONTENT", "ANALYZE"], accessToken: `EAAPAGE${"2".repeat(40)}` },
    ],
    subscribed: new Map(),
    appSubscriptions: [],
    failInsights: false,
    calls: [],
    containers: new Map(),
    igMedia: [],
    fbPosts: [],
    containerPolls: 0,
    publishBehaviour: "ok",
    feedBehaviour: "ok",
    publishCalls: 0,
    quotaUsed: 2,
    hangMs: 1500,
    nextId: 900000,
    now: () => new Date(),
    sent: [],
    replies: [],
    sendFails: false,
    ...overrides,
  };
}

let state = defaultState();
export const fakeMeta = {
  get state() {
    return state;
  },
  reset(overrides: Partial<FakeMetaState> = {}) {
    state = defaultState(overrides);
  },
};

const G = "https://graph.facebook.com/:version";
const proof = (token: string, secret: string) => createHmac("sha256", secret).update(token).digest("hex");
const oauthError = (message: string, code = 190, status = 400) => HttpResponse.json({ error: { message, type: "OAuthException", code, fbtrace_id: "TRACE123" } }, { status });

function bearer(request: Request): string {
  return (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
}

async function params(request: Request): Promise<URLSearchParams> {
  if (request.method === "GET" || request.method === "DELETE") {
    const url = new URL(request.url);
    if (request.method === "DELETE") {
      const body = await request.text();
      if (body) return new URLSearchParams(body);
    }
    return url.searchParams;
  }
  return new URLSearchParams(await request.text());
}

/** Checks the caller token and its appsecret_proof, like an app with "Require App Secret" on. */
function checkSigned(token: string, p: URLSearchParams, expectedToken: string): Response | null {
  if (token !== expectedToken) return oauthError("Invalid OAuth access token.");
  if (p.get("appsecret_proof") !== proof(token, state.appSecret)) return oauthError("Invalid appsecret_proof provided in the API argument", 100);
  return null;
}

const pageByToken = (token: string) => state.pages.find((p) => p.accessToken === token);

export const handlers = [
  http.get(`${G}/debug_token`, async ({ request }) => {
    state.calls.push("debug_token");
    const p = await params(request);
    if (bearer(request) !== `${state.appId}|${state.appSecret}`) return oauthError("Error validating application. Invalid application ID or secret.", 101);
    if (p.get("input_token") !== state.token) return HttpResponse.json({ data: { is_valid: false, error: { message: "Invalid OAuth access token - Cannot parse access token", code: 190 } } });
    return HttpResponse.json({
      data: { app_id: state.tokenAppId, type: "SYSTEM_USER", application: "Test", is_valid: state.tokenValid, expires_at: state.expiresAt, data_access_expires_at: 0, scopes: state.scopes, user_id: "999000" },
    });
  }),
  http.get(`${G}/me`, async ({ request }) => {
    state.calls.push("me");
    const p = await params(request);
    return checkSigned(bearer(request), p, state.token) ?? HttpResponse.json({ id: "999000", name: "Panel System User" });
  }),
  http.get(`${G}/me/accounts`, async ({ request }) => {
    state.calls.push("me/accounts");
    const p = await params(request);
    return (
      checkSigned(bearer(request), p, state.token) ??
      HttpResponse.json({
        data: state.pages.map((pg) => ({
          id: pg.id,
          name: pg.name,
          access_token: pg.accessToken,
          tasks: pg.tasks,
          picture: { data: { url: `https://example.test/${pg.id}.jpg` } },
          ...(pg.instagram ? { instagram_business_account: { id: pg.instagram.id, username: pg.instagram.username, name: pg.name } } : {}),
        })),
      })
    );
  }),
  http.post(`${G}/:pageId/subscribed_apps`, async ({ request, params: rp }) => {
    const p = await params(request);
    const page = state.pages.find((x) => x.id === rp.pageId);
    if (!page) return oauthError("Unsupported post request.", 100);
    const err = checkSigned(bearer(request), p, page.accessToken);
    if (err) return err;
    state.subscribed.set(page.id, (p.get("subscribed_fields") ?? "").split(","));
    return HttpResponse.json({ success: true });
  }),
  http.delete(`${G}/:pageId/subscribed_apps`, ({ params: rp }) => {
    state.subscribed.delete(String(rp.pageId));
    return HttpResponse.json({ success: true });
  }),
  http.post(`${G}/:appId/subscriptions`, async ({ request }) => {
    const p = await params(request);
    if (bearer(request) !== `${state.appId}|${state.appSecret}`) return oauthError("Invalid app token", 190);
    state.appSubscriptions.push({ object: p.get("object") ?? "", callbackUrl: p.get("callback_url") ?? "", fields: p.get("fields") ?? "" });
    return HttpResponse.json({ success: true });
  }),
  http.get(`${G}/:igId/content_publishing_limit`, async ({ request }) => {
    const p = await params(request);
    const page = pageByToken(bearer(request));
    if (!page) return oauthError("Invalid OAuth access token.");
    return checkSigned(bearer(request), p, page.accessToken) ?? HttpResponse.json({ data: [{ quota_usage: state.quotaUsed, config: { quota_total: 100, quota_duration: 86400 } }] });
  }),
  http.get(`${G}/:igId/insights`, async ({ request }) => {
    if (state.failInsights) return HttpResponse.json({ error: { message: "(#10) Application does not have permission for this action", code: 10, fbtrace_id: "TRACE10" } }, { status: 403 });
    const page = pageByToken(bearer(request));
    if (!page) return oauthError("Invalid OAuth access token.");
    const url = new URL(request.url);
    if (url.searchParams.get("metric_type") === "total_value") {
      return HttpResponse.json({ data: (url.searchParams.get("metric") ?? "").split(",").map((name, i) => ({ name, period: "day", total_value: { value: (i + 1) * 100 } })) });
    }
    return HttpResponse.json({ data: [] });
  }),
  http.get(`${G}/:pageId/feed`, ({ request }) => (pageByToken(bearer(request)) ? HttpResponse.json({ data: [] }) : oauthError("Invalid OAuth access token."))),
  http.get(`${G}/:igId/media`, ({ request, params: rp }) => {
    if (!pageByToken(bearer(request))) return oauthError("Invalid OAuth access token.");
    return HttpResponse.json({ data: state.igMedia.filter((m) => m.igId === rp.igId).slice().reverse().map(({ igId: _ig, ...m }) => m) });
  }),
  http.post(`${G}/:igId/media`, async ({ request, params: rp }) => {
    const p = await params(request);
    const page = pageByToken(bearer(request));
    if (!page) return oauthError("Invalid OAuth access token.");
    const err = checkSigned(bearer(request), p, page.accessToken);
    if (err) return err;
    if (!p.get("image_url") && !p.get("video_url") && p.get("media_type") !== "CAROUSEL") return HttpResponse.json({ error: { message: "Missing media", code: 100 } }, { status: 400 });
    const id = String(state.nextId++);
    state.containers.set(id, { igId: String(rp.igId), status: "IN_PROGRESS", caption: p.get("caption") ?? "", pollsLeft: state.containerPolls, children: p.get("children")?.split(",") });
    state.calls.push(`container:${p.get("media_type") ?? "IMAGE"}`);
    return HttpResponse.json({ id });
  }),
  http.post(`${G}/:igId/media_publish`, async ({ request, params: rp }) => {
    const p = await params(request);
    state.publishCalls += 1;
    const c = state.containers.get(p.get("creation_id") ?? "");
    if (!c || c.status !== "FINISHED") return HttpResponse.json({ error: { message: "Media ID is not available", code: 9007, error_subcode: 2207027 } }, { status: 400 });
    if (state.publishBehaviour === "permission-error") return HttpResponse.json({ error: { message: "(#10) Not allowed", code: 10, fbtrace_id: "TRACEP" } }, { status: 403 });
    if (state.publishBehaviour === "timeout-before-create") {
      state.publishBehaviour = "ok";
      await delay(state.hangMs);
      return HttpResponse.json({ error: { message: "late" } }, { status: 500 });
    }
    const id = String(state.nextId++);
    c.status = "PUBLISHED";
    state.igMedia.push({ id, igId: String(rp.igId), caption: c.caption, timestamp: state.now().toISOString(), permalink: `https://www.instagram.com/p/${id}/` });
    if (state.publishBehaviour === "timeout-after-create") {
      state.publishBehaviour = "ok";
      await delay(state.hangMs);
    }
    return HttpResponse.json({ id });
  }),
  http.post(`${G}/:pageId/messages`, async ({ request, params: rp }) => {
    const p = await params(request);
    const page = state.pages.find((x) => x.id === rp.pageId);
    if (!page) return oauthError("Unsupported post request.", 100);
    const err = checkSigned(bearer(request), p, page.accessToken);
    if (err) return err;
    if (state.sendFails) return HttpResponse.json({ error: { message: "(#10) This message is sent outside of allowed window.", code: 10, error_subcode: 2018278, fbtrace_id: "TRACEM" } }, { status: 400 });
    state.sent.push({ pageId: page.id, recipient: JSON.parse(p.get("recipient") ?? "{}"), message: JSON.parse(p.get("message") ?? "{}"), tag: p.get("tag") });
    return HttpResponse.json({ recipient_id: "r", message_id: `m_${state.nextId++}` });
  }),
  http.post(`${G}/:commentId/comments`, async ({ request, params: rp }) => {
    const p = await params(request);
    state.replies.push({ commentId: String(rp.commentId), message: p.get("message") ?? "" });
    return HttpResponse.json({ id: `c_${state.nextId++}` });
  }),
  http.post(`${G}/:commentId/replies`, async ({ request, params: rp }) => {
    const p = await params(request);
    state.replies.push({ commentId: String(rp.commentId), message: p.get("message") ?? "" });
    return HttpResponse.json({ id: `c_${state.nextId++}` });
  }),
  http.post(`${G}/:pageId/feed`, async ({ request, params: rp }) => {
    const p = await params(request);
    const page = state.pages.find((x) => x.id === rp.pageId);
    if (!page) return oauthError("Unsupported post request.", 100);
    const err = checkSigned(bearer(request), p, page.accessToken);
    if (err) return err;
    const id = `${page.id}_${state.nextId++}`;
    state.fbPosts.push({ id, pageId: page.id, message: p.get("message") ?? "", created_time: state.now().toISOString(), permalink_url: `https://www.facebook.com/${id}` });
    state.calls.push("fb:feed");
    if (state.feedBehaviour === "timeout-after-create") {
      state.feedBehaviour = "ok";
      await delay(state.hangMs);
    }
    return HttpResponse.json({ id });
  }),
  http.post(`${G}/:pageId/photos`, async ({ request, params: rp }) => {
    const p = await params(request);
    const page = state.pages.find((x) => x.id === rp.pageId);
    if (!page) return oauthError("Unsupported post request.", 100);
    const id = String(state.nextId++);
    const postId = `${page.id}_${id}`;
    if (p.get("published") !== "false") state.fbPosts.push({ id: postId, pageId: page.id, message: p.get("caption") ?? "", created_time: state.now().toISOString(), permalink_url: `https://www.facebook.com/${postId}` });
    return HttpResponse.json({ id, post_id: postId });
  }),
  http.get(`${G}/:pageId/published_posts`, ({ params: rp }) =>
    HttpResponse.json({ data: state.fbPosts.filter((x) => x.pageId === rp.pageId).slice().reverse().map(({ pageId: _p, ...x }) => x) }),
  ),
  http.get(`${G}/:objectId`, ({ request, params: rp }) => {
    const id = String(rp.objectId);
    const fields = new URL(request.url).searchParams.get("fields") ?? "";
    const c = state.containers.get(id);
    if (c && fields.includes("status_code")) {
      if (c.status === "IN_PROGRESS") {
        if (c.pollsLeft <= 0) c.status = "FINISHED";
        else c.pollsLeft -= 1;
      }
      return HttpResponse.json({ status_code: c.status, id });
    }
    const m = state.igMedia.find((x) => x.id === id);
    if (m) return HttpResponse.json({ id, permalink: m.permalink });
    const f = state.fbPosts.find((x) => x.id === id);
    if (f) return HttpResponse.json({ id, permalink_url: f.permalink_url });
    return HttpResponse.json({ error: { message: "Unsupported get request", code: 100, error_subcode: 33 } }, { status: 400 });
  }),
];

export const metaServer = setupServer(...handlers);
