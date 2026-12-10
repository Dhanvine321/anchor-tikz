import { Fragment } from "react";
import { CodeView } from "./code-view";
import { SectionHeading } from "./marks";
import { Reveal } from "./reveal";

const STEPS = [
  {
    title: "Draw or paste",
    body: "Sketch on the canvas, start from a template, or paste TikZ you already have, whole documents included.",
    code: "\\node[block] (enc) {Encoder};",
  },
  {
    title: "Arrange with anchors",
    body: "Snap to a.east, align, distribute. Anchor writes each move down as a relationship.",
    code: "\\node[block, right=of enc] (dec) {Decoder};",
  },
  {
    title: "Copy into your document",
    body: "Paste the picture where the figure goes. Anchor also gives you the \\usepackage{tikz} and \\usetikzlibrary lines for your preamble, so nothing is missing.",
    code: "\\usepackage{tikz}\n\\usetikzlibrary{positioning}",
  },
];

/** Connector between steps: a dimension line, horizontal on desktop and vertical on mobile. */
function Connector({ n }: { n: number }) {
  return (
    <div aria-hidden className="flex items-center justify-center text-muted lg:px-2">
      {/* vertical (mobile) */}
      <div className="flex h-14 flex-col items-center lg:hidden">
        <span className="h-px w-3 bg-current" />
        <span className="w-px flex-1 bg-current" />
        <span className="my-1 font-mono text-xs text-accent-ink">
          {n}→{n + 1}
        </span>
        <span className="w-px flex-1 bg-current" />
        <span className="h-px w-3 bg-current" />
      </div>
      {/* horizontal (desktop) */}
      <div className="hidden w-full items-center lg:flex">
        <span className="h-3 w-px bg-current" />
        <span className="h-px flex-1 bg-current" />
        <span className="mx-1.5 font-mono text-xs text-accent-ink">
          {n}→{n + 1}
        </span>
        <span className="h-px flex-1 bg-current" />
        <span className="h-3 w-px bg-current" />
      </div>
    </div>
  );
}

export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-16">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
        <SectionHeading
          id="how-title"
          num={5}
          eyebrow="How it works"
          title={
            <>
              From canvas to <span className="text-accent-ink">Overleaf</span>.
            </>
          }
        />
        <ol className="grid items-stretch lg:grid-cols-[1fr_4rem_1fr_4rem_1fr]">
          {STEPS.map((s, i) => (
            <Fragment key={s.title}>
              <li className="min-w-0">
                <Reveal delay={i * 0.1} className="flex h-full flex-col rounded-lg border border-rule bg-paper p-5 sm:p-6">
                  <div className="flex items-center gap-3">
                    <span className="relative flex size-9 items-center justify-center rounded-full border border-ink font-mono text-sm text-ink">
                      {i + 1}
                      <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-accent ring-2 ring-paper" aria-hidden />
                    </span>
                    <h3 className="font-serif text-2xl text-ink">{s.title}</h3>
                  </div>
                  <p className="mt-4 flex-1 text-[0.95rem] leading-relaxed text-ink-2">{s.body}</p>
                  <CodeView code={s.code} numbers={false} className="mt-5 rounded-md border border-rule bg-code-bg px-3 py-2 text-[11px]" />
                </Reveal>
              </li>
              {i < STEPS.length - 1 && (
                <li aria-hidden className="list-none">
                  <Connector n={i + 1} />
                </li>
              )}
            </Fragment>
          ))}
        </ol>
      </div>
    </section>
  );
}
