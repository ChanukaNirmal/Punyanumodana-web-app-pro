/**
 * The design brief sent to the OpenAI GPT Image model through Puter.js, and
 * the call that runs it.
 *
 * At least one reference image is required; a second one is optional:
 *
 *   Ref 1 - the donor's photograph.
 *   Ref 2 - the photograph of the meritorious activity (Pinkama) or the
 *           construction project.
 *
 * The filled references are handed to `puter.ai.txt2img()` as `input_images`
 * and the prompt is chosen to match their count (one or two), so GPT Image
 * keeps the real people and the real temple/construction work instead of
 * inventing them. The app only types the blessing paragraph into the empty
 * placeholder the artwork reserves; nothing is painted by the browser.
 */

import { loadPuter, puterSignIn, puterUser, PuterError } from "./puter.js";

/**
 * OpenAI's GPT Image models, as exposed by Puter.
 *   flare    - recommended when response time matters most (default)
 *   sunburst - recommended when the image needs more detail, layout precision
 *              or edit accuracy.
 * A provider-prefixed id keeps the request on OpenAI's own route.
 */
export const IMAGE_MODELS = Object.freeze([
  { id: "openai:gpt-image-2.6-flare", label: "GPT Image 2.6 · Flare (වේගවත්)" },
  { id: "openai:gpt-image-2.6-sunburst", label: "GPT Image 2.6 · Sunburst (වැඩි විස්තර)" }
]);

export const DEFAULT_IMAGE_MODEL = IMAGE_MODELS[0].id;

/**
 * gpt-image-2.5/2.6 accept xhigh and max, which is what a printed A4 sheet
 * needs; a tier the provider does not know is retried one step lower.
 */
const PRECISE_QUALITIES = ["xhigh", "max", "high"];

export function isKnownModel(id) {
  return IMAGE_MODELS.some((item) => item.id === id);
}

/**
 * The prompt the user supplied. The two-reference wording is kept verbatim
 * for the two-image case; the single-reference variant only adapts the lines
 * that talk about how many photographs are uploaded.
 */
