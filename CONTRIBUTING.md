# Contributing to Anchor

Thanks for helping! Anchor is a visual TikZ editor whose core promise is the code: it writes semantic TikZ (named nodes, `positioning`, anchors, shared styles) and never drops a user's code.

## Running locally

```bash
npm install
npm run dev          # http://localhost:3000 (landing) and /editor
npm test             # Vitest unit, corpus and template tests
npm run lint
npm run typecheck
npm run build && npm start   # production build (for Lighthouse checks)
npm run check        # lint + typecheck + unit tests (what CI runs)
npm run test:e2e     # Playwright end-to-end tests
npm run test:visual  # compare the renderer against real LaTeX output
```

The visual suite uses committed reference SVGs, so it doesn't need TeX installed. To regenerate the references you need a TeX distribution with `latex` and `dvisvgm` (`npm run visual:refs`).

Optional, if you have a TeX distribution (TeX Live or MiKTeX) with `pdflatex` on your `PATH`:

```bash
node scripts/compile-check.mjs              # compile every template
node scripts/compile-check.mjs file.tikz    # compile specific snippets/documents
```

## Project layout

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first. In short:

| Path | What |
|---|---|
| `src/core/tikz` | Fault-tolerant parser, lowering to the IR, units/colours/pgfmath |
| `src/core/ir.ts` | The scene IR shared by the canvas and the code generator |
| `src/core/layout` | IR → Scene (absolute geometry, anchors, arrow tips) |
| `src/core/ops` | Patch-mode edits: every canvas action becomes minimal `TextEdit`s |
| `src/core/codegen` | Clean mode ("Make it clean") and library detection |
| `src/core/components` | Parametric components (e.g. the MLP generator) |
| `src/templates` | Template gallery (one folder per template) |
| `src/editor`, `src/app` | The editor UI and Next.js routes |
| `tests/unit` | Unit, template, corpus and known-bug tests |
| `tests/corpus` | Real-world-style TikZ files (see its README) |

`src/core` must stay free of React and the DOM so it can run in tests, workers and future editor plugins.

## Adding a template

1. Create `src/templates/<id>/template.tikz` in Anchor house style:
   - a `\tikzset{...}` block first, then `\begin{tikzpicture}[node distance=...]`
   - named nodes placed with `positioning` (`right=of a`, `below=1cm of b`)
   - edges attached to nodes, `\foreach` for repeated structure
   - two-space indent, one statement per line, numbers with at most 2 decimals
   - a comment header listing the `\usetikzlibrary` libraries it needs
2. Add `src/templates/<id>/meta.json`:
   ```json
   { "id": "<id>", "title": "Human title", "category": "Neural networks", "description": "One sentence.", "tags": ["..."] }
   ```
   `category` is one of `Neural networks`, `General`, `Maths`, `Physics`. Add `"notes"` if the canvas approximates something (e.g. a shape it draws as a rectangle).
3. Bundle it: `node scripts/build-templates.mjs` (regenerates `src/templates/generated.ts`, which is committed).
4. Check it: `npx vitest run tests/unit/templates.test.ts` (it must parse with no errors, no warnings and no raw blocks) and, if you have TeX, `node scripts/compile-check.mjs src/templates/<id>/template.tikz`.

## Adding corpus files

Drop an original `.tex` file into `tests/corpus/` and add a one-line description to `tests/corpus/README.md`. The corpus test checks that it parses without throwing, that the syntax tree accounts for every character, that moving a node only edits its placement, and that "Make it clean" preserves positions. If clean mode can't handle it yet, add it to `KNOWN_CLEAN_FAILURES` in `tests/unit/corpus.test.ts` **with a comment explaining why**. Never silently exclude a file.

## Coding conventions

- TypeScript strict. No `any` unless unavoidable (and then commented).
- The parser never throws: unknown input becomes an opaque block, kept verbatim.
- Ops return `TextEdit[]` and touch only the ranges they mean to change (use `minimalEdit`).
- Put a short "why" comment at non-obvious code. Keep `docs/ARCHITECTURE.md` in sync with design changes.
- Bugs get a failing test first. If you can't fix it yet, add a skipped repro to `tests/unit/core-bugs.test.ts`.

## Commits and pull requests

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(editor): snap edge endpoints to anchors
fix(parser): keep comments inside option lists
docs: explain patch mode in ARCHITECTURE.md
test(corpus): add legacy tikzstyle example
```

Common types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `chore`. Keep pull requests focused, and include before/after TikZ for any change to generated code.

By contributing you agree that your contributions are licensed under the MIT licence.
