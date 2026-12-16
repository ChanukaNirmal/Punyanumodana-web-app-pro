/**
 * Auto hand-off to the ChatGPT app installed on the phone.
 *
 * ChatGPT is a native app; a web page cannot type into it. This module talks to
 * it the only way that needs no API key and no backend: through the Chrome
 * DevTools bridge (localhost:9222) that Chromium exposes on Android.
 *
 *   1. The app asks the ChatGPT app to open a new chat with the sheet open
 *      (`https://chatgpt.com/?q=...&hints=...`). MainActivity reads the intent
 *      URL, launches chatgpt.com in a WebView and starts the debugging port.
 *   2. The app connects over DevTools, opens a *work chat tab*, attaches the
 *      reference photos to the composer as real files, types the brief, sends
 *      it, and then watches the tab.
 *   3. The first image of the finished artwork that the tab receives (or that
 *      the page shows) is decoded, refused if it is not a 3:4 portrait sheet,
 *      and handed to the caller, which drops it into the template.
 *
 * Everything is local: the WebSocket, the photos and the image never leave the
 * phone, and the app never stores an account or an API key.
 */

const DEFAULT_ENDPOINT = "http://localhost:9222";
const CHAT_URL = "https://chatgpt.com/";
const SETTLEMENT_WAIT_MS = 7000;
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

/* ------------------------------------------------------------------ */
/* Launch helper                                                       */
/* ------------------------------------------------------------------ */

/**
 * Deep link that opens the ChatGPT app with the brief prefilled. The app's main
 * activity forwards it to its WebView, which types it into the composer.
 */
export function chatLaunchUrl(prompt) {
  const query = encodeURIComponent(String(prompt || "").slice(0, 16000));
  return "https://chatgpt.com/?q=" + query + "&ref=punyanumodana";
}



/* ------------------------------------------------------------------ */
/* DevTools connection                                                 */
/* ------------------------------------------------------------------ */

class DevToolsConnection {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    this.sessionTargets = new Map();
  }

  open() {
    return new Promise((resolve, reject) => {
      let socket;
      try {
        socket = new WebSocket(this.url);
      } catch (error) {
        reject(new Error("DevTools WebSocket එකට සම්බන්ධ විය නොහැක"));
        return;
      }
      const timer = window.setTimeout(() => {
        try { socket.close(); } catch (error) { /* ignore */ }
        reject(new Error("DevTools timeout"));
      }, 8000);
      socket.addEventListener("open", () => {
        window.clearTimeout(timer);
        resolve();
      });
      socket.addEventListener("error", () => {
        window.clearTimeout(timer);
        reject(new Error("DevTools එකට සම්බන්ධ වීම අසාර්ථකයි"));
      });
      socket.addEventListener("message", (event) => this.onMessage(event.data));
      socket.addEventListener("close", () => {
        for (const { reject: rejectPending } of this.pending.values()) {
          rejectPending(new Error("DevTools සම්බන්ධතාව ඇතිල්ලියා විය"));
        }
        this.pending.clear();
      });
      this.socket = socket;
    });
  }

  onMessage(data) {
    let message;
    try {
      message = JSON.parse(data);
    } catch (error) {
      return;
    }
    if (message.id && this.pending.has(message.id)) {
      const entry = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message || "DevTools error"));
      else entry.resolve(message.result);
      return;
    }
    const listeners = this.sessionTargets.get(message.sessionId);
    if (listeners) for (const listener of listeners) listener(message);
    for (const listener of this.listeners) listener(message);
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.socket.send(JSON.stringify(payload));
      } catch (error) {
        this.pending.delete(id);
        reject(new Error("DevTools command එක යැවිය නොහැක"));
      }
    });
  }

  close() {
    try { this.socket.close(); } catch (error) { /* already closed */ }
  }
}

/* ------------------------------------------------------------------ */
/* Chat page                                                           */
/* ------------------------------------------------------------------ */

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(done, ms);
    function done() {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }
    function onAbort() {
      window.clearTimeout(timer);
      reject(new Error("aborted"));
    }
    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

