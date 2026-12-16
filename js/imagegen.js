/**
 * The design brief sent to ChatGPT for every template.
 *
 * The template is NOT painted by an image API. ChatGPT designs the whole
 * premium Punyanuumodana artwork from the up to three reference photos, and the
 * app only types the blessing paragraph into the empty placeholder it reserved.
 *
 * What is sent is exactly `BASE_PROMPT`: the prompt the user supplied, with
 * nothing added, so the artwork is always made from the same brief.
 */

/** The prompt the user supplied, kept verbatim. */
export const BASE_PROMPT = [
  "Create a premium, elegant, visually stunning Sri Lankan Buddhist Punyanuumodana Appreciation Artwork using all the uploaded reference images (2 or 3 images).",
  "",
  "**MAIN OBJECTIVE**",
  "",
  "Design a beautiful Buddhist-themed appreciation artwork that expresses gratitude and appreciation to a donor who contributed to a religious event, temple construction, Buddhist activity, or other meritorious deed.",
  "",
  "The design must look like a professionally designed premium Buddhist appreciation certificate background, NOT an ordinary event poster.",
  "",
  "### 1. Reference Image Integration",
  "",
  "Carefully examine all uploaded reference images and identify:",
  "",
  "- The donor's photograph.",
  "- The photograph representing the relevant meritorious activity (Pinkama), temple, religious event, or construction project.",
  "- Any other relevant visual elements.",
  "",
  "Use the actual photographs from the uploaded references. Do not replace the donor or the event photographs with AI-generated alternatives.",
  "",
  "Integrate the donor's photograph and the Pinkama-related photograph beautifully into the composition.",
  "",
  "Both photographs should be displayed prominently, with large and visually meaningful placements. Do not make them too small or hide important details.",
  "",
  "Use elegant photographic frames, subtle golden borders, soft lighting, and sophisticated composition.",
  "",
  "Preserve the original identity, facial features, and appearance of the donor.",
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
  "This area must be specifically designed to accommodate a lengthy Sinhala Punyanuumodana appreciation message.",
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
  "Integrate the donor's actual photograph and the Pinkama-related photograph in prominent, aesthetically balanced positions. They can be positioned side by side, in elegant photographic frames, or incorporated into the upper and lower decorative sections depending on the reference images.",
  "",
  "The photographs must be large enough to be clearly recognizable and visually meaningful.",
  "",
  "Ensure that the photographs do not reduce the size of the main appreciation text placeholder.",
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
  "Generate ONLY the finished visual artwork with the donor's actual photograph, the actual Pinkama-related photograph, the large empty Sinhala heading area, and the spacious appreciation-message placeholder.",
  "",
  "Do not generate any written Sinhala or English text.",
  "",
  "The final result must look like a premium, professionally art-directed Sri Lankan Buddhist Punyanuumodana appreciation certificate, with at least half of the artwork reserved as a beautiful, spacious, completely empty area for adding the appreciation message later."
].join("\n");

/**
 * The full brief for ChatGPT: the user's prompt, verbatim and nothing else.
 *
 * The brief tells ChatGPT to write no text at all, so no date, style or
 * hand-off line is appended. Adding lines would change what the user asked us
 * to send, and the artwork only needs what the prompt already describes.
 */
export function buildPrompt() {
  return BASE_PROMPT;
}

/**
 * A record of what was sent to ChatGPT. The app cannot read ChatGPT's network
 * traffic, so it saves the brief (and a timestamp) right before the prompt is
 * typed. An image that arrives in the tab afterwards is accepted as its answer.
 */
const REQUEST_KEY = "pnm.web.gptRequest";

export function saveChatRequest({ prompt, eventDate, images, browser }) {
  const record = {
    prompt,
    eventDate: String(eventDate || ""),
    images: Number(images) || 0,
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
