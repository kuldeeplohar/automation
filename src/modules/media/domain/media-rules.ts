/**
 * Publishing rules for every format, in one versioned config. The same
 * validators run in the browser (quick feedback) and on the server (when
 * saving and again just before publishing).
 */

export const MEDIA_RULES_VERSION = "2026-12-v1";

export const POST_FORMATS = ["IG_IMAGE", "IG_CAROUSEL", "IG_REEL", "IG_STORY", "FB_POST", "FB_REEL"] as const;
export type PostFormat = (typeof POST_FORMATS)[number];

export const MEDIA_RULES = {
  version: MEDIA_RULES_VERSION,
  instagram: {
    caption: { maxChars: 2200, maxHashtags: 30, maxMentions: 20 },
    altText: { maxChars: 1000 },
    image: { mimes: ["image/jpeg"], maxBytes: 8 * 1024 * 1024, minRatio: 4 / 5, maxRatio: 1.91, minWidth: 320, maxWidth: 1440, colorSpace: "srgb" },
    carousel: { minItems: 2, maxItems: 10 },
    reel: {
      containers: ["video/mp4", "video/quicktime"],
      videoCodecs: ["h264", "hevc"],
      audioCodecs: ["aac"],
      minFps: 23,
      maxFps: 60,
      minDurationSec: 3,
      maxDurationSec: 15 * 60,
      maxBytes: 300 * 1024 * 1024,
      maxWidth: 1920,
      recommendedRatio: 9 / 16,
    },
    carouselVideo: { minDurationSec: 3, maxDurationSec: 60 },
    story: { imageMaxBytes: 8 * 1024 * 1024, videoMinDurationSec: 3, videoMaxDurationSec: 60, videoMaxBytes: 100 * 1024 * 1024 },
    /** Used only if Meta's API does not return content_publishing_limit. */
    fallbackPostsPer24h: 50,
  },
  facebook: {
    post: { maxChars: 63_206, maxPhotos: 10 },
    reel: { ratio: 9 / 16, ratioTolerance: 0.01, minWidth: 540, minHeight: 960, minFps: 24, maxFps: 60, minDurationSec: 3, maxDurationSec: 90, maxPer24hPerPage: 30 },
    video: { containers: ["video/mp4", "video/quicktime"], maxBytes: 1024 * 1024 * 1024 },
  },
  upload: {
    /** Accepted for upload; PNG/WebP are converted to sRGB JPEG. SVG is never accepted. */
    imageMimes: ["image/jpeg", "image/png", "image/webp"],
    videoMimes: ["video/mp4", "video/quicktime"],
    maxImageUploadBytes: 30 * 1024 * 1024,
    maxVideoUploadBytes: 1024 * 1024 * 1024,
  },
} as const;

export interface MediaMeta {
  id?: string;
  kind: "image" | "video";
  mime: string;
  bytes: number;
  width: number;
  height: number;
  durationSec?: number | null;
  fps?: number | null;
  videoCodec?: string | null;
  audioCodec?: string | null;
  colorSpace?: string | null;
}

export type Severity = "error" | "warning";

export interface RuleIssue {
  code: string;
  /** Field the message belongs next to: caption, altText, media, media.0, link, scheduledAt … */
  field: string;
  message: string;
  severity: Severity;
}

// ---- caption helpers --------------------------------------------------------

const HASHTAG_RE = /(^|[^\p{L}\p{N}_&])#([\p{L}\p{M}\p{N}_]+)/gu;
const MENTION_RE = /(^|[^\p{L}\p{N}_])@([A-Za-z0-9._]{1,30})/gu;

/** Characters as people count them: Unicode code points (Hindi and emoji safe). */
export function charCount(text: string): number {
  return [...text].length;
}

export function captionStats(text: string) {
  return {
    chars: charCount(text),
    hashtags: [...text.matchAll(HASHTAG_RE)].length,
    mentions: [...text.matchAll(MENTION_RE)].length,
  };
}

