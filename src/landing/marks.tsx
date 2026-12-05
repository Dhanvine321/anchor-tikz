import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** The Anchor glyph: a node outline with its `east` anchor marked, on a crosshair. */
export function LogoGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden>
      <path d="M2 12h3M19 12h3M12 2v3M12 19v3" stroke="currentColor" strokeWidth="1" opacity="0.45" />
      <rect x="5.5" y="7.5" width="13" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="18.5" cy="12" r="2.6" className="fill-accent" stroke="var(--paper)" strokeWidth="1.2" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-ink", className)}>
      <LogoGlyph />
      <span className="font-serif text-[1.45rem] leading-none tracking-tight">Anchor</span>
    </span>
  );
}

/** Registration-mark crosshair, as printed in the corners of technical drawings. */
export function Crosshair({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4 text-muted", className)} aria-hidden>
      <path d="M8 0v16M0 8h16" stroke="currentColor" strokeWidth="0.75" />
      <circle cx="8" cy="8" r="3.5" fill="none" stroke="currentColor" strokeWidth="0.75" />
    </svg>
  );
}

/**
 * Section heading in the house style: "§2 · The problem", a hairline that runs to the edge,
 * then a serif title.
 */
export function SectionHeading({
  id,
  num,
  eyebrow,
  title,
  lede,
  className,
}: {
  id: string;
  num: number;
  eyebrow: string;
  title: ReactNode;
  lede?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-10 sm:mb-14", className)}>
      <div className="mb-5 flex items-center gap-3 font-mono text-[11px] tracking-[0.08em] text-muted uppercase">
        <span className="text-accent-ink">§{num}</span>
        <span>{eyebrow}</span>
        <span className="h-px flex-1 bg-rule" aria-hidden />
        <span className="size-1.5 rounded-full border border-muted" aria-hidden />
      </div>
      <h2 id={id} className="max-w-3xl font-serif text-[2.4rem] leading-[1.05] tracking-tight text-ink sm:text-5xl">
        {title}
      </h2>
      {lede && <p className="mt-4 max-w-2xl text-[1.05rem] leading-relaxed text-ink-2">{lede}</p>}
    </div>
  );
}

/** A horizontal dimension line |←label→| that stretches to its container. */
export function DimLine({ label, className }: { label: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 font-mono text-[10.5px] text-muted", className)} aria-hidden>
      <span className="h-3 w-px bg-current" />
      <span className="relative h-px flex-1 bg-current">
        <span className="absolute top-1/2 left-0 size-1.5 -translate-y-1/2 rotate-45 border-b border-l border-current" />
      </span>
      <span className="text-accent-ink">{label}</span>
      <span className="relative h-px flex-1 bg-current">
        <span className="absolute top-1/2 right-0 size-1.5 -translate-y-1/2 rotate-45 border-t border-r border-current" />
      </span>
      <span className="h-3 w-px bg-current" />
    </div>
  );
}

export function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4", className)} fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
