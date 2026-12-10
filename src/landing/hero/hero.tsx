import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SITE } from "@/lib/site";
import { GitHubIcon, Crosshair } from "../marks";
import { tex } from "../math";
import { MiniEditor } from "./mini-editor";

export function Hero() {
  // Rendered on the server: the client only receives the HTML strings.
  const labels = {
    a: tex("x"),
    b: tex("\\sigma(Wx+b)"),
    c: tex("\\hat{y}"),
  };

  return (
    <section aria-labelledby="hero-title" className="relative overflow-x-clip">
      <div className="paper-grid pointer-events-none absolute inset-x-0 top-0 h-[38rem] [mask-image:linear-gradient(to_bottom,black,transparent)]" aria-hidden />

      <div className="relative mx-auto max-w-6xl px-4 pt-12 pb-12 sm:px-6 sm:pt-16 lg:pt-14">
        <ul className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2 [&>li+li]:border-l [&>li+li]:border-rule [&>li+li]:pl-3">
          <li>Free and open source</li>
          <li>MIT licence</li>
          <li>Runs in your browser</li>
        </ul>

        <h1
          id="hero-title"
          className="max-w-4xl font-serif text-[2.9rem] leading-[0.98] tracking-[-0.015em] text-ink sm:text-7xl lg:text-[4.6rem]"
        >
          Everything is <span className="text-accent-ink">relative</span>. Your TikZ should be too.
        </h1>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
          <p className="max-w-2xl text-lg leading-relaxed text-ink-2 sm:text-xl">
            A visual TikZ editor that writes clean, semantic code: named nodes, relative positioning, real anchors.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/editor"
              className="group inline-flex h-12 items-center gap-2 rounded-md bg-accent-ink px-5 text-[15px] font-medium text-on-accent shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              Start creating
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
            <a
              href={SITE.githubUrl}
              className="inline-flex h-12 items-center gap-2 rounded-md border border-rule bg-paper px-5 text-[15px] text-ink transition-colors hover:border-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <GitHubIcon />
              View on GitHub
            </a>
          </div>
        </div>

        {/* Fig. 1: the live mini-editor */}
        <div className="relative mt-10 sm:mt-12">
          <Crosshair className="absolute -top-6 -left-6 hidden lg:block" />
          <Crosshair className="absolute -top-6 -right-6 hidden lg:block" />
          <Crosshair className="absolute -bottom-6 -left-6 hidden lg:block" />
          <Crosshair className="absolute -right-6 -bottom-6 hidden lg:block" />
          <MiniEditor labels={labels} />
          <p className="mt-4 flex flex-wrap items-baseline gap-x-2 text-sm text-ink-2">
            <span className="font-mono text-xs text-muted">Fig. 1</span>
            <span className="font-serif text-[1.05rem] italic">
              Drag a block. Anchor rewrites the <em>relationship</em> (
              <code className="font-mono text-[0.8em] not-italic">right=1.5cm of a</code>), never a coordinate.
            </span>
          </p>
        </div>
      </div>
    </section>
  );
}
