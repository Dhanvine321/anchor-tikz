# Changelog

## v0.3.6

- **Re-anchor in one click.** Drop a relatively placed node so it lines up with a nearer node, and Anchor asks "Place below B instead?". Yes rewrites only the placement (`below=2cm of a` → `below=1cm of b`) as one undo step, and the node stays put. Nothing changes unless you click Yes, a dismissed or ignored suggestion isn't offered again, and a node that depends on this one is never offered.
- **Typing a label after drawing a box works.** Double-clicking a box you just drew, anywhere outside its open label field, used to leave the field without the cursor, so the keys you typed triggered shortcuts instead.
- **Applying a style drops what it repeats.** `[draw, below=2cm of a]` plus `block` (which already says `draw`) gives `[below=2cm of a, block]`. Only exact repeats go; options that add up (`yshift`, `label`, …) and the placement stay.
- New README demo with the re-anchor step.

## v0.3.5

- **Drag read-out in plain words.** Dragging a node placed relative to another shows "1.7cm above, 2cm right of Encoder" instead of the raw TikZ, highlights the node it's measured from, and draws each gap edge to edge. On a diagonal, each number sits on the line it measures, so the vertical and horizontal distances can't be mixed up.
- **Side by side with a nudge.** A node that sits mostly beside another, just higher or lower, is written as `right=1.5cm of data, yshift=0.35cm` instead of `above right=-0.66cm and 1.53cm of data`. Same position, and it reads the way you'd describe it. Dragging updates the `yshift`, and removes it once the node is level again. Nodes shifted by a style are left as before.
- New README demo: linking loose boxes, dragging diagonally, and moving the first box so everything follows.

## v0.3.4

- **Align** keeps each node's position on the other axis. Aligning the left edges of two nodes that sit side by side no longer stacks one on top of the other; Anchor writes the real (possibly negative) distance, such as `above=-0.35cm of a.north west, anchor=south west`.

## v0.3.3

- `\ifnum … \else … \fi` and `\ifodd` inside `\foreach` loops are evaluated, so only the branch TeX would take is drawn. A k-fold grid that marks the diagonal with `\ifnum\r=\c` now shows one Validation cell per row instead of Training everywhere.

## v0.3.2

- Node labels accept `\(…\)` and `\[…\]` for math, as well as `$…$`. `\[…\]` is drawn in display style.

## v0.3.1

- Math in node labels that uses `\\` for row breaks (`cases`, `aligned`, matrices) now renders as math instead of being split into broken text lines.

## v0.3.0

- **New logo**: an anchor mark, used on the landing page, in the editor header, as the browser tab icon (with a dark-mode version), the home-screen icon and the link preview image. On phones narrower than 360px the nav shows just the mark.
- **Who it's for**: a new landing section for students, researchers and people who already write TikZ, with the kinds of figures Anchor handles.
- Landing redesign: upright accent-coloured headings, a hero that fits one screen, larger labels, no dividers between sections and less space between them.
- **How it works** now says where the `\usepackage{tikz}` and `\usetikzlibrary` lines go.
- Editor on phones: the toolbar scrolls sideways instead of squashing its buttons, so Share, Settings and the theme toggle can be reached.
- Installable as an app (web manifest with 192px and 512px icons).
- Unit tests run on Node 26 again.

## v0.2.2

- **Link dots**: select a node and drag one of its side dots onto any other object or line end to link them. The node stays where it is.
- **Attach to** in the right-click menu (and *Attach start/end to* for lines), plus **Connect touching wire ends**. Unnamed text (like an axis label) and line ends can now be linked to; Anchor names them and reorders the code when needed.
- Snake and zigzag decorations are drawn, and export asks for the right library.
- Pasting a share link into an open editor tab opens it; dragging a `\foreach` copy explains why it can't move.
- Landing demo: blocks can now step diagonally twice in a row without hitting the edge.

## v0.2.1

- **Align** no longer overlaps nodes in diagrams that use `on grid` (distances are now centre to centre, as TikZ measures them).
- Landing page accuracy fixes: the comparison example puts an arrowhead on every edge, the number count includes every value, and the template captions match the templates.
- The free-body template's floor hatching no longer runs through the weight arrow.
- FAQ: calc-placed nodes can be dragged; only `\foreach` copies are edited in code.

## v0.2.0

- **Right-click menu** on anything in the canvas: edit label, change text size, delete, and **Detach**, which lists each relationship (position, wires, labels) so you can unlink one or all of them. **Reattach wires** links a moved part back up.
- **Rotate** shapes with a ring handle, and **resize** ellipses with separate width and height.
- **Text size and style** in Properties and the right-click menu (Ctrl+] / Ctrl+[ to step the size).
- **Drag more things freely**: free-body vectors (with exact horizontal/vertical snapping), arrow and path labels, and node labels such as `$R_1$`.
- Placing a node relative to one written later in the code now reorders the code instead of breaking.
- **Clear** button next to AI (asks first, undo with Ctrl+Z), and **File → Clear saved diagrams** to free browser storage.
- Sketch → TikZ no longer leaves the uploaded picture stuck behind the canvas.
- Smoother, shorter features section on phones.

## v0.1.0

First public release.
