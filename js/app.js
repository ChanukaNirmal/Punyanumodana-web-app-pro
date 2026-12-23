import {
  canonicalRequest,
  createRequestKey,
  isSecureCryptoAvailable,
  verifyApproval
} from "./activation.js";
import {
  clearAiTemplate,
  clearReferencePhoto,
  getApproval,
  getRequestKey,
  getStyleVariant,
  getTemplateMode,
  getTitleBox,
  getTitleVariant,
  loadActivationBackup,
  loadAiTemplate,
  loadReferencePhoto,
  normalizeRegion,
  readRegion,
  readSetting,
  saveActivationBackup,
  saveAiTemplate,
  saveReferencePhoto,
  setApproval,
  setInstallSeen,
  setRequestKey,
  setStyleVariant,
  setTemplateMode,
  setTitleBox,
  setTitleVariant,
  writeRegion,
  writeSetting
} from "./storage.js";
import {
  DEFAULT_REGION,
  TextFitError,
  blobToBase64,
  canvasToBlob,
  canvasToJpegBlob,
  downloadBlob,
  ensureFont,
  imageFromFile,
  loadImage,
  nativeBridge,
  previewCanvas,
  rasterizeTemplate,
  renderReceipt,
  timestampName
} from "./render.js";
import { TITLE_VARIANTS, loadTitleImage, paintAiTopic } from "./poster.js";
import { buildAttachments, buildPrompt, preloadStyleReference } from "./imagegen.js";
import { GOLDEN_TITLE_BOX, refineGoldenRegion } from "./golden.js";
import { detectPlaceholder } from "./detect.js";
import {
  bindTitleInteractions,
  defaultTitleBox,
  normalizeTitleBox
} from "./overlay.js";
import { composeTemplate, prepareTitleBox, bakeTitle } from "./ai.js";
import { createPdfBlob } from "./pdf.js";
import {
  PIRITH_LINK_RECT,
  PIRITH_URL,
  buildPirithCaption,
  renderPirithPage
} from "./pirith.js";
import {
  DHARMA_LINK_RECT,
  DHARMA_URL,
  buildDharmaCaption,
  renderDharmaPage
} from "./dharma.js";
import {
  hasInstallPrompt,
  initInstall,
  installLeadText,
  isIOS,
  isSafari,
  isStandalone,
  promptInstall
} from "./install.js";
import { buildReceiptText, donationExamples } from "./text.js";

const $ = (id) => document.getElementById(id);

/**
 * The reference photos: Ref 1 the donor's photo, Ref 2 the photo of the
 * Pinkama / construction. The order matters: it is the order in the prompt
 * (and so the order GPT Image sees them). Only one reference is required;
 * the second is optional.
 */
const REF_SLOTS = ["donor", "primary"];
const REQUIRED_REFERENCES = 1;

/** The GPT Image sheet is drawn in 3:4 portrait; the stage falls back to it. */
const SHEET_ASPECT = 3 / 4;

/**
 * What the user sees on the stage. Everything is derived from it: the preview,
 * the region overlay, the final render and the saved copy.
 */
const state = {
  refs: { donor: null, primary: null },
  titleVariant: getTitleVariant(),
  styleVariant: getStyleVariant(),
  /** The GPT Image sheet as it was received (the final render starts from it). */
  sheet: null,
  /** Sheet + extra band, shown on the stage and drawn under the title. */
  composed: null,
  sheetBlob: null,
  isAi: false,
  /** Where the blessing goes: "heading" (topic painted on top) or "middle". */
  align: "heading",
  /** Second panel of a grid sheet, tried when the first is too narrow. */
  alternate: null,
  titleImage: null,
  titleBox: null,
  /** Per title artwork: the box the user last placed (Reset brings it back). */
  titleDefaults: {},
  /** True after the brief was handed to ChatGPT, until a poster comes back. */
  awaitingPoster: false,
  designing: false,
  designAbort: null,
  requestKey: "",
  approval: "",
  activated: false,
  region: readRegion(),
  result: null,
  donor: null,
  pngBlob: null,
  pdfBlob: null,
  pdfKey: "",
  resultVersion: 0,
  busy: false
};

let toastTimer = null;
let pdfRefreshTimer = null;
let modalCleanup = null;
/** Pointer drag/resize binding for the title artwork (created once). */
let titleBinding = null;

const TRANSFER_COOKIE = "pnm_transfer";
const ACTIVATION_COOKIE = "pnm_activation";
const ACTIVATION_COOKIE_MAX_AGE = 34560000;
const TRANSFER_CODE_PREFIX = "PNMT1.";
const FREE_GENERATION_LIMIT = 3;
const USAGE_COOKIE = "pnm_usage";

async function boot() {
  try {
    await init();
  } catch (error) {
    const message = error && error.message ? error.message : "unknown";
    // The main screen is usable without activation (free allowance), so an
    // startup failure is reported on it rather than behind the activation view.
    showMain();
    toast("ඇප් එක ආරම්භ කිරීමේ දෝෂයක්: " + message);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}

async function init() {
  try {
    setupStaticEvents();
  } catch (error) {
    // One missing control must not stop the rest of the screen from working.
    console.error(error);
  }
  initInstall({
    onChange: updateInstallButton,
    onInstalled: () => {
      closeModal();
      updateInstallButton();
      toast("ඇප් එක Home Screen එකට එකතු විය.");
    }
  });
  updateInstallButton();
  registerServiceWorker();
  populateDonationHelp();

  // The editor only needs the bundled font and the device's own files, so the
  // poster is shown and painted straight away: a blocked or slow IndexedDB must
  // never leave the user looking at a blank poster while activation is checked.
  showMain();
  const editor = startEditor();
  // Keep the design reference ready so the share sheet opens straight from a tap,
  // and pick up a poster that ChatGPT shared back to this app (Android).
  preloadStyleReference().catch(() => null);
  importSharedPoster();
  await ensureFont();

  if (!isSecureCryptoAvailable()) {
    $("requestKey").textContent = "—";
    showActivationError("සක්‍රීය කිරීමට HTTPS හෝ localhost අවශ්‍යයි. මෙම පිටුව HTTPS සහිතව host කරන්න.");
    $("activateBtn").disabled = true;
    $("copyRequestBtn").disabled = true;
    $("shareRequestBtn").disabled = true;
    return;
  }

  // localStorage can be evicted by iOS while a cookie/IndexedDB copy survives.
  // Try the verified durable copy before creating any new Request Key.
  const durable = await readDurableActivation();
  if (durable) {
    await persistActivation(durable.requestKey, durable.approval, { notify: false, backup: false });
    writeTransfer(durable.requestKey, durable.approval);
    return;
  }

  try {
    state.requestKey = await ensureRequestKey();
  } catch (error) {
    showActivationError("Request Key සෑදීමේ දෝෂයක්: " + (error.message || "Web Crypto"));
    $("activateBtn").disabled = true;
    return;
  }
  $("requestKey").textContent = state.requestKey;

  const canonical = await canonicalRequest(state.requestKey);
  const storedApproval = getApproval();
  if (canonical && storedApproval && await verifyApproval(canonical, storedApproval)) {
    await persistActivation(canonical, storedApproval, { notify: false, backup: false });
    return;
  }

  await consumeTransfer();
  await editor;
}

/** Restore the saved generated sheet and reference photos. */
async function startEditor() {
  await ensureFont();
  refreshPromptPreview();
  await loadTemplate();
  await restoreReferences();
}

function encodeTransfer(requestKey, approval) {
  const payload = JSON.stringify({ k: requestKey, a: approval });
  return btoa(payload).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function transferCodeValue() {
  if (!state.activated || !state.requestKey || !state.approval) return "";
  return TRANSFER_CODE_PREFIX + encodeTransfer(state.requestKey, state.approval);
}

function readActivationCookie() {
  try {
    const prefix = ACTIVATION_COOKIE + "=";
    const found = document.cookie.split("; ").find((part) => part.startsWith(prefix));
    return found ? found.slice(prefix.length) : "";
  } catch (error) {
    return "";
  }
}

function writeActivationCookie(token) {
  try {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = ACTIVATION_COOKIE + "=" + token + "; Path=/; Max-Age=" +
      ACTIVATION_COOKIE_MAX_AGE + "; SameSite=Lax" + secure;
    return readActivationCookie() === token;
  } catch (error) {
    return false;
  }
}

async function verifyStoredToken(token) {
  const data = decodeTransfer(token);
  if (!data) return null;
  const canonical = await canonicalRequest(data.k);
  if (!canonical) return null;
  if (!await verifyApproval(canonical, data.a)) return null;
  return { requestKey: canonical, approval: data.a };
}

/** Verify a saved request/approval pair from any durable local store. */
async function readDurableActivation() {
  for (const token of [readSetting("activationToken", ""), readActivationCookie()]) {
    const valid = await verifyStoredToken(token);
    if (valid) return valid;
  }
  const backup = await loadActivationBackup();
  return backup ? verifyStoredToken(backup) : null;
}

function applyActivation(requestKey, approval) {
  state.requestKey = requestKey;
  state.approval = approval;
  state.activated = true;
  const field = $("requestKey");
  if (field) field.textContent = requestKey;
}

function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      navigator.storage.persist().catch(() => {});
    }
  } catch (error) {
    // Persistence is optional; the local copies still work.
  }
}

/**
 * Write the approved pair to localStorage, a first-party cookie and IndexedDB.
 * iOS may evict localStorage while one of the other copies survives, so each
 * launch verifies whichever copy is still present.
 */
async function persistActivation(requestKey, approval, { notify = true, backup = true } = {}) {
  applyActivation(requestKey, approval);
  const token = encodeTransfer(requestKey, approval);
  const localSaved = Boolean(
    setRequestKey(requestKey) &&
    setApproval(approval)
  );
  const tokenSaved = writeSetting("activationToken", token);
  const cookieSaved = writeActivationCookie(token);
  // On startup do not hold the app behind a slow/blocked IndexedDB. The local
  // and cookie copies are already written synchronously; the extra backup can
  // finish in the background.
  const backupSaved = backup ? await saveActivationBackup(token) : false;
  if (!backup) void saveActivationBackup(token);
  requestPersistentStorage();
  if (notify && !localSaved && !tokenSaved && !cookieSaved && !backupSaved) {
    toast("Activation එක සුරකින්න නොහැක. Browser storage අවහිරයි.");
  }
  return localSaved || tokenSaved || cookieSaved || backupSaved;
}

function bindTransferCodeCopy() {
  const button = $("copyTransferCodeBtn");
  if (!button) return;
  button.addEventListener("click", () => {
    const field = $("transferCodeValue");
    copyText(field ? field.value : transferCodeValue(), "Transfer code copy කරන ලදී.");
  });
}

function transferCodeBlock() {
  if (!isIOS() || !state.activated) return "";
  return [
    "<details class=\"transfer-save\">",
    "<summary>Activation එක වෙනත් Home Screen install එකකට රැගෙන යාමට transfer code</summary>",
    "<p class=\"hint\">iPhone storage වෙන්ව පවතින අවස්ථාවක, මෙම code එක අලුත් Home Screen app එකේ <b>Transfer code</b> කොටුවට paste කරන්න. එය අලුත් approval එකක් නොවේ.</p>",
    "<textarea id=\"transferCodeValue\" class=\"transfer-code\" rows=\"3\" readonly>", transferCodeValue(), "</textarea>",
    "<button class=\"btn btn-quiet btn-small\" id=\"copyTransferCodeBtn\" type=\"button\">Transfer code copy කරන්න</button>",
    "</details>"
  ].join("");
}

function decodeTransfer(token) {
  try {
    let value = String(token || "").trim().replace(/\s+/g, "");
    if (value.startsWith(TRANSFER_CODE_PREFIX)) value = value.slice(TRANSFER_CODE_PREFIX.length);
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const parsed = JSON.parse(atob(padded));
    if (!parsed || typeof parsed.k !== "string" || typeof parsed.a !== "string") return null;
    return parsed;
  } catch (error) {
    return null;
  }
}

/**
 * iOS home-screen web apps do not share localStorage with Safari. To keep the
 * one-time activation after installation, the approved key pair is carried in
 * the URL fragment and in a first-party cookie (which iOS 17.2+ copies when a
 * Home Screen app is created). It is read once and verified again on launch.
 */
