/**
 * Buddhist-vibe template generator.
 *
 * The template itself is designed by a free image-generation API (imagegen.js):
 * a Buddhist painting made from the reference photos. This module lays that
 * painting out as the hero of the sheet - with the reference photos composed
 * into it - and then draws the parts that must stay faithful and crisp:
 * the "පුණ්‍යානුමෝදනා!" title (assets/title1-3.png) right above an empty
 * placeholder, the event topic inside the top of that placeholder, and the
 * donor portrait as an integrated medallion.
 *
 * Layout (top to bottom):
 *   hero painting (+ reference photos + soft paper fade)
 *   -> title artwork (above the placeholder, as asked)
 *   -> placeholder [ topic (centred) / blessing text ]
 *   -> footer
 *
 * Without a generated painting (offline / rate limited) the very same layout is
 * painted locally, so the app still works and produces the same poster.
 *
 * Photo slots:
 *   banner  - primary reference, the main photo in the painting
 *   side    - secondary reference, an inset card in the painting
 *   donor   - circular medallion of the donor photo (reference #1)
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
/** Aspect ratio of every title artwork in assets (1331 x 319). */
const TITLE_ASPECT = 319 / 1331;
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

/**
 * A reference photo framed like a pressed keepsake in the painting: a cream mat
 * with a gold rule, lotus wheels in the corners and a soft shadow underneath.
 */
