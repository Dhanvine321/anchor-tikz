# Visual regression: Anchor vs real LaTeX

This suite checks that Anchor's SVG renderer (the canvas components in
`src/editor/canvas/render.tsx` over `src/core/layout`) draws what pdfTeX + TikZ
draw, for 36 diagrams covering the supported subset (SPEC §4.6).

## Run it

```bash
node tests/visual/make-cases.mjs          # (re)write tests/visual/cases/*.tikz
node scripts/visual-refs.mjs [filter]     # regenerate references (needs TeX, see below)
npx playwright test -c tests/visual/playwright.visual.config.ts
node tests/visual/summary.mjs             # markdown results table
```

Diff images land in `tests/visual/out/` (gitignored): `<case>.tex.png`,
`<case>.anchor.png`, `<case>.diff.png` (pixelmatch), `<case>.json`.

References in `refs/` are committed, so **running the suite needs no TeX
installation**. Only regenerating them does.

## How references are made

Each case starts with `% bbox: xmin ymin xmax ymax` (cm). `scripts/visual-refs.mjs`:

1. Injects `\path[use as bounding box] (xmin,ymin) rectangle (xmax,ymax);` as the
   picture's first statement.
2. Wraps the case in `\documentclass[dvisvgm,tikz,border=0pt]{standalone}`
   with `positioning, arrows.meta, calc, shapes.geometric`. The `dvisvgm` class
   option selects pgf's native SVG driver, so no Ghostscript is needed.
3. Compiles with `latex` (DVI), then runs `dvisvgm --no-fonts -b papersize`.

The page is then exactly the bbox rectangle. Set `TEX_BIN` to point at your TeX
binaries; the script defaults to MiKTeX's location on Windows.

## Alignment

Anchor renders the same rectangle as its `viewBox` (pt, y flipped). Both SVGs
are forced onto the same pixel grid: 4 px/pt, `preserveAspectRatio="none"`.
They are aligned **by picture coordinates, not by fitting bounding boxes**, so
an offset in Anchor's output is a real error, not an alignment artefact. TeX's
viewBox is in bp and Anchor's in pt, but both describe the same physical
rectangle, so scaling each to the same pixel size aligns them.

Chromium rasterises both SVGs (`page.setContent` + screenshot) inside the
Playwright test.

## Masking text

Text is compared loosely: Anchor measures labels with KaTeX in the browser and
with `approxMeasurer` (cmr10 metrics) here, and glyph outlines differ from
TeX's Type 1 fonts anyway. Every node's text box (+2.5 pt margin) is painted
white in **both** images before comparison. Node borders, label boxes and edges
are still compared, so text *size* still matters through the node geometry it
produces. Most cases use single letters or `minimum size` to keep this honest.

## Metrics (both asserted)

| Metric | What it is | Threshold |
|---|---|---|
| **Tolerant** | % of ink pixels (either image) with no ink pixel within 2 px (0.5 pt) of matching colour in the other image. Interior pixels (full 8-neighbourhood inked: fills, thick strokes) must match in RGB (distance < 40). Edge pixels only need matching chroma, because each renderer anti-aliases differently. | ≤ 2% |
| **Worst tile** | Both images are blurred (13 px box filter) and compared in 8 pt tiles (32 px, stride 16). The score is the worst tile's \|ΔA\|/max(A). Sub-pixel shifts barely move it; a thicker line, a different tip shape or open vs filled show up clearly. | ≤ 26% |
| Global density, strict pixelmatch | Reported only. | — |

**Thresholds were calibrated from data**, with negative controls that run in
every test run: deliberately wrong renderings that **must fail**.

| Negative control | Tolerant | Worst tile | Caught by |
|---|---:|---:|---|
| node 1 mm too far (`right=1.6cm` vs `1.5cm`) | 32.6% | 100% | both |
| `fill=blue!60` instead of `blue!30` | 28.8% | 50.3% | both |
| `Stealth[open]` instead of `Stealth` | 0.0% | 29.6% | tile |
| `To` instead of `Latex` | 0.8% | 73.3% | tile |
| `very thick` instead of `thick` | 0.0% | 32.7% | tile |