function writeTransfer(requestKey, approval) {
  // Desktop/Android share storage with the installed app; only iOS needs the bridge.
  if (isStandalone() || !isIOS()) return;
  try {
    const token = encodeTransfer(requestKey, approval);
    const base = location.pathname + location.search;
    if (history.replaceState) history.replaceState(null, "", base + "#pnm=" + token);
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = TRANSFER_COOKIE + "=" + token + "; Path=/; Max-Age=604800; SameSite=Strict" + secure;
  } catch (error) {
    // The in-browser activation still works without the transfer bridge.
  }
}

function readTransferCookie() {
  try {
    const prefix = TRANSFER_COOKIE + "=";
    const found = document.cookie.split("; ").find((part) => part.startsWith(prefix));
    return found ? found.slice(prefix.length) : "";
  } catch (error) {
    return "";
  }
}

function readTransferHash() {
  try {
    const params = new URLSearchParams(location.hash.replace(/^#/, ""));
    return params.get("pnm") || "";
  } catch (error) {
    return "";
  }
}

async function consumeTransfer() {
  const candidates = [readTransferHash(), readTransferCookie()];
  for (const token of candidates) {
    if (!token) continue;
    const data = decodeTransfer(token);
    if (!data) continue;
    const canonical = await canonicalRequest(data.k);
    if (!canonical) continue;
    if (!await verifyApproval(canonical, data.a)) continue;
    await persistActivation(canonical, data.a, { notify: false });
    if (isStandalone()) {
      clearTransferHash();
      clearTransferCookie();
    } else {
      writeTransfer(canonical, data.a);
    }
    return true;
  }
  return false;
}

function clearTransferHash() {
  try {
    history.replaceState(null, "", location.pathname + location.search);
  } catch (error) {
    // Ignore history restrictions.
  }
}

function clearTransferCookie() {
  try {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = TRANSFER_COOKIE + "=; Path=/; Max-Age=0; SameSite=Strict" + secure;
  } catch (error) {
    // Ignore cookie restrictions.
  }
}

function cleanAppUrl() {
  return location.origin + location.pathname + location.search;
}

async function ensureRequestKey() {
  const stored = getRequestKey();
  if (stored) {
    const canonical = await canonicalRequest(stored);
    if (canonical) {
      setRequestKey(canonical);
      return canonical;
    }
  }
  const key = await createRequestKey();
  const saved = setRequestKey(key);
  if (!saved) {
    toast("Request Key එක මෙම session එකේ පමණි; browser storage අවහිරයි.");
  }
  return key;
}

function setupStaticEvents() {
  $("receiptForm").addEventListener("submit", onGenerate);
  $("copyRequestBtn").addEventListener("click", () => copyText(state.requestKey, "Request Key copy කරන ලදී."));
  $("shareRequestBtn").addEventListener("click", shareRequestKey);
  $("pasteApprovalBtn").addEventListener("click", pasteApproval);
  $("activateBtn").addEventListener("click", activate);
  $("openActivationBtn").addEventListener("click", showActivation);
  $("closeActivationBtn").addEventListener("click", showMain);
  $("restoreTransferBtn").addEventListener("click", restoreTransfer);
  $("approvalInput").addEventListener("input", hideActivationError);
  $("transferInput").addEventListener("input", hideTransferError);
  $("uploadTemplateBtn").addEventListener("click", () => $("templateInput").click());
  $("templateInput").addEventListener("change", onTemplatePicked);
  $("defaultTemplateBtn").addEventListener("click", resetTemplate);
  $("eventTopic").addEventListener("input", onTopicEdited);
  $("refInput").addEventListener("change", onReferencePicked);
  document.querySelectorAll(".ref-pick").forEach((button) => {
    button.addEventListener("click", () => pickReference(button.dataset.slot));
  });
  document.querySelectorAll(".ref-clear").forEach((button) => {
    button.addEventListener("click", () => clearReference(button.dataset.slot));
  });
  document.querySelectorAll("input[name=titleVariant]").forEach((input) => {
    input.checked = input.value === state.titleVariant;
    input.addEventListener("change", onTitlePicked);
  });
  document.querySelectorAll("input[name=posterStyle]").forEach((input) => {
    input.checked = input.value === state.styleVariant;
    input.addEventListener("change", onStylePicked);
  });
  $("editRegionBtn").addEventListener("click", openRegionEditor);
  $("chatgptBtn").addEventListener("click", sendToChatGpt);
  $("pasteTemplateBtn").addEventListener("click", pasteTemplate);
  $("copyPromptBtn").addEventListener("click", copyPrompt);
  document.addEventListener("visibilitychange", onReturnedToApp);
  window.addEventListener("focus", onReturnedToApp);
  $("eventDate").addEventListener("change", () => {
    refreshPromptPreview();
    if (state.sheet) schedulePreviewRender();
  });
  bindTitleStage();
  $("savePngBtn").addEventListener("click", savePng);
  $("savePdfBtn").addEventListener("click", savePdf);
  $("whatsappBtn").addEventListener("click", shareWhatsApp);
  $("whatsappPdfBtn").addEventListener("click", shareWhatsAppPdf);
  $("shareBtn").addEventListener("click", sharePoster);
  $("printBtn").addEventListener("click", printPoster);
  $("editBtn").addEventListener("click", editReceipt);
  $("headerInstallBtn").addEventListener("click", showInstallGuide);
  $("manualParagraph").addEventListener("input", updateManualCount);
  $("manualMode").addEventListener("change", applyManualMode);
  $("manualFullParagraph").addEventListener("input", () => {
    updateManualFullCount();
    $("manualParagraphError").hidden = true;
    $("manualFullParagraph").removeAttribute("aria-invalid");
    $("manualFullField").classList.remove("has-error");
  });
  $("includePirith").addEventListener("change", () => {
    updatePirithOption();
    schedulePdfRefresh();
  });
  $("includeDharma").addEventListener("change", () => {
    updateDharmaOption();
    schedulePdfRefresh();
  });
  ["photoCount", "templateSize"].forEach((id) => {
    const node = $(id);
    if (node) node.setAttribute("dir", "ltr");
  });
  updatePirithOption();
  updateDharmaOption();
  applyManualMode();
  window.addEventListener("online", updateNetworkBadge);
  window.addEventListener("offline", updateNetworkBadge);
  updateNetworkBadge();
  updatePhotoCount();
  updateTopicCount();
}

function updatePirithOption() {
  $("pirithCard").classList.toggle("is-checked", $("includePirith").checked);
}

function updateDharmaOption() {
  $("dharmaCard").classList.toggle("is-checked", $("includeDharma").checked);
}

// Rebuild the PDF in the background after an option changes so the share
// button can open the system sheet immediately inside the same tap.
function schedulePdfRefresh() {
  if (!state.result) return;
  state.pdfBlob = null;
  state.pdfKey = "";
  window.clearTimeout(pdfRefreshTimer);
  pdfRefreshTimer = window.setTimeout(() => {
    if (state.result) preparePdf(state.resultVersion);
  }, 200);
}

function pirithSelected() {
  return $("includePirith").checked && Boolean(state.donor);
}

function dharmaSelected() {
  return $("includeDharma").checked && Boolean(state.donor);
}

function pirithCaption() {
  return buildPirithCaption(state.donor.name, state.donor.female, state.donor.child);
}

function dharmaCaption() {
  return buildDharmaCaption(state.donor.name, state.donor.female, state.donor.child);
}

function populateDonationHelp() {
  const host = $("donationHelp");
  host.innerHTML = "";
  for (const example of donationExamples()) {
    const row = document.createElement("p");
    row.textContent = example;
    host.appendChild(row);
  }
}

function updateManualCount() {
  const value = $("manualParagraph").value;
  $("manualCount").textContent = value.length + " / 1400";
}

function manualModeOn() {
  return Boolean($("manualMode") && $("manualMode").checked);
}

function updateManualFullCount() {
  const field = $("manualFullParagraph");
  const counter = $("manualFullCount");
  if (!field || !counter) return;
  counter.textContent = field.value.length + " / 2000";
}

/**
 * Manual paragraph mode: the whole Punyanumodana paragraph is typed by hand,
 * so every donor detail that feeds the automatic wording is disabled (and the
 * optional extra-message card, which only appends to the automatic wording,
 * is hidden). Switching back restores the fields with their values intact.
 */
function applyManualMode() {
  const on = manualModeOn();
  const manualField = $("manualFullField");
  if (manualField) manualField.hidden = !on;

  for (const id of ["eventTopic", "donorName", "donation", "eventDate"]) {
    const input = $(id);
    if (input) input.disabled = on;
  }
  document.querySelectorAll("input[name=gender], input[name=age]").forEach((input) => {
    input.disabled = on;
  });

  const extraCard = $("manualCard");
  if (extraCard) extraCard.hidden = on;
  $("manualParagraph").disabled = on;

  const grid = document.querySelector("#detailCard .form-grid");
  if (grid) grid.classList.toggle("has-manual-disabled", on);
  const detailCard = $("detailCard");
  if (detailCard) detailCard.classList.toggle("is-manual", on);

  if (on) {
    for (const errorId of ["nameError", "donationError"]) {
      const error = $(errorId);
      if (error) {
        error.hidden = true;
        error.textContent = "";
      }
    }
  } else {
    $("manualParagraphError").hidden = true;
    $("manualParagraphError").textContent = "";
    $("manualFullParagraph").removeAttribute("aria-invalid");
    $("manualFullField").classList.remove("has-error");
  }
  updateManualFullCount();
}

function updateNetworkBadge() {
  const badge = $("networkBadge");
  if (!badge) return;
  const online = navigator.onLine;
  badge.textContent = online ? "Offline-ready" : "Offline";
  badge.className = "network-badge " + (online ? "" : "is-offline");
}

function readUsageCount() {
  const stored = parseInt(readSetting("generatedCount", "0"), 10) || 0;
  let cookie = 0;
  try {
    const prefix = USAGE_COOKIE + "=";
    const found = document.cookie.split("; ").find((part) => part.startsWith(prefix));
    cookie = found ? parseInt(found.slice(prefix.length), 10) || 0 : 0;
  } catch (error) {
    cookie = 0;
  }
  return Math.max(stored, cookie);
}

function recordGeneration() {
  const next = readUsageCount() + 1;
  writeSetting("generatedCount", String(next));
  try {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = USAGE_COOKIE + "=" + next + "; Path=/; Max-Age=" +
      ACTIVATION_COOKIE_MAX_AGE + "; SameSite=Lax" + secure;
  } catch (error) {
    // Cookies blocked: the localStorage copy still counts.
  }
}

function canGenerate() {
  return state.activated || readUsageCount() < FREE_GENERATION_LIMIT;
}

function refreshUsageUi() {
  const remaining = Math.max(0, FREE_GENERATION_LIMIT - readUsageCount());
  const button = $("openActivationBtn");
  $("statusText").textContent = state.activated ? "සක්‍රීයයි" : "නොමිලේ";
  if (state.activated) {
    $("usageTitle").textContent = "සක්‍රීය කර ඇත  අසීමිත පත්";
    $("usageDetail").textContent = "";
    button.hidden = true;
    return;
  }
  button.hidden = false;
  if (remaining > 0) {
    $("usageTitle").textContent = "නොමිලේ පත් ඉතිරිය: " + remaining + " / " + FREE_GENERATION_LIMIT;
    $("usageDetail").textContent = "ඇප් එක සක්‍රීය කළ පසු පත් සීමාවකින් තොරව සෑදිය හැක.";
  } else {
    $("usageTitle").textContent = "නොමිලේ පත් " + FREE_GENERATION_LIMIT + " අවසන්";
    $("usageDetail").textContent = "දිගටම පත් සෑදීමට ඇප් එක සක්‍රීය කරන්න.";
  }
}

function showActivation() {
  $("activationView").hidden = false;
  $("mainView").hidden = true;
  window.scrollTo({ top: 0, behavior: "auto" });
}

function showMain() {
  $("activationView").hidden = true;
  $("mainView").hidden = false;
  refreshUsageUi();
  window.scrollTo({ top: 0, behavior: "auto" });
}

function showActivationError(message) {
  const error = $("activationError");
  error.textContent = message;
  error.hidden = false;
}

function hideActivationError() {
  $("activationError").hidden = true;
}

function showTransferError(message) {
  const error = $("transferError");
  error.textContent = message;
  error.hidden = false;
}

function hideTransferError() {
  $("transferError").hidden = true;
}

async function copyText(value, message) {
  if (!value) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
    } else {
      fallbackCopy(value);
    }
    toast(message || "Copy කරන ලදී.");
    return true;
  } catch (error) {
    try {
      fallbackCopy(value);
      toast(message || "Copy කරන ලදී.");
      return true;
    } catch (fallbackError) {
      toast("Copy කිරීමට නොහැක. Key එක අතින් තෝරන්න.");
      return false;
    }
  }
}

