/**
 * Optional image-generation step.
 *
 * The template's hero painting comes from a free, keyless text-to-image API
 * (Pollinations), described from the reference photos. The app composes the rest
 * of the sheet locally (poster.js): the title artwork, the empty placeholder,
 * the topic and the reference photos, so the blessing text can always be fitted
 * and faces stay faithful.
 *
 * The API is free and public, so it is rate limited (one image per ~45 s per
 * IP) and may be down. Every failure resolves quickly to `null` and the caller
 * silently keeps the locally painted template.
 */

import { loadImage } from "./render.js";

const ENDPOINT = "https://image.pollinations.ai/prompt/";
const SEED_CACHE_KEY = "pnm.web.genSeed";
const FIRST_TIMEOUT_MS = 14000;
const SECOND_TIMEOUT_MS = 24000;

const STYLE_PRESETS = {
  serene: "serene golden sunrise, soft watercolor with warm airbrush glow",
  watercolor: "lush traditional Sri Lankan watercolour painting, fine gold linework",
  dawn: "tranquil dawn, soft pastel sky, gentle luminous morning mist",
  festive: "festive vibrant Buddhist temple celebration, rich saturated colours"
};

export const STYLE_OPTIONS = [
  { id: "serene", label: "සන්සුන් අහස" },
  { id: "watercolor", label: "ජලවර්ණ" },
  { id: "dawn", label: "අරුණෝදය" },
  { id: "festive", label: "උත්සව අලංකාර" }
];

export const COVERAGE_OPTIONS = [
  { id: "header", label: "ශීර්ෂය පමණක්" },
  { id: "full", label: "සම්පූර්ණ කොටස" }
];

const PHOTO_HINTS = {
  bodhi: "a sacred Bodhi tree (Ficus religiosa) with heart-shaped leaves and hanging prayer flags",
  stupa: "a majestic white dagoba stupa with its golden spire and lotus-petal terraces",
  buddha: "a serene golden Buddha statue meditating under a Bodhi tree",
  lotus: "pink lotus blossoms on calm water",
  temple: "a traditional Sri Lankan temple with red terracotta roofs and sandy courtyard",
  offering: "devotees carrying lotus flowers and oil lamps",
  monks: "a procession of Buddhist monks in saffron robes",
  flags: "long strings of Buddhist prayer flags against a blue sky",
  leaves: "fresh green peepal leaves catching the morning light",
  water: "a calm pond reflecting the sky",
  general: "peaceful Sri Lankan Buddhist temple scenery"
};

/**
 * Describe the reference photos so the scene can include the right motifs.
 * Japanese net-print colour tetrads catch the dominant hue of each photo.
 */
export async function analyzeReference(image) {
  const width = 72;
  const height = Math.max(1, Math.round(width * ((image.naturalHeight || image.height) / (image.naturalWidth || image.width))));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width, height);
  let data;
  try {
    data = ctx.getImageData(0, 0, width, height).data;
  } catch (error) {
    return { hints: [], palette: [] };
  }
  const buckets = new Map();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    total += 1;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max < 40) { add(buckets, "general", 0.6); continue; }
    const saturation = (max - min) / max;
    if (saturation < 0.16 && max > 200) { add(buckets, "general", 0.4); continue; }
    if (saturation < 0.22) { add(buckets, "stupa", 0.7); continue; }
    const hue = rgbToHue(r, g, b);
    if (hue >= 60 && hue < 165) add(buckets, "bodhi", 1.2);
    else if (hue >= 25 && hue < 60) add(buckets, max > 200 && min > 120 ? "stupa" : "buddha", 1.2);
    else if (hue >= 0 && hue < 25) add(buckets, min > 90 ? "temple" : "buddha", 1);
    else if (hue >= 165 && hue < 265) add(buckets, "sky", 0.8);
    else add(buckets, "lotus", 1);
  }
  void total;
  const ranked = [...buckets.entries()].sort((a, b) => b[1] - a[1]).map((entry) => entry[0]);
  const hints = ranked.filter((key) => key !== "sky").slice(0, 2);
  const palette = dominantColors(data).slice(0, 4);
  return { hints, palette };
}

function add(buckets, key, value) {
  buckets.set(key, (buckets.get(key) || 0) + value);
}

function rgbToHue(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (!delta) return 0;
  let hue;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  hue *= 60;
  return hue < 0 ? hue + 360 : hue;
}

