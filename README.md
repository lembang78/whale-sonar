# 🐋 Whale Sonar

**A hidden whale order is about to move SOL. Ping the sonar, read the pressure, call LONG or SHORT before it strikes — then collect the whale.**

Built for **Solana Blitz v11 · Play the Market (Entertainment Finance)** on **MagicBlock Ephemeral Rollups**.

▶️ **Play now (no wallet, no signup):** https://lembang78.github.io/whale-sonar/

![Whale Sonar gameplay](assets/screenshot.png)

## How to play (30 seconds)

1. **Ping the grid.** The timer only starts on your first ping — read the screen as long as you like. You get a few sonar pings per round. Click cells on the 5×4 price-zone grid: a direct hit reveals the whale's location and size tier (never its side), a strong echo tells you it is one cell away and which direction, faint echo = two cells, silence = nothing there.
2. **Read the pressure.** Every ping feeds the buy/sell pressure meter. It is probabilistic: closer echoes give cleaner signal, but even a direct hit only shifts the odds — the meter informs your call, it never settles it.
3. **Call LONG or SHORT** (stake 50 / 100 / 200 paper points) before the timer runs out. The whale strikes over a **9-second window** with live SOL ticking on screen: settlement = the **live SOL move × 15 paper leverage** + a clearly labelled **simulated whale impact** by whale size (0.15% Minnow → 1.05% Leviathan). A small whale can be overturned by the real market; a Leviathan usually cannot.
4. **Collect the whale.** Win and the whale card joins your collection — Minnow (Common) up to Leviathan (Mythic). Rarer whales pay more. Rounds level up: fewer pings, shorter timer, bigger whales.

Paper points only — no real money, ever. The SOL price is live (Coinbase Exchange SOL-USD, Kraken fallback, labelled simulated feed only if both are unreachable). The whale order is **hash-committed (SHA-256) before each round** and verified at reveal, so the whale cannot move after your pings.

## MagicBlock architecture

The whale round is an Ephemeral Rollup session, not a database row:

```
Solana base layer                MagicBlock Ephemeral Rollup (devnet)
─────────────────                ────────────────────────────────────
initialize                       record_ping  ×3     (zero-fee, real-time)
  └─ store SHA-256 commitment    record_pick LONG
delegate session PDA ──────────▶ reveal_and_settle
  (validator: devnet Asia)         └─ hash must match commitment
commit          ◀──────────────  commit intent
undelegate      ◀──────────────  commit_and_undelegate intent
  └─ ownership back to program
```

