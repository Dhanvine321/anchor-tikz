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
  <a href="https://github.com/Dhanvine321/anchor-tikz/issues/new/choose">Report a bug</a>
</p>

<p>
  <a href="https://github.com/Dhanvine321/anchor-tikz/actions/workflows/ci.yml"><img src="https://github.com/Dhanvine321/anchor-tikz/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Dhanvine321/anchor-tikz/tags"><img src="https://img.shields.io/github/v/tag/Dhanvine321/anchor-tikz?label=version&color=e4572e" alt="Latest version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Dhanvine321/anchor-tikz?color=14213d" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/runs%20in-your%20browser-14213d" alt="Runs in your browser">
</p>

<img src="docs/demo3.gif" alt="Four loose boxes (Data, Encoder, Decoder, Loss) get linked so the code reads right=1.5cm of data; dragging Decoder diagonally changes it to above right=1.7cm and 2cm of encoder; dropping Loss under Decoder offers 'Place below Decoder instead?' and Yes writes below=1cm of decoder; moving Data moves everything with it" width="100%">

</div>

When a node is placed relative to another, dragging it rewrites the relationship, not a coordinate:

```latex
% Absolute coordinates                  % What Anchor writes
\node at (3.17,1.42) {B};              \node[block, right=1.5cm of a] (b) {B};
\draw[->] (1.8,1.42) -- (2.6,1.42);    \draw[->] (a) -- (b);
```

Coordinates look fine until the figure has to change. A reviewer asks for another layer, a label gets longer, and every number next to it needs fixing by hand. Anchor keeps *why* each object is where it is, so the figure still works after you edit it.

And if your thesis or problem set is due tomorrow and you've never written TikZ, you don't have to learn it line by line first. Draw the figure, paste the code into your document, and it stays readable if you come back to it later.

## Why Anchor

- **Drag edits the relationship.** `right=1.5cm of a` becomes `2.1cm`, or `above right=… of a` if you move diagonally.
- **Edges stick to nodes.** Arrows attach to anchors like `a.north east` and follow when things move.
- **Paste the TikZ you already have.** Each edit is a minimal text patch, so your comments and formatting survive. Anything Anchor can't read yet is kept verbatim, never dropped.
- **Make it clean.** One click turns nodes placed at coordinates into named nodes, `positioning` and shared styles, with positions preserved exactly. Comments, scopes, loops and anything kept as raw code stay as you wrote them.
- **18 templates.** MLP, CNN, Transformer, RNN, flowchart, state machine, commutative diagrams, free-body diagram and more.
- **Copy into Overleaf.** Anchor adds the `\usepackage{tikz}` and `\usetikzlibrary` lines your figure needs.

<details>
<summary><strong>All features</strong></summary>

- Anchor snapping and alignment guides while you drag. Align writes anchors and positioning (`right=2cm of a.south east, anchor=south west`), not coordinates.
- Link dots and "Attach to" build relationships between existing objects. Right-click to detach or reattach them.
- Edit a `\tikzset` style once and every node using it updates.
- The MLP template is parametric: change the layer sizes in a form and it regenerates.
- `\foreach` loops (including `\ifnum` inside them), `calc` positions, snake, zigzag and brace decorations, and math labels with KaTeX.
- Export the `tikzpicture`, a standalone `.tex`, SVG or PNG.
- Share links carry the whole diagram in the URL. Nothing is uploaded.
- Optional AI with your own Anthropic or OpenAI key: turn a sketch, photo or description into TikZ. The key is stored only in your browser and sent only to that provider.
- No accounts. Diagrams autosave in your browser and are never uploaded.

</details>

## Related projects

- [TikZ Editor](https://tikz.dev/editor) (tikz.dev) is a WYSIWYG editor that parses your TikZ and edits the numbers in place, keeping relative placement you already wrote. Anchor's focus is writing that relative placement for you: drags that change direction, align, and "Make it clean".
- [TikZiT](https://tikzit.github.io) is a desktop editor for graph-like diagrams, with nodes at grid coordinates and styles kept in a `.tikzstyles` file.
- [quiver](https://q.uiver.app) draws commutative diagrams and exports tikz-cd.

## Quickstart

Open **[tikz-ui.vercel.app](https://tikz-ui.vercel.app)**. There's nothing to install and no sign-up.

To run it locally (Node.js 20.9 or later):

```bash
git clone https://github.com/Dhanvine321/anchor-tikz.git
cd anchor-tikz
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
