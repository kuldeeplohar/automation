import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import { clampLimit, decodeCursor, toPage, type Page, type PageRequest } from "@/shared/pagination";
import type { PostFormat } from "@/modules/media/domain/media-rules";
import type { Post, PostSource, PostStatus, PostTarget, TargetStatus } from "../domain/post";
import { PostModel, PostTargetModel, type PostDoc, type PostTargetDoc } from "./post.model";
import type { PostInput, PostRepository, PostTargetRepository, TargetInput, TargetPublishPatch } from "./post.repository";

function toPost(d: PostDoc): Post {
  return {
    id: d._id.toHexString(),
    workspaceId: d.workspaceId.toHexString(),
    content: d.content,
    link: d.link ?? null,
    mediaIds: (d.mediaIds ?? []).map((m) => m.toHexString()),
    altText: d.altText ?? null,
    scheduledAt: d.scheduledAt ?? null,
    timezone: d.timezone,
    status: d.status,
    source: d.source,
    createdBy: d.createdBy.toHexString(),
    approvedBy: d.approvedBy ? d.approvedBy.toHexString() : null,
    approvedAt: d.approvedAt ?? null,
    version: d.version ?? 0,
    usagePeriod: d.usagePeriod ?? null,
    publishedAt: d.publishedAt ?? null,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

function toTarget(d: PostTargetDoc): PostTarget {
  return {
    id: d._id.toHexString(),
    postId: d.postId.toHexString(),
    workspaceId: d.workspaceId.toHexString(),
    socialAccountId: d.socialAccountId.toHexString(),
    platform: d.platform,
    format: d.format,
    captionOverride: d.captionOverride ?? null,
    status: d.status,
    scheduledAt: d.scheduledAt ?? null,
    containerId: d.containerId ?? null,
    childContainerIds: d.childContainerIds ?? [],
    externalPostId: d.externalPostId ?? null,
    permalink: d.permalink ?? null,
    attempts: d.attempts ?? 0,
    lastError: d.lastError ? { ...d.lastError, at: new Date(d.lastError.at) } : null,
    publishAttemptStartedAt: d.publishAttemptStartedAt ?? null,
    publishedAt: d.publishedAt ?? null,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

function scope(workspaceId: string, id: string) {
  const ws = toObjectId(workspaceId);
  const oid = toObjectId(id);
  return ws && oid ? { _id: oid, workspaceId: ws } : null;
}

const mediaOids = (ids: string[]) => ids.map((m) => mustObjectId(m));

export class MongoPostRepository implements PostRepository {
  async create(workspaceId: string, createdBy: string, source: PostSource, input: PostInput, opts?: TxOptions): Promise<Post> {
    const [doc] = await PostModel.create(
      [{ ...input, mediaIds: mediaOids(input.mediaIds), workspaceId: mustObjectId(workspaceId), createdBy: mustObjectId(createdBy), source, status: "DRAFT" }],
      sessionOpts(opts),
    );
    return toPost(doc!.toObject());
  }

  async findById(workspaceId: string, postId: string, opts?: TxOptions): Promise<Post | null> {
    const filter = scope(workspaceId, postId);
    if (!filter) return null;
    const d = await PostModel.findOne(filter, null, sessionOpts(opts)).lean<PostDoc>();
    return d ? toPost(d) : null;
  }

  async update(workspaceId: string, postId: string, input: PostInput, opts?: TxOptions): Promise<Post | null> {
    const filter = scope(workspaceId, postId);
    if (!filter) return null;
    const d = await PostModel.findOneAndUpdate(filter, { $set: { ...input, mediaIds: mediaOids(input.mediaIds) } }, { ...sessionOpts(opts), returnDocument: "after" }).lean<PostDoc>();
    return d ? toPost(d) : null;
  }

  async transition(
    workspaceId: string,
    postId: string,
    from: readonly PostStatus[],
    to: PostStatus,
    patch: Partial<Pick<Post, "scheduledAt" | "approvedBy" | "approvedAt" | "usagePeriod" | "publishedAt">> & { bumpVersion?: boolean } = {},
    opts?: TxOptions,
  ): Promise<Post | null> {
    const filter = scope(workspaceId, postId);
    if (!filter) return null;
    const { bumpVersion, approvedBy, ...rest } = patch;
    const set: Record<string, unknown> = { status: to, ...rest };
    if (approvedBy !== undefined) set.approvedBy = toObjectId(approvedBy);
    const update: Record<string, unknown> = { $set: set };
    if (bumpVersion) update.$inc = { version: 1 };
    const d = await PostModel.findOneAndUpdate({ ...filter, status: { $in: [...from] } }, update, { ...sessionOpts(opts), returnDocument: "after" }).lean<PostDoc>();
    return d ? toPost(d) : null;
  }

  async setStatus(workspaceId: string, postId: string, status: PostStatus, patch: Partial<Pick<Post, "publishedAt">> = {}, opts?: TxOptions): Promise<void> {
    const filter = scope(workspaceId, postId);
    if (!filter) return;
    await PostModel.updateOne(filter, { $set: { status, ...patch } }, sessionOpts(opts));
  }

  async listRange(workspaceId: string, from: Date, to: Date): Promise<Post[]> {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    const docs = await PostModel.find({
      workspaceId: ws,
      $or: [{ scheduledAt: { $gte: from, $lt: to } }, { scheduledAt: null, publishedAt: { $gte: from, $lt: to } }],
    })
      .sort({ scheduledAt: 1 })
      .limit(1000)
      .lean<PostDoc[]>();
    return docs.map(toPost);
  }

  async list(workspaceId: string, filter: { status?: PostStatus[] }, page: PageRequest): Promise<Page<Post>> {
    const ws = toObjectId(workspaceId);
    if (!ws) return { items: [], nextCursor: null };
    const limit = clampLimit(page.limit);
    const query: Record<string, unknown> = { workspaceId: ws };
    if (filter.status?.length) query.status = { $in: filter.status };
    const c = decodeCursor(page.cursor);
    if (c && typeof c.v === "string") {
      const at = new Date(c.v);
      query.$or = [{ updatedAt: { $lt: at } }, { updatedAt: at, _id: { $lt: toObjectId(c.id) } }];
    }
    const rows = await PostModel.find(query).sort({ updatedAt: -1, _id: -1 }).limit(limit + 1).lean<PostDoc[]>();
    return toPage(rows.map(toPost), limit, (p) => ({ v: p.updatedAt.toISOString(), id: p.id }));
  }

  async delete(workspaceId: string, postId: string, opts?: TxOptions): Promise<boolean> {
    const filter = scope(workspaceId, postId);
    if (!filter) return false;
    await PostTargetModel.deleteMany({ workspaceId: filter.workspaceId, postId: filter._id }, sessionOpts(opts));
    return (await PostModel.deleteOne(filter, sessionOpts(opts))).deletedCount === 1;
  }

  async isMediaInUse(workspaceId: string, mediaId: string): Promise<boolean> {
    const ws = toObjectId(workspaceId);
    const m = toObjectId(mediaId);
    if (!ws || !m) return false;
    return (await PostModel.exists({ workspaceId: ws, mediaIds: m, status: { $in: ["DRAFT", "PENDING_APPROVAL", "SCHEDULED", "PUBLISHING"] } })) !== null;
  }

  countScheduledBySource(workspaceId: string, source: PostSource, from: Date, to: Date): Promise<number> {
    const ws = toObjectId(workspaceId);
    if (!ws) return Promise.resolve(0);
    return PostModel.countDocuments({ workspaceId: ws, source, status: { $in: ["SCHEDULED", "PUBLISHING", "PUBLISHED", "PARTIAL"] }, scheduledAt: { $gte: from, $lt: to } });
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await PostTargetModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
    await PostModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }

  async exportForWorkspace(workspaceId: string, max: number): Promise<Post[]> {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    return (await PostModel.find({ workspaceId: ws }).sort({ createdAt: -1 }).limit(max).lean<PostDoc[]>()).map(toPost);
  }
}

export class MongoPostTargetRepository implements PostTargetRepository {
  async replaceForPost(workspaceId: string, postId: string, targets: TargetInput[], opts?: TxOptions): Promise<PostTarget[]> {
    const ws = mustObjectId(workspaceId);
    const post = mustObjectId(postId);
    await PostTargetModel.deleteMany({ workspaceId: ws, postId: post }, sessionOpts(opts));
    if (!targets.length) return [];
    const docs = await PostTargetModel.create(
      targets.map((t) => ({ ...t, workspaceId: ws, postId: post, socialAccountId: mustObjectId(t.socialAccountId), status: "DRAFT" })),
      { ...sessionOpts(opts), ordered: true },
    );
    return docs.map((d) => toTarget(d.toObject()));
  }

  async listForPost(workspaceId: string, postId: string, opts?: TxOptions): Promise<PostTarget[]> {
    const ws = toObjectId(workspaceId);
    const post = toObjectId(postId);
    if (!ws || !post) return [];
    const docs = await PostTargetModel.find({ workspaceId: ws, postId: post }, null, sessionOpts(opts)).sort({ createdAt: 1 }).lean<PostTargetDoc[]>();
    return docs.map(toTarget);
  }

  async listForPosts(workspaceId: string, postIds: string[]): Promise<PostTarget[]> {
    const ws = toObjectId(workspaceId);
    const ids = postIds.map(toObjectId).filter((x): x is NonNullable<typeof x> => !!x);
    if (!ws || !ids.length) return [];
    return (await PostTargetModel.find({ workspaceId: ws, postId: { $in: ids } }).lean<PostTargetDoc[]>()).map(toTarget);
  }

  async findById(workspaceId: string, targetId: string): Promise<PostTarget | null> {
    const filter = scope(workspaceId, targetId);
    if (!filter) return null;
    const d = await PostTargetModel.findOne(filter).lean<PostTargetDoc>();
    return d ? toTarget(d) : null;
  }

  async setStatusForPost(workspaceId: string, postId: string, from: readonly TargetStatus[], to: TargetStatus, scheduledAt?: Date | null, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    const post = toObjectId(postId);
    if (!ws || !post) return;
    const set: Record<string, unknown> = { status: to };
    if (scheduledAt !== undefined) set.scheduledAt = scheduledAt;
    if (to === "SCHEDULED") Object.assign(set, { attempts: 0, lastError: null });
    await PostTargetModel.updateMany({ workspaceId: ws, postId: post, status: { $in: [...from] } }, { $set: set }, sessionOpts(opts));
  }

  async claimForPublish(workspaceId: string, targetId: string, from: readonly TargetStatus[], at: Date): Promise<PostTarget | null> {
    const filter = scope(workspaceId, targetId);
    if (!filter) return null;
    const d = await PostTargetModel.findOneAndUpdate(
      { ...filter, status: { $in: [...from] }, externalPostId: null },
      // Keep the time of the first attempt: duplicate detection looks for posts created after it.
      [{ $set: { status: "PUBLISHING", attempts: { $add: [{ $ifNull: ["$attempts", 0] }, 1] }, publishAttemptStartedAt: { $ifNull: ["$publishAttemptStartedAt", at] } } }],
      { returnDocument: "after", updatePipeline: true },
    ).lean<PostTargetDoc>();
    return d ? toTarget(d) : null;
  }

  async patch(workspaceId: string, targetId: string, patch: TargetPublishPatch): Promise<PostTarget | null> {
    const filter = scope(workspaceId, targetId);
    if (!filter) return null;
    const d = await PostTargetModel.findOneAndUpdate(filter, { $set: patch }, { returnDocument: "after" }).lean<PostTargetDoc>();
    return d ? toTarget(d) : null;
  }

  countPublishedSince(workspaceId: string, socialAccountId: string, format: PostFormat, since: Date): Promise<number> {
    const ws = toObjectId(workspaceId);
    const acc = toObjectId(socialAccountId);
    if (!ws || !acc) return Promise.resolve(0);
    return PostTargetModel.countDocuments({ workspaceId: ws, socialAccountId: acc, format, status: "PUBLISHED", publishedAt: { $gte: since } });
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await PostTargetModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}