function fallbackCopy(value) {
  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-9999px";
  area.style.top = "0";
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, value.length);
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("copy failed");
}

async function shareRequestKey() {
  if (!state.requestKey) return;
  const text = "පුණ්‍යානුමෝදනා ඇප් එක සක්‍රීය කිරීමට මගේ Request Key එක:\n" + state.requestKey;
  if (navigator.share) {
    try {
      await navigator.share({ title: "පුණ්‍යානුමෝදනා Request Key", text });
      return;
    } catch (error) {
      if (error && error.name === "AbortError") return;
    }
  }
  await copyText(state.requestKey, "Request Key copy කරන ලදී. WhatsApp එකෙන් යවන්න.");
}

async function pasteApproval() {
  try {
    if (!navigator.clipboard || !window.isSecureContext) throw new Error("clipboard unavailable");
    const value = await navigator.clipboard.readText();
    if (!value) {
      toast("Clipboard එක හිස්ය.");
      return;
    }
    $("approvalInput").value = value.trim();
    hideActivationError();
    toast("Approve Key paste කරන ලදී.");
  } catch (error) {
    toast("Paste කිරීමට නොහැක. Approve Key එක අතින් paste කරන්න.");
    $("approvalInput").focus();
  }
}

async function activate() {
  if (!isSecureCryptoAvailable()) {
    showActivationError("සක්‍රීය කිරීමට HTTPS හෝ localhost අවශ්‍යයි.");
    return;
  }
  const entered = $("approvalInput").value.trim();
  if (!entered) {
    showActivationError("Admin App එකෙන් ලැබුණු Approve Key එක paste කරන්න.");
    $("approvalInput").focus();
    return;
  }
  hideActivationError();
  setBusy(true, "Approve Key එක පරීක්ෂා කරමින්...");
  try {
    const canonical = await canonicalRequest(state.requestKey);
    if (!canonical) throw new Error("Request Key එක වලංගු නැත");
    const valid = await verifyApproval(canonical, entered);
    if (!valid) {
      showActivationError("Approve Key එක වැරදිය හෝ මෙම Request Key එකට අයත් නොවේ. නැවත පරීක්ෂා කරන්න.");
      return;
    }
    const normalized = entered.replace(/\s+/g, "");
    await persistActivation(state.requestKey, normalized);
    writeTransfer(state.requestKey, normalized);
    showMain();
    await loadTemplate();
    setBusy(false);
    showSuccessModal();
  } catch (error) {
    if (state.activated) {
      toast("පත්‍රිකාව load කිරීමේ දෝෂයක්: " + (error.message || "unknown"));
    } else {
      showActivationError(error.message || "සක්‍රීය කිරීමේ දෝෂයක්.");
    }
  } finally {
    setBusy(false);
  }
}

async function restoreTransfer() {
  if (!isSecureCryptoAvailable()) {
    showTransferError("Activation restore කිරීමට HTTPS හෝ localhost අවශ්‍යයි.");
    return;
  }
  const raw = $("transferInput").value.trim();
  if (!raw) {
    showTransferError("Transfer code එක paste කරන්න.");
    $("transferInput").focus();
    return;
  }
  hideTransferError();
  setBusy(true, "Transfer code එක පරීක්ෂා කරමින්...");
  try {
    const data = decodeTransfer(raw);
    if (!data) throw new Error("Transfer code එක වලංගු නැත.");
    const canonical = await canonicalRequest(data.k);
    if (!canonical) throw new Error("Transfer code එකේ Request Key එක වලංගු නැත.");
    if (!await verifyApproval(canonical, data.a)) throw new Error("Transfer code එකේ Approve Key එක තහවුරු නොවේ.");
    await persistActivation(canonical, data.a);
    writeTransfer(canonical, data.a);
    showMain();
    await loadTemplate();
    toast("Activation එක ප්‍රතිස්ථාපනය විය.");
  } catch (error) {
    if (state.activated) {
      toast("පත්‍රිකාව load කිරීමේ දෝෂයක්: " + (error.message || "unknown"));
    } else {
      showTransferError(error.message || "Transfer code එක ප්‍රතිස්ථාපනය කළ නොහැක.");
    }
  } finally {
    setBusy(false);
  }
}

function updateInstallButton() {
  const button = $("headerInstallBtn");
  if (!button) return;
  if (isStandalone() || nativeBridge()) {
    // The Android wrapper is already an installed app.
    button.hidden = true;
    return;
  }
  button.hidden = false;
  button.textContent = isIOS() ? "Install (iOS)" : "Install App";
  button.title = installLeadText();
}

/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* Topic + reference photos                                            */
/* ------------------------------------------------------------------ */

function currentTopic() {
  // In whole-paragraph manual mode the topic field is disabled and the user's
  // typed paragraph is the whole text, so the automatic heading is not used.
  if (manualModeOn()) return "";
  return $("eventTopic").value.replace(/\s+/g, " ").trim();
}

/**
 * How much of the placeholder the topic heading takes. Short topics use one
 * line, longer ones are wrapped into two, never more than a fifth of the panel.
 */
function topicRegionRatio() {
  const topic = currentTopic();
  if (!topic) return 0;
  const lines = topic.length > 34 ? 2 : 1;
  return Math.min(0.2, lines * 0.075 + 0.05);
}

function updateTopicCount() {
  $("topicCount").textContent = $("eventTopic").value.length + " / 160";
}

function onTopicEdited() {
  updateTopicCount();
  $("topicError").hidden = true;
  $("eventTopic").removeAttribute("aria-invalid");
  refreshPromptPreview();
  if (state.sheet) schedulePreviewRender();
}

function onTitlePicked(event) {
  // A drag that ends over the picker also fires "change"; the drop handler on
  // the stage is the one that places it.
  if (state.pendingDrag) return;
  const next = TITLE_VARIANTS.some((item) => item.id === event.target.value)
    ? event.target.value
    : "title1";
  if (next === state.titleVariant) return;
  // Remember where the previous artwork was placed, then give the new artwork
  // its own remembered place (or its default).
  if (state.titleBox) state.titleDefaults[state.titleVariant] = normalizeTitleBox(state.titleBox);
  state.titleVariant = next;
  setTitleVariant(state.titleVariant);
  if (state.sheet) {
    state.titleBox = prepareTitleBox(state.titleImage, state.titleDefaults[next] || defaultTitleBox());
  }
  applyTitleVariant();
}

function onStylePicked(event) {
  state.styleVariant = event.target.value || "serene";
  setStyleVariant(state.styleVariant);
  refreshPromptPreview();
}

function setReference(slot, image, source, blob) {
  const current = state.refs[slot];
  if (current && current.url && current.url.startsWith("blob:")) URL.revokeObjectURL(current.url);
  state.refs[slot] = { image, url: source, blob: blob || current && current.blob || null };
  const thumb = $(slot + "Thumb");
  if (thumb) {
    const img = document.createElement("img");
    img.alt = "";
    img.src = source;
    thumb.replaceChildren(img);
  }
  const card = document.querySelector(".ref-slot[data-slot=\"" + slot + "\"]");
  if (card) card.classList.add("is-filled");
  const clearBtn = document.querySelector(".ref-clear[data-slot=\"" + slot + "\"]");
  if (clearBtn) clearBtn.hidden = false;
  updatePhotoCount();
}

async function clearReference(slot) {
  const current = state.refs[slot];
  if (current && current.url && current.url.startsWith("blob:")) URL.revokeObjectURL(current.url);
  state.refs[slot] = null;
  const thumb = $(slot + "Thumb");
  if (thumb) {
    const mark = document.createElement("span");
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "☸";
    thumb.replaceChildren(mark);
  }
  const card = document.querySelector(".ref-slot[data-slot=\"" + slot + "\"]");
  if (card) card.classList.remove("is-filled");
  const clearBtn = document.querySelector(".ref-clear[data-slot=\"" + slot + "\"]");
  if (clearBtn) clearBtn.hidden = true;
  updatePhotoCount();
  refreshPromptPreview();
  await clearReferencePhoto(slot);
}

function filledReferenceCount() {
  return REF_SLOTS.filter((slot) => state.refs[slot]).length;
}

function updatePhotoCount() {
  const count = filledReferenceCount();
  $("photoCount").textContent = count + " / " + REF_SLOTS.length + " ඡායාරූප";
  $("refsCard").classList.toggle("is-ready", count >= REQUIRED_REFERENCES);
}

/**
 * At least one reference is required (either slot). The second photo is
 * optional and is sent along when present.
 */
function missingReferences() {
  return filledReferenceCount() >= REQUIRED_REFERENCES ? [] : REF_SLOTS.slice();
}

let activeRefSlot = "donor";

function pickReference(slot) {
  activeRefSlot = REF_SLOTS.includes(slot) ? slot : "primary";
  $("refInput").value = "";
  $("refInput").click();
}

async function onReferencePicked(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.type && !file.type.startsWith("image/")) {
    showToast("කරුණාකර රූප ගොනුවක් තෝරන්න.");
    input.value = "";
    return;
  }
  setBusy(true, "ඡායාරූපය සකසමින්...");
  try {
    const blob = await normalizeReference(file);
    const source = URL.createObjectURL(blob);
    const image = await loadImage(source);
    setReference(activeRefSlot, image, source, blob);
    saveReferencePhoto(activeRefSlot, blob).catch(() => {});
    $("refError").hidden = true;
    $("refsCard").classList.remove("has-error");
    refreshPromptPreview();
    showToast("ඡායාරූපය එක් කරන ලදී.");
  } catch (error) {
    showToast(error.message || "ඡායාරූපය කියවිය නොහැක.");
  } finally {
    input.value = "";
    setBusy(false);
  }
}

/**
 * The badge is drawn into the canvas, so the sweep animation would erase it on
 * the next frame; a plain static overlay keeps the state visible instead.
 */
function setStageBusy(on) {
  $("templateStage").classList.toggle("is-busy", Boolean(on));
}

async function normalizeReference(file) {
  const image = await imageFromFile(file);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const longest = Math.max(width, height);
  if (longest <= 2000 && file.size <= 3.5 * 1024 * 1024) {
    return file;
  }
  const scale = Math.min(1, 2000 / longest);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvasToBlob(canvas, "image/jpeg", 0.9);
}

async function restoreReferences() {
  for (const slot of REF_SLOTS) {
    const blob = await loadReferencePhoto(slot);
    if (!blob) continue;
    try {
      const source = URL.createObjectURL(blob);
      const image = await loadImage(source);
      setReference(slot, image, source, blob);
    } catch (error) {
      // A broken entry is simply treated as empty.
    }
  }
  updatePhotoCount();
}

/* ------------------------------------------------------------------ */
/* The prompt that is sent to OpenAI GPT Image                         */
/* ------------------------------------------------------------------ */

function currentEventDate() {
  const field = $("eventDate");
  return field ? field.value : "";
}

function currentPrompt() {
  return buildPrompt(filledReferenceCount());
}

function refreshPromptPreview() {
  const prompt = currentPrompt();
  $("promptPreview").textContent = prompt;
  const photos = filledReferenceCount();
  $("promptMeta").textContent = prompt.length + " අකුරු · reference " + photos + "/" + REF_SLOTS.length;
  const dateHint = $("eventDateHint");
  if (dateHint) {
    dateHint.textContent = currentEventDate()
      ? "මෙම දිනය පතේ වාර්තාවේ තබා ගැනේ."
      : "දිනයක් දුන්නොත් එය පතේ වාර්තාවේ තබා ගැනේ.";
  }
}

async function copyPrompt() {
  const prompt = currentPrompt();
  await copyText(prompt, "OpenAI prompt එක copy කරන ලදී.");
}

/* ------------------------------------------------------------------ */
/* ChatGPT hand-off: send the brief out, take the poster back          */
/* ------------------------------------------------------------------ */

