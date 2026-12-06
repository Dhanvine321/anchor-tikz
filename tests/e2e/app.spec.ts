import { expect, test } from "@playwright/test";
import { code, openStarter, openWith, waitReady } from "./helpers";

test.describe("app", () => {
  test("Make it clean turns absolute coordinates into positioning", async ({ page }) => {
    const src = String.raw`\begin{tikzpicture}
\node[draw, fill=blue!10] at (0,0) {Input};
\node[draw, fill=blue!10] at (3,0) {Hidden};
\node[draw, fill=blue!10] at (6,0) {Output};
\end{tikzpicture}
`;
    await openWith(page, src);
    await page.getByRole("button", { name: /Make it clean/ }).click();
    const out = await code(page);
    expect(out).toContain("block/.style={draw, fill=blue!10}");
    expect(out).toContain(String.raw`\node[block, right=of input] (hidden) {Hidden};`);
  });

  test("Clear asks first, empties the diagram, and undo brings it back", async ({ page }) => {
    await openStarter(page);
    const before = await code(page);
    page.once("dialog", (d) => d.dismiss());
    await page.getByRole("button", { name: "Clear diagram" }).click();
    expect(await code(page)).toBe(before);
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Clear diagram" }).click();
    await expect.poll(() => code(page)).not.toContain("\\node");
    await page.keyboard.press("Control+z");
    await expect.poll(() => code(page)).toBe(before);
  });

  test("templates dialog opens a template", async ({ page }) => {
    await openStarter(page);
    await page.getByRole("button", { name: "Templates" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: /^Flowchart/ }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Project name")).toHaveValue("Flowchart");
  });

  test("?template=mlp opens the MLP template", async ({ page }) => {
    await page.goto("/editor?template=mlp");
    await waitReady(page);
    await expect(page.getByLabel("Project name")).toHaveValue(/MLP/i);
    expect(await code(page)).toContain(String.raw`\foreach`);
  });

  test("share link round trip", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openStarter(page);
    const src = await code(page);
    await page.getByRole("button", { name: "Share" }).click();
    await expect(page.getByRole("status")).toContainText("Share link copied");
    const url = await page.evaluate(() => navigator.clipboard.readText());
    expect(url).toMatch(/\/editor#d=/);
    const p2 = await context.newPage();
    await p2.goto(url);
    await waitReady(p2);
    expect(await code(p2)).toBe(src);
  });

  test("export: copy tikzpicture snippet", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openStarter(page);
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("menuitem", { name: "Copy tikzpicture" }).click();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain(String.raw`\begin{tikzpicture}`);
    expect(text).toContain("block/.style");
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("menuitem", { name: "Copy with preamble" }).click();
    const withPre = await page.evaluate(() => navigator.clipboard.readText());
    expect(withPre).toContain(String.raw`\usetikzlibrary{arrows.meta, positioning}`);
  });

  test("import picks the second tikzpicture of a document", async ({ page }) => {
    await openStarter(page);
    await page.getByRole("button", { name: "Project menu" }).click();
    await page.getByRole("menuitem", { name: /Import/ }).click();
    const doc = String.raw`\documentclass{article}
\usepackage{tikz}
\begin{document}
\begin{tikzpicture}
  \node (first) {First};
\end{tikzpicture}
\begin{tikzpicture}
  \node (second) {Second};
\end{tikzpicture}
\end{document}
`;
    await page.getByLabel("TikZ to import").fill(doc);
    await page.getByLabel("Which tikzpicture").selectOption("1");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const out = await code(page);
    expect(out).toContain("(second) {Second}");
    expect(out).not.toContain("First");
  });

  test("settings stores a key; AI dialog then shows the generate UI", async ({ page }) => {
    await openStarter(page);
    await page.getByRole("button", { name: "AI", exact: true }).click();
    await expect(page.getByRole("button", { name: "Add an API key" })).toBeVisible();
    await page.getByRole("button", { name: "Add an API key" }).click();
    await page.getByLabel("Anthropic API key").fill("sk-ant-test-not-real");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Saved ✓" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "AI", exact: true }).click();
    await expect(page.getByLabel("Describe the diagram")).toBeVisible();
    await expect(page.getByRole("button", { name: "Generate" })).toBeDisabled();
  });

  test("reload restores the last diagram from IndexedDB", async ({ page }) => {
    await openWith(page, "\\begin{tikzpicture}\n  \\node[draw] (keepme) at (0,0) {Persisted};\n\\end{tikzpicture}\n", "persist test");
    // autosave is debounced (600ms)
    await page.waitForTimeout(1200);
    await page.goto("/editor");
    await waitReady(page);
    expect(await code(page)).toContain("(keepme) at (0,0) {Persisted}");
    await expect(page.getByLabel("Project name")).toHaveValue("persist test");
  });
});
