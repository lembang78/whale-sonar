// Whale Sonar — one full MagicBlock Ephemeral Rollup session on Solana devnet.
// Flow: initialize (hash commitment, base layer) -> delegate to ER validator
// -> record_ping x3 + record_pick + reveal_and_settle (on ER)
// -> commit (ER -> base) -> undelegate (ER -> base, ownership restored).
// Writes proof tx signatures into ../config.js for the game UI.
// Usage: node scripts/run-session.mjs   (wallet: ~/.config/solana/id.json, devnet only)
import fs from "node:fs";
import crypto from "node:crypto";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  DELEGATION_PROGRAM_ID, MAGIC_CONTEXT_ID, MAGIC_PROGRAM_ID,
  delegationRecordPdaFromDelegatedAccount, delegationMetadataPdaFromDelegatedAccount,
  delegateBufferPdaFromDelegatedAccountAndOwnerProgram, GetCommitmentSignature,
} from "@magicblock-labs/ephemeral-rollups-sdk";

const PROGRAM_ID = new PublicKey("G11EiWeLsHtvfDMf2TsXES6C13r2MrKf3JLZcs535J9p");
const ER_VALIDATOR = new PublicKey("MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57"); // devnet Asia
const BASE_RPC = "https://api.devnet.solana.com";
const ER_RPC = "https://devnet-as.magicblock.app";

const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.HOME + "/.config/solana/id.json", "utf8"))));
const base = new Connection(BASE_RPC, "confirmed");
const er = new Connection(ER_RPC, "confirmed");
const [session] = PublicKey.findProgramAddressSync(
  [Buffer.from("whale-sonar-session"), wallet.publicKey.toBuffer()], PROGRAM_ID);
console.log("payer", wallet.publicKey.toBase58());
console.log("program", PROGRAM_ID.toBase58());
console.log("session PDA", session.toBase58());
console.log("devnet balance SOL", (await base.getBalance(wallet.publicKey)) / 1e9);

const disc = name => crypto.createHash("sha256").update("global:" + name).digest().subarray(0, 8);
const ix = (name, keys, args = Buffer.alloc(0)) =>
  new TransactionInstruction({ programId: PROGRAM_ID, keys, data: Buffer.concat([disc(name), args]) });
const meta = (pubkey, isSigner = false, isWritable = false) => ({ pubkey, isSigner, isWritable });

async function send(conn, label, instruction) {
  // HTTP polling confirmation (websocket confirmations fail behind some proxies).
  for (let attempt = 0; attempt < 6; attempt++) {
    const tx = new Transaction().add(instruction);
    tx.feePayer = wallet.publicKey;
    tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
    tx.sign(wallet);
    let sig;
    try {
      sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
    } catch (e) {
      if (e.logs) console.log(label, "logs:", e.logs.join("\n"));
      if (attempt === 5) throw e;
      await sleep(2000 * (attempt + 1)); continue;
    }
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      const st = await conn.getSignatureStatuses([sig]);
      const s = st.value[0];
      if (s?.err) throw new Error(label + " failed onchain: " + JSON.stringify(s.err) + " sig " + sig);
      if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) {
        console.log(label, sig);
        return sig;
      }
      await sleep(800);
    }
    console.log(label, "confirmation timeout, retrying (sig was", sig + ")");
  }
  throw new Error(label + " never confirmed");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The hidden whale for this proof round: BUY, Deep Whale (tier 2), spot zone.
const whale = { side: 1, tier: 2, col: 2, row: 1, salt: crypto.randomBytes(8) };
const commitment = crypto.createHash("sha256")
  .update(Buffer.from([whale.side, whale.tier, whale.col, whale.row])).update(whale.salt).digest();
const round = BigInt(Math.floor(Date.now() / 1000));
const txs = {};

// If a previous session is still delegated, undelegate first so initialize works on base.
const existing = await base.getAccountInfo(session);
if (existing && existing.owner.equals(DELEGATION_PROGRAM_ID)) {
  console.log("session still delegated from a previous run — undelegating first");
  await send(er, "undelegate (cleanup)", ix("undelegate", [
    meta(wallet.publicKey, true, true), meta(session, false, true),
    meta(MAGIC_PROGRAM_ID), meta(MAGIC_CONTEXT_ID, false, true),
  ]));
  await sleep(6000);
}

