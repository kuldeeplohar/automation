import { type MetaGraphClient } from "./graph-client";

/**
 * Low-level publishing calls. Each method is one Graph API request; the
 * publish service decides order, polling, retries and duplicate checks.
 */

export type ContainerStatus = "IN_PROGRESS" | "FINISHED" | "PUBLISHED" | "ERROR" | "EXPIRED";

export interface RecentItem {
  id: string;
  text: string | null;
  createdAt: Date | null;
  permalink: string | null;
}

const gid = (id: string) => {
  if (!/^\d{1,40}(_\d{1,40})?$/.test(id)) throw new Error("Invalid Graph object id");
  return encodeURIComponent(id);
};

export class InstagramPublisher {
  constructor(private readonly client: MetaGraphClient, private readonly pageToken: string) {}

  private async create(igUserId: string, params: Record<string, string | boolean | undefined>): Promise<string> {
    const res = await this.client.post<{ id: string }>(`/${gid(igUserId)}/media`, params, this.pageToken);
    return res.id;
  }

  createImage(igUserId: string, p: { imageUrl: string; caption: string; altText?: string | null }) {
    return this.create(igUserId, { image_url: p.imageUrl, caption: p.caption, alt_text: p.altText ?? undefined });
  }

  createCarouselItem(igUserId: string, p: { url: string; kind: "image" | "video"; altText?: string | null }) {
    return p.kind === "image"
      ? this.create(igUserId, { is_carousel_item: true, image_url: p.url, alt_text: p.altText ?? undefined })
      : this.create(igUserId, { is_carousel_item: true, media_type: "VIDEO", video_url: p.url });
  }

  /** Caption goes on the parent only. */
  createCarousel(igUserId: string, children: string[], caption: string) {
    return this.create(igUserId, { media_type: "CAROUSEL", children: children.join(","), caption });
  }

  createReel(igUserId: string, p: { videoUrl: string; caption: string }) {
    return this.create(igUserId, { media_type: "REELS", video_url: p.videoUrl, caption: p.caption });
  }

  createStory(igUserId: string, p: { url: string; kind: "image" | "video" }) {
    return this.create(igUserId, p.kind === "image" ? { media_type: "STORIES", image_url: p.url } : { media_type: "STORIES", video_url: p.url });
  }

  async containerStatus(containerId: string): Promise<{ status: ContainerStatus; detail: string | null }> {
    const res = await this.client.get<{ status_code?: ContainerStatus; status?: string }>(`/${gid(containerId)}`, { fields: "status_code,status" }, this.pageToken);
    return { status: res.status_code ?? "IN_PROGRESS", detail: res.status ?? null };
  }

  async publish(igUserId: string, containerId: string): Promise<string> {
    const res = await this.client.post<{ id: string }>(`/${gid(igUserId)}/media_publish`, { creation_id: containerId }, this.pageToken);
    return res.id;
  }

  async permalink(mediaId: string): Promise<string | null> {
    const res = await this.client.get<{ permalink?: string }>(`/${gid(mediaId)}`, { fields: "permalink" }, this.pageToken);
    return res.permalink ?? null;
  }

  async recentMedia(igUserId: string, limit = 10): Promise<RecentItem[]> {
    const res = await this.client.get<{ data?: Array<{ id: string; caption?: string; timestamp?: string; permalink?: string }> }>(
      `/${gid(igUserId)}/media`,
      { fields: "id,caption,timestamp,permalink", limit },
      this.pageToken,
    );
    return (res.data ?? []).map((m) => ({ id: m.id, text: m.caption ?? null, createdAt: m.timestamp ? new Date(m.timestamp) : null, permalink: m.permalink ?? null }));
  }

  async publishingLimit(igUserId: string): Promise<{ used: number; total: number }> {
    const res = await this.client.get<{ data?: Array<{ quota_usage?: number; config?: { quota_total?: number } }> }>(
      `/${gid(igUserId)}/content_publishing_limit`,
      { fields: "quota_usage,config" },
      this.pageToken,
    );
    const row = res.data?.[0];
    return { used: row?.quota_usage ?? 0, total: row?.config?.quota_total ?? 50 };
  }
}

export class FacebookPublisher {
  constructor(private readonly client: MetaGraphClient, private readonly pageToken: string) {}

  async feed(pageId: string, p: { message: string; link?: string | null }): Promise<string> {
    const res = await this.client.post<{ id: string }>(`/${gid(pageId)}/feed`, { message: p.message || undefined, link: p.link ?? undefined }, this.pageToken);
    return res.id;
  }

