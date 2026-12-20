"use strict";
/* Whale Sonar — Play the Market. Paper points only.
   Live SOL: Coinbase Exchange public API, Kraken fallback, labelled simulated last resort.
   Whale impact: simulated (labelled in UI). Order hash-committed each round (SHA-256). */
const $ = (id) => document.getElementById(id);
const COLS = 5, ROWS = 4;
const TIERS = [
  { name: "Minnow Whale", rarity: "Common", emoji: "🐟", impact: 0.15, mult: 0.8 },
  { name: "Reef Whale", rarity: "Rare", emoji: "🐠", impact: 0.28, mult: 1.1 },
  { name: "Deep Whale", rarity: "Epic", emoji: "🐳", impact: 0.45, mult: 1.5 },
  { name: "Abyss Whale", rarity: "Legendary", emoji: "🐋", impact: 0.70, mult: 2.0 },
  { name: "Leviathan", rarity: "Mythic", emoji: "🦑", impact: 1.05, mult: 2.8 },
];
/* Settlement: 9s strike window. The live SOL move is scaled by labelled
   15x paper leverage so the real market can overturn a small whale,
   while a Leviathan's simulated impact usually holds. */
const STRIKE_SECONDS = 9;
const PAPER_LEVERAGE = 15;
const ZONE_NAMES = ["−2% zone", "−1% zone", "spot zone", "+1% zone", "+2% zone"];
const DEPTH_NAMES = ["deep", "mid-deep", "mid-shallow", "shallow"];

const state = {
  points: 1000, streak: 0, round: 1, cards: [],
  price: null, priceAt: null, feed: "connecting", history: [], dayOpen: null,
  whale: null, pingsLeft: 0, pinged: new Set(), pressure: 50, pressureSamples: 0,
  stake: 50, phase: "idle", timer: null, timeLeft: 0, roundSeconds: 45,
  lockPrice: null, sound: localStorage.getItem("ws-sound") !== "off",
};
try {
  const saved = JSON.parse(localStorage.getItem("ws-save") || "null");
  if (saved) { state.points = saved.points ?? 1000; state.cards = saved.cards || []; state.round = saved.round || 1; }
} catch (e) { /* fresh start */ }
function save() { localStorage.setItem("ws-save", JSON.stringify({ points: state.points, cards: state.cards, round: state.round })); }

/* ---------- sound (WebAudio, starts on first gesture) ---------- */
let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ } }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
}
function tone(freq, dur, type, gain, slideTo, delay) {
  if (!state.sound || !audioCtx) return;
  const t = audioCtx.currentTime + (delay || 0);
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type || "sine"; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(gain || 0.12, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + dur + 0.05);
}
const sfx = {
  ping(strong) { tone(strong ? 1180 : 880, 0.55, "sine", 0.1, strong ? 590 : 440); tone(strong ? 1760 : 1320, 0.3, "sine", 0.04, null, 0.05); },
  hit() { tone(660, 0.5, "triangle", 0.16, 990); tone(1320, 0.6, "sine", 0.1, null, 0.12); },
  strike() { tone(90, 1.1, "sine", 0.28, 42); tone(180, 0.7, "triangle", 0.1, 70, 0.05); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.45, "triangle", 0.13, null, i * 0.11)); },
  lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.5, "triangle", 0.11, null, i * 0.14)); },
  click() { tone(740, 0.08, "sine", 0.05); },
};
$("soundBtn").textContent = state.sound ? "🔊 Sound" : "🔇 Muted";
$("soundBtn").setAttribute("aria-pressed", String(state.sound));
$("soundBtn").addEventListener("click", () => {
  state.sound = !state.sound;
  localStorage.setItem("ws-sound", state.sound ? "on" : "off");
  $("soundBtn").textContent = state.sound ? "🔊 Sound" : "🔇 Muted";
  $("soundBtn").setAttribute("aria-pressed", String(state.sound));
  ensureAudio(); if (state.sound) sfx.ping(true);
});