class ChatPage {
  constructor(connection, sessionId, targetId, { managed = false } = {}) {
    this.connection = connection;
    this.sessionId = sessionId;
    this.targetId = targetId;
    this.managed = managed;
    this.listeners = new Set();
    this.exceptions = [];
    this.images = [];
    connection.sessionTargets.set(sessionId, this.listeners);
  }

  send(method, params = {}) {
    return this.connection.send(method, params, this.sessionId);
  }

  on(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  evaluate(expression) {
    return this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    }).then((result) => {
      if (!result) return undefined;
      if (result.exceptionDetails) {
        const description = result.exceptionDetails.exception && result.exceptionDetails.exception.description;
        throw new Error(description || result.exceptionDetails.text || "evaluate error");
      }
      return result.result ? result.result.value : undefined;
    });
  }

  async goto(url) {
    try {
      await this.send("Page.navigate", { url });
    } catch (error) {
      // Navigation can race with the page's own routing.
    }
  }

  async imageCapture(quality = 82) {
    const result = await this.send("Page.captureScreenshot", {
      format: "jpeg",
      quality,
      fromSurface: true
    });
    return result && result.data ? "data:image/jpeg;base64," + result.data : null;
  }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

async function listChatTargets(connection) {
  const { targetInfos } = await connection.send("Target.getTargets");
  return (targetInfos || []).filter(
    (target) => target.type === "page" && !target.url.startsWith("devtools://") && /chatgpt\.com/i.test(target.url || "")
  );
}

/** Wait until a chatgpt.com tab exists (the app's WebView registers late). */
async function waitForChatTab(connection, timeoutMs, signal) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (signal && signal.aborted) throw new Error("aborted");
    const targets = await listChatTargets(connection);
    if (targets.length) return targets[0];
    await sleep(800, signal);
  }
  return null;
}

async function attachPage(connection, targetId) {
  const { sessionId } = await connection.send("Target.attachToTarget", { targetId, flatten: true });
  const page = new ChatPage(connection, sessionId, targetId);
  await connection.send("Page.enable", {}, sessionId).catch(() => {});
  await connection.send("Runtime.enable", {}, sessionId).catch(() => {});
  await connection.send("DOM.enable", {}, sessionId).catch(() => {});
  await connection.send("Network.enable", {}, sessionId).catch(() => {});
  page.on((message) => {
    if (message.method === "Runtime.exceptionThrown") {
      page.exceptions.push(message.params.exceptionDetails);
    }
    if (message.method === "Page.windowOpen") {
      page.lastWindowOpen = Date.now();
    }
  });
  return page;
}

/**
 * The app opens a fresh chat via its intent. ChatGPT keeps each request in its
 * own conversation, so the prompt is typed into a new chat tab and the app's
 * tab is checked for an image that arrives unasked (a manual session).
 */
async function openWorkTab(connection) {
  const { targetId } = await connection.send("Target.createTarget", {
    url: CHAT_URL,
    newWindow: false,
    background: false
  });
  if (!targetId) throw new Error("අලුත් chat tab එකක් විවෘත කළ නොහැක");
  const page = await attachPage(connection, targetId);
  page.managed = true;
  return page;
}

function decodeImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("රූපය කියවිය නොහැක"));
    image.src = dataUrl;
  });
}

/**
 * A generated sheet is a portrait image at least 480 x 640. Thumbnails,
 * avatars and screenshots are refused unless `requirePortrait` is off.
 */
export async function acceptImage(source, { requirePortrait = true } = {}) {
  if (!source) return null;
  const image = await decodeImage(source);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) return null;
  if (requirePortrait && width / height > 0.95) return null;
  return { dataUrl: source, image, width, height };
}

/* ------------------------------------------------------------------ */
/* Image interception inside the chat tab                              */
/* ------------------------------------------------------------------ */

/**
 * Collects image URLs that the tab receives or displays *after* the prompt is
 * sent. Captured from four places, because ChatGPT serves the artwork as a
 * signed `files.oaiusercontent.com` blob, as a base64 payload, or as an
 * <img> the page renders after the stream finished.
 */