function drawFramedPhoto(ctx, image, box, { radius = 16, line = 3, fit = "cover" } = {}) {
  const x = Math.round(box.x);
  const y = Math.round(box.y);
  const width = Math.max(1, Math.round(box.width));
  const height = Math.max(1, Math.round(box.height));
  const s = Math.max(0.5, Math.min(width, height) / 300);

  // Drop shadow + mat.
  ctx.save();
  roundRectPath(ctx, x, y, width, height, radius);
  ctx.shadowColor = "rgba(40, 20, 6, 0.3)";
  ctx.shadowBlur = 22 * s;
  ctx.shadowOffsetY = 7 * s;
  ctx.fillStyle = PAPER;
  ctx.fill();
  ctx.restore();
  const mat = ctx.createLinearGradient(x, y, x + width, y + height);
  mat.addColorStop(0, "#FFFDF6");
  mat.addColorStop(1, "#F5E6C9");
  ctx.fillStyle = mat;
  roundRectPath(ctx, x, y, width, height, radius);
  ctx.fill();

  // The photo itself, inset by the mat.
  const inset = Math.max(6, Math.round(Math.min(width, height) * 0.035));
  const inner = { x: x + inset, y: y + inset, width: width - inset * 2, height: height - inset * 2 };
  ctx.save();
  roundRectPath(ctx, inner.x, inner.y, inner.width, inner.height, Math.max(2, radius - inset / 2));
  ctx.clip();
  ctx.fillStyle = "#EBD9B6";
  ctx.fillRect(inner.x, inner.y, inner.width, inner.height);
  if (image) {
    drawFittedImage(ctx, image, inner.x, inner.y, inner.width, inner.height, fit);
  } else {
    drawWheel(ctx, inner.x + inner.width / 2, inner.y + inner.height / 2, Math.min(inner.width, inner.height) * 0.16, "rgba(181, 134, 26, 0.55)", Math.max(1.5, height * 0.006));
  }
  ctx.restore();

  // Double gold rule.
  roundRectPath(ctx, inner.x - 0.5 * line, inner.y - 0.5 * line, inner.width + line, inner.height + line, Math.max(2, radius - inset / 2 + 2));
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = line;
  ctx.stroke();
  roundRectPath(ctx, x + line / 2, y + line / 2, width - line, height - line, radius);
  ctx.strokeStyle = "rgba(181, 134, 26, 0.75)";
  ctx.lineWidth = Math.max(1, line * 0.6);
  ctx.stroke();

  // Corner wheels.
  const r = Math.max(4, 9 * s);
  drawWheel(ctx, x + inset + r + 4 * s, y + inset + r + 4 * s, r, GOLD_DEEP, Math.max(1, 1.2 * s));
  drawWheel(ctx, x + width - inset - r - 4 * s, y + inset + r + 4 * s, r, GOLD_DEEP, Math.max(1, 1.2 * s));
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

/**
 * The chosen "පුණ්‍යානුමෝදනා!" artwork, sized to the layout's title box: the
 * width fits the box and the height follows the artwork's own ratio, so every
 * variant keeps its proportions and stays centred above the placeholder.
 */
function paintTitle(ctx, titleImage, layout) {
  const box = layout.titleBox;
  const ratio = (titleImage.naturalHeight || titleImage.height) / (titleImage.naturalWidth || titleImage.width);
  const width = Math.min(box.width, box.height / ratio);
  const height = width * ratio;
  const x = box.x + (box.width - width) / 2;
  const y = box.y + (box.height - height) / 2;
  ctx.save();
  ctx.shadowColor = "rgba(20, 6, 4, 0.35)";
  ctx.shadowBlur = layout.width * 0.009;
  ctx.shadowOffsetY = layout.width * 0.003;
  ctx.drawImage(titleImage, x, y, width, height);
  ctx.restore();
  return { x, y, width, height };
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
  // The hero strip is the template: the AI-generated Buddhist painting, with the
  // reference photos laid into it. The title comes right below it, directly
  // above the placeholder (as asked), and the blessing lives in the placeholder.
  const heroHeight = Math.round(470 * s);
  const hero = { x: 0, y: 0, width, height: heroHeight };
  const paper = { left: margin, top: heroHeight - Math.round(18 * s), width: width - margin * 2 };
  const inner = { left: Math.round(54 * s), right: width - Math.round(54 * s) };

  // Title artwork sits between the hero and the placeholder, centred.
  const titleWidth = Math.round(width * 0.62);
  const titleRatio = TITLE_ASPECT;
  const titleHeight = titleWidth * titleRatio;
  const titleY = heroHeight + Math.round(16 * s);
  const titleBox = { x: Math.round((width - titleWidth) / 2), y: titleY, width: titleWidth, height: titleHeight };

  // Placeholder: one clean, empty frame under the title. The topic is drawn
  // inside its top and the blessing text goes below the topic.
  const placeholderTop = Math.round(titleY + titleHeight + 10 * s);
  const contentBottom = height - Math.round(78 * s);
  const placeWidth = inner.right - inner.left;
  const placeholderBox = {
    x: inner.left,
    y: placeholderTop,
    width: placeWidth,
    height: contentBottom - placeholderTop
  };

  let topicBox = null;
  if (topic) {
    const topicSize = measured ? measured.size : TOPIC_FONT_PX;
    const topicLines = measured ? measured.lines.length : 1;
    const bandHeight = Math.round(topicSize * s * 1.2 + (topicLines - 1) * topicSize * s * TOPIC_LINE_FACTOR + 34 * s);
    const top = placeholderTop + Math.round(26 * s);
    topicBox = {
      x: placeholderBox.x + Math.round(28 * s),
      y: top,
      width: placeWidth - Math.round(56 * s),
      height: bandHeight
    };
  }

  // Reference photos live inside the hero: the wide one as the main painting and
  // the other as an inset card.
  const bannerBox = { x: Math.round(width * 0.06), y: Math.round(34 * s), width: Math.round(width * 0.56), height: Math.round(heroHeight - 68 * s) };
  const sideWidth = Math.round(width * 0.30);
  const sideBox = {
    x: width - sideWidth - Math.round(width * 0.05),
    y: Math.round(heroHeight * 0.34),
    width: sideWidth,
    height: Math.round(heroHeight * 0.5)
  };
  // The donor medallion is part of the template artwork (bottom-right of the
  // paper), so the portrait is already integrated and never uploaded separately.
  const donorRadius = Math.round(62 * s);
  const donorBox = {
    x: paper.left + paper.width - Math.round(40 * s) - donorRadius * 2,
    y: contentBottom - donorRadius - Math.round(6 * s),
    width: donorRadius * 2,
    height: donorRadius * 2
  };

  return {
    width, height, scale: s, margin, heroHeight, hero, paper, inner,
    titleBox, topicBox, placeholderBox, bannerBox, sideBox, donorBox,
    contentBottom,
    region: {
      left: placeholderBox.x / width,
      top: placeholderBox.y / height,
      right: (placeholderBox.x + placeholderBox.width) / width,
      bottom: (placeholderBox.y + placeholderBox.height) / height
    }
  };
}

function layoutFor(width, topic) {
  // The topic sits inside the top of the placeholder, so it is measured for the
  // placeholder width and shrinks until it fits a line or two.
  const bandWidth = Math.round(990 * width / 1200);
  const measured = measureTopic(document.createElement("canvas").getContext("2d"), topic || "", bandWidth, 33);
  return { layout: computeLayout(width, { topic, measured }), measured };
}

/** Warm paper under everything; the hero painting is laid over its top. */
function paintBackground(ctx, layout) {
  const { width, height, paper, scale } = layout;
  ctx.fillStyle = PAPER_WARM;
  ctx.fillRect(0, 0, width, height);
  roundRectPath(ctx, paper.left, paper.top, paper.width, height - paper.top - layout.margin, 14 * scale);
  ctx.save();
  ctx.clip();
  const paperFill = ctx.createLinearGradient(0, paper.top, 0, height);
  paperFill.addColorStop(0, PAPER);
  paperFill.addColorStop(0.55, PAPER);
  paperFill.addColorStop(1, PAPER_WARM);
  ctx.fillStyle = paperFill;
  ctx.fillRect(paper.left, paper.top, paper.width, height - paper.top - layout.margin);
  ctx.restore();
}

/** Gold double rule and lotus-bud corners: the sheet's own frame. */
function paintFrame(ctx, layout) {
  const { height, paper, scale } = layout;
  roundRectPath(ctx, paper.left, paper.top, paper.width, height - paper.top - layout.margin, 14 * scale);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 4 * scale;
  ctx.stroke();
  roundRectPath(ctx, paper.left + 6 * scale, paper.top + 6 * scale, paper.width - 12 * scale, height - paper.top - layout.margin - 12 * scale, 10 * scale);
  ctx.strokeStyle = "rgba(181, 134, 26, 0.45)";
  ctx.lineWidth = 1.5 * scale;
  ctx.stroke();

  const corners = [
    [paper.left + 22 * scale, paper.top + 22 * scale, 1, 1],
    [paper.left + paper.width - 22 * scale, paper.top + 22 * scale, -1, 1],
    [paper.left + 22 * scale, height - layout.margin - 22 * scale, 1, -1],
    [paper.left + paper.width - 22 * scale, height - layout.margin - 22 * scale, -1, -1]
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    drawBud(ctx, 0, 0, 30 * scale, GOLD_DEEP);
    ctx.restore();
  }
}

/**
 * The hero: the template's painting. The generated Buddhist scene fills the
 * strip, the reference photos are composed into it (crisp, as uploaded) and its
 * bottom melts into the parchment so the title below reads cleanly.
 */
function paintHero(ctx, layout, background) {
  const { width, heroHeight, scale: s } = layout;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, heroHeight);
  ctx.clip();

  if (background) {
    drawFittedImage(ctx, background, 0, 0, width, heroHeight, "cover", 0.5);
    // A generated painting is usually photographic and busy; a warm wash and a
    // slight dim keep the reference photos and the title readable over it.
    ctx.fillStyle = "rgba(255, 246, 228, 0.16)";
    ctx.fillRect(0, 0, width, heroHeight);
    const shade = ctx.createLinearGradient(0, 0, 0, heroHeight);
    shade.addColorStop(0, "rgba(60, 24, 10, 0.14)");
    shade.addColorStop(0.6, "rgba(60, 24, 10, 0.03)");
    shade.addColorStop(1, "rgba(60, 24, 10, 0)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, heroHeight);
  } else {
    // Local fallback: the painted Buddhist scene, so the sheet never looks bare.
    paintSkyArt(ctx, width, heroHeight, s);
    // Soften it so the photos and title stay readable.
    ctx.fillStyle = "rgba(255, 246, 228, 0.28)";
    ctx.fillRect(0, 0, width, heroHeight);
  }

  // Melt the painting into the parchment, with a gold hairline as the seam.
  const fade = Math.round(heroHeight * 0.42);
  const melt = ctx.createLinearGradient(0, heroHeight - fade, 0, heroHeight);
  melt.addColorStop(0, "rgba(255, 249, 238, 0)");
  melt.addColorStop(0.55, "rgba(255, 250, 241, 0.72)");
  melt.addColorStop(1, "rgba(255, 253, 246, 1)");
  ctx.fillStyle = melt;
  ctx.fillRect(0, heroHeight - fade, width, fade);

  // The free image service stamps a small badge in the bottom-right corner of
  // whatever it returns; the same parchment melt covers it, so the template
  // stays pure artwork.
  const corner = ctx.createRadialGradient(
    width, heroHeight, 0,
    width, heroHeight, Math.max(width * 0.26, heroHeight * 0.55)
  );
  corner.addColorStop(0, "rgba(255, 252, 244, 0.96)");
  corner.addColorStop(0.55, "rgba(255, 250, 239, 0.72)");
  corner.addColorStop(1, "rgba(255, 250, 239, 0)");
  ctx.fillStyle = corner;
  ctx.fillRect(width * 0.55, heroHeight * 0.4, width * 0.45, heroHeight * 0.6);
  ctx.restore();
}

/** Reference photos, framed like pressed keepsakes inside the painting. */
function paintHeroPhotos(ctx, layout, { bannerPhoto, sidePhoto }) {
  if (bannerPhoto) {
    drawFramedPhoto(ctx, bannerPhoto, layout.bannerBox, { radius: 18 * layout.scale, line: 4 * layout.scale });
  }
  if (sidePhoto) {
    drawFramedPhoto(ctx, sidePhoto, layout.sideBox, { radius: 16 * layout.scale, line: 4 * layout.scale });
  }
}

/**
 * The event topic: a centred heading at the top of the placeholder, under the
 * title. A gold hairline with two wheels separates it from the blessing text,
 * so the paragraph below still reads as the body of the card.
 */
function paintTopic(ctx, layout, topic, measured) {
  const box = layout.topicBox;
  if (!box || !topic) return;
  const s = layout.scale;
  const size = measured.size * s;
  const lineHeight = measured.lineHeight * s;
  const total = measured.lines.length * lineHeight;
  const startBaseline = box.y + (box.height + lineHeight) / 2 - size * 0.12;
  const cx = box.x + box.width / 2;
  ctx.save();
  ctx.font = fontString(size);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = MAROON;
  measured.lines.forEach((line, index) => ctx.fillText(line, cx, startBaseline + index * lineHeight));
  ctx.restore();

  // Hairline with a lotus wheel on either side, under the heading.
  const ruleY = box.y + box.height - Math.round(4 * s);
  const half = Math.round(box.width * 0.26);
  const rule = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
  rule.addColorStop(0, "rgba(213, 160, 33, 0)");
  rule.addColorStop(0.5, "rgba(181, 134, 26, 0.95)");
  rule.addColorStop(1, "rgba(213, 160, 33, 0)");
  ctx.fillStyle = rule;
  ctx.fillRect(cx - half, ruleY, half * 2, 1.8 * s);
  drawWheel(ctx, cx - half - 14 * s, ruleY + 1 * s, 6.5 * s, GOLD_DEEP, 1.2 * s);
  drawWheel(ctx, cx + half + 14 * s, ruleY + 1 * s, 6.5 * s, GOLD_DEEP, 1.2 * s);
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
  ctx.globalAlpha = 0.07;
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
 * Poster frame WITHOUT photos: the full sheet with the locally painted hero
 * and without the reference photos. Used to check the artwork geometry.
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
  paintHero(ctx, layout);
  paintFrame(ctx, layout);
  paintTitle(ctx, title, layout);
  paintFooter(ctx, layout, measured, topic);
  paintPlaceholder(ctx, layout);
  paintTopic(ctx, layout, topic, measured);
  finishPoster(ctx, layout, title);
  return { canvas, layout, measured };
}

/**
 * Full built-in poster. The template's own painting is used when the image
 * API produced one (it fills the hero strip); the reference photos are laid
 * out in that hero and the title, topic, placeholder and footer are drawn on
 * top, so the text stays crisp and faithful.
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
  paintHero(ctx, layout, background);
  paintHeroPhotos(ctx, layout, { bannerPhoto, sidePhoto });
  paintFrame(ctx, layout);
  paintTitle(ctx, title, layout);
  paintFooter(ctx, layout, measured, topic);
  paintPlaceholder(ctx, layout);
  // The topic is the top of the placeholder (as asked), so it is drawn after
  // the placeholder to be centred inside it; the blessing text below it is
  // fitted by render.js.
  paintTopic(ctx, layout, topic, measured);
  // The donor portrait is part of the template and sits above the sheet, so it
  // is never hidden by the placeholder.
  if (donorPhoto) drawDonorMedallion(ctx, donorPhoto, layout.donorBox);
  finishPoster(ctx, layout, title);
  return { canvas, layout, region: layout.region, measured };
}

/**
 * The title is painted last so nothing - topic, photos or the placeholder -
 * can ever cover it; it keeps its place above the placeholder.
 */
function finishPoster(ctx, layout, title) {
  paintTitle(ctx, title, layout);
}

export function posterAspect() {
  return ASPECT;
}

/* ------------------------------------------------------------------ */
/* Generated (ChatGPT) sheets                                          */
/* ------------------------------------------------------------------ */

/**
 * The heading band of a generated sheet: the event topic centred at the top of
 * the detected placeholder, with a short gold hairline underneath, in the same
 * maroon as the built-in poster. The blessing is fitted below it by render.js.
 *
 * @returns {{height:number, size:number, lines:number}}
 */
const AI_TOPIC_WEIGHT = 700;
const AI_TOPIC_MAX_LINES = 2;

export function measureAiTopic(ctx, topic, maxWidth, startSize) {
  let size = Math.max(18, Math.round(startSize));
  let lines = wrapText(ctx, topic, size, maxWidth);
  while (lines.length > AI_TOPIC_MAX_LINES && size > 18) {
    size -= 2;
    lines = wrapText(ctx, topic, size, maxWidth);
  }
  ctx.font = fontString(size, AI_TOPIC_WEIGHT);
  const m = metrics(ctx, size, AI_TOPIC_WEIGHT);
  return { size, lines: lines.length ? lines : [""], lineHeight: m.lineHeight, ascent: m.ascent };
}

/**
 * Paint the topic heading at the top of the generated placeholder.
 *
 * Alignment: `middle` puts the heading in an empty panel's middle (nothing else
 * lives there). When the sheet has photographic content close beneath the
 * placeholder top, `top` starts the heading a little lower to keep the photo
 * unobstructed.
 */
export function paintAiTopic(ctx, region, topic, { width, height, align = "middle", backdrop = false }) {
  if (!topic || !region) return { height: 0, size: 0, lines: 0 };
  const padX = Math.round(width * 0.03) + Math.round((region.right - region.left) * width * 0.03);
  const left = region.left * width + padX;
  const right = region.right * width - padX;
  const panelTop = region.top * height;
  const panelHeight = (region.bottom - region.top) * height;
  const bandWidth = Math.max(120, right - left);

  const startSize = Math.round(Math.min(width, panelHeight) * 0.055);
  const measured = measureAiTopic(ctx, topic, bandWidth, startSize);
  const bandHeight = Math.round(measured.lineHeight * measured.lines.length + measured.size * 0.55);
  // An empty panel: the heading is centred in its upper third region. Dark
  // content underneath gets a little clearance so photos stay clean.
  const offset = align === "middle"
    ? Math.round(panelHeight * 0.06)
    : Math.round(panelHeight * 0.03);
  const top = panelTop + offset;
  const cx = (left + right) / 2;

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = fontString(measured.size, AI_TOPIC_WEIGHT);
  const leading = (measured.lineHeight - (measured.ascent + measured.size * 0.28)) / 2;
  let baseline = top + leading + measured.ascent;
  measured.lines.forEach((line) => {
    if (backdrop) {
      // Soft cream glow behind each line so the heading reads on busy art.
      const metricsLine = ctx.measureText(line);
      const glow = ctx.createLinearGradient(cx - metricsLine.width / 2 - 40, 0, cx + metricsLine.width / 2 + 40, 0);
      glow.addColorStop(0, "rgba(255, 251, 242, 0)");
      glow.addColorStop(0.12, "rgba(255, 251, 242, 0.72)");
      glow.addColorStop(0.88, "rgba(255, 251, 242, 0.72)");
      glow.addColorStop(1, "rgba(255, 251, 242, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(cx - metricsLine.width / 2 - 40, baseline - measured.ascent - 6, metricsLine.width + 80, measured.ascent + 6 + measured.size * 0.34);
    }
    ctx.fillStyle = MAROON;
    ctx.fillText(line, cx, baseline);
    baseline += measured.lineHeight;
  });
  ctx.restore();

  // Hairline with a lotus wheel on each side, under the heading.
  const ruleY = top + bandHeight;
  const half = Math.round(bandWidth * 0.18);
  const rule = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
  rule.addColorStop(0, "rgba(213, 160, 33, 0)");
  rule.addColorStop(0.5, "rgba(181, 134, 26, 0.92)");
  rule.addColorStop(1, "rgba(213, 160, 33, 0)");
  ctx.fillStyle = rule;
  ctx.fillRect(cx - half, ruleY, half * 2, Math.max(1, width * 0.0016));
  drawWheel(ctx, cx - half - 12 * (width / 1200), ruleY + 1, 6 * (width / 1200), GOLD_DEEP, 1.1 * (width / 1200));
  drawWheel(ctx, cx + half + 12 * (width / 1200), ruleY + 1, 6 * (width / 1200), GOLD_DEEP, 1.1 * (width / 1200));

  const s = width / 1200;
  return {
    height: (bandHeight + 10 * s) / height,
    size: measured.size,
    lines: measured.lines.length
  };
}
