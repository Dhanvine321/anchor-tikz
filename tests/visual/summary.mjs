// Prints a markdown table from tests/visual/out/*.json (after a visual run).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "out");
const rows = readdirSync(out)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(join(out, f), "utf8")))
  .sort((a, b) => a.name.localeCompare(b.name));
const ok = (r) => r.tolerant <= r.tolMax && r.worstTile <= r.tileMax;
console.log("| Case | Tolerant (≤2%) | Worst tile (≤26%) | Global density | Strict pixelmatch | Result |");
console.log("|---|---:|---:|---:|---:|---|");
for (const r of rows) console.log(`| ${r.name} | ${r.tolerant.toFixed(2)}% | ${r.worstTile.toFixed(1)}% | ${r.density.toFixed(1)}% | ${r.strict.toFixed(1)}% | ${ok(r) ? "pass" : "**fail**"} |`);
console.log(`\n${rows.filter(ok).length}/${rows.length} pass`);