/** Keeps the first `max` hashtags and removes the rest (AI output can over-produce them). */
export function trimHashtags(text: string, max: number): string {
  let seen = 0;
  return text
    .replace(HASHTAG_RE, (match, lead: string) => {
      seen += 1;
      return seen <= max ? match : lead;
    })
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

const fmtMb = (bytes: number) => `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
const fmtNum = (n: number) => new Intl.NumberFormat("en-IN").format(n);

function err(code: string, field: string, message: string): RuleIssue {
  return { code, field, message, severity: "error" };
}
function warn(code: string, field: string, message: string): RuleIssue {
  return { code, field, message, severity: "warning" };
}

export function validateInstagramCaption(caption: string): RuleIssue[] {
  const r = MEDIA_RULES.instagram.caption;
  const s = captionStats(caption);
  const out: RuleIssue[] = [];
  if (s.chars > r.maxChars) out.push(err("IG_CAPTION_TOO_LONG", "caption", `Instagram captions can have up to ${fmtNum(r.maxChars)} characters. This one has ${fmtNum(s.chars)}.`));
  if (s.hashtags > r.maxHashtags) out.push(err("IG_TOO_MANY_HASHTAGS", "caption", `Instagram allows up to ${r.maxHashtags} hashtags. This caption has ${s.hashtags}.`));
  if (s.mentions > r.maxMentions) out.push(err("IG_TOO_MANY_MENTIONS", "caption", `Instagram allows up to ${r.maxMentions} @mentions. This caption has ${s.mentions}.`));
  return out;
}

export function validateAltText(altText: string | null | undefined, format: PostFormat): RuleIssue[] {
  if (!altText) return [];
  if (format !== "IG_IMAGE" && format !== "IG_CAROUSEL") return [warn("ALT_TEXT_IGNORED", "altText", "Alt text is only sent for Instagram image posts.")];
  const max = MEDIA_RULES.instagram.altText.maxChars;
  const n = charCount(altText);
  return n > max ? [err("ALT_TEXT_TOO_LONG", "altText", `Alt text can have up to ${fmtNum(max)} characters. This has ${fmtNum(n)}.`)] : [];
}

// ---- media validators ---------------------------------------------------------

export function validateInstagramImage(m: MediaMeta, field = "media"): RuleIssue[] {
  const r = MEDIA_RULES.instagram.image;
  const out: RuleIssue[] = [];
  if (m.kind !== "image") return [err("IG_NOT_IMAGE", field, "This format needs an image.")];
  if (!(r.mimes as readonly string[]).includes(m.mime)) out.push(err("IG_IMAGE_NOT_JPEG", field, "Instagram needs a JPEG image. The panel converts PNG and WebP automatically when you upload them."));
  if (m.bytes > r.maxBytes) out.push(err("IG_IMAGE_TOO_BIG", field, `The image is ${fmtMb(m.bytes)}. Instagram allows up to ${fmtMb(r.maxBytes)}.`));
  const ratio = m.width / m.height;
  if (ratio < r.minRatio - 1e-3) out.push(err("IG_IMAGE_TOO_TALL", field, "The image is too tall for an Instagram post (taller than 4:5). Crop it to 4:5 or 1:1."));
  if (ratio > r.maxRatio + 1e-3) out.push(err("IG_IMAGE_TOO_WIDE", field, "The image is too wide for an Instagram post (wider than 1.91:1). Crop it to 1.91:1 or 1:1."));
  if (m.width < r.minWidth) out.push(err("IG_IMAGE_TOO_NARROW", field, `The image is ${m.width}px wide. Instagram needs at least ${r.minWidth}px.`));
  if (m.width > r.maxWidth) out.push(err("IG_IMAGE_TOO_LARGE_WIDTH", field, `The image is ${m.width}px wide. Instagram posts can be at most ${r.maxWidth}px wide.`));
  if (m.colorSpace && m.colorSpace.toLowerCase() !== r.colorSpace) out.push(err("IG_IMAGE_NOT_SRGB", field, "The image must use the sRGB colour space."));
  return out;
}

function validateVideoBasics(
  m: MediaMeta,
  field: string,
  r: { minFps: number; maxFps: number; minDurationSec: number; maxDurationSec: number },
  label: string,
): RuleIssue[] {
  const out: RuleIssue[] = [];
  const d = m.durationSec ?? 0;
  if (d < r.minDurationSec) out.push(err("VIDEO_TOO_SHORT", field, `${label} must be at least ${r.minDurationSec} seconds. This video is ${Math.round(d * 10) / 10} s.`));
  if (d > r.maxDurationSec) out.push(err("VIDEO_TOO_LONG", field, `${label} can be at most ${r.maxDurationSec >= 120 ? `${r.maxDurationSec / 60} minutes` : `${r.maxDurationSec} seconds`}. This video is ${Math.round(d)} s.`));
  if (m.fps != null) {
    if (m.fps < r.minFps - 0.001) out.push(err("VIDEO_FPS_LOW", field, `${label} needs ${r.minFps} to ${r.maxFps} frames per second. This video has ${Math.round(m.fps * 100) / 100}.`));
    if (m.fps > r.maxFps + 0.001) out.push(err("VIDEO_FPS_HIGH", field, `${label} needs ${r.minFps} to ${r.maxFps} frames per second. This video has ${Math.round(m.fps * 100) / 100}.`));
  }
  return out;
}

export function validateInstagramReel(m: MediaMeta, field = "media"): RuleIssue[] {
  const r = MEDIA_RULES.instagram.reel;
  if (m.kind !== "video") return [err("IG_REEL_NOT_VIDEO", field, "A Reel needs a video.")];
  const out = validateVideoBasics(m, field, r, "An Instagram Reel");
  if (!(r.containers as readonly string[]).includes(m.mime)) out.push(err("IG_REEL_CONTAINER", field, "Reels must be MP4 or MOV files."));
  if (m.videoCodec && !(r.videoCodecs as readonly string[]).includes(m.videoCodec.toLowerCase())) out.push(err("IG_REEL_VIDEO_CODEC", field, `Reels need H.264 or HEVC video. This file uses ${m.videoCodec}.`));
  if (m.audioCodec && !(r.audioCodecs as readonly string[]).includes(m.audioCodec.toLowerCase())) out.push(err("IG_REEL_AUDIO_CODEC", field, `Reels need AAC audio. This file uses ${m.audioCodec}.`));
  if (m.bytes > r.maxBytes) out.push(err("IG_REEL_TOO_BIG", field, `The video is ${fmtMb(m.bytes)}. Reels can be up to ${fmtMb(r.maxBytes)}.`));
  if (m.width > r.maxWidth) out.push(err("IG_REEL_TOO_WIDE", field, `The video is ${m.width}px wide. Reels can be at most ${r.maxWidth}px wide.`));
  if (Math.abs(m.width / m.height - r.recommendedRatio) > 0.02) out.push(warn("IG_REEL_RATIO", field, "9:16 (vertical) is recommended for Reels. Other shapes may be cropped in the Reels tab."));
  return out;
}

export function validateInstagramStory(m: MediaMeta, field = "media"): RuleIssue[] {
  const r = MEDIA_RULES.instagram.story;
  if (m.kind === "image") {
    const out: RuleIssue[] = [];
    if (m.mime !== "image/jpeg") out.push(err("IG_STORY_NOT_JPEG", field, "Story images must be JPEG."));
    if (m.bytes > r.imageMaxBytes) out.push(err("IG_STORY_IMAGE_TOO_BIG", field, `The image is ${fmtMb(m.bytes)}. Story images can be up to ${fmtMb(r.imageMaxBytes)}.`));
    return out;
  }
  const out = validateVideoBasics(m, field, { minFps: MEDIA_RULES.instagram.reel.minFps, maxFps: MEDIA_RULES.instagram.reel.maxFps, minDurationSec: r.videoMinDurationSec, maxDurationSec: r.videoMaxDurationSec }, "A Story video");
  if (m.bytes > r.videoMaxBytes) out.push(err("IG_STORY_VIDEO_TOO_BIG", field, `The video is ${fmtMb(m.bytes)}. Story videos can be up to ${fmtMb(r.videoMaxBytes)}.`));
  return out;
}

export function validateFacebookReel(m: MediaMeta, field = "media"): RuleIssue[] {
  const r = MEDIA_RULES.facebook.reel;
  if (m.kind !== "video") return [err("FB_REEL_NOT_VIDEO", field, "A Facebook Reel needs a video.")];
  const out = validateVideoBasics(m, field, r, "A Facebook Reel");
  if (Math.abs(m.width / m.height - r.ratio) > r.ratioTolerance) out.push(err("FB_REEL_RATIO", field, "Facebook Reels must be vertical 9:16."));
  if (m.width < r.minWidth || m.height < r.minHeight) out.push(err("FB_REEL_TOO_SMALL", field, `Facebook Reels need at least ${r.minWidth}×${r.minHeight} px. This video is ${m.width}×${m.height}.`));
  return out;
}

// ---- whole-target validation -------------------------------------------------

export interface TargetDraft {
  format: PostFormat;
  caption: string;
  altText?: string | null;
  link?: string | null;
  media: MediaMeta[];
}

/** Validates one target (one account + format). Pure: the server adds capability, quota and time checks. */
export function validateTarget(t: TargetDraft): RuleIssue[] {
  const out: RuleIssue[] = [];
  const media = t.media;
  switch (t.format) {
    case "IG_IMAGE":
      out.push(...validateInstagramCaption(t.caption), ...validateAltText(t.altText, t.format));
      if (media.length !== 1) out.push(err("IG_IMAGE_COUNT", "media", "An Instagram image post needs exactly one image. Use a carousel for more."));
      else out.push(...validateInstagramImage(media[0]!));
      break;
    case "IG_CAROUSEL": {
      out.push(...validateInstagramCaption(t.caption), ...validateAltText(t.altText, t.format));
      const r = MEDIA_RULES.instagram.carousel;
      if (media.length < r.minItems || media.length > r.maxItems) out.push(err("IG_CAROUSEL_COUNT", "media", `A carousel needs ${r.minItems} to ${r.maxItems} images or videos. You added ${media.length}.`));
      media.forEach((m, i) => {
        const field = `media.${i}`;
        if (m.kind === "image") out.push(...validateInstagramImage(m, field));
        else {
          const reelIssues = validateInstagramReel({ ...m }, field).filter((x) => x.code !== "IG_REEL_RATIO" && x.code !== "VIDEO_TOO_LONG");
          out.push(...reelIssues);
          const cv = MEDIA_RULES.instagram.carouselVideo;
          if ((m.durationSec ?? 0) > cv.maxDurationSec) out.push(err("IG_CAROUSEL_VIDEO_TOO_LONG", field, `Carousel videos can be at most ${cv.maxDurationSec} seconds.`));
        }
      });
      break;
    }
    case "IG_REEL":
      out.push(...validateInstagramCaption(t.caption));
      if (media.length !== 1) out.push(err("IG_REEL_COUNT", "media", "A Reel needs exactly one video."));
      else out.push(...validateInstagramReel(media[0]!));
      break;
    case "IG_STORY":
      if (t.caption.trim()) out.push(warn("IG_STORY_CAPTION_IGNORED", "caption", "Instagram Stories do not show captions. Link, poll and location stickers cannot be added through the API."));
      if (media.length !== 1) out.push(err("IG_STORY_COUNT", "media", "A Story needs exactly one image or video."));
      else out.push(...validateInstagramStory(media[0]!));
      break;
    case "FB_POST": {
      const r = MEDIA_RULES.facebook.post;
      const hasText = t.caption.trim().length > 0;
      const hasLink = !!t.link?.trim();
      if (!hasText && !hasLink && media.length === 0) out.push(err("FB_POST_EMPTY", "caption", "Add text, a link, photos or a video."));
      if (charCount(t.caption) > r.maxChars) out.push(err("FB_POST_TOO_LONG", "caption", `Facebook posts can have up to ${fmtNum(r.maxChars)} characters.`));
      if (hasLink) {
        try {
          const u = new URL(t.link!.trim());
          if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
        } catch {
          out.push(err("FB_LINK_INVALID", "link", "Enter a full web address starting with https://"));
        }
        if (media.length) out.push(err("FB_LINK_WITH_MEDIA", "link", "A Facebook post can have a link or media, not both."));
      }
      const videos = media.filter((m) => m.kind === "video");
      const images = media.filter((m) => m.kind === "image");
      if (videos.length > 1 || (videos.length && images.length)) out.push(err("FB_MEDIA_MIX", "media", "Add either photos or one video to a Facebook post."));
      if (images.length > r.maxPhotos) out.push(err("FB_TOO_MANY_PHOTOS", "media", `Add up to ${r.maxPhotos} photos.`));
      for (const [i, v] of videos.entries()) {
        if (!(MEDIA_RULES.facebook.video.containers as readonly string[]).includes(v.mime)) out.push(err("FB_VIDEO_CONTAINER", `media.${i}`, "Videos must be MP4 or MOV."));
      }
      break;
    }
    case "FB_REEL":
      if (charCount(t.caption) > MEDIA_RULES.facebook.post.maxChars) out.push(err("FB_POST_TOO_LONG", "caption", "The description is too long."));
      if (media.length !== 1) out.push(err("FB_REEL_COUNT", "media", "A Facebook Reel needs exactly one video."));
      else out.push(...validateFacebookReel(media[0]!));
      break;
  }
  return out;
}

export function formatPlatform(format: PostFormat): "FACEBOOK" | "INSTAGRAM" {
  return format.startsWith("IG_") ? "INSTAGRAM" : "FACEBOOK";
}

export function hasErrors(issues: RuleIssue[]): boolean {
  return issues.some((i) => i.severity === "error");
}
