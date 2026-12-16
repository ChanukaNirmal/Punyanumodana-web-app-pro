/** Debug: open the app and print every console message / exception. */
import { spawn } from "node:child_process";
import { launch, sleep } from "./cdp.mjs";

const server = spawn(process.execPath, ["tools/serve.mjs", process.cwd(), "8765"], { stdio: "ignore" });
await sleep(500);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("about:blank");
page.on((message) => {
  if (message.method === "Runtime.consoleAPICalled") {
    console.log("[" + message.params.type + "]", message.params.args.map((a) => a.value ?? a.description).join(" "));
  }
  if (message.method === "Runtime.exceptionThrown") {
    const d = message.params.exceptionDetails;
    console.log("[exception]", (d.exception && d.exception.description) || d.text, d.url || "", d.lineNumber);
  }
  if (message.method === "Log.entryAdded") {
    console.log("[log]", message.params.entry.level, message.params.entry.text, message.params.entry.url || "");
  }
});
await page.send("Log.enable");
await page.goto("http://127.0.0.1:8765/");
await sleep(2500);
const state = await page.evaluate(`(() => ({
  hasInput: Boolean(document.getElementById('templateInput')),
  scripts: [...document.scripts].map((s) => s.src),
  body: document.body.className
}))()`);
console.log(state);
await browser.close();
server.kill();
process.exit(0);
