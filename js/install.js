/** PWA install helpers. iOS deliberately requires Share -> Add to Home Screen. */

let deferredPrompt = null;
let onAvailabilityChange = null;

export function isStandalone() {
  return Boolean(
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.navigator.standalone === true
  );
}

export function isIOS() {
  const ua = window.navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
}

export function isSafari() {
  const ua = window.navigator.userAgent || "";
  return isIOS() && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
}

export function hasInstallPrompt() {
  return Boolean(deferredPrompt);
}

export function initInstall({ onChange, onInstalled } = {}) {
  onAvailabilityChange = typeof onChange === "function" ? onChange : null;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    if (onAvailabilityChange) onAvailabilityChange();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    if (typeof onInstalled === "function") onInstalled();
    if (onAvailabilityChange) onAvailabilityChange();
  });
}

/** Returns { outcome: "accepted" | "dismissed" | "guide" | "standalone" | "error" }. */
export async function promptInstall() {
  if (isStandalone()) return { outcome: "standalone" };
  if (!deferredPrompt) return { outcome: "guide" };
  const prompt = deferredPrompt;
  deferredPrompt = null;
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (onAvailabilityChange) onAvailabilityChange();
    return { outcome: choice.outcome === "accepted" ? "accepted" : "dismissed" };
  } catch (error) {
    if (onAvailabilityChange) onAvailabilityChange();
    return { outcome: "error", error };
  }
}

export function installLeadText() {
  if (isStandalone()) return "ඇප් එක දැනටමත් Home Screen එකේ ඇත.";
  if (isIOS()) return "iPhone එකේ Safari මගින් Home Screen එකට එකතු කරගන්න.";
  return "ඇප් එක දුරකථනයේ Home Screen එකට එකතු කරගන්න.";
}