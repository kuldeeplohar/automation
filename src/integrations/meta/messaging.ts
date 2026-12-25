import { type MetaGraphClient } from "./graph-client";

/**
 * Sending calls for Messenger and Instagram messaging (Facebook Login setup:
 * both go through the Page's /messages endpoint) and comment replies.
 */
export class MessagingClient {
  constructor(private readonly client: MetaGraphClient, private readonly pageToken: string) {}

  private id(v: string) {
    if (!/^[\w.-]{1,80}$/.test(v)) throw new Error("Invalid id");
    return encodeURIComponent(v);
  }

  async sendText(pageId: string, recipientId: string, text: string, opts: { humanAgent?: boolean } = {}): Promise<string> {
    const res = await this.client.post<{ message_id?: string }>(
      `/${this.id(pageId)}/messages`,
      {
        recipient: JSON.stringify({ id: recipientId }),
        messaging_type: opts.humanAgent ? "MESSAGE_TAG" : "RESPONSE",
        tag: opts.humanAgent ? "HUMAN_AGENT" : undefined,
        message: JSON.stringify({ text }),
      },
      this.pageToken,
    );
    return res.message_id ?? "";
  }

  async sendImage(pageId: string, recipientId: string, imageUrl: string): Promise<string> {
    const res = await this.client.post<{ message_id?: string }>(
      `/${this.id(pageId)}/messages`,
      { recipient: JSON.stringify({ id: recipientId }), messaging_type: "RESPONSE", message: JSON.stringify({ attachment: { type: "image", payload: { url: imageUrl, is_reusable: false } } }) },
      this.pageToken,
    );
    return res.message_id ?? "";
  }

  /** One private message in reply to a comment (Messenger and Instagram). */
  async privateReply(pageId: string, commentId: string, text: string): Promise<string> {
    const res = await this.client.post<{ message_id?: string }>(
      `/${this.id(pageId)}/messages`,
      { recipient: JSON.stringify({ comment_id: commentId }), message: JSON.stringify({ text }) },
      this.pageToken,
    );
    return res.message_id ?? "";
  }

  /** Public reply under a comment. */
  async publicReply(platform: "FACEBOOK" | "INSTAGRAM", commentId: string, text: string): Promise<string> {
    const path = platform === "FACEBOOK" ? `/${this.id(commentId)}/comments` : `/${this.id(commentId)}/replies`;
    const res = await this.client.post<{ id?: string }>(path, { message: text }, this.pageToken);
    return res.id ?? "";
  }

  async listComments(platform: "FACEBOOK" | "INSTAGRAM", objectId: string, limit = 25): Promise<Array<{ id: string; text: string; from: string | null; createdAt: string | null }>> {
    const res = await this.client.get<{ data?: Array<{ id: string; message?: string; text?: string; from?: { name?: string; username?: string }; username?: string; created_time?: string; timestamp?: string }> }>(
      `/${this.id(objectId)}/comments`,
      { fields: platform === "FACEBOOK" ? "id,message,from,created_time" : "id,text,username,timestamp", limit },
      this.pageToken,
    );
    return (res.data ?? []).map((c) => ({ id: c.id, text: c.message ?? c.text ?? "", from: c.from?.name ?? c.username ?? null, createdAt: c.created_time ?? c.timestamp ?? null }));
  }
}
