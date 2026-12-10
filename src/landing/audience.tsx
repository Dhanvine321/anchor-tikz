import type { ReactNode } from "react";
import { SectionHeading } from "./marks";
import { Reveal } from "./reveal";

const code = "font-mono text-[0.85em]";

const AUDIENCE: Array<{ who: string; body: ReactNode }> = [
  {
    who: "Students",
    body: "Your problem set or thesis needs a diagram, and you don't have an afternoon to spend learning TikZ. Draw it on the canvas and paste the code into your document.",
  },
  {
    who: "Researchers",
    body: "Figures change after every round of reviewer comments. Because the code stays readable, adding a layer or widening a gap is a small edit, not a redraw.",
  },
  {
    who: "People who already write TikZ",
    body: (
      <>
        The output uses <code className={code}>positioning</code>, named nodes and <code className={code}>\tikzset</code> styles. Open
        it, read it and keep editing by hand.
      </>
    ),
  },
];

export function Audience() {
  return (
    <section id="who" aria-labelledby="who-title" className="scroll-mt-16">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
        <SectionHeading
          id="who-title"
          num={2}
          eyebrow="Who it's for"
          title={
            <>
              Made for people who write in <span className="text-accent-ink">LaTeX</span>.
            </>
          }
        />
        <ul className="grid gap-5 md:grid-cols-3">
          {AUDIENCE.map((a, i) => (
            <li key={a.who} className="min-w-0">
              <Reveal delay={i * 0.08} className="h-full rounded-lg border border-rule bg-paper p-5 sm:p-6">
                <h3 className="font-serif text-2xl text-ink">{a.who}</h3>
                <p className="mt-3 text-[0.95rem] leading-relaxed text-ink-2">{a.body}</p>
              </Reveal>
            </li>
          ))}
        </ul>
        <p className="mt-8 max-w-3xl text-[1.05rem] leading-relaxed text-ink-2">
          Works for maths, CS, physics and engineering figures: graphs, automata, block diagrams, simple circuits and
          neural networks.
        </p>
      </div>
    </section>
  );
}
