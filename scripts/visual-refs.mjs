// Generates reference SVGs for the visual-regression suite with real LaTeX.
//
//   node scripts/visual-refs.mjs [case-name-filter]
//
// Each tests/visual/cases/<case>.tikz has a `% bbox: xmin ymin xmax ymax` (cm)
// header. We inject `\path[use as bounding box] (xmin,ymin) rectangle (xmax,ymax);`
// as the first statement, compile with `latex` (pgf's native dvisvgm driver,
// no Ghostscript needed) and convert with `dvisvgm --no-fonts -b papersize`.
// The resulting SVG covers exactly that rectangle, which is how the comparison
// aligns TeX's output with Anchor's: by coordinates, not by fuzzy bounding boxes.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const casesDir = join(root, "tests/visual/cases");
const refsDir = join(root, "tests/visual/refs");
mkdirSync(refsDir, { recursive: true });

// TeX binaries: TEX_BIN if set, else MiKTeX's default per-user install on Windows, else PATH.
const MIKTEX = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Programs/MiKTeX/miktex/bin/x64") : "";
const BIN = process.env.TEX_BIN ?? (process.platform === "win32" && existsSync(MIKTEX) ? MIKTEX : "");
const tool = (name) => (BIN && existsSync(join(BIN, `${name}.exe`)) ? join(BIN, `${name}.exe`) : name);

const filter = process.argv[2];
const work = mkdtempSync(join(tmpdir(), "anchor-visual-"));
let ok = 0;
let fail = 0;
for (const f of readdirSync(casesDir).filter((f) => f.endsWith(".tikz")).sort()) {
  const name = f.replace(/\.tikz$/, "");
  if (filter && !name.includes(filter)) continue;
  const src = readFileSync(join(casesDir, f), "utf8");
  const m = /^% bbox: (\S+) (\S+) (\S+) (\S+)/m.exec(src);
  if (!m) {
    console.error(`✗ ${name}: missing % bbox header`);
    fail++;
    continue;
  }
  const [x0, y0, x1, y1] = m.slice(1).map(Number);
  const injected = src.replace(/(\\begin\{tikzpicture\}(?:\[[^\]]*\])?)/, `$1\n  \\path[use as bounding box] (${x0},${y0}) rectangle (${x1},${y1});`);
  const tex = [
    "\\documentclass[dvisvgm,tikz,border=0pt]{standalone}",
    "\\usetikzlibrary{positioning,arrows.meta,calc,shapes.geometric}",
    "\\begin{document}",
    injected.trim(),
    "\\end{document}",
    "",
  ].join("\n");
  const texFile = join(work, `${name}.tex`);
  writeFileSync(texFile, tex);
  try {
    execFileSync(tool("latex"), ["-interaction=nonstopmode", "-halt-on-error", `${name}.tex`], { cwd: work, stdio: "pipe" });
    execFileSync(tool("dvisvgm"), ["--no-fonts", "-b", "papersize", "-o", join(refsDir, `${name}.svg`), `${name}.dvi`], { cwd: work, stdio: "pipe" });
    ok++;
    console.log(`✓ ${name}`);
  } catch (e) {
    fail++;
    const log = existsSync(join(work, `${name}.log`)) ? readFileSync(join(work, `${name}.log`), "utf8").split("\n").filter((l) => l.startsWith("!")).slice(0, 3).join(" | ") : String(e);
    console.error(`✗ ${name}: ${log}`);
  }
}
console.log(`\n${ok} references written to tests/visual/refs, ${fail} failed`);
process.exit(fail ? 1 : 0);
