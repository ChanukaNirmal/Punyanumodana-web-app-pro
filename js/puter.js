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
 * The CDN script is added by this module on the first use, so the app shell
 * still loads instantly (and offline) and nothing is fetched until the user
 * actually asks for an image. When the npm module has been imported its
 * instance is used instead, so the two never fight over `window.puter`.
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
        reject(new PuterError("sdk",
          navigator.onLine === false
            ? "අන්තර්ජාල සම්බන්ධතාවක් නැත. පත සෑදීමට internet අවශ්‍යයි."
            : "Puter.js load වූයේ නැත. Internet සම්බන්ධතාවය පරීක්ෂා කර නැවත උත්සාහ කරන්න."));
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
    script.crossOrigin = "anonymous";
    script.dataset.puterSdk = "1";
    script.addEventListener("load", () => finish(true), { once: true });
    script.addEventListener("error", () => finish(false), { once: true });
    document.head.appendChild(script);
  });
  return sdkPromise;
}

/** True once Puter is available without loading anything new. */
export function puterReady() {
  return Boolean(existingPuter());
}

export class PuterError extends Error {
  constructor(code, message, cause = null) {
    super(message);
    this.name = "PuterError";
    this.code = code;
    this.cause = cause;
  }
}
