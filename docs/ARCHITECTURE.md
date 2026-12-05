# Anchor: Architecture

> Status: **draft for approval** (Phase 0). This document is kept up to date as the code lands.
> Product scope: [SPEC.md](./SPEC.md).

## 1. The big picture

```
                 ┌─────────────────────────── src/core (pure TS, no React/DOM) ───────────────────────────┐
                 │                                                                                         │
  source text ──►│ lexer ──► tokens ──► parser ──► CST (lossless) ──► lower ──► IR + SourceMap            │
   (string)      │                                                       │                                 │
      ▲          │                                                       ▼                                 │
      │          │                                              layout / resolve ──► Scene (absolute      │
      │          │                                                       │            geometry, anchors)   │
      │          │                                                       │                                 │
      │          │   ops (moveNode, connect, align, …) ── read IR+Scene ─┘                                 │
      │          │        │                                                                                │
      │          │        └──► TextEdit[]  (patch mode: minimal edits; new objects printed in house style)│
      │          │                                                                                         │
      │          │   clean printer: IR ──► fresh, idiomatic source ("Make it clean", new diagrams)         │
      │          └─────────────────────────────────────────────────────────────────────────────────────────┘
      │                     │                                   │
      │         apply edits │                                   │ Scene
      └─────────────────────┘                                   ▼
   Code pane (CodeMirror) edits ──► TextEdit[]        Canvas (React SVG) renders Scene,
                                                      turns gestures into ops
```

There is exactly one loop: **text → (parse) → IR → (layout) → Scene → (render)**. Every change, from either side, enters as a `TextEdit[]` against the source and goes around the loop again.

## 2. Glossary

| Term | Meaning |
|---|---|
| **Source** | The document text (a `tikzpicture`, possibly inside a whole LaTeX file). |
| **CST** | Concrete syntax tree. Every character of the source, including whitespace and comments, belongs to exactly one token in it. |
| **IR** | The typed scene model (`src/core/ir.ts`): nodes, edges, paths, styles, opaque blocks. Placements are *symbolic* (`right=1.5cm of a`). |
| **SourceMap** | For each IR object, the source ranges of its editable atoms (the `1.5cm`, the `a`, the label text…). |
| **Scene** | The result of resolving the IR: absolute positions (in pt), node sizes, anchor points, edge geometry. This is what the canvas draws. |
| **Op** | An editing operation (`moveNode`, `connect`, `alignLeft`…). An op reads IR + Scene and returns `TextEdit[]`. |
| **TextEdit** | `{ from, to, insert }` over the source. This is the same shape CodeMirror uses. |

## 3. Key decision: text is the stored truth; the IR is the interface

The brief says "the canvas and the code panel both read from and write to the IR; neither talks to the other directly." Anchor keeps that rule, with one refinement about where data is *stored*.

- **What is persisted and kept in history:** the source string.
- **What everything reads:** the IR (and the Scene derived from it).
- **How everything writes:** ops, defined in terms of IR objects, which produce `TextEdit[]`.

**Why not store the IR and print it back out?** Printing from an IR can't reproduce byte-for-byte input unless the IR stores every space, comment and option order. At that point it *is* a CST, just harder to use. Storing text gives us:

1. **Lossless round-trip for free.** With no edits, the output is the input.
2. **Minimal diffs.** Moving a node replaces the 3 characters of `1.5`, because the SourceMap knows exactly where they are.
3. **Opaque blocks are trivially safe.** They are never touched, because no op ever produces an edit inside them.
4. **Code-pane edits need no special case.** Typing is just another `TextEdit[]`.
5. **Simple undo/redo.** History is a list of source snapshots, so canvas and code edits share one history automatically.

The cost is a reparse after every edit, including during drags. A hand-written parser handles a 200-object picture (~10 KB) in about a millisecond, which is well inside a 16 ms frame (budgets in §12). If profiling ever disagrees, §12 describes the incremental fallback.

## 4. Parsing: source → CST

Files: `src/core/tikz/lexer.ts`, `cst.ts`, `parser.ts`.

### 4.1 Lexer
The lexer is context-free and never fails. Token kinds:

