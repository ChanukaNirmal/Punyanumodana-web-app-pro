/**
 * The design brief sent to the OpenAI GPT Image model through Puter.js, and
 * the call that runs it.
 *
 * Images sent to the model, in this order:
 *
 *   Image 1 - the STYLE reference: the "Golden Merit" poster (assets/golden-style-ref.jpg).
 *             The model recreates its layout, lighting and ornaments.
 *   Image 2 - the donor's photograph (Ref 1)            (optional if Ref 2 is given)
 *   Image 3 - the photograph of the meritorious activity (Ref 2)   (optional)
 *
 * At least one of the two user photographs is required. The app only types the
 * blessing paragraph into the empty ivory panel the artwork reserves; nothing
 * of the artwork is painted by the browser.
 *
 * Why this is free: Puter.js runs the OpenAI model on the *user's own* Puter
 * allowance ("user-pays"), so the app owner needs no key and gets no bill. A
 * sheet is therefore generated at "medium" quality by default (cheap enough to
 * fit the free monthly allowance); the old "xhigh/max" tiers used many times
 * more credits and were the usual reason a free account ran dry.
 */

import { loadPuter, puterSignIn, puterUser, PuterError } from "./puter.js";
import { GOLDEN_STYLE_REF_URL } from "./golden.js";

/** OpenAI's GPT Image models, as exposed by Puter (provider-prefixed ids). */
export const IMAGE_MODELS = Object.freeze([
  { id: "openai:gpt-image-2.6-flare", label: "GPT Image 2.6 · Flare (වේගවත්)" },
  { id: "openai:gpt-image-2.6-sunburst", label: "GPT Image 2.6 · Sunburst (වැඩි විස්තර)" },
  { id: "openai:gpt-image-2.5-flare", label: "GPT Image 2.5 · Flare" },
  { id: "openai:gpt-image-2", label: "GPT Image 2" }
]);

export const DEFAULT_IMAGE_MODEL = IMAGE_MODELS[0].id;

/** Last-resort model when the chosen one is unavailable. */
const FALLBACK_MODEL = "openai:gpt-image-2.5-flare";

/** Quality tiers, cheapest first. "medium" is the default: sharp enough for A4, light on credits. */
export const IMAGE_QUALITIES = Object.freeze([
  { id: "low", label: "Low · ඉක්මන් / අඩුම credits" },
  { id: "medium", label: "Medium · සමබර (නිර්දේශිත)" },
  { id: "high", label: "High · වැඩි විස්තර" }
]);

export const DEFAULT_IMAGE_QUALITY = "medium";

export function isKnownModel(id) {
  return IMAGE_MODELS.some((item) => item.id === id);
}

export function isKnownQuality(id) {
  return IMAGE_QUALITIES.some((item) => item.id === id);
}

/**
 * The brief. It describes the reference poster region by region so the model
 * reproduces the same design, and keeps every writing area empty.
 */