/** Check the form; marks the first problem and returns false when something is missing. */
function validateDesignInputs() {
  const topic = currentTopic();
  const manualMode = manualModeOn();
  const name = $("donorName").value.trim();
  const donation = $("donation").value.trim();
  let valid = true;
  if (!manualMode && !topic) {
    setFieldError("eventTopic", "topicError", "පින්කම / ඉදිකිරීමේ මාතෘකාව ඇතුළත් කරන්න.");
    valid = false;
  }
  if (!manualMode && !name) {
    setFieldError("donorName", "nameError", "දායකයාගේ නම ඇතුළත් කරන්න.");
    valid = false;
  }
  if (!manualMode && !donation) {
    setFieldError("donation", "donationError", "දායකත්වය ඇතුළත් කරන්න.");
    valid = false;
  }
  if (missingReferences().length) {
    showReferenceError();
    valid = false;
  }
  if (!valid) {
    const noPhoto = missingReferences().length > 0;
    const topicMissing = !manualMode && !topic;
    const nameMissing = !manualMode && !name;
    const donationMissing = !manualMode && !donation;
    const target = noPhoto ? $("refsCard") : topicMissing ? $("eventTopic") : nameMissing ? $("donorName") : donationMissing ? $("donation") : $("eventTopic");
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusTarget = noPhoto ? null : topicMissing ? $("eventTopic") : nameMissing ? $("donorName") : donationMissing ? $("donation") : null;
    if (focusTarget) focusTarget.focus({ preventScroll: true });
  }
  return valid;
}

/**
 * Hand the brief and the reference images to the ChatGPT app.
 *
 * The prompt is copied first (the safety net if the app does not fill it in),
 * then the phone's share sheet opens with the images and the prompt; the user
 * taps ChatGPT. Everything before `navigator.share` is synchronous, because
 * browsers only open the share sheet straight after a tap.
 */
async function sendToChatGpt() {
  if (!validateDesignInputs()) return;
  const prompt = currentPrompt();
  const photos = referenceFiles();

  // Not awaited: the share sheet must open within the same tap.
  copyPromptQuietly(prompt);
  setAwaitingPoster(true);

  let styleFile = null;
  try {
    // Already loaded at start-up; this only waits if the network was slow.
    styleFile = await Promise.race([preloadStyleReference(), new Promise((resolve) => window.setTimeout(() => resolve(null), 800))]);
  } catch (error) {
    styleFile = null;
  }
  const files = buildAttachments(styleFile, photos);
  const shareData = { files, text: prompt, title: "පුණ්‍යානුමෝදනා පත" };

  if (navigator.canShare && navigator.share) {
    let supported = false;
    try {
      supported = navigator.canShare({ files });
    } catch (error) {
      supported = false;
    }
    if (supported) {
      try {
        await navigator.share(shareData);
        setDesignStatus("Share sheet එකෙන් ChatGPT තෝරන්න. Prompt එක copy කර ඇත; ChatGPT හි හිස් නම් paste කර යවන්න.", "info");
        return;
      } catch (error) {
        if (error && error.name === "AbortError") {
          setDesignStatus("Share එක අවලංගු කළා. නැවත \"ChatGPT එකට යවන්න\" ඔබන්න.", "info");
          return;
        }
        // Any other failure: use the manual hand-off below.
      }
    }
  }
  openChatGptManual(prompt, files);
}

async function copyPromptQuietly(prompt) {
  try {
    await navigator.clipboard.writeText(prompt);
    return true;
  } catch (error) {
    return false;
  }
}

/** Browsers without file sharing (most desktops): prompt + downloadable images + a link to ChatGPT. */
function openChatGptManual(prompt, files) {
  const links = files
    .map((file) => {
      const url = URL.createObjectURL(file);
      return "<a class=\"btn btn-quiet btn-small\" download=\"" + file.name + "\" href=\"" + url + "\">" + file.name + "</a>";
    })
    .join("");
  const html = [
    "<p class=\"eyebrow\">ChatGPT</p>",
    "<h2>ChatGPT එකට යවන්න</h2>",
    "<p class=\"modal-lede\">මෙම උපාංගයේ ඡායාරූප සහිතව share කළ නොහැක. 1) පහත ඡායාරූප බාගන්න. 2) ChatGPT විවෘත කර ඒවා අමුණන්න. 3) Prompt එක paste කර යවන්න.</p>",
    "<div class=\"button-row\">" + links + "</div>",
    "<textarea id=\"manualPrompt\" class=\"manual-prompt\" rows=\"6\" readonly></textarea>",
    "<div class=\"modal-actions\">",
    "<button class=\"btn btn-quiet\" id=\"manualCopyBtn\">Prompt copy</button>",
    "<a class=\"btn btn-primary\" href=\"https://chatgpt.com/\" target=\"_blank\" rel=\"noopener\">ChatGPT විවෘත කරන්න</a>",
    "</div>"
  ].join("");
  openModal(html, { wide: true });
  const box = $("manualPrompt");
  if (box) box.value = prompt;
  const copy = $("manualCopyBtn");
  if (copy) copy.addEventListener("click", () => copyText(prompt, "Prompt එක copy කරන ලදී."));
  setDesignStatus("ChatGPT එකේ පත සාදා ඉවර වූ පසු, එහි රූපය මෙහි ගන්න.", "info");
}

function setAwaitingPoster(on) {
  state.awaitingPoster = Boolean(on);
  const panel = $("posterReturn");
  if (panel) panel.classList.toggle("is-waiting", state.awaitingPoster);
  const label = $("posterReturnState");
  if (label) {
    label.textContent = state.awaitingPoster
      ? "ChatGPT හි පත සාදමින් ඇත... ඉවර වූ පසු මෙහි ආපසු එන්න."
      : "ChatGPT පත මෙහි ඇතුළත් කරන්න.";
  }
}

let lastClipboardSignature = "";
let clipboardImportBusy = false;

/**
 * Coming back from ChatGPT: if the poster was copied, take it from the
 * clipboard without another tap. Where the browser asks for a tap (iPhone), the
 * "Clipboard" button does the same.
 */
async function onReturnedToApp() {
  if (document.visibilityState === "hidden") return;
  if (!state.awaitingPoster || state.busy || clipboardImportBusy) return;
  if (!navigator.clipboard || !navigator.clipboard.read) return;
  clipboardImportBusy = true;
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((value) => value.startsWith("image/"));
      if (!type) continue;
      const blob = await item.getType(type);
      const signature = type + ":" + blob.size;
      if (signature === lastClipboardSignature) return;
      lastClipboardSignature = signature;
      await importPosterBlob(blob, "Clipboard එකේ තිබූ පත ලැබුණි.");
      return;
    }
  } catch (error) {
    // Needs a tap or permission here: the buttons below cover it.
  } finally {
    clipboardImportBusy = false;
  }
}

/** A poster sent by the ChatGPT app's Share menu (Android, via the manifest share target). */
async function importSharedPoster() {
  const params = new URLSearchParams(location.search);
  if (!params.has("shared")) return;
  params.delete("shared");
  const clean = location.pathname + (params.toString() ? "?" + params.toString() : "") + location.hash;
  history.replaceState(null, "", clean);
  try {
    const cache = await caches.open("pnm-shared");
    const response = await cache.match("shared-poster");
    if (!response) return;
    const blob = await response.blob();
    await cache.delete("shared-poster");
    await importPosterBlob(blob, "ChatGPT පත ලැබුණි.");
  } catch (error) {
    showToast("Share කළ පත ගත නොහැකි විය. \"Gallery එකෙන්\" තෝරන්න.");
  }
}

async function importPosterBlob(blob, message) {
  const source = await readAsDataUrl(blob);
  const sheet = await applyGeneratedTemplate(source, { golden: true });
  if (sheet) {
    setAwaitingPoster(false);
    setDesignStatus("පත ඇතුළත් විය. පහත title එකක් තෝරා, පතට ඇදගෙන ගොස් ලොකු/කුඩා කරන්න.", "done");
    showToast(message || "පත ඇතුළත් විය.");
    $("templateStage").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  return sheet;
}

/**
 * The attached references, in prompt order: donor first, Pinkama second. One
 * or both may be present.
 */
function referenceFiles() {
  const names = { donor: "ref-1-donor", primary: "ref-2-pinkama" };
  return REF_SLOTS
    .map((slot) => state.refs[slot] && state.refs[slot].blob ? { slot, blob: state.refs[slot].blob } : null)
    .filter(Boolean)
    .map(({ slot, blob }) => {
      const type = blob.type || "image/jpeg";
      const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
      return new File([blob], names[slot] + "." + ext, { type });
    });
}

function showReferenceError() {
  const missing = missingReferences();
  if (!missing.length) return false;
  $("refError").textContent = "අවම වශයෙන් එක් ඡායාරූපයක් අවශ්‍යයි · Ref 1 (දායකයාගේ) හෝ Ref 2 (පින්කමට / ඉදිකිරීමට අදාළ).";
  $("refError").hidden = false;
  $("refsCard").classList.add("has-error");
  return true;
}

function designErrorText(error) {
  if (!error) return "පත ඇතුළත් කිරීමේ දෝෂයක්.";
  return error.message || String(error);
}

function setDesignStatus(message, kind) {
  const status = $("designStatus");
  status.textContent = message || "";
  status.className = "design-status" + (kind ? " is-" + kind : "");
}

/**
 * Decode an imported poster (data URI, blob URL or <img>). Hosted URLs may have
 * no CORS headers, which makes a plain `crossOrigin` image fail (and a non-CORS
 * one taint the canvas), so the bytes are fetched first; the pixels are then frozen into an offscreen canvas
 * so a later URL expiry cannot lose them.
 */
function decodeImage(url, crossOrigin) {
  return new Promise((resolve, reject) => {
    const element = new Image();
    if (crossOrigin) element.crossOrigin = crossOrigin;
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("ලැබුණු රූපය කියවිය නොහැක."));
    element.src = url;
  });
}

async function loadImageElement(source) {
  let resolved = source;
  if (source && typeof source === "object" && !(source instanceof HTMLCanvasElement)) {
    if (source.complete === false) {
      await new Promise((resolve, reject) => {
        const done = () => resolve();
        source.addEventListener("load", done, { once: true });
        source.addEventListener("error", () => reject(new Error("ලැබුණු රූපය කියවිය නොහැක.")), { once: true });
        window.setTimeout(done, 30000);
      });
    }
    resolved = source.currentSrc || source.src || String(source);
  }
  const url = String(resolved);
  let image = null;
  let objectUrl = "";
  if (/^(data|blob):/i.test(url)) {
    image = await decodeImage(url, "");
  } else {
    try {
      const response = await fetch(url, { mode: "cors" });
      if (!response.ok) throw new Error("fetch " + response.status);
      objectUrl = URL.createObjectURL(await response.blob());
      image = await decodeImage(objectUrl, "");
    } catch (fetchError) {
      try {
        image = await decodeImage(url, "anonymous");
      } catch (corsError) {
        // Last resort: show it without CORS; reading pixels may then be refused.
        image = await decodeImage(url, "");
      }
    }
  }
  if (!image.naturalWidth) return image;
  const copy = document.createElement("canvas");
  copy.width = image.naturalWidth;
  copy.height = image.naturalHeight;
  copy.getContext("2d").drawImage(image, 0, 0);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  let frozenUrl;
  try {
    frozenUrl = copy.toDataURL("image/jpeg", 0.96);
  } catch (taint) {
    throw new Error("රූපය ආරක්ෂිත ලෙස කියවිය නොහැකි විය. එය Gallery එකට save කර, \"Gallery එකෙන්\" තෝරන්න.");
  }
  return decodeImage(frozenUrl, "");
}

/** Lay the new artwork out and find the empty panel the blessing goes into. */
async function loadSheetFromSource(source, { golden = false } = {}) {
  const image = await loadImageElement(source);
  if (!image.naturalWidth) throw new Error("රූපය හිස්ය.");
  const raw = rasterizeTemplate(image, false);
  let found = detectPlaceholder(raw);
  if (golden) found = { ...found, ...refineGoldenRegion(found), alternate: null };
  const composed = composeTemplate(raw, found);
  const canvas = composed.canvas;
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.94);
  return {
    canvas,
    region: normalizeRegion(composed.region),
    // Without a heading nothing is written above the paragraph, so a short
    // banner keeps its whole height for the text.
    align: headingFits(composed.region) ? "heading" : "middle",
    alternate: found.alternate || null,
    detected: Boolean(found && found.found),
    found: canvas,
    blob
  };
}

/**
 * A heading needs room above the paragraph. On a panel shorter than this (a
 * banner) the paragraph is centred instead and the topic goes nowhere.
 */
function headingFits(region) {
  const panel = (region.bottom - region.top) * 1800;
  return panel >= 520;
}

