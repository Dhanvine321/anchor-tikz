/**
 * Template registry. Templates are plain TikZ files plus metadata so the
 * community can contribute them (see CONTRIBUTING.md); they are bundled into
 * generated.ts by scripts/build-templates.mjs.
 */
import { TEMPLATES } from "./generated";
import type { TemplateCategory, TemplateMeta, TemplateRecord } from "./types";

export type { TemplateCategory, TemplateMeta, TemplateRecord };

export const CATEGORIES: TemplateCategory[] = ["Neural networks", "General", "Maths", "Physics"];

export function listTemplates(): TemplateMeta[] {
  return Object.values(TEMPLATES)
    .map((t) => t.meta)
    .sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.title.localeCompare(b.title));
}

export function getTemplate(id: string): TemplateRecord | undefined {
  return TEMPLATES[id];
}

export function templatesByCategory(): Record<TemplateCategory, TemplateMeta[]> {
  const out = Object.fromEntries(CATEGORIES.map((c) => [c, [] as TemplateMeta[]])) as Record<TemplateCategory, TemplateMeta[]>;
  for (const m of listTemplates()) out[m.category].push(m);
  return out;
}
