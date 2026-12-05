// Dev helper: screenshots + console errors for the landing page and editor.
import { chromium } from "@playwright/test";
const base = process.argv[2] ?? "http://localhost:3000";
const out = process.argv[3] ?? ".shots";
const browser = await chromium.launch();
const errors = [];
async function page(w, h, scheme = "light") {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on("console", (m) => m.type() === "error" && errors.push(`[${w} ${scheme}] ${m.text()}`));
  p.on("pageerror", (e) => errors.push(`[${w} ${scheme}] PAGEERROR ${e.message}`));
  return p;
}
const p1 = await page(1440, 900);
await p1.goto(base + "/", { waitUntil: "networkidle" });
await p1.screenshot({ path: `${out}/landing-1440.png`, fullPage: true });
const p2 = await page(375, 800, "dark");
await p2.goto(base + "/", { waitUntil: "networkidle" });
await p2.screenshot({ path: `${out}/landing-375-dark.png`, fullPage: true });
const sw = await p2.evaluate(() => document.documentElement.scrollWidth);
console.log("375 scrollWidth", sw);
const e = await page(1440, 900);
await e.goto(base + "/editor", { waitUntil: "networkidle" });
await e.waitForTimeout(1200);
await e.screenshot({ path: `${out}/editor.png` });
// drag the "hidden" node right
const box = await e.locator('[data-id="hidden"]').first().boundingBox();
if (box) {
  await e.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await e.mouse.down();
  for (let i = 1; i <= 10; i++) await e.mouse.move(box.x + box.width / 2 + i * 4, box.y + box.height / 2, { steps: 1 });
  await e.screenshot({ path: `${out}/editor-drag.png` });
  await e.mouse.up();
}
const code = await e.locator(".cm-content").innerText();
console.log("CODE AFTER DRAG:\n" + code);
console.log("ERRORS:\n" + errors.join("\n"));
await browser.close();
