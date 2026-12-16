/**
 * Quick end-to-end smoke check of the app in headless Chrome.
 *   node tools/smoke.mjs [rootDir] [outDir]
 * Serves the app directory, opens it, prints console output and a screenshot.
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const root = resolve(process.argv[2] || ".");
const out = resolve(process.argv[3] || join(root, "tools", "out"));
mkdirSync(out, { recursive: true });
const port = 8765;

const server = spawn(process.execPath, [join(root, "tools", "serve.mjs"), root, String(port)], { stdio: "ignore" });

function finish(browser) {
  try { browser.child && browser.child.kill(); } catch (error) { /* ignore */ }
  try { server.kill(); } catch (error) { /* ignore */ }
  process.exit(0);
}

try {
  await sleep(500);
  const browser = await launch({ port: 9337 });
  process.on("exit", () => { try { browser.child.kill(); } catch (error) { /* ignore */ } });
  server.on("exit", () => {});
  const page = await browser.newPage("http://127.0.0.1:" + port + "/");
  page.on((message) => {
    if (message.method === "Runtime.consoleAPICalled") {
      const args = message.params.args.map((a) => a.value ?? a.description ?? a.type).join(" ");
      console.log("[console." + message.params.type + "]", args);
    }
    if (message.method === "Runtime.exceptionThrown") {
      console.log("[exception]", JSON.stringify(message.params.exceptionDetails).slice(0, 600));
    }
  });
  await page.evaluate("new Promise((r) => setTimeout(r, 1500))");
  const info = await page.evaluate(`(() => ({
    busy: !document.getElementById('busy').hidden,
    photos: document.getElementById('photoCount').textContent
  }))()`);
  console.log("info", info);
  await page.screenshot(join(out, "smoke.png"));
  await browser.close();
  server.kill();
  await sleep(300);
  console.log("saved", join(out, "smoke.png"));
  process.exit(0);
} catch (error) {
  console.error(error);
  server.kill();
  process.exit(1);
}
