import fs from "node:fs";

const [file, needle, from, to] = process.argv.slice(2);
const text = fs.readFileSync(file, "utf8");
const lines = text.split("\n");
const idx = needle === "-" ? 0 : text.indexOf(needle);
if (idx < 0) {
  console.log(`needle not found (len=${text.length}, lines=${lines.length})`);
  process.exit(1);
}
const lineNo = text.slice(0, idx).split("\n").length;
const start = Number(from ?? 1) + lineNo - 1;
const end = Number(to ?? start);
console.log(`needle at line ${lineNo}; showing ${start}-${end}`);
for (let i = start - 1; i < end; i += 1) console.log(`${i + 1}: ${lines[i]}`);