async function applyGeneratedTemplate(source, { golden = true } = {}) {
  setBusy(true, "පත මෙම app එකට ගනිමින්...");
  try {
    const sheet = await loadSheetFromSource(source, { golden });
    sheet.golden = golden;
    await commitSheet(sheet);
    setAwaitingPoster(false);
    return sheet;
  } catch (error) {
    const message = error.message || "පත ගැනීමට නොහැක.";
    setDesignStatus(message, "error");
    showToast(message);
    return null;
  } finally {
    setBusy(false);
  }
}

async function commitSheet(sheet) {
  state.sheet = sheet.canvas;
  state.composed = sheet.canvas;
  state.region = sheet.region;
  state.align = sheet.align;
  state.alternate = sheet.alternate || null;
  window.__pnmJoin = { region: state.region, align: state.align, alternate: state.alternate };
  state.isCustom = false;
  state.isAi = true;
  state.sheetBlob = sheet.blob;
  const saved = await saveAiTemplate(sheet.blob);
  if (saved) setTemplateMode("ai");
  const titleImage = await loadTitleImage(state.titleVariant);
  state.titleImage = titleImage;
  const titleThumb = $("titleBoxImage");
  const titleEntry = TITLE_VARIANTS.find((item) => item.id === state.titleVariant);
  if (titleThumb && titleEntry) titleThumb.src = titleEntry.src;
  if (sheet.golden) {
    // Both the built-in sheet and the AI sheet (made to imitate it) carry the
    // maroon banner at the same place, so the title starts right inside it.
    state.titleBox = prepareTitleBox(titleImage, GOLDEN_TITLE_BOX);
    for (const variant of TITLE_VARIANTS) state.titleDefaults[variant.id] = normalizeTitleBox(state.titleBox);
    setTitleBox(normalizeTitleBox(state.titleBox));
  } else {
    state.titleBox = prepareTitleBox(titleImage, getTitleBox());
  }
  writeRegion(state.region);
  syncStageState();
  await renderTemplatePreview();
  showTitleLayer(true);
}

/** The stage shows artwork only while a sheet is loaded; one place decides. */
function syncStageState() {
  const stage = $("templateStage");
  if (!stage) return;
  stage.classList.toggle("has-sheet", Boolean(state.sheet));
  document.body.classList.toggle("has-sheet", Boolean(state.sheet));
}

async function loadAiSheetFromStore() {
  let blob = null;
  try {
    blob = await loadAiTemplate();
  } catch (error) {
    return false;
  }
  if (!blob) return false;
  try {
    const source = URL.createObjectURL(blob);
    const image = await loadImage(source);
    URL.revokeObjectURL(source);
    const saved = state.region || readRegion();
    state.sheet = rasterizeTemplate(image, false);
    state.composed = state.sheet;
    state.region = normalizeRegion(saved);
    state.align = state.region.top > 0.16 ? "heading" : "middle";
    state.alternate = null;
    const titleImage = await loadTitleImage(state.titleVariant);
    state.titleImage = titleImage;
    state.titleBox = prepareTitleBox(titleImage, getTitleBox());
    state.isAi = true;
    syncStageState();
    return true;
  } catch (error) {
    return false;
  }
}

async function onTemplatePicked(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.type && !file.type.startsWith("image/")) {
    showToast("කරුණාකර රූප ගොනුවක් තෝරන්න.");
    input.value = "";
    return;
  }
  try {
    const source = await readAsDataUrl(file);
    await applyGeneratedTemplate(source);
  } catch (error) {
    setDesignStatus(error.message || "පත කියවිය නොහැක.", "error");
  } finally {
    input.value = "";
  }
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("ගොනුව කියවිය නොහැක."));
    reader.readAsDataURL(file);
  });
}

/** Take an image straight from the clipboard. */
async function pasteTemplate() {
  setBusy(true, "Clipboard එක බලමින්...");
  const types = [];
  try {
    if (navigator.clipboard && navigator.clipboard.read) {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((value) => value.startsWith("image/"));
        if (!type) continue;
        const blob = await item.getType(type);
        if (blob) types.push(blob);
      }
    }
  } catch (error) {
    // Fall through to the paste event handler below.
  }
  setBusy(false);
  if (!types.length) {
    showToast("Clipboard එකේ රූපයක් නැත, හෝ අවසරය නැත. පහළ පෙට්ටියට රූපය paste කරන්න හෝ ගොනුවක් තෝරන්න.");
    openPasteBox();
    return;
  }
  const source = await readAsDataUrl(types[0]);
  await applyGeneratedTemplate(source);
}

/** A large box that accepts a Ctrl/⌘+V paste of a saved sheet. */
function openPasteBox() {
  const html = [
    "<p class=\"eyebrow\">පත එකතු කරන්න</p>",
    "<h2>රූපය paste කරන්න</h2>",
    "<p class=\"modal-lede\">OpenAI / වෙනත් තැනක සාදාගත් පතක් හෝ එහි screenshot එකක් මෙම කොටුවේ ඇතුළත paste කරන්න. පසුව app එක හිස් තැන ස්වයංක්‍රීයව හඳුනාගනී.</p>",
    "<div id=\"pasteDrop\" class=\"paste-drop\" tabindex=\"0\">",
    "<span aria-hidden=\"true\">⇩</span>",
    "<p>මෙතන Ctrl + V (හෝ ⌘ + V) ඔබන්න</p>",
    "<small>රූපයක් තිබෙනාවද? එසේ නම් පහළ බොත්තමෙන් ගොනුවක් තෝරන්න.</small>",
    "</div>",
    "<div class=\"modal-actions\"><button class=\"btn btn-quiet\" data-close>වසන්න</button>",
    "<button class=\"btn btn-primary\" id=\"pastePickBtn\">ගොනුවක් තෝරන්න</button></div>"
  ].join("");
  const modal = openModal(html, { wide: true });
  const drop = $("pasteDrop");
  const use = async (blob) => {
    modal.close();
    if (!blob) return;
    const source = await readAsDataUrl(blob);
    await applyGeneratedTemplate(source);
  };
  const onPaste = (event) => {
    const items = event.clipboardData ? event.clipboardData.items : [];
    for (const item of items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        event.preventDefault();
        use(item.getAsFile());
        return;
      }
    }
  };
  const onDrop = (event) => {
    event.preventDefault();
    drop.classList.remove("is-over");
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) use(file);
  };
  drop.addEventListener("paste", onPaste);
  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.classList.add("is-over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", onDrop);
  document.addEventListener("paste", onPaste);
  $("pastePickBtn").addEventListener("click", () => $("templateInput").click());
  window.setTimeout(() => drop.focus({ preventScroll: true }), 60);
}

async function resetTemplate() {
  await clearAiTemplate();
  state.sheet = null;
  state.composed = null;
  state.sheetBlob = null;
  state.isAi = false;
  state.titleImage = null;
  setTemplateMode("builtin");
  syncStageState();
  showTitleLayer(false);
  renderTemplatePreview();
  showToast("පත ඉවත් කරන ලදී. නැවත සාදන්න.");
}

/* ------------------------------------------------------------------ */
/* Preview: the generated sheet + the draggable title                  */
/* ------------------------------------------------------------------ */

let previewRenderToken = 0;
let previewTimer = 0;

function schedulePreviewRender() {
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => {
    renderTemplatePreview();
  }, 160);
}

async function loadTemplate() {
  try {
    if (await loadAiSheetFromStore()) await renderTemplatePreview();
  } catch (error) {
    state.sheet = null;
  }
}

/**
 * Paint what the preview canvas owns: the topic heading and the "paragraph
 * goes here" hint. The title artwork is deliberately NOT drawn here: it is the
 * DOM element on top of the canvas (see paintTitleElement), and baking it in
 * both places is what left two slightly different titles on screen.
 */
function paintStage(ctx, width, height, { text = null } = {}) {
  const region = state.region || normalizeRegion(DEFAULT_REGION);
  const topic = currentTopic();
  if (topic) {
    paintAiTopic(ctx, region, topic, {
      width,
      height,
      align: state.align === "middle" ? "middle" : "top",
      backdrop: state.align === "middle"
    });
  }
  if (text) {
    const region = normalizeRegion(state.region);
    const padY = Math.round(height * 0.01);
    const heading = Math.round((region.bottom - region.top) * height * topicRegionRatio());
    const box = {
      x: region.left * width,
      y: region.top * height + padY + heading,
      width: (region.right - region.left) * width,
      height: (region.bottom - region.top) * height - padY * 2 - heading
    };
    ctx.save();
    ctx.fillStyle = "rgba(74, 33, 16, 0.55)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const size = Math.max(10, Math.round(Math.min(box.width / 26, box.height / 14)));
    ctx.font = '400 ' + size + 'px "Noto Serif Sinhala", serif';
    ctx.fillText("පුණ්‍යානුමෝදනා ඡේදය මෙහි ලියැවේ", box.x + box.width / 2, box.y + box.height / 2);
    ctx.restore();
  }
}

async function renderTemplatePreview() {
  const canvas = $("templatePreview");
  const token = ++previewRenderToken;
  if (!state.sheet) {
    canvas.width = 600;
    canvas.height = Math.round(600 / SHEET_ASPECT);
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    syncStageState();
    showTitleLayer(false);
    updateTemplateMeta();
    return;
  }
  await ensureFont();
  syncStageState();
  const preview = previewCanvas(state.sheet, 900);
  if (token !== previewRenderToken) return;
  canvas.width = preview.width;
  canvas.height = preview.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(preview, 0, 0);
  // The topic heading is painted at the top of the empty panel, so the user can
  // see where the blessing will start before the text is generated.
  paintStage(ctx, canvas.width, canvas.height);
  positionTitleLayer();
  updateTemplateMeta();
  if (state.result) markResultStale();
}

/* ------------------------------------------------------------------ */
/* Title on the stage                                                  */
/* ------------------------------------------------------------------ */

/**
 * Where the title is drawn, as a share of the stage. The stage is exactly the
 * sheet (its canvas fills it), so this is the same space the canvas bake uses.
 */
function titleStageRect() {
  const stage = $("templateStage");
  return stage ? stage.getBoundingClientRect() : null;
}

/** Write the box into the title element on the stage. One place does this. */
function paintTitleElement(box = state.titleBox, full = true) {
  const element = $("titleBox");
  const rect = titleStageRect();
  if (!element || !box || !rect || !rect.width) return;
  element.style.left = (box.x * rect.width) + "px";
  element.style.top = (box.y * rect.height) + "px";
  element.style.width = (box.w * rect.width) + "px";
  element.style.aspectRatio = String(1 / (Number(box.aspect) || 319 / 1331));
  element.style.transform = "rotate(" + (Number(box.rotation) || 0) + "deg)";
  element.style.transformOrigin = "0 0";
  if (full) {
    element.dataset.scale = String(Math.round(box.w * 100));
    element.dataset.rotation = String(Math.round(Number(box.rotation) || 0));
  }
  syncTitleScale();
}

/**
 * The title element is the one and only copy shown on the stage: the preview
 * canvas keeps the sheet, the topic heading and the "paragraph goes here" hint,
 * but never the title. (It used to be painted in both, which stacked two
 * titles at slightly different sizes.)
 */
function positionTitleLayer() {
  if (!state.sheet || !state.titleBox) {
    showTitleLayer(false);
    return;
  }
  paintTitleElement(state.titleBox);
}

function showTitleLayer(visible) {
  const layer = $("titleLayer");
  const tools = $("titleTools");
  const hint = $("titleHint");
  if (layer) layer.hidden = !visible;
  if (tools) tools.hidden = !visible;
  if (hint) hint.hidden = !visible;
  if (!visible) return;
  positionTitleLayer();
}

async function applyTitleVariant() {
  const image = await loadTitleImage(state.titleVariant);
  state.titleImage = image;
  const target = TITLE_VARIANTS.find((item) => item.id === state.titleVariant);
  const thumb = $("titleBoxImage");
  if (thumb && target) thumb.src = target.src;
  if (!state.sheet) return;
  state.titleBox = prepareTitleBox(
    image,
    (state.titleBox && normalizeTitleBox(state.titleBox)) || state.titleDefaults[state.titleVariant] || getTitleBox()
  );
  await renderTemplatePreview();
}

/** Percent shown in the tools bar: the title's width against an 84 % sheet. */
function scalePercent(box = state.titleBox) {
  return Math.max(1, Math.round(((box ? box.w : 0.84) / 0.84) * 100));
}

