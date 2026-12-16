/** Report duplicate element ids in index.html and any ids app.js expects. */
import { readFileSync } from "node:fs";

const html = readFileSync("index.html", "utf8");
const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
const seen = new Set();
for (const id of ids) {
  if (seen.has(id)) console.log("DUP   ", id);
  seen.add(id);
}
console.log("ids:", ids.length);

const app = readFileSync("js/app.js", "utf8");
const wanted = [...app.matchAll(/\$\("([^"]+)"\)/g)].map((m) => m[1]);
const missing = [...new Set(wanted)].filter((id) => !seen.has(id));
console.log("missing:", missing.join(", ") || "none");
