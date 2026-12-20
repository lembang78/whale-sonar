// Deploy whale_sonar.so to Solana devnet via BPFLoaderUpgradeable buffer writes
// over plain HTTP polling (the Solana CLI deploy stalls on websocket
// confirmation in some proxied environments).
// Usage: node scripts/deploy.mjs [path-to-so]
import fs from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY, SYSVAR_CLOCK_PUBKEY, Transaction, TransactionInstruction } from "@solana/web3.js";

const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.HOME + "/.config/solana/id.json", "utf8"))));
const programKp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(new URL("../program/whale_sonar-keypair.json", import.meta.url), "utf8"))));
const so = fs.readFileSync(process.argv[2] || new URL("../program/target/deploy/whale_sonar.so", import.meta.url));
console.log("program", programKp.publicKey.toBase58(), "size", so.length);

const existing = await conn.getAccountInfo(programKp.publicKey);
const isUpgrade = Boolean(existing?.executable);
console.log(isUpgrade ? "existing program found — upgrading in place" : "fresh deploy");

async function sendTx(ixs, signers, label) {
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const tx = new Transaction().add(...ixs);
      tx.feePayer = payer.publicKey;
      tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
      tx.sign(...signers);
      const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
      const deadline = Date.now() + 45000;
      while (Date.now() < deadline) {
        const st = await conn.getSignatureStatuses([sig]);
        const s = st.value[0];
        if (s?.err) throw new Error(label + " failed: " + JSON.stringify(s.err));
        if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return sig;
        await new Promise(r => setTimeout(r, 700));
      }
      throw new Error(label + " confirmation timeout");
    } catch (e) {
      if (attempt === 7) throw e;
      await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
    }
  }
}

// 1. Create + initialize buffer
const bufferKp = Keypair.generate();
const bufferSpace = 37 + so.length;
const rent = await conn.getMinimumBalanceForRentExemption(bufferSpace);
console.log("buffer", bufferKp.publicKey.toBase58(), "rent SOL", rent / 1e9);
await sendTx([
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: bufferKp.publicKey, lamports: rent, space: bufferSpace, programId: LOADER }),
  new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: bufferKp.publicKey, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
    ],
    data: Buffer.from([0, 0, 0, 0]), // InitializeBuffer
  }),
], [payer, bufferKp], "create buffer");

// 2. Write program bytes in chunks (parallel batches)
const CHUNK = 850;
const chunks = [];
for (let off = 0; off < so.length; off += CHUNK) chunks.push(off);
console.log("writing", chunks.length, "chunks");
let done = 0;
for (let i = 0; i < chunks.length; i += 16) {
  await Promise.all(chunks.slice(i, i + 16).map(async off => {
    const slice = so.subarray(off, Math.min(off + CHUNK, so.length));
    const data = Buffer.alloc(4 + 4 + 8 + slice.length);
    data.writeUInt32LE(1, 0); // Write
    data.writeUInt32LE(off, 4);
    data.writeBigUInt64LE(BigInt(slice.length), 8);
    slice.copy(data, 16);
    await sendTx([new TransactionInstruction({
      programId: LOADER,
      keys: [
        { pubkey: bufferKp.publicKey, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      ],
      data,
    })], [payer], "write@" + off);
    if (++done % 64 === 0) console.log("  wrote", done, "/", chunks.length);
  }));
}
console.log("all chunks written");

const [programData] = PublicKey.findProgramAddressSync([programKp.publicKey.toBuffer()], LOADER);
let sig;
if (isUpgrade) {
  // 3u. Upgrade: swap program data from the buffer (authority = payer).
  const upgradeData = Buffer.alloc(4);
  upgradeData.writeUInt32LE(3, 0); // Upgrade
  sig = await sendTx([new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: programData, isSigner: false, isWritable: true },
      { pubkey: programKp.publicKey, isSigner: false, isWritable: true },
      { pubkey: bufferKp.publicKey, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: false, isWritable: true }, // spill
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false }, // upgrade authority
    ],
    data: upgradeData,
  })], [payer], "upgrade");
} else {
  // 3. Create the program account (36-byte loader metadata), then deploy.
  const programRent = await conn.getMinimumBalanceForRentExemption(36);
  await sendTx([SystemProgram.createAccount({
    fromPubkey: payer.publicKey, newAccountPubkey: programKp.publicKey,
    lamports: programRent, space: 36, programId: LOADER,
  })], [payer, programKp], "create program account");

  // 4. Deploy with max data len (2x for upgrades)
  const maxLen = so.length * 2;
  const deployData = Buffer.alloc(4 + 8);
  deployData.writeUInt32LE(2, 0); // DeployWithMaxDataLen
  deployData.writeBigUInt64LE(BigInt(maxLen), 4);
  sig = await sendTx([new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: programData, isSigner: false, isWritable: true },
      { pubkey: programKp.publicKey, isSigner: true, isWritable: true },
      { pubkey: bufferKp.publicKey, isSigner: false, isWritable: true },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
    ],
    data: deployData,
  })], [payer, programKp], "deploy");
}
console.log(isUpgrade ? "UPGRADED" : "DEPLOYED", programKp.publicKey.toBase58(), "tx", sig);
const info = await conn.getAccountInfo(programKp.publicKey);
console.log("executable:", info?.executable, "owner:", info?.owner.toBase58());
console.log("balance SOL", (await conn.getBalance(payer.publicKey)) / 1e9);
