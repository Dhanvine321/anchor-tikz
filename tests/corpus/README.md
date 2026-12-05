# Test corpus

Original TikZ examples in real-world styles, used by `tests/unit/corpus.test.ts`
(parse robustness, syntax-tree losslessness, minimal patches, clean mode).
Files marked BROKEN are deliberately malformed. Two files use CRLF line endings;
`.gitattributes` marks this folder `-text` so Git never rewrites them.

- `01-flowchart-basic.tex` — Flowchart with \tikzset styles and positioning
- `02-legacy-tikzstyle.tex` — Old \tikzstyle definitions and `below of=` syntax
- `03-nn-mlp-foreach.tex` — Neural network with nested \foreach and computed coordinates
- `04-nn-conv-blocks.tex` — CNN pipeline drawn as relatively placed blocks with labels
- `05-nn-attention.tex` — Scaled dot-product attention block diagram
- `06-graph-undirected.tex` — Undirected graph using the edge operation
- `07-graph-weighted.tex` — Weighted directed graph with midway labels and bends
- `08-tree-child-syntax.tex` — Tree written with the child syntax (unsupported, kept as raw)
- `09-tree-positioning.tex` — Tree placed manually with positioning and on grid
- `10-geometry-triangle.tex` — Triangle with named coordinates, cycle and an angle arc
- `11-geometry-calc-rotation.tex` — Circle and tangent using calc rotation syntax
- `12-commutative-square.tex` — Commutative square with plain TikZ nodes
- `13-tikzcd-document.tex` — Full document using tikz-cd (no tikzpicture at all)
- `14-physics-pendulum.tex` — Pendulum with rotated scope, arcs and dashed lines
- `15-physics-spring.tex` — Spring drawn with decorations (kept as raw code)
- `16-plot-sine.tex` — Function plot with \draw plot and domain
- `17-axes-ticks-foreach.tex` — Axes with foreach tick marks and a Bezier curve
- `18-automata-library.tex` — State machine using the automata library and loops
- `19-messy-absolute.tex` — Machine-generated absolute coordinates everywhere
- `20-comments-odd-places.tex` — Comments inside option lists, between path items and after statements
- `21-scopes-shifts.tex` — Nested scopes with shift, xshift, scale and style options
- `22-foreach-grid-count.tex` — Grid of nodes from nested foreach with count
- `23-calc-midpoints.tex` — calc coordinates: midpoints and offsets
- `24-full-document.tex` — Complete LaTeX document with preamble styles and two pictures
- `25-crlf-flowchart.tex` — Windows CRLF line endings, flowchart
- `26-crlf-graph.tex` — Windows CRLF line endings, small graph with comments
- `27-tabs-indent.tex` — Tab indentation and tabs inside option lists
- `28-unicode-labels.tex` — Unicode text in labels and comments (é, ü, Greek, CJK)
- `29-malformed-missing-semicolon.tex` — BROKEN: statements missing their semicolons
- `30-malformed-unbalanced.tex` — BROKEN: unbalanced braces and brackets
- `31-malformed-missing-end.tex` — BROKEN: picture never closed
- `32-bare-snippet.tex` — Bare statements without a tikzpicture environment
- `33-matrix-of-nodes.tex` — matrix of nodes (kept as raw code)
- `34-fit-backgrounds.tex` — fit and background layers around a group
- `35-arrow-tips.tex` — A variety of arrows.meta and legacy arrow tips
- `36-bend-out-in.tex` — Curved connections: bend left/right, out/in and looseness
- `37-relative-coords.tex` — Relative ++ coordinates, rectangles and grids
- `38-geometric-shapes.tex` — Ellipse, diamond and other shapes.geometric nodes
- `39-labels-pins.tex` — label= and pin= options in many forms
- `40-every-node-nodes-args.tex` — every node style, nodes={} on paths and styles with arguments
- `41-macros-in-picture.tex` — Macro definitions and pgfmath inside the picture
- `42-perpendicular-coords.tex` — Perpendicular coordinates (a |- b) and (a -| b)
- `43-polar-ring.tex` — Nodes on a ring with polar coordinates and foreach
- `44-encoder-decoder.tex` — Seq2seq encoder-decoder with styles and relative placement
- `45-definecolor.tex` — \definecolor and \colorlet with xcolor mixes
- `messy/01-row.tex` — Row of identical boxes at absolute x
- `messy/02-column.tex` — Column of circles with repeated options
- `messy/03-grid.tex` — 2x3 grid of boxes
- `messy/04-pipeline-edges.tex` — Named pipeline with edges between absolute nodes
- `messy/05-nn-layers.tex` — Two neuron layers at absolute coordinates
- `messy/06-mixed-units.tex` — Absolute coordinates in mixed units
- `messy/07-flow-down.tex` — Vertical flow with decision diamond
- `messy/08-unnamed-labels.tex` — Unnamed nodes whose names must be derived from labels
- `messy/09-cross.tex` — Hub with four spokes at equal distances
- `messy/10-generated-decimals.tex` — Exported-tool style decimals and repeated styles
