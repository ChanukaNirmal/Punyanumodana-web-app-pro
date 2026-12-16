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
import { buildPrompt, saveChatRequest } from "./imagegen.js";
import { runChatGptInbox, openChatGpt } from "./chatgpt.js";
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

const REF_SLOTS = ["donor", "primary", "secondary"];

/** The ChatGPT sheet is drawn in 3:4 portrait; the stage falls back to it. */
const SHEET_ASPECT = 3 / 4;

/**
 * What the user sees on the stage. Everything is derived from it: the preview,
 * the region overlay, the final render and the saved copy.
 */
const state = {
  refs: { donor: null, primary: null, secondary: null },
  titleVariant: getTitleVariant(),
  styleVariant: getStyleVariant(),
  /** The ChatGPT sheet as it was received (the final render starts from it). */
  sheet: null,
  /** Sheet + extra band, shown on the stage and drawn under the title. */
  composed: null,
  sheetBlob: null,
  isAi: false,
  /** Where the blessing goes: "heading" (topic painted on top) or "middle". */
  align: "heading",
  titleImage: null,
  titleBox: null,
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

/** Restore the saved ChatGPT sheet and reference photos. */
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
  window.__pnmHooked = "static";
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
  $("designBtn").addEventListener("click", designTemplate);
  $("pasteTemplateBtn").addEventListener("click", pasteTemplate);
  $("copyPromptBtn").addEventListener("click", copyPrompt);
  $("openChatGptBtn").addEventListener("click", openChatGptPrompt);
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
  $("includePirith").addEventListener("change", () => {
    updatePirithOption();
    schedulePdfRefresh();
  });
  $("includeDharma").addEventListener("change", () => {
    updateDharmaOption();
    schedulePdfRefresh();
  });
  updatePirithOption();
  updateDharmaOption();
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
  state.titleVariant = TITLE_VARIANTS.some((item) => item.id === event.target.value)
    ? event.target.value
    : "title1";
  setTitleVariant(state.titleVariant);
  // The title is a local overlay, so only the preview has to be repainted.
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

function updatePhotoCount() {
  const count = REF_SLOTS.filter((slot) => state.refs[slot]).length;
  $("photoCount").textContent = state.refs.primary
    ? count + " / 3 ඡායාරූප"
    : count + " / 2 අවශ්‍ය";
  $("refsCard").classList.toggle("is-ready", Boolean(state.refs.primary));
}

let activeRefSlot = "primary";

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
/* The prompt that is sent to ChatGPT                                  */
/* ------------------------------------------------------------------ */

function currentEventDate() {
  const field = $("eventDate");
  return field ? field.value : "";
}

function currentPrompt() {
  return buildPrompt({ eventDate: currentEventDate() });
}

function refreshPromptPreview() {
  const prompt = currentPrompt();
  $("promptPreview").textContent = prompt;
  const photos = REF_SLOTS.filter((slot) => state.refs[slot]).length;
  $("promptMeta").textContent = prompt.length + " අකුරු · ඡායාරූප " + photos;
  const dateHint = $("eventDateHint");
  if (dateHint) {
    dateHint.textContent = currentEventDate()
      ? "මෙම දිනය ChatGPT prompt එකට වෙනම පේළියක් ලෙස එකතු වේ."
      : "දිනයක් දුන්නොත් එය directory පතේ ඉංග්‍රීසි අංක ලෙස දිස්වන ආකාරයට prompt එකට එකතු වේ.";
  }
}

async function copyPrompt() {
  const prompt = currentPrompt();
  await copyText(prompt, "ChatGPT prompt එක copy කරන ලදී. ChatGPT එකේ paste කරන්න.");
}

function openChatGptPrompt() {
  const prompt = currentPrompt();
  saveChatRequest({
    prompt,
    eventDate: currentEventDate(),
    images: REF_SLOTS.filter((slot) => state.refs[slot]),
    browser: navigator.userAgent
  });
  if (!openChatGpt(prompt)) {
    copyPrompt();
    showToast("ChatGPT විවෘත කළ නොහැක. Prompt එක copy කළා; ChatGPT එකේ paste කරන්න.");
    return;
  }
  setDesignStatus("ChatGPT විවෘත විය. එහි prompt එක paste කර, ඡායාරූප 3 ද අමුණන්න. පත සාදාගත් පසු මෙම app එකට ආපසු එන්න.", "info");
}

/* ------------------------------------------------------------------ */
/* ChatGPT template (the whole sheet is made by ChatGPT)               */
/* ------------------------------------------------------------------ */

/**
 * Hand the brief and the photos to the ChatGPT app, then take the sheet it
 * paints straight into the preview. The bridge is optional: when it is not
 * available the exact prompt is kept locally and the screenshot can be
 * pasted/uploaded, which produces the same sheet.
 */
async function designTemplate() {
  if (state.designing) return null;
  const topic = currentTopic();
  const name = $("donorName").value.trim();
  const donation = $("donation").value.trim();
  let valid = true;
  if (!topic) {
    setFieldError("eventTopic", "topicError", "පින්කම / ඉදිකිරීමේ මාතෘකාව ඇතුළත් කරන්න.");
    valid = false;
  }
  if (!name) {
    setFieldError("donorName", "nameError", "දායකයාගේ නම ඇතුළත් කරන්න.");
    valid = false;
  }
  if (!donation) {
    setFieldError("donation", "donationError", "දායකත්වය ඇතුළත් කරන්න.");
    valid = false;
  }
  if (!state.refs.primary) {
    $("refError").textContent = "පින්කමට / ඉදිකිරීමට අදාළ ඡායාරූපයක් (2 වැනි කොටුව) අවශ්‍යයි.";
    $("refError").hidden = false;
    $("refsCard").classList.add("has-error");
    valid = false;
  }
  if (!valid) {
    const target = !topic ? $("eventTopic") : !name ? $("donorName") : !donation ? $("donation") : $("refsCard");
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusTarget = !topic ? $("eventTopic") : !name ? $("donorName") : !donation ? $("donation") : null;
    if (focusTarget) focusTarget.focus({ preventScroll: true });
    return null;
  }

  const prompt = currentPrompt();
  saveChatRequest({
    prompt,
    eventDate: currentEventDate(),
    images: REF_SLOTS.filter((slot) => state.refs[slot]),
    browser: navigator.userAgent
  });
  setDesignBusy(true);
  state.designing = true;
  const controller = new AbortController();
  state.designAbort = controller;
  try {
    setDesignStatus("ඡායාරූප ChatGPT ට යවමින්...", "info");
    const result = await runChatGptInbox({
      prompt,
      files: referenceFiles(),
      signal: controller.signal,
      onStatus: (status) => {
        if (status.phase === "waiting") {
          setDesignStatus("ChatGPT පත සාදමින්... " + chatPhaseLabel(status), "info");
        } else {
          setDesignStatus(chatPhaseLabel(status), "info");
        }
      }
    });
    setDesignStatus("ChatGPT පත ලැබුණි. පෙරදසුනට එකතු කරමින්...", "info");
    await applyGeneratedTemplate(result.dataUrl);
    setDesignStatus("ChatGPT පත සාදන ලදී. title එක අවශ්‍ය තැනට ඇදගෙන ලොකු/කුඩා කරන්න.", "done");
    showToast("ChatGPT පත සාදන ලදී.");
    return state.sheet;
  } catch (error) {
    if (error && error.name === "AbortError") {
      setDesignStatus("පත සෑදීම නතර කරන ලදී.", "info");
      return null;
    }
    // Any bridge failure stops at the same place: the brief is already saved so
    // the user can finish the sheet in ChatGPT and paste the screenshot.
    saveChatRequest({
      prompt,
      eventDate: currentEventDate(),
      images: REF_SLOTS.filter((slot) => state.refs[slot]),
      browser: navigator.userAgent
    });
    setDesignStatus(designErrorText(error), "error");
    return null;
  } finally {
    state.designing = false;
    state.designAbort = null;
    setDesignBusy(false);
  }
}

function referenceFiles() {
  return REF_SLOTS
    .map((slot) => state.refs[slot] && state.refs[slot].blob)
    .filter(Boolean)
    .map((blob, index) => new File([blob], "reference-" + (index + 1) + ".jpg", { type: blob.type || "image/jpeg" }));
}

function chatPhaseLabel(status) {
  switch (status.phase) {
    case "connect":
      return "ChatGPT app එක සම්බන්ධ කරමින්...";
    case "tab":
      return "ChatGPT විවෘත වන තුරු බලා සිටී...";
    case "compose":
      return "ChatGPT විවෘත කරමින්...";
    case "typing":
      return status.attached && status.attached.length
        ? "ඡායාරූප " + status.attached.length + "ක් අමුණා, prompt එක ලියමින්..."
        : "prompt එක ChatGPT box එකට ලියමින්...";
    case "waiting": {
      const seconds = Math.max(0, Math.round((status.elapsed || 0) / 1000));
      return seconds > 2 ? "ChatGPT පත සාදමින්... " + seconds + "s" : "ChatGPT පත සාදමින්...";
    }
    default:
      return "ChatGPT සමඟ කටයුතු කරමින්...";
  }
}

function designErrorText(error) {
  if (!error) return "පත සෑදීමේ දෝෂයක්.";
  const reason = error.message || String(error);
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "අන්තර්ජාලය නොමැත. ChatGPT app එකට යා නොහැක. Prompt එක copy කර ChatGPT app එකේම පත සාදා, screenshot එක paste කරන්න.";
  }
  return reason + " Prompt එක copy කර ChatGPT app එකේම පත සාදා, screenshot එක \"Screenshot paste\" මගින් එක් කළ හැක.";
}

