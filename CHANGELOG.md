# Changelog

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