function syncTitleScale() {
  const label = $("titleScaleLabel");
  const range = $("titleScale");
  const tools = $("titleTools");
  if (label) label.textContent = scalePercent() + "%";
  if (range) {
    // Clamp so a title wider than the slider's range still shows its value.
    const value = Math.min(125, Math.max(15, scalePercent()));
    if (document.activeElement !== range) range.value = String(value);
  }
  if (tools && state.titleBox) {
    tools.dataset.rotation = String(Math.round(Number(state.titleBox.rotation) || 0));
    tools.hidden = !state.sheet;
  }
}

/** Save the box and repaint everything that shows the title. */
function commitTitleBox(next, { render = true } = {}) {
  const prepared = prepareTitleBox(state.titleImage, next);
  state.titleBox = normalizeTitleBox(prepared) || prepared;
  if (state.titleBox && prepared.aspect) state.titleBox.aspect = prepared.aspect;
  const saved = normalizeTitleBox(state.titleBox);
  if (saved) setTitleBox(saved);
  updateTemplateMeta();
  if (render) renderTemplatePreview();
}

/**
 * Scale the title about its centre, keeping it inside the sheet. Used by the
 * slider and the −/+ buttons, so the size can be set exactly, not only by
 * dragging a corner.
 */
function setTitleScale(percent) {
  if (!state.titleBox) return;
  const box = state.titleBox;
  const aspect = Number(box.aspect) || 319 / 1331;
  const w = Math.max(0.15, Math.min(1.25, (percent / 100) * 0.84));
  const cx = box.x + box.w / 2;
  const cy = box.y + (box.w * aspect) / 2;
  let x = cx - w / 2;
  let y = cy - (w * aspect) / 2;
  // A title pushed past the edge is pulled back just inside the margins.
  const xLimit = Math.min(0, 1 - w);
  const yLimit = Math.min(0, 1 - w * aspect);
  x = Math.max(0, Math.min(x, xLimit));
  y = Math.max(0, Math.min(y, yLimit));
  commitTitleBox({ ...box, x, y, w });
}

function stepTitleScale(delta) {
  if (!state.titleBox) return;
  setTitleScale(scalePercent() + delta);
}

function rotateTitle(delta) {
  if (!state.titleBox) return;
  commitTitleBox({ ...state.titleBox, rotation: (Number(state.titleBox.rotation) || 0) + delta });
}

/** Pointer drag/resize for the title on the stage. Safe to call twice. */
function bindTitleStage() {
  if (titleBinding) return;
  const box = $("titleBox");
  if (!box) return;
  bindTitleVariantDrop();
  titleBinding = bindTitleInteractions(box, {
    getBox: () => state.titleBox,
    getStage: () => ({ el: $("templateStage"), rect: titleStageRect() }),
    onScale: (ratio) => {
      // The element already shows the new size; only the label follows live.
      const label = $("titleScaleLabel");
      if (label && state.dragStartScale) {
        label.textContent = Math.round(state.dragStartScale * ratio) + "%";
      }
    },
    onEnd: (next) => {
      if (!next) return;
      if (!next.moved || next.mode === "move") {
        // A move changed only the position (the element already shows it) and
        // a plain tap changed nothing: persist both without repainting.
        commitTitleBox(next, { render: false });
        return;
      }
      commitTitleBox(next);
    }
  });
  const onDown = () => {
    state.dragStartScale = scalePercent();
  };
  box.addEventListener("pointerdown", onDown, true);
  rotateTitleButton(-3, $("rotateLeftBtn"));
  rotateTitleButton(3, $("rotateRightBtn"));
  const resetBtn = $("resetTitleBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      // Reset returns to where this artwork started - the box the user set for
      // it (or its default) - never to a box saved for a different artwork.
      const target = state.titleDefaults[state.titleVariant] || getTitleBox() || defaultTitleBox();
      state.titleDefaults[state.titleVariant] = normalizeTitleBox(target);
      commitTitleBox(target);
    });
  }
  const range = $("titleScale");
  if (range) {
    const live = () => setTitleScale(Number(range.value));
    range.addEventListener("input", live);
    range.addEventListener("change", live);
  }
  const smaller = $("titleSmallerBtn");
  if (smaller) smaller.addEventListener("click", () => stepTitleScale(-5));
  const bigger = $("titleBiggerBtn");
  if (bigger) bigger.addEventListener("click", () => stepTitleScale(5));
  window.addEventListener("resize", () => {
    positionTitleLayer();
  });
}

function rotateTitleButton(delta, button) {
  if (!button) return;
  button.addEventListener("click", () => {
    if (!state.sheet) return;
    rotateTitle(delta);
  });
}

/**
 * Drag a title artwork from the picker straight onto the stage. Dropping it
 * also selects that artwork, so the drop is the whole "choose and place" step.
 */
function bindTitleVariantDrop() {
  const stage = $("templateStage");
  const layer = $("titleLayer");
  if (!stage || !layer) return;
  layer.addEventListener("dragover", (event) => {
    if (!event.dataTransfer) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    stage.classList.add("is-title-drop");
  });
  layer.addEventListener("dragleave", () => stage.classList.remove("is-title-drop"));
  layer.addEventListener("drop", (event) => {
    const id = event.dataTransfer && event.dataTransfer.getData("text/x-pnm-title");
    stage.classList.remove("is-title-drop");
    if (!id) return;
    event.preventDefault();
    const rect = titleStageRect();
    if (!rect || !rect.width) return;
    const input = Array.from(document.querySelectorAll("input[name=titleVariant]")).find((item) => item.value === id);
    if (input) input.checked = true;
    state.titleVariant = id;
    setTitleVariant(id);
    const box = state.titleBox || prepareTitleBox(null, getTitleBox());
    // The drop point becomes the title's centre.
    const w = box.w;
    const aspect = 319 / 1331;
    const x = (event.clientX - rect.left) / rect.width - w / 2;
    const y = (event.clientY - rect.top) / rect.height - (w * aspect) / 2;
    applyTitleVariant()
      .then(() => commitTitleBox({ ...state.titleBox, x, y }))
      .catch(() => {})
      .then(() => {
        showToast("title එක දැමූ තැනට ගෙන ආවා. ඇදගෙන / slider එකෙන් සකසන්න.");
      });
  });
  document.querySelectorAll(".title-card").forEach((card) => {
    card.setAttribute("draggable", "true");
    card.addEventListener("dragstart", (event) => {
      const input = card.parentElement && card.parentElement.querySelector("input[name=titleVariant]");
      if (!input || !event.dataTransfer) return;
      event.dataTransfer.setData("text/x-pnm-title", input.value);
      event.dataTransfer.effectAllowed = "copy";
      state.pendingDrag = true;
    });
    card.addEventListener("dragend", () => {
      // A plain click after a drag must not count as a choice on its own.
      window.setTimeout(() => { state.pendingDrag = false; }, 0);
    });
  });
}

function updateRegionOverlay() {
  const overlay = $("regionOverlay");
  if (!overlay) return;
  const region = normalizeRegion(state.region || DEFAULT_REGION);
  overlay.style.left = (region.left * 100) + "%";
  overlay.style.top = (region.top * 100) + "%";
  overlay.style.width = ((region.right - region.left) * 100) + "%";
  overlay.style.height = ((region.bottom - region.top) * 100) + "%";
  overlay.classList.toggle("is-small", region.right - region.left < 0.35 || region.bottom - region.top < 0.2);
}

function updateTemplateMeta() {
  if (!state.sheet) {
    $("templateName").textContent = "පතක් නැත";
    $("templateSize").textContent = "";
    $("titleMeta").textContent = "";
    return;
  }
  $("templateName").textContent = "OpenAI පත";
  $("templateSize").textContent = state.sheet.width + "×" + state.sheet.height + " px";
  const box = state.titleBox;
  const target = TITLE_VARIANTS.find((item) => item.id === state.titleVariant);
  $("titleMeta").textContent = target
    ? target.id + " · title " + scalePercent(box) + "% · " + Math.round(Number(box && box.rotation) || 0) + "°"
    : "";
}

function markResultStale() {
  state.result = null;
  state.pngBlob = null;
  state.pdfBlob = null;
  $("resultView").hidden = true;
}

/* ------------------------------------------------------------------ */
/* Manual: mark where the blessing goes on the generated sheet         */
/* ------------------------------------------------------------------ */

/**
 * Every generated sheet is different, so the app finds the empty panel itself.
 * When the design has no obvious empty area the user draws the box here on the
 * stage, which is the same artwork that will be printed.
 */
function openRegionEditor() {
  if (!state.sheet) {
    showToast("පළමුව AI එකෙන් පතක් සාදාගන්න.");
    return;
  }
  let working = normalizeRegion(state.region || DEFAULT_REGION);
  const html = [
    "<p class=\"eyebrow\">පෙළ ස්ථානය</p>",
    "<h2>පුණ්‍යානුමෝදනා ඡේදය ලියැවෙන තැන</h2>",
    "<p class=\"modal-lede\">පතේ හිස් තැන මත ඇදගෙන, ඡේදයට අවශ්‍ය තරම් ඉඩ තියෙන පරිදි පෙට්ටිය සකසන්න. මෙය සවි කළ පසු ඡේදය එතනම ලියැවේ.</p>",
    "<div class=\"region-editor\" id=\"regionEditor\">",
    "<canvas id=\"regionEditorCanvas\" aria-label=\"පත\"></canvas>",
    "<div class=\"region-box\" id=\"regionEditorBox\" data-grip=\"move\" aria-label=\"පෙළ ස්ථානය\">",
    "<i class=\"region-grip\" data-grip=\"nw\"></i><i class=\"region-grip\" data-grip=\"ne\"></i>",
    "<i class=\"region-grip\" data-grip=\"sw\"></i><i class=\"region-grip\" data-grip=\"se\"></i>",
    "</div>",
    "</div>",
    "<p class=\"field-hint\" id=\"regionHint\"></p>",
    "<div class=\"modal-actions\">",
    "<button class=\"btn btn-quiet\" data-close>අවලංගු</button>",
    "<button class=\"btn btn-quiet\" id=\"resetRegionBtn\">මුල් තැනට</button>",
    "<button class=\"btn btn-primary\" id=\"saveRegionBtn\">සුරකින්න</button>",
    "</div>"
  ].join("");
  const modal = openModal(html, { wide: true });
  const canvas = $("regionEditorCanvas");
  const box = $("regionEditorBox");
  const hint = $("regionHint");
  const paint = () => {
    const size = previewCanvas(state.sheet, 640);
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(size, 0, 0);
    if (state.titleImage && state.titleBox) {
      bakeTitle(ctx, state.titleImage, state.titleBox, canvas.width, canvas.height, { outline: false });
    }
    const rect = canvas.getBoundingClientRect();
    box.style.left = (canvas.offsetLeft + working.left * rect.width) + "px";
    box.style.top = (canvas.offsetTop + working.top * rect.height) + "px";
    box.style.width = ((working.right - working.left) * rect.width) + "px";
    box.style.height = ((working.bottom - working.top) * rect.height) + "px";
    hint.textContent = "පෙට්ටිය: " + Math.round(working.left * 100) + "%, " + Math.round(working.top * 100) +
      "% සිට " + Math.round(working.right * 100) + "%, " + Math.round(working.bottom * 100) + "%";
  };
  paint();
  const editor = $("regionEditor");
  let drag = null;
  editor.addEventListener("pointerdown", (event) => {
    const handle = event.target.dataset.grip || (event.target === box ? "move" : null);
    if (!handle) return;
    drag = { handle, startX: event.clientX, startY: event.clientY, start: { ...working } };
    editor.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  editor.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = (event.clientX - drag.startX) / rect.width;
    const dy = (event.clientY - drag.startY) / rect.height;
    working = resizeRegion(drag.start, drag.handle, dx, dy);
    paint();
  });
  const end = (event) => {
    if (!drag) return;
    drag = null;
    try {
      editor.releasePointerCapture(event.pointerId);
    } catch (error) {
      // already released
    }
  };
  editor.addEventListener("pointerup", end);
  editor.addEventListener("pointercancel", end);
  $("resetRegionBtn").addEventListener("click", () => {
    const found = detectPlaceholder(state.sheet);
    working = normalizeRegion(found);
    paint();
  });
  $("saveRegionBtn").addEventListener("click", () => {
    state.region = normalizeRegion(working);
    state.align = state.region.top > 0.16 ? "heading" : "middle";
    state.alternate = null;
    writeRegion(state.region);
    updateRegionOverlay();
    modal.close();
    renderTemplatePreview();
    showToast("පෙළ ස්ථානය සුරකින ලදී.");
  });
}