function setDesignStatus(message, kind) {
  const status = $("designStatus");
  status.textContent = message || "";
  status.className = "design-status" + (kind ? " is-" + kind : "");
}

function setDesignBusy(on) {
  $("designBtn").disabled = Boolean(on);
  $("designBtn").classList.toggle("is-working", Boolean(on));
  $("designBtnText").textContent = on ? "ChatGPT පත සාදමින්..." : "ChatGPT එකෙන් පත සාදන්න";
  setStageBusy(on);
  if (on) setDesignStatus("", "info");
}

function loadImageElement(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("ChatGPT ලබා දුන් රූපය කියවිය නොහැක."));
    image.src = dataUrl;
  });
}

/** Lay the new artwork out and find the empty panel the blessing goes into. */
async function loadSheetFromSource(source) {
  const image = await loadImageElement(source);
  window.__pnmSteps += "img ";
  if (!image.naturalWidth) throw new Error("රූපය හිස්ය.");
  const raw = rasterizeTemplate(image, false);
  window.__pnmSteps += "raster ";
  const found = detectPlaceholder(raw);
  window.__pnmSteps += "detect ";
  const composed = composeTemplate(raw, found);
  window.__pnmSteps += "compose:" + composed.canvas.width + "x" + composed.canvas.height + " ";
  const canvas = composed.canvas;
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.94);
  window.__pnmSteps += "blob:" + (blob ? blob.size : "null") + " ";
  return {
    canvas,
    region: normalizeRegion(composed.region),
    align: composed.band > 0 || found.found ? "heading" : "middle",
    detected: Boolean(found && found.found),
    found: canvas,
    blob
  };
}

