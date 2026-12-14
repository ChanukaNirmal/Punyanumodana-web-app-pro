import {
  canonicalRequest,
  createRequestKey,
  isSecureCryptoAvailable,
  verifyApproval
} from "./activation.js";
import {
  clearCustomTemplate,
  clearReferencePhoto,
  defaultRegion,
  getApproval,
  getRequestKey,
  getStyleVariant,
  getTemplateMode,
  getTitleVariant,
  loadActivationBackup,
  loadCustomTemplate,
  loadReferencePhoto,
  normalizeRegion,
  readRegion,
  readSetting,
  saveActivationBackup,
  saveCustomTemplate,
  saveReferencePhoto,
  setApproval,
  setInstallSeen,
  setRequestKey,
  setStyleVariant,
  setTemplateMode,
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
  detectRegion,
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
import { TITLE_VARIANTS, loadTitleImage, paintPoster, posterAspect } from "./poster.js";
import { analyzeReference, buildScene, generateBackground, THROTTLE_HINT_MS } from "./imagegen.js";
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

const state = {
  refs: { donor: null, primary: null, secondary: null },
  titleVariant: getTitleVariant(),
  styleVariant: getStyleVariant(),
  generated: null,
  generating: null,
  requestKey: "",
  approval: "",
  activated: false,
  templateCanvas: null,
  isCustom: false,
  measuredLayout: null,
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
let dragState = null;
let regionWorking = null;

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
  setupStaticEvents();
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

/** Restore the reference photos, then paint the poster once. */
async function startEditor() {
  // Paint first: the poster only needs the bundled title assets. The saved
  // reference photos come from IndexedDB, which a locked-down browser can stall
  // indefinitely, and they must never hold the preview hostage.
  await ensureFont();
  await loadTemplate();
  await restoreReferences();
  if (Object.values(state.refs).some(Boolean)) await renderTemplatePreview();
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
/* Topic + reference photos                                            */
/* ------------------------------------------------------------------ */

function currentTopic() {
  return $("eventTopic").value.replace(/\s+/g, " ").trim();
}

/**
 * How much of the placeholder the template's topic heading takes (0-1), so the
 * blessing text is laid out underneath it rather than over it.
 */
function topicRegionRatio() {
  const layout = state.measuredLayout;
  if (!layout || state.isCustom) return 0;
  const place = layout.placeholderBox;
  const box = layout.topicBox;
  if (!place || !box || place.height <= 0) return 0;
  const ratio = (box.y + box.height - place.y + Math.round(10 * layout.scale)) / place.height;
  return Math.max(0, Math.min(0.9, ratio));
}

function updateTopicCount() {
  const value = $("eventTopic").value;
  $("topicCount").textContent = value.length + " / 160";
}

function onTopicEdited() {
  updateTopicCount();
  $("topicError").hidden = true;
  $("eventTopic").removeAttribute("aria-invalid");
  renderTemplatePreview();
}

function onTitlePicked(event) {
  state.titleVariant = TITLE_VARIANTS.some((item) => item.id === event.target.value)
    ? event.target.value
    : "title1";
  setTitleVariant(state.titleVariant);
  // The title is painted locally, so the AI header stays valid.
  renderTemplatePreview();
}

function onStylePicked(event) {
  state.styleVariant = event.target.value || "serene";
  setStyleVariant(state.styleVariant);
  // A different style means a different painting; ask again next time.
  if (state.generated && !state.generating) {
    state.generated = null;
    designTemplate({ force: true });
  }
}

function setReference(slot, image, source) {
  const current = state.refs[slot];
  if (current && current.url && current.url.startsWith("blob:")) URL.revokeObjectURL(current.url);
  state.refs[slot] = { image, url: source };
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
  await clearReferencePhoto(slot);
  // A different set of photos means a different painting; drop the old one so
  // the next generate asks the API again.
  if (slot !== "donor") state.generated = null;
  await renderTemplatePreview();
}

function updatePhotoCount() {
  const count = REF_SLOTS.filter((slot) => state.refs[slot]).length;
  $("photoCount").textContent = state.refs.primary
    ? count + " / 3 අදාළ ඡායාරූප"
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
    setReference(activeRefSlot, image, source);
    saveReferencePhoto(activeRefSlot, blob).catch(() => {});
    $("refError").hidden = true;
    $("refsCard").classList.remove("has-error");
    setBusy(false);
    await renderTemplatePreview();
    showToast("ඡායාරූපය එක් කරන ලදී.");
    // The photos define the template, so ask the free image API for it now.
    if (state.refs.primary) designTemplate();
  } catch (error) {
    showToast(error.message || "ඡායාරූපය කියවිය නොහැක.");
  } finally {
    input.value = "";
    setBusy(false);
  }
}

/**
 * Design the template with the free image API from the reference photos, then
 * redraw the sheet with it. Silent: a failure keeps the local painted template.
 * The public API throttles bursts, so a throttled attempt is retried once after
 * a pause before the local template is kept.
 */
async function designTemplate({ force = false } = {}) {
  if (!state.refs.primary) return null;
  if (state.generating) return state.generating;
  const stage = $("templateStage");
  stage.classList.add("is-generating");
  try {
    let image = await refreshGeneratedBackground({ force });
    if (!image && navigator.onLine !== false && state.refs.primary) {
      stage.dataset.status = "throttled";
      await new Promise((resolve) => window.setTimeout(resolve, THROTTLE_HINT_MS));
      if (!state.generated) image = await refreshGeneratedBackground({ force: true });
    }
    if (image) {
      await renderTemplatePreview();
      showToast("ඡායාරූපවලට ගැලපෙන template එක සකසන ලදී.");
    } else if (navigator.onLine === false) {
      showToast("අන්තර්ජාලය නොමැතිව දේශීය template එක භාවිත වේ.");
    } else {
      showToast("AI template එක ලැබුණේ නැත. දේශීය template එක භාවිත වේ.");
    }
    return image;
  } finally {
    delete stage.dataset.status;
    stage.classList.remove("is-generating");
  }
}

/** Cap the long edge and re-encode so IndexedDB and canvas stay fast on phones. */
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
      setReference(slot, image, source);
    } catch (error) {
      // A broken entry is simply treated as empty.
    }
  }
  updatePhotoCount();
}

