# 🐋 Whale Sonar

**A hidden whale order is about to move SOL. Ping the sonar, read the pressure, call LONG or SHORT before it strikes — then collect the whale.**

Built for **Solana Blitz v11 · Play the Market (Entertainment Finance)** on **MagicBlock Ephemeral Rollups**.

▶️ **Play now (no wallet, no signup):** https://lembang78.github.io/whale-sonar/

![Whale Sonar gameplay](assets/screenshot.png)

## How to play (30 seconds)

1. **Ping the grid.** You get a few sonar pings per round. Click cells on the 5×4 price-zone grid: a direct hit reveals the whale, a strong echo tells you it is one cell away and which direction, faint echo = two cells, silence = nothing there.
2. **Read the pressure.** Every ping feeds the buy/sell pressure meter. Closer echoes give cleaner signal.
3. **Call LONG or SHORT** (stake 50 / 100 / 200 paper points) before the timer runs out. The whale strikes: settlement = the **live SOL move** during the strike + a clearly labelled **simulated whale impact** by whale size.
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

- **Program** (`program/programs/whale-sonar`): Anchor program using `ephemeral-rollups-sdk` — `#[ephemeral]`, `#[delegate]`, `#[commit]`, `MagicIntentBundleBuilder` for commit / commit-and-undelegate, following the official MagicBlock Anchor counter pattern.
- **Hidden order**: only the SHA-256 commitment of `(side, tier, col, row, salt)` touches the base layer. The reveal instruction re-hashes the revealed fields on the ER and rejects any mismatch (`CommitmentMismatch`).
- **Session script** (`scripts/run-session.mjs`): runs one full round on devnet end-to-end and writes the proof links into `config.js`, which the game UI displays in the MagicBlock panel.

### Onchain proof (Solana devnet)

<!-- PROOF:START -->
- **Program (devnet):** [`G11EiWeLsHtvfDMf2TsXES6C13r2MrKf3JLZcs535J9p`](https://explorer.solana.com/address/G11EiWeLsHtvfDMf2TsXES6C13r2MrKf3JLZcs535J9p?cluster=devnet)
- **Session account:** [`6fVfpETDNLAzGUndN5LRoABEZv5gn2NwcnNwTREZbrp`](https://explorer.solana.com/address/6fVfpETDNLAzGUndN5LRoABEZv5gn2NwcnNwTREZbrp?cluster=devnet) — final state: 3 pings, LONG pick, whale side=buy tier=2 (Deep Whale), settled, score_delta +75, ownership restored to the program
- 1 · Initialize + hash commitment (Solana): [`3nz736RNWT8eo2kMHY…`](https://explorer.solana.com/tx/3nz736RNWT8eo2kMHY2hrumASqtiCpYG7h5FPy5e8kW53UZFE4BykJGVAvV2gWZC5B2e1BPkwKHpxYHDFDe2d9Ed?cluster=devnet)
- 2 · Delegate session to MagicBlock ER (Solana): [`36JtZX3LteSiQoWJbr…`](https://explorer.solana.com/tx/36JtZX3LteSiQoWJbrnybFLi6DidHS53diSe8pGJFgD766MjQHL24VWPtEQ7si9ZGtT6r9ZJcdcSJCqdTH45n6KT?cluster=devnet)
- 3.1 · Sonar ping 1 (Ephemeral Rollup): [`hBzuyzitHGfT2BiFbG…`](https://explorer.solana.com/tx/hBzuyzitHGfT2BiFbG5vtKaShYvGra5GdoEMvbBcMk9qNbAdqQJMRszqdehyTwLoJNjBYzZfkRt4n5La66RPc2D?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 3.2 · Sonar ping 2 (Ephemeral Rollup): [`iyFUBGCrA6oMSokCwK…`](https://explorer.solana.com/tx/iyFUBGCrA6oMSokCwKKWBUwDetHM95ZoCLHN1WvFR3p5TQWRp1tD4RgPhMquMTqt5EmAx6tJYeZrD9UWCwSJ18x?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 3.3 · Sonar ping 3 (Ephemeral Rollup): [`3Mb82q4ffEVXjWiSdp…`](https://explorer.solana.com/tx/3Mb82q4ffEVXjWiSdpYC8Tqf3f5J9z1ps1jNSidToBrfoXwz1EjTJkq1t6kUQ3FsM4Cjj9DCTNU6mEdz7bsGcjXq?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 4 · Record LONG pick (Ephemeral Rollup): [`3UBRPN4E1og7J44Jvd…`](https://explorer.solana.com/tx/3UBRPN4E1og7J44JvdaqQiwzxaCPkcoe8X31Em9pisH6o8EBYJgaVgj2n6Ex5Qj9hjRUUt8eWhSG6HtSdmvU9Cws?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 5 · Reveal whale + settle vs commitment (Ephemeral Rollup): [`3LSYnSB4mHmXsQMDdC…`](https://explorer.solana.com/tx/3LSYnSB4mHmXsQMDdCaf76Lk4CyB9dXLvEaKTgcCEFK6xbyX2LEvJCZZRdhvbRfjb1qGpdnJjjoz432PHKPQBo6f?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 6 · Commit ER state to Solana: [`4LTnVegXh1HSErHvQA…`](https://explorer.solana.com/tx/4LTnVegXh1HSErHvQAbQ2xJuWtLcNYnvoVczWHSSie8sCjNjkRdNymbTnU7aQ8izLirXztWTMdqXbp2N7aUneKbR?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 7 · Commit + undelegate, ownership back to program: [`gvRoX9zvRLt68uLwL7…`](https://explorer.solana.com/tx/gvRoX9zvRLt68uLwL7yaPaD2xiHL2CFqwZUG2AyMuhrsFvqyDabPbW3sJjx9eJ2sh2SfDZVW3Wn4dpGfPhqMeQ5?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app)
- 7b · Undelegate landed on Solana (validator): [`5miJbx7wneeQtxKgtd…`](https://explorer.solana.com/tx/5miJbx7wneeQtxKgtdfxrcEJtmf3BT7Jt1AhLHfhCunu8QfX9tv4DqCh6JQNoiqERYx2btSn5ehrFBHrvo6PDoUE?cluster=devnet)
- Deploy tx: [`5uZmfRoH3PeWvWT1C…`](https://explorer.solana.com/tx/5uZmfRoH3PeWvWT1CraheBnPNCm26vXcMJd9KbVTS7y4WggX48SS29UFrkHmBDxfLVNnsg2MPnPBNtQDFUorKDJR?cluster=devnet)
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