async function applyGeneratedTemplate(source) {
  setBusy(true, "ChatGPT පත මෙම app එකට ගනිමින්...");
  try {
    window.__pnmSteps = (window.__pnmSteps || "") + "src ";
    const sheet = await loadSheetFromSource(source);
    window.__pnmSteps += "sheet ";
    await commitSheet(sheet);
    window.__pnmSteps += "commit ";
    showToast("ChatGPT පත පෙරදසුනට එකතු විය.");
    return sheet;
  } catch (error) {
    window.__pnmError = (error && error.stack) || String(error);
    const message = error.message || "පත ගැනීමට නොහැක.";
    setDesignStatus(message, "error");
    showToast(message);
    return null;
  } finally {
    window.__pnmSteps = (window.__pnmSteps || "") + "finally ";
    setBusy(false);
  }
}

async function commitSheet(sheet) {
  state.sheet = sheet.canvas;
  state.composed = sheet.canvas;
  state.region = sheet.region;
  state.align = sheet.align;
  state.isCustom = false;
  state.isAi = true;
  state.sheetBlob = sheet.blob;
  window.__pnmSteps += "save: ";
  const saved = await saveAiTemplate(sheet.blob);
  window.__pnmSteps += "saved(" + saved + ") ";
  if (saved) setTemplateMode("ai");
  window.__pnmSteps += "mode ";
  const titleImage = await loadTitleImage(state.titleVariant);
  window.__pnmSteps += "title ";
  state.titleImage = titleImage;
  state.titleBox = prepareTitleBox(titleImage, getTitleBox());
  writeRegion(state.region);
  window.__pnmSteps += "region ";
  syncStageState();
  await renderTemplatePreview();
  window.__pnmSteps += "preview ";
  showTitleLayer(true);
  window.__pnmSteps += "layer ";
}

