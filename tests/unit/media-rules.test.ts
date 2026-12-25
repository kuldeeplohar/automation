import { describe, expect, it } from "vitest";
import {
  captionStats,
  MEDIA_RULES,
  trimHashtags,
  validateAltText,
  validateFacebookReel,
  validateInstagramCaption,
  validateInstagramImage,
  validateInstagramReel,
  validateInstagramStory,
  validateTarget,
  type MediaMeta,
} from "@/modules/media/domain/media-rules";
import { parseFfprobe } from "@/integrations/media/processor";

const MB = 1024 * 1024;
const codes = (issues: Array<{ code: string; severity: string }>) => issues.filter((i) => i.severity === "error").map((i) => i.code);
const img = (o: Partial<MediaMeta> = {}): MediaMeta => ({ kind: "image", mime: "image/jpeg", bytes: MB, width: 1080, height: 1080, colorSpace: "srgb", ...o });
const vid = (o: Partial<MediaMeta> = {}): MediaMeta => ({ kind: "video", mime: "video/mp4", bytes: 10 * MB, width: 1080, height: 1920, durationSec: 30, fps: 30, videoCodec: "h264", audioCodec: "aac", ...o });

describe("Instagram caption limits", () => {
  it.each([
    [2199, false],
    [2200, false],
    [2201, true],
  ])("%i characters -> error %s", (n, bad) => {
    expect(codes(validateInstagramCaption("a".repeat(n))).includes("IG_CAPTION_TOO_LONG")).toBe(bad);
  });

  it.each([
    [29, false],
    [30, false],
    [31, true],
  ])("%i hashtags -> error %s", (n, bad) => {
    const text = Array.from({ length: n }, (_, i) => `#tag${i}`).join(" ");
    expect(codes(validateInstagramCaption(text)).includes("IG_TOO_MANY_HASHTAGS")).toBe(bad);
  });

  it.each([
    [19, false],
    [20, false],
    [21, true],
  ])("%i mentions -> error %s", (n, bad) => {
    const text = Array.from({ length: n }, (_, i) => `@user${i}`).join(" ");
    expect(codes(validateInstagramCaption(text)).includes("IG_TOO_MANY_MENTIONS")).toBe(bad);
  });

  it("counts Hindi and emoji as people see them", () => {
    expect(captionStats("नमस्ते 🙏 #दिवाली @chai.corner").chars).toBe([..."नमस्ते 🙏 #दिवाली @chai.corner"].length);
    expect(captionStats("नमस्ते #दिवाली #sale @chai.corner email@x.com").hashtags).toBe(2);
    expect(captionStats("नमस्ते #दिवाली #sale @chai.corner email@x.com").mentions).toBe(1);
  });

  it("trims hashtags to the limit", () => {
    const text = `Offer! ${Array.from({ length: 35 }, (_, i) => `#t${i}`).join(" ")}`;
    expect(captionStats(trimHashtags(text, 30)).hashtags).toBe(30);
  });
});

describe("alt text", () => {
  it.each([
    [999, false],
    [1000, false],
    [1001, true],
  ])("%i characters -> error %s", (n, bad) => {
    expect(codes(validateAltText("x".repeat(n), "IG_IMAGE")).includes("ALT_TEXT_TOO_LONG")).toBe(bad);
  });
  it("warns that alt text is ignored outside image posts", () => {
    expect(validateAltText("x", "IG_REEL")[0]?.severity).toBe("warning");
  });
});