- **Trivia:** `Whitespace`, `Newline`, `Comment` (`%` up to end of line).
- **Structure:** `Command` (`\node`, `\draw`, `\\`, `\,`), `LBrace` `RBrace` `LBracket` `RBracket` `LParen` `RParen`, `Semicolon`, `Comma`, `Equals`, `Dollar`, `Colon`, `Bang`.
- **Path operators:** `--`, `|-`, `-|`, `..`, `++`, `+`.
- **Values:** `Number` (`-1.5`, `.5`), `Word` (letters, plus `-`/`>`/`<` sequences such as `->` and `<->` inside options).
- **Fallback:** `Other` for any single character not covered above.

Each token is `{ kind, start, end }`, with offsets into the source.

### 4.2 CST
Anchor uses a rowan/Roslyn-style tree in which **trivia are ordinary tokens**. A CST node is `{ kind, children: (Node | Token)[] }`, and nodes carry no text of their own. The losslessness invariant is:

```ts
concatTokenText(parse(src).root) === src   // for EVERY string src, valid TikZ or not
```

This invariant is checked by property tests over random strings and random mutations of corpus files, not only over valid inputs.

### 4.3 Parser
The parser is a hand-written recursive descent over the token stream, built for **fault tolerance**:

- **Top level:** anything outside `\begin{tikzpicture}…\end{tikzpicture}` is a `Text` node (LaTeX prose that is kept, never interpreted). A file may contain several pictures, and import lets the user pick one.
- **Picture body:** a sequence of statements. Each statement is one of `PathStatement` (`\draw`, `\path`, `\fill`, `\filldraw`, `\node`, `\coordinate`, `\clip`…), `Tikzset`, `Scope`, `Foreach`, `Unknown`.
- **Recovery:** if a statement hits an unexpected token, the parser records a diagnostic and skips to the next `;` at brace depth 0 (or to `\end{tikzpicture}`). The skipped tokens are wrapped in an `Error` node. Unknown commands at statement position become `Unknown` nodes that span up to the next `;` or their balanced group. **Neither `Error` nor `Unknown` ever loses tokens.** Both lower to `OpaqueBlock`s.
- **Options** (`[...]`) parse into `OptionList` → `Option` entries (`key` or `key=value`). Entries are split on commas at brace depth 0, so `label={[red]above:$x$}` stays a single entry. Values stay as CST, and meaning is assigned only during lowering.
- **Coordinates** parse into `Coord` nodes: `(x,y)`, `(a)`, `(a.north east)`, `(a.30)`, `(30:2cm)`, `+(…)`, `++(…)`, and `($…$)` calc expressions (structurally parsed and evaluated for the common forms `(a)!t!(b)`, `(a)+(x,y)`).

The parser never throws. It returns `{ root, diagnostics }`.

### 4.4 Understood subset (MVP)

| Construct | Status |
|---|---|
| `\begin{tikzpicture}[opts]`, `\tikzset{…}`, `name/.style={…}`, `.append style` | full |
| `\node`, `\coordinate`, `node`/`coordinate` inside paths, `at`, names, labels | full |
| `positioning`: `right=1cm of a`, `below=of b`, `above right=1 and 2 of c`, `node distance`, `on grid` | full |
| Anchors `(a.north east)`, `(a.30)`; `anchor=…` | full |
| Path ops `--`, `|-`, `-|`, `.. controls ..`, `to[…]`, `edge[…]`, `circle`, `ellipse`, `rectangle`, `arc`, `grid`, `cycle` | full |
| `bend left/right`, `out/in`, `looseness` | full |
| `scope` with `shift`, `xshift`, `yshift`, `scale` | full; `rotate`/`cm` are read-only |
| calc `($(a)!0.5!(b)$)`, `($(a)+(1,0)$)` | read-only (rendered, not draggable) |
| `\foreach` with literal lists | read-only: expanded for rendering, edited as code |
| `fit`, `on background layer` | read-only |
| Anything else (`\pic`, `decorate`, `pgfplots`, macros…) | `OpaqueBlock` |

Unknown *option keys* on an understood statement do **not** make the statement opaque. The key is kept, ignored for rendering, and reported as a diagnostic, so one exotic option doesn't make a whole node read-only.

## 5. Lowering: CST → IR + SourceMap

