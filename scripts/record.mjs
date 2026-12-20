// Record the Whale Sonar demo video (real gameplay + captions) via Playwright.
// Output: /tmp/ws-video/*.webm  (convert to MP4 with ffmpeg afterwards)
import fs from "node:fs";
import { chromium } from "/home/hatch/workspace/makefun/tools/node_modules/playwright-core/index.mjs";

const base = process.argv[2] || "file://" + process.env.HOME + "/workspace/whale-sonar/index.html";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
fs.mkdirSync("/tmp/ws-video", { recursive: true });
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox", "--no-proxy-server"] });
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: "/tmp/ws-video", size: { width: 1280, height: 720 } },
});
const page = await ctx.newPage();
await page.route(/api\.exchange\.coinbase\.com/, async r => {
  const url = r.request().url();
  const body = await (await fetch(url)).text();
  r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body });
});
await page.route(/fonts\.googleapis\.com/, r => r.fulfill({ contentType: "text/css", body: "" }));
await page.route(/fonts\.gstatic\.com/, r => r.abort());
const t0 = Date.now();
const stamp = label => console.log(((Date.now() - t0) / 1000).toFixed(1) + "s", label);
await page.goto(base, { waitUntil: "domcontentloaded" });
await page.evaluate(() => { document.body.style.zoom = "0.82"; });
await page.evaluate(() => {
  const d = document.createElement("div");
  d.id = "caption";
  d.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:26px;z-index:9999;" +
    "background:rgba(3,18,28,.88);color:#eafff7;font:600 27px 'Space Grotesk',system-ui,sans-serif;" +
    "padding:12px 26px;border-radius:999px;border:1.5px solid #38f2c8;white-space:nowrap;box-shadow:0 10px 34px rgba(0,0,0,.5)";
  document.body.appendChild(d);
});
const cap = async (text, wait = 2600) => {
  await page.evaluate(t => document.getElementById("caption").textContent = t, text);
  stamp("caption: " + text);
  await page.waitForTimeout(wait);
};
await page.waitForTimeout(1800);
await cap("🐋 Whale Sonar — a hidden whale is about to move SOL", 2800);
await cap("Live SOL price. The whale order is hash-committed.", 2400);
await cap("Timer starts on the first ping. Scan the grid…", 1800);
for (const i of [7, 12, 8, 13]) {
  const cell = page.locator(".cell").nth(i);
  if (await cell.isEnabled()) { await cell.click(); stamp("ping " + i); }
  await page.waitForTimeout(1500);
}
const pressure = await page.textContent("#pressureText");
stamp("pressure: " + pressure);
await cap("Read the buy / sell pressure: " + pressure.split("—")[0].trim(), 3200);
const pickLong = /buy/.test(pressure.split("—")[1] || "") || pressure.includes("buy pressure");
await page.click('.conv-btn[data-conv="2"]');
await cap(pickLong ? "Pressure says BUY — calling LONG ▲" : "Pressure says SELL — calling SHORT ▼", 1800);
await page.click(pickLong ? "#longBtn" : "#shortBtn");
stamp("pick");
await cap("Whale striking — live SOL × 15 paper leverage vs simulated impact", 9800);
const reveal = (await page.textContent("#reveal")).replace(/\s+/g, " ").slice(0, 110);
stamp("reveal: " + reveal);
await cap(reveal.split(".")[0] + ".", 3800);
await cap("Commitment verified — the whale never moved.", 2400);
await page.click("#nextBtn");
await page.waitForTimeout(900);
await cap("Round 2 — levels ramp: fewer pings, bigger whales", 2600);
for (const i of [2, 7, 17]) {
  const cell = page.locator(".cell").nth(i);
  if (await cell.isEnabled()) { await cell.click(); stamp("ping2 " + i); }
  await page.waitForTimeout(1300);
}
const p2 = await page.textContent("#pressureText");
const long2 = (p2.split("—")[1] || "").includes("buy");
await cap(long2 ? "Echoes point BUY — LONG ▲" : "Echoes point SELL — SHORT ▼", 1600);
await page.click(long2 ? "#longBtn" : "#shortBtn");
await cap("9-second strike — the real market can overturn a small whale", 9800);
const reveal2 = (await page.textContent("#reveal")).replace(/\s+/g, " ").slice(0, 110);
stamp("reveal2: " + reveal2);
await cap(reveal2.split(".")[0] + ".", 3400);
await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }));
await page.waitForTimeout(1400);
await cap("Collect whale cards — Common to Mythic 🃏", 3000);
await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
await page.waitForTimeout(1300);
const proof = JSON.parse(fs.readFileSync(new URL("../proof.json", import.meta.url), "utf8"));
await cap(`⚡ MagicBlock ER session on devnet — ${Object.keys(proof.txs).length} proof txs in panel`, 3400);
await cap("Play free, no wallet: lembang78.github.io/whale-sonar", 3600);
stamp("done");
await ctx.close();
await browser.close();
console.log(fs.readdirSync("/tmp/ws-video"));
