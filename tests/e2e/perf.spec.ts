/**
 * Drag performance with 200 objects (SPEC §4.6: 60fps target).
 * Measures frame-to-frame times with requestAnimationFrame while the mouse
 * drags a node for ~60 moves. Prints median/p95 and the per-frame cost of the
 * engine phases (parse+lower, layout) measured in-page for diagnosis.
 */
import { expect, test } from "@playwright/test";
import { nodeBox, openWith } from "./helpers";

function bigDiagram(n: number): string {
  const lines = ["\\tikzset{box/.style={draw, rounded corners=2pt, fill=blue!8, minimum width=1.2cm}}", "\\begin{tikzpicture}[node distance=0.8cm, >=Stealth]"];
  const cols = 20;
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    if (i === 0) lines.push(`  \\node[box] (n0) {$x_{0}$};`);
    else if (c === 0) lines.push(`  \\node[box, below=of n${i - cols}] (n${i}) {$x_{${i}}$};`);
    else lines.push(`  \\node[box, right=of n${i - 1}] (n${i}) {$x_{${i}}$};`);
    void r;
  }
  // edges along rows
  for (let i = 1; i < n; i++) if (i % cols !== 0 && i % 3 === 0) lines.push(`  \\draw[->] (n${i - 1}) -- (n${i});`);
  lines.push("\\end{tikzpicture}", "");
  return lines.join("\n");
}

// Dev mode (React dev build + StrictMode) is much slower than production; point
// PERF_BASE_URL at a `next start` server to measure what users get.
if (process.env.PERF_BASE_URL) test.use({ baseURL: process.env.PERF_BASE_URL });
// Trace snapshots walk the DOM every action and would dominate the profile.
test.use({ trace: "off" });

interface ProfileNode {
  id: number;
  callFrame: { functionName: string; url: string };
  hitCount?: number;
}

test("drag stays smooth with 200 objects", async ({ page }) => {
  test.setTimeout(180_000);
  const cdp = await page.context().newCDPSession(page);
  const src = bigDiagram(200);
  await openWith(page, src, "perf");
  await expect(page.locator('[data-id="n199"]')).toHaveCount(1);
  // zoom out so the whole grid fits
  await page.keyboard.press("Control+0");
  await page.waitForTimeout(500);

  // A node in the middle of the grid, placed relatively (worst case: everything after it re-lays out).
  const b = await nodeBox(page, "n90");
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __run: boolean };
    w.__frames = [];
    w.__run = true;
    const tick = (t: number) => {
      w.__frames.push(t);
      if (w.__run) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  await page.mouse.move(b.cx, b.cy);
  await page.mouse.down();
  const N = 60;
  for (let i = 1; i <= N; i++) {
    await page.mouse.move(b.cx + i * 1.5, b.cy + Math.sin(i / 6) * 4);
    // one move per frame, as a real pointer would
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  }
  await page.mouse.up();
  const { profile } = (await cdp.send("Profiler.stop")) as { profile: { nodes: ProfileNode[]; samples: number[] } };
  // Self-time by function, to see which phase dominates (parse / layout / React).
  const hits = new Map<string, number>();
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  for (const s of profile.samples) {
    const n = byId.get(s);
    if (!n) continue;
    const key = `${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").pop()?.slice(0, 40) ?? ""}`;
    hits.set(key, (hits.get(key) ?? 0) + 1);
  }
  const total = profile.samples.length || 1;
  const top = [...hits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
  console.log("PROFILE top self-time:\n" + top.map(([k, v]) => `  ${((100 * v) / total).toFixed(1)}%  ${k}`).join("\n"));
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __run: boolean };
    w.__run = false;
    return w.__frames;
  });
  const dts = frames.slice(1).map((t, i) => t - frames[i]).filter((d) => d > 0);
  dts.sort((a, b) => a - b);
  const median = dts[Math.floor(dts.length / 2)];
  const p95 = dts[Math.floor(dts.length * 0.95)];
  console.log(`PERF 200 objects: frames=${dts.length} median=${median.toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${dts[dts.length - 1].toFixed(1)}ms`);
  // Target is 16.7ms (60fps). Production (`PERF_BASE_URL` → `next start`) measured
  // median 16.7 / p95 16.8–33.3ms; the dev server is ~3× slower (React dev build),
  // so it only gets a sanity bound.
  expect(p95).toBeLessThan(process.env.PERF_BASE_URL ? 34 : 120);
});
