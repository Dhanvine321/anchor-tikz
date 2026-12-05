#!/usr/bin/env node
/**
 * Bundles src/templates/<id>/{template.tikz,meta.json} into src/templates/generated.ts
 * so the client can load templates without fetching. Run after adding/editing a template:
 *
 *   node scripts/build-templates.mjs
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const dir = resolve(import.meta.dirname, "..", "src", "templates");
const entries = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "template.tikz")))
  .map((d) => d.name)
  .sort();

const records = {};
for (const id of entries) {
  const meta = JSON.parse(readFileSync(join(dir, id, "meta.json"), "utf8"));
  if (meta.id !== id) throw new Error(`meta.json id "${meta.id}" does not match folder "${id}"`);
  const source = readFileSync(join(dir, id, "template.tikz"), "utf8").replace(/\r\n/g, "\n");
  records[id] = { meta, source };
}

const body = `// GENERATED FILE — do not edit by hand.
// Source: src/templates/<id>/template.tikz + meta.json. Regenerate with: node scripts/build-templates.mjs
import type { TemplateRecord } from "./types";

export const TEMPLATES: Record<string, TemplateRecord> = ${JSON.stringify(records, null, 2)};
`;
writeFileSync(join(dir, "generated.ts"), body);
console.log(`wrote ${entries.length} templates to src/templates/generated.ts`);
