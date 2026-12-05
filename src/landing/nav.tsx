import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { SITE } from "@/lib/site";
import { GitHubIcon, Logo } from "./marks";

const LINKS = [
  { href: "#features", label: "Features" },
  { href: "#templates", label: "Templates" },
  { href: "#how", label: "How it works" },
];

export function Nav() {
  return (
    <header className="sticky top-0 z-40 border-b border-rule bg-paper/85 backdrop-blur-md supports-[backdrop-filter]:bg-paper/75">
      <nav aria-label="Main" className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent" aria-label="Anchor home">
          <Logo />
        </Link>
        <ul className="ml-6 hidden items-center gap-1 md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a
                href={l.href}
                className="rounded-md px-3 py-1.5 text-sm text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
              >
                {l.label}
              </a>
            </li>
          ))}
          <li>
            <a
              href={SITE.githubUrl}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              GitHub
            </a>
          </li>
        </ul>
        <div className="ml-auto flex items-center gap-1.5">
          <a
            href={SITE.githubUrl}
            aria-label="Anchor on GitHub"
            className="inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent md:hidden"
          >
            <GitHubIcon />
          </a>
          <ThemeToggle />
          <Link
            href="/editor"
            className="group ml-1 inline-flex h-9 items-center gap-1.5 rounded-md bg-ink px-3.5 text-sm font-medium text-paper transition-colors hover:bg-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Start creating
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>
      </nav>
    </header>
  );
}
