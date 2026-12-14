/**
 * Built-in Buddhist-vibe poster generator.
 *
 * Everything is painted locally on a canvas: a decorated frame, a watercolour
 * sky header (stupa, bodhi leaves, prayer flags), the "පුණ්‍යානුමෝදනා!" title
 * (assets/title1-3.png), the event topic, the reference photos and a pale
 * placeholder. The blessing text is fitted inside that placeholder later by
 * render.js, exactly like a custom template.
 *
 * Layout is a single static column so the placeholder is always recognised:
 *   header (sky + stupa) -> title -> topic band -> photo banner (full width)
 *   -> placeholder (+ side photo flag and donor medallion beside it) -> footer
 *
 * Photo slots (at most two of the references show on the poster):
 *   side    - first reference photo
 *   banner  - second reference photo
 *   donor   - small circular medallion of the donor photo (reference #1)
 */

import { FINAL_WIDTH, ensureFont, loadImage } from "./render.js";

const MAROON = "#64121F";
const GOLD = "#D5A021";
const GOLD_LIGHT = "#F4D57A";
const GOLD_DEEP = "#B4861A";
const PAPER = "#FFFBF2";
const PAPER_WARM = "#FFF6E4";

const FONT_STACK = '"Noto Serif Sinhala", "Noto Sans Sinhala", "Iskoola Pota", Georgia, serif';
const ASPECT = 0.8;
const TOPIC_FONT_PX = 47;
const TOPIC_LINE_FACTOR = 1.36;
const TOPIC_MAX_LINES = 2;

export const TITLE_VARIANTS = [
  { id: "title1", src: "assets/title1.png", label: "රන් අකුරු" },
  { id: "title2", src: "assets/title2.png", label: "ලා රන්" },
  { id: "title3", src: "assets/title3.png", label: "රන් ලියවිල්ල" }
];

const TITLE_CACHE = new Map();

/** Load one of the title assets and trim its transparent border. */
export async function loadTitleImage(variant) {
  const entry = TITLE_VARIANTS.find((item) => item.id === variant) || TITLE_VARIANTS[0];
  if (TITLE_CACHE.has(entry.id)) return TITLE_CACHE.get(entry.id);
  const image = await loadImage(entry.src);
  const trimmed = trimTransparent(image);
  TITLE_CACHE.set(entry.id, trimmed);
  return trimmed;
}

function trimTransparent(image) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  let data;
  try {
    data = ctx.getImageData(0, 0, width, height).data;
  } catch (error) {
    return canvas;
  }
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (minX >= maxX || minY >= maxY) return canvas;
  const trimmed = document.createElement("canvas");
  trimmed.width = maxX - minX + 1;
  trimmed.height = maxY - minY + 1;
  trimmed.getContext("2d").drawImage(
    canvas, minX, minY, trimmed.width, trimmed.height, 0, 0, trimmed.width, trimmed.height
  );
  return trimmed;
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

// Canvas font shorthands need a numeric weight: a string such as "700" would be
// parsed as a 700px size and every measurement would silently be garbage.
function fontString(size, weight = 700) {
  const numeric = Number(weight);
  const safeWeight = Number.isFinite(numeric) && numeric >= 100 && numeric <= 900 ? Math.round(numeric) : 700;
  return safeWeight + " " + Math.max(8, Math.round(size)) + "px " + FONT_STACK;
}

function metrics(ctx, size, weight = 700) {
  ctx.font = fontString(size, weight);
  const sample = ctx.measureText("පුණ්‍යානුමෝදනා Ag");
  const ascent = Number.isFinite(sample.fontBoundingBoxAscent) && sample.fontBoundingBoxAscent > 0
    ? sample.fontBoundingBoxAscent
    : size * 0.92;
  const descent = Number.isFinite(sample.fontBoundingBoxDescent) && sample.fontBoundingBoxDescent > 0
    ? sample.fontBoundingBoxDescent
    : size * 0.32;
  return { ascent, descent, lineHeight: (ascent + descent) * 1.2 };
}

function graphemes(value) {
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    try {
      return Array.from(new Intl.Segmenter("si", { granularity: "grapheme" }).segment(value), (item) => item.segment);
    } catch (error) {
      // Fall back to code points.
    }
  }
  return Array.from(value);
}

function wrapText(ctx, text, size, maxWidth) {
  ctx.font = fontString(size);
  const lines = [];
  String(text).replace(/\r\n?/g, "\n").split("\n").forEach((paragraph) => {
    const clean = paragraph.replace(/\s+/g, " ").trim();
    if (!clean) return;
    let line = "";
    for (const word of clean.split(" ")) {
      const candidate = line ? line + " " + word : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) {
        lines.push(line);
        line = "";
      }
      if (ctx.measureText(word).width <= maxWidth) {
        line = word;
        continue;
      }
      let chunk = "";
      for (const piece of graphemes(word)) {
        if (chunk && ctx.measureText(chunk + piece).width > maxWidth) {
          lines.push(chunk);
          chunk = piece;
        } else {
          chunk += piece;
        }
      }
      line = chunk;
    }
    if (line) lines.push(line);
  });
  return lines;
}