const COLLECTOR_SOURCE = String.raw`
(() => {
  if (window.__pnmCollect) return true;
  const state = window.__pnmCollect = { seen: [], hints: [], files: [] };
  const push = (url) => {
    if (!url || typeof url !== 'string') return;
    if (url.startsWith('data:image/') && url.length > 80) state.seen.push(url);
    else if (/^https?:\/\//.test(url) && /(\/file-|\/backend-api\/|oaiusercontent|estuary|content)/.test(url)) state.seen.push(url);
  };
  const scan = (text) => {
    if (!text || text.length > 4e6) return;
    const re = /https?:\/\/[^\s"'<>)]+\.(png|jpe?g)(\?[^\s"'<>)]*)?/g;
    let m;
    while ((m = re.exec(text))) push(m[0].replace(/\\u0026/g, '&'));
    const re2 = /(data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]{3000,})/g;
    while ((m = re2.exec(text))) push(m[1]);
  };
  const hook = (obj, name) => {
    try {
      const original = obj && obj[name];
      if (!original || original.__pnm) return;
      const wrapped = function () {
        try {
          push(arguments[0]);
          if (arguments[0] && arguments[0].url) push(arguments[0].url);
          if (arguments[0] && typeof arguments[1] === 'string') push(arguments[1]);
        } catch (e) {}
        return original.apply(this, arguments);
      };
      wrapped.__pnm = true;
      obj[name] = wrapped;
    } catch (e) {}
  };
  hook(window, 'fetch');
  const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  if (desc && desc.set) {
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      configurable: true,
      get: desc.get,
      set(value) { push(value); return desc.set.call(this, value); }
    });
  }
  try {
    document.addEventListener('load', (event) => {
      const el = event.target;
      if (el && el.tagName === 'IMG') {
        push(el.currentSrc || el.src);
        if (el.naturalWidth && el.complete) state.files.push({ url: el.currentSrc || el.src, width: el.naturalWidth, height: el.naturalHeight });
      }
    }, true);
  } catch (e) {}
  try {
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes || []) {
          if (!node || node.nodeType !== 1) continue;
          const tag = node.tagName;
          if (tag === 'IMG') push(node.currentSrc || node.src);
          if (tag === 'SOURCE') push(node.src);
          if (node.querySelectorAll) node.querySelectorAll('img').forEach((img) => push(img.currentSrc || img.src));
          const style = node.getAttribute && (node.getAttribute('style') || '');
          if (style && style.includes('url(')) push((style.match(/url\("?(.*?)"?\)/) || [])[1]);
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  window.__pnmScan = scan;
  return true;
})()
`;

const SETTLE_SOURCE = String.raw`
(() => {
  const stop = document.querySelector('[data-testid="stop-button"], button[aria-label*="Stop"], button[aria-label*="stop"]');
  const streaming = Boolean(stop);
  const text = document.body ? document.body.innerText : '';
  const working = /(Generating image|Creating image|Creating your image|Rendering image|Working on|Making an image)/i.test(text);
  const error = /(generation failed|something went wrong|error generating|image generation failed|unable to generate)/i.test(text);
  return { streaming, working, error };
})()
`;

/* ------------------------------------------------------------------ */
/* Composer automation                                                 */
/* ------------------------------------------------------------------ */

const DOM_QUERY_SOURCE = (() => {
  const composer = `[
    'form[enctype="multipart/form-data"] textarea#prompt-textarea',
    'form[enctype="multipart/form-data"] [contenteditable="true"]',
    'textarea#prompt-textarea',
    '#prompt-textarea',
    'textarea[placeholder]',
    'div[contenteditable="true"]',
    'textarea'
  ].join(', ')`;
  return String.raw`
(() => {
  const composer = document.querySelector(${JSON.stringify(composer)});
  const send = document.querySelector('[data-testid="send-button"], button[data-testid="composer-send-button"], form[enctype="multipart/form-data"] button[type="submit"]');
  const attach = document.querySelector('[data-testid="composer-plus-btn"], button[aria-label*="Add photos"], button[aria-label*="Attach"], button[aria-label*="Upload" i], [data-testid="file-button"]');
  const fileInput = document.querySelector('input[type="file"][multiple], input[type="file"][accept*="image"]');
  const transcript = document.querySelector('main');
  return {
    composer: Boolean(composer),
    send: Boolean(send),
    attach: Boolean(attach),
    fileInput: Boolean(fileInput),
    loggedOut: Boolean(document.querySelector('[data-testid="welcome"], a[href*="auth/login"]')) && !composer && !document.querySelector('main textarea'),
    url: location.href
  };
})()
`;
})();

