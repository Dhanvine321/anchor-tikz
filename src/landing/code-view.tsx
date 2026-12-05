import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { codeLines } from "./code-lines";
import { TOK_CLASS } from "./highlight";

/** Highlighted code as one ReactNode per line (server-rendered; no JS needed). */
export function renderCodeLines(code: string, { numbers = true }: { numbers?: boolean } = {}): ReactNode[] {
  return codeLines(code).map((segs, i) => (
    <span key={i} className="flex">
      {numbers && (
        <span className="w-8 shrink-0 pr-3 text-right text-muted select-none" aria-hidden>
          {i + 1}
        </span>
      )}
      <span className="whitespace-pre">
        {segs.length === 0
          ? " "
          : segs.map((s, j) => (
              <span key={j} className={TOK_CLASS[s.kind]}>
                {s.text}
              </span>
            ))}
      </span>
    </span>
  ));
}

export function CodeView({ code, className, numbers }: { code: string; className?: string; numbers?: boolean }) {
  return (
    <pre className={cn("overflow-x-auto font-mono text-[11.5px] leading-[1.75]", className)}>
      <code className="block min-w-max">{renderCodeLines(code, { numbers })}</code>
    </pre>
  );
}
