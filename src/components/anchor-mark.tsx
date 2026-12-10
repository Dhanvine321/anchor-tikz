import { cn } from "@/lib/cn";

/**
 * The Anchor mark: an anchor drawn in ink, with the ring in the accent colour.
 * Stroke width 6 (of 120) matches the favicon and stays legible down to 16px.
 */
export function AnchorMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={cn("size-6", className)} aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
        <line x1="60" y1="29" x2="60" y2="100" />
        <line x1="43" y1="45" x2="77" y2="45" />
        <path d="M21 68 C 22 98, 98 98, 99 68" />
        <path d="M13 77 L21 67 L29 77" />
        <path d="M91 77 L99 67 L107 77" />
      </g>
      <circle cx="60" cy="19" r="8" fill="none" stroke="var(--accent)" strokeWidth="6" />
    </svg>
  );
}
