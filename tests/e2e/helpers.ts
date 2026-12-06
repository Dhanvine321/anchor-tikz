import { expect, type Page } from "@playwright/test";
import { compressToEncodedURIComponent } from "lz-string";

/** Opens the editor with a given source via a share link (fresh project). */
export async function openWith(page: Page, source: string, name = "test") {
  const payload = compressToEncodedURIComponent(JSON.stringify({ v: 1, n: name, s: source }));
  await page.goto(`/editor#d=${payload}`);
  await waitReady(page);
}

export async function openStarter(page: Page) {
  await page.goto("/editor");
  await waitReady(page);
}

export async function waitReady(page: Page) {
  await expect(page.locator(".cm-content")).toBeVisible();
  await expect(page.getByRole("application", { name: "Diagram canvas" })).toBeVisible();
  // let fonts/fitView settle
  await page.waitForTimeout(400);
}

/** Exact source text from CodeMirror (joins rendered lines). */
export async function code(page: Page): Promise<string> {
  return page.locator(".cm-content .cm-line").evaluateAll((els) => els.map((e) => e.textContent ?? "").join("\n"));
}

export async function nodeBox(page: Page, id: string) {
  const b = await page.locator(`[data-id="${id}"]`).first().boundingBox();
  if (!b) throw new Error(`node ${id} not on canvas`);
  return { ...b, cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
}

/** Pointer drag in small steps (the canvas recomputes per move). */
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, opts: { steps?: number; alt?: boolean } = {}) {
  const steps = opts.steps ?? 12;
  if (opts.alt) await page.keyboard.down("Alt");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
  }
  await page.mouse.up();
  if (opts.alt) await page.keyboard.up("Alt");
}

export async function clickCanvasEmpty(page: Page) {
  const svg = await page.getByRole("application", { name: "Diagram canvas" }).boundingBox();
  await page.mouse.click(svg!.x + svg!.width - 40, svg!.y + svg!.height - 80);
}

export async function selectIds(page: Page, ids: string[]) {
  for (let i = 0; i < ids.length; i++) {
    const b = await nodeBox(page, ids[i]);
    if (i > 0) await page.keyboard.down("Shift");
    await page.mouse.click(b.cx, b.cy);
    if (i > 0) await page.keyboard.up("Shift");
  }
}

export async function openTab(page: Page, name: "Code" | "Properties" | "Styles") {
  await page.getByRole("tab", { name }).click();
}

export const STARTER_SNIPPET = String.raw`\node[block, right=of input] (hidden)`;
