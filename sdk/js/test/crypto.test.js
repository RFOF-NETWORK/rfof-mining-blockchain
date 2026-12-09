import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateMnemonic,
  mnemonicToSeed,
  deriveRfofAddress,
  encryptPhrase,
  decryptPhrase,
  fromB64,
} from "../src/crypto.js";

test("12- and 24-word mnemonics use the BIP39 wordlist", async () => {
  const { BIP39_ENGLISH_WORDS } = await import("../src/bip39-english.js");
  for (const count of [12, 24]) {
    const m = await generateMnemonic(count);
    const words = m.split(" ");
    assert.equal(words.length, count);
    for (const w of words) assert.ok(BIP39_ENGLISH_WORDS.includes(w));
  }
  await assert.rejects(() => generateMnemonic(13), /12 or 24/);
});

test("address derivation is deterministic and bech32-style", async () => {
  const m = await generateMnemonic(24);
  const seed = await mnemonicToSeed(m);
  const a = await deriveRfofAddress(seed);
  const b = await deriveRfofAddress(await mnemonicToSeed(m));
  assert.equal(a, b);
  assert.match(a, /^rfof1[a-z2-7]+$/);
  assert.equal(a.length, 44);
});

test("phrase encryption roundtrips and rejects wrong passwords", async () => {
  const m = await generateMnemonic(12);
  const envelope = await encryptPhrase("correct horse battery", m);
  assert.equal(envelope.cipher, "AES-256-GCM");
  assert.equal(fromB64(envelope.iv).length, 12);
  assert.ok(!JSON.stringify(envelope).includes(m.split(" ")[0]));
  assert.equal(await decryptPhrase("correct horse battery", envelope), m);
  await assert.rejects(() => decryptPhrase("wrong password", envelope));
});
