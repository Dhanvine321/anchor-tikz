import { expect, test } from "@playwright/test";
import { clickCanvasEmpty, code, drag, nodeBox, openStarter, openTab, openWith, selectIds } from "./helpers";

test.describe("canvas", () => {
  test("loads the starter diagram, fully understood", async ({ page }) => {
    await openStarter(page);
    await expect(page.getByLabel("Status")).toContainText("Fully understood");
    expect(await code(page)).toContain(String.raw`\node[block, right=of input] (hidden)`);
    await expect(page.locator('[data-id="input"]')).toHaveCount(1);
  });

  test("dragging a relative node changes only the distance; undo restores", async ({ page }) => {
    await openStarter(page);
    const before = await code(page);
    const b = await nodeBox(page, "hidden");
    await drag(page, { x: b.cx, y: b.cy }, { x: b.cx + 50, y: b.cy });
    const after = await code(page);
    const m = /right=([\d.]+)cm of input/.exec(after);
    expect(m, after).not.toBeNull();
    // Everything else is byte-identical.
    expect(after.replace(`right=${m![1]}cm of input`, "right=of input")).toBe(before);
    await page.keyboard.press("Control+z");
    await expect.poll(() => code(page)).toBe(before);
  });

  test("crossing a quadrant changes direction", async ({ page }) => {
    await openStarter(page);
    const b = await nodeBox(page, "hidden");
    await drag(page, { x: b.cx, y: b.cy }, { x: b.cx + 30, y: b.cy - 140 });
    expect(await code(page)).toMatch(/above right=[\d.]+cm and [\d.]+cm of input/);
  });

  test("Alt-drag writes 2-decimal values (no snapping)", async ({ page }) => {
    await openStarter(page);
    const b = await nodeBox(page, "hidden");
    await drag(page, { x: b.cx, y: b.cy }, { x: b.cx + 37, y: b.cy }, { alt: true });
    const m = /right=([\d.]+)cm of input/.exec(await code(page));
    expect(m).not.toBeNull();
    expect(m![1]).toMatch(/^\d+\.\d{2}$|^\d+\.\d$|^\d+$/);
    // Unsnapped: not a multiple of 0.1 in general.
    expect(Number(m![1]) * 100 % 10).not.toBe(0);
  });

  test("circle tool: a wide drag creates an ellipse", async ({ page }) => {
    await openWith(page, String.raw`\begin{tikzpicture}
\end{tikzpicture}
`);
    const svg = (await page.getByRole("application", { name: "Diagram canvas" }).boundingBox())!;
    await page.keyboard.press("c");
    const x = svg.x + svg.width / 2;
    const y = svg.y + svg.height / 2;
    await drag(page, { x: x - 90, y: y - 30 }, { x: x + 90, y: y + 30 });
    await page.keyboard.press("Escape");
    expect(await code(page)).toMatch(/\\node\[draw, ellipse, minimum width=[\d.]+cm, minimum height=[\d.]+cm\]/);
  });

  test("corner handle resizes width and height independently", async ({ page }) => {
    await openWith(page, String.raw`\begin{tikzpicture}
\node[draw, ellipse, minimum size=1cm] (e) at (0,0) {};
\end{tikzpicture}
`);
    const b = await nodeBox(page, "e");
    await page.mouse.click(b.cx, b.cy);
    const h = (await page.locator('[data-handle="resize"]').nth(3).boundingBox())!;
    await drag(page, { x: h.x + h.width / 2, y: h.y + h.height / 2 }, { x: h.x + 120, y: h.y + h.height / 2 });
    const m = /minimum width=([\d.]+)cm, minimum height=([\d.]+)cm/.exec(await code(page));
    expect(m, await code(page)).not.toBeNull();
    expect(Number(m![1])).toBeGreaterThan(Number(m![2]) + 0.5);
    await page.keyboard.press("Control+z");
    await expect.poll(() => code(page)).toContain("minimum size=1cm");
  });

  const VECTOR = String.raw`\begin{tikzpicture}
\node[draw] (m) at (0,0) {$m$};
\draw[->] (m.north) -- ++(0,1.2) node[above] {$\vec{N}$};
\end{tikzpicture}
`;

  test("dragging a vector's label moves only the label", async ({ page }) => {
    await openWith(page, VECTOR);
    const label = (await page.locator("[data-id]").filter({ hasText: "N" }).last().boundingBox())!;
    const from = { x: label.x + label.width / 2, y: label.y + label.height / 2 };
    await drag(page, from, { x: from.x + 40, y: from.y + label.height / 2 + 4 });
    const src = await code(page);
    expect(src).toContain(String.raw`(m.north) -- ++(0,1.2) node[`);
    expect(src).toMatch(/node\[(right|above right)(=[\d.]+mm)?\] \{\$\\vec\{N\}\$\}/);
  });

  test("vector tip snaps its offset, so it can be exactly horizontal", async ({ page }) => {
    await openWith(page, VECTOR);
    const m = await nodeBox(page, "m");
    const label = (await page.locator("[data-id]").filter({ hasText: "N" }).last().boundingBox())!;
    // Click the shaft to select the arrow, then drag its tip handle.
    await page.mouse.click(m.cx, (m.y + label.y + label.height) / 2);
    const h = (await page.locator('[data-handle="vertex"]').last().boundingBox())!;
    const from = { x: h.x + h.width / 2, y: h.y + h.height / 2 };
    await drag(page, from, { x: from.x + 90, y: m.y + 3 });
    expect(await code(page)).toMatch(/\(m\.north\) -- \+\+\([\d.]+,0\)/);
  });

  test("edge tool connects two nodes", async ({ page }) => {
    await openStarter(page);
    await page.keyboard.press("e");
    const a = await nodeBox(page, "input");
    const c = await nodeBox(page, "output");
    await drag(page, { x: a.cx, y: a.cy }, { x: c.cx, y: c.cy }, { steps: 20 });
    expect(await code(page)).toContain(String.raw`\draw[->] (input) -- (output);`);
  });

  test("dragging an edge endpoint onto another node reconnects it", async ({ page }) => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw] (b) at (4,0) {B};
  \node[draw] (c) at (4,-3) {C};
  \draw[->] (a) -- (b);
\end{tikzpicture}
`;
    await openWith(page, src);
    // select the edge by clicking its middle
    const a = await nodeBox(page, "a");
    const b = await nodeBox(page, "b");
    await page.mouse.click((a.cx + b.cx) / 2, a.cy);
    const handle = page.locator('[data-handle="to"]').first();
    await expect(handle).toBeVisible();
    const h = (await handle.boundingBox())!;
    const c = await nodeBox(page, "c");
    await drag(page, { x: h.x + h.width / 2, y: h.y + h.height / 2 }, { x: c.cx + 3, y: c.cy + 3 }, { steps: 15 });
    expect(await code(page)).toMatch(/\\draw\[->\] \(a\) -- \(c(\.[a-z ]+)?\);/);
  });

  test("box select + align middle writes positioning", async ({ page }) => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw] (b) at (3,0.4) {B};
\end{tikzpicture}
`;
    await openWith(page, src);
    const a = await nodeBox(page, "a");
    const b = await nodeBox(page, "b");
    await drag(page, { x: a.x - 30, y: Math.min(a.y, b.y) - 30 }, { x: b.x + b.width + 30, y: Math.max(a.y + a.height, b.y + b.height) + 30 });
    await openTab(page, "Properties");
    await expect(page.getByText("2 selected")).toBeVisible();
    await page.getByRole("button", { name: "Align middles (row)" }).click();
    expect(await code(page)).toMatch(/\\node\[draw, right=[\d.]+cm of a\] \(b\) \{B\};/);
  });

  test("distribute horizontally evens out gaps", async ({ page }) => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw] (b) at (1,0) {B};
  \node[draw] (c) at (6,0) {C};
