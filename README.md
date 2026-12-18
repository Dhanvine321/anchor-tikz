<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-mark-dark.svg">
  <img src="docs/brand/logo-mark-light.svg" alt="" width="72" height="72">
</picture>

<h1>Anchor</h1>

<p><strong>Everything is relative. Your TikZ should be too.</strong></p>

<p>A free, open-source visual TikZ editor that writes the TikZ you'd write by hand.</p>

<p>
  <a href="https://tikz-ui.vercel.app"><strong>Try it</strong></a> ·
  <a href="https://tikz-ui.vercel.app/#templates">Templates</a> ·
  <a href="https://github.com/Dhanvine321/tikz-ui/issues/new/choose">Report a bug</a>
</p>

<p>
  <a href="https://github.com/Dhanvine321/tikz-ui/actions/workflows/ci.yml"><img src="https://github.com/Dhanvine321/tikz-ui/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Dhanvine321/tikz-ui/tags"><img src="https://img.shields.io/github/v/tag/Dhanvine321/tikz-ui?label=version&color=e4572e" alt="Latest version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Dhanvine321/tikz-ui?color=14213d" alt="MIT licence"></a>
  <a href="https://github.com/Dhanvine321/tikz-ui/stargazers"><img src="https://img.shields.io/github/stars/Dhanvine321/tikz-ui?style=flat&color=14213d" alt="GitHub stars"></a>
  <img src="https://img.shields.io/badge/runs%20in-your%20browser-14213d" alt="Runs in your browser">
</p>

<img src="docs/demo.gif" alt="Dragging the Decoder block: the code changes right=1.5cm of enc to 2.8cm, then to above right=... of enc" width="100%">

</div>

Drag a block and Anchor rewrites the relationship, not a coordinate:

```latex
% What other editors give you          % What Anchor gives you
\node at (3.17,1.42) {B};              \node[block, right=1.5cm of a] (b) {B};
\draw[->] (1.8,1.42) -- (2.6,1.42);    \draw[->] (a) -- (b);
```

Coordinates look fine until the figure has to change. A reviewer asks for another layer, a label gets longer, and every number next to it needs fixing by hand. Anchor keeps *why* each object is where it is, so the figure still works after you edit it.

## Why Anchor

- **Drag edits the relationship.** `right=1.5cm of a` becomes `2.1cm`, or `above right=… of a` if you move diagonally.
- **Edges stick to nodes.** Arrows attach to anchors like `a.north east` and follow when things move.
- **Paste the TikZ you already have.** Each edit is a minimal text patch, so your comments and formatting survive. Anything Anchor can't read yet is kept verbatim, never dropped.
- **Make it clean.** One click turns coordinate soup into named nodes, `positioning` and shared `\tikzset` styles, with positions preserved exactly.
- **18 templates.** MLP, CNN, Transformer, RNN, flowchart, state machine, commutative diagrams, free-body diagram and more.
- **Copy into Overleaf.** Anchor adds the `\usepackage{tikz}` and `\usetikzlibrary` lines your figure needs.

<details>
<summary><strong>All features</strong></summary>

- Anchor snapping and alignment guides while you drag. Align and distribute write anchors and positioning, not coordinates.
- Link dots and "Attach to" build relationships between existing objects. Right-click to detach or reattach them.
- Edit a `\tikzset` style once and every node using it updates.
- The MLP template is parametric: change the layer sizes in a form and it regenerates.
- `\foreach` loops (including `\ifnum` inside them), `calc` positions, decorations and math labels with KaTeX.
- Export the `tikzpicture`, a standalone `.tex`, SVG or PNG.
- Share links carry the whole diagram in the URL. Nothing is uploaded.
- Optional AI with your own Anthropic or OpenAI key: turn a sketch, photo or description into TikZ. The key stays in your browser.
- No accounts and no backend. Diagrams autosave in your browser.

</details>

## How it compares

| | Typical visual editors | AI generators | **Anchor** |
|---|---|---|---|
| Placement | `at (3.2,1.7)` | varies | `right=1.5cm of a` |
| Edit existing TikZ | often flattens it | regenerate from scratch | minimal text patches |
| Arrows | fixed endpoints | fixed endpoints | attached to node anchors |
| Repeated options | copied inline | copied inline | shared `\tikzset` styles |
| Unsupported code | dropped or rejected | rewritten | kept verbatim |

## Quickstart

Open **[tikz-ui.vercel.app](https://tikz-ui.vercel.app)**. There's nothing to install and no sign-up.

To run it locally (Node.js 20.9 or later):

```bash
git clone https://github.com/Dhanvine321/tikz-ui.git
cd tikz-ui
npm install && npm run dev    # http://localhost:3000
```

## How it works

Your TikZ source is the single source of truth. Anchor parses it into a model that remembers where every object came from in the text, lays it out with TikZ's own rules, and turns each canvas action into the smallest possible text edit. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Roadmap

- tikz-cd commutative diagrams, then the `automata` and `trees` libraries
- CircuiTikZ and pgfplots
- Export to Typst / CeTZ
- Overleaf, VS Code and Obsidian integrations

## Contributing

Bug reports with a minimal TikZ example help the most. New templates are just a `.tikz` file plus a `meta.json`. Setup, tests and conventions are in [CONTRIBUTING.md](CONTRIBUTING.md), and everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © Rameshkumar Dhanvine