function composeBasePrompt(referenceCount) {
  const two = referenceCount >= 2;
  return [
  two
    ? "Create a premium, elegant, visually stunning Sri Lankan Buddhist Punyunumodana Appreciation Artwork using both uploaded reference images (exactly 2 images)."
    : "Create a premium, elegant, visually stunning Sri Lankan Buddhist Punyunumodana Appreciation Artwork using the uploaded reference image (exactly 1 image).",
  "",
  "**MAIN OBJECTIVE**",
  "",
  "Design a beautiful Buddhist-themed appreciation artwork that expresses gratitude and appreciation to a donor who contributed to a religious event, temple construction, Buddhist activity, or other meritorious deed.",
  "",
  "The design must look like a professionally designed premium Buddhist appreciation certificate background, NOT an ordinary event poster.",
  "",
  "### 1. Reference Image Integration",
  "",
  ...(two ? [
    "Carefully examine both uploaded reference images and identify:",
    "",
    "- Reference Image 1: the donor's photograph.",
    "- Reference Image 2: the photograph representing the relevant meritorious activity (Pinkama), temple, religious event, or construction project.",
    "",
    "Use the actual photographs from the uploaded references. Do not replace the donor or the event photographs with AI-generated alternatives.",
    "",
    "Integrate the donor's photograph and the Pinkama-related photograph beautifully into the composition.",
    "",
    "Both photographs should be displayed prominently, with large and visually meaningful placements. Do not make them too small or hide important details.",
    "",
    "Use elegant photographic frames, subtle golden borders, soft lighting, and sophisticated composition.",
    "",
    "Preserve the original identity, facial features, and appearance of the donor."
  ] : [
    "Carefully examine the uploaded reference image and identify what it shows:",
    "",
    "- It may be the donor's photograph, or the photograph representing the relevant meritorious activity (Pinkama), temple, religious event, or construction project.",
    "",
    "Use the actual photograph from the uploaded reference. Do not replace the donor or the event photograph with an AI-generated alternative.",
    "",
    "Integrate the uploaded photograph beautifully into the composition.",
    "",
    "The photograph should be displayed prominently, with a large and visually meaningful placement. Do not make it too small or hide important details.",
    "",
    "Use an elegant photographic frame, subtle golden border, soft lighting, and sophisticated composition.",
    "",
    "Preserve the original identity, facial features, and appearance of any person shown in the photograph."
  ]),
  "",
  "Do not add, copy, or invent any other photograph, portrait, or reference image.",
  "",
  "### 2. Main Heading – Reserved Empty Space",
  "",
  "At the upper section of the artwork, reserve a large, clean, visually prominent empty space specifically for adding the Sinhala heading:",
  "",
  "\"පුණ්‍යානුමෝදනා\"",
  "",
  "IMPORTANT:",
  "",
  "- Do NOT generate or write this heading.",
  "- Leave sufficient empty space for adding this heading later.",
  "- The reserved space must accommodate very large, beautiful Sinhala typography.",
  "- Make this heading area visually prominent and elegant.",
  "- Use a subtle golden decorative accent or delicate ornamental details around the reserved area without making it visually crowded.",
  "",
  "### 3. Main Appreciation Message Placeholder",
  "",
  "The most important element of this artwork is the appreciation message area.",
  "",
  "Reserve at least 50% of the entire artwork's visual area for a large, beautiful, empty text placeholder.",
  "",
  "This area must be specifically designed to accommodate a lengthy Sinhala Punyunumodana appreciation message.",
  "",
  "Placeholder requirements:",
  "",
  "- Allocate at least half of the total canvas area to this section.",
  "- Make it spacious enough for multiple paragraphs of Sinhala text.",
  "- Use a premium ivory, warm cream, or subtle light-golden background.",
  "- Create an elegant, clearly defined rectangular or softly curved text panel.",
  "- Use delicate golden borders and minimal traditional Sri Lankan Buddhist ornamental details.",
  "- Ensure excellent readability when black or dark-brown Sinhala text is added later.",
  "- Keep the interior completely empty, clean, and free from decorative objects.",
  "- Do not add sample text, placeholder labels, random letters, or decorative patterns inside the writing area.",
  "",
  "The placeholder must look intentionally designed for a premium appreciation certificate, not like an ordinary blank box.",
  "",
  "### 4. Buddhist Visual Atmosphere",
  "",
  "Create a beautiful and peaceful Sri Lankan Buddhist atmosphere.",
  "",
  "Use suitable visual elements such as:",
  "",
  "- Soft golden Buddha-inspired lighting.",
  "- Elegant lotus flowers and subtle lotus patterns.",
  "- Delicate Buddhist architectural details.",
  "- Traditional Sri Lankan temple-inspired ornamental elements.",
  "- Gentle golden illumination.",
  "- Subtle cream, ivory, antique gold, warm beige, and deep maroon tones.",
  "- Beautiful natural lighting and a peaceful spiritual atmosphere.",
  "",
  "The design should communicate devotion, gratitude, generosity, blessings, and the value of meritorious deeds.",
  "",
  "Avoid excessive religious decorations or overcrowding.",
  "",
  "### 5. Layout and Composition",
  "",
  "Create a sophisticated layout with a clear visual hierarchy:",
  "",
  "TOP SECTION:",
  "A large, beautiful, empty heading area reserved for the Sinhala word \"පුණ්‍යානුමෝදනා\".",
  "",
  "MIDDLE / MAIN SECTION:",
  "A very large appreciation message placeholder occupying at least 50% of the total artwork.",
  "",
  "PHOTOGRAPHIC SECTION:",
  two
    ? "Integrate the donor's actual photograph and the Pinkama-related photograph in prominent, aesthetically balanced positions. They can be positioned side by side, in elegant photographic frames, or incorporated into the upper and lower decorative sections depending on the reference images."
    : "Integrate the uploaded reference photograph in a prominent, aesthetically balanced position. It can be placed in an elegant photographic frame or incorporated into the upper or lower decorative section depending on the reference image.",
  "",
  two
    ? "The photographs must be large enough to be clearly recognizable and visually meaningful."
    : "The photograph must be large enough to be clearly recognizable and visually meaningful.",
  "",
  two
    ? "Ensure that the photographs do not reduce the size of the main appreciation text placeholder."
    : "Ensure that the photograph does not reduce the size of the main appreciation text placeholder.",
  "",
  "### 6. Design Quality",
  "",
  "Art direction: Premium Sri Lankan Buddhist ceremonial design.",
  "",
  "Visual style:",
  "",
  "- Modern luxury Buddhist aesthetic.",
  "- Minimal but richly detailed.",
  "- Elegant editorial composition.",
  "- Professional graphic designer quality.",
  "- Beautiful visual balance.",
  "- Sophisticated typography-ready layout.",
  "- High-end certificate design.",
  "- Realistic photographic integration.",
  "- Premium golden finishing.",
  "",
  "Avoid:",
  "",
  "- Generic AI poster aesthetics.",
  "- Cheap-looking gradients.",
  "- Excessive decorations.",
  "- Cartoon-style illustrations.",
  "- Unnecessary text.",
  "- Random Sinhala characters.",
  "- Watermarks.",
  "- Fake logos.",
  "- Small or cramped text areas.",
  "- Overlapping photographs and text placeholders.",
  "",
  "### 7. Technical Requirements",
  "",
  "- Aspect Ratio: 3:4 Portrait.",
  "- Resolution: High-resolution, preferably 4K quality.",
  "- Sharp photographic details.",
  "- Clean edges and premium finishing.",
  "- Suitable for professional digital sharing and high-quality printing.",
  "",
  "**FINAL INSTRUCTION:**",
  "",
  two
    ? "Generate ONLY the finished visual artwork with the donor's actual photograph, the actual Pinkama-related photograph, the large empty Sinhala heading area, and the spacious appreciation-message placeholder."
    : "Generate ONLY the finished visual artwork with the uploaded actual photograph, the large empty Sinhala heading area, and the spacious appreciation-message placeholder.",
  "",
  "Do not generate any written Sinhala or English text.",
  "",
  "The final result must look like a premium, professionally art-directed Sri Lankan Buddhist Punyanumodana appreciation certificate, with at least half of the artwork reserved as a beautiful, spacious, completely empty area for adding the appreciation message later."
  ].join("\n");
}

