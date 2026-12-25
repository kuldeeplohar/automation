import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PlanModel } from "@/modules/plans/repositories/plan.model";
import { actorFor } from "../support/actors";
import { clearDb, connectTestDb, disconnectTestDb, seedPlans } from "../support/db";
import { buildTestServices, createVerifiedUser, type TestServices } from "../support/services";

let s: TestServices;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  await clearDb();
  await seedPlans();
  s = buildTestServices();
});

async function png(width = 1200, height = 1500): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: "#cc3300" } })
    .png()
    .withMetadata({ exif: { IFD0: { Artist: "Secret Photographer", Copyright: "GPS 28.6,77.2" } } })
    .toBuffer();
}

async function upload(actor: ReturnType<typeof actorFor>, body: Buffer, contentType: string, name = "photo.png", declared = body.length) {
  const req = await s.media.requestUpload(actor, { fileName: name, contentType, bytes: declared });
  const key = req.upload.url.replace("https://media.example.test/upload/", "");
  s.storage.simulateUpload(key, body, contentType);
  return s.media.completeUpload(actor, req.assetId);
}

describe("media uploads", () => {
  it("converts PNG to sRGB JPEG, strips EXIF and makes a thumbnail", async () => {
    const u = await createVerifiedUser(s);
    const asset = await upload(actorFor(u), await png(2000, 2500), "image/png");
    expect(asset).toMatchObject({ status: "READY", mime: "image/jpeg", width: 1440, height: 1800, colorSpace: "srgb", convertedFrom: "image/png" });
    const stored = s.storage.objects.get(asset.key)!.body;
    const meta = await sharp(stored).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.space).toBe("srgb");
    expect(meta.exif).toBeUndefined();
    expect(stored.toString("latin1")).not.toContain("Secret Photographer");
    expect(asset.thumbUrl).toBeTruthy();
    // The original upload is removed; only processed files remain.
    expect([...s.storage.objects.keys()].every((k) => k.endsWith(".jpg"))).toBe(true);
  });

  it("uses unguessable keys", async () => {
    const u = await createVerifiedUser(s);
    const asset = await upload(actorFor(u), await png(), "image/png");
    expect(asset.key).toMatch(new RegExp(`^m/${u.workspace.id}/[A-Za-z0-9_-]{32}/[0-9a-f-]{36}\\.jpg$`));
  });

  it("rejects SVG, files whose contents do not match, and corrupt images", async () => {
    const u = await createVerifiedUser(s);
    const actor = actorFor(u);
    await expect(s.media.requestUpload(actor, { fileName: "x.svg", contentType: "image/svg+xml", bytes: 10 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await expect(upload(actor, svg, "image/png", "fake.png")).rejects.toMatchObject({ code: "VALIDATION_FAILED", publicMessage: "SVG files are not allowed." });
    await expect(upload(actor, Buffer.from("just some text pretending to be an image"), "image/jpeg", "fake.jpg")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const broken = Buffer.concat([(await png()).subarray(0, 200)]);
    await expect(upload(actor, broken, "image/png", "broken.png")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const mp4Named = await png();
    await expect(upload(actor, mp4Named, "video/mp4", "clip.mp4")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect((await s.media.list(actor, {}, {})).items).toHaveLength(0);
  });

  it("refuses an upload whose size differs from what was declared", async () => {
    const u = await createVerifiedUser(s);
    const body = await png();
    await expect(upload(actorFor(u), body, "image/png", "p.png", body.length + 10)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("crops into a new copy and keeps the original", async () => {
    const u = await createVerifiedUser(s);
    const actor = actorFor(u);
    const original = await upload(actor, await png(1440, 1000), "image/png");
    const cropped = await s.media.crop(actor, { assetId: original.id, left: 220, top: 0, width: 1000, height: 1000 });
    expect(cropped).toMatchObject({ width: 1000, height: 1000, parentId: original.id, source: "CROP" });
    expect(await s.repos.mediaAssets.findById(u.workspace.id, original.id)).toMatchObject({ width: 1440, height: 1000 });
    await expect(s.media.crop(actor, { assetId: original.id, left: 900, top: 0, width: 1000, height: 1000 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("enforces the plan's storage limit", async () => {
    await PlanModel.updateOne({ slug: "free" }, { $set: { "limits.storageBytes": 1000 } });
    const u = await createVerifiedUser(s);
    await expect(s.media.requestUpload(actorFor(u), { fileName: "big.png", contentType: "image/png", bytes: 5000 })).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
  });

  it("keeps each workspace's media private", async () => {
    const a = await createVerifiedUser(s);
    const b = await createVerifiedUser(s);
    const asset = await upload(actorFor(a), await png(), "image/png");
    await expect(s.media.get(actorFor(b), asset.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(s.media.delete(actorFor(b), asset.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(s.media.crop(actorFor(b), { assetId: asset.id, left: 0, top: 0, width: 10, height: 10 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await s.media.list(actorFor(b), {}, {})).items).toHaveLength(0);
    await expect(s.media.completeUpload(actorFor(b), asset.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