\end{tikzpicture}
`;
    await openWith(page, src);
    await selectIds(page, ["a", "b", "c"]);
    await openTab(page, "Properties");
    await page.getByRole("button", { name: "Distribute horizontally" }).click();
    expect(await code(page)).toContain(String.raw`\node[draw] (b) at (3,0) {B};`);
  });

  test("arrange in circle creates a ring coordinate", async ({ page }) => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw] (b) at (2,0) {B};
  \node[draw] (c) at (1,2) {C};
\end{tikzpicture}
`;
    await openWith(page, src);
    await selectIds(page, ["a", "b", "c"]);
    await openTab(page, "Properties");
    await page.getByRole("button", { name: "Arrange in circle" }).click();
    const out = await code(page);
    expect(out).toContain(String.raw`\coordinate (ring)`);
    expect(out).toMatch(/at \(\$\(ring\)\+\([-\d.]+:[\d.]+\)\$\)/);
  });

  test("repeat as array adds a row of copies", async ({ page }) => {
    await openWith(page, "\\begin{tikzpicture}\n  \\node[draw] (x) at (0,0) {X};\n\\end{tikzpicture}\n");
    await selectIds(page, ["x"]);
    await page.getByRole("tab", { name: "Properties" }).click();
    await page.getByLabel("Copies").fill("2");
    await page.getByRole("button", { name: "→ row" }).click();
    const out = await code(page);
    expect(out).toContain(String.raw`\node[draw, right=0.5cm of x] (x2) {X};`);
    expect(out).toContain(String.raw`\node[draw, right=0.5cm of x2] (x3) {X};`);
  });

  test("group creates a scope", async ({ page }) => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw] (b) at (2,0) {B};
