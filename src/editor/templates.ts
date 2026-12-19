import { getTemplate } from "@/templates";

/** An empty picture: what "New", Clear and the Blank card start from. */
export const BLANK = "\\begin{tikzpicture}[node distance=1.5cm, >=Stealth]\n\\end{tikzpicture}\n";

export function loadTemplate(id: string): { title: string; source: string } | null {
  const t = getTemplate(id);
  return t ? { title: t.meta.title, source: t.source } : null;
}