function resizeRegion(start, handle, dx, dy) {
  const minWidth = 0.18;
  const minHeight = 0.07;
  const next = { ...start };
  if (handle === "move") {
    const width = start.right - start.left;
    const height = start.bottom - start.top;
    next.left = Math.min(Math.max(start.left + dx, 0), 1 - width);
    next.top = Math.min(Math.max(start.top + dy, 0), 1 - height);
    next.right = next.left + width;
    next.bottom = next.top + height;
    return next;
  }
  if (handle.indexOf("w") >= 0) {
    next.left = Math.min(Math.max(start.left + dx, 0), start.right - minWidth);
  }
  if (handle.indexOf("e") >= 0) {
    next.right = Math.max(Math.min(start.right + dx, 1), start.left + minWidth);
  }
  if (handle.indexOf("n") >= 0) {
    next.top = Math.min(Math.max(start.top + dy, 0), start.bottom - minHeight);
  }
  if (handle.indexOf("s") >= 0) {
    next.bottom = Math.max(Math.min(start.bottom + dy, 1), start.top + minHeight);
  }
  return next;
}

function setFieldError(inputId, errorId, message) {
  const input = $(inputId);
  const error = $(errorId);
  if (input) input.setAttribute("aria-invalid", "true");
  const box = input ? input.closest(".topic-field, .manual-paragraph-field") : null;
  if (box) box.classList.add("has-error");
  if (error) {
    error.textContent = message;
    error.hidden = false;
  }
}

function clearFieldErrors() {
  for (const pair of [["donorName", "nameError"], ["donation", "donationError"], ["eventTopic", "topicError"], ["manualFullParagraph", "manualParagraphError"]]) {
    const input = $(pair[0]);
    const error = $(pair[1]);
    if (input) input.removeAttribute("aria-invalid");
    const box = input ? input.closest(".topic-field, .manual-paragraph-field") : null;
    if (box) box.classList.remove("has-error");
    if (error) {
      error.hidden = true;
      error.textContent = "";
    }
  }
  $("refsCard").classList.remove("has-error");
  $("refError").hidden = true;
  $("generateError").hidden = true;
  $("generateError").textContent = "";
}

function showGenerateError(message) {
  const error = $("generateError");
  error.textContent = message;
  error.hidden = false;
}

async function onGenerate(event) {
  event.preventDefault();
  clearFieldErrors();
  $("topicError").hidden = true;
  $("refError").hidden = true;
  const topic = currentTopic();
  const manualMode = manualModeOn();
  const name = $("donorName").value.trim();
  const donation = $("donation").value.trim();
  const gender = document.querySelector("input[name=gender]:checked");
  const female = gender ? gender.value === "female" : false;
  const age = document.querySelector("input[name=age]:checked");
  const child = age ? age.value === "child" : false;
  const manual = $("manualParagraph").value.trim();
  const manualFull = $("manualFullParagraph").value.trim();
  let valid = true;
  if (!manualMode && !topic) {
    setFieldError("eventTopic", "topicError", "පින්කම හෝ ඉදිකිරීමේ මාතෘකාව ඇතුළත් කරන්න.");
    $("eventTopic").setAttribute("aria-invalid", "true");
    valid = false;
  }
  const refsMissing = missingReferences().length > 0;
  if (refsMissing) {
    showReferenceError();
    valid = false;
  }
  if (manualMode) {
    if (!manualFull) {
      setFieldError("manualFullParagraph", "manualParagraphError", "පුණ්‍යානුමෝදනා ඡේදය ඇතුළත් කරන්න.");
      valid = false;
    }
  } else {
    if (!name) {
      setFieldError("donorName", "nameError", "දායකයාගේ නම ඇතුළත් කරන්න.");
      valid = false;
    }
    if (!donation) {
      setFieldError("donation", "donationError", "දායකත්වය ඇතුළත් කරන්න.");
      valid = false;
    }
    if (!gender) {
      showGenerateError("කරුණාකර පිරිමි හෝ ගැහැණු තෝරන්න.");
      valid = false;
    }
  }
  if (!valid) {
    const topicMissing = !manualMode && !topic;
    const target = topicMissing ? $("eventTopic")
      : refsMissing ? $("refsCard")
      : manualMode ? $("manualFullParagraph")
      : !name ? $("donorName")
      : !donation ? $("donation")
      : $("genderMale");
    if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusTarget = topicMissing ? $("eventTopic")
      : manualMode ? $("manualFullParagraph")
      : !name ? $("donorName")
      : !donation ? $("donation")
      : null;
    if (focusTarget && focusTarget.focus) focusTarget.focus({ preventScroll: true });
    return;
  }
  await proceedGenerate({
    topic: manualMode ? "" : topic,
    name, donation, female,
    child: manualMode ? false : child,
    manual: manualMode ? "" : manual,
    manualMode,
    manualFull: manualMode ? manualFull : ""
  });
}

/**
 * The blessing is written into the panel of the generated sheet. The paragraph
 * needs somewhere to go, so the sheet is asked for first (once per session).
 */
async function proceedGenerate(fields) {
  if (!canGenerate()) {
    showGenerateError("නොමිලේ පත් " + FREE_GENERATION_LIMIT + " අවසන්. දිගටම පත් සෑදීමට ඇප් එක සක්‍රීය කරන්න.");
    refreshUsageUi();
    return;
  }
  if (!state.sheet) {
    showGenerateError("පළමුව \"AI එකෙන් පත සාදන්න\" ඔබා පුණ්‍යානුමෝදනා පතක් සාදාගන්න, නැතහොත් රූපයක් paste / upload කරන්න.");
    $("chatgptBtn").focus({ preventScroll: false });
    $("templateStage").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if (!state.region) {
    showGenerateError("පතේ හිස් තැන හඳුනාගත නොහැක. \"පෙළ ස්ථානය\" මගින් අතින් සලකුණු කරන්න.");
    openRegionEditor();
    return;
  }
  await renderPoster(fields);
}

async function renderPoster({ topic, name, donation, female, child, manual, manualMode, manualFull }) {
  setBusy(true, "පුණ්‍යානුමෝදනා පත සකසමින්...");
  try {
    await ensureFont();
    await nextPaint();
    const text = manualMode
      ? String(manualFull || "").trim()
      : buildReceiptText({ name, donation, female, child, manualParagraph: manual });
    // The title is baked here rather than by renderReceipt: the sheet already
    // carries its own artwork, so the receipt only paints the blessing.
    const rendered = renderReceipt(state.sheet, state.region, text, null, {
      header: false,
      ai: true,
      align: manualMode ? "middle" : state.align,
      alternate: state.alternate,
      // The topic heading lives at the top of the placeholder; the blessing
      // starts underneath it.
      topicTopRatio: topicRegionRatio(),
      titleBox: state.titleBox || null,
      titleImage: state.titleImage,
      topic
    });
    state.result = rendered;
    state.donor = { name: name || "දායක", female, child };
    state.pngBlob = null;
    state.pdfBlob = null;
    state.resultVersion += 1;
    const version = state.resultVersion;
    const target = $("resultCanvas");
    target.width = rendered.canvas.width;
    target.height = rendered.canvas.height;
    const ctx = target.getContext("2d");
    ctx.drawImage(rendered.canvas, 0, 0);
    $("resultView").hidden = false;
    $("resultInfo").textContent = rendered.layout.lines.length + " පේළි · " +
      rendered.layout.size + "px · " + (rendered.color === "#4A2110" ? "තද පෙළ" : "ලා පෙළ");
    setBusy(false);
    $("resultView").scrollIntoView({ behavior: "smooth", block: "start" });
    showToast("පත සාදන ලදී. PNG, PDF හෝ share භාවිත කරන්න.");
    recordGeneration();
    refreshUsageUi();
    preparePng(rendered, version);
    preparePdf(version);
  } catch (error) {
    $("resultView").hidden = true;
    if (error instanceof TextFitError) showGenerateError(error.message);
    else showGenerateError(error.message || "පත සෑදීමේ දෝෂයක්.");
    showToast("පත සෑදීමට නොහැක. විස්තර බලන්න.");
  } finally {
    setBusy(false);
  }
}

function nextPaint() {
  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      resolve();
    };
    requestAnimationFrame(() => requestAnimationFrame(finish));
    window.setTimeout(finish, 120);
  });
}

async function preparePng(result, version) {
  try {
    const blob = await canvasToBlob(result.canvas, "image/png");
    if (state.resultVersion === version && state.result === result) state.pngBlob = blob;
  } catch (error) {
    // The save/share action will try again and report a useful error.
  }
}

async function ensurePng() {
  if (!state.result) throw new Error("පළමුව පතක් සාදන්න.");
  if (state.pngBlob) return state.pngBlob;
  const version = state.resultVersion;
  const blob = await canvasToBlob(state.result.canvas, "image/png");
  if (version === state.resultVersion) state.pngBlob = blob;
  return blob;
}

async function savePng() {
  if (!state.result) return;
  setBusy(true, "PNG සකසමින්...");
  try {
    const blob = await ensurePng();
    downloadBlob(blob, timestampName("png"));
    showToast("PNG බාගත කිරීම ආරම්භ විය. Photos/Files තුළ සුරකින්න.");
  } catch (error) {
    showToast(error.message || "PNG සැකසීමට නොහැක.");
  } finally {
    setBusy(false);
  }
}

async function buildPdf(withPirith, withDharma) {
  await nextPaint();
  const pages = [{ canvas: state.result.canvas }];
  if (withPirith) {
    await ensureFont();
    pages.push({
      canvas: renderPirithPage(state.donor.name, state.donor.female, state.donor.child),
      links: [{ ...PIRITH_LINK_RECT, url: PIRITH_URL }]
    });
  }
  if (withDharma) {
    await ensureFont();
    pages.push({
      canvas: renderDharmaPage(state.donor.name, state.donor.female, state.donor.child),
      links: [{ ...DHARMA_LINK_RECT, url: DHARMA_URL }]
    });
  }
  return createPdfBlob(pages, 0.95);
}

async function ensurePdf() {
  if (!state.result) throw new Error("පළමුව පතක් සාදන්න.");
  const withPirith = pirithSelected();
  const withDharma = dharmaSelected();
  const key = state.resultVersion + (withPirith ? ":pirith" : ":plain") + (withDharma ? ":dharma" : "");
  if (state.pdfBlob && state.pdfKey === key) return state.pdfBlob;
  const version = state.resultVersion;
  const blob = await buildPdf(withPirith, withDharma);
  if (version === state.resultVersion) {
    state.pdfBlob = blob;
    state.pdfKey = key;
  }
  return blob;
}

async function preparePdf(version) {
  try {
    if (state.resultVersion === version) await ensurePdf();
  } catch (error) {
    // The save/share action will try again and report a useful error.
  }
}

async function savePdf() {
  if (!state.result) return;
  setBusy(true, "PDF සකසමින්...");
  try {
    const blob = await ensurePdf();
    downloadBlob(blob, timestampName("pdf"));
    showToast("A4 PDF බාගත කිරීම ආරම්භ විය.");
  } catch (error) {
    showToast(error.message || "PDF සැකසීමට නොහැක.");
  } finally {
    setBusy(false);
  }
}

async function shareNative(blob, filename, caption, whatsappOnly) {
  const data = await blobToBase64(blob);
  nativeBridge().shareFile(data, filename, blob.type, whatsappOnly, caption);
}

async function sharePoster() {
  if (!state.result) return;
  try {
    const blob = await ensurePng();
    const file = new File([blob], timestampName("png"), { type: "image/png" });
    const text = pirithSelected() ? pirithCaption() : "පුණ්‍යානුමෝදනා පත";
    if (nativeBridge()) {
      await shareNative(blob, file.name, text, false);
      return;
    }
    let canShareFile = false;
    try {
      canShareFile = Boolean(navigator.canShare && navigator.canShare({ files: [file] }));
    } catch (error) {
      canShareFile = false;
    }
    if (canShareFile) {
      await navigator.share({ files: [file], title: "පුණ්‍යානුමෝදනා පත", text });
      return;
    }
    downloadBlob(blob, file.name);
    showToast("Share sheet එකේ ගොනු සහාය නැත. PNG බාගත කළා; WhatsApp එකෙන් අමුණන්න.");
  } catch (error) {
    if (error && error.name === "AbortError") return;
    showToast(error.message || "Share කිරීමට නොහැක.");
  }
}