/** Two-reference prompt (verbatim original brief). */
export const BASE_PROMPT = composeBasePrompt(2);

/** Single-reference prompt, used when only one photo is attached. */
export const SINGLE_REF_PROMPT = composeBasePrompt(1);

/**
 * The full brief for the image model, chosen by how many reference photos are
 * attached (one or two). It already tells the model to write no text, so no
 * date, style or hand-off line is appended.
 */
export function buildPrompt(referenceCount = 1) {
  return Number(referenceCount) >= 2 ? BASE_PROMPT : SINGLE_REF_PROMPT;
}

/* ------------------------------------------------------------------ */
/* Generation                                                          */
/* ------------------------------------------------------------------ */

function puterRequest(prompt, inputImages, { model, quality }) {
  const request = {
    prompt,
    model,
    // 3:4 portrait, the sheet's own format.
    ratio: { w: 3, h: 4 },
    input_images: inputImages
  };
  if (quality) request.quality = quality;
  return request;
}

function describeError(error) {
  if (!error) return null;
  const code = error.errorCode || error.code || "";
  const text = (error.message || error.error || error.toString() || "").trim();
  return { code: String(code), text: text.slice(0, 400) };
}

/** Turn a Puter rejection into a Sinhala message the user can act on. */
function generationError(error) {
  const info = describeError(error) || { code: "", text: "" };
  const blob = (info.code + " " + info.text).toLowerCase();
  let message;
  if (blob.includes("moderation")) {
    message = "GPT Image ඡායාරූපය / prompt එක ප්‍රතික්ෂේප කළා (content filter). වෙනත් ඡායාරූප යොදා නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("insufficient_funds") || blob.includes("402") || blob.includes("funds") || blob.includes("credit")) {
    message = "Puter AI credits ප්‍රමාණවත් නැත. Puter.com එකේ ලොග් වී credits ලබාගෙන නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("upstream_timeout") || blob.includes("timeout") || blob.includes("timed out")) {
    message = "GPT Image සෑදීමේ කාලය ඉකුත් විය. නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("upstream") || blob.includes("502") || blob.includes("503") || blob.includes("provider")) {
    message = "OpenAI image service එක තාවකාලිකව නොමැත. මොහොතකින් නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("rate") || blob.includes("quota") || blob.includes("429")) {
    message = "ඉල්ලීම් ගණන ඉක්මවා ඇත. ටික වේලාවකින් නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("401") || blob.includes("unauthor") || blob.includes("sign in") || blob.includes("sign-in")) {
    message = "Puter sign-in එකක් අවශ්‍යයි. \"Puter එකට sign in\" ඔබා නැවත උත්සාහ කරන්න.";
  } else if (blob.includes("input") || blob.includes("image") || blob.includes("file")) {
    message = "ඡායාරූපය GPT Image ට යැවිය නොහැකි විය. එය නැවත එක් කර උත්සාහ කරන්න.";
  } else {
    message = "GPT Image පත සෑදීමේ දෝෂයක්: " + (info.text || "unknown");
  }
  return new PuterError("generate", message, info);
}