function composeBasePrompt(referenceCount) {
  const two = referenceCount >= 2;
  const photoLine = two
    ? "Image 2 is the donor's photograph and Image 3 is the photograph of the meritorious activity (Pinkama / temple / construction)."
    : "Image 2 is the user's photograph (the donor, or the meritorious activity, temple or construction work).";
  const photoUse = two
    ? "Place BOTH real photographs side by side in the photo area, slightly overlapping, each large and clearly recognizable."
    : "Place the real photograph large in the photo area.";
  return [
    "Create a premium, devotional Sri Lankan Buddhist \"Punyanumodana\" (merit appreciation) poster in 3:4 portrait, in EXACTLY the same design as the reference poster.",
    "",
    "INPUT IMAGES",
    "- Image 1 is the DESIGN REFERENCE. Recreate its layout, proportions, golden sunrise lighting, colour palette, frame style and ornaments as closely as possible. Do NOT copy the people, the monk or the baby from it; they are replaced by the user's photograph(s).",
    "- " + photoLine,
    "",
    "LAYOUT (top to bottom; keep these proportions)",
    "1. TITLE BANNER (top 5%-15% of the height, centred, about 65% of the width): an ornate rounded banner with a thick glossy antique-gold double border and a small gold lotus finial above its centre. The inside is a plain, completely EMPTY deep maroon (#6b0a0a). No text, no pattern, no emblem inside.",
    "2. PHOTO AREA (upper-left, from the left edge to about 57% of the width, from 16% to 48% of the height): " + photoUse + " Keep faces, clothes and real details exactly as in the photograph. Do not redraw or replace the people. Blend the photograph's edges softly into warm golden sunlight, with no hard frame, like the reference.",
    "3. SACRED SCENE (upper-right): a large, serene golden seated Buddha statue in the top-right corner (head close to the top edge), below it a sunlit Sri Maha Bodhi tree with glowing heart-shaped leaves, a white stupa in the soft background, a red-tiled temple building with Buddhist flags, and a brick-and-grey-stone bodhi enclosure wall with carved panels. Warm golden-hour rays from the top; sky in pale gold and soft blue.",
    "4. TOP-LEFT CORNER: hanging bodhi leaves in warm sunlight.",
    "5. MAIN TEXT PANEL (lower part, from about 48% to 93% of the height, nearly full width): a very large ornate gold-framed parchment panel with curved, notched corners and a double gold border, with a small gold fleuron at the top centre and at the bottom centre of the frame. The panel is filled with clean, warm ivory-cream parchment (#fff1cc to #fbe5a8) that is COMPLETELY EMPTY: no text, no letters, no watermark, no lotus, no pattern, no decoration inside. It must cover at least 45% of the poster area and stay perfectly readable for dark text.",
    "6. BOTTOM: white and pink lotus flowers with green lily pads in the lower-left and lower-right corners, soft golden misty trees and a white stupa far right, and a flowing red-and-gold satin ribbon wave along the bottom edge.",
    "",
    "STYLE",
    "Luxurious, sacred and warm: antique gold, deep maroon, ivory and sunlit amber. Photographic realism for the scene and the user's photographs; glossy 3D gold for the frames. Balanced, uncluttered, print-quality, professionally art-directed.",
    "",
    "STRICT RULES",
    "- Generate NO text of any kind: no Sinhala, no English, no numbers, no signature, no logo, no watermark.",
    "- Keep the title banner and the main text panel completely empty.",
    "- Do not add any photograph, face or person other than those in the user's uploaded photograph(s).",
    "- Do not shrink the main text panel or let anything overlap it.",
    "- Output only the finished poster artwork, 3:4 portrait, sharp and high resolution."
  ].join("\n");
}

/** Two-photograph prompt. */
export const BASE_PROMPT = composeBasePrompt(2);

/** Single-photograph prompt. */
export const SINGLE_REF_PROMPT = composeBasePrompt(1);