/** The stage shows artwork only while a sheet is loaded; one place decides. */
function syncStageState() {
  const stage = $("templateStage");
  if (!stage) return;
  stage.classList.toggle("has-sheet", Boolean(state.sheet));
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
    window.__pnmPicked = (window.__pnmPicked || 0) + 1;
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

/** Take the ChatGPT screenshot straight from the clipboard. */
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
    showToast("Clipboard එකේ රූපයක් නැත, හෝ අවසරය නැත. Side panel එකේ ඇති පෙට්ටියට screenshot එක paste කරන්න.");
    openPasteBox();
    return;
  }
  const source = await readAsDataUrl(types[0]);
  await applyGeneratedTemplate(source);
}

/** A large box that accepts a Ctrl/⌘+V paste of the ChatGPT screenshot. */
function openPasteBox() {
  const html = [
    "<p class=\"eyebrow\">ChatGPT පත</p>",
    "<h2>Screenshot එක paste කරන්න</h2>",
    "<p class=\"modal-lede\">ChatGPT එකේ සාදාගත් පත screenshot කරගෙන, මෙම කොටුවේ ඇතුළත paste කරන්න. පසුව app එක හිස් තැන ස්වයංක්‍රීයව හඳුනාගනී.</p>",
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
  showToast("ChatGPT පත ඉවත් කරන ලදී. නැවත සාදන්න.");
}

/* ------------------------------------------------------------------ */
/* Preview: the ChatGPT sheet + the draggable title                    */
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

/** Paint the stage: the sheet, the topic heading, the blessing, the title. */
function paintStage(ctx, width, height, { outline = false, text = null } = {}) {
  const topic = currentTopic();
  if (topic) {
    paintAiTopic(ctx, state.region, topic, {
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
  if (state.titleImage && state.titleBox) {
    bakeTitle(ctx, state.titleImage, state.titleBox, width, height, { outline });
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
  paintStage(ctx, canvas.width, canvas.height, { outline: true });
  positionTitleLayer();
  updateTemplateMeta();
  if (state.result) markResultStale();
}

function positionTitleLayer() {
  if (!state.sheet || !state.titleBox) {
    showTitleLayer(false);
    return;
  }
  chooseTitleBoxSize();
  const box = $("titleBox");
  const stage = $("templateStage");
  const canvas = $("templatePreview");
  const stageRect = stage.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  if (!stageRect.width) return;
  const left = canvasRect.left - stageRect.left;
  const top = canvasRect.top - stageRect.top;
  box.style.left = (left + state.titleBox.x * canvasRect.width) + "px";
  box.style.top = (top + state.titleBox.y * canvasRect.height) + "px";
  box.style.width = (state.titleBox.w * canvasRect.width) + "px";
  box.style.transform = "rotate(" + (Number(state.titleBox.rotation) || 0) + "deg)";
  box.style.transformOrigin = "0 0";
}

/**
 * The preview shows the sheet itself; the embedded element gets the artwork
 * scaled to the same box the canvas drew.
 */
function chooseTitleBoxSize() {
  const box = $("titleBox");
  if (box && state.titleBox) {
    box.style.transformOrigin = "0 0";
    box.style.aspectRatio = String(1 / (state.titleBox.aspect || (319 / 1331)));
  }
}

function showTitleLayer(visible) {
  const layer = $("titleLayer");
  if (!layer) return;
  layer.hidden = !visible;
  if (!visible) return;
  applyTitleVariant();
  positionTitleLayer();
}

async function applyTitleVariant() {
  const image = await loadTitleImage(state.titleVariant);
  state.titleImage = image;
  if (!state.sheet) return;
  state.titleBox = prepareTitleBox(image, state.titleBox || getTitleBox());
  const thumb = $("titleBoxImage");
  if (thumb) thumb.src = TITLE_VARIANTS.find((item) => item.id === state.titleVariant).src;
  await renderTemplatePreview();
}

/** Pointer drag/resize for the title on the stage. Safe to call twice. */
function bindTitleStage() {
  if (titleBinding) return;
  const box = $("titleBox");
  if (!box) return;
  const stage = $("templateStage");
  if (!stage) return;
  titleBinding = bindTitleInteractions(box, { element: box }, {
    getBox: () => state.titleBox,
    stageAspect: () => {
      const rect = stage.getBoundingClientRect();
      return rect.width ? rect.height / rect.width : SHEET_ASPECT;
    },
    commit: (next) => {
      state.titleBox = prepareTitleBox(state.titleImage, next);
      positionTitleLayer();
      drawPreviewTitleOnly();
    }
  });
  let commitTimer = 0;
  window.addEventListener("pointerup", () => {
    if (!state.titleBox || !state.sheet) return;
    const saved = normalizeTitleBox(state.titleBox);
    if (!saved) return;
    setTitleBox(saved);
    window.clearTimeout(commitTimer);
    commitTimer = window.setTimeout(() => renderTemplatePreview(), 120);
  });
  rotateTitle(-3, $("rotateLeftBtn"));
  rotateTitle(3, $("rotateRightBtn"));
  const resetBtn = $("resetTitleBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      state.titleBox = prepareTitleBox(state.titleImage, defaultTitleBox());
      setTitleBox(normalizeTitleBox(state.titleBox));
      afterTitleChange();
    });
  }
  window.addEventListener("resize", () => {
    positionTitleLayer();
  });
}

function rotateTitle(delta, button) {
  if (!button) return;
  button.addEventListener("click", () => {
    if (!titleBinding || !state.sheet) return;
    titleBinding.rotate(delta);
    afterTitleChange();
  });
}

function afterTitleChange() {
  positionTitleLayer();
  renderTemplatePreview();
}

/** Re-draw the stage while dragging the title: cheap, no heading refit. */
function drawPreviewTitleOnly() {
  const canvas = $("templatePreview");
  if (!canvas || !state.sheet) return;
  const base = previewCanvas(state.sheet, 900);
  canvas.width = base.width;
  canvas.height = base.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(base, 0, 0);
  paintStage(ctx, canvas.width, canvas.height, { outline: true });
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
  $("templateName").textContent = "ChatGPT පත";
  $("templateSize").textContent = state.sheet.width + " × " + state.sheet.height + " px";
  const box = state.titleBox;
  const target = TITLE_VARIANTS.find((item) => item.id === state.titleVariant);
  $("titleMeta").textContent = target
    ? target.id + " · title " + Math.round((box ? box.w : 0) * 100) + "% විස්තාරය"
    : "";
}

function markResultStale() {
  state.result = null;
  state.pngBlob = null;
  state.pdfBlob = null;
  $("resultView").hidden = true;
}

/* ------------------------------------------------------------------ */
/* Manual: mark where the blessing goes on the ChatGPT sheet           */
/* ------------------------------------------------------------------ */

/**
 * Every ChatGPT sheet is different, so the app finds the empty panel itself.
 * When the design has no obvious empty area the user draws the box here on the
 * stage, which is the same artwork that will be printed.
 */
function openRegionEditor() {
  if (!state.sheet) {
    showToast("පළමුව ChatGPT එකෙන් පතක් සාදාගන්න.");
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
  if (error) {
    error.textContent = message;
    error.hidden = false;
  }
}

function clearFieldErrors() {
  for (const pair of [["donorName", "nameError"], ["donation", "donationError"], ["eventTopic", "topicError"]]) {
    const input = $(pair[0]);
    const error = $(pair[1]);
    if (input) input.removeAttribute("aria-invalid");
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
  const name = $("donorName").value.trim();
  const donation = $("donation").value.trim();
  const gender = document.querySelector("input[name=gender]:checked");
  const female = gender ? gender.value === "female" : false;
  const age = document.querySelector("input[name=age]:checked");
  const child = age ? age.value === "child" : false;
  const manual = $("manualParagraph").value.trim();
  let valid = true;
  if (!topic) {
    setFieldError("eventTopic", "topicError", "පින්කම හෝ ඉදිකිරීමේ මාතෘකාව ඇතුළත් කරන්න.");
    $("eventTopic").setAttribute("aria-invalid", "true");
    valid = false;
  }
  if (!state.refs.primary) {
    $("refError").textContent = "පින්කමට / ඉදිකිරීමට අදාළ ඡායාරූපයක් (2 වැනි කොටුව) අවශ්‍යයි.";
    $("refError").hidden = false;
    $("refsCard").classList.add("has-error");
    valid = false;
  }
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
  if (!valid) {
    const target = !topic ? $("eventTopic")
      : !state.refs.primary ? $("refsCard")
      : !name ? $("donorName")
      : !donation ? $("donation")
      : $("genderMale");
    if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusTarget = !topic ? $("eventTopic") : !name ? $("donorName") : !donation ? $("donation") : null;
    if (focusTarget && focusTarget.focus) focusTarget.focus({ preventScroll: true });
    return;
  }
  await proceedGenerate({ topic, name, donation, female, child, manual });
}

/**
 * The blessing is written into the panel of the ChatGPT sheet. The paragraph
 * needs somewhere to go, so the sheet is asked for first (once per session).
 */
async function proceedGenerate(fields) {
  if (!canGenerate()) {
    showGenerateError("නොමිලේ පත් " + FREE_GENERATION_LIMIT + " අවසන්. දිගටම පත් සෑදීමට ඇප් එක සක්‍රීය කරන්න.");
    refreshUsageUi();
    return;
  }
  if (!state.sheet) {
    showGenerateError("පළමුව ChatGPT එකෙන් පුණ්‍යානුමෝදනා පත සාදාගන්න, නැතහොත් screenshot එක paste කරන්න.");
    $("designBtn").focus({ preventScroll: false });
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

async function renderPoster({ topic, name, donation, female, child, manual }) {
  setBusy(true, "පුණ්‍යානුමෝදනා පත සකසමින්...");
  window.__pnmGen = "start ";
  try {
    await ensureFont();
    window.__pnmGen += "font ";
    await nextPaint();
    window.__pnmGen += "paint ";
    const text = buildReceiptText({ name, donation, female, child, manualParagraph: manual });
    window.__pnmGen += "text ";
    // The title is baked here rather than by renderReceipt: the sheet already
    // carries its own artwork, so the receipt only paints the blessing.
    const rendered = renderReceipt(state.sheet, state.region, text, null, {
      header: false,
      ai: true,
      align: state.align,
      // The topic heading lives at the top of the placeholder; the blessing
      // starts underneath it.
      topicTopRatio: topicRegionRatio(),
      bakeTitle: state.titleBox || null,
      titleImage: state.titleImage,
      topic
    });
    state.result = rendered;
    window.__pnmGen += "rendered ";
    state.donor = { name, female, child };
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
    window.__pnmGen += "error:" + (error && error.message) + " ";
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
  window.setTimeout(() => $("donorName").focus(), 350);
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

