# Anchor: Product Spec

> Status: implemented (v0.1).
> Companion doc: [ARCHITECTURE.md](./ARCHITECTURE.md).

## 1. What Anchor is

Anchor is a free, open-source (MIT) web app for making TikZ diagrams for LaTeX papers, books and slides. You draw and drag on a canvas while the TikZ code updates live next to it. You can also edit the code, and the canvas follows.

**The core promise is the code.** Anchor writes *semantic* TikZ: named nodes, `positioning`-library relative placement, anchors, edges attached to nodes, and shared `\tikzset` styles. It's the code a careful human would write and want to keep editing.

| Others do | Anchor does |
|---|---|
| `\node at (3.2,1.7) {B};` | `\node[block, right=1.5cm of a] (b) {B};` |
| "Align bottom" rewrites coordinates | Alignment writes anchors/positioning (`below=of`, `a.south`) |
| Arrows have fixed endpoints | Edges connect to node anchors and follow the node |
| Dragging hand-written code fails or flattens it | Drags change only the relationship (`1.5cm` → `2.1cm`) and leave your formatting alone |
| Repeated inline options | Shared `\tikzset{block/.style={…}}` styles |
| Generic shapes only | Templates for NNs, flowcharts, commutative diagrams, physics |
| AI output is a dead end | AI output loads into the editor; "Make it clean" refactors any TikZ |

### Who it's for
1. Students and researchers writing papers and theses in LaTeX/Overleaf.
2. Textbook and lecture-note authors who need many consistent diagrams. Neural-network diagrams are the first niche.
3. People who know some TikZ but hate fiddling with coordinates.

### Non-goals (MVP)
- Accounts, cloud storage, or collaboration. Everything stays in the browser.
- Full TeX/PGF semantics. Anchor understands a **documented subset** and keeps everything else verbatim (see §5.3).
- Server-side compilation of any kind.
- pgfplots, tikz-cd, CircuiTikZ, Typst/CeTZ export. These are planned, and the architecture leaves room for them (§10).

## 2. Routes

| Route | What |
|---|---|
| `/` | Marketing landing page (static, SSG) |
| `/editor` | The editor (client-side app, code-split away from `/`) |
| `/editor?template=<id>` | Opens the editor with a template loaded |
| `/editor#d=<lz-string>` | Opens a shared diagram from the URL hash (never sent to a server) |

## 3. Landing page (Phase 1)

**Concept:** "precision drawing on graph paper." Mathematical, calm and sharp. A beautiful textbook figure meets a modern dev tool.

**Visual system**
- **Type:** Instrument Serif (display), Geist (UI), Geist Mono (code). All are self-hosted via `next/font`. Math is KaTeX, rendered at build time so the landing page ships no KaTeX JS.
- **Colour:** paper off-white with a faint dot grid (light mode), deep ink-navy (dark mode), and one accent: vermilion, used sparingly for anchors, highlights and CTAs. A darker vermilion is used wherever it carries text, to pass AA contrast.
- **Motifs:** hairline rules, anchor dots (●), crosshairs, dimension lines (`|←1.5cm→|`).
- **Motion:** SVG strokes that draw themselves, nodes that slide into place, code that types itself. Everything is disabled under `prefers-reduced-motion`.
- Light/dark toggle (defaults to the system setting, no flash on load). Responsive from 375px to 1440px+.

**Sections:** Nav → Hero (live mini-editor) → The problem (side-by-side code) → Feature grid (6 animated cards) → Templates strip → How it works (3 steps with dimension-line connectors) → Open source / FAQ → Final CTA + footer.

**Hero mini-editor (the most important element):** a 3-block NN diagram on the left and its TikZ on the right. Dragging a node rewrites `right=1.5cm of a` → `right=2.1cm of a` live, and the changed characters flash in the accent colour. A looping auto-demo runs until the visitor interacts with it. It works with touch and keyboard (arrow keys nudge the focused node). In Phase 1 it uses a small self-contained engine. In Phase 3 it swaps to the real parser/patcher.

