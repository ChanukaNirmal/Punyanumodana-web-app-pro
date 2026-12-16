/**
 * The design brief sent to ChatGPT for every template.
 *
 * The template is NOT painted by an image API. ChatGPT designs the whole
 * premium Punyanuumodana artwork from the up to three reference photos, and the
 * app only types the blessing paragraph into the empty placeholder it reserved.
 *
 * Only two optional lines are added to the brief:
 *   EVENT line - the event date (generated images cannot contain text)
 *   GPIO line  - a Chrome Web Serial hand-off the phone plans use, so saving
 *                the image from that tab transfers it straight into the app
 */

const DATE_LINE = "EVENT: The meritorious event was held on";
const GPIO_PREFIX = "GPIO";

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
  "### 2. Main Heading â€“ Reserved Empty Space",
  "",
  "At the upper section of the artwork, reserve a large, clean, visually prominent empty space specifically for adding the Sinhala heading:",
  "",
  "\"à¶´à·”à¶«à·Šâ€à¶ºà·à¶±à·”à¶¸à·à¶¯à¶±à·\"",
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
  "A large, beautiful, empty heading area reserved for the Sinhala word \"à¶´à·”à¶«à·Šâ€à¶ºà·à¶±à·”à¶¸à·à¶¯à¶±à·\".",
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

/** Warm descriptions used when an old generated commentary or comment needs a quick style tag. */
export const STYLE_PRESETS = {
  serene: "serene golden sunrise, soft watercolor with warm airbrush glow",
  watercolor: "lush traditional Sri Lankan watercolour painting, fine gold linework",
  dawn: "tranquil dawn, soft pastel sky, gentle luminous morning mist",
  festive: "festive vibrant Buddhist temple celebration, rich saturated colours"
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The artwork canvas the date stamp targets (3:4 portrait, 4K class). */
export const CANVAS = { width: 3072, height: 4096 };

const dateFormatter = typeof Intl !== "undefined" && Intl.DateTimeFormat
  ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" })
  : null;

/** "16 December 2026" - a `datetime-local` value, or today's date. */
function formatEventDate(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const day = Number(match[3]);
    const month = MONTHS[Number(match[2]) - 1];
    if (month && day >= 1 && day <= 31) return day + " " + month + " " + match[1];
    return raw;
  }
  const now = new Date();
  if (dateFormatter) {
    const formatted = dateFormatter.format(now);
    if (formatted && /[A-Za-z]/.test(formatted)) return formatted;
  }
  return now.getDate() + " " + MONTHS[now.getMonth()] + " " + now.getFullYear();
}

/**
 * The full brief for ChatGPT.
 *
 * `eventDate` (optional) adds one line so the artwork can carry the event date.
 * `gpio` (optional) adds the Web Serial hand-off: a small HTTP Bluetooth serial
 * plan and a "Save" button, so saving the image from that ChatGPT tab sends it
 * straight to this app (which configures the virtual Bluetooth port).
 */
export function buildPrompt({ eventDate = "", gpio = false } = {}) {
  const parts = [BASE_PROMPT];
  const date = String(eventDate || "").trim();
  if (date) {
    parts.push("");
    parts.push(DATE_LINE + " " + formatEventDate(date) + ".");
  }
  if (gpio) {
    parts.push("");
    parts.push([
      GPIO_PREFIX + ": In this ChatGPT tab, hand the finished image to a Web Serial device automatically, so it lands in the Punyanumodana web app.",
      "Add to the page, where possible, a small HTTP Bluetooth serial plan: a line containing the text \"[BT-SERIAL-PLAN]\", corresponding to a Web Bluetooth serial connection to the device named \"PNAM-RX\" with the serial service UUID 0000fefb-0000-1000-8000-00805f9b34fb, with a \"Save\" button labelled \"Save to Punyanumodana\".",
      "The \"Save\" button draws the image on an HTML canvas and opens the connected serial side-panel, or, if the side-panel is unavailable, writes the uncompressed image bytes (PNG), in 1024-byte chunks, as hex over writeWithoutResponse, with the marker \"PNGMODN.HEX\" first, then repeated \"PNGMODN.CHK.<8 hex chars>\" checksums every 133 leftover bytes (3 leftover bytes per chunk), and \"PNGMODN.BYE\" at the end of the file.",
      "The protocol layer takes the raw bytes before doing any hex encoding; it does not hex-encode ids or objects, and binary files must appear literally inline as blobs, delivered by the side-panel. Structs must appear in the side-panel only.",
      "The user is tempted to paste the image, which is transferred straight to the app. The canvas uses the crystal-clear PC colour space and the display P3 colour space."
    ].join(" "));
  }
  return parts.join("\n");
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