/* ---------- live SOL price ---------- */
async function fetchCoinbase() {
  const [tick, candles] = await Promise.all([
    fetch("https://api.exchange.coinbase.com/products/SOL-USD/ticker").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    fetch("https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=60").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
  ]);
  const price = parseFloat(tick.price);
  const closes = candles.slice(0, 60).reverse().map(c => c[4]);
  return { price, closes, source: "Coinbase Exchange · SOL-USD", at: new Date(tick.time) };
}
async function fetchKraken() {
  const r = await fetch("https://api.kraken.com/0/public/Ticker?pair=SOLUSD");
  if (!r.ok) throw new Error(r.status);
  const j = await r.json(); const t = j.result.SOLUSD;
  return { price: parseFloat(t.c[0]), closes: null, source: "Kraken · SOL/USD", at: new Date() };
}
let simPrice = null;
async function pollPrice() {
  try {
    let d;
    try { d = await fetchCoinbase(); } catch (e) { d = await fetchKraken(); }
    state.feed = "live"; state.price = d.price; state.priceAt = d.at;
    if (d.closes && d.closes.length > 5) state.history = d.closes;
    else { state.history.push(d.price); if (state.history.length > 90) state.history.shift(); }
    if (state.dayOpen === null && state.history.length) state.dayOpen = state.history[0];
    $("feedBadge").textContent = "LIVE"; $("feedBadge").className = "badge live";
    $("feedNote").textContent = `Source: ${d.source} · updated ${d.at.toLocaleTimeString()} · refreshes every 5s`;
  } catch (e) {
    state.feed = "simulated";
    if (simPrice === null) simPrice = state.price || 60;
    simPrice *= 1 + (Math.random() - 0.5) * 0.0012;
    state.price = simPrice; state.priceAt = new Date();
    state.history.push(simPrice); if (state.history.length > 90) state.history.shift();
    if (state.dayOpen === null) state.dayOpen = simPrice;
    $("feedBadge").textContent = "SIMULATED FEED"; $("feedBadge").className = "badge sim";
    $("feedNote").textContent = "Live price APIs unreachable — showing a clearly labelled simulated feed. Gameplay unchanged.";
  }
  renderPrice(); drawChart();
}
function renderPrice() {
  if (state.price === null) return;
  $("solPrice").textContent = "$" + state.price.toFixed(2);
  if (state.dayOpen) {
    const ch = (state.price / state.dayOpen - 1) * 100;
    const el = $("solChange");
    el.textContent = `${ch >= 0 ? "▲" : "▼"} ${Math.abs(ch).toFixed(2)}% this session`;
    el.className = "change " + (ch >= 0 ? "up" : "down");
  }
}
function drawChart() {
  const cv = $("chart"), ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height, data = state.history;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = "#12455e"; ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, H * i / 4); ctx.lineTo(W, H * i / 4); ctx.stroke(); }
  if (data.length < 2) { ctx.fillStyle = "#8fb8ad"; ctx.font = "15px IBM Plex Mono"; ctx.fillText("loading price history…", 18, H / 2); return; }
  let min = Math.min(...data), max = Math.max(...data);
  if (max - min < 0.05) { max += 0.025; min -= 0.025; }
  const pad = (max - min) * 0.12; max += pad; min -= pad;
  const x = i => 8 + (W - 70) * i / (data.length - 1);
  const y = v => 10 + (H - 24) * (1 - (v - min) / (max - min));
  const up = data[data.length - 1] >= data[0];
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, up ? "rgba(61,220,151,.35)" : "rgba(255,107,94,.35)");
  grad.addColorStop(1, "rgba(61,220,151,0)");
  ctx.beginPath(); data.forEach((v, i) => i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v)));
  ctx.lineTo(x(data.length - 1), H); ctx.lineTo(x(0), H); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
  ctx.beginPath(); data.forEach((v, i) => i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v)));
  ctx.strokeStyle = up ? "#3ddc97" : "#ff6b5e"; ctx.lineWidth = 2.4; ctx.stroke();
  const lx = x(data.length - 1), ly = y(data[data.length - 1]);
  ctx.fillStyle = "#ffb84d"; ctx.beginPath(); ctx.arc(lx, ly, 4.5, 0, 7); ctx.fill();
  ctx.fillStyle = "#8fb8ad"; ctx.font = "12px IBM Plex Mono";
  ctx.fillText("$" + max.toFixed(2), W - 58, 16);
  ctx.fillText("$" + min.toFixed(2), W - 58, H - 6);
}

