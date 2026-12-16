/**
 * Tiny Chrome DevTools Protocol helper for local end-to-end checks.
 *
 *   const browser = await launch({ port: 9333 });
 *   const page = await browser.newPage("http://127.0.0.1:8765/");
 *   await page.evaluate("document.title");
 *   await page.screenshot("shot.png");
 *   await browser.close();
 *
 * Requires Node 22+ (global WebSocket/fetch) and a local Chrome/Edge.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CANDIDATES = [
  process.env.PNM_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
].filter(Boolean);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function findChrome() {
  const found = CANDIDATES.find((path) => existsSync(path));
  if (!found) throw new Error("Chrome not found; set PNM_CHROME");
  return found;
}

async function getJson(url, attempts = 60) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch (error) {
      // not up yet
    }
    await sleep(150);
  }
  throw new Error("CDP endpoint did not start: " + url);
}

class Connection {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
  }

  async open() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = (event) => reject(new Error("ws error " + (event && event.message)));
    });
    this.ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
        return;
      }
      for (const listener of this.listeners) listener(message);
    };
    return this;
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close() {
    try { this.ws.close(); } catch (error) { /* ignore */ }
  }
}

export async function launch({ port = 9333, headless = true, profile = null, url = "about:blank" } = {}) {
  const chrome = findChrome();
  const userDir = profile || mkdtempSync(join(tmpdir(), "pnm-cdp-"));
  mkdirSync(userDir, { recursive: true });
  const args = [
    "--remote-debugging-port=" + port,
    "--user-data-dir=" + userDir,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-features=Translate,MediaRouter",
    "--window-size=1280,1000",
    url
  ];
  if (headless) args.unshift("--headless=new", "--hide-scrollbars", "--mute-audio");
  const child = spawn(chrome, args, { stdio: "ignore", detached: false });
  const version = await getJson("http://127.0.0.1:" + port + "/json/version");
  const browser = new Browser(port, child, userDir === profile);
  await browser.connect(version.webSocketDebuggerUrl);
  return browser;
}

export async function connect({ port = 9222 } = {}) {
  const version = await getJson("http://127.0.0.1:" + port + "/json/version", 5);
  const browser = new Browser(port, null, true);
  await browser.connect(version.webSocketDebuggerUrl);
  return browser;
}

class Browser {
  constructor(port, child, isExternal) {
    this.port = port;
    this.child = child;
    this.isExternal = isExternal;
  }

  async connect(url) {
    this.conn = await new Connection(url).open();
    this.conn.on((message) => {
      const set = message.method && this.targets && this.targets.get(message.sessionId);
      if (set) for (const listener of set) listener(message);
    });
    this.targets = new Map();
  }

  async newPage(url = "about:blank") {
    const { targetId } = await this.conn.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await this.conn.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(this, sessionId, targetId);
    await this.conn.send("Page.enable", {}, sessionId);
    await this.conn.send("Runtime.enable", {}, sessionId);
    await this.conn.send("DOM.enable", {}, sessionId);
    await this.conn.send("Network.enable", {}, sessionId);
    await page.goto(url);
    return page;
  }

  async close() {
    if (!this.isExternal && this.child) {
      try {
        await this.conn.send("Browser.close");
      } catch (error) {
        /* ignore */
      }
      this.child.kill();
    }
    this.conn.close();
  }
}

class Page {
  constructor(browser, sessionId, targetId) {
    this.browser = browser;
    this.sessionId = sessionId;
    this.targetId = targetId;
    this.listeners = new Set();
    browser.targets.set(sessionId, this.listeners);
  }

  send(method, params) {
    return this.browser.conn.send(method, params, this.sessionId);
  }

  on(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async goto(url, { wait = true } = {}) {
    const loaded = new Promise((resolve) => {
      const off = this.on((message) => {
        if (message.method === "Page.loadEventFired") {
          off();
          resolve();
        }
      });
      setTimeout(() => { off(); resolve(); }, 20000);
    });
    await this.send("Page.navigate", { url });
    if (wait) await loaded;
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    });
    if (result.exceptionDetails) {
      const text = result.exceptionDetails.exception && result.exceptionDetails.exception.description;
      throw new Error(text || result.exceptionDetails.text);
    }
    return result.result.value;
  }

  async waitFor(expression, timeout = 20000, interval = 150) {
    const started = Date.now();
    let last = null;
    while (Date.now() - started < timeout) {
      try {
        if (await this.evaluate(expression)) return true;
      } catch (error) {
        // A page that is mid-render can refuse a probe; only a real answer counts.
        last = error;
      }
      await sleep(interval);
    }
    const suffix = last ? " (last error: " + last.message + ")" : "";
    throw new Error("waitFor timed out: " + expression + suffix);
  }

  async screenshot(path, clip = null) {
    const params = { format: "png" };
    if (clip) params.clip = { ...clip, scale: 1 };
    const { data } = await this.send("Page.captureScreenshot", params);
    writeFileSync(path, Buffer.from(data, "base64"));
    return path;
  }

  /** Dispatch a mouse gesture through the input domain (real pointer events). */
  async mouse(type, x, y, extra = {}) {
    await this.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !extra.buttons ? "none" : "left", clickCount: 1, ...extra });
  }

  /** Set files on an <input type=file> through the protocol. */
  async setFiles(selector, paths) {
    // The document itself is the DOM root (no iframes in the test page), so the
    // selector is resolved straight from it.
    const { root } = await this.send("DOM.getDocument", { depth: -1, pierce: true });
    const { nodeId } = await this.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    if (!nodeId) throw new Error("no node for " + selector);
    await this.send("DOM.setFileInputFiles", { nodeId, files: paths });
  }
}

export { sleep };
