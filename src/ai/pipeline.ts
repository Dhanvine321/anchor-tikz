/**
 * AI pipeline: prompt → model → extract the tikzpicture → it must PARSE with
 * Anchor's parser (no error diagnostics) → if not, retry once with the
 * diagnostics → "Make it clean" → load into the editor. If the retry still
 * fails we return the best attempt with a warning rather than hiding it.
 */
import { applyEdits, buildDoc } from "@/core/document";
import { cleanEdits } from "@/core/codegen/clean";
import type { TextMeasurer } from "@/core/layout/scene";
import { EXPLAIN_SYSTEM, FIX_SYSTEM, retryPrompt, SYSTEM } from "./prompts/v1";
import type { AiImage, AiProvider } from "./provider";

export interface GenerateResult {
  source: string;
  warning?: string;
  attempts: number;
}

/** Pulls TikZ out of a reply (fenced block, else the raw tikzpicture). */
export function extractTikz(reply: string): string {
  const fence = /```(?:latex|tex|tikz)?\s*\n([\s\S]*?)```/.exec(reply);
  let code = fence ? fence[1] : reply;
  const pic = /\\begin\{tikzpicture\}[\s\S]*\\end\{tikzpicture\}/.exec(code);
  if (pic) {
    // keep a preceding \tikzset block if present
    const before = code.slice(0, pic.index);
    const set = /\\tikzset\s*\{[\s\S]*\}\s*$/.exec(before);
    code = (set ? set[0].trimStart() + "\n" : "") + pic[0];
  }
  return code.replace(/\\documentclass[\s\S]*?\\begin\{document\}/, "").replace(/\\end\{document\}/, "").trim() + "\n";
}

function problems(source: string, measurer: TextMeasurer): string[] {
  const doc = buildDoc(source, measurer);
  const errs = doc.diagram.diagnostics.filter((d) => d.severity === "error").map((d) => `- ${d.message} (near: ${source.slice(d.from, d.from + 40).replace(/\n/g, " ")})`);
  if (!doc.diagram.items.some((i) => i.type === "node" || i.type === "path" || i.type === "edge")) errs.push("- No drawable nodes or paths were found.");
  return errs;
}

export async function generateDiagram(provider: AiProvider, userText: string, images: AiImage[], measurer: TextMeasurer, signal?: AbortSignal): Promise<GenerateResult> {
  const messages: { role: "user" | "assistant"; text: string; images?: AiImage[] }[] = [{ role: "user", text: userText, images }];
  let best = "";
  let bestErrs: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const reply = await provider.generate({ system: SYSTEM, messages, signal });
    const code = extractTikz(reply);
    const errs = problems(code, measurer);
    if (!best || errs.length < bestErrs.length) {
      best = code;
      bestErrs = errs;
    }
    if (!errs.length) return { source: cleanup(code, measurer), attempts: attempt };
    messages.push({ role: "assistant", text: reply }, { role: "user", text: retryPrompt(errs.join("\n")) });
  }
  return { source: best, attempts: 2, warning: `The generated code still has ${bestErrs.length} problem(s); showing the best attempt. Check the Code tab.` };
}

/** Runs Make it clean; if cleaning would break anything, keep the original. */
function cleanup(source: string, measurer: TextMeasurer): string {
  try {
    const doc = buildDoc(source, measurer);
    const out = applyEdits(source, cleanEdits(doc));
    return problems(out, measurer).length ? source : out;
  } catch {
    return source;
  }
}

export async function explainCode(provider: AiProvider, code: string, signal?: AbortSignal): Promise<string> {
  return provider.generate({ system: EXPLAIN_SYSTEM, messages: [{ role: "user", text: `Explain this TikZ:\n\n${code}` }], signal });
}

export async function suggestFix(provider: AiProvider, code: string, context: string, signal?: AbortSignal): Promise<string> {
  const reply = await provider.generate({
    system: FIX_SYSTEM,
    messages: [{ role: "user", text: `Problem: ${context}\n\nCode block:\n${code}` }],
    signal,
  });
  const fence = /```(?:latex|tex|tikz)?\s*\n([\s\S]*?)```/.exec(reply);
  return (fence ? fence[1] : reply).trim();
}