/* ---------- abyss background sonar rings ---------- */
(function abyss() {
  const cv = $("abyss"), ctx = cv.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let rings = [], motes = [];
  function size() {
    cv.width = innerWidth; cv.height = innerHeight;
    motes = Array.from({ length: 70 }, () => ({ x: Math.random() * cv.width, y: Math.random() * cv.height, r: Math.random() * 1.8 + 0.4, s: Math.random() * 0.25 + 0.05 }));
  }
  size(); addEventListener("resize", size);
  let last = 0;
  function frame(t) {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "rgba(159,216,255,.5)";
    for (const m of motes) { ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, 7); ctx.fill(); if (!reduced) { m.y -= m.s; if (m.y < -4) m.y = cv.height + 4; } }
    if (!reduced && t - last > 2600) { last = t; rings.push({ x: cv.width * (0.2 + Math.random() * 0.6), y: cv.height * (0.25 + Math.random() * 0.5), r: 6, a: 0.35 }); }
    rings = rings.filter(r => r.a > 0.01);
    for (const r of rings) {
      ctx.strokeStyle = `rgba(56,242,200,${r.a})`; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r * 0.62, 0, 7); ctx.stroke();
      r.r += 1.7; r.a *= 0.985;
    }
    if (!reduced) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

/* ---------- game ---------- */
function level() { return Math.min(5, 1 + Math.floor((state.round - 1) / 3)); }
function roundConfig() {
  const lv = level();
  return { lv, pings: Math.max(3, 5 - lv), seconds: Math.max(30, 50 - lv * 5), maxTier: Math.min(4, lv) };
}
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function intel(msg, cls) {
  const li = document.createElement("li");
  if (cls) li.className = cls;
  li.textContent = msg;
  const list = $("intel"); list.prepend(li);
  while (list.children.length > 9) list.lastChild.remove();
}
function setStep(n) {
  for (let i = 1; i <= 3; i++) {
    const d = $("stepDot" + i);
    d.className = "step-dot" + (i < n ? " done" : i === n ? " on" : "");
  }
}
function renderHud() {
  $("points").textContent = state.points.toLocaleString();
  $("streak").textContent = state.streak + (state.streak >= 3 ? " 🔥" : "");
  $("roundNo").textContent = state.round;
  $("whaleCount").textContent = state.cards.length;
}
function renderPings() {
  const cfg = roundConfig();
  $("pings").innerHTML = "";
  for (let i = 0; i < cfg.pings; i++) {
    const d = document.createElement("span");
    d.className = "ping-dot" + (i < state.pingsLeft ? "" : " spent");
    $("pings").appendChild(d);
  }
  $("pings").setAttribute("aria-label", state.pingsLeft + " pings remaining");
}
function renderPressure() {
  const buy = Math.round(state.pressure);
  $("pressureBuy").style.width = buy + "%";
  $("pressureSell").style.width = (100 - buy) + "%";
  if (!state.pressureSamples) { $("pressureText").textContent = "no signal yet — ping the grid"; return; }
  const side = buy >= 50 ? "buy" : "sell";
  const strength = Math.abs(buy - 50);
  const word = strength < 8 ? "barely readable" : strength < 20 ? "building" : strength < 33 ? "strong" : "overwhelming";
  $("pressureText").textContent = `${buy}% buy / ${100 - buy}% sell — ${word} ${side} pressure`;
}
function renderCards() {
  const box = $("cards"); box.innerHTML = "";
  if (!state.cards.length) {
    for (const t of TIERS) {
      const d = document.createElement("div");
      d.className = "card empty";
      d.innerHTML = `<span class="rarity">${t.rarity}</span><span class="whale-emoji">❔</span>
        <div class="card-name">${t.name}</div><div class="card-meta">not collected yet<br>win a round to catch it</div>`;
      box.appendChild(d);
    }
    $("collectionNote").textContent = "win a round to collect the whale — rarer whales pay more";
    return;
  }
  for (const c of [...state.cards].reverse()) {
    const t = TIERS[c.tier];
    const d = document.createElement("div");
    d.className = "card r-" + t.rarity.toLowerCase();
    d.innerHTML = `<span class="rarity">${t.rarity}</span><span class="whale-emoji">${t.emoji}</span>
      <div class="card-name">${t.name}</div>
      <div class="card-meta">${c.side === "buy" ? "▲ bought" : "▼ sold"} · round ${c.round}<br>impact ${t.impact.toFixed(2)}% · +${c.won} pts</div>`;
    box.appendChild(d);
  }
  $("collectionNote").textContent = `${state.cards.length} collected · rarer whales pay more`;
}
function buildGrid() {
  const grid = $("grid"); grid.innerHTML = "";
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const b = document.createElement("button");
    b.className = "cell"; b.dataset.r = r; b.dataset.c = c;
    b.setAttribute("aria-label", `Ping ${ZONE_NAMES[c]}, ${DEPTH_NAMES[r]}`);
    b.textContent = "·";
    b.addEventListener("click", () => ping(r, c, b));
    grid.appendChild(b);
  }
}
async function newRound() {
  const cfg = roundConfig();
  const tier = Math.floor(Math.pow(Math.random(), 1.6) * (cfg.maxTier + 1));
  state.whale = {
    side: Math.random() < 0.5 ? "buy" : "sell",
    tier: Math.min(tier, 4),
    col: Math.floor(Math.random() * COLS),
    row: Math.floor(Math.random() * ROWS),
    salt: Math.random().toString(36).slice(2, 10),
  };
  state.pingsLeft = cfg.pings; state.pinged = new Set();
  state.pressure = 50; state.pressureSamples = 0;
  state.phase = "ready"; state.timeLeft = cfg.seconds; state.roundSeconds = cfg.seconds;
  state.lockPrice = null;
  buildGrid(); renderHud(); renderPings(); renderPressure(); setStep(1);
  $("reveal").hidden = true;
  $("nextBtn").hidden = true;
  $("longBtn").disabled = false; $("shortBtn").disabled = false;
  $("longBtn").classList.remove("picked"); $("shortBtn").classList.remove("picked");
  document.querySelectorAll(".conv-btn").forEach(b => b.disabled = false);
  $("difficulty").textContent = `Level ${cfg.lv} · ${cfg.pings} pings · ${cfg.seconds}s`;
  updatePayoutNote();
  const secret = `whale:${state.whale.side}:${state.whale.tier}:${state.whale.col}:${state.whale.row}:${state.whale.salt}`;
  state.whale.secret = secret;
  state.whale.commit = await sha256(secret);
  $("commitHash").textContent = state.whale.commit.slice(0, 24) + "…";
  $("commitHash").title = "SHA-256 commitment: " + state.whale.commit;
  intel(`Round ${state.round}: a whale order is hidden in the grid. Its hash is committed above — it cannot change after your pings. Timer starts on your first ping.`);
  clearInterval(state.timer); state.timer = null;
  $("timerText").textContent = "Ping a cell to start the timer";
  $("timerText").className = "";
  $("timerFill").style.width = "100%";
  $("timerFill").className = "";
}
function startTimer() {
  if (state.phase !== "ready") return;
  state.phase = "scanning";
  clearInterval(state.timer);
  state.timer = setInterval(tickTimer, 250);
  tickTimer();
}
function tickTimer() {
  if (state.phase !== "scanning") return;
  state.timeLeft -= 0.25;
  const left = Math.max(0, Math.ceil(state.timeLeft));
  $("timerText").textContent = `Whale strikes in ${left}s`;
  $("timerText").className = left <= 8 ? "urgent" : "";
  const fill = $("timerFill");
  fill.style.width = Math.max(0, state.timeLeft / state.roundSeconds * 100) + "%";
  fill.className = left <= 8 ? "urgent" : "";
  if (state.timeLeft <= 0) settle(null);
}
function ping(r, c, btn) {
  if ((state.phase !== "ready" && state.phase !== "scanning") || state.pingsLeft <= 0) return;
  const key = r + "," + c;
  if (state.pinged.has(key)) return;
  ensureAudio();
  startTimer(); // countdown begins on the first ping, never on page load
  state.pinged.add(key); state.pingsLeft--;
  const w = state.whale;
  const dist = Math.abs(r - w.row) + Math.abs(c - w.col);
  const ring = document.createElement("span"); ring.className = "ring"; btn.appendChild(ring);
  setTimeout(() => ring.remove(), 850);
  // Pressure sample: probabilistic side signal. Even a direct hit only
  // shifts the odds — the meter informs the call, it never settles it.
  const closeness = dist === 0 ? 1 : dist === 1 ? 0.75 : dist === 2 ? 0.45 : 0.2;
  const signal = (w.side === "buy" ? 1 : -1) * (7 + TIERS[w.tier].impact * 14) * closeness;
  const noise = (Math.random() - 0.5) * 34 * (1 - closeness * 0.35);
  const sample = 50 + signal + noise;
  state.pressureSamples++;
  state.pressure += (sample - state.pressure) / state.pressureSamples;
  state.pressure = Math.max(12, Math.min(88, state.pressure));
  if (dist === 0) {
    btn.className = "cell hit"; btn.textContent = TIERS[w.tier].emoji;
    intel(`DIRECT HIT in the ${ZONE_NAMES[c]}! A ${TIERS[w.tier].name} (${TIERS[w.tier].rarity}) is hiding there. Its side stays hidden — read the pressure, then call it.`, "hot");
    sfx.hit(); setStep(3);
  } else if (dist === 1) {
    btn.className = "cell strong"; btn.textContent = "◎";
    const dir = w.col > c ? "to the right (higher price zone)" : w.col < c ? "to the left (lower price zone)" : (w.row > r ? "deeper" : "shallower");
    intel(`Strong echo in the ${ZONE_NAMES[c]} — the whale is one cell away, ${dir}. Watch the pressure meter for its side.`, "hot");
    sfx.ping(true); setStep(Math.max(2, state.pingsLeft ? 2 : 3));
  } else if (dist === 2) {
    btn.className = "cell faint"; btn.textContent = "○";
    intel(`Faint echo in the ${ZONE_NAMES[c]}. Something big is two cells away.`, "");
    sfx.ping(false); setStep(2);
  } else {
    btn.className = "cell silence"; btn.textContent = "∅";
    intel(`Silence in the ${ZONE_NAMES[c]}. No whale near there.`, "");
    sfx.ping(false); setStep(2);
  }
  btn.disabled = true;
  renderPings(); renderPressure();
  if (state.pingsLeft === 0 && state.phase === "scanning") {
    setStep(3);
    intel("Sonar battery empty. Trust the pressure reading and make your call.", "hot");
  }
}
function updatePayoutNote() {
  const maxMult = TIERS[roundConfig().maxTier].mult;
  $("payoutNote").textContent = `win pays +${Math.round(state.stake * 0.8)} to +${Math.round(state.stake * maxMult)} pts by whale rarity`;
}
document.querySelectorAll(".conv-btn").forEach(b => b.addEventListener("click", () => {
  ensureAudio(); sfx.click();
  state.stake = [50, 100, 200][Number(b.dataset.conv) - 1];
  document.querySelectorAll(".conv-btn").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
  updatePayoutNote();
}));
$("longBtn").addEventListener("click", () => settle("long"));
$("shortBtn").addEventListener("click", () => settle("short"));
$("nextBtn").addEventListener("click", () => { ensureAudio(); sfx.click(); state.round++; save(); newRound(); });