describe("Instagram image", () => {
  const r = MEDIA_RULES.instagram.image;
  it.each([
    [r.maxBytes - 1, false],
    [r.maxBytes, false],
    [r.maxBytes + 1, true],
  ])("%i bytes -> error %s", (bytes, bad) => {
    expect(codes(validateInstagramImage(img({ bytes }))).includes("IG_IMAGE_TOO_BIG")).toBe(bad);
  });
  it.each([
    [790, 1000, "IG_IMAGE_TOO_TALL"],
    [800, 1000, null],
    [810, 1000, null],
    [1080, 566, null], // 1.908
    [1080, 565, "IG_IMAGE_TOO_WIDE"], // 1.9115 is wider than 1.91
    [1080, 560, "IG_IMAGE_TOO_WIDE"],
  ])("%ix%i -> %s", (width, height, code) => {
    const c = codes(validateInstagramImage(img({ width, height })));
    if (code) expect(c).toContain(code);
    else expect(c.filter((x) => x.includes("TALL") || x.includes("WIDE"))).toEqual([]);
  });
  it.each([
    [319, true],
    [320, false],
    [321, false],
  ])("width %i -> too narrow %s", (width, bad) => {
    expect(codes(validateInstagramImage(img({ width, height: width }))).includes("IG_IMAGE_TOO_NARROW")).toBe(bad);
  });
  it.each([
    [1439, false],
    [1440, false],
    [1441, true],
  ])("width %i -> too wide %s", (width, bad) => {
    expect(codes(validateInstagramImage(img({ width, height: width }))).includes("IG_IMAGE_TOO_LARGE_WIDTH")).toBe(bad);
  });
  it("needs JPEG and sRGB", () => {
    expect(codes(validateInstagramImage(img({ mime: "image/png" })))).toContain("IG_IMAGE_NOT_JPEG");
    expect(codes(validateInstagramImage(img({ colorSpace: "cmyk" })))).toContain("IG_IMAGE_NOT_SRGB");
  });
});

describe("Instagram carousel", () => {
  it.each([
    [1, true],
    [2, false],
    [10, false],
    [11, true],
  ])("%i items -> error %s", (n, bad) => {
    const issues = validateTarget({ format: "IG_CAROUSEL", caption: "", media: Array.from({ length: n }, () => img()) });
    expect(codes(issues).includes("IG_CAROUSEL_COUNT")).toBe(bad);
  });
});

describe("Instagram Reel", () => {
  const r = MEDIA_RULES.instagram.reel;
  it.each([
    [22.99, true],
    [23, false],
    [60, false],
    [60.02, true],
  ])("%f fps -> error %s", (fps, bad) => {
    expect(codes(validateInstagramReel(vid({ fps }))).some((c) => c.startsWith("VIDEO_FPS"))).toBe(bad);
  });
  it.each([
    [2.99, "VIDEO_TOO_SHORT"],
    [3, null],
    [900, null],
    [900.01, "VIDEO_TOO_LONG"],
  ])("%f s -> %s", (durationSec, code) => {
    const c = codes(validateInstagramReel(vid({ durationSec })));
    if (code) expect(c).toContain(code);
    else expect(c.filter((x) => x.startsWith("VIDEO_TOO"))).toEqual([]);
  });
  it.each([
    [r.maxBytes - 1, false],
    [r.maxBytes, false],
    [r.maxBytes + 1, true],
  ])("%i bytes -> error %s", (bytes, bad) => {
    expect(codes(validateInstagramReel(vid({ bytes }))).includes("IG_REEL_TOO_BIG")).toBe(bad);
  });
  it.each([
    [1920, false],
    [1921, true],
  ])("width %i -> error %s", (width, bad) => {
    expect(codes(validateInstagramReel(vid({ width, height: 3414 }))).includes("IG_REEL_TOO_WIDE")).toBe(bad);
  });
  it("needs H.264/HEVC + AAC in MP4/MOV, and recommends 9:16", () => {
    expect(codes(validateInstagramReel(vid({ videoCodec: "vp9" })))).toContain("IG_REEL_VIDEO_CODEC");
    expect(codes(validateInstagramReel(vid({ audioCodec: "opus" })))).toContain("IG_REEL_AUDIO_CODEC");
    expect(codes(validateInstagramReel(vid({ mime: "video/webm" })))).toContain("IG_REEL_CONTAINER");
    expect(codes(validateInstagramReel(vid({ videoCodec: "hevc" })))).toEqual([]);
    expect(validateInstagramReel(vid({ width: 1080, height: 1080 })).find((i) => i.code === "IG_REEL_RATIO")?.severity).toBe("warning");
  });
});