const roundBuf = Buffer.alloc(8); roundBuf.writeBigUInt64LE(round);
txs["1 · Initialize + hash commitment (Solana)"] = await send(base, "initialize", ix("initialize", [
  meta(session, false, true), meta(wallet.publicKey, true, true), meta(SystemProgram.programId),
], Buffer.concat([commitment, roundBuf])));

txs["2 · Delegate session to MagicBlock ER (Solana)"] = await send(base, "delegate", ix("delegate", [
  meta(wallet.publicKey, true, true),
  meta(delegateBufferPdaFromDelegatedAccountAndOwnerProgram(session, PROGRAM_ID), false, true),
  meta(delegationRecordPdaFromDelegatedAccount(session), false, true),
  meta(delegationMetadataPdaFromDelegatedAccount(session), false, true),
  meta(session, false, true),
  meta(PROGRAM_ID),
  meta(DELEGATION_PROGRAM_ID),
  meta(SystemProgram.programId),
  meta(ER_VALIDATOR),
]));
await sleep(3000);
const afterDelegate = await base.getAccountInfo(session);
console.log("base-layer owner after delegate:", afterDelegate?.owner.toBase58(), "(delegation program =", DELEGATION_PROGRAM_ID.toBase58() + ")");

// Gameplay on the Ephemeral Rollup (zero-fee, real-time).
for (let i = 1; i <= 3; i++) {
  txs[`3.${i} · Sonar ping ${i} (Ephemeral Rollup)`] = await send(er, "record_ping " + i,
    ix("record_ping", [meta(session, false, true), meta(wallet.publicKey, true)]));
}
txs["4 · Record LONG pick (Ephemeral Rollup)"] = await send(er, "record_pick",
  ix("record_pick", [meta(session, false, true), meta(wallet.publicKey, true)], Buffer.from([1])));
txs["5 · Reveal whale + settle vs commitment (Ephemeral Rollup)"] = await send(er, "reveal_and_settle",
  ix("reveal_and_settle", [meta(session, false, true), meta(wallet.publicKey, true)],
    Buffer.concat([Buffer.from([whale.side, whale.tier, whale.col, whale.row]), whale.salt])));

const commitKeys = [
  meta(wallet.publicKey, true, true), meta(session, false, true),
  meta(MAGIC_PROGRAM_ID), meta(MAGIC_CONTEXT_ID, false, true),
];
txs["6 · Commit ER state to Solana"] = await send(er, "commit", ix("commit", commitKeys));
try {
  const commitSig = await GetCommitmentSignature(txs["6 · Commit ER state to Solana"], er);
  console.log("commit landed on base layer:", commitSig);
  txs["6b · Commit landed on Solana (validator)"] = commitSig;
} catch (e) { console.log("GetCommitmentSignature:", e.message); }

txs["7 · Commit + undelegate, ownership back to program"] = await send(er, "undelegate", ix("undelegate", commitKeys));
try {
  const undelSig = await GetCommitmentSignature(txs["7 · Commit + undelegate, ownership back to program"], er);
  console.log("undelegate landed on base layer:", undelSig);
  txs["7b · Undelegate landed on Solana (validator)"] = undelSig;
} catch (e) { console.log("GetCommitmentSignature:", e.message); }

await sleep(8000);
const final = await base.getAccountInfo(session);
console.log("final base-layer owner:", final?.owner.toBase58(), "(program =", PROGRAM_ID.toBase58() + ")");
if (final) {
  const d = final.data; // 8 disc + authority 32 + commitment 32 + round 8 + pings/pick/side/tier/state + score i64
  console.log("final state: round", Number(d.readBigUInt64LE(72)), "pings", d[80], "pick", d[81],
    "side", d[82], "tier", d[83], "state", d[84], "score_delta", Number(d.readBigInt64LE(85)));
}

const config = { programId: PROGRAM_ID.toBase58(), sessionAccount: session.toBase58(), txs };
fs.writeFileSync(new URL("../config.js", import.meta.url),
  "/* MagicBlock devnet proof — generated by scripts/run-session.mjs. */\nwindow.WHALE_CONFIG = " +
  JSON.stringify(config, null, 2) + ";\n");
fs.writeFileSync(new URL("../proof.json", import.meta.url), JSON.stringify(config, null, 2) + "\n");
console.log("wrote config.js + proof.json");