**Acceptance (Phase 1)**
- [ ] All sections complete, responsive (375 → 1440+), light and dark.
- [ ] Hero drag really updates the code.
- [ ] "Start creating" → `/editor` (placeholder shell).
- [ ] Lighthouse ≥ 95 on Performance, Accessibility, Best Practices and SEO (measured on a local production build). No layout shift. Fonts via `next/font`.
- [ ] `<title>`, meta description, Open Graph image (generated with `next/og`), favicon.

## 4. Editor (Phases 2–3)

### 4.1 Layout
- **Top bar:** editable project name, undo/redo, Templates, "Make it clean", Export, Share link, theme toggle, link home.
- **Left toolbar:** Select (V), Node/Text (N), Rectangle (R), Circle (C), Edge (E), Path/Line (L), Bézier (B), Pan (H / hold Space). Shortcuts appear in tooltips.
- **Centre:** SVG canvas with an infinite pan/zoom grid in TikZ units (cm), rulers and snapping guides.
- **Right panel (tabs):** Code (CodeMirror 6) · Properties (options of the selection) · Styles (`\tikzset` styles; editing one updates every user).
- **Status bar:** cursor coords (cm), zoom, snap mode, parse status (`✓ Fully understood` / `⚠ 2 blocks kept as raw code`).
- Panes are resizable, and the layout is saved in `localStorage`.

### 4.2 Canvas behaviour
- **Anchor snapping:** while dragging, nearby nodes show their anchors as dots. Snap to them with a tooltip (`a.east`). Also snap to the grid and to alignment guides (edges and centres of other nodes). Hold **Alt** to turn snapping off.
- **Relationship-aware dragging:** dragging a node placed with `right=1.5cm of a` changes the distance. Crossing into another quadrant changes the direction (`above right=… and … of a`). It never flattens to absolute coordinates. When an absolutely placed node lines up with another node, a hint chip offers "Place relative to *a*?"
- **Sticky edges:** edges attach to nodes/anchors and follow them. Dropping an edge endpoint on a node connects it.
- **Smart alignment:** align left/centre/right/top/middle/bottom and distribute evenly. These write relationships (anchors/positioning), not coordinates.
- **Layouts:** "Arrange in circle" (polar coordinates or `\foreach`) and "Repeat as array".
- **Selection and editing:** multi-select, box select, copy/paste (pasting TikZ text parses it), group (emitted as `scope`), z-order, arrow-key nudge (Shift = 10×).
- **Two-way highlighting:** a canvas selection highlights its code range, and the code cursor selects the canvas object.
- **One undo history** for both canvas and code edits.

### 4.3 What "understood" means
The parser recognises the subset listed in ARCHITECTURE §4.4. Anything else becomes an **opaque block**: kept byte-for-byte, marked "raw" in the code pane, counted in the status bar. **User code is never dropped.** The parser never throws on malformed input. It reports diagnostics and keeps going.

### 4.4 Code output
- **Patch mode** (every edit): a canvas action becomes the smallest possible text edit. Formatting, comments and ordering stay intact. New objects are inserted in house style.
- **Clean mode** ("Make it clean", and the starting point for new diagrams): re-emits the whole picture idiomatically. `\tikzset` comes first. Option sets used at least twice are pulled out into named styles. Nodes get meaningful names. Placement is relative where objects line up, with a shared `node distance`. Edges are grouped in `\draw[->]` blocks by style. Formatting is two-space indent, one statement per line, numbers rounded to 2 decimals, and only the libraries that are actually used. **Output is deterministic:** the same IR always produces the same text.

### 4.5 Rendering
The SVG renderer follows TikZ semantics for the supported subset: inner sep, minimum width/height, anchor geometry, `arrows.meta` tips, line widths (`thin`…`ultra thick`), and xcolor mixing (`blue!30`, `red!50!black`). Labels render with KaTeX (`trust: false`).


### 4.6 Acceptance (Phases 2–3)
- [ ] **Round-trip:** every file in `tests/corpus/` (≥ 40 examples) parses and regenerates byte-for-byte in patch mode with no edits.
- [ ] **Minimal diffs:** moving one node changes only the characters of that relationship (diff-asserted tests).
- [ ] **Make it clean:** on 10 messy absolute-coordinate examples, the output compiles with pdflatex, renders pixel-equivalent to the original (diff test), and uses positioning/styles where applicable.
- [ ] Every §4.2 canvas action is covered by Playwright tests.
- [ ] 60fps dragging with 200 objects (Playwright performance trace on this machine).
- [ ] Visual regression: 30+ diagrams compiled with real LaTeX (`dvisvgm`, references committed) vs Anchor's renderer, within a pixel-diff tolerance.