/** The topic band holds at most two lines: the font shrinks just enough. */
function measureTopic(ctx, text, maxWidth, size = TOPIC_FONT_PX) {
  let current = size;
  let lines = wrapText(ctx, text, current, maxWidth);
  while (lines.length > TOPIC_MAX_LINES && current > 22) {
    current -= 2;
    lines = wrapText(ctx, text, current, maxWidth);
  }
  if (!lines.length) lines = [""];
  const m = metrics(ctx, current);
  return { size: current, lines, lineHeight: m.lineHeight * TOPIC_LINE_FACTOR, ascent: m.ascent };
}

/** "සාධු" on the poster, plus the Pali/English part of the topic when it fits. */
function footerItems(topic, measured) {
  const items = ["සාධු! සාධු!! සාධු!!!"];
  const latin = String(topic || "").match(/[A-Za-z][A-Za-z0-9'&.\-]*(?: [A-Za-z0-9'&.\-]+)*/);
  if (latin && measured.size >= 32 && latin[0].trim().length >= 3) {
    items.push(latin[0].trim().slice(0, 48));
  }
  return items;
}

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

function roundRectPath(ctx, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/* Motifs                                                              */
/* ------------------------------------------------------------------ */

function drawWheel(ctx, cx, cy, radius, color, lineWidth) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.7, 0, Math.PI * 2);
  ctx.lineWidth = lineWidth * 0.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.17, 0, Math.PI * 2);
  ctx.lineWidth = lineWidth * 0.9;
  ctx.stroke();
  for (let i = 0; i < 8; i += 1) {
    const angle = (Math.PI / 4) * i - Math.PI / 8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * radius * 0.17, cy + Math.sin(angle) * radius * 0.17);
    ctx.lineTo(cx + Math.cos(angle) * radius * 0.7, cy + Math.sin(angle) * radius * 0.7);
    ctx.lineWidth = lineWidth * 0.75;
    ctx.stroke();
  }
  ctx.restore();
}