/* ------------------------------------------------------------------ */
/* Template (built-in generated poster or an uploaded one)             */
/* ------------------------------------------------------------------ */

function isCustomTemplate() {
  return getTemplateMode() === "custom";
}

/** Paint the built-in poster at `width` px (final layout scaled down). */
async function paintBuiltInPreview(width) {
  const topic = currentTopic();
  const titleImage = await loadTitleImage(state.titleVariant);
  const { canvas, layout, measured } = await paintPoster({
    topic,
    titleImage,
    sidePhoto: state.refs.primary ? state.refs.primary.image : null,
    bannerPhoto: state.refs.secondary ? state.refs.secondary.image : null,
    donorPhoto: state.refs.donor ? state.refs.donor.image : null,
    background: state.generated ? state.generated.image : null,
    width
  });
  return { canvas, layout, measured };
}

async function loadTemplate() {
  state.loading = true;
  try {
    await loadTemplateInner();
  } catch (error) {
    state.loadError = String(error && (error.stack || error.message || error));
  } finally {
    state.loading = false;
  }
}

async function loadTemplateInner() {
  if (isCustomTemplate()) {
    const blob = await loadCustomTemplate();
    if (blob) {
      let url = "";
      try {
        url = URL.createObjectURL(blob);
        const image = await loadImage(url);
        state.templateCanvas = rasterizeTemplate(image, false);
        state.isCustom = true;
        state.region = readRegion();
        renderTemplatePreview();
        return;
      } catch (error) {
        state.templateCanvas = null;
      } finally {
        if (url) URL.revokeObjectURL(url);
      }
    }
  }
  if (getTemplateMode() === "custom") setTemplateMode("builtin");
  state.isCustom = false;
  await renderTemplatePreview();
}