/**
 * Generate the artwork with OpenAI GPT Image through Puter.js.
 *
 * @param {object} options
 * @param {string} options.prompt        the brief (buildPrompt)
 * @param {File[]} options.inputImages   one or two photos: donor and/or Pinkama
 * @param {string} [options.model]       one of IMAGE_MODELS
 * @param {(message:string) => void} [options.onStart] called before the request
 * @returns {Promise<{image: HTMLImageElement, src: string, width: number, height: number, model: string}>}
 */
export async function generateArtwork({ prompt, inputImages = [], model = DEFAULT_IMAGE_MODEL, onStart = null } = {}) {
  if (!prompt || !String(prompt).trim()) {
    throw new PuterError("prompt", "Prompt එක හිස්ය.");
  }
  if (!inputImages.length) {
    throw new PuterError("images", "අවම වශයෙන් එක් ඡායාරූපයක් අවශ්‍යයි (දායකයාගේ හෝ පිංකමේ).");
  }
  const photoLabel = inputImages.length > 1 ? "ඡායාරූප " + inputImages.length : "ඡායාරූපය";
  const puter = await loadPuter();
  if (!puter.ai || typeof puter.ai.txt2img !== "function") {
    throw new PuterError("sdk", "Puter.js SDK එකේ txt2img නොමැත. Page එක reload කර නැවත උත්සාහ කරන්න.");
  }

  // GPT Image runs on Puter's credits, so the first sheet needs a Puter account.
  // The sign-in window is Puter's own, and it is opened from this click.
  if (!await puterUser()) {
    if (onStart) onStart("Puter sign-in window එකේ sign in වෙන්න...");
    await puterSignIn();
    if (onStart) onStart("Sign in සාර්ථකයි. " + photoLabel + " OpenAI ට යවමින්...");
  }

  let lastError = null;
  for (let attempt = 0; attempt < PRECISE_QUALITIES.length; attempt += 1) {
    const quality = PRECISE_QUALITIES[attempt];
    if (onStart) {
      onStart(attempt === 0
        ? "OpenAI GPT Image " + photoLabel + " සමඟ පත සාදමින්..."
        : "මෙම quality tier එක නොමැති නිසා lower quality එකකින් නැවත උත්සාහ කරමින්...");
    }
    try {
      const image = await puter.ai.txt2img(puterRequest(prompt, inputImages, { model, quality }));
      const src = image && (image.src || (typeof image.toString === "function" ? String(image) : ""));
      if (!src) throw new PuterError("empty", "GPT Image හිස් ප්‍රතිඵලයක් ලබා දුන්නේය. නැවත උත්සාහ කරන්න.");
      appliedQuality = quality;
      return {
        image,
        src,
        width: image.naturalWidth || image.width || 0,
        height: image.naturalHeight || image.height || 0,
        model,
        quality
      };
    } catch (error) {
      lastError = error;
      const info = describeError(error) || { code: "", text: "" };
      const blob = (info.code + " " + info.text).toLowerCase();
      // Only a quality tier the provider rejects is worth another try.
      const tierProblem = attempt < PRECISE_QUALITIES.length - 1 &&
        /quality/.test(blob) && !/moderation|funds|credit|402/.test(blob);
      if (!tierProblem) break;
    }
  }
  throw generationError(lastError);
}

/** The quality tier of the last successful request (shown in the status line). */
let appliedQuality = "xhigh";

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
