import { getTemplate } from "@/templates";

export function loadTemplate(id: string): { title: string; source: string } | null {
  const t = getTemplate(id);
  return t ? { title: t.meta.title, source: t.source } : null;
}