let previewRenderToken = 0;

/**
 * The built-in poster is painted at final resolution (1600 px wide) as a data
 * URL, so the preview and render.js use exactly the same pixels; the DOM canvas
 * only ever draws a downscaled copy. Low-memory browsers can fail to allocate
 * the large canvas, so progressively smaller widths are tried.
 */
async function paintTemplateDataUrl() {
  for (const width of [1600, 1280, 1000]) {
    const painted = await paintBuiltInPreview(width);    const url = painted.canvas.toDataURL("image/png");
    const image = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth || image.width;
    canvas.height = image.naturalHeight || image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return { canvas, region: painted.layout.region, measured: painted.measured, layout: painted.layout };
  }
  throw new Error("පෝස්ටරය සෑදීමට නොහැක");
}

async function renderTemplatePreview() {
  const canvas = $("templatePreview");
  const token = ++previewRenderToken;
  $("templateStage").classList.toggle("is-generating", Boolean(state.generating));
  if (!isCustomTemplate()) {
    try {
      const painted = await paintTemplateDataUrl();
      if (token !== previewRenderToken) return;
      state.templateCanvas = painted.canvas;
      state.region = painted.region;
      state.measured = painted.measured;
      state.measuredLayout = painted.layout;
      drawPreviewCanvas(canvas, painted.canvas);
      if (state.generating) paintGeneratingBadge(canvas, painted.layout);
      updateRegionOverlay();
      updateTemplateMeta();
      return;
    } catch (error) {
      // Fall through to a static preview below.
    }
  }
  if (!state.templateCanvas) {
    canvas.width = 600;
    canvas.height = Math.round(600 / posterAspect());
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#FFF6E4";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return;
  }
  drawPreviewCanvas(canvas, state.templateCanvas);
  updateRegionOverlay();
  updateTemplateMeta();
}

function drawPreviewCanvas(target, source) {
  const preview = previewCanvas(source, 900);
  target.width = preview.width;
  target.height = preview.height;
  const ctx = target.getContext("2d");
  ctx.drawImage(preview, 0, 0);
}

