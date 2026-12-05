/**
 * Visual regression: Anchor's renderer vs real LaTeX (dvisvgm references).
 * Run: npx playwright test -c tests/visual/playwright.visual.config.ts
 * See tests/visual/README.md for method, masking and thresholds.
 */
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { anchorSvg, CM, readBBox } from "./anchor-svg";
import { applyMasks, compare, type CompareResult, type PixelRect } from "./compare";

const here = __dirname;
const casesDir = join(here, "cases");
const refsDir = join(here, "refs");
const outDir = join(here, "out");
mkdirSync(outDir, { recursive: true });

/** Pixels per pt. */
const SCALE = 4;
/** Max % of ink pixels with no matching ink (same colour) within 0.5 pt. */
const TOLERANT_MAX = 2;
/**
 * Max blurred-ink mismatch in the worst 8 pt tile. Calibrated on this suite:
 * correct renderings score ≤ 22.4 (sub-pixel anti-aliasing on thin curves),
 * the negative controls below score ≥ 29.6.
 */
const TILE_MAX = 26;

/**
 * Per-case overrides. Every entry must say why: these are documented known
 * gaps, never a way to hide a failure. (Currently none are needed.)
 */
const OVERRIDES: Record<string, { tolerant?: number; tile?: number; why: string }> = {};

const cases = readdirSync(casesDir)
  .filter((f) => f.endsWith(".tikz"))
  .map((f) => f.replace(/\.tikz$/, ""))
  .sort();

function sized(svg: string, w: number, h: number): string {
  // Force both SVGs onto the same pixel grid; they cover the same picture rectangle.
  return svg
    .replace(/<\?xml[^>]*\?>/, "")
    .replace(/<!--[\s\S]*?-->/, "")
    .replace(/<svg([^>]*)>/, (_, attrs: string) => `<svg${attrs.replace(/\s(width|height|preserveAspectRatio)=(['"])[^'"]*\2/g, "")} width="${w}" height="${h}" preserveAspectRatio="none">`);
}

async function rasterize(page: Page, svg: string, w: number, h: number): Promise<PNG> {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#fff">${sized(svg, w, h)}</body></html>`);
  const buf = await page.screenshot({ clip: { x: 0, y: 0, width: w, height: h }, animations: "disabled" });
  return PNG.sync.read(buf);
}

/** Renders a case's reference and Anchor's rendering of `source`, masks text, compares. */
async function score(page: Page, refName: string, source: string): Promise<{ r: CompareResult; tex: PNG; anchor: PNG; diagnostics: string[] }> {
  const [x0, y0, x1, y1] = readBBox(source);
  const w = Math.round((x1 - x0) * CM * SCALE);
  const h = Math.round((y1 - y0) * CM * SCALE);
  const tex = await rasterize(page, readFileSync(join(refsDir, `${refName}.svg`), "utf8"), w, h);
  const a = anchorSvg(source);
  const anchor = await rasterize(page, a.svg, w, h);
  const masks: PixelRect[] = a.masks.map((m) => ({
    x0: (m.x0 - x0 * CM) * SCALE,
    x1: (m.x1 - x0 * CM) * SCALE,
    y0: (y1 * CM - m.y1) * SCALE,
    y1: (y1 * CM - m.y0) * SCALE,
  }));
  applyMasks(tex, masks);
  applyMasks(anchor, masks);
  return { r: compare(tex, anchor), tex, anchor, diagnostics: a.diagnostics };
}

// Negative controls: deliberately wrong renderings must FAIL, proving the
// thresholds can see real differences (not just pass everything).
const MUTANTS: { name: string; base: string; mutate: (s: string) => string }[] = [
  { name: "1 mm shift of a positioned node", base: "06-positioning-right", mutate: (s) => s.replace("right=1.5cm of a", "right=1.6cm of a") },
  { name: "wrong fill colour (blue!60 for blue!30)", base: "23-colours", mutate: (s) => s.replace("fill=blue!30", "fill=blue!60") },
  { name: "open instead of filled arrow tip", base: "17-tip-meta", mutate: (s) => s.replace("[-Stealth]", "[-{Stealth[open]}]") },
  { name: "To instead of Latex tip", base: "17-tip-meta", mutate: (s) => s.replace("[-Latex]", "[-To]") },
  { name: "very thick instead of thick", base: "20-line-widths", mutate: (s) => s.replace("[thick]", "[very thick]") },
];
for (const m of MUTANTS) {
  test(`negative control: ${m.name}`, async ({ page }) => {
    const { r } = await score(page, m.base, m.mutate(readFileSync(join(casesDir, `${m.base}.tikz`), "utf8")));
    const caught = r.tolerant > TOLERANT_MAX || r.worstTile > TILE_MAX;
    expect(caught, `not detected: tolerant ${r.tolerant.toFixed(2)}%, worst tile ${r.worstTile.toFixed(1)}%`).toBe(true);
  });
}

for (const name of cases) {
  test(name, async ({ page }) => {
    const source = readFileSync(join(casesDir, `${name}.tikz`), "utf8");
    const { r, tex, anchor, diagnostics } = await score(page, name, source);
    expect(diagnostics, "Anchor reports parse errors").toEqual([]);
    writeFileSync(join(outDir, `${name}.tex.png`), PNG.sync.write(tex));
    writeFileSync(join(outDir, `${name}.anchor.png`), PNG.sync.write(anchor));
    writeFileSync(join(outDir, `${name}.diff.png`), PNG.sync.write(r.diff));
    const o = OVERRIDES[name];
    const tolMax = o?.tolerant ?? TOLERANT_MAX;
    const tileMax = o?.tile ?? TILE_MAX;
    writeFileSync(
      join(outDir, `${name}.json`),
      JSON.stringify({ name, tolerant: +r.tolerant.toFixed(2), worstTile: +r.worstTile.toFixed(1), density: +r.density.toFixed(2), strict: +r.strict.toFixed(2), tolMax, tileMax, why: o?.why }),
    );
    expect(r.inkTex, "reference has ink").toBeGreaterThan(0);
    expect(r.tolerant, `${name}: ${r.missTex} TeX px / ${r.missAnchor} Anchor px unmatched`).toBeLessThanOrEqual(tolMax);
    expect(r.worstTile, `${name}: worst 8pt tile differs by ${r.worstTile.toFixed(1)}%`).toBeLessThanOrEqual(tileMax);
  });
}