File: `src/core/tikz/lower.ts`. Lowering walks the CST in source order, mirroring TeX's own sequential semantics: a node can only refer to names defined earlier, and a forward reference is a diagnostic, just as it is in TeX.

### 5.1 The IR (`src/core/ir.ts`, abridged)

```ts
type Id = string;                      // see §5.3
type Length = { value: number; unit: 'cm' | 'mm' | 'pt' | 'em' | 'ex' | 'in' | '' };  // keeps the user's unit

type Placement =
  | { kind: 'absolute'; x: Length; y: Length; form: 'cartesian' | 'polar' }
  | { kind: 'relative'; direction: Direction;              // 'right' | 'above' | 'below left' | ...
      distance?: Length | [Length, Length];                // `above right=1 and 2 of a`; absent = node distance
      of: AnchorRef; onGrid: boolean }
  | { kind: 'anchored'; at: AnchorRef; offset?: [Length, Length] }   // at (a.east) / ($(a.east)+(1,0)$)
  | { kind: 'computed'; readonly: true };                  // calc / foreach-derived: rendered, not draggable

type AnchorRef = { node: Id; anchor?: string };             // anchor: 'north east' | '30' | ...

interface Node    { id: Id; name?: string; shape: Shape; text: string; styleRefs: string[];
                    options: OptionEntry[]; placement: Placement; parent?: Id /* scope */ }
interface Edge    { id: Id; from: AnchorRef; to: AnchorRef; route: Route; tips: ArrowSpec;
                    labels: EdgeLabel[]; styleRefs: string[]; options: OptionEntry[] }
type Route = { kind: 'straight' } | { kind: 'hv' } | { kind: 'vh' }            // |-  -|
           | { kind: 'bend'; side: 'left' | 'right'; angle: number }
           | { kind: 'outIn'; out: number; in: number; looseness?: number };
interface Path    { id: Id; segments: Segment[]; closed: boolean; options: OptionEntry[]; styleRefs: string[] }
interface Style   { name: string; options: OptionEntry[] }
interface Scope   { id: Id; options: OptionEntry[]; children: Id[] }
interface OpaqueBlock { id: Id; sourceText: string; reason: string }
interface Diagram { version: 1; pictureOptions: OptionEntry[]; styles: Style[];
                    items: Item[];  /* in source order */ libraries: Set<string> }
```

`OptionEntry` keeps both the raw key/value text and an interpreted form when the key is known: `{ key, rawValue, known?: DrawOpt }`. Interpretation is table-driven (`src/core/tikz/options/registry.ts`). There is one entry per key: `fill`, `draw`, `line width`, `thick`, `minimum width`, `inner sep`, `->`, `-{Stealth}`, `circle`, `rounded corners`, and so on. Supporting a new key is a one-line addition.

**How a `\draw` becomes edges vs paths.** `\draw[->] (a) -- (b);` connects two *nodes*, so it lowers to an `Edge`. That is what makes it sticky. A path whose points are coordinates (not nodes) lowers to a `Path`. A multi-segment `\draw (a) -- (b) -- (c);` lowers to two edges that share one source statement, and the SourceMap records that they share it.

### 5.2 SourceMap
For each IR object, the SourceMap stores the statement range plus the range of every editable atom:

```ts
interface NodeSrc { stmt: Range; name?: Range; text?: Range; options?: Range;
                    at?: Range;                        // the `(3,1)` in `at (3,1)`
                    placementValue?: Range;            // the `1.5cm` in `right=1.5cm of a`
                    placementKey?: Range;              // the `right` (direction changes)
                    placementOption?: Range }          // the whole `right=1.5cm of a` entry
```

Ops use these ranges to make surgical edits. If an atom doesn't exist yet (for example `right=of a` has no distance), the op inserts it at a known position: `right` + `=2.1cm` + ` of a`.

