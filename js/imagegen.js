/**
 * The design brief that is handed to the ChatGPT app, and the reference files
 * that travel with it.
 *
 * How the hand-off works (a web page cannot drive another app silently):
 *
 *   1. The app builds the brief (`buildPrompt`) and the attachments
 *      (`buildAttachments`): the design reference poster first, then the
 *      donor's photograph and/or the Pinkama photograph.
 *   2. The prompt is copied to the clipboard and the phone's share sheet is
 *      opened with the images and the prompt (Web Share API). The user taps
 *      "ChatGPT" and the app opens with everything attached.
 *   3. When ChatGPT has drawn the poster, the image comes back to this app
 *      (Android: Share -> this app, via the manifest's share target; iPhone and
 *      others: clipboard / photo library). See `app.js` for the import side.
 */

import { GOLDEN_STYLE_REF_URL } from "./golden.js";

/**
 * The brief. It describes the reference poster region by region so ChatGPT
 * reproduces the same design, and keeps every writing area empty.
 */
function composeBasePrompt(referenceCount) {
  const two = referenceCount >= 2;
  const photoLine = two
    ? "- The OTHER TWO attached images are the user's real photographs: the donor's photograph and the photograph of the meritorious activity (Pinkama / temple / construction)."
    : "- The OTHER attached image is the user's real photograph (the donor, or the meritorious activity, temple or construction work).";
  const photoUse = two
    ? "Place BOTH real photographs side by side in the photo area, slightly overlapping, each large and clearly recognizable."
    : "Place the real photograph large in the photo area.";
  return [
    "Use your image generation tool right now and create ONE image. Do not ask me questions and do not describe the plan; reply with the generated image only.",
    "",
    "Create a premium, devotional Sri Lankan Buddhist \"Punyanumodana\" (merit appreciation) poster in 3:4 portrait (1536 x 2048 if possible), in EXACTLY the same design as the reference poster.",
    "",
    "ATTACHED IMAGES",
    "- The DESIGN REFERENCE is the finished golden poster (maroon title banner, golden Buddha and bodhi tree, large ornate ivory panel). Recreate its layout, proportions, golden sunrise lighting, colour palette, frame style and ornaments as closely as possible. Do NOT copy the people, the monk or the baby from it; they are replaced by the user's photograph(s).",
    photoLine,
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
    "- Do not add any photograph, face or person other than those in the user's attached photograph(s).",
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

let styleReferencePromise = null;

/**
 * The design reference poster as a File. Fetched once and kept, so the share
 * sheet can open straight from the tap (browsers refuse it after a slow wait).
 */
export function preloadStyleReference() {
  if (!styleReferencePromise) {
    styleReferencePromise = fetch(GOLDEN_STYLE_REF_URL, { cache: "force-cache" })
      .then((response) => {
        if (!response.ok) throw new Error("style reference " + response.status);
        return response.blob();
      })
      .then((blob) => new File([blob], "1-design-reference.jpg", { type: blob.type || "image/jpeg" }))
      .catch((error) => {
        styleReferencePromise = null;
        throw error;
      });
  }
  return styleReferencePromise;
}

/** Reference first, then the user's photographs, named so the order is visible in ChatGPT. */
export function buildAttachments(styleFile, photoFiles) {
  const files = [];
  if (styleFile) files.push(styleFile);
  photoFiles.forEach((file, index) => {
    const type = file.type || "image/jpeg";
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
    files.push(new File([file], (index + 2) + "-user-photo." + ext, { type }));
  });
  return files;
}
