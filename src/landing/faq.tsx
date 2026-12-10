import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { SITE } from "@/lib/site";
import { GitHubIcon, SectionHeading } from "./marks";

const FAQ: Array<{ q: string; a: ReactNode }> = [
  {
    q: "Is it free?",
    a: "Yes. Anchor is free and MIT-licensed. There are no accounts, no paid tier, and no server bills it needs you to cover.",
  },
  {
    q: "Does it need LaTeX installed?",
    a: "No. Anchor draws TikZ itself, in your browser, following TikZ's own rules for positioning, anchors and arrow tips. We check the canvas against real LaTeX output on 36 test diagrams, part of 388 automated tests.",
  },
  {
    q: "Can it edit my existing TikZ?",
    a: "Yes. Paste it in and the canvas follows. Edits are applied as minimal text patches, so your formatting and comments stay. Anything Anchor doesn't understand yet is kept verbatim and marked as raw code. It is never silently dropped.",
  },
  {
    q: "Can I drag everything on the canvas?",
    a: "Nodes, edges and paths, yes. Objects created by a \\foreach loop are drawn on the canvas but edited in the code pane: one line of the loop makes many copies, so dragging a single copy has no single place to write the change. Nodes placed with calc, like ($(a)+(2,0)$), drag normally: Anchor rewrites the offset. Templates use loops where they make the code shorter, and you can always rewrite a loop as plain nodes if you'd rather drag them.",
  },
  {
    q: "Where does my data go?",
    a: "Nowhere. Diagrams are saved in your browser (IndexedDB). Share links keep the diagram in the URL fragment after the #, which browsers never send to a server.",
  },
  {
    q: "Does the AI cost money?",
    a: "Only if you add your own Anthropic or OpenAI API key. The key stays in your browser and calls go straight to the provider. Without a key, everything else works and the AI buttons explain how to add one.",
  },
];

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-16 border-t border-rule">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 py-20 sm:px-6 sm:py-28 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <SectionHeading
            id="faq-title"
            num={5}
            eyebrow="Open source"
            title={
              <>
                Free, open, and <em className="italic">yours</em>.
              </>
            }
            lede="Anchor is MIT-licensed and built in the open. Templates are plain .tikz files, so adding the diagram your field needs is a pull request away."
            className="mb-8"
          />
          <a
            href={SITE.githubUrl}
            className="inline-flex h-11 items-center gap-2 rounded-md border border-rule bg-paper px-4 text-sm text-ink transition-colors hover:border-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <GitHubIcon />
            Star or contribute on GitHub
          </a>
        </div>
        <div className="faq divide-y divide-rule border-y border-rule">
          {FAQ.map((f) => (
            <details key={f.q} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left text-[1.05rem] font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                {f.q}
                <Plus className="faq-plus size-4 shrink-0 text-ink-2 transition-transform duration-200" aria-hidden />
              </summary>
              <p className="-mt-1 pr-8 pb-5 leading-relaxed text-ink-2">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
