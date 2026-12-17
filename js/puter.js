/**
 * Puter.js: the free, key-less route to the OpenAI GPT Image models.
 *
 * Puter.js exposes `puter.ai.txt2img()`, which runs on Puter's servers with no
 * API key, account or backend of our own: the user pays model (the end user's
 * Puter credits, or their free allowance) applies, never an app-owner bill.
 *
 * There are two supported ways to load it, and both end in the same global:
 *
 *   1. npm  - `npm install @heyputer/puter.js`
 *              `import { puter } from '@heyputer/puter.js';`
 *   2. CDN  - `<script src="https://js.puter.com/v2/"></script>`
 *
 * The CDN script is added by this module, so the app shell still loads
 * instantly (and offline) and nothing is fetched until the page is idle or the
 * user asks for an image. When the npm module has been imported its instance is
 * used instead, so the two never fight over `window.puter`.
 *
 * The tag is deliberately a plain classic script: `js.puter.com` answers with
 * no `Access-Control-Allow-Origin` header, so a `crossOrigin="anonymous"` tag
 * is rejected by the browser and the SDK never runs. Without the attribute the
 * script loads and defines the `puter` global.
 *
 * Signing in is Puter's own popup (`puter.auth.signIn()`); an account is only
 * needed to spend credits, and the window is opened from a click so browsers
 * allow it.
 */

const SDK_URL = "https://js.puter.com/v2/";
const LOAD_TIMEOUT_MS = 25000;

let npmPuter = null;
let sdkPromise = null;

/**
 * Hand the npm module's instance in (see the `import { puter } from
 * "@heyputer/puter.js"` path). Optional: the CDN loader covers the plain
 * static hosting this app is deployed to.
 */
export function usePuterInstance(instance) {
  if (instance && instance.ai) npmPuter = instance;
}

function existingPuter() {
  if (npmPuter) return npmPuter;
  const current = typeof window !== "undefined" ? window.puter : null;
  return current && current.ai ? current : null;
}

/** Resolve to a ready `puter` object, loading the CDN script if needed. */
export function loadPuter() {
  const ready = existingPuter();
  if (ready) return Promise.resolve(ready);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new PuterError("unavailable", "Puter.js නොමැත."));
      return;
    }
    const existingScript = document.querySelector("script[data-puter-sdk]");
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      const instance = existingPuter();
      if (ok && instance) {
        resolve(instance);
      } else {
        // Let the next attempt create a fresh tag instead of reusing a dead one.
        sdkPromise = null;
        if (existingScript) existingScript.remove();
        reject(new PuterError("sdk", sdkMessage(ok)));
      }
    };
    const timer = window.setTimeout(() => finish(true), LOAD_TIMEOUT_MS);
    if (existingScript) {
      existingScript.addEventListener("load", () => finish(true), { once: true });
      existingScript.addEventListener("error", () => finish(false), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.dataset.puterSdk = "1";
    script.addEventListener("load", () => finish(true), { once: true });
    script.addEventListener("error", () => finish(false), { once: true });
    document.head.appendChild(script);
  });
  return sdkPromise;
}

function sdkMessage(loaded) {
  if (navigator.onLine === false) {
    return "අන්තර්ජාල සම්බන්ධතාවක් නැත. පත සෑදීමට internet අවශ්‍යයි.";
  }
  return loaded
    ? "Puter.js load වූ නමුත් `puter.ai` හමු නොවීය. Page එක reload කර නැවත උත්සාහ කරන්න."
    : "Puter.js (js.puter.com) load කළ නොහැක. Ad-blocker එකක් හෝ firewall එකක් එය block කරන්නේද බලන්න.";
}

/**
 * Start loading in the background (page idle), so the first "generate" click
 * does not wait for the download and keeps the browser's click permission for
 * the sign-in popup.
 */
export function warmPuter() {
  const ready = existingPuter();
  if (ready) return Promise.resolve(ready);
  const start = () => loadPuter().catch(() => null);
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(start, { timeout: 4000 });
    return Promise.resolve(null);
  }
  window.setTimeout(start, 1200);
  return Promise.resolve(null);
}

/** True once Puter is available without loading anything new. */
export function puterReady() {
  return Boolean(existingPuter());
}

/** Who is signed in to Puter, or null. Never opens a window. */
export async function puterUser() {
  const puter = existingPuter();
  if (!puter || !puter.auth) return null;
  try {
    if (typeof puter.auth.getUser === "function") {
      const user = await puter.auth.getUser();
      return user && (user.username || user.email) ? user : null;
    }
    if (typeof puter.auth.isSignedIn === "function" && await puter.auth.isSignedIn()) {
      return { username: "Puter" };
    }
  } catch (error) {
    // "Unauthorized" simply means nobody is signed in yet.
    return null;
  }
  return null;
}

/**
 * Open Puter's sign-in window. Must be called straight from a click so the
 * browser allows the popup; resolves with the user once they are signed in.
 */
export async function puterSignIn() {
  const puter = await loadPuter();
  if (!puter.auth || typeof puter.auth.signIn !== "function") {
    throw new PuterError("sdk", "Puter sign-in මෙම SDK අනුවාදයේ නොමැත. Page එක reload කරන්න.");
  }
  try {
    const result = await puter.auth.signIn();
    const user = result && (result.username || result.email) ? result : await puterUser();
    return user || { username: "Puter" };
  } catch (error) {
    const text = String((error && (error.message || error.error)) || error);
    if (/popup|blocked|window/i.test(text)) {
      throw new PuterError("popup", "Puter sign-in window එක block විය. Browser එකේ popup allow කර නැවත උත්සාහ කරන්න.", error);
    }
    throw new PuterError("auth", "Puter sign-in අසාර්ථක විය: " + text, error);
  }
}

export class PuterError extends Error {
  constructor(code, message, cause = null) {
    super(message);
    this.name = "PuterError";
    this.code = code;
    this.cause = cause;
  }
}
