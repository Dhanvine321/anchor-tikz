/**
 * Prompts, version 1. Versioned so changes are reviewable and outputs
 * reproducible; bump to v2.ts rather than editing in place once shipped.
 * They embed Anthropic's house style (SPEC §4.4) so AI output already looks
 * like Anthropic output, and the pipeline still runs "Make it clean" after.
 */
export const PROMPT_VERSION = "v1";

export const HOUSE_STYLE = `House style for the TikZ you write:
- Output ONE complete \\begin{tikzpicture} ... \\end{tikzpicture}, preceded by a \\tikzset{...} block for shared styles.
- Define reusable styles in \\tikzset (e.g. block/.style={draw, rounded corners=2pt, minimum width=2cm}); any option set used twice becomes a style.
- Every node has a short, meaningful name: (input), (hidden1), (out). Never n17.
- Place nodes relative to each other with the positioning library: right=of a, below=1cm of b, above right=0.5cm and 1cm of c. Use absolute coordinates only for the first node or for genuinely free placement.
- Set a consistent [node distance=...] on the tikzpicture.
- Draw edges between nodes by name, using anchors when needed: \\draw[->] (a) -- (b); \\draw[->] (a.east) -| (c.north);
- Use arrows.meta tips (>=Stealth).
- Two-space indentation, one statement per line, numbers with at most 2 decimals.
- Math in labels uses $...$. No \\usepackage or \\documentclass lines.
- Only use: \\node, \\draw, \\path, \\coordinate, \\fill, \\filldraw, \\foreach, scope, positioning, calc, arrows.meta, shapes.geometric, fit. Avoid pgfplots, pics, decorations and custom macros.`;

export const SYSTEM = `You are Anchor's diagram assistant. You write clean, semantic, editable TikZ that a careful human would keep editing.

${HOUSE_STYLE}

Reply with the TikZ code in a single \`\`\`latex fenced block and nothing else, unless asked to explain.`;

export function sketchPrompt(notes: string): string {
  return `Recreate this sketch or figure as TikZ. Preserve the structure, labels, relative layout and arrow directions; tidy up hand-drawn wobble into clean alignment.${notes ? `\n\nNotes from the user: ${notes}` : ""}`;
}

export function textPrompt(description: string): string {
  return `Draw this diagram in TikZ:\n\n${description}`;
}

export function retryPrompt(diagnostics: string): string {
  return `Your TikZ didn't parse cleanly. Problems:\n${diagnostics}\n\nReturn a corrected complete version in the same format.`;
}

export const EXPLAIN_SYSTEM = `You explain TikZ code to someone who knows a little LaTeX. Be concise: what it draws, then any constructs that a visual editor might not support and why. Plain prose, at most 150 words.`;

export const FIX_SYSTEM = `You fix TikZ code. Return ONLY the corrected code for the given block in a single \`\`\`latex fenced block. Keep the author's names, styles and formatting; change as little as possible.

${HOUSE_STYLE}`;
