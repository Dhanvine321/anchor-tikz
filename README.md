# Anchor

**Everything is relative. Your TikZ should be too.**

Anchor is a free, open-source visual editor for TikZ diagrams. You draw and drag on a canvas while the TikZ updates live beside it, or you edit the code and the canvas follows. Unlike other visual editors, Anchor writes *semantic* TikZ: named nodes, `positioning`-library placement, edges attached to anchors, and shared `\tikzset` styles. It's the code you'd write by hand and want to keep editing.

![The Anchor editor: canvas on the left, live TikZ on the right](docs/editor.png)

```latex
% What other editors give you          % What Anchor gives you
\node at (3.17,1.42) {B};              \node[block, right=1.5cm of a] (b) {B};
\draw[->] (1.8,1.42) -- (2.6,1.42);    \draw[->] (a) -- (b);
```

## Problem

Other editors save where things are. When the figure changes, you fix every number by hand. Anchor keeps why they're there, so the figure still works after you edit it.

Most visual TikZ editors save a snapshot of where things happened to be. Every box becomes a pair of numbers, and every arrow ends at a point in space instead of at a node. It looks fine until the figure has to change: a reviewer asks for another layer, a label gets longer, the journal narrows its columns. Then everything next to the change needs fixing by hand, arrows point at empty space, and the code you open is a wall of coordinates that nobody can read, including you in three months. The editor was supposed to save you from fiddling with numbers, and it

## Features

- **Relationship-aware dragging.** Dragging a node placed with `right=1.5cm of a` changes the distance to `2.1cm`. Crossing into another quadrant changes the direction (`above right=0.4cm and 2.1cm of a`). It never flattens your diagram into coordinates.
- **Minimal patches.** Every canvas edit becomes the smallest possible text change, so your formatting, comments and statement order survive.
- **Edges that stick.** Edges reference nodes and anchors (`a.north east`), so they follow nodes when you move them. Drag an endpoint onto another node to reconnect it.
- **Anchor snapping and alignment.** While you drag, nearby anchors and alignment guides appear. Align and distribute commands write anchors and positioning, not coordinates.
- **Edit your existing TikZ.** Paste a snippet or a whole `.tex` document. Anything Anchor doesn't understand yet is kept verbatim and marked as raw code. It is never dropped.
- **Make it clean.** One click refactors messy absolute-coordinate TikZ into named nodes, relative placement and shared styles, with node positions preserved exactly.
- **Shared styles.** Edit a `\tikzset` style once and every node using it updates.
- **Templates.** 18 clean, commented starting points: MLP, CNN, Transformer block, RNN, autoencoder, attention map, flowchart, state machine, commutative diagrams, Venn diagram, free-body diagram, ray diagram, circuit and more. The MLP is parametric: change the layer sizes in a form and it regenerates.
- **Export.** Copy the `tikzpicture`, copy it with the `\usepackage`/`\usetikzlibrary` lines it needs, download a standalone `.tex`, or download SVG/PNG.
- **Share links.** The diagram is compressed into the URL itself. Nothing is uploaded.
- **Optional AI, bring your own key.** Turn a sketch, photo or text description into TikZ, or explain and fix code. Your Anthropic or OpenAI key stays in your browser, and every result goes through Anchor's parser and "Make it clean".
- **Private by default.** No accounts and no backend. Diagrams autosave in your browser.

## How it compares

| | Typical visual editors | AI generators | **Anchor** |
|---|---|---|---|
| Placement | `at (3.2,1.7)` | varies | `right=1.5cm of a` |
| Edit existing TikZ | often flattens it | regenerate from scratch | minimal text patches |
| Arrows | fixed endpoints | fixed endpoints | attached to node anchors |
| Repeated options | copied inline | copied inline | shared `\tikzset` styles |
| Unsupported code | dropped or rejected | rewritten | kept verbatim |

## Getting started

Requires Node.js 20.9 or later.

```bash
npm install
npm run dev          # http://localhost:3000
```

Production build:

```bash
npm run build
npm start
```

Tests:

```bash
npm run check        # lint + typecheck + unit tests
npm run test:e2e     # Playwright end-to-end tests
npm run test:visual  # compare the renderer against real LaTeX output
```

The visual suite uses committed reference SVGs, so it doesn't need TeX installed. To regenerate the references you need a TeX distribution with `latex` and `dvisvgm` (`npm run visual:refs`).

## How it works

The source text is the single stored truth. A fault-tolerant parser lowers it to a typed scene IR in which every object remembers the exact source range it came from. The layout engine resolves that IR into absolute geometry using TikZ's own rules: positioning, anchors, inner and outer sep, arrow tips. Canvas actions are operations that emit minimal `TextEdit`s against the source, after which everything is re-derived. Canvas and code edits share one undo history.

```
source ─► parse ─► IR (+ source ranges) ─► layout ─► scene ─► canvas
   ▲                                                            │
   └────────────── minimal text edits ◄── ops ◄─────────────────┘
```

More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The product spec is in [docs/SPEC.md](docs/SPEC.md).

## Project layout

```
src/core/        parser, IR, layout, ops, codegen (no DOM, no React)
src/editor/      the editor: canvas, code pane, panels, dialogs
src/landing/     landing page
src/ai/          optional AI providers and prompts
src/templates/   template sources (.tikz + meta.json)
tests/           unit, corpus, end-to-end and visual-regression tests
```

## Roadmap

- tikz-cd and CircuiTikZ modes
- pgfplots support (an independent implementation)
- Export to Typst / CeTZ from the same IR
- Overleaf companion extension; VS Code and Obsidian plugins
- Real-time collaboration

## Contributing

Bug reports with a minimal TikZ example are the most useful contribution. New templates are just a `.tikz` file plus `meta.json`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
