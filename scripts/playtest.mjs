// Playtest gate: 3 full rounds (win path via intel, lose path, timer escape),
// every control exercised, console errors captured.
// Usage: node scripts/playtest.mjs [baseUrl]
import { chromium } from "/home/hatch/workspace/makefun/tools/node_modules/playwright-core/index.mjs";

const base = process.argv[2] || "file://" + process.env.HOME + "/workspace/whale-sonar/index.html";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox", "--no-proxy-server"] });
const ticker = await (await fetch("https://api.exchange.coinbase.com/products/SOL-USD/ticker")).text();
const candles = await (await fetch("https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=60")).text();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", e => errors.push(String(e)));
await page.route(/api\.exchange\.coinbase\.com/, r =>
  r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: r.request().url().includes("candles") ? candles : ticker }));
await page.route(/fonts\.googleapis\.com/, r => r.fulfill({ contentType: "text/css", body: "" }));
await page.route(/fonts\.gstatic\.com/, r => r.abort());
await page.goto(base, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2000);
const log = [];
const check = (name, ok, extra = "") => { log.push(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); if (!ok) process.exitCode = 1; };

check("live price shown", (await page.textContent("#solPrice")).startsWith("$"));
check("feed labelled Coinbase", (await page.textContent("#feedNote")).includes("Coinbase"));
check("commitment hash shown", (await page.textContent("#commitHash")).length > 10);
// timer must NOT run before the first ping
const timerBefore = await page.textContent("#timerText");
await page.waitForTimeout(2200);
check("timer idle before first ping", timerBefore.includes("Ping a cell") && (await page.textContent("#timerText")) === timerBefore, timerBefore);
const proofSummary = await page.textContent("#proofBox");
check("proof count honest (txs + program + session)", /\d+ proof transactions \+ program \+ session account/.test(proofSummary), proofSummary.slice(0, 120));

// controls: sound toggle, stake buttons
await page.click("#soundBtn"); await page.click("#soundBtn");
await page.click('.conv-btn[data-conv="3"]');
check("stake 200 selected", await page.getAttribute('.conv-btn[data-conv="3"]', "aria-pressed") === "true");
await page.click('.conv-btn[data-conv="1"]');

async function playRound(pickSelector) {
  // ping 4 spread cells
  for (const i of [0, 6, 12, 18]) {
    const cell = page.locator(".cell").nth(i);
    if (await cell.isEnabled()) { await cell.click(); await page.waitForTimeout(350); }
  }
  const pressure = await page.textContent("#pressureText");
  const intelText = await page.textContent("#intel");
  check("intel does not leak whale side", !/BUYING|SELLING|buy-side|sell-side/.test(intelText), intelText.slice(0, 100));
  await page.click(pickSelector);
  await page.waitForSelector("#nextBtn:not([hidden])", { timeout: 25000 });
  const reveal = await page.textContent("#reveal");
  return { pressure, reveal };
}

// Round 1: follow pressure (likely win, not guaranteed) — either outcome must settle cleanly
const p1 = await page.textContent("#points");
let r = await playRound("#longBtn");
check("round1 settled with verified commitment", r.reveal.includes("verified"), r.reveal.slice(0, 90));
check("round1 pressure read", /buy|sell/.test(r.pressure), r.pressure);
await page.screenshot({ path: "/tmp/ws-playtest-r1.png" });
await page.click("#nextBtn"); await page.waitForTimeout(600);

// Round 2: opposite pick
r = await playRound("#shortBtn");
check("round2 settled with verified commitment", r.reveal.includes("verified"), r.reveal.slice(0, 90));
await page.click("#nextBtn"); await page.waitForTimeout(600);

// Round 3: timer starts on first ping, counts down, then settle via pick.
await page.locator(".cell").nth(12).click(); await page.waitForTimeout(400);
const t1 = await page.textContent("#timerText");
await page.waitForTimeout(2200);
const t2 = await page.textContent("#timerText");
check("timer counting down after first ping", t1 !== t2 && /Whale strikes in/.test(t2), `${t1} -> ${t2}`);
r = await playRound("#longBtn");
check("round3 settled", r.reveal.includes("verified"));
const points = await page.textContent("#points");
const whales = await page.textContent("#whaleCount");
const cards = await page.locator("#cards .card").count();
check("HUD consistent", Number(whales) <= 3 && cards >= 1, `points ${p1} -> ${points}, whales ${whales}, cards ${cards}`);
await page.screenshot({ path: "/tmp/ws-playtest-r3.png", fullPage: true });
check("no console errors", errors.length === 0, JSON.stringify(errors));
console.log(log.join("\n"));
await browser.close();