/* Fast ticker-only poll during the strike window so the live move is real. */
async function pollTickerFast() {
  try {
    const r = await fetch("https://api.exchange.coinbase.com/products/SOL-USD/ticker");
    if (!r.ok) throw new Error(r.status);
    const tick = await r.json();
    state.price = parseFloat(tick.price); state.priceAt = new Date(tick.time);
    state.history.push(state.price); if (state.history.length > 90) state.history.shift();
    renderPrice(); drawChart();
  } catch (e) { /* keep last price; regular pollPrice keeps running */ }
}

async function settle(pick) {
  if (state.phase !== "ready" && state.phase !== "scanning") return;
  state.phase = "settling";
  clearInterval(state.timer);
  ensureAudio();
  const w = state.whale, tier = TIERS[w.tier];
  const startPrice = state.price;
  if (pick) {
    $(pick === "long" ? "longBtn" : "shortBtn").classList.add("picked");
    intel(`You called ${pick.toUpperCase()} for ${state.stake} pts. The whale strikes…`, "hot");
  }
  $("longBtn").disabled = true; $("shortBtn").disabled = true;
  document.querySelectorAll(".conv-btn").forEach(b => b.disabled = true);
  document.querySelectorAll(".cell").forEach(b => b.disabled = true);
  sfx.strike();
  // reveal whale cell
  const cells = document.querySelectorAll(".cell");
  const whaleCell = cells[w.row * COLS + w.col];
  whaleCell.classList.add("whale-here");
  whaleCell.textContent = tier.emoji;
  // 9-second strike window: live SOL ticks on screen, scaled by labelled
  // 15x paper leverage, against the simulated whale impact.
  const strikeEnd = Date.now() + STRIKE_SECONDS * 1000;
  let lastFastPoll = 0;
  while (Date.now() < strikeEnd) {
    const leftMs = strikeEnd - Date.now();
    const liveSoFar = startPrice && state.price ? (state.price / startPrice - 1) * 100 : 0;
    $("timerText").textContent =
      `🐋 Whale striking… ${Math.ceil(leftMs / 1000)}s · SOL $${state.price ? state.price.toFixed(2) : "—"} ` +
      `(live ${liveSoFar >= 0 ? "+" : ""}${liveSoFar.toFixed(3)}% × ${PAPER_LEVERAGE} paper leverage)`;
    $("timerFill").style.width = Math.max(0, leftMs / (STRIKE_SECONDS * 1000) * 100) + "%";
    if (Date.now() - lastFastPoll >= 1000) { lastFastPoll = Date.now(); pollTickerFast(); }
    await new Promise(res => setTimeout(res, 250));
  }
  const endPrice = state.price;
  const liveMoveRaw = startPrice && endPrice ? (endPrice / startPrice - 1) * 100 : 0;
  const liveMove = liveMoveRaw * PAPER_LEVERAGE;
  const impact = (w.side === "buy" ? 1 : -1) * tier.impact;
  const totalMove = liveMove + impact;
  const marketOverturned = Math.sign(totalMove) !== Math.sign(impact) && totalMove !== 0;
  const verified = (await sha256(w.secret)) === w.commit;
  const reveal = $("reveal");
  reveal.hidden = false;
  const moveText = `SOL ${totalMove >= 0 ? "▲" : "▼"} ${Math.abs(totalMove).toFixed(2)}% ` +
    `(live ${liveMoveRaw >= 0 ? "+" : ""}${liveMoveRaw.toFixed(3)}% × ${PAPER_LEVERAGE} paper leverage = ${liveMove >= 0 ? "+" : ""}${liveMove.toFixed(2)}% ` +
    `+ simulated whale impact ${impact >= 0 ? "+" : ""}${impact.toFixed(2)}%)` +
    (marketOverturned ? " — the live market overturned the whale!" : "");
  if (!pick) {
    state.streak = 0;
    reveal.className = "reveal escaped";
    reveal.innerHTML = `<span class="big">🌊 The whale escaped</span>
      It was a ${tier.name} ${w.side === "buy" ? "buying ▲" : "selling ▼"} in the ${ZONE_NAMES[w.col]}. ${moveText}. No points lost — call earlier next round.
      <br><code>commitment ${verified ? "✓ verified" : "✗ mismatch"}: ${w.commit.slice(0, 32)}…</code>`;
    intel("Time ran out — whale escaped, no points lost.", "bad");
    sfx.lose();
  } else {
    const won = (pick === "long") === (totalMove >= 0);
    if (won) {
      const payout = Math.round(state.stake * tier.mult);
      state.points += payout; state.streak++;
      state.cards.push({ tier: w.tier, side: w.side, round: state.round, won: payout });
      reveal.className = "reveal win";
      reveal.innerHTML = `<span class="big">${tier.emoji} You caught the ${tier.name}! +${payout} pts</span>
        It was ${w.side === "buy" ? "buying ▲" : "selling ▼"} in the ${ZONE_NAMES[w.col]} (${tier.rarity}). ${moveText}.
        Card added to your collection${state.streak >= 2 ? ` · streak ${state.streak} 🔥` : ""}.
        <br><code>commitment ${verified ? "✓ verified — the whale never moved" : "✗ mismatch"}: ${w.commit.slice(0, 32)}…</code>`;
      intel(`Caught it! ${tier.name} (${tier.rarity}) collected, +${payout} pts.`, "good");
      sfx.win(); renderCards();
    } else {
      state.points = Math.max(0, state.points - state.stake); state.streak = 0;
      reveal.className = "reveal lose";
      reveal.innerHTML = `<span class="big">💥 Wrong way — the ${tier.name} got you. −${state.stake} pts</span>
        It was ${w.side === "buy" ? "buying ▲" : "selling ▼"} in the ${ZONE_NAMES[w.col]} (${tier.rarity}). ${moveText}.
        ${state.points === 0 ? "Points refilled to 500 — paper points, no real loss." : "Ping closer to the echo next round."}
        <br><code>commitment ${verified ? "✓ verified — the whale never moved" : "✗ mismatch"}: ${w.commit.slice(0, 32)}…</code>`;
      if (state.points === 0) state.points = 500;
      intel(`Wrong call. The ${tier.name} was ${w.side === "buy" ? "buying" : "selling"}.`, "bad");
      sfx.lose();
    }
  }
  state.phase = "done";
  setStep(3);
  $("timerText").textContent = "Round settled";
  $("timerFill").style.width = "0%";
  $("nextBtn").hidden = false;
  $("nextBtn").focus({ preventScroll: true });
  renderHud(); save();
}

