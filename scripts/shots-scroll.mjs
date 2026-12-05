import { chromium } from "@playwright/test";
const browser = await chromium.launch();
const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await p.goto("http://localhost:3100/", { waitUntil: "networkidle" });
for (let y = 0; y < 7000; y += 400) { await p.evaluate((y) => window.scrollTo(0, y), y); await p.waitForTimeout(120); }
await p.waitForTimeout(1500);
await p.screenshot({ path: ".shots/landing-scrolled.png", fullPage: true });
await browser.close();