function dominantColors(data) {
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const entry = bins.get(key) || { r: 0, g: 0, b: 0, n: 0 };
    entry.r += data[i];
    entry.g += data[i + 1];
    entry.b += data[i + 2];
    entry.n += 1;
    bins.set(key, entry);
  }
  return [...bins.values()]
    .sort((a, b) => b.n - a.n)
    .map((entry) => [Math.round(entry.r / entry.n), Math.round(entry.g / entry.n), Math.round(entry.b / entry.n)]);
}

/** English scene sentence for the template's hero painting. */
export function buildScene(analyses, { full = false } = {}) {
  const hints = new Set();
  for (const analysis of analyses) {
    for (const hint of analysis.hints) hints.add(hint);
  }
  if (!hints.size) hints.add("stupa");
  if (hints.has("stupa") || hints.has("bodhi")) hints.add("flags");
  const subjects = [...hints].slice(0, 3).map((key) => PHOTO_HINTS[key] || PHOTO_HINTS.general);
  const base = subjects.join(", with ");
  const background = full
    ? "the scene continues softly behind a large cream parchment panel, and at the bottom a border of pink lotus flowers and bodhi leaves"
    : "wide panoramic banner composition; the lower third softens into warm cream parchment paper";
  return base + ", " + background;
}

export function buildPrompt({ scene, style = "serene" }) {
  return [
    "Beautiful Buddhist temple artwork for a Sri Lankan merit-donation card template.",
    "Scene: " + scene + ".",
    "Style: " + (STYLE_PRESETS[style] || STYLE_PRESETS.serene) + ", symmetrical composition with the main subject in the middle, tasteful gold accents, deep maroon and gold palette, warm sunlight, rich detail, wide hero banner.",
    "Absolutely no text, no letters, no words, no numbers, no logo, no watermark, no signature, no border frame, no empty boxes, no blank panels, no mockup.",
    "No people close up."
  ].join(" ");
}

function nextSeed() {
  const seed = Math.floor(Math.random() * 900000) + 1000;
  try {
    localStorage.setItem(SEED_CACHE_KEY, String(seed));
  } catch (error) {
    // Seeds are optional.
  }
  return seed;
}

function loadWithTimeout(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      image.src = "";
      reject(new Error("timeout"));
    }, timeoutMs);
    image.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (!image.naturalWidth || !image.naturalHeight) {
        reject(new Error("empty image"));
        return;
      }
      resolve(image);
    };
    image.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new Error("load failed"));
    };
    image.crossOrigin = "anonymous";
    image.src = url;
  });
}

/** The API's public throttle lasts about this long; the UI offers a retry after it. */
export const THROTTLE_HINT_MS = 45000;
/** A request that fails instantly was throttled, so retrying at once is useless. */
const RETRY_AFTER_MS = 5000;

/**
 * Ask the free API for the template's hero painting.
 *
 * The public endpoint throttles bursts (it answers 402/503 for a while), so one
 * request is made per attempt and the caller retries later rather than hammering
 * it. Every failure resolves to `null` - the app then paints the same template
 * locally, which is why the poster never breaks.
 *
 * @returns {Promise<Image|null>} null when offline, throttled or unavailable.
 */
export async function generateBackground({ scene, style, width, height, signal }) {
  const started = Date.now();
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const prompt = buildPrompt({ scene, style });
  // The service caps free requests at 1024 wide; a 2:1 banner is plenty for the
  // hero strip and stays sharp once painted at 1600 px.
  const w = Math.max(256, Math.min(1024, Math.round(width / 8) * 8));
  const h = Math.max(256, Math.min(512, Math.round(height / 8) * 8));
  const seed = nextSeed();
  const url = ENDPOINT + encodeURIComponent(prompt) +
    "?width=" + w + "&height=" + h + "&seed=" + seed + "&nologo=true&model=flux&safe=true";

  const abortable = (promise) => Promise.race([
    promise,
    new Promise((resolve, reject) => {
      if (!signal) return;
      if (signal.aborted) reject(new Error("aborted"));
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  ]);

  try {
    return await abortable(loadWithTimeout(url, FIRST_TIMEOUT_MS));
  } catch (error) {
    if (error && error.message === "aborted") return null;
  }
  // A slow slot (the service can queue) gets one more chance; a throttle
  // (402/503) means the caller should simply try again later.
  if (Date.now() - started < RETRY_AFTER_MS) {
    try {
      return await abortable(loadWithTimeout(url, SECOND_TIMEOUT_MS));
    } catch (error) {
      return null;
    }
  }
  return null;
}

/** Load the generated image from a data/object URL (used after caching). */
export async function imageFromSource(source) {
  return loadImage(source);
}
