import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileTypeFromBuffer } from "file-type";
import sharp, { type Metadata } from "sharp";

const run = promisify(execFile);

export class MediaRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaRejectedError";
  }
}

export interface ProcessedImage {
  kind: "image";
  body: Buffer;
  mime: "image/jpeg";
  bytes: number;
  width: number;
  height: number;
  colorSpace: "srgb";
  checksum: string;
  thumbnail: Buffer;
  convertedFrom: string | null;
}

export interface ProbedVideo {
  kind: "video";
  mime: "video/mp4" | "video/quicktime";
  bytes: number;
  width: number;
  height: number;
  durationSec: number;
  fps: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  checksum: string;
}

export interface CropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_MIMES = new Set(["video/mp4", "video/quicktime"]);
const MAX_PIXELS = 60_000_000; // decompression-bomb guard

/**
 * Inspects and normalises uploaded media. The real type comes from the file
 * contents, never the name or the declared type.
 */
export class MediaProcessor {
  constructor(private readonly ffprobePath: string, private readonly maxImageWidth = 1440) {}

  async detect(buffer: Buffer): Promise<{ mime: string; kind: "image" | "video" }> {
    const head = buffer.subarray(0, 4100);
    // SVG is text/XML: file-type does not detect it, but refuse it explicitly.
    if (/^\s*(<\?xml|<svg)/i.test(head.toString("utf8", 0, 200))) throw new MediaRejectedError("SVG files are not allowed.");
    const type = await fileTypeFromBuffer(head);
    if (!type) throw new MediaRejectedError("This file type is not supported. Upload a JPEG, PNG or WebP image, or an MP4 or MOV video.");
    if (IMAGE_MIMES.has(type.mime)) return { mime: type.mime, kind: "image" };
    if (VIDEO_MIMES.has(type.mime)) return { mime: type.mime, kind: "video" };
    if (type.mime === "video/x-m4v") return { mime: "video/mp4", kind: "video" };
    throw new MediaRejectedError(`Files of type ${type.mime} are not supported.`);
  }

  /**
   * Decodes the image (rejecting corrupt files), applies EXIF orientation, strips
   * all metadata (EXIF, GPS), converts to sRGB JPEG and limits the width.
   */
  async processImage(buffer: Buffer, detectedMime: string): Promise<ProcessedImage> {
    let meta: Metadata;
    try {
      meta = await sharp(buffer, { limitInputPixels: MAX_PIXELS, failOn: "error" }).metadata();
    } catch {
      throw new MediaRejectedError("The image could not be read. It may be damaged.");
    }
    if (!meta.width || !meta.height) throw new MediaRejectedError("The image has no size information.");
    try {
      const pipeline = sharp(buffer, { limitInputPixels: MAX_PIXELS, failOn: "error" })
        .rotate()
        .resize({ width: this.maxImageWidth, withoutEnlargement: true })
        .toColourspace("srgb")
        .flatten({ background: "#ffffff" });
      const { data, info } = await pipeline.jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: "4:2:0" }).toBuffer({ resolveWithObject: true });
      const thumbnail = await sharp(data).resize({ width: 480, withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
      return {
        kind: "image",
        body: data,
        mime: "image/jpeg",
        bytes: data.length,
        width: info.width,
        height: info.height,
        colorSpace: "srgb",
        checksum: createHash("sha256").update(data).digest("hex"),
        thumbnail,
        convertedFrom: detectedMime === "image/jpeg" ? null : detectedMime,
      };
    } catch {
      throw new MediaRejectedError("The image could not be converted. It may be damaged.");
    }
  }

  /** Crops a JPEG to the rectangle (in pixels of the processed image). */
  async crop(buffer: Buffer, rect: CropRect): Promise<ProcessedImage> {
    const meta = await sharp(buffer).metadata();
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    const r = { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) };
    if (r.left < 0 || r.top < 0 || r.width < 1 || r.height < 1 || r.left + r.width > w || r.top + r.height > h) {
      throw new MediaRejectedError("The crop area is outside the image.");
    }
    const cropped = await sharp(buffer).extract(r).toBuffer();
    return this.processImage(cropped, "image/jpeg");
  }

  /** Reads codec, frame rate, duration and size with ffprobe. Corrupt files are rejected. */
  async probeVideo(buffer: Buffer, detectedMime: string): Promise<ProbedVideo> {
    const dir = await mkdtemp(path.join(os.tmpdir(), "probe-"));
    const file = path.join(dir, `${randomUUID()}${detectedMime === "video/quicktime" ? ".mov" : ".mp4"}`);
    try {
      await writeFile(file, buffer);
      let stdout: string;
      try {
        ({ stdout } = await run(this.ffprobePath, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 }));
      } catch {
        throw new MediaRejectedError("The video could not be read. It may be damaged or use an unsupported format.");
      }
      return parseFfprobe(stdout, detectedMime, buffer);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  tags?: { rotate?: string };
  side_data_list?: Array<{ rotation?: number }>;
}

function rate(value: string | undefined): number | null {
  if (!value) return null;
  const [n, d] = value.split("/").map(Number);
  if (!n || !d) return null;
  return n / d;
}

export function parseFfprobe(stdout: string, detectedMime: string, buffer: Buffer): ProbedVideo {
  let json: { streams?: FfprobeStream[]; format?: { duration?: string } };
  try {
    json = JSON.parse(stdout) as typeof json;
  } catch {
    throw new MediaRejectedError("The video could not be read.");
  }
  const video = json.streams?.find((s) => s.codec_type === "video");
  if (!video?.width || !video.height) throw new MediaRejectedError("No video track was found in this file.");
  const audio = json.streams?.find((s) => s.codec_type === "audio");
  const rotation = Math.abs(Number(video.tags?.rotate ?? video.side_data_list?.find((x) => x.rotation !== undefined)?.rotation ?? 0)) % 180;
  const [width, height] = rotation === 90 ? [video.height, video.width] : [video.width, video.height];
  const duration = Number(json.format?.duration ?? video.duration ?? 0);
  if (!Number.isFinite(duration) || duration <= 0) throw new MediaRejectedError("The video length could not be read.");
  return {
    kind: "video",
    mime: detectedMime === "video/quicktime" ? "video/quicktime" : "video/mp4",
    bytes: buffer.length,
    width,
    height,
    durationSec: Math.round(duration * 100) / 100,
    fps: rate(video.avg_frame_rate) ?? rate(video.r_frame_rate),
    videoCodec: video.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    checksum: createHash("sha256").update(buffer).digest("hex"),
  };
}
