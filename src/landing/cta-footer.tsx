import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SITE } from "@/lib/site";
import { Crosshair, DimLine, GitHubIcon, Logo } from "./marks";

export function FinalCta() {
  return (
    <section aria-labelledby="cta-title" className="bg-paper-2">
      <div className="relative mx-auto max-w-6xl px-4 py-20 text-center sm:px-6 sm:py-28">
        <Crosshair className="absolute top-8 left-6 hidden sm:block" />
        <Crosshair className="absolute top-8 right-6 hidden sm:block" />
        <DimLine label="the distance between you and clean TikZ: 0cm" className="mx-auto mb-10 max-w-xl" />
        <h2 id="cta-title" className="mx-auto max-w-3xl font-serif text-5xl leading-[1.02] tracking-tight text-ink sm:text-6xl">
          Open the editor and <span className="text-accent-ink">start drawing</span>.
        </h2>
        <p className="mx-auto mt-5 max-w-xl text-lg text-ink-2">
          No sign-up and nothing to install.
        </p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/editor"
            className="group inline-flex h-12 items-center gap-2 rounded-md bg-accent-ink px-6 text-[15px] font-medium text-on-accent shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Start creating
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
          <Link
            href="/editor?template=mlp"
            className="inline-flex h-12 items-center rounded-md border border-rule bg-paper px-5 text-[15px] text-ink transition-colors hover:border-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Try the MLP template
          </Link>
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer>
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 md:flex-row md:items-start md:justify-between">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-3 text-sm leading-relaxed text-ink-2">
            Made for people who write LaTeX, and who&rsquo;d like their figures to read like their prose.
          </p>
        </div>
        <nav aria-label="Footer" className="grid shrink-0 grid-cols-2 gap-x-10 gap-y-2 text-sm sm:grid-cols-[repeat(3,max-content)]">
          <Link href="/editor" className="whitespace-nowrap text-ink-2 hover:text-ink">
            Editor
          </Link>
          <a href="#templates" className="whitespace-nowrap text-ink-2 hover:text-ink">
            Templates
          </a>
          <a href="#faq" className="whitespace-nowrap text-ink-2 hover:text-ink">
            FAQ
          </a>
          <a href={SITE.githubUrl} className="inline-flex items-center gap-1.5 whitespace-nowrap text-ink-2 hover:text-ink">
            <GitHubIcon className="size-3.5" /> GitHub
          </a>
          <a href={`${SITE.githubUrl}/blob/main/LICENSE`} className="whitespace-nowrap text-ink-2 hover:text-ink">
            MIT licence
          </a>
          <a href={`${SITE.githubUrl}/issues`} className="whitespace-nowrap text-ink-2 hover:text-ink">
            Report an issue
          </a>
        </nav>
      </div>
      <div className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 font-mono text-xs text-ink-2 sm:px-6">
          <span>© {new Date().getFullYear()} Rameshkumar Dhanvine</span>
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-accent" aria-hidden /> \end{"{"}tikzpicture{"}"}
          </span>
        </div>
      </div>
    </footer>
  );
}
