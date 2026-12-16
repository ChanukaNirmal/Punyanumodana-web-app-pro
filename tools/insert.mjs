import fs from "node:fs";

/**
 * Inserts the contents of <block> before line <at> (1-based) of <file>.
 * usage: node tools/insert.mjs <file> <at> <block>
 */
const [file, atArg, blockFile] = process.argv.slice(2);
const at = Number(atArg);
const text = fs.readFileSync(file, "utf8");
const lines = text.split("\n");
if (!at || at < 1 || at > lines.length + 1) {
  console.error(`bad line ${at} for ${lines.length} lines`);
  process.exit(2);
}
const block = fs.readFileSync(blockFile, "utf8").replace(/\n+$/, "").split("\n");
const next = [...lines.slice(0, at - 1), ...block, ...lines.slice(at - 1)];
fs.writeFileSync(file, next.join("\n"), "utf8");
console.log(`inserted ${block.length} line(s) at ${at}; now ${next.length} lines`);
