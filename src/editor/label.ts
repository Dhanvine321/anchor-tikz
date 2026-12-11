/**
 * TikZ node text → KaTeX HTML. Text outside `$…$` / `\(…\)` / `\[…\]` is wrapped in `\text{}`,
 * math is passed through; `\\` splits lines. KaTeX runs with trust:false and
 * never emits raw HTML from user input (SPEC §8 security).
 */
import katex from "katex";

const htmlCache = new Map<string, string>();

export interface LabelStyle {
  bold: boolean;
  italic: boolean;
  family: string;
}

function lineToTex(line: string, st: LabelStyle): string {
  const parts: string[] = [];
  let i = 0;
  let buf = "";
  const flushText = () => {
    if (!buf) return;
    let t = buf.replace(/~/g, "\\ ");
    if (st.family === "sans") t = `\\textsf{${t}}`;
    else if (st.family === "mono") t = `\\texttt{${t}}`;
    if (st.bold) t = `\\textbf{${t}}`;
    if (st.italic) t = `\\textit{${t}}`;
    parts.push(`\\text{${t}}`);
    buf = "";
  };
  while (i < line.length) {
    const c = line[i];
    if (c === "\\" && line[i + 1] === "$") {
      buf += "\\$";
      i += 2;
      continue;
    }
    // Math: $…$, \(…\) or \[…\] (the last is drawn in display style).
    const open = c === "$" ? "$" : c === "\\" && (line[i + 1] === "(" || line[i + 1] === "[") ? line.slice(i, i + 2) : "";
    if (open) {
      flushText();
      const close = open === "$" ? "$" : open === "\\(" ? "\\)" : "\\]";
      const from = i + open.length;
      const end = line.indexOf(close, from);
      let math = end < 0 ? line.slice(from) : line.slice(from, end);
      if (open === "\\[") math = `\\displaystyle ${math}`;
      parts.push(st.bold ? `\\boldsymbol{${math}}` : `{${math}}`);
      i = end < 0 ? line.length : end + close.length;
      continue;
    }
    buf += c;
    i++;
  }
  flushText();
  return parts.join("");
}

/**
 * Splits on top-level `\\` (not inside braces or math: `$…$`, `\(…\)`, `\[…\]`). Inside math, `\\` is a row break
 * of an environment such as `cases` or `aligned`, which KaTeX handles itself.
 */
export function splitLines(text: string): string[] {
  const lines: string[] = [];
  let depth = 0;
  let math = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === "$") math = !math;
    else if (c === "\\" && (text[i + 1] === "(" || text[i + 1] === "[")) {
      math = true;
      i++;
    } else if (c === "\\" && (text[i + 1] === ")" || text[i + 1] === "]")) {
      math = false;
      i++;
    } else if (c === "\\" && text[i + 1] === "\\" && depth === 0 && !math) {
      lines.push(text.slice(start, i));
      i++;
      start = i + 1;
    } else if (c === "\\") i++;
  }
  lines.push(text.slice(start));
  return lines;
}

export function labelHtml(text: string, st: LabelStyle, align: "left" | "center" | "right" = "center"): string {
  const key = `${text}|${st.bold}|${st.italic}|${st.family}|${align}`;
  const hit = htmlCache.get(key);
  if (hit !== undefined) return hit;
  const lines = splitLines(text.trim()).map((l) => l.trim());
  const rendered = lines.map((l) => {
    if (!l) return "&nbsp;";
    try {
      return katex.renderToString(lineToTex(l, st), { throwOnError: false, trust: false, strict: "ignore", output: "html" });
    } catch {
      return escapeHtml(l);
    }
  });
  const html =
    lines.length === 1
      ? `<span class="al-line">${rendered[0]}</span>`
      : `<span class="al-block" style="text-align:${align}">${rendered.map((r) => `<span class="al-line">${r}</span>`).join("")}</span>`;
  if (htmlCache.size > 5000) htmlCache.clear();
  htmlCache.set(key, html);
  return html;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
