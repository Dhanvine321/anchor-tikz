export type TemplateCategory = "Neural networks" | "General" | "Maths" | "Physics";

export interface TemplateMeta {
  id: string;
  title: string;
  category: TemplateCategory;
  description: string;
  tags: string[];
  /** Caveats, e.g. shapes the canvas approximates. */
  notes?: string;
}

export interface TemplateRecord {
  meta: TemplateMeta;
  source: string;
}