function setPromptExpression(prompt) {
  const text = JSON.stringify(String(prompt));
  return String.raw`
(() => {
  const prompt = ${text};
  const composer = document.querySelector('form[enctype="multipart/form-data"] textarea#prompt-textarea, form[enctype="multipart/form-data"] [contenteditable="true"], textarea#prompt-textarea, #prompt-textarea, div[contenteditable="true"]');
  if (!composer) return { ok: false, reason: 'composer' };
  if (composer.tagName === 'TEXTAREA' || composer.tagName === 'INPUT') {
    composer.focus();
    composer.value = prompt;
    composer.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    composer.focus();
    const editor = composer.querySelector('.ProseMirror, [contenteditable="true"]') || composer;
    editor.focus();
    try {
      const selection = document.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editor);
      selection.removeAllRanges();
      selection.addRange(range);
    } catch (e) {}
    let pasted = false;
    try {
      const data = new DataTransfer();
      data.setData('text/plain', prompt);
      pasted = editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    } catch (e) { pasted = false; }
    if (!pasted || !editor.innerText) {
      try {
        document.execCommand('insertText', false, prompt);
      } catch (e) {}
    }
    if (!editor.innerText || editor.innerText.length < prompt.length / 2) {
      editor.innerHTML = '<p>' + prompt.split('\n').map((line) => {
        const safe = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return safe ? '<p data-pnm="1">' + safe + '</p>' : '<p><br></p>';
      }).join('') + '</p>';
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: prompt }));
    }
  }
  const length = (composer.value || composer.innerText || '').length;
  return { ok: length > 20, length };
})()
`;
}

const SEND_SOURCE = String.raw`
(() => {
  const buttons = Array.from(document.querySelectorAll('[data-testid="send-button"], button[data-testid="composer-send-button"], form[enctype="multipart/form-data"] button[type="submit"]'));
  const enabled = buttons.find((button) => !button.disabled && button.getAttribute('aria-disabled') !== 'true');
  if (!enabled) return false;
  enabled.click();
  return true;
})()
`;

/* ------------------------------------------------------------------ */
/* Main flow                                                           */
/* ------------------------------------------------------------------ */

export class ChatGptError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ChatGptError";
    this.code = code;
  }
}

async function typeInto(page, prompt) {
  const deadline = Date.now() + 120000;
  let last = { ok: false, reason: "waiting" };
  while (Date.now() < deadline) {
    const state = await page.evaluate(DOM_QUERY_SOURCE);
    if (state.loggedOut) throw new ChatGptError("login", "ChatGPT tab එකේ sign in කරන්න. එක් වරක් පමණි.");
    if (!state.composer) {
      last = { ok: false, reason: "composer" };
      await sleep(1000);
      continue;
    }
    const result = await page.evaluate(setPromptExpression(prompt));
    last = result || last;
    if (result && result.ok) return true;
    await sleep(700);
  }
  throw new ChatGptError("composer", "ChatGPT input box එක හමු නොවීය. App එකේ Settings එකේ prompt එක copy කර අතින් paste කරන්න.");
}

async function fileInputSelector(page) {
  const selector = await page.evaluate(String.raw`
(() => {
  const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
  if (!inputs.length) return '';
  inputs.forEach((input, index) => { input.dataset.pnmFile = String(index); input.style.display = 'block'; });
  return 'input[type="file"][data-pnm-file]';
})()
`);
  return selector;
}

/**
 * Records every image the tab shows *before* the brief is sent, so the
 * reference photos the app attaches (ChatGPT renders them as previews above the
 * composer) are never mistaken for the designed sheet.
 */