### 5.3 Identity across reparses
After every edit the source is reparsed, so IR objects are recreated. Selection must survive that.
- **Named nodes:** the id is the TikZ name (`a`, `input1`).
- **Unnamed objects:** the id is `kind@offset` (the statement's start offset). When the editor applies edits, it maps the old offset through the edits (the same way CodeMirror maps positions) to re-identify the object. This keeps selection correct even when text is inserted above it.

## 6. Layout: IR → Scene

Files: `src/core/layout/*`. Pure functions, all units in **pt** (TeX's unit; 1cm = 28.4527pt).

1. **Walk items in source order** with a transform stack (picture options and scopes contribute `shift`/`scale`), plus a name table.
2. **Size each node** from its text box plus `inner sep` (default .3333em), clamped to `minimum width/height`. Text is measured through an injected `TextMeasurer`:
   - In the browser: KaTeX renders the label, and the result is measured (cached by `text + font`). KaTeX's fonts are Computer Modern–derived, so widths are close to TeX's.
   - In tests: a deterministic metric table.
   This injection keeps `src/core` free of DOM, which is what lets the same core run in Node tests, a web worker, and a future VS Code/Overleaf plugin.
3. **Resolve placement** using `positioning` semantics:
   - `right=d of a` (not on grid): `b.west = a.east + (d, 0)`.
   - `on grid`: `b.center = a.center + (d, 0)`.
   - Diagonals use `south west`↔`north east`, and so on. `node distance` supplies the default.
4. **Anchors** are computed per shape (rectangle, circle, ellipse, diamond, coordinate…). Named anchors are fixed points. Angle anchors (`a.30`) are the border point in that direction.
5. **Edges:** an endpoint without an explicit anchor is the point where the line toward the other endpoint crosses the node's border (TikZ's rule). `|-`/`-|` produce orthogonal polylines. `bend left=θ` converts to `out/in` angles, and `out/in` converts to a cubic Bézier with control distance `0.3915 · looseness · |p1−p0|` (PGF's constant).
6. **Arrow tips** come from a geometry table for `arrows.meta` (`Stealth`, `Latex`, `To`, `>`, `Triangle`…), scaled by line width. Paths are shortened so the tip sits at the endpoint, the way PGF does it.
7. **Colours:** an xcolor parser handles named colours (base + common `dvipsnames`) and mix expressions (`blue!30`, `red!50!black`, `-red`).

The output is the `Scene`: a flat list of drawables with absolute geometry, each tagged with its IR id, plus an anchor index for snapping.

## 7. Rendering and canvas

Files: `src/editor/canvas/*`.

- **React SVG.** There is one `<g>` per Scene drawable, memoised by a geometry hash, so a drag re-renders only what moved. The world→screen transform is a single `<g transform>` (with the y-axis flipped, because TikZ's y points up).
- **Interaction layer:** a separate overlay `<g>` holds selection boxes, anchor dots, alignment guides and the snap tooltip. These are not part of the Scene, so they never touch the document.
- **Gestures → ops.** A tool translates pointer events into op calls. The canvas never edits text itself.

### 7.1 A drag, step by step
1. **pointerdown:** record `startSource` and `startScene`, and open a history transaction.
2. **pointermove (rAF-throttled):**
   - Compute the target position and apply snapping (anchors > alignment guides > grid; Alt disables).
   - Call `moveNode(startDoc, id, target)` to get edits.
   - Apply those edits to `startSource`. Edits are always computed from the *start* state, never cumulatively, so rounding never drifts.
   - Reparse, relayout and render. The code pane receives the same edits, so its text changes live and the changed characters are highlighted.
3. **pointerup:** close the transaction. The whole drag is one undo step.

### 7.2 What `moveNode` writes, by placement kind

| Placement | Edit |
|---|---|
| `relative` | Solve for a new distance from the target. If the target crosses into another quadrant relative to `of`, change the direction too (`right` → `above right=0.5cm and 2.1cm`). Only the distance/direction atoms change. |
| `absolute` | Rewrite the coordinate in the *user's own form*: keep the units they used, and keep polar form if they used polar. |
| `anchored` | Rewrite or insert the offset. |
| `computed` | Read-only. Show a tooltip that explains why (e.g. "placed by \foreach, edit in code"). |

Distances are rounded to 2 decimals and snap to 0.05cm steps when grid snapping is on.

## 8. Code generation

### 8.1 Patch mode (`src/core/ops/*`)
Every op is a pure function `(doc: ParsedDoc, …args) → TextEdit[]`. Rules:
- Only touch ranges from the SourceMap. Never re-emit a whole statement to change one atom.
- **Inserting a new object:** print it with the clean printer (§8.2), put it after the last statement of the same kind (or before `\end{tikzpicture}`), and copy the surrounding indentation.
- **Removing an object:** remove its whole statement. A multi-target statement (`\draw (a) -- (b) -- (c);`) is split, not deleted wholesale.
- **Library maintenance:** if an edit introduces a feature that needs a library (e.g. the first relative placement needs `positioning`), the op adds it to an existing `\usetikzlibrary` line if one is present in the document. For snippet-only sources, the needed libraries are surfaced by export (§9) instead.
- **Parametric components** (MLP, etc.) are stored as their generated code wrapped in marker comments:
  ```tex
  % anchor:component mlp {"layers":[3,4,4,2],"spacing":1.2}
  …generated TikZ…
  % anchor:end
  ```
  This is still valid TikZ that compiles anywhere, and Anchor can re-open the form. If the user hand-edits inside the markers, Anchor warns before regenerating.

### 8.2 Clean mode (`src/core/codegen/print.ts`, `clean.ts`)
`clean(ir, scene) → string` runs a deterministic pipeline:

1. **Styles:** keep the user's styles. Group the remaining inline option sets by canonical form (sorted keys, normalised values). Any set used ≥ 2 times becomes a style, named heuristically (`block`, `neuron`, `op`, `io`, falling back to `style1`) and checked for collisions.
2. **Names:** keep existing names. Derive missing ones from the label (`Input` → `input`, `$x_1$` → `x1`, `$\sigma$` → `sigma`), suffixing on collisions. Never `n17`.
3. **Placement inference:** visit nodes in reading order (top-to-bottom, left-to-right). For each node, find the nearest earlier node it aligns with horizontally or vertically (within ε = 0.01cm) and express it as `right/below/…=d of that node`. The most common d becomes `node distance`, and nodes at that distance get the short form `right=of a`. Nodes that align with nothing stay absolute. **Positions are preserved exactly:** see SPEC §9.4 for why converted placements use `on grid`.
4. **Edges** are grouped by canonical option set into `\draw[->] (a) -- (b) (b) -- (c);` blocks, with one connection per line.
5. **Libraries:** exactly those that the features in use need.
6. **Layout:** `\tikzset` first, then nodes, then edges, then free paths. Two-space indent, one statement per line, numbers trimmed to ≤ 2 decimals (`1.50` → `1.5`), stable ordering with source order as the tie-break.

Opaque blocks are emitted verbatim in their original relative position. Clean mode never drops them.

## 9. Editor state

Files: `src/editor/store/*` (Zustand + Immer).

```ts
interface EditorState {
  doc:       { source: string; parsed: ParsedDoc; scene: Scene; diagnostics: Diagnostic[] };
  history:   { past: Snapshot[]; future: Snapshot[]; openTx?: TxInfo };  // Snapshot = { source, selection }
  selection: Id[];
  view:      { zoom: number; pan: Vec2; snap: SnapMode; tool: Tool };
  ui:        { panels, theme, exactPreview, … };
  dispatch(edits: TextEdit[], meta: { origin: 'canvas' | 'code' | 'command'; tx?: string }): void;
}
```

- **`dispatch` is the only way to change the document.** It applies the edits, reparses and relayouts, maps the selection through the edits, and pushes history.
- **History is custom, not `zundo`.** It stores source snapshots with **transaction coalescing**: a whole drag is one step, and a typing burst within 500 ms is one step. Strings share nothing structurally, but at diagram sizes (KB) a few hundred snapshots is negligible.
- **CodeMirror sync:** CodeMirror owns its own state for responsiveness. Edits from CodeMirror go to `dispatch(…, origin: 'code')`. Edits from elsewhere are pushed into CodeMirror as a transaction annotated `fromStore`, which CodeMirror's listener ignores. That annotation is what breaks the potential feedback loop.
- **Two-way highlight:** the selection's ids map to SourceMap ranges, which become CodeMirror decorations. A CodeMirror cursor position finds the innermost IR object whose range contains it, which becomes the selection.

## 10. Persistence and sharing
- **Project record:** `{ v: 1, id, name, source, view, updatedAt }`, stored in IndexedDB via idb-keyval and autosaved (debounced 500 ms).
- **Share link:** `/editor#d=` + `lz-string.compressToEncodedURIComponent(JSON.stringify({ v: 1, n: name, s: source }))`. Hashes never reach a server. Links carry only the diagram, never settings or keys.

## 11. AI (Phase 5)
- `src/ai/provider.ts` defines `interface AIProvider { generate(req: { system, messages, images? }): AsyncIterable<string> }`, with Anthropic and OpenAI adapters that use the providers' browser-direct (CORS-enabled) endpoints and a key held in IndexedDB.
- **Pipeline:** prompt (`src/ai/prompts/*.v1.md`) → model → extract the `tikzpicture` → **parse** (must succeed with no `Error` nodes) → (optionally compile in exact preview) → retry once with the diagnostics → `clean()` → open in the editor.

## 12. Performance budgets

| Step (200 objects, ~10 KB source) | Budget |
|---|---|
| lex + parse + lower | ≤ 2 ms |
| layout (text measurements cached) | ≤ 3 ms |
| React reconcile (memoised; only moved items re-render) | ≤ 6 ms |
| **Total per drag frame** | **≤ 12 ms** (60fps, with headroom) |

**Fallback, if parsing ever dominates:** reparse only the statements that intersect the edit (statements are independent at the CST level) and splice the results into the existing tree. This is not built up front, because it adds complexity before any profile shows a need.

The landing page ships no editor code. The editor lazy-loads CodeMirror language support, KaTeX, and the TeX WASM for exact preview.

## 13. Directory layout

```
src/
  app/                    Next.js routes: / (landing), /editor, og image, metadata
  core/                   pure TypeScript, no React/DOM: the engine
    tikz/                 lexer, cst, parser, lower, options/registry, units, color, pgfmath
    ir.ts                 IR types
    layout/               resolve, shapes, anchors, edges, arrows, text-metrics interface
    ops/                  moveNode, addNode, connect, align, distribute, arrange, …
    codegen/              print (clean printer), clean (refactor pipeline), libraries
    document.ts           ParsedDoc, applyEdits, position mapping
  editor/                 React editor: store, canvas, code pane, panels, tools
  landing/                landing-page sections and hero demo
  ai/                     provider interface, adapters, prompts/
  templates/              <id>/template.tikz + meta.json
tests/
  corpus/                 ≥40 real-world-style .tex/.tikz files (round-trip)
  golden/                 clean-mode input → expected output
  visual/                 reference SVG/PNGs from dvisvgm + diff harness
  e2e/                    Playwright
docs/                     SPEC, ARCHITECTURE
```

## 14. Testing strategy

| Layer | Tests |
|---|---|
| **Lexer/parser** | Unit tests; **losslessness property test** on random and mutated inputs; "never throws" fuzzing |
| **Round-trip** | Every corpus file: `print(parse(src)) === src` |
| **Ops** | Apply the op, then assert the *exact diff* (e.g. only `1.5`→`2.1` changed). Assert that reparsing gives the expected Scene position |
| **Clean mode** | Golden files; idempotence (`clean(clean(x)) === clean(x)`); position preservation (Scene before ≈ Scene after) |
| **Compile** | pdflatex compiles the clean output. Runs when TeX is installed and is skipped (with a message) otherwise |
| **Visual** | Anchor's SVG rasterised with resvg vs `dvisvgm` references, compared with pixelmatch. Geometry is strict, text is looser (SPEC §9.6) |
| **E2E** | Playwright: canvas actions, two-way highlight, undo across code and canvas, share links, a perf trace for 200 objects |

Checks before every phase commit: `npm run check` (= `lint && typecheck && test`).

## 15. Leaving room for "later"
- **Overleaf extension / VS Code / Obsidian:** `src/core` is DOM-free and takes `TextMeasurer` as a parameter, so it can be packaged as a library.
- **Typst/CeTZ export:** a second printer over the same IR and Scene.
- **tikz-cd / CircuiTikZ / pgfplots:** new statement kinds in the parser, new IR item kinds, new layout modules. Until then they lower to `OpaqueBlock`, so they are safe on day one.
- **Collaboration:** text-as-truth + `TextEdit[]` maps directly onto a text CRDT (e.g. Yjs `Y.Text`).
