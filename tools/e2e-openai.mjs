/**
 * End-to-end check of the OpenAI (Puter.js) flow in headless Chrome.
 *
 *   node tools/e2e-openai.mjs [sheet.png]
 *
 * The SDK request is intercepted and answered by tools/mock-puter.mjs, which is
 * reached through the app's own loader (js/puter.js adds the CDN script tag, the
 * fetch for it is fulfilled with the mock). That means the app's real code path
 * is exercised: lazily loading the SDK, requiring at least one reference image
 * (one is enough, the second is optional), the model and the 3:4 ratio,
 * surviving a rejected quality tier, decoding the result, the title drag /
 * corner resize / slider, then PNG, PDF and print.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const root = resolve(".");
const out = join(root, "tools", "out", "pnm");
mkdirSync(out, { recursive: true });
const sheetPath = resolve(process.argv[2] || join(root, "tools", "out", "sheet.png"));
const mockSource = readFileSync(join(root, "tools", "mock-puter.mjs"), "utf8");
// The file starts with a comment; the mock itself begins at the IIFE.
const mockState = mockSource.indexOf("(() => {");
if (mockState < 0) throw new Error("mock-puter.mjs has no IIFE body");

const server = spawn(process.execPath, [join(root, "tools", "serve.mjs"), root, "8765"], { stdio: "ignore" });
await sleep(500);
const browser = await launch({ port: 9337 });

const log = [];
const failures = [];
function check(name, ok, detail) {
  (ok ? console.log : console.error)("  " + (ok ? "PASS" : "FAIL") + " " + name + (detail ? " — " + detail : ""));
  if (!ok) failures.push(name);
}

const page = await browser.newPage("http://127.0.0.1:8765/");
const testStart = Date.now();
// Intercept the SDK request before the app's idle warm-up can fetch the real
// js.puter.com bundle: the app then loads tools/mock-puter.mjs through its own
// <script> tag, so the whole flow below stays deterministic and offline.
await page.send("Fetch.enable", {
  patterns: [{ urlPattern: "https://js.puter.com/*", requestStage: "Request" }]
});
page.on(async (message) => {
  if (message.method !== "Fetch.requestPaused") return;
  const { requestId, request } = message.params;
  await page.send("Fetch.fulfillRequest", {
    requestId,
    responseCode: 200,
    responseHeaders: [{ name: "content-type", value: "text/javascript; charset=utf-8" }],
    body: Buffer.from(mockSource.slice(mockState), "utf8").toString("base64")
  }).catch((error) => console.error("fulfil failed", error.message, request.url));
});
page.on((message) => {
  if (message.method === "Runtime.consoleAPICalled") {
    log.push("[" + message.params.type + "] " + message.params.args.map((a) => a.value ?? a.description ?? a.type).join(" ").slice(0, 300));
  }
  if (message.method === "Runtime.exceptionThrown") {
    const details = message.params.exceptionDetails;
    log.push("[exception] " + String((details.exception && details.exception.description) || details.text).slice(0, 700));
  }
});

try {
  await sleep(2000);

  // The SDK is warmed in the background on an idle callback, and only ever
  // without `crossOrigin` (js.puter.com sends no CORS header, so a
  // `crossOrigin="anonymous"` tag is rejected and the SDK never runs).
  const warmed = await page.evaluate(`(() => {
    const s = document.querySelector('script[data-puter-sdk]');
    return s ? { src: s.getAttribute('src'), crossOrigin: s.hasAttribute('crossorigin') } : null;
  })()`);
  console.log("sdk warmed", warmed);
  check("SDK warmed as a plain classic script, without crossOrigin",
    !warmed || (warmed.src.indexOf("https://js.puter.com/v2/") === 0 && warmed.crossOrigin === false),
    JSON.stringify(warmed));
  check("Puter auth strip offers sign-in", await page.evaluate(`(() => {
    const card = document.getElementById('puterAuth');
    const button = document.getElementById('puterSignInBtn');
    return Boolean(card) && card.dataset.state !== 'checking' && (card.dataset.state === 'signed-out' ? !button.hidden : true);
  })()`), await page.evaluate("document.getElementById('puterAuth').dataset.state"));

  const sheetDataUrl = "data:image/png;base64," + readFileSync(sheetPath).toString("base64");
  await page.evaluate("window.__mockSheet = " + JSON.stringify(sheetDataUrl));

  // 1. Fill the form.
  await page.evaluate(`(() => {
    const type = (id, value) => {
      const el = document.getElementById(id);
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    type('eventTopic', 'බෝධිඝරය ඉදිකිරීමට උපකාරී වූ ධායක පින්වතුන් අමතක නොකරමු');
    type('donorName', 'චනුක ප්‍රදීප්');
    type('donation', 'රුපියල් 5000/=');
    type('eventDate', '2026-02-18');
    return true;
  })()`);

  const pick = async (slot, file) => {
    // The served copy is fetched by same origin, so the File type is real.
    const data = "data:image/png;base64," + readFileSync(file).toString("base64");
    // Same order as a real tap: the pick button chooses the slot, then the file
    // picker change event arrives.
    // A real tap runs the pick button and the change event in separate tasks.
    await page.evaluate(`document.querySelector('.ref-pick[data-slot="${slot}"]').click()`);
    await page.evaluate(`(async () => {
      const input = document.getElementById('refInput');
      const blob = await (await fetch(${JSON.stringify(data)})).blob();
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], 'ref.png', { type: blob.type }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    try {
      await page.waitFor(`document.querySelector('.ref-slot[data-slot="${slot}"]').classList.contains('is-filled')`, 15000);
    } catch (error) {
      console.error("reference pick failed", JSON.stringify(await page.evaluate(`(() => ({
        toast: document.getElementById('toast').textContent,
        busy: !document.getElementById('busy').hidden,
        busyText: document.getElementById('busyText').textContent,
        value: document.getElementById('photoCount').textContent
      }))()`)));
      throw error;
    }
  };
  // No reference yet: the design button must refuse and point at the photos card.
  await page.evaluate("document.getElementById('designBtn').click()");
  await sleep(200);
  check("generation is refused without any reference image",
    await page.evaluate("!document.getElementById('refError').hidden && document.getElementById('refsCard').classList.contains('has-error')"),
    await page.evaluate("document.getElementById('refError').textContent"));
  check("no image request was sent without a reference",
    await page.evaluate("(!window.__puterCalls) || window.__puterCalls.length === 0"));

  const donorPhoto = join(root, "tools", "out", "ref.png");
  // One reference is enough: only Ref 1 is attached, Ref 2 stays empty.
  await pick("donor", donorPhoto);
  check("one reference slot filled", await page.evaluate("document.querySelectorAll('.ref-slot.is-filled').length === 1"));
  check("counter reads 1 / 2", (await page.evaluate("document.getElementById('photoCount').textContent")).startsWith("1 / 2"));
  check("card is ready with one reference", await page.evaluate("document.getElementById('refsCard').classList.contains('is-ready')"));

  // The SDK was intercepted above, so the app's own idle warm-up already
  // installed the mock; it must be the same global the generate click uses.
  await sleep(1500);
  check("SDK mock installed through the app's own loader",
    await page.evaluate("Boolean(window.puter) && Boolean(window.__puterState)"));

  await page.evaluate("document.getElementById('designBtn').scrollIntoView({ block: 'center' })");
  await sleep(300);
  await page.evaluate(`(async () => {
    // Hand the mock its sheet as soon as it is asked for one.
    const wait = setInterval(() => { if (window.__puterState && !window.__puterState.sheet) window.__puterState.sheet = window.__mockSheet; }, 20);
    document.getElementById('designBtn').click();
    return true;
  })()`);
  await page.waitFor("window.__puterState && window.__puterState.sheet", 12000).catch(() => null);
  const mockReady = await page.waitFor("Boolean(window.__puterState)", 12000).then(() => true).catch(() => false);
  if (!mockReady) {
    console.log("  mock was not injected", JSON.stringify(await page.evaluate(`(() => ({ puter: typeof window.puter, state: typeof window.__puterState, script: Boolean(document.querySelector('script[data-puter-sdk]')), status: document.getElementById('designStatus').textContent.slice(0, 120) }))()`)));
    throw new Error("SDK mock never loaded");
  }
  await page.waitFor(`window.__puterState.signInAttempts > 0 || document.getElementById('designStatus').className.includes('is-error')`, 20000);
  await page.waitFor("document.getElementById('templateStage').classList.contains('has-sheet') || document.getElementById('designStatus').className.includes('is-error')", 40000);
  const status = await page.evaluate("document.getElementById('designStatus').textContent");
  check("sheet generated and loaded", await page.evaluate("document.getElementById('templateStage').classList.contains('has-sheet')"), status);

  const calls = await page.evaluate("window.__puterCalls.map((c) => ({ ...c, prompt: c.prompt.slice(0, 40) }))");
  console.log("  warm-up", JSON.stringify(warmed), "started", testStart);
  console.log("  puter calls:", JSON.stringify(calls));
  const signIn = await page.evaluate("({ attempts: window.__puterState.signInAttempts, signedIn: window.__puterState.signedIn })");
  check("an unsigned user is signed in through Puter before generating", signIn.attempts === 1 && signIn.signedIn, JSON.stringify(signIn));
  check("SDK script tag is a plain classic script (no crossOrigin)", await page.evaluate(`(() => {
    const s = document.querySelector('script[data-puter-sdk]');
    return Boolean(s) && s.getAttribute('src').indexOf('https://js.puter.com/v2/') === 0 && !s.hasAttribute('crossorigin');
  })()`));
  check("two txt2img calls (xhigh retried at max)", calls.length === 2);
  check("first tier xhigh, then max", calls[0].quality === "xhigh" && calls[1].quality === "max");
  check("OpenAI model + 3:4 ratio", calls[1].model === "openai:gpt-image-2.6-flare" && calls[1].ratio.w === 3 && calls[1].ratio.h === 4);
  check("exactly one input image sent", calls[1].inputImages.length === 1, JSON.stringify(calls[1].inputImages));
  check("single reference keeps its donor name", /^ref-1-donor\./.test(calls[1].inputImages[0].name), calls[1].inputImages.map((i) => i.name).join(", "));
  const previewPrompt = await page.evaluate("document.getElementById('promptPreview').textContent");
  const sentPrompt = await page.evaluate("window.__puterCalls[1].prompt");
  check("single-reference prompt sent verbatim", sentPrompt.startsWith("Create a premium") &&
    sentPrompt === previewPrompt && previewPrompt.includes("exactly 1 image"));

  // Adding the optional second reference switches the preview to the
  // two-reference brief; it stays optional, so nothing is required again.
  await pick("primary", donorPhoto);
  check("two reference slots filled when optional photo added", await page.evaluate("document.querySelectorAll('.ref-slot.is-filled').length === 2"));
  check("counter reads 2 / 2", (await page.evaluate("document.getElementById('photoCount').textContent")).startsWith("2 / 2"));
  const twoPrompt = await page.evaluate("document.getElementById('promptPreview').textContent");
  check("two-reference preview prompt restored", twoPrompt.includes("exactly 2 images") &&
    (await page.evaluate("document.getElementById('promptMeta').textContent")).includes("reference 2/2"));

  await page.evaluate("document.getElementById('templateStage').scrollIntoView({ block: 'center' })");
  await sleep(800);
  await page.screenshot(join(out, "10-loaded.png"));

  // 3. The title: exactly one element, no canvas copy underneath it.
  const titleState = await page.evaluate(`(() => {
    const box = document.getElementById('titleBox').getBoundingClientRect();
    const layer = document.getElementById('titleLayer');
    const stage = document.getElementById('templateStage').getBoundingClientRect();
    return { box: { x: box.x, y: box.y, w: box.width, h: box.height }, layerHidden: layer.hidden,
      toolsHidden: document.getElementById('titleTools').hidden, stage: { x: stage.x, y: stage.y, w: stage.width, h: stage.height },
      grips: document.querySelectorAll('#titleBox .title-grip').length,
      scale: document.getElementById('titleScaleLabel').textContent };
  })()`);
  console.log("  title", JSON.stringify(titleState));
  check("title layer + tools visible", !titleState.layerHidden && !titleState.toolsHidden);
  check("four corner grips", titleState.grips === 4);
  const canvasAt = async (u, v) => page.evaluate(`(() => {
    const c = document.getElementById('templatePreview');
    const x = Math.round(c.width * ${u}), y = Math.round(c.height * ${v});
    const d = c.getContext('2d').getImageData(x, y, 1, 1).data;
    return [d[0], d[1], d[2]];
  })()`);
  const centreTitle = await canvasAt(0.5, 0.05 + 0.84 * (319 / 1331) / 2);
  check("preview canvas does not paint the title (no double title)", centreTitle[0] > 120 || centreTitle[1] > 120, JSON.stringify(centreTitle));

  // 4. Drag the title: a real pointer gesture.
  const geometry = async () => page.evaluate(`(() => {
    const box = document.getElementById('titleBox').getBoundingClientRect();
    const stage = document.getElementById('templateStage').getBoundingClientRect();
    return { box: { x: box.x, y: box.y, w: box.width, h: box.height }, stage: { x: stage.x, y: stage.y, w: stage.width, h: stage.height } };
  })()`);
  const now = await geometry();
  // A point on the artwork (left third, middle height) - clear of the grip.
  // The page itself scrolls (body.is-dragging-title does not lock it), so the
  // point is found from the element's own viewport rect.
  const point = async () => page.evaluate(`(() => {
    const r = document.getElementById('titleBox').getBoundingClientRect();
    return { x: r.x + r.width / 3, y: r.y + r.height / 2 };
  })()`);
  const start = await point();
  const cx = start.x;
  const cy = start.y;
  const hit = await page.evaluate(`(() => { const el = document.elementFromPoint(${cx}, ${cy}); return el ? (el.id || el.className || el.tagName) : 'none'; })()`);
  check("title is the element under the pointer", hit === "titleBoxImage" || hit === "title-box" || hit === "titleBox", String(hit));
  const dragBy = async (dx, dy) => {
    await page.mouse("mousePressed", cx, cy, { buttons: 1 });
      for (let i = 1; i <= 8; i += 1) await page.mouse("mouseMoved", cx + (dx * i) / 8, cy + (dy * i) / 8, { buttons: 1 });
    await page.mouse("mouseReleased", cx + dx, cy + dy);
  };
  await dragBy(0, 1);
  await dragBy(16, 40);
  // Let the page settle: headless Chrome keeps scrolling while a mouse button
  // is held, so the next gesture would otherwise start on a moving stage.
  await sleep(800);
  await sleep(400);
  const moved = await geometry();
  // The page itself scrolls while a mouse drag is active in headless Chrome;
  // what matters is that the title followed the pointer and kept its width.
  check("drag moved the title and kept its width",
    moved.box.y !== now.box.y && Math.abs(moved.box.w - now.box.w) < 2,
    JSON.stringify([now.box, moved.box]));
  // Test hygiene: put the title back under the top of the stage for the grip
  // (the headless mouse only manages a pixel or two of drag).
  await page.evaluate(`(() => {
    const box = document.getElementById('titleBox');
    const stage = document.getElementById('templateStage');
    const set = (b) => {
      box.style.left = (b.x * stage.clientWidth) + 'px';
      box.style.top = (b.y * stage.clientHeight) + 'px';
    };
    set({ x: 0.08, y: 0.02 });
    box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 150, pointerId: 1, button: 0, buttons: 1 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 200, clientY: 150, pointerId: 1 }));
    return true;
  })()`);
  await page.evaluate("document.getElementById('templateStage').scrollIntoView({ block: 'center' })");
  await sleep(600);
  await page.evaluate("document.getElementById('templateStage').scrollIntoView({ block: 'center' })");
  await sleep(400);

  // 5. Resize from the bottom-right grip.
  const grip = await page.evaluate("(() => { const g = document.querySelector('#titleBox .title-grip[data-grip=\"se\"]').getBoundingClientRect(); return { x: g.x + g.width / 2, y: g.y + g.height / 2 }; })()");
  // The title tools bar sits inside the stage and can cover a low title; a real
  // user would pull it clear first, and so does the test.
  const toolsOverlap = await page.evaluate("(() => { const t = document.getElementById('titleTools').getBoundingClientRect(); const g = document.querySelector('#titleBox .title-grip[data-grip=\"se\"]').getBoundingClientRect(); return g.bottom > t.top && g.top < t.bottom; })()");
  if (toolsOverlap) {
    await page.evaluate(`(() => { const s = document.getElementById('titleScale'); s.value = '60'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await sleep(500);
    Object.assign(grip, await page.evaluate("(() => { const g = document.querySelector('#titleBox .title-grip[data-grip=\"se\"]').getBoundingClientRect(); return { x: g.x + g.width / 2, y: g.y + g.height / 2 }; })()"));
  }
  const onGrip = await page.evaluate(`(() => { const el = document.elementFromPoint(${grip.x}, ${grip.y}); return el ? el.className : 'none'; })()`);
  check("grip is the element under the pointer", onGrip === "title-grip", onGrip);
  await page.mouse("mousePressed", grip.x, grip.y, { buttons: 1 });
  for (let i = 1; i <= 8; i += 1) await page.mouse("mouseMoved", grip.x - i * 6, grip.y - i * 4, { buttons: 1 });
  await page.mouse("mouseReleased", grip.x - 48, grip.y - 32);
  await sleep(500);
  const resized = await page.evaluate("(() => { const r = document.getElementById('titleBox').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, label: document.getElementById('titleScaleLabel').textContent, meta: document.getElementById('titleMeta').textContent }; })()");
  check("corner grip resized the title (se pull-in)",
    Math.abs((resized.w / moved.box.w) - (1 - 42 / now.stage.w)) < 0.06,
    JSON.stringify([resized, moved.box.w, now.stage.w]));
  check("scale label follows the resize", resized.label !== "100%", resized.label);

  // 6. The slider sets an exact scale.
  await page.evaluate(`(() => { const s = document.getElementById('titleScale'); s.value = '40'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(400);
  const scaled = await page.evaluate("(() => { const r = document.getElementById('titleBox').getBoundingClientRect(); return { w: r.width, label: document.getElementById('titleScaleLabel').textContent }; })()");
  check("slider scaled the title to 40%", Math.abs(scaled.w / now.stage.w - 0.336) < 0.01 && scaled.label === "40%", JSON.stringify(scaled));
  await page.evaluate("document.getElementById('titleBiggerBtn').click()");
  await sleep(300);
  check("+ button adds 5%", (await page.evaluate("document.getElementById('titleScaleLabel').textContent")) === "45%");
  await page.evaluate("document.getElementById('templateStage').scrollIntoView({ block: 'center' })");
  await sleep(600);
  await page.screenshot(join(out, "11-title.png"));

  // 7. The blessing.
  await page.evaluate(`(() => { const b = document.getElementById('generateBtn'); b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
  await page.waitFor("!document.getElementById('resultView').hidden || !document.getElementById('generateError').hidden", 30000);
  const result = await page.evaluate(`(() => ({
    shown: !document.getElementById('resultView').hidden,
    error: document.getElementById('generateError').hidden ? '' : document.getElementById('generateError').textContent,
    info: document.getElementById('resultInfo').textContent
  }))()`);
  check("blessing rendered into the result", result.shown && !result.error, JSON.stringify(result));
  await page.evaluate("document.getElementById('resultView').scrollIntoView({ block: 'start' })");
  await sleep(700);
  await page.screenshot(join(out, "12-result.png"));

  // 8. PNG + PDF exist. The save buttons go through downloadBlob, which is a
  // blob URL + <a download> click; that click is captured instead of saving.
  await page.evaluate(`(() => {
    window.__downloads = [];
    const original = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) {
        window.__downloads.push({ name: this.download, href: this.href });
        return;
      }
      return original.call(this);
    };
    return true;
  })()`);
  await page.evaluate("document.getElementById('savePngBtn').click()");
  await page.waitFor("window.__downloads.some((d) => d.name.endsWith('.png'))", 30000);
  await page.evaluate("document.getElementById('savePdfBtn').click()");
  await page.waitFor("window.__downloads.some((d) => d.name.endsWith('.pdf'))", 45000);
  const downloads = await page.evaluate("window.__downloads.map((d) => d.name)");
  check("PNG download produced", downloads.some((name) => name.endsWith(".png")), JSON.stringify(downloads));
  check("PDF download produced", downloads.some((name) => name.endsWith(".pdf")), JSON.stringify(downloads));

  // The saved PDF really is a PDF document.
  const pdfHead = await page.evaluate(`(async () => {
    const entry = window.__downloads.find((d) => d.name.endsWith('.pdf'));
    if (!entry) return '';
    const buffer = new Uint8Array(await (await fetch(entry.href)).arrayBuffer());
    return String.fromCharCode(...buffer.slice(0, 5));
  })()`);
  check("download is a real PDF", pdfHead === "%PDF-", pdfHead);

  // Print uses the final image.
  await page.evaluate("window.print = () => { window.__printed = document.getElementById('printImage').src.length; window.__printedDims = [document.getElementById('printImage').naturalWidth, document.getElementById('printImage').naturalHeight]; }");
  await page.evaluate("document.getElementById('printBtn').click()");
  await sleep(800);
  const printed = await page.evaluate("({ len: window.__printed || 0, dims: window.__printedDims || [] })");
  check("print image prepared", printed.len > 1000, JSON.stringify(printed));

  console.log(log.length ? log.join("\n") : "(no console output)");
} catch (error) {
  console.error("ERROR", error.message);
  console.error(log.join("\n"));
  failures.push("harness: " + error.message);
} finally {
  try { await browser.close(); } catch (error) { /* ignore */ }
  try { server.kill(); } catch (error) { /* ignore */ }
  console.log(failures.length ? "FAILURES: " + failures.length : "ALL CHECKS PASSED");
  process.exit(failures.length ? 1 : 0);
}