function drawFlame(ctx, cx, cy, height, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, -height / 2);
  ctx.bezierCurveTo(height * 0.26, -height * 0.3, height * 0.15, height * 0.18, 0, height / 2);
  ctx.bezierCurveTo(-height * 0.15, height * 0.18, -height * 0.26, -height * 0.3, 0, -height / 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawLotus(ctx, cx, cy, radius) {
  const rows = [
    { petals: 9, len: 0.74, offset: Math.PI / 9, light: "#FBD9DC", mid: "#F2A6B0", tip: "#D9546E" },
    { petals: 10, len: 1, offset: 0, light: "#F9C6CC", mid: "#EC8294", tip: "#B92A47" }
  ];
  ctx.save();
  ctx.translate(cx, cy);
  for (const row of rows) {
    for (let i = 0; i < row.petals; i += 1) {
      const angle = (Math.PI * 2 / row.petals) * i + row.offset;
      ctx.save();
      ctx.rotate(angle);
      const len = radius * row.len;
      const wide = radius * 0.27;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(wide, -len * 0.35, wide * 0.75, -len * 0.8, 0, -len);
      ctx.bezierCurveTo(-wide * 0.75, -len * 0.8, -wide, -len * 0.35, 0, 0);
      const fill = ctx.createLinearGradient(0, 0, 0, -len);
      fill.addColorStop(0, row.light);
      fill.addColorStop(0.55, row.mid);
      fill.addColorStop(1, row.tip);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = "rgba(150, 30, 55, 0.35)";
      ctx.lineWidth = Math.max(0.6, radius * 0.012);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = "#E7C25B";
  ctx.fill();
  ctx.strokeStyle = "#A67C1E";
  ctx.lineWidth = Math.max(0.8, radius * 0.02);
  ctx.stroke();
  ctx.restore();
}

/**
 * Bodhi (peepal) leaf pointing down, stem at (0, 0), occupying a
 * length x 0.52*length box. Long heart-shaped blade with a tapered tip and the
 * characteristic dripping stem used in Sinhala Buddhist art.
 */
function drawBodhiLeaf(ctx, x, y, length, angle, leftColor, rightColor, veinColor) {
  const half = length * 0.26;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-length * 0.22, -length * 0.34, -half, -length * 0.5, 0, -length);
  ctx.bezierCurveTo(half, -length * 0.5, length * 0.22, -length * 0.34, 0, 0);
  ctx.closePath();
  const fill = ctx.createLinearGradient(-half, 0, half, 0);
  fill.addColorStop(0, leftColor);
  fill.addColorStop(1, rightColor);
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.strokeStyle = veinColor;
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1, length * 0.018);
  ctx.beginPath();
  ctx.moveTo(0, -length * 0.04);
  ctx.lineTo(0, -length * 0.93);
  ctx.stroke();
  ctx.lineWidth = Math.max(0.6, length * 0.009);
  for (let i = 1; i <= 5; i += 1) {
    const t = i / 7;
    const vy = -length * (0.12 + t * 0.75);
    const reach = half * Math.sin(Math.PI * t) * 0.82;
    ctx.beginPath();
    ctx.moveTo(0, vy);
    ctx.quadraticCurveTo(reach * 0.5, vy - length * 0.04, reach, vy - length * 0.1);
    ctx.moveTo(0, vy);
    ctx.quadraticCurveTo(-reach * 0.5, vy - length * 0.04, -reach, vy - length * 0.1);
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1.2, length * 0.02);
  ctx.beginPath();
  ctx.moveTo(0, -length);
  ctx.quadraticCurveTo(length * 0.035, -length * 1.07, length * 0.012, -length * 1.16);
  ctx.stroke();
  ctx.restore();
}

function drawBud(ctx, cx, cy, size, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.2, size * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(size * 0.3, -size * 0.45, 0, -size);
  ctx.quadraticCurveTo(-size * 0.3, -size * 0.45, 0, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.02);
  ctx.quadraticCurveTo(size * 0.62, -size * 0.2, size * 0.5, -size * 0.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.02);
  ctx.quadraticCurveTo(-size * 0.62, -size * 0.2, -size * 0.5, -size * 0.6);
  ctx.stroke();
  ctx.restore();
}

function drawClouds(ctx, x, y, width, height, alpha) {
  ctx.save();
  ctx.beginPath();
  const puffs = 4;
  for (let i = 0; i < puffs; i += 1) {
    const cx = x + (width / (puffs + 1)) * (i + 1);
    const r = height * (0.52 + 0.3 * Math.sin(i * 2.1 + 1));
    ctx.moveTo(cx + r, y);
    ctx.arc(cx, y, r, 0, Math.PI * 2);
  }
  ctx.fillStyle = "rgba(255, 255, 255, " + alpha + ")";
  ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Photos                                                              */
/* ------------------------------------------------------------------ */

/** Crop fit: centred horizontally, biased so faces stay in frame. */
function drawFittedImage(ctx, image, x, y, width, height, fit = "cover", bias = 0.28) {
  const pw = image.naturalWidth || image.width;
  const ph = image.naturalHeight || image.height;
  if (!pw || !ph) return;
  if (fit === "contain") {
    const scale = Math.min(width / pw, height / ph);
    const dw = pw * scale;
    const dh = ph * scale;
    ctx.drawImage(image, x + (width - dw) / 2, y + (height - dh) / 2, dw, dh);
    return;
  }
  const scale = Math.max(width / pw, height / ph);
  const sw = width / scale;
  const sh = height / scale;
  const sx = (pw - sw) / 2;
  const sy = (ph - sh) * bias;
  ctx.drawImage(image, sx, sy, sw, sh, x, y, width, height);
}

function drawFramedPhoto(ctx, image, box, { radius = 16, line = 3, fit = "cover" } = {}) {
  const x = Math.round(box.x);
  const y = Math.round(box.y);
  const width = Math.max(1, Math.round(box.width));
  const height = Math.max(1, Math.round(box.height));
  ctx.save();
  roundRectPath(ctx, x, y, width, height, radius);
  ctx.clip();
  const gradient = ctx.createLinearGradient(x, y, x + width, y + height);
  gradient.addColorStop(0, "#F9EED8");
  gradient.addColorStop(1, "#EAD4AE");
  ctx.fillStyle = gradient;
  ctx.fillRect(x, y, width, height);
  if (image) {
    drawFittedImage(ctx, image, x, y, width, height, fit);
  } else {
    drawWheel(ctx, x + width / 2, y + height / 2, Math.min(width, height) * 0.16, "rgba(181, 134, 26, 0.55)", Math.max(1.5, height * 0.006));
  }
  ctx.restore();
  roundRectPath(ctx, x + line / 2, y + line / 2, width - line, height - line, radius);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = line;
  ctx.stroke();
  roundRectPath(ctx, x + line + 2, y + line + 2, width - line * 2 - 4, height - line * 2 - 4, Math.max(0, radius - 3));
  ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawDonorMedallion(ctx, photo, box) {
  const radius = box.width / 2;
  const cx = box.x + radius;
  const cy = box.y + radius;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + radius * 0.13, 0, Math.PI * 2);
  const ring = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  ring.addColorStop(0, "#FFF4CF");
  ring.addColorStop(0.35, GOLD_LIGHT);
  ring.addColorStop(0.7, GOLD);
  ring.addColorStop(1, GOLD_DEEP);
  ctx.fillStyle = ring;
  ctx.shadowColor = "rgba(80, 50, 10, 0.25)";
  ctx.shadowBlur = radius * 0.25;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#F6E8CC";
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  drawFittedImage(ctx, photo, cx - radius, cy - radius, radius * 2, radius * 2, "cover", 0.24);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = Math.max(1, radius * 0.04);
  ctx.stroke();
}

/* ------------------------------------------------------------------ */
/* Header artwork: sky, stupa, leaves, title medallion                 */
/* ------------------------------------------------------------------ */

function paintSkyArt(ctx, width, height, scale) {
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#33629F");
  sky.addColorStop(0.4, "#7FA9D8");
  sky.addColorStop(0.72, "#F3D9A2");
  sky.addColorStop(1, "#F7CB80");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const sun = ctx.createRadialGradient(width * 0.5, height * 0.98, width * 0.02, width * 0.5, height * 0.98, width * 0.6);
  sun.addColorStop(0, "rgba(255, 251, 222, 1)");
  sun.addColorStop(0.34, "rgba(255, 236, 170, 0.8)");
  sun.addColorStop(1, "rgba(255, 226, 150, 0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, height * 0.1, width, height * 0.9);

  drawClouds(ctx, width * 0.10, height * 0.28, width * 0.2, height * 0.05, 0.9);
  drawClouds(ctx, width * 0.52, height * 0.14, width * 0.16, height * 0.038, 0.65);
  drawClouds(ctx, width * 0.33, height * 0.46, width * 0.12, height * 0.03, 0.5);

  // Terracotta platform leading to the stupa.
  const platformTop = height * 0.79;
  ctx.beginPath();
  ctx.moveTo(0, platformTop + height * 0.03);
  ctx.quadraticCurveTo(width * 0.24, platformTop - height * 0.015, width * 0.5, platformTop + height * 0.015);
  ctx.quadraticCurveTo(width * 0.78, platformTop + height * 0.055, width, platformTop - height * 0.005);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  const platform = ctx.createLinearGradient(0, platformTop, 0, height);
  platform.addColorStop(0, "#EFD39A");
  platform.addColorStop(1, "#C99A52");
  ctx.fillStyle = platform;
  ctx.fill();

  // Devotees walking towards the stupa.
  for (let i = 0; i < 13; i += 1) {
    const px = width * (0.47 + i * 0.016 + (i % 3) * 0.005);
    const py = platformTop + height * (0.016 + (i % 2) * 0.01);
    ctx.fillStyle = i % 3 === 0 ? "rgba(255, 250, 230, 0.9)" : i % 3 === 1 ? "rgba(214, 120, 60, 0.75)" : "rgba(120, 78, 38, 0.5)";
    ctx.beginPath();
    ctx.arc(px, py, 4.6 * scale, 0, Math.PI * 2);
    ctx.fill();
    roundRectPath(ctx, px - 4.2 * scale, py + 4 * scale, 8.4 * scale, 12 * scale, 3 * scale);
    ctx.fill();
  }

  // Bo tree beside the stupa.
  ctx.fillStyle = "#6B4A26";
  ctx.fillRect(width * 0.9 - 3.5 * scale, platformTop - height * 0.02, 7 * scale, height * 0.06);
  for (const [dx, dy, r] of [[0, 0, 0.06], [-0.04, 0.014, 0.042], [0.042, 0.016, 0.045], [0.012, -0.022, 0.038]]) {
    ctx.beginPath();
    ctx.arc(width * 0.9 + dx * width, platformTop - height * 0.05 + dy * height, r * height, 0, Math.PI * 2);
    ctx.fillStyle = "#2F7A4C";
    ctx.fill();
  }

  // The great white stupa.
  const base = height * 0.83;
  const sw = width * 0.21;
  const cx = width * 0.665;
  const white = ctx.createLinearGradient(cx - sw / 2, 0, cx + sw / 2, 0);
  white.addColorStop(0, "#FFFFFF");
  white.addColorStop(0.55, "#FBF8F0");
  white.addColorStop(1, "#D3CBB9");
  ctx.fillStyle = white;
  roundRectPath(ctx, cx - sw * 0.68, base - height * 0.016, sw * 1.36, height * 0.02, 3 * scale);
  ctx.fill();
  roundRectPath(ctx, cx - sw * 0.58, base - height * 0.033, sw * 1.16, height * 0.019, 3 * scale);
  ctx.fill();
  roundRectPath(ctx, cx - sw * 0.46, base - height * 0.047, sw * 0.92, height * 0.016, 3 * scale);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - sw * 0.46, base - height * 0.045);
  ctx.bezierCurveTo(cx - sw * 0.5, base - height * 0.15, cx - sw * 0.3, base - height * 0.2, cx - sw * 0.22, base - height * 0.206);
  ctx.lineTo(cx + sw * 0.22, base - height * 0.206);
  ctx.bezierCurveTo(cx + sw * 0.3, base - height * 0.2, cx + sw * 0.5, base - height * 0.15, cx + sw * 0.46, base - height * 0.045);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#F4EFE3";
  ctx.fillRect(cx - sw * 0.12, base - height * 0.234, sw * 0.24, height * 0.03);
  ctx.beginPath();
  ctx.moveTo(cx - sw * 0.075, base - height * 0.234);
  ctx.lineTo(cx, base - height * 0.315);
  ctx.lineTo(cx + sw * 0.075, base - height * 0.234);
  ctx.closePath();
  const spire = ctx.createLinearGradient(cx - sw * 0.08, 0, cx + sw * 0.08, 0);
  spire.addColorStop(0, "#F4D57A");
  spire.addColorStop(0.5, "#D5A021");
  spire.addColorStop(1, "#A97914");
  ctx.fillStyle = spire;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, base - height * 0.322, 5.5 * scale, 0, Math.PI * 2);
  ctx.fillStyle = GOLD_DEEP;
  ctx.fill();

  // Prayer flags.
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = 1.6 * scale;
  ctx.beginPath();
  ctx.moveTo(width * 0.30, height * 0.5);
  ctx.quadraticCurveTo(width * 0.41, height * 0.58, width * 0.52, height * 0.5);
  ctx.stroke();
  const flagColors = ["#E4483E", "#F2B134", "#2E7D4F", "#2E5FA3", "#FFFFFF", "#E4483E", "#F2B134"];
  for (let i = 0; i < flagColors.length; i += 1) {
    const t = (i + 1) / (flagColors.length + 1);
    const fx = width * 0.30 + width * 0.22 * t;
    const fy = height * 0.5 + Math.sin(t * Math.PI) * height * 0.07;
    ctx.fillStyle = flagColors[i];
    ctx.beginPath();
    ctx.moveTo(fx - 7 * scale, fy);
    ctx.lineTo(fx + 7 * scale, fy);
    ctx.lineTo(fx, fy + 16 * scale);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Lush bodhi leaves framing the corners.
  drawBodhiLeaf(ctx, width * 0.035, height * 0.68, height * 0.44, 3.55, "#8CC97A", "#2E7D4F", "rgba(12, 60, 40, 0.5)");
  drawBodhiLeaf(ctx, width * 0.125, height * 0.34, height * 0.3, 3.95, "#B7DE96", "#3E9B60", "rgba(12, 60, 40, 0.5)");
  drawBodhiLeaf(ctx, width * 0.985, height * 0.64, height * 0.46, 2.75, "#8CC97A", "#1F6E45", "rgba(12, 60, 40, 0.55)");
  drawBodhiLeaf(ctx, width * 0.895, height * 0.32, height * 0.28, 2.4, "#B7DE96", "#3E9B60", "rgba(12, 60, 40, 0.5)");
}

/** One of the three "පුණ්‍යානුමෝදනා!" designs, centred on the header/paper seam. */
function paintTitle(ctx, titleImage, width, headerHeight) {
  const titleW = width * 0.80;
  const ratio = (titleImage.naturalHeight || titleImage.height) / (titleImage.naturalWidth || titleImage.width);
  const titleH = titleW * ratio;
  const titleX = (width - titleW) / 2;
  const titleY = headerHeight - titleH / 2.1;
  ctx.save();
  ctx.shadowColor = "rgba(20, 6, 4, 0.45)";
  ctx.shadowBlur = width * 0.014;
  ctx.shadowOffsetY = width * 0.005;
  ctx.drawImage(titleImage, titleX, titleY, titleW, titleH);
  ctx.restore();
  return { x: titleX, y: titleY, width: titleW, height: titleH };
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

/**
 * Poster geometry for a canvas of the given width; every value scales by
 * width / 1200 so the preview and the final poster are identical. The topic
 * band height is measured, so a two-line topic never collides with the banner.
 */
export function computeLayout(width, { topic, measured }) {
  const height = Math.round(width / ASPECT);
  const s = width / 1200;
  const margin = Math.round(10 * s);
  const header = Math.round(226 * s);
  const paper = { left: margin, top: header - Math.round(28 * s), width: width - margin * 2 };
  const inner = { left: Math.round(54 * s), right: width - Math.round(54 * s) };
  // The title medallion sits across the top of the paper; its lower edge slopes
  // away from the corners, so the strip beside it takes the topic while the
  // main column (banner + placeholder) starts left of that strip.
  const contentTop = header + Math.round(95 * s);
  // The strip between the content area and the footer rule is empty, so the
  // placeholder runs almost down to the footer: the full blessing needs every
  // line it can get inside the frame.
  const contentBottom = height - Math.round(60 * s);
  const gapY = Math.round(18 * s);

  const sideWidth = Math.round(262 * s);
  const sideX = inner.right - sideWidth;

  // Topic band: tucked under the right end of the medallion (whose rounded
  // corner leaves that strip free) and running to the paper edge.
  const topicWidth = Math.round(400 * s);
  const topicX = inner.right - topicWidth;
  // Below the medallion's lower edge, which reaches ~header + 160 at the strip.
  const topicTop = contentTop + Math.round(34 * s);
  let topicBox = null;
  if (topic) {
    const topicSize = measured ? measured.size : TOPIC_FONT_PX;
    const topicLines = measured ? measured.lines.length : 1;
    const bandHeight = Math.round(topicSize * s * 1.2 + (topicLines - 1) * topicSize * s * TOPIC_LINE_FACTOR + 32 * s);
    topicBox = { x: topicX, y: topicTop, width: topicWidth, height: bandHeight };
  }

  const bannerHeight = Math.round(150 * s);
  const cursor = contentTop + bannerHeight + gapY;

  // Main column: everything left of the topic band, with a clear gap.
  const mainRight = topicX - Math.round(24 * s);
  const bannerBox = { x: inner.left, y: contentTop, width: mainRight - inner.left, height: bannerHeight };
  const placeholderBox = { x: inner.left, y: cursor, width: mainRight - inner.left, height: contentBottom - cursor };
  const sideBox = { x: sideX, y: contentTop, width: sideWidth, height: contentBottom - contentTop };
  const donorRadius = Math.round(58 * s);
  const donorBox = {
    x: sideX + sideWidth / 2 - donorRadius,
    y: contentBottom - donorRadius,
    width: donorRadius * 2,
    height: donorRadius * 2
  };

  return {
    width, height, scale: s, margin, header, paper, inner, contentTop, contentBottom,
    topicBox, bannerBox, placeholderBox, sideBox, donorBox,
    region: {
      left: placeholderBox.x / width,
      top: placeholderBox.y / height,
      right: (placeholderBox.x + placeholderBox.width) / width,
      bottom: (placeholderBox.y + placeholderBox.height) / height
    }
  };
}

function layoutFor(width, topic) {
  // The topic is set in the narrow strip beside the title medallion, so its
  // font shrinks until the words fit inside that strip.
  const bandWidth = Math.round(330 * width / 1200);
  const measured = measureTopic(document.createElement("canvas").getContext("2d"), topic || "", bandWidth, 28);
  return { layout: computeLayout(width, { topic, measured }), measured };
}

function paintBackground(ctx, layout) {
  const { width, height, margin, paper, scale } = layout;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, height);
  roundRectPath(ctx, paper.left, paper.top, paper.width, height - paper.top - margin, 14 * scale);
  ctx.save();
  ctx.clip();
  const paperFill = ctx.createLinearGradient(0, paper.top, 0, height);
  paperFill.addColorStop(0, PAPER);
  paperFill.addColorStop(1, PAPER_WARM);
  ctx.fillStyle = paperFill;
  ctx.fillRect(paper.left, paper.top, paper.width, height - paper.top - margin);
  const vignette = ctx.createRadialGradient(width / 2, height * 0.55, width * 0.12, width / 2, height * 0.55, width * 0.8);
  vignette.addColorStop(0, "rgba(255, 255, 255, 0)");
  vignette.addColorStop(1, "rgba(214, 176, 110, 0.2)");
  ctx.fillStyle = vignette;
  ctx.fillRect(paper.left, paper.top, paper.width, height - paper.top - margin);
  ctx.restore();

  // Double gold rule around the paper.
  roundRectPath(ctx, paper.left, paper.top, paper.width, height - paper.top - margin, 14 * scale);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 4 * scale;
  ctx.stroke();
  roundRectPath(ctx, paper.left + 6 * scale, paper.top + 6 * scale, paper.width - 12 * scale, height - paper.top - margin - 12 * scale, 10 * scale);
  ctx.strokeStyle = "rgba(181, 134, 26, 0.45)";
  ctx.lineWidth = 1.5 * scale;
  ctx.stroke();

  // Lotus-bud corner flourishes.
  const corners = [
    [paper.left + 22 * scale, paper.top + 22 * scale, 1, 1],
    [paper.left + paper.width - 22 * scale, paper.top + 22 * scale, -1, 1],
    [paper.left + 22 * scale, height - margin - 22 * scale, 1, -1],
    [paper.left + paper.width - 22 * scale, height - margin - 22 * scale, -1, -1]
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    drawBud(ctx, 0, 0, 30 * scale, GOLD_DEEP);
    ctx.restore();
  }
}

function paintTopic(ctx, layout, topic, measured) {
  const box = layout.topicBox;
  if (!box || !topic) return;
  const s = layout.scale;
  roundRectPath(ctx, box.x, box.y, box.width, box.height, 14 * s);
  ctx.save();
  ctx.shadowColor = "rgba(90, 60, 15, 0.22)";
  ctx.shadowBlur = 16 * s;
  ctx.shadowOffsetY = 3 * s;
  ctx.fillStyle = PAPER;
  ctx.fill();
  ctx.restore();
  const band = ctx.createLinearGradient(box.x, box.y, box.x, box.y + box.height);
  band.addColorStop(0, "rgba(255, 253, 246, 0.98)");
  band.addColorStop(1, "rgba(250, 238, 214, 0.94)");
  ctx.fillStyle = band;
  ctx.fill();
  ctx.strokeStyle = "rgba(213, 160, 33, 0.75)";
  ctx.lineWidth = 1.8 * s;
  ctx.stroke();

  const size = measured.size * s;
  const lineHeight = measured.lineHeight * s;
  const total = measured.lines.length * lineHeight;
  const startBaseline = box.y + (box.height - total) / 2 + (lineHeight + measured.ascent * s) / 2 - size * 0.12;
  // Keep clear of the hollow wheels in the corners.
  const inset = Math.min(box.width * 0.18, 30 * s);
  const cx = box.x + box.width / 2;
  ctx.save();
  roundRectPath(ctx, box.x + inset, box.y, box.width - inset * 2, box.height, 8 * s);
  ctx.clip();
  ctx.font = fontString(size);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = MAROON;
  measured.lines.forEach((line, index) => ctx.fillText(line, cx, startBaseline + index * lineHeight));
  ctx.restore();

  if (box.width > 52 * s) {
    const cy = box.y + box.height / 2;
    drawWheel(ctx, box.x + 13 * s, cy, 7 * s, GOLD_DEEP, 1.2 * s);
    drawWheel(ctx, box.x + box.width - 13 * s, cy, 7 * s, GOLD_DEEP, 1.2 * s);
  }
}

function paintFooter(ctx, layout, measured, topic) {
  const { height, scale: s, paper } = layout;
  const top = layout.contentBottom + Math.round(10 * s);
  const footerHeight = height - layout.margin - top;

  ctx.save();
  roundRectPath(ctx, paper.left + 4 * s, top, paper.width - 8 * s, footerHeight + layout.margin - 4 * s, 12 * s);
  ctx.clip();
  const base = ctx.createLinearGradient(0, top, 0, height);
  base.addColorStop(0, "rgba(255, 247, 228, 0)");
  base.addColorStop(0.5, "rgba(250, 231, 190, 0.9)");
  base.addColorStop(1, "rgba(236, 203, 134, 1)");
  ctx.fillStyle = base;
  ctx.fillRect(paper.left, top, paper.width, footerHeight + layout.margin);

  drawBodhiLeaf(ctx, paper.left + 22 * s, top + footerHeight * 0.95, footerHeight * 1.15, 0.32, "#CDA84F", "#9E7A22", "rgba(120, 88, 20, 0.6)");
  drawBodhiLeaf(ctx, paper.left + paper.width - 22 * s, top + footerHeight * 0.95, footerHeight * 1.15, -0.32, "#CDA84F", "#9E7A22", "rgba(120, 88, 20, 0.6)");
  drawLotus(ctx, paper.left + 4 * s, height - layout.margin - 2 * s, 56 * s);
  drawLotus(ctx, paper.left + paper.width - 4 * s, height - layout.margin - 2 * s, 56 * s);
  ctx.restore();

  const items = footerItems(topic || "", measured);
  const itemSize = Math.max(15 * s, Math.min(26 * s, measured.size * s * 0.52));
  const textY = top + footerHeight * 0.48;
  let widths = items.map((item) => {
    ctx.font = fontString(itemSize, 700);
    return ctx.measureText(item).width;
  });
  const spacing = 24 * s;
  const totalWidth = widths.reduce((sum, value) => sum + value, 0) + spacing * Math.max(0, items.length - 1);
  if (items.length > 1 && totalWidth > paper.width - 140 * s) {
    items.splice(1);
    widths = widths.slice(0, 1);
  }
  const width = widths.reduce((sum, value) => sum + value, 0) + spacing * Math.max(0, items.length - 1);
  let x = paper.left + paper.width / 2 - width / 2;
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = fontString(itemSize, 700);
  items.forEach((item, index) => {
    ctx.fillStyle = MAROON;
    ctx.fillText(item, x + widths[index] / 2, textY);
    x += widths[index];
    if (index < items.length - 1) {
      ctx.fillStyle = GOLD_DEEP;
      ctx.beginPath();
      ctx.arc(x + spacing / 2, textY, 3 * s, 0, Math.PI * 2);
      ctx.fill();
      x += spacing;
    }
  });
  ctx.restore();

  const ruleTop = height - layout.margin - 32 * s;
  const rule = ctx.createLinearGradient(paper.left + 40 * s, 0, paper.left + paper.width - 40 * s, 0);
  rule.addColorStop(0, "rgba(213, 160, 33, 0)");
  rule.addColorStop(0.2, GOLD);
  rule.addColorStop(0.6, "rgba(213, 160, 33, 0.9)");
  rule.addColorStop(0.8, GOLD);
  rule.addColorStop(1, "rgba(213, 160, 33, 0)");
  ctx.fillStyle = rule;
  ctx.fillRect(paper.left + 40 * s, ruleTop, paper.width - 80 * s, 2.4 * s);
  ctx.fillStyle = "rgba(181, 134, 26, 0.7)";
  ctx.fillRect(paper.left + paper.width * 0.3, ruleTop + 6 * s, paper.width * 0.4, 1.4 * s);
  drawFlame(ctx, paper.left + paper.width / 2, ruleTop - 7 * s, 15 * s, GOLD_DEEP);
}

function paintPlaceholder(ctx, layout) {
  const box = layout.placeholderBox;
  const s = layout.scale;
  ctx.save();
  roundRectPath(ctx, box.x, box.y, box.width, box.height, 10 * s);
  const fill = ctx.createLinearGradient(box.x, box.y, box.x, box.y + box.height);
  fill.addColorStop(0, "rgba(255, 254, 249, 0.99)");
  fill.addColorStop(1, "rgba(255, 249, 237, 0.97)");
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.5 * s;
  ctx.stroke();
  ctx.clip();
  ctx.globalAlpha = 0.09;
  drawLotus(ctx, box.x + box.width / 2, box.y + box.height + 30 * s, box.width * 0.2);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = "rgba(213, 160, 33, 0.9)";
  ctx.lineWidth = 2 * s;
  const c = 20 * s;
  const corners = [
    [box.x + 9 * s, box.y + 9 * s, 1, 1],
    [box.x + box.width - 9 * s, box.y + 9 * s, -1, 1],
    [box.x + 9 * s, box.y + box.height - 9 * s, 1, -1],
    [box.x + box.width - 9 * s, box.y + box.height - 9 * s, -1, -1]
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + sy * c);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + sx * c, cy);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Region handed to the image generator: sky, stupa, bunting and the title
 * medallion, i.e. everything above the topic band. Only this strip is covered
 * by the generated art, so the title and the frame stay pixel-identical.
 */
function artGeometry(layout) {
  const s = layout.scale;
  const top = layout.paper.top;
  const bottom = (layout.topicBox ? layout.topicBox.y : layout.bannerBox.y) - 14 * s;
  const box = { x: layout.paper.left, y: Math.round(top), width: layout.paper.width, height: Math.round(bottom - top) };
  return { source: { ...box }, target: { ...box } };
}

/**
 * Poster frame WITHOUT photos: the giant art sent to the image generator. The
 * generator never paints the reference photos itself - they are laid out here
 * so faces stay crisp and faithful.
 */
export async function paintPosterArtwork({ titleImage, topic = "" } = {}) {
  await ensureFont();
  const title = titleImage || await loadTitleImage("title1");
  const width = FINAL_WIDTH;
  const { layout, measured } = layoutFor(width, topic);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d");
  paintBackground(ctx, layout);
  paintSkyArt(ctx, width, layout.header, layout.scale);
  paintTopic(ctx, layout, topic, measured);
  paintFooter(ctx, layout, measured, topic);
  paintPlaceholder(ctx, layout);
  finishPoster(ctx, layout, title);
  return { canvas, layout, measured, art: artGeometry(layout) };
}

/**
 * Full built-in poster. Deterministic and offline. A generated background (if
 * the image API succeeded) covers the sky strip only; everything else - title,
 * topic, photos, placeholder, footer - is drawn here.
 */
export async function paintPoster({
  topic = "",
  titleImage = null,
  sidePhoto = null,
  bannerPhoto = null,
  donorPhoto = null,
  background = null,
  width: requestedWidth = FINAL_WIDTH
} = {}) {
  await ensureFont();
  const title = titleImage || await loadTitleImage("title1");
  const width = Math.max(240, Math.round(requestedWidth));
  const { layout, measured } = layoutFor(width, topic);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  paintBackground(ctx, layout);
  paintSkyArt(ctx, width, layout.header, layout.scale);
  if (background) {
    const geo = artGeometry(layout);
    ctx.save();
    roundRectPath(ctx, geo.target.x, geo.target.y, geo.target.width, geo.target.height, 10 * layout.scale);
    ctx.clip();
    drawFittedImage(ctx, background, geo.target.x, geo.target.y, geo.target.width, geo.target.height, "cover", 0.5);
    ctx.restore();
  }
  paintTitle(ctx, title, width, layout.header);
  paintFooter(ctx, layout, measured, topic);

  if (bannerPhoto) drawFramedPhoto(ctx, bannerPhoto, layout.bannerBox, { radius: 14 * layout.scale, line: 3 * layout.scale });
  if (sidePhoto) drawFramedPhoto(ctx, sidePhoto, layout.sideBox, { radius: 16 * layout.scale, line: 3 * layout.scale });
  if (donorPhoto) drawDonorMedallion(ctx, donorPhoto, layout.donorBox);

  paintPlaceholder(ctx, layout);
  // The topic band sits under the title on top of the side photo, then the
  // title medallion last so nothing can ever cover it.
  paintTopic(ctx, layout, topic, measured);
  finishPoster(ctx, layout, title);
  return { canvas, layout, region: layout.region, measured };
}

/**
 * The title medallion is painted last so nothing - topic band, photos or the
 * placeholder - can ever cover it; it keeps its place above the placeholder.
 */
function finishPoster(ctx, layout, title) {
  paintTitle(ctx, title, layout.width, layout.header);
}

export function posterAspect() {
  return ASPECT;
}