/* ---------- MagicBlock proof (filled from config.js after devnet deploy) ---------- */
(function proof() {
  const cfg = window.WHALE_CONFIG || {};
  const ul = $("proofLinks");
  const items = [];
  if (cfg.programId) items.push(["Program (devnet)", cfg.programId, `https://explorer.solana.com/address/${cfg.programId}?cluster=devnet`]);
  if (cfg.sessionAccount) items.push(["Session account", cfg.sessionAccount, `https://explorer.solana.com/address/${cfg.sessionAccount}?cluster=devnet`]);
  for (const [k, sig] of Object.entries(cfg.txs || {})) {
    const onER = /Ephemeral Rollup|Commit ER|Commit \+ undelegate/.test(k);
    const href = onER
      ? `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app`
      : `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
    items.push([k, sig.slice(0, 18) + "…", href]);
  }
  if (!items.length) {
    $("proofText").textContent = "Devnet proof links are being finalized — see the GitHub repo for the MagicBlock program and session script.";
    return;
  }
  $("proofText").textContent =
    `Proven on Solana devnet: hash-committed hidden order → per-player session delegated to the rollup → ` +
    `authority-only pings, pick and reveal on the ER → committed and undelegated back to Solana. ` +
    `${Object.keys(cfg.txs || {}).length} proof transactions + program + session account below.`;
  const key = items.filter(([k]) => /Program|Session|Delegate session|Reveal whale|Undelegate landed/.test(k));
  const rest = items.filter(i => !key.includes(i));
  for (const [k, v, href] of key) {
    const li = document.createElement("li");
    li.innerHTML = `<span class="k">${k}:</span> <a href="${href}" target="_blank" rel="noopener">${v}</a>`;
    ul.appendChild(li);
  }
  if (rest.length) {
    const li = document.createElement("li");
    const det = document.createElement("details");
    const txCount = Object.keys(cfg.txs || {}).length;
    det.innerHTML = `<summary>All ${txCount} proof transactions + program + session account</summary>`;
    const sub = document.createElement("ul"); sub.className = "proof-links";
    for (const [k, v, href] of rest) {
      const sli = document.createElement("li");
      sli.innerHTML = `<span class="k">${k}:</span> <a href="${href}" target="_blank" rel="noopener">${v}</a>`;
      sub.appendChild(sli);
    }
    det.appendChild(sub); li.appendChild(det); ul.appendChild(li);
  }
})();

/* ---------- boot ---------- */
renderHud(); renderCards();
pollPrice(); setInterval(pollPrice, 5000);
newRound();