function shareCaption() {
  if (pirithSelected()) return pirithCaption();
  if (dharmaSelected()) return dharmaCaption();
  return "පුණ්‍යානුමෝදනා පත";
}

function canShareFiles(file) {
  if (typeof navigator.share !== "function") return false;
  if (!navigator.canShare) return true;
  try {
    return Boolean(navigator.canShare({ files: [file] }));
  } catch (error) {
    return false;
  }
}

/**
 * Sends the real file, not just a text link. A WhatsApp deep link can only
 * carry text; attaching a document needs the system share sheet. The Android
 * app uses its native bridge, which opens WhatsApp directly with the file.
 */
async function shareFileToWhatsApp(blob, file, caption) {
  if (nativeBridge()) {
    await shareNative(blob, file.name, caption, true);
    return;
  }
  if (canShareFiles(file)) {
    try {
      await navigator.share({ files: [file], title: "පුණ්‍යානුමෝදනා පත", text: caption });
    } catch (error) {
      if (error && error.name === "AbortError") return;
      downloadBlob(blob, file.name);
      showToast("Share කිරීමට නොහැක. ගොනුව බාගත කළා; WhatsApp එකෙන් අමුණන්න.");
    }
    return;
  }
  downloadBlob(blob, file.name);
  showToast("මෙම browser එකේ ගොනු කෙළින්ම share කළ නොහැක. බාගත කළ ගොනුව WhatsApp එකෙන් අමුණන්න.");
}

async function shareWhatsApp() {
  if (!state.result) return;
  try {
    const blob = await ensurePng();
    const file = new File([blob], timestampName("png"), { type: "image/png" });
    await shareFileToWhatsApp(blob, file, shareCaption());
  } catch (error) {
    if (error && error.name === "AbortError") return;
    showToast(error.message || "WhatsApp share කිරීමට නොහැක.");
  }
}

async function shareWhatsAppPdf() {
  if (!state.result) return;
  setBusy(true, "PDF සකසමින්...");
  let blob;
  try {
    blob = await ensurePdf();
  } catch (error) {
    setBusy(false);
    showToast(error.message || "PDF සැකසීමට නොහැක.");
    return;
  }
  setBusy(false);
  try {
    const file = new File([blob], timestampName("pdf"), { type: "application/pdf" });
    await shareFileToWhatsApp(blob, file, shareCaption());
  } catch (error) {
    if (error && error.name === "AbortError") return;
    showToast(error.message || "WhatsApp share කිරීමට නොහැක.");
  }
}

async function printPoster() {
  if (!state.result) return;
  setBusy(true, "මුද්‍රණය සකසමින්...");
  try {
    if (nativeBridge()) {
      const jpeg = await canvasToJpegBlob(state.result.canvas, 0.92);
      const data = await blobToBase64(jpeg);
      setBusy(false);
      nativeBridge().printJpeg(data);
      return;
    }
    const image = $("printImage");
    image.src = state.result.canvas.toDataURL("image/png");
    if (image.decode) {
      try {
        await Promise.race([
          image.decode(),
          new Promise((resolve) => window.setTimeout(resolve, 300))
        ]);
      } catch (error) { /* print still works on most browsers */ }
    }
    setBusy(false);
    window.print();
  } catch (error) {
    setBusy(false);
    showToast("මුද්‍රණය සැකසීමට නොහැක.");
  }
}

function editReceipt() {
  $("receiptForm").scrollIntoView({ behavior: "smooth", block: "start" });
  const target = manualModeOn() ? $("manualFullParagraph") : $("donorName");
  window.setTimeout(() => target.focus(), 350);
}

function setBusy(on, message) {
  state.busy = Boolean(on);
  const busy = $("busy");
  busy.hidden = !on;
  busy.setAttribute("aria-hidden", on ? "false" : "true");
  if (message) $("busyText").textContent = message;
  document.body.setAttribute("aria-busy", on ? "true" : "false");
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 4200);
}

function toast(message) {
  showToast(message);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // A new cache version took control. Reload once so the fixes are not left
    // running behind the old cached JavaScript. The first install has no prior
    // controller and must not reload the page.
    if (!hadController) {
      hadController = true;
      return;
    }
    location.reload();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Offline installation is unavailable if the host blocks service workers.
    });
  });
}

function openModal(html, { wide = false } = {}) {
  closeModal();
  const root = $("modalRoot");
  const previousFocus = document.activeElement;
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  const panel = document.createElement("div");
  panel.className = "modal-panel" + (wide ? " modal-wide" : "");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "modal-close";
  closeButton.setAttribute("aria-label", "වසන්න");
  closeButton.innerHTML = "&times;";
  panel.appendChild(closeButton);
  const body = document.createElement("div");
  body.className = "modal-body";
  body.innerHTML = html;
  panel.appendChild(body);
  backdrop.appendChild(panel);
  root.appendChild(backdrop);
  document.body.classList.add("modal-open");
  requestAnimationFrame(() => backdrop.classList.add("is-visible"));

  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  const close = () => {
    if (!backdrop.isConnected) return;
    backdrop.classList.remove("is-visible");
    document.removeEventListener("keydown", onKey);
    document.body.classList.remove("modal-open");
    root.innerHTML = "";
    modalCleanup = null;
    if (previousFocus && typeof previousFocus.focus === "function" && previousFocus.isConnected) {
      previousFocus.focus();
    }
  };
  document.addEventListener("keydown", onKey);
  modalCleanup = close;
  closeButton.addEventListener("click", close);
  panel.querySelectorAll("[data-close]").forEach((element) => {
    element.addEventListener("click", close);
  });
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });
  panel.setAttribute("tabindex", "-1");
  window.setTimeout(() => {
    panel.focus({ preventScroll: true });
  }, 40);
  return { backdrop, panel, body, close };
}

function closeModal() {
  if (modalCleanup) modalCleanup();
}

function showSuccessModal() {
  ensureTransfer();
  setInstallSeen();
  const standalone = isStandalone();
  const primaryText = standalone
    ? "ඇප් එක භාවිත කරන්න"
    : isIOS() ? "Home Screen එකට එකතු කරන්න" : "Install App";
  const hint = standalone
    ? "ඔබ දැන් installed app එකක් ලෙස භාවිත කරමින් සිටී."
    : isIOS()
      ? "iPhone එකේ Safari මගින් Share → Add to Home Screen අවශ්‍ය වේ."
      : "Chrome එකේ Install prompt එක හෝ browser menu එක භාවිත කරන්න.";
  const html = [
    "<div class=\"success-mark\" aria-hidden=\"true\">✓</div>",
    "<p class=\"eyebrow\">සක්‍රීය කිරීම සාර්ථකයි</p>",
    "<h2>ඔබගේ ඇප් එක සූදානම්!</h2>",
    "<p class=\"modal-lede\">Approve Key එක තහවුරු විය. දැන් ඔබට පුණ්‍යානුමෝදනා පත් සෑදිය හැක. නැවත approve කිරීමක් අවශ්‍ය නැත.</p>",
    standalone ? "" : "<div class=\"install-banner\"><img src=\"icons/icon-192.png\" alt=\"\" width=\"56\" height=\"56\"><div><strong>Home Screen එකට එකතු කරගන්න</strong><span>" + installLeadText() + "</span></div></div>",
    transferCodeBlock(),
    "<div class=\"modal-actions\"><button class=\"btn btn-primary\" id=\"popupInstallBtn\">", primaryText, "</button>",
    "<button class=\"btn btn-quiet\" data-close>පසුව</button></div>",
    "<p class=\"hint\">", hint, "</p>"
  ].join("");
  const modal = openModal(html);
  bindTransferCodeCopy();
  $("popupInstallBtn").addEventListener("click", async () => {
    if (standalone) {
      modal.close();
      return;
    }
    if (hasInstallPrompt() && !isIOS()) {
      const result = await promptInstall();
      if (result.outcome === "accepted") {
        modal.close();
        showToast("ඇප් එක install කරමින්...");
        return;
      }
    }
    showInstallGuide();
  });
}

function ensureTransfer() {
  if (state.activated && state.requestKey && state.approval) {
    writeTransfer(state.requestKey, state.approval);
  }
}

function showInstallGuide() {
  ensureTransfer();
  if (isStandalone()) {
    showToast("ඇප් එක දැනටමත් Home Screen එකේ ඇත.");
    updateInstallButton();
    return;
  }
  const ios = isIOS();
  const safari = isSafari();
  const promptAvailable = hasInstallPrompt() && !ios;
  const shareIcon = "<span class=\"ios-share-icon\" aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\" focusable=\"false\"><path d=\"M12 3v12M8 7l4-4 4 4M5 13v6h14v-6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg></span>";
  const steps = ios
    ? [
      "<div class=\"guide-step\"><span class=\"step-number\">1</span><div><strong>Safari එකෙන් විවෘත කරන්න</strong><p>", safari ? "ඔබ දැන් Safari තුළ සිටී." : "iPhone එකේ Safari යෙදුමෙන් මෙම ලිපිනය විවෘත කරන්න.", "</p></div></div>",
      "<div class=\"guide-step\"><span class=\"step-number\">2</span><div><strong>Share මෙනුව ඔබන්න</strong><p>පහළ toolbar එකේ ", shareIcon, " Share අයිකනය ඔබන්න.</p></div></div>",
      "<div class=\"guide-step\"><span class=\"step-number\">3</span><div><strong>Add to Home Screen තෝරන්න</strong><p>Share sheet එකේ පහළට scroll කර \"Add to Home Screen\" ඔබන්න.</p></div></div>",
      "<div class=\"guide-step\"><span class=\"step-number\">4</span><div><strong>Add ඔබන්න</strong><p>ඉහළ දකුණේ \"Add\" ඔබන විට ඇප් අයිකනය Home Screen එකට එකතු වේ.</p></div></div>"
    ].join("")
    : [
      "<div class=\"guide-step\"><span class=\"step-number\">1</span><div><strong>Browser menu එක විවෘත කරන්න</strong><p>Chrome හෝ Edge එකේ ඉහළ දකුණේ ⋮ menu එක ඔබන්න.</p></div></div>",
      "<div class=\"guide-step\"><span class=\"step-number\">2</span><div><strong>Install app තෝරන්න</strong><p>\"Install app\" හෝ \"Add to Home screen\" යන විකල්පය තෝරන්න.</p></div></div>",
      "<div class=\"guide-step\"><span class=\"step-number\">3</span><div><strong>Install තහවුරු කරන්න</strong><p>ඇප් අයිකනය දුරකථනයේ Home Screen එකේ දිස්වේ.</p></div></div>"
    ].join("");
  const note = ios
    ? "Apple, වෙබ් අඩවියකට ස්වයංක්‍රීයව install කිරීමට Safari තුළ ඉඩ නොදේ. එබැවින් Share → Add to Home Screen යන පියවර අවශ්‍යයි. එක් වරක් එකතු කළ පසු එය සාමාන්‍ය ඇප් එකක් මෙන් විවෘත වේ."
    : "එක් වරක් install කළ පසු ඇප් එක offline ලෙසද විවෘත වේ.";
  const html = [
    "<p class=\"eyebrow\">Install</p>",
    "<h2>", ios ? "iPhone Home Screen එකට එකතු කරන්න" : "ඇප් එක install කරන්න", "</h2>",
    "<p class=\"modal-lede\">", installLeadText(), "</p>",
    "<div class=\"guide-steps\">", steps, "</div>",
    "<div class=\"notice\">", note, "</div>",
    transferCodeBlock(),
    promptAvailable ? "<button class=\"btn btn-primary btn-block\" id=\"installNowBtn\">Install App</button>" : "",
    "<button class=\"btn btn-quiet btn-block\" id=\"copyAppLinkBtn\">App link එක copy කරන්න</button>",
    "<button class=\"btn btn-ghost btn-block\" data-close>වසන්න</button>"
  ].join("");
  openModal(html);
  bindTransferCodeCopy();
  const copyLink = $("copyAppLinkBtn");
  if (copyLink) {
    copyLink.addEventListener("click", () => copyText(cleanAppUrl(), "App link එක copy කරන ලදී."));
  }
  const installNow = $("installNowBtn");
  if (installNow) {
    installNow.addEventListener("click", async () => {
      const result = await promptInstall();
      if (result.outcome === "accepted") {
        closeModal();
        showToast("ඇප් එක install කරමින්...");
      }
    });
  }
}

