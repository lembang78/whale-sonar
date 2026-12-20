// Screenshot + console-error capture for Whale Sonar (desktop + mobile).
// Usage: node scripts/shot.mjs [baseUrl] [outPrefix]
import { chromium } from "/home/hatch/workspace/makefun/tools/node_modules/playwright-core/index.mjs";

const base = process.argv[2] || "http://localhost:8791/";
const prefix = process.argv[3] || "/tmp/ws";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox", "--no-proxy-server"] });
// VM Chromium cannot use the egress proxy; serve the page real Coinbase data
// fetched here in Node (same public API + payload the browser would get).
const ticker = await (await fetch("https://api.exchange.coinbase.com/products/SOL-USD/ticker")).text();
const candles = await (await fetch("https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=60")).text();
console.log("coinbase ticker:", ticker.slice(0, 120));

async function run(name, viewport, actions) {
  const page = await browser.newPage({ viewport });
  await page.route(/api\.exchange\.coinbase\.com/, route => {
    const url = route.request().url();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: url.includes("candles") ? candles : ticker });
  });
  await page.route(/fonts\.googleapis\.com/, route => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route(/fonts\.gstatic\.com/, route => route.abort());
  const errors = [];
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", e => errors.push(String(e)));
  await page.goto(base, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(e => errors.push("goto: " + e.message));
  await page.waitForTimeout(3500);
  if (actions) await actions(page);
  await page.screenshot({ path: `${prefix}-${name}.png`, fullPage: name.includes("full") });
  const price = await page.textContent("#solPrice").catch(() => "?");
  const feed = await page.textContent("#feedNote").catch(() => "?");
  console.log(`${name}: price=${price} feed="${feed}" consoleErrors=${JSON.stringify(errors)}`);
  await page.close();
  return errors;
}

let all = [];
all.push(...await run("desktop", { width: 1440, height: 900 }));
all.push(...await run("desktop-play", { width: 1440, height: 900 }, async page => {
  const cells = page.locator(".cell");
  await cells.nth(7).click(); await page.waitForTimeout(700);
  await cells.nth(12).click(); await page.waitForTimeout(700);
  await cells.nth(2).click(); await page.waitForTimeout(500);
}));
all.push(...await run("mobile", { width: 390, height: 844 }));
all.push(...await run("desktop-full", { width: 1440, height: 900 }));
await browser.close();
console.log("TOTAL console errors:", all.length);