## 5. Templates & components (Phase 4)
- **Neural networks (first):** MLP (configurable sizes, e.g. 3–4–4–2, via `\foreach`), CNN block (with tensor-shape labels), Transformer encoder block, unrolled RNN, autoencoder, attention heat-map grid.
- **General:** flowchart, block diagram with feedback, tree, state machine, timeline.
- **Maths:** commutative square/triangle, function axes with labelled points, Venn diagram.
- **Physics:** free-body diagram, ray diagram, simple circuit.
- **Parametric components:** inserting an MLP opens a form (layer sizes, spacing, bias nodes, colours). You can re-edit it later from Properties (the parameters are stored in a structured comment, see ARCHITECTURE §8).
- A template is a `.tikz` file plus a `meta.json`. CONTRIBUTING.md explains how to add one.

## 6. Import / export / share (Phase 4)
- **Export:** copy the snippet · copy with the preamble (`\usepackage{tikz}` + `\usetikzlibrary{…}`) · download a standalone `.tex` · SVG/PNG from Anchor's renderer.
- **Import:** paste TikZ (for a full document, pick from its tikzpictures), open a `.tex`/`.tikz` file, or drag and drop onto the canvas.
- **Share:** "Copy link" puts the source, lz-string compressed, in the URL hash. Nothing goes to a server.
- **Autosave:** projects are stored in IndexedDB (idb-keyval), with a project list in the top bar.

## 7. AI (Phase 5): bring your own key, zero cost to the maintainer
- The key (Anthropic or OpenAI) is stored only in IndexedDB and sent straight from the browser to the provider. The UI explains this clearly. With no key, AI buttons explain how to add one.
- `src/ai/provider.ts` is a single interface, so a local/open model can plug in later.
- **Features:** sketch/image → TikZ (with a toggleable semi-transparent underlay of the image), text → diagram, explain/fix for opaque blocks (the fix is a diff you accept or reject).
- **Self-check loop:** the output must parse. On failure, retry once with the error, then show the best attempt with a warning. All output goes through "Make it clean".
- Prompts are versioned files in `src/ai/prompts/` and embed the §4.4 house style.

## 8. Quality, security, shipping (Phase 6)
- **Accessibility:** a fully keyboard-operable canvas (Tab through objects, arrows to move, Enter to edit labels), ARIA labels, visible focus, AA contrast.
- **Security:** no server-side TeX. KaTeX runs with `trust: false`, and labels never become raw HTML. Strict CSP. Keys are never logged, never put in URLs, and never included in share links. `npm audit`, SECURITY.md, and a pre-launch security-review checklist.
- **Performance:** the editor is code-split from `/`. KaTeX and CodeMirror load only with the editor.
- **Analytics:** cookie-free (Vercel Analytics), opt-out friendly.
- **Docs:** README (hero GIF, features, comparison, setup, architecture, roadmap), CONTRIBUTING, LICENSE, issue templates.

## 9. Design decisions

1. **The source text is the stored truth; the IR is a derived, typed view of it.** Canvas and code never talk directly: both go through the IR and its edit operations. Persisting text rather than IR gives byte-for-byte round-trips, comment preservation and safe opaque blocks for free (ARCHITECTURE §3).
2. **Style extraction happens only on "Make it clean".** Normal edits never restyle code the user didn't touch; inserted objects reuse existing styles.
3. **Converted absolute diagrams use `on grid`.** Border-to-border distances depend on text widths only TeX knows exactly; centre-to-centre distances make "Make it clean" pixel-identical to the original. Diagrams drawn in Anchor use the usual border-to-border style.
4. **No in-browser TeX.** The canvas renderer follows TikZ semantics and is checked against real LaTeX output (`tests/visual`), which keeps the app light and server-free.
5. **Visual-regression text tolerance.** The canvas renders text with KaTeX fonts, not Type 1 Computer Modern, so the visual suite compares geometry strictly and masks text.
6. **Test corpus.** 45 original real-world-style examples plus 10 messy absolute-coordinate files (`tests/corpus`).