/** The full brief, chosen by how many user photographs are attached (one or two). */
export function buildPrompt(referenceCount = 1) {
  return Number(referenceCount) >= 2 ? BASE_PROMPT : SINGLE_REF_PROMPT;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function describeError(error) {
  if (!error) return null;
  const code = error.errorCode || error.code || (error.error && error.error.code) || "";
  const text = String(error.message || (error.error && error.error.message) || error.error || (typeof error === "string" ? error : "") || "").trim();
  return { code: String(code), text: text.slice(0, 400) };
}

function errorBlob(error) {
  const info = describeError(error) || { code: "", text: "" };
  return (info.code + " " + info.text).toLowerCase();
}

/** Turn a Puter rejection into a Sinhala message the user can act on. */
function generationError(error) {
  const info = describeError(error) || { code: "", text: "" };
  const blob = (info.code + " " + info.text).toLowerCase();
  let message;
  let kind = "generate";
  if (blob.includes("moderation")) {
    message = "GPT Image ඡායාරූපය / prompt එක ප්‍රතික්ෂේප කළා (content filter). වෙනත් ඡායාරූප යොදා නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("insufficient_funds") || blob.includes("402") || blob.includes("funds") || blob.includes("credit")) {
    kind = "funds";
    message = "Puter නොමිලේ allowance එක (credits) මේ මාසයට ප්‍රමාණවත් නැත.";
  } else if (blob.includes("timeout") || blob.includes("timed out")) {
    message = "GPT Image සෑදීමේ කාලය ඉකුත් විය. නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("rate") || blob.includes("quota") || blob.includes("429")) {
    message = "ඉල්ලීම් ගණන ඉක්මවා ඇත. ටික වේලාවකින් නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("401") || blob.includes("unauthor") || blob.includes("sign in") || blob.includes("sign-in") || blob.includes("auth")) {
    kind = "auth";
    message = "Puter sign-in එකක් අවශ්‍යයි. \"Puter එකට sign in\" ඔබා නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("upstream") || blob.includes("502") || blob.includes("503") || blob.includes("provider") || blob.includes("unavailable")) {
    message = "OpenAI image service එක තාවකාලිකව නොමැත. මොහොතකින් නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("input") || blob.includes("image") || blob.includes("file")) {
    message = "ඡායාරූපය GPT Image ට යැවිය නොහැකි විය. එය නැවත එක් කර උත්සාහ කරන්න.";
  } else {
    message = "GPT Image පත සෑදීමේ දෝෂයක්: " + (info.text || "unknown");
  }
  return new PuterError(kind, message, info);
}

/** Shrink a phone photograph before it travels: faster, cheaper, and far less likely to fail. */
async function shrinkPhoto(file, maxEdge = 1536) {
  try {
    if (!file || !/^image\/(jpeg|png|webp)/i.test(file.type || "")) return file;
    const bitmap = await createImageBitmap(file);
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= maxEdge && file.size < 1.4 * 1024 * 1024) {
      bitmap.close && bitmap.close();
      return file;
    }
    const scale = Math.min(1, maxEdge / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close && bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) return file;
    const base = (file.name || "photo").replace(/\.[a-z0-9]+$/i, "");
    return new File([blob], base + ".jpg", { type: "image/jpeg" });
  } catch (error) {
    return file;
  }
}

/** The "Golden Merit" design reference that is sent as Image 1. */
async function loadStyleReference() {
  const response = await fetch(GOLDEN_STYLE_REF_URL, { cache: "force-cache" });
  if (!response.ok) throw new Error("style reference " + response.status);
  const blob = await response.blob();
  return new File([blob], "design-reference.jpg", { type: blob.type || "image/jpeg" });
}

/**
 * The attempts for one click: the chosen model at the chosen quality, the same
 * model one tier cheaper, then a different model at the cheapest tier. Each
 * step only runs if the previous one failed for a reason another step can fix.
 */
function buildPlan(model, quality) {
  const order = ["low", "medium", "high"];
  const wanted = order.includes(quality) ? quality : DEFAULT_IMAGE_QUALITY;
  const plan = [{ model, quality: wanted }];
  const lower = order[Math.max(0, order.indexOf(wanted) - 1)];
  if (lower !== wanted) plan.push({ model, quality: lower });
  if (model !== FALLBACK_MODEL) plan.push({ model: FALLBACK_MODEL, quality: "low" });
  return plan;
}

/* ------------------------------------------------------------------ */
/* Generation                                                          */
/* ------------------------------------------------------------------ */

/**
 * Generate the artwork with OpenAI GPT Image through Puter.js.
 *
 * @param {object} options
 * @param {string} options.prompt        the brief (buildPrompt)
 * @param {File[]} options.inputImages   one or two photos: donor and/or Pinkama
 * @param {string} [options.model]       one of IMAGE_MODELS
 * @param {string} [options.quality]     low | medium | high
 * @param {(message:string) => void} [options.onStart] progress text
 */
