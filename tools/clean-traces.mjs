/** Remove temporary debug tracing that was added to js/app.js. */
import { readFileSync, writeFileSync } from "node:fs";

const path = "js/app.js";
let text = readFileSync(path, "utf8");
const before = (text.match(/console\.warn\("pnm/g) || []).length;
text = text.split("\n").filter((line) => !line.includes('console.warn("pnm')).join("\n");
text = text.replace(
  '  const stageEl = $("templateStage");\n  stageEl.classList.add("has-sheet");',
  '  $("templateStage").classList.add("has-sheet");'
);
text = text.replace(/\n{3,}/g, "\n\n");
writeFileSync(path, text, "utf8");
console.log("removed", before, "traces; leftover", (text.match(/pnm \d/g) || []).length);
