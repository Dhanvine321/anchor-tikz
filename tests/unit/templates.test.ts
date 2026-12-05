import { describe, expect, it } from "vitest";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { FEATURED_TEMPLATES } from "@/lib/site";
import { getTemplate, listTemplates } from "@/templates";

const templates = listTemplates();

describe("templates", () => {
  it("includes every template linked from the landing page", () => {
    for (const t of FEATURED_TEMPLATES) expect(getTemplate(t.id), t.id).toBeDefined();
  });

  it.each(templates.map((t) => [t.id]))("%s parses cleanly and renders", (id) => {
    const t = getTemplate(id)!;
    const doc = buildDoc(t.source, approxMeasurer);
    const errors = doc.diagram.diagnostics.filter((d) => d.severity === "error");
    expect(errors, JSON.stringify(errors)).toEqual([]);
    // Warnings (e.g. unknown names) would mean a broken reference in the template.
    const warnings = doc.diagram.diagnostics.filter((d) => d.severity === "warning");
    expect(warnings, JSON.stringify(warnings)).toEqual([]);
    expect(doc.scene.nodes.size).toBeGreaterThan(0);
    const opaque = doc.diagram.items.filter((i) => i.type === "opaque");
    // Templates are meant to be editable on the canvas: no raw blocks.
    expect(opaque.map((o) => (o.type === "opaque" ? o.reason : ""))).toEqual([]);
  });

  it.each(templates.map((t) => [t.id]))("%s has metadata matching its folder", (id) => {
    const t = getTemplate(id)!;
    expect(t.meta.id).toBe(id);
    expect(t.meta.title.length).toBeGreaterThan(0);
    expect(["Neural networks", "General", "Maths", "Physics"]).toContain(t.meta.category);
  });
});