export async function generateArtwork({ prompt, inputImages = [], model = DEFAULT_IMAGE_MODEL, quality = DEFAULT_IMAGE_QUALITY, signedIn = false, onStart = null } = {}) {
  if (!prompt || !String(prompt).trim()) {
    throw new PuterError("prompt", "Prompt එක හිස්ය.");
  }
  if (!inputImages.length) {
    throw new PuterError("images", "අවම වශයෙන් එක් ඡායාරූපයක් අවශ්‍යයි (දායකයාගේ හෝ පිංකමේ).");
  }
  const say = (message) => { if (onStart) onStart(message); };
  const photoLabel = inputImages.length > 1 ? "ඡායාරූප " + inputImages.length : "ඡායාරූපය";

  say("Puter.js load කරමින්...");
  const puter = await loadPuter();
  if (!puter.ai || typeof puter.ai.txt2img !== "function") {
    throw new PuterError("sdk", "Puter.js SDK එකේ txt2img නොමැත. Page එක reload කර නැවත උත්සාහ කරන්න.");
  }

  // The model runs on the user's own Puter allowance, so the first sheet needs
  // a (free) Puter account. The window is Puter's own and opens from this click.
  if (!signedIn && !await puterUser()) {
    say("Puter sign-in window එකේ sign in වෙන්න (නොමිලේ ගිණුමක්)...");
    await puterSignIn();
  }

  say(photoLabel + " සකසමින්...");
  const [style, ...photos] = await Promise.all([
    loadStyleReference(),
    ...inputImages.map((file) => shrinkPhoto(file))
  ]);
  const files = [style, ...photos];

  const plan = buildPlan(model, quality);
  let lastError = null;
  for (let step = 0; step < plan.length; step += 1) {
    const { model: stepModel, quality: stepQuality } = plan[step];
    say(step === 0
      ? "OpenAI GPT Image " + photoLabel + " සමඟ පත සාදමින්..."
      : "වෙනත් සැකසුමකින් (" + stepQuality + ") නැවත උත්සාහ කරමින්...");
    try {
      const image = await puter.ai.txt2img({
        prompt,
        model: stepModel,
        quality: stepQuality,
        // 3:4 portrait, the sheet's own format.
        ratio: { w: 3, h: 4 },
        input_images: files
      });
      const src = image && (image.src || (typeof image.toString === "function" ? String(image) : ""));
      if (!src) throw new PuterError("empty", "GPT Image හිස් ප්‍රතිඵලයක් ලබා දුන්නේය. නැවත උත්සාහ කරන්න.");
      appliedQuality = stepQuality;
      return {
        image,
        src,
        width: image.naturalWidth || image.width || 0,
        height: image.naturalHeight || image.height || 0,
        model: stepModel,
        quality: stepQuality
      };
    } catch (error) {
      lastError = error;
      const blob = errorBlob(error);
      // A refused picture or a missing sign-in is not fixed by another try.
      if (/moderation|unauthor|401|sign.?in/.test(blob)) break;
      // Out of allowance even at the cheapest tier: nothing cheaper exists.
      if (/insufficient|funds|402|credit/.test(blob) && stepQuality === "low") break;
    }
  }
  throw generationError(lastError);
}

/** The quality tier of the last successful request (shown in the status line). */
let appliedQuality = DEFAULT_IMAGE_QUALITY;

export function lastQuality() {
  return appliedQuality;
}

/**
 * A record of what was sent to GPT Image: the brief, the reference count, the
 * model and a timestamp, so the page reload restores the same prompt preview.
 */
const REQUEST_KEY = "pnm.web.gptRequest";

export function saveChatRequest({ prompt, eventDate, images, model, browser }) {
  const record = {
    prompt,
    eventDate: String(eventDate || ""),
    images: Number(images) || 0,
    model: model || DEFAULT_IMAGE_MODEL,
    browser: Boolean(browser),
    at: Date.now()
  };
  try {
    localStorage.setItem(REQUEST_KEY, JSON.stringify(record));
  } catch (error) {
    // Without storage the brief is simply not remembered.
  }
  return record;
}

export function loadChatRequest() {
  try {
    const parsed = JSON.parse(localStorage.getItem(REQUEST_KEY) || "");
    if (!parsed || typeof parsed.prompt !== "string" || !parsed.at) return null;
    if (Date.now() - parsed.at > 3 * 24 * 60 * 60 * 1000) return null;
    return parsed;
  } catch (error) {
    return null;
  }
}
