import sharp, { type OverlayOptions } from "sharp";

function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
}

/** Splits text into lines of roughly `max` characters on word boundaries. */
function wrap(text: string, max: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if (line && [...line].length + 1 + [...w].length > max) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

/**
 * Puts the exact text and the brand logo on an image. AI image models often
 * misspell text, so text is never asked of the model: it is drawn here.
 */
export async function overlayBrand(image: Buffer, opts: { text?: string | null; logo?: Buffer | null; accent?: string | null }): Promise<Buffer> {
  const base = sharp(image).rotate();
  const meta = await base.metadata();
  const width = meta.width ?? 1024;
  const height = meta.height ?? 1024;
  const layers: OverlayOptions[] = [];

  if (opts.text?.trim()) {
    const fontSize = Math.round(width / 18);
    const lines = wrap(opts.text, Math.max(12, Math.round(width / (fontSize * 0.55))));
    const lineHeight = Math.round(fontSize * 1.25);
    const band = lineHeight * lines.length + fontSize;
    const accent = /^#[0-9a-f]{6}$/i.test(opts.accent ?? "") ? opts.accent! : "#0f766e";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${band}">
<rect width="100%" height="100%" fill="#000000" fill-opacity="0.55"/>
<rect width="${Math.round(width * 0.012)}" height="100%" fill="${accent}"/>
${lines
  .map(
    (l, i) =>
      `<text x="${Math.round(width * 0.05)}" y="${Math.round(fontSize * 0.5 + lineHeight * (i + 0.85))}" font-family="Noto Sans, Noto Sans Devanagari, Segoe UI, Arial, sans-serif" font-size="${fontSize}" font-weight="700" fill="#ffffff">${escapeXml(l)}</text>`,
  )
  .join("\n")}
</svg>`;
    layers.push({ input: Buffer.from(svg), top: height - band, left: 0 });
  }

  if (opts.logo) {
    const logoWidth = Math.round(width * 0.16);
    const logo = await sharp(opts.logo).resize({ width: logoWidth, withoutEnlargement: false }).png().toBuffer();
    const pad = Math.round(width * 0.03);
    layers.push({ input: logo, top: pad, left: width - logoWidth - pad });
  }

  if (!layers.length) return base.png().toBuffer();
  return base.composite(layers).png().toBuffer();
}
