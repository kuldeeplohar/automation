import { createHmac, timingSafeEqual } from "node:crypto";

/** Verifies X-Hub-Signature-256 ("sha256=<hex>") over the raw body with the app secret, in constant time. */
export function verifySignature(rawBody: Buffer, header: string | null, appSecret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const given = header.slice(7);
  if (!/^[a-f0-9]{64}$/i.test(given)) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  return timingSafeEqual(Buffer.from(given, "hex"), expected);
}

export type InboundKind = "message" | "comment";

/** One normalised event from Messenger, Instagram messaging or comments. */
export interface InboundEvent {
  kind: InboundKind;
  platform: "FACEBOOK" | "INSTAGRAM";
  /** Page id or Instagram account id the event is for. */
  accountExternalId: string;
  senderId: string;
  senderName: string | null;
  text: string;
  /** Message id (mid) or comment id: the dedupe key. */
  externalId: string;
  timestamp: Date;
  isEcho: boolean;
  /** Comments: the post/media commented on, and the parent comment for replies. */
  postId: string | null;
  parentId: string | null;
  hasAttachment: boolean;
}

type Json = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null);
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function ts(v: unknown): Date {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return new Date();
  return new Date(n < 1e12 ? n * 1000 : n);
}

/**
 * Parses a webhook delivery (which may batch many entries). Unknown shapes
 * are skipped, never thrown: Meta retries failed deliveries for 36 hours.
 */
export function parseWebhook(payload: unknown): InboundEvent[] {
  const body = obj(payload);
  const object = str(body.object);
  const platform = object === "instagram" ? "INSTAGRAM" : object === "page" ? "FACEBOOK" : null;
  if (!platform) return [];
  const out: InboundEvent[] = [];

  for (const entryRaw of arr(body.entry)) {
    const entry = obj(entryRaw);
    const entryId = str(entry.id);
    if (!entryId) continue;

    for (const evRaw of arr(entry.messaging)) {
      const ev = obj(evRaw);
      const message = obj(ev.message);
      const mid = str(message.mid);
      const sender = str(obj(ev.sender).id);
      if (!mid || !sender) continue; // reads, deliveries, reactions: not handled
      const isEcho = message.is_echo === true || sender === entryId;
      out.push({
        kind: "message",
        platform,
        accountExternalId: entryId,
        senderId: sender,
        senderName: null,
        text: str(message.text) ?? str(obj(ev.postback).title) ?? "",
        externalId: mid,
        timestamp: ts(ev.timestamp),
        isEcho,
        postId: null,
        parentId: null,
        hasAttachment: arr(message.attachments).length > 0,
      });
    }

    for (const chRaw of arr(entry.changes)) {
      const ch = obj(chRaw);
      const field = str(ch.field);
      const value = obj(ch.value);
      if (platform === "FACEBOOK" && field === "feed" && value.item === "comment" && value.verb === "add") {
        const from = obj(value.from);
        const id = str(value.comment_id);
        const fromId = str(from.id);
        if (!id || !fromId) continue;
        out.push({
          kind: "comment",
          platform,
          accountExternalId: entryId,
          senderId: fromId,
          senderName: str(from.name),
          text: str(value.message) ?? "",
          externalId: id,
          timestamp: ts(value.created_time),
          isEcho: fromId === entryId,
          postId: str(value.post_id),
          parentId: str(value.parent_id) !== str(value.post_id) ? str(value.parent_id) : null,
          hasAttachment: !!value.photo || !!value.video,
        });
      }
      if (platform === "INSTAGRAM" && (field === "comments" || field === "live_comments")) {
        const from = obj(value.from);
        const id = str(value.id);
        const fromId = str(from.id);
        if (!id || !fromId) continue;
        out.push({
          kind: "comment",
          platform,
          accountExternalId: entryId,
          senderId: fromId,
          senderName: str(from.username),
          text: str(value.text) ?? "",
          externalId: id,
          timestamp: ts(entry.time),
          isEcho: fromId === entryId,
          postId: str(obj(value.media).id),
          parentId: str(value.parent_id),
          hasAttachment: false,
        });
      }
    }
  }
  return out;
}