function paintGeneratingBadge(canvas, layout) {
  const ctx = canvas.getContext("2d");
  const scale = canvas.width / layout.width;
  const box = layout.placeholderBox;
  const x = box.x * scale;
  const y = box.y * scale;
  const width = box.width * scale;
  const height = box.height * scale;
  ctx.save();
  ctx.fillStyle = "rgba(255, 250, 236, 0.82)";
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = "#7A5B3E";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "600 " + Math.max(10, Math.round(width * 0.042)) + "px \"Noto Serif Sinhala\", Georgia, serif";
  ctx.fillText("ලස්සන template එක සකසමින්...", x + width / 2, y + height / 2);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Free image generation (optional header painting)                    */
/* ------------------------------------------------------------------ */

/**
 * Ask the free, keyless image API for a Buddhist header painting described
 * from the reference photos. Never throws: a failure keeps the painted header.
 */
async function refreshGeneratedBackground({ force = false } = {}) {
  if (!state.refs.primary && !state.refs.secondary) return null;
  if (state.generating) return state.generating;
  if (!force && state.generated && state.generated.signature === generatedSignature()) {
    return state.generated.image;
  }
  state.generating = (async () => {
    try {
      const signature = generatedSignature();
      const analyses = [];
      for (const slot of ["primary", "secondary"]) {
        const ref = state.refs[slot];
        if (ref) analyses.push(await analyzeReference(ref.image));
      }
      const scene = buildScene(analyses, { full: false });
      const image = await generateBackground({
        scene,
        style: state.styleVariant,
        width: 1536,
        height: 512
      });
      if (!image) {
        // Keep an earlier painting that still matches what is on screen.
        if (state.generated && state.generated.signature !== signature) state.generated = null;
        return null;
      }
      state.generated = { image, signature, at: Date.now(), scene };
      return image;
    } catch (error) {
      return null;
    } finally {
      state.generating = null;
    }
  })();
  return state.generating;
}

function generatedSignature() {
  return [
    state.titleVariant,
    state.styleVariant,
    currentTopic(),
    REF_SLOTS.filter((slot) => state.refs[slot]).join(",")
  ].join("|");
}

function setGenerateBusy(on) {
  $("generateBtn").disabled = Boolean(on) || state.busy;
  $("generateBtn").classList.toggle("is-working", Boolean(on));
  $("generateBtnText").textContent = on ? "Template එක සකසමින්..." : "පුණ්‍යානුමෝදනා පත සාදන්න";
  document.body.classList.toggle("is-generating", Boolean(on));
}

function updateRegionOverlay() {
  const overlay = $("regionOverlay");
  const region = normalizeRegion(state.region || DEFAULT_REGION);
  overlay.style.left = (region.left * 100) + "%";
  overlay.style.top = (region.top * 100) + "%";
  overlay.style.width = ((region.right - region.left) * 100) + "%";
  overlay.style.height = ((region.bottom - region.top) * 100) + "%";
  overlay.classList.toggle("is-tight", region.right - region.left < 0.35);
}

function updateTemplateMeta() {
  if (!state.templateCanvas) return;
  const name = state.isCustom ? "ඔබගේ template එක" : "සාමාන්‍ය පෝස්ටරය";
  $("templateName").textContent = name;
  $("templateSize").textContent = state.templateCanvas.width + " × " + state.templateCanvas.height + " px";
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
  setBusy(true, "Template එක සකසමින්...");
  try {
    const image = await imageFromFile(file);
    const canvas = rasterizeTemplate(image, false);
    const detected = detectRegion(canvas);
    const blob = await canvasToBlob(canvas, "image/png");
    const saved = await saveCustomTemplate(blob);
    if (saved) setTemplateMode("custom");
    state.templateCanvas = canvas;
    state.isCustom = true;
    state.region = detected;
    writeRegion(detected);
    await renderTemplatePreview();
    showToast(saved
      ? "Template එක සුරකින ලදී. පෙළ ස්ථානය අවශ්‍ය නම් සකසන්න."
      : "Template එක මෙම session එකේ පමණි; browser storage අවහිරයි.");
  } catch (error) {
    showToast(error.message || "Template එක load කිරීමට නොහැක.");
  } finally {
    input.value = "";
    setBusy(false);
  }
}

async function resetTemplate() {
  await clearCustomTemplate();
  setTemplateMode("builtin");
  state.region = defaultRegion();
  writeRegion(state.region);
  await loadTemplate();
  showToast("සාමාන්‍ය පෝස්ටරය යොදා ගන්නා ලදී.");
}

function openRegionEditor() {
  if (!state.templateCanvas) {
    showToast("පළමුව template එක load කරන්න.");
    return;
  }
  const preview = previewCanvas(state.templateCanvas, 1000);
  const html = [
    "<p class=\"eyebrow\">පෙළ ස්ථානය</p>",
    "<h2>පෙළ තබන කොටුව සකසන්න</h2>",
    "<p class=\"modal-lede\">කොටුව ඇතුළතින් අදින්න. මුල් කොන් 4න් ප්‍රමාණය වෙනස් කරන්න. පෙළ මෙම කොටුව තුළම රැඳේ.</p>",
    "<div class=\"region-stage\"><canvas id=\"regionCanvas\"></canvas>",
    "<div id=\"regionBox\" class=\"region-box\">",
    "<span class=\"region-label\">පෙළ</span>",
    "<i class=\"region-handle nw\" data-handle=\"nw\"></i>",
    "<i class=\"region-handle ne\" data-handle=\"ne\"></i>",
    "<i class=\"region-handle sw\" data-handle=\"sw\"></i>",
    "<i class=\"region-handle se\" data-handle=\"se\"></i>",
    "</div></div>",
    "<p class=\"hint\">උඩ/පහළ හෝ දකුණ/වම අදින්න. සුරකින්න ඔබන විට මෙම ස්ථානය මතක තබා ගනී.</p>",
    "<div class=\"modal-actions\"><button class=\"btn btn-quiet\" data-close>අවලංගු</button><button class=\"btn btn-primary\" id=\"saveRegionBtn\">සුරකින්න</button></div>"
  ].join("");
  const modal = openModal(html, { wide: true });
  const canvas = $("regionCanvas");
  canvas.width = preview.width;
  canvas.height = preview.height;
  canvas.getContext("2d").drawImage(preview, 0, 0);
  regionWorking = { ...normalizeRegion(state.region || DEFAULT_REGION) };
  const box = $("regionBox");
  const stage = canvas.parentElement;
  const paint = () => {
    box.style.left = (regionWorking.left * 100) + "%";
    box.style.top = (regionWorking.top * 100) + "%";
    box.style.width = ((regionWorking.right - regionWorking.left) * 100) + "%";
    box.style.height = ((regionWorking.bottom - regionWorking.top) * 100) + "%";
  };
  paint();
  box.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    const handle = event.target && event.target.dataset ? event.target.dataset.handle : "";
    dragState = {
      handle: handle || "move",
      startX: event.clientX,
      startY: event.clientY,
      start: { ...regionWorking }
    };
    box.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  box.addEventListener("pointermove", (event) => {
    if (!dragState) return;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = (event.clientX - dragState.startX) / rect.width;
    const dy = (event.clientY - dragState.startY) / rect.height;
    regionWorking = resizeRegion(dragState.start, dragState.handle, dx, dy);
    paint();
  });
  const endDrag = (event) => {
    if (!dragState) return;
    dragState = null;
    try { box.releasePointerCapture(event.pointerId); } catch (error) { /* already released */ }
  };
  box.addEventListener("pointerup", endDrag);
  box.addEventListener("pointercancel", endDrag);
  $("saveRegionBtn").addEventListener("click", () => {
    state.region = normalizeRegion(regionWorking);
    writeRegion(state.region);
    updateRegionOverlay();
    modal.close();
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
 * The free image API is asked for a header painting before the poster is
 * composed. It is a bonus: when offline or rate limited the painted header is
 * used and the poster still renders.
 */
async function proceedGenerate(fields) {
  if (!canGenerate()) {
    showGenerateError("නොමිලේ පත් " + FREE_GENERATION_LIMIT + " අවසන්. දිගටම පත් සෑදීමට ඇප් එක සක්‍රීය කරන්න.");
    refreshUsageUi();
    return;
  }
  if (!state.generated || state.generated.signature !== generatedSignature() || state.generating) {
    setBusy(true, "ලස්සන template එක සකසමින්...");
    $("templateStage").classList.add("is-generating");
    try {
      await refreshGeneratedBackground();
      await renderTemplatePreview();
    } finally {
      setBusy(false);
      $("templateStage").classList.remove("is-generating");
    }
  }
  if (!state.templateCanvas) {
    showGenerateError("Template එක load කළ නොහැක. නැවත උත්සාහ කරන්න.");
    return;
  }
  await renderPoster(fields);
}

async function renderPoster({ topic, name, donation, female, child, manual }) {
  setBusy(true, "පුණ්‍යානුමෝදනා පත සකසමින්...");
  try {
    await ensureFont();
    await nextPaint();
    const text = buildReceiptText({ name, donation, female, child, manualParagraph: manual });
    // A saved donor portrait is placed on the template beforehand, so keep its
    // space reserved even when the portrait itself has not loaded yet.
    const rendered = renderReceipt(state.templateCanvas, state.region, text, null, {
      header: !state.isCustom,
      reservePhoto: Boolean(state.refs.donor),
      // The topic heading lives at the top of the placeholder; the blessing
      // starts underneath it.
      topicTopRatio: topicRegionRatio()
    });
    state.result = rendered;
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
    showToast(state.generated
      ? "පත සාදන ලදී. PNG, PDF හෝ share භාවිත කරන්න."
      : "පත සාදන ලදී (අන්තර්ජාල රූපය නොමැතිව).");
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