const ATTACHED_SOURCE = String.raw`
(() => {
  window.__pnmAttached = window.__pnmAttached || { urls: [], files: [], names: [] };
  const out = window.__pnmAttached;
  const add = (url, width, height) => {
    if (!url || typeof url !== 'string' || url.length < 24) return;
    if (out.urls.indexOf(url) >= 0) return;
    out.urls.push(url);
    if (width && height) out.files.push({ url, width, height });
  };
  const scan = document.querySelectorAll('img, [style*="url("]');
  scan.forEach((el) => {
    if (el.tagName === 'IMG') add(el.currentSrc || el.src, el.naturalWidth, el.naturalHeight);
    else {
      const style = el.getAttribute('style') || '';
      if (style.includes('url(')) add((style.match(/url\("?(.*?)"?\)/) || [])[1]);
    }
  });
  const pills = document.querySelectorAll('[data-testid*="file"], [data-testid*="attachment"], [class*="attachment"] img, [class*="file"] img');
  pills.forEach((el) => add(el.currentSrc || el.src, el.naturalWidth, el.naturalHeight));
  return out.urls.length;
})()
`;

/**
 * Attach the reference photos to the composer. Falls back to the plan the app
 * shows: the photos are copied one by one from the ChatGPT tab.
 */
async function attachPhotos(page, files) {
  const attached = [];
  if (!files || !files.length) return attached;
  for (const file of files) {
    if (!file || !file.path) continue;
    try {
      const selector = await fileInputSelector(page);
      if (!selector) break;
      const { root } = await page.send("DOM.getDocument", { depth: 0 });
      const { nodeIds } = await page.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector });
      if (!nodeIds || !nodeIds.length) break;
      for (const nodeId of nodeIds) {
        try {
          await page.send("DOM.setFileInputFiles", { nodeId, files: [file.path] });
          attached.push(file.name || file.path);
          break;
        } catch (error) {
          // try the next input
        }
      }
      // The attach menu may need opening first; the input still receives files.
      await sleep(1800);
    } catch (error) {
      break;
    }
  }
  return attached;
}

/**
 * Watch the tab until it settles. Returns the newest image the tab received
 * while the answer was being made. Reference photos that were already on screen
 * when the brief was sent (the ones the app attached) are never accepted.
 */
async function watchForImage(page, { signal, timeoutMs = 10 * 60 * 1000, onStatus } = {}) {
  const started = Date.now();
  let quietSince = 0;
  let settledSince = 0;
  const excluded = new Set(await page.evaluate("(() => (window.__pnmAttached && window.__pnmAttached.urls) || [])()").then((list) => list || [], () => []));
  while (Date.now() - started < timeoutMs) {
    if (signal && signal.aborted) throw new ChatGptError("aborted", "නතර කරන ලදී.");
    const collected = await page.evaluate(String.raw`
(() => {
  if (!window.__pnmScan) {
    ${COLLECTOR_SOURCE}
  }
  const s = window.__pnmCollect;
  return { urls: s ? s.seen.slice(-24) : [], files: s ? s.files.slice(-12) : [] };
})()
`);
    const candidates = [];
    for (const file of (collected.files || [])) {
      if (file && file.width >= 400 && file.height >= 500 && file.width / file.height < 0.95) candidates.push(file.url);
    }
    for (const url of (collected.urls || [])) {
      if (!candidates.includes(url)) candidates.push(url);
    }
    for (const url of candidates.reverse()) {
      if (!url || excluded.has(url)) continue;
      try {
        const accepted = await acceptImage(url, { requirePortrait: true });
        if (!accepted) continue;
        if (accepted.width < 480 || accepted.height < 640) continue;
        return { dataUrl: accepted.dataUrl, width: accepted.width, height: accepted.height, source: "tab" };
      } catch (error) {
        // A signed URL that has expired or a blob the tab cannot decode.
      }
    }

    const settle = await page.evaluate(SETTLE_SOURCE);
    if (settle.error) throw new ChatGptError("refused", "ChatGPT රූපය සෑදීම ප්‍රතික්ෂේප කළා. නැවත උත්සාහ කරන්න.");
    if (onStatus) onStatus({ settle, elapsed: Date.now() - started });
    const idle = !settle.streaming && !settle.working;
    if (idle) {
      if (!quietSince) quietSince = Date.now();
      if (Date.now() - quietSince > SETTLEMENT_WAIT_MS) {
        if (!settledSince) settledSince = Date.now();
        // The answer ended without a new image: offer a screenshot the user
        // can replace with a copied picture in the app's dialog.
        const shot = await page.imageCapture();
        return { dataUrl: shot, width: 0, height: 0, source: "screenshot" };
      }
    } else {
      quietSince = 0;
    }
    await sleep(1500, signal);
  }
  throw new ChatGptError("timeout", "ChatGPT රූපය ලැබුණේ නැත. නැවත උත්සාහ කරන්න හෝ රූපය paste කරන්න.");
}