Correct renderings currently peak at 22.4% worst tile (case 15: thin
anti-aliased curves; the control points equal TeX's exactly) and 0.58% tolerant.
The margin between the worst correct case and the weakest negative control is
22.4 → 29.6.

Per-case overrides live in `OVERRIDES` in `visual.spec.ts` and must state a
reason. There are none today.

## Results

| Case | Tolerant (≤2%) | Worst tile (≤26%) | Global density | Strict pixelmatch | Result |
|---|---:|---:|---:|---:|---|
| 01-rect-minimum-size | 0.00% | 6.6% | 3.8% | 0.0% | pass |
| 02-rect-inner-sep | 0.00% | 6.7% | 3.3% | 0.0% | pass |
| 03-circle | 0.00% | 16.8% | 6.6% | 0.7% | pass |
| 04-ellipse | 0.00% | 9.8% | 1.7% | 0.0% | pass |
| 05-diamond | 0.02% | 8.2% | 8.2% | 0.2% | pass |
| 06-positioning-right | 0.00% | 6.6% | 3.9% | 0.0% | pass |
| 07-positioning-four-sides | 0.00% | 9.7% | 4.5% | 8.1% | pass |
| 08-positioning-on-grid | 0.00% | 16.0% | 4.4% | 0.1% | pass |
| 09-positioning-diagonal | 0.00% | 9.7% | 4.1% | 0.0% | pass |
| 10-positioning-and | 0.00% | 9.6% | 3.6% | 0.0% | pass |
| 11-anchors | 0.00% | 9.9% | 1.7% | 0.0% | pass |
| 12-edge-clipping | 0.00% | 14.1% | 3.2% | 0.0% | pass |
| 13-edge-orthogonal | 0.00% | 8.3% | 2.5% | 0.0% | pass |
| 14-edge-bend | 0.00% | 15.4% | 3.6% | 1.4% | pass |
| 15-edge-out-in | 0.00% | 22.4% | 7.8% | 12.8% | pass |
| 16-tip-default | 0.00% | 0.2% | 0.0% | 0.0% | pass |
| 17-tip-meta | 0.00% | 0.3% | 0.0% | 0.0% | pass |
| 18-tip-bar-circle-open | 0.15% | 14.8% | 1.0% | 0.9% | pass |
| 19-tip-length-width | 0.00% | 5.1% | 0.1% | 0.0% | pass |
| 20-line-widths | 0.00% | 0.0% | 0.0% | 0.0% | pass |
| 21-line-width-explicit | 0.00% | 0.3% | 0.0% | 0.0% | pass |
| 22-dashes | 0.00% | 14.3% | 4.5% | 0.0% | pass |
| 23-colours | 0.00% | 6.5% | 0.6% | 0.0% | pass |
| 24-opacity | 0.00% | 2.2% | 0.0% | 0.0% | pass |
| 25-scope-shift-scale | 0.00% | 0.8% | 0.1% | 0.0% | pass |
| 26-rounded-corners | 0.00% | 0.1% | 0.0% | 0.0% | pass |
| 27-path-rect-circle-ellipse | 0.00% | 0.8% | 0.3% | 0.0% | pass |
| 28-arc | 0.00% | 7.1% | 1.0% | 0.0% | pass |
| 29-grid | 0.00% | 0.8% | 0.2% | 0.0% | pass |
| 30-bezier | 0.00% | 0.5% | 0.1% | 0.0% | pass |
| 31-foreach | 0.00% | 6.2% | 1.0% | 0.1% | pass |
| 32-labels | 0.00% | 9.6% | 3.3% | 0.0% | pass |
| 33-edge-labels | 0.58% | 12.8% | 4.0% | 8.7% | pass |
| 34-fill-filldraw | 0.00% | 2.1% | 0.1% | 0.0% | pass |
| 35-block-diagram | 0.00% | 7.2% | 1.4% | 0.0% | pass |
| 36-relative-coords | 0.00% | 1.6% | 0.3% | 0.0% | pass |

36/36 pass, and all 5 negative controls are detected.

## Renderer bugs this suite found (all fixed, with unit tests in `tests/unit/render-fixes.test.ts`)

1. **Bare colour expressions as keys:** `\fill[gray!40]` and `\draw[red!50!black]`
   rendered black (only plain names like `red` were recognised). Fix:
   `isColorKey` in `style.ts`. Case 34 went from 34.2% to 0.00% tolerant.
2. **Arrow tips:**
   - `->`, `to` and `To` now draw PGF's Computer Modern Rightarrow, the curve
     and sizes TikZ actually uses (verified in the dvisvgm output). Case 16
     worst tile went from 62% to 0.2%.
   - Stealth, Triangle and Latex now use PGF's exact arrows.meta setup
     (`metaTipGeometry`): front, back and inset miters, outline inside the
     stroke, miter joins, and the exact point where the line stops. Case 17
     went from 50.5% to 0.3%, case 19 from 38% to 5.1%.
   - `Triangle` = `angle=60:2.7pt +3.6`, so length = r·cos 30° and width = r.
3. **Label nodes** (`label=…`) had zero outer sep, so they sat 0.2 pt too close
   to their parent. Case 32 went from 33.5% to 9.6% worst tile.
4. **`approxMeasurer`** (tests, AI pipeline, pre-font fallback) now uses real
   cmr10 widths and glyph-class heights. Before, every label was cap-height and
   every capital 0.722 em, which made `w`/`L` label boxes about 1–2.5 pt off.

## Known gaps (not covered by this suite yet)

- **Rounded corners on free paths** (`\draw[rounded corners] (0,0) -- …`):
  the renderer only rounds node rectangles. Not in the cases.
- **Text rendering:** glyphs are masked by design (see above). In the browser,
  labels use KaTeX fonts, not TeX's.
- **`double`, shading, patterns, `decorate`:** unsupported, or kept as raw code.
- References come from one TeX distribution (MiKTeX 25.12, pgf in that tree).