\end{tikzpicture}
`;
    await openWith(page, src);
    await selectIds(page, ["a", "b"]);
    await page.keyboard.press("Control+g");
    const out = await code(page);
    expect(out).toContain(String.raw`\begin{scope}`);
    expect(out).toContain(String.raw`\end{scope}`);
  });

  test("z-order refuses to break references", async ({ page }) => {
    await openStarter(page);
    await selectIds(page, ["input"]);
    await page.keyboard.press("]");
    await expect(page.getByRole("status")).toContainText("Can't bring to front");
  });

  test("pasting TikZ renames clashing nodes", async ({ page }) => {
    await openStarter(page);
    await clickCanvasEmpty(page);
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "\\node[draw] (input) at (0,-3) {Pasted};");
      // Real paste events target the focused element (here: body), not window.
      (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => code(page)).toContain(String.raw`\node[draw] (input2) at (0,-3) {Pasted};`);
  });

  test("nudge with arrow keys (Shift = 10×)", async ({ page }) => {
    await openWith(page, "\\begin{tikzpicture}\n  \\node[draw] (a) at (0,0) {A};\n\\end{tikzpicture}\n");
    await selectIds(page, ["a"]);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => code(page)).toContain("(a) at (0.1,0)");
    await page.keyboard.press("Shift+ArrowUp");
    await expect.poll(() => code(page)).toContain("(a) at (0.1,1)");
  });

  test("delete removes a node and its edges", async ({ page }) => {
    await openStarter(page);
    await selectIds(page, ["hidden"]);
    await page.keyboard.press("Delete");
    const out = await code(page);
    expect(out).not.toContain("(hidden)");
    expect(out).not.toContain("sigma");
    await expect(page.locator('[data-id="hidden"]')).toHaveCount(0);
  });

  test("double-click edits a label", async ({ page }) => {
    await openStarter(page);
    const b = await nodeBox(page, "output");
    await page.mouse.dblclick(b.cx, b.cy);
    const input = page.getByLabel("Node label (LaTeX)");
    await expect(input).toBeVisible();
    await input.fill("Result $y$");
    await input.press("Enter");
    // commit is async (it lazy-imports the op)
    await expect.poll(() => code(page)).toContain(String.raw`(output) {Result $y$};`);
  });

  test("two-way highlighting between canvas and code", async ({ page }) => {
    await openStarter(page);
    await selectIds(page, ["output"]);
    await expect(page.locator(".cm-anchor-sel")).toHaveCount(1);
    await expect(page.locator(".cm-anchor-sel")).toContainText("(output)");
    await clickCanvasEmpty(page);
    await expect(page.locator(".cm-anchor-sel")).toHaveCount(0);
    // click in the code on the input node's line
    await page.locator(".cm-line", { hasText: "(input) {Input" }).click();
    await expect(page.locator(".cm-anchor-sel")).toContainText("(input)");
    // canvas selection outline (accent rect) is drawn
    await expect(page.locator('rect[stroke="var(--accent)"]').first()).toBeVisible();
  });

  test("code edits update the canvas", async ({ page }) => {
    await openStarter(page);
    const line = page.locator(".cm-line", { hasText: String.raw`\draw[->] (hidden) -- (output);` });
    await line.click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(String.raw`\node[draw, below=of hidden] (extra) {Extra};`);
    await expect(page.locator('[data-id="extra"]')).toHaveCount(1);
  });

  test("status bar reports raw code blocks", async ({ page }) => {
    await openWith(page, "\\begin{tikzpicture}\n  \\draw plot (\\x,\\x);\n  \\node (a) {A};\n\\end{tikzpicture}\n");
    await expect(page.getByLabel("Status")).toContainText("1 block kept as raw code");
  });
});