- **Program** (`program/programs/whale-sonar`): Anchor program using `ephemeral-rollups-sdk` — `#[ephemeral]`, `#[delegate]`, `#[commit]`, `MagicIntentBundleBuilder` for commit / commit-and-undelegate, following the official MagicBlock Anchor counter pattern. Hardened after review: **per-player session PDA** (seeded with the authority key, so nobody can reset or hijack another player's session), **authority-only gameplay** (every ping/pick/reveal must be signed by the session owner), **pick-once** enforcement, and a **4-ping cap** per round.
- **Hidden order**: only the SHA-256 commitment of `(side, tier, col, row, salt)` touches the base layer. The reveal instruction re-hashes the revealed fields on the ER and rejects any mismatch (`CommitmentMismatch`).
- **Session script** (`scripts/run-session.mjs`): runs one full round on devnet end-to-end and writes the proof links into `config.js`, which the game UI displays in the MagicBlock panel.

### Onchain proof (Solana devnet)

<!-- PROOF:START -->
**10 proof transactions + program + session account** (devnet, hardened program):
- **Program (devnet):** [`G11EiWeLsHtvfDMf2TsXES6C13r2MrKf3JLZcs535J9p`](https://explorer.solana.com/address/G11EiWeLsHtvfDMf2TsXES6C13r2MrKf3JLZcs535J9p?cluster=devnet)
- **Session account (per-player PDA):** [`6oS5oTBuAMfngqXBv6uyBekr1LNs5cYz3bkdhzw1R2ze`](https://explorer.solana.com/address/6oS5oTBuAMfngqXBv6uyBekr1LNs5cYz3bkdhzw1R2ze?cluster=devnet) — final state: 3 pings, LONG pick, whale side=buy tier=2 (Deep Whale), settled, score_delta +75, ownership restored to the program
- 1 · Initialize + hash commitment (Solana): [`2uUAy5ATVwwZqqV7vj…`](https://explorer.solana.com/tx/2uUAy5ATVwwZqqV7vjY7jhQARS9rYvudG6tgTFUfdhcHnuezxHWMEtd7q1XEjfy9u53DugFfzpEimYRd2H8NgKKj?cluster=devnet)
- 2 · Delegate session to MagicBlock ER (Solana): [`2VtmzrVsvQ88nEP17y…`](https://explorer.solana.com/tx/2VtmzrVsvQ88nEP17yZzR9V23adHHMDNp6yqVdg6Q2esya9kx8GknA9ebg3Qx6jBedZkGPoNRx71qMqAsZDWBasx?cluster=devnet)
- 3.1 · Sonar ping 1 (Ephemeral Rollup): [`2QBE4CednxQeC3aYcq…`](https://explorer.solana.com/tx/2QBE4CednxQeC3aYcqn6spVXkZDwo5EDLgXuLBJXn8k7dZGmSM3MggScFapcR5ySJ6QC6s6LUods6AYxFgZBqyUp?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 3.2 · Sonar ping 2 (Ephemeral Rollup): [`BWS1ouEF7U1LDYZu18…`](https://explorer.solana.com/tx/BWS1ouEF7U1LDYZu18RXYRktNzVbfMJgFzkqqtYYAMBNVKq6sGUHCaXdx5xsxf8rCi3NwUjPmrng7gpSQ5SJC3D?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 3.3 · Sonar ping 3 (Ephemeral Rollup): [`2RebNL7XmNEuRsFXWP…`](https://explorer.solana.com/tx/2RebNL7XmNEuRsFXWPkowZpbDZKjGeQ2BVmq6seR3Cyr4JhXxGVbPJszYN4yoSKARnyN7t7fKKgtNXCtd9y8P9uy?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 4 · Record LONG pick (Ephemeral Rollup): [`4K4bMb1J8ZvhU45CRF…`](https://explorer.solana.com/tx/4K4bMb1J8ZvhU45CRFn1EC6guVpfHUagb7YdJ5Wv6HNv4wJqLC8hw163RZKbHr3zNCBkGwNsKy8GrDr8ckkzoE6m?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 5 · Reveal whale + settle vs commitment (Ephemeral Rollup): [`3D6oY1qVDemZwfHZL9…`](https://explorer.solana.com/tx/3D6oY1qVDemZwfHZL94sXWjn8voaABFAGwi8nNvJsdEiyZHJ7rCRcEb5bmGW3S4PHRRa3RPPukHqXp1YkrV62MVa?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 6 · Commit ER state to Solana: [`zoiGRFe3iyTLdS662w…`](https://explorer.solana.com/tx/zoiGRFe3iyTLdS662wrNdGt4rU5CnM4s697jT3rHUqWeb9QxDbLEx8NdEyP4y9YgRPim4qcTG7VxrSnAGtJKupR?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 7 · Commit + undelegate, ownership back to program: [`4YBUz4wwSENudRCBYt…`](https://explorer.solana.com/tx/4YBUz4wwSENudRCBYtaodE3NM6212hLzfWC9hjNwArEFXBohZAbuTTPTfb4nWf22enVcX8ydBgzLMoBYT4b73Qh6?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 7b · Undelegate landed on Solana (validator): [`3xjVwCPRciFnG11vXF…`](https://explorer.solana.com/tx/3xjVwCPRciFnG11vXFsaNFRri76CkrFykzLgFwb3gmtwPhmSM5d9w9rue1e38QZLcqkPsqneMjWC5C5azNa7ecRe?cluster=devnet)
- Program upgrade tx (hardening): [`RRTjpN9rth3Kz1CJVs…`](https://explorer.solana.com/tx/RRTjpN9rth3Kz1CJVsgsxkhQn38enAjChisBWimuFipxTfSKNDGKensst4923LGHZ89pWqw99F96sVhSUXjDPLU?cluster=devnet)
- Archived v1 proof (pre-hardening, 10 transactions, global session [`6fVfpETDNLAzGUndN5LRoABEZv5gn2NwcnNwTREZbrp`](https://explorer.solana.com/address/6fVfpETDNLAzGUndN5LRoABEZv5gn2NwcnNwTREZbrp?cluster=devnet)): see `proof-v1.json` — kept as backup, superseded by the proof above.
<!-- PROOF:END -->

### Honest status

- ✅ Public Ephemeral Rollup delegation, ER gameplay, commit and undelegate — proven by the devnet transactions above.
- 🔜 **Private Ephemeral Rollups (PER)** are the roadmap: today the order is hidden by hash commitment on a public ER; PER would hide the order state itself inside the TEE validator with an `EphemeralPermission`. We do not claim PER or VRF — no transaction proves them yet.
- The browser game is playable instantly without a wallet (paper points); the onchain session is the settlement/proof layer demonstrated by the script. Wiring every browser round to a delegated session (session keys, gasless ER txs) is next.

## Run locally

```bash
git clone https://github.com/lembang78/whale-sonar
cd whale-sonar
python3 -m http.server 8791   # open http://localhost:8791
```

Onchain session (devnet, needs a devnet-funded wallet at `~/.config/solana/id.json`):

```bash
npm install
node scripts/run-session.mjs
```

Program build (Solana CLI + Rust, no Anchor CLI required):

```bash
cd program
cargo build-sbf --manifest-path programs/whale-sonar/Cargo.toml
solana program deploy target/deploy/whale_sonar.so \
  --program-id whale_sonar-keypair.json --url devnet
```

## What's Next

- **Private ER rounds**: move the hidden order into a TEE-backed Private Ephemeral Rollup with ephemeral permissions, so even the session state is private until reveal.
- **Every browser round onchain**: session keys + gasless ER transactions so pings and picks land on the rollup in real time, committed at settlement.
- **VRF whale spawns**: MagicBlock VRF for provably fair whale side/tier/zone instead of a house commitment.
- **Whale cards as collectibles**: mint caught whales as compressed NFTs with rarity from the onchain reveal; trade duplicates.
- **PvP sonar duels**: two players ping the same hidden whale; first correct call takes the pot.
- **Mainnet Entertainment Finance**: real USDC stakes with the same commitment + PER privacy, so nobody can front-run the whale.

## Tech

Vanilla JS/CSS static game (GitHub Pages) · Coinbase/Kraken live SOL price · WebAudio sonar · Anchor + `ephemeral-rollups-sdk` program · `@magicblock-labs/ephemeral-rollups-sdk` + `@solana/web3.js` session client · Solana devnet.

MIT licensed.
