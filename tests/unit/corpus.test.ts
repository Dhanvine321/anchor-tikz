/**
 * Corpus tests (SPEC §4.6): every file in tests/corpus must
 *  (a) build without throwing,
 *  (b) round-trip byte for byte, with a syntax tree whose statements tile each
 *      body with only whitespace/comments in between (nothing silently skipped),
 *  (c) accept a relationship-aware move that only touches the placement entry,
 *  (d) survive "Make it clean" with positions preserved (files without errors).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanEdits } from "@/core/codegen/clean";
import { applyEdits, buildDoc, type ParsedDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { moveNode } from "@/core/ops/move";
import type { Range, Statement } from "@/core/tikz/syntax";

const CM = 28.45274;
const DIR = join(__dirname, "..", "corpus");
const files = readdirSync(DIR).filter((f) => f.endsWith(".tex")).sort();
const messyFiles = readdirSync(join(DIR, "messy")).filter((f) => f.endsWith(".tex")).sort();
const read = (f: string) => readFileSync(join(DIR, f), "utf8");
const build = (s: string) => buildDoc(s, approxMeasurer);
const errors = (d: ParsedDoc) => d.diagram.diagnostics.filter((x) => x.severity === "error");

/** Text between statements may only be whitespace and %-comments. */
function assertGapsAreTrivia(src: string, from: number, to: number, where: string) {
  const gap = src.slice(from, to).replace(/%[^\n]*/g, "");
  expect(/^\s*$/.test(gap), `${where}: non-trivia text ${JSON.stringify(src.slice(from, to))} between statements`).toBe(true);
}

function checkBody(src: string, stmts: Statement[], start: number, end: number, where: string) {
  let pos = start;
  for (const st of stmts) {
    expect(st.from, `${where}: statements out of order/overlapping`).toBeGreaterThanOrEqual(pos);
    expect(st.to, `${where}: statement escapes its parent`).toBeLessThanOrEqual(end);
    assertGapsAreTrivia(src, pos, st.from, where);
    if (st.kind === "scope") {
      const first = st.body[0]?.from ?? st.bodyEnd;
      checkBody(src, st.body, Math.min(first, st.bodyEnd), st.bodyEnd, `${where} > scope@${st.from}`);
    } else if (st.kind === "foreach") {
      checkBody(src, st.body, st.bodyRange.from, st.bodyRange.to, `${where} > foreach@${st.from}`);
    }
    pos = st.to;
  }
  assertGapsAreTrivia(src, pos, end, where);
}

describe("corpus", () => {
  it("has at least 40 files", () => {
    expect(files.length).toBeGreaterThanOrEqual(40);
    expect(messyFiles.length).toBeGreaterThanOrEqual(10);
  });

  describe.each(files.map((f) => [f]))("%s", (file) => {
    const src = read(file);

    it("(a) builds without throwing", () => {
      expect(() => build(src)).not.toThrow();
    });

    it("(b) round-trips and its statements tile the picture body", () => {
      const doc = build(src);
      expect(applyEdits(src, [])).toBe(src);
      for (const pic of doc.tree.pictures) {
        // bodyEnd is the start of the \end line; the env's own closing is outside the body.
        checkBody(src, pic.body, pic.bodyStart, Math.max(pic.bodyEnd, pic.body.at(-1)?.to ?? pic.bodyEnd), `picture@${pic.from}`);
      }
    });

    it("(c) moving a relative node only edits its placement entry", () => {
      const doc = build(src);
      const node = doc.diagram.items.find((i) => i.type === "node" && i.placement.kind === "relative" && i.placement.entry && !i.readonly);
      if (!node || node.type !== "node" || node.placement.kind !== "relative") return; // nothing relative here
      const entry: Range = node.placement.entry!;
      const sn = doc.scene.nodes.get(node.id)!;
      const edits = moveNode(doc, node.id, { x: sn.center.x + 0.5 * CM, y: sn.center.y }, { snap: false });
      expect(edits.length).toBeGreaterThan(0);
      for (const e of edits) {
        expect(e.from).toBeGreaterThanOrEqual(entry.from);
        expect(e.to).toBeLessThanOrEqual(entry.to);
      }
      const after = build(applyEdits(src, edits));
      expect(errors(after).length).toBeLessThanOrEqual(errors(doc).length);
    });
  });
});

/* ── (d) clean mode ─────────────────────────────────────────────────────── */

/**
 * Known clean-mode failures, each a core bug reported by the content fork
 * (see the fork report). `it.fails` keeps them visible: the test starts
 * failing (i.e. "passes unexpectedly") once the bug is fixed.
 */
// All previously known clean-mode failures (bugs A–D) are fixed; keep the map for future regressions.
const KNOWN_CLEAN_FAILURES: Record<string, string> = {};

function centres(doc: ParsedDoc): Map<string, { x: number; y: number }[]> {
  const out = new Map<string, { x: number; y: number }[]>();
  for (const n of doc.scene.nodes.values()) {
    if (n.isLabel) continue;
    const list = out.get(n.text) ?? [];
    list.push(n.center);
    out.set(n.text, list);
  }
  for (const l of out.values()) l.sort((a, b) => a.x - b.x || a.y - b.y);
  return out;
}

function cleanCheck(src: string) {
  const before = build(src);
  const out = applyEdits(src, cleanEdits(before));
  const after = build(out);
  expect(errors(after), out).toEqual([]);
  const a = centres(before);
  const b = centres(after);
  const count = (m: Map<string, unknown[]>) => [...m.values()].reduce((s, l) => s + l.length, 0);
  expect(count(b), out).toBe(count(a));
  for (const [text, list] of a) {
    const other = b.get(text);
    expect(other, `node "${text}" missing after clean:\n${out}`).toBeDefined();
    list.forEach((p, i) => {
      const q = other![i];
      expect(Math.hypot(p.x - q.x, p.y - q.y) / CM, `"${text}" moved:\n${out}`).toBeLessThan(0.02);
    });
  }
  return out;
}

describe("clean mode on corpus", () => {
  const candidates = files.filter((f) => errors(build(read(f))).length === 0);
  it("has candidates", () => expect(candidates.length).toBeGreaterThan(20));
  for (const f of candidates) {
    const known = KNOWN_CLEAN_FAILURES[f];
    (known ? it.fails : it)(`${f}${known ? ` (known: ${known})` : ""}`, () => {
      cleanCheck(read(f));
    });
  }
});

describe("clean mode on messy absolute code", () => {
  for (const f of messyFiles) {
    it(f, () => {
      const src = read(join("messy", f));
      const out = cleanCheck(src);
      expect(out, out).toMatch(/\bof [A-Za-z]/);
      // Every messy file repeats an option set except the hub/spokes one (which repeats `circle, draw`).
      expect(out, out).toMatch(/\/\.style=\{/);
      // Idempotent.
      expect(applyEdits(out, cleanEdits(build(out)))).toBe(out);
    });
  }
});