  async photo(pageId: string, p: { url: string; caption: string }): Promise<string> {
    const res = await this.client.post<{ id: string; post_id?: string }>(`/${gid(pageId)}/photos`, { url: p.url, caption: p.caption || undefined, published: true }, this.pageToken);
    return res.post_id ?? res.id;
  }

  /** Photos uploaded unpublished, to be attached to one feed post. */
  async unpublishedPhoto(pageId: string, url: string): Promise<string> {
    const res = await this.client.post<{ id: string }>(`/${gid(pageId)}/photos`, { url, published: false }, this.pageToken);
    return res.id;
  }

  async multiPhotoPost(pageId: string, message: string, photoIds: string[]): Promise<string> {
    const params: Record<string, string> = { message };
    photoIds.forEach((id, i) => (params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id })));
    const res = await this.client.post<{ id: string }>(`/${gid(pageId)}/feed`, params, this.pageToken);
    return res.id;
  }

  async video(pageId: string, p: { fileUrl: string; description: string }): Promise<string> {
    const res = await this.client.post<{ id: string }>(`/${gid(pageId)}/videos`, { file_url: p.fileUrl, description: p.description || undefined }, this.pageToken);
    return res.id;
  }

  async reelStart(pageId: string): Promise<string> {
    const res = await this.client.post<{ video_id: string }>(`/${gid(pageId)}/video_reels`, { upload_phase: "start" }, this.pageToken);
    return res.video_id;
  }

  async reelUpload(videoId: string, fileUrl: string): Promise<void> {
    await this.client.ruploadFromUrl(videoId, fileUrl, this.pageToken);
  }

  async reelFinish(pageId: string, videoId: string, description: string): Promise<{ postId: string | null }> {
    const res = await this.client.post<{ success?: boolean; post_id?: string }>(
      `/${gid(pageId)}/video_reels`,
      { upload_phase: "finish", video_id: videoId, video_state: "PUBLISHED", description: description || undefined },
      this.pageToken,
    );
    return { postId: res.post_id ?? null };
  }

  async videoStatus(videoId: string): Promise<{ videoStatus: string | null; publishStatus: string | null }> {
    const res = await this.client.get<{ status?: { video_status?: string; publishing_phase?: { status?: string } } }>(`/${gid(videoId)}`, { fields: "status" }, this.pageToken);
    return { videoStatus: res.status?.video_status ?? null, publishStatus: res.status?.publishing_phase?.status ?? null };
  }

  async permalink(objectId: string): Promise<string | null> {
    const res = await this.client.get<{ permalink_url?: string }>(`/${gid(objectId)}`, { fields: "permalink_url" }, this.pageToken);
    if (!res.permalink_url) return null;
    return res.permalink_url.startsWith("http") ? res.permalink_url : `https://www.facebook.com${res.permalink_url}`;
  }

  async recentPosts(pageId: string, limit = 10): Promise<RecentItem[]> {
    const res = await this.client.get<{ data?: Array<{ id: string; message?: string; created_time?: string; permalink_url?: string }> }>(
      `/${gid(pageId)}/published_posts`,
      { fields: "id,message,created_time,permalink_url", limit },
      this.pageToken,
    );
    return (res.data ?? []).map((p) => ({ id: p.id, text: p.message ?? null, createdAt: p.created_time ? new Date(p.created_time) : null, permalink: p.permalink_url ?? null }));
  }

  async recentReels(pageId: string, limit = 10): Promise<RecentItem[]> {
    const res = await this.client.get<{ data?: Array<{ id: string; description?: string; created_time?: string }> }>(
      `/${gid(pageId)}/video_reels`,
      { fields: "id,description,created_time", limit },
      this.pageToken,
    );
    return (res.data ?? []).map((p) => ({ id: p.id, text: p.description ?? null, createdAt: p.created_time ? new Date(p.created_time) : null, permalink: null }));
  }
}

/** Finds a post that matches the text and was created at or after `since` (duplicate check after a timeout). */
export function findMatching(items: RecentItem[], text: string, since: Date): RecentItem | null {
  const norm = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
  const want = norm(text);
  const cutoff = since.getTime() - 60_000; // allow for clock differences
  return items.find((i) => norm(i.text) === want && (!i.createdAt || i.createdAt.getTime() >= cutoff)) ?? null;
}