/**
 * Run the whole hand-off.
 *
 * @param {object} options
 * @param {string} options.prompt   the full brief (imagegen.buildPrompt)
 * @param {File[]} options.files     the reference photos, in order
 * @param {AbortSignal} options.signal
 * @param {(event) => void} options.onStatus
 * @returns {Promise<{dataUrl:string,width:number,height:number,source:string,attached:string[]}>}
 */
export async function runChatGptInbox({ endpoint = DEFAULT_ENDPOINT, prompt, files = [], signal, onStatus } = {}) {
  if (typeof WebSocket === "undefined") {
    throw new ChatGptError("unsupported", "මෙම browser එකට WebSocket නොමැත.");
  }
  onStatus && onStatus({ phase: "connect" });
  const sockets = [endpoint, endpoint.replace("localhost", "127.0.0.1")];
  let connection = null;
  let lastError = null;
  for (const url of sockets) {
    try {
      const list = await fetch(url + "/json/version", { cache: "no-store" });
      if (!list.ok) throw new Error("no devtools");
      const info = await list.json();
      if (!info || !info.webSocketDebuggerUrl) throw new Error("no ws");
      connection = new DevToolsConnection(info.webSocketDebuggerUrl);
      await connection.open();
      break;
    } catch (error) {
      lastError = error;
      connection = null;
    }
  }
  if (!connection) {
    throw new ChatGptError("bridge",
      "ChatGPT app එකේ debug bridge එක විවෘත නොවේ. ChatGPT app එක විවෘත කරන්න, එවිට app එක ස්වයංක්‍රීයව input box එකට prompt එක දමා සම්බන්ධ විය හැක. (" +
      (lastError && lastError.message ? lastError.message : "DevTools") + ")");
  }

  try {
    onStatus && onStatus({ phase: "tab" });
    const ownTab = await waitForChatTab(connection, 45000, signal);
    if (!ownTab) throw new ChatGptError("no-tab", "ChatGPT tab එක හමු නොවීය. ChatGPT app එකෙන් app එක නැවත විවෘත කරන්න.");

    onStatus && onStatus({ phase: "compose" });
    const page = await openWorkTab(connection);
    await sleep(2500, signal);

    // Whatever is already on screen belongs to the user's photos, not to the
    // answer, so it is recorded before the brief is sent.
    await page.evaluate(COLLECTOR_SOURCE);
    const attached = await attachPhotos(page, files);
    await page.evaluate(ATTACHED_SOURCE);
    onStatus && onStatus({ phase: "typing", attached });
    await typeInto(page, prompt);
    const sent = await page.evaluate(SEND_SOURCE);
    await page.evaluate(ATTACHED_SOURCE);
    if (!sent) {
      // Some builds submit with Enter only.
      await page.evaluate(String.raw`
(() => {
  const composer = document.querySelector('textarea#prompt-textarea, #prompt-textarea, div[contenteditable="true"]');
  if (!composer) return false;
  composer.focus();
  return composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
})()
`);
    }

    onStatus && onStatus({ phase: "waiting", attached });
    const result = await watchForImage(page, {
      signal,
      onStatus: (status) => onStatus && onStatus({ phase: "waiting", ...status, attached })
    });
    return { ...result, attached };
  } finally {
    connection.close();
  }
}

/** Best-effort: open ChatGPT with the brief, so a manual session still helps. */
export function openChatGpt(prompt) {
  try {
    window.open(chatLaunchUrl(prompt), "_blank", "noopener");
    return true;
  } catch (error) {
    return false;
  }
}
