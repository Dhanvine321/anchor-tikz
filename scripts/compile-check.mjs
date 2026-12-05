#!/usr/bin/env node
/**
 * Compiles TikZ snippets with the local pdflatex to check they are valid.
 *
 *   node scripts/compile-check.mjs                 # every src/templates/<id>/template.tikz
 *   node scripts/compile-check.mjs a.tikz b.tex    # specific files
 *
 * Each snippet (anything that isn't a full \documentclass document) is wrapped in a
 * standalone document with a generous library list. Output goes to a temp dir.
 * Exit code 1 if anything fails. Requires a TeX distribution (TeX Live / MiKTeX).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const LIBS = "positioning, arrows.meta, calc, shapes.geometric, shapes.misc, fit, backgrounds, decorations.pathreplacing";

function wrap(src) {
  if (/\\documentclass/.test(src)) return src;
  return [
    "\\documentclass[tikz, border=4pt]{standalone}",
    "\\usepackage{amsmath, amssymb}",
    `\\usetikzlibrary{${LIBS}}`,
    "\\begin{document}",
    src.trimEnd(),
    "\\end{document}",
    "",
  ].join("\n");
}

const root = resolve(import.meta.dirname, "..");
let files = process.argv.slice(2).map((f) => resolve(f));
if (!files.length) {
  const dir = join(root, "src", "templates");
  files = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "template.tikz")))
    .map((d) => join(dir, d.name, "template.tikz"));
}

const out = process.env.ANCHOR_TEX_TMP ?? join(tmpdir(), "anchor-compile-check");
mkdirSync(out, { recursive: true });

let failed = 0;
for (const f of files) {
  const name = basename(f.endsWith("template.tikz") ? join(f, "..") : f).replace(/\.[^.]+$/, "");
  const tex = join(out, `${name}.tex`);
  writeFileSync(tex, wrap(readFileSync(f, "utf8")));
  try {
    execFileSync("pdflatex", ["-interaction=nonstopmode", "-halt-on-error", `-output-directory=${out}`, tex], { stdio: "pipe", timeout: 180_000 });
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    const log = existsSync(join(out, `${name}.log`)) ? readFileSync(join(out, `${name}.log`), "utf8") : String(e);
    const err = log.split("\n").filter((l) => l.startsWith("!") || /^l\.\d+/.test(l)).slice(0, 4).join(" | ");
    console.log(`FAIL  ${name}: ${err || "see log"}`);
  }
}
console.log(`${files.length - failed}/${files.length} compiled`);
process.exit(failed ? 1 : 0);