describe("Instagram Story", () => {
  it.each([
    [2.9, true],
    [3, false],
    [60, false],
    [60.1, true],
  ])("video %f s -> error %s", (durationSec, bad) => {
    expect(codes(validateInstagramStory(vid({ durationSec }))).some((c) => c.startsWith("VIDEO_TOO"))).toBe(bad);
  });
  it.each([
    [100 * MB, false],
    [100 * MB + 1, true],
  ])("video %i bytes -> error %s", (bytes, bad) => {
    expect(codes(validateInstagramStory(vid({ bytes }))).includes("IG_STORY_VIDEO_TOO_BIG")).toBe(bad);
  });
  it.each([
    [8 * MB, false],
    [8 * MB + 1, true],
  ])("image %i bytes -> error %s", (bytes, bad) => {
    expect(codes(validateInstagramStory(img({ bytes }))).includes("IG_STORY_IMAGE_TOO_BIG")).toBe(bad);
  });
  it("warns that captions and stickers are not supported", () => {
    expect(validateTarget({ format: "IG_STORY", caption: "hello", media: [img()] }).find((i) => i.code === "IG_STORY_CAPTION_IGNORED")?.severity).toBe("warning");
  });
});

describe("Facebook Reel", () => {
  it.each([
    [23, true],
    [24, false],
    [60, false],
    [61, true],
  ])("%i fps -> error %s", (fps, bad) => {
    expect(codes(validateFacebookReel(vid({ fps }))).some((c) => c.startsWith("VIDEO_FPS"))).toBe(bad);
  });
  it.each([
    [2.9, true],
    [3, false],
    [90, false],
    [90.1, true],
  ])("%f s -> error %s", (durationSec, bad) => {
    expect(codes(validateFacebookReel(vid({ durationSec }))).some((c) => c.startsWith("VIDEO_TOO"))).toBe(bad);
  });
  it.each([
    [539, 958, true],
    [540, 960, false],
  ])("%ix%i -> too small %s", (width, height, bad) => {
    expect(codes(validateFacebookReel(vid({ width, height }))).includes("FB_REEL_TOO_SMALL")).toBe(bad);
  });
  it("must be 9:16", () => {
    expect(codes(validateFacebookReel(vid({ width: 1080, height: 1350 })))).toContain("FB_REEL_RATIO");
  });
});

describe("Facebook Page post", () => {
  it("needs text, a link, photos or a video", () => {
    expect(codes(validateTarget({ format: "FB_POST", caption: " ", media: [] }))).toContain("FB_POST_EMPTY");
    expect(codes(validateTarget({ format: "FB_POST", caption: "hi", media: [] }))).toEqual([]);
    expect(codes(validateTarget({ format: "FB_POST", caption: "", link: "https://example.com", media: [] }))).toEqual([]);
    expect(codes(validateTarget({ format: "FB_POST", caption: "", media: [img()] }))).toEqual([]);
  });
  it("rejects bad links, mixed media and too many photos", () => {
    expect(codes(validateTarget({ format: "FB_POST", caption: "x", link: "javascript:alert(1)", media: [] }))).toContain("FB_LINK_INVALID");
    expect(codes(validateTarget({ format: "FB_POST", caption: "x", media: [img(), vid()] }))).toContain("FB_MEDIA_MIX");
    expect(codes(validateTarget({ format: "FB_POST", caption: "x", media: Array.from({ length: 11 }, () => img()) }))).toContain("FB_TOO_MANY_PHOTOS");
  });
});

describe("ffprobe parsing", () => {
  it("reads codecs, fps, duration and swaps sizes for rotated video", () => {
    const json = JSON.stringify({
      streams: [
        { codec_type: "video", codec_name: "h264", width: 1920, height: 1080, avg_frame_rate: "30000/1001", tags: { rotate: "90" } },
        { codec_type: "audio", codec_name: "aac" },
      ],
      format: { duration: "12.345" },
    });
    const v = parseFfprobe(json, "video/mp4", Buffer.alloc(10));
    expect(v).toMatchObject({ width: 1080, height: 1920, videoCodec: "h264", audioCodec: "aac", durationSec: 12.35 });
    expect(v.fps).toBeCloseTo(29.97, 2);
  });
  it("rejects files without a video track", () => {
    expect(() => parseFfprobe(JSON.stringify({ streams: [{ codec_type: "audio" }], format: { duration: "3" } }), "video/mp4", Buffer.alloc(1))).toThrow(/No video track/);
  });
});
