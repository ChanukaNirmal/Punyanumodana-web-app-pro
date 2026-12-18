/* Offline shell for the Punyanumodana web app. No backend, no analytics. */
const CACHE_NAME = "punyanumodana-web-v3.0.0";
/** Holds a poster shared into the app from ChatGPT until the page picks it up. */
const SHARED_CACHE = "pnm-shared";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./js/app.js",
  "./js/activation.js",
  "./js/storage.js",
  "./js/text.js",
  "./js/render.js",
  "./js/poster.js",
  "./js/imagegen.js",
  "./js/golden.js",
  "./js/detect.js",
  "./js/overlay.js",
  "./js/ai.js",
  "./js/pdf.js",
  "./js/pirith.js",
  "./js/dharma.js",
  "./js/crop.js",
  "./js/install.js",
  "./assets/template.png",
  "./assets/golden-style-ref.jpg",
  "./assets/title1.png",
  "./assets/title2.png",
  "./assets/title3.png",
  "./assets/NotoSerifSinhala.ttf",
  "./assets/OFL.txt",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // One missing file must not break the whole install.
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME && key !== SHARED_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Web Share Target: ChatGPT's "Share" menu can send the generated poster here
  // (Android). It is parked in a cache and the page imports it on load.
  if (request.method === "POST" && url.origin === self.location.origin && url.pathname.endsWith("/share-target")) {
    event.respondWith((async () => {
      try {
        const form = await request.formData();
        const file = form.get("poster");
        if (file && file.size) {
          const cache = await caches.open(SHARED_CACHE);
          await cache.put("shared-poster", new Response(file, { headers: { "content-type": file.type || "image/png" } }));
        }
      } catch (error) {
        // The page will simply find nothing and ask for the gallery instead.
      }
      return Response.redirect(new URL("./?shared=1", self.registration.scope).href, 303);
    })());
    return;
  }

  if (request.method !== "GET") return;
  if (url.origin !== self.location.origin) {
    // Puter.js (https://js.puter.com/v2/) is intentionally left to the network:
    // caching the SDK would hide its updates from the page.
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("./index.html"))
    );
    return;
  }

  // Network first so that a web update reaches users (including the Android
  // WebView wrapper) on the next load; the cache is only the offline fallback.
  event.respondWith(
    fetch(request).then((response) => {
      if (response && response.ok && response.type === "basic") {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return response;
    }).catch(() => caches.match(request))
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});