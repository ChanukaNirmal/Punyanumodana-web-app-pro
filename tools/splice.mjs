import fs from "node:fs";

/**
 * Line-based splice for UTF-8 files: replaces lines [from, to] (1-based,
 * inclusive) of <file> with the contents of <block>.
 *
 * usage: node tools/splice.mjs <file> <from> <to> <block>
 */
const [file, fromArg, toArg, blockFile] = process.argv.slice(2);
if (!file || !fromArg || !toArg || !blockFile) {
  console.error("usage: node tools/splice.mjs <file> <from> <to> <block>");
  process.exit(2);
}
const from = Number(fromArg);
const to = Number(toArg);
const text = fs.readFileSync(file, "utf8");
const lines = text.split("\n");
if (from < 1 || to < from || to > lines.length) {
  console.error(`bad range ${from}-${to} for ${lines.length} lines`);
  process.exit(2);
}
const block = fs.readFileSync(blockFile, "utf8").replace(/\n+$/, "").split("\n");
const next = [...lines.slice(0, from - 1), ...block, ...lines.slice(to)];
fs.writeFileSync(file, next.join("\n"), "utf8");
console.log(`replaced ${to - from + 1} line(s) with ${block.length} line(s); now ${next.length} lines`);
