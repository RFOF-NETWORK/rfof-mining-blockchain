import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sha512,
  signHmac,
  verifyHmac,
  generateSigningKeys,
  signData,
  verifyData,
  generateEncryptionKeys,
  encryptAsymmetric,
  decryptAsymmetric,
  sealTo,
  openSeal,
  toB64,
} from "../src/crypto.js";

test("SHA-512 digests are 64 bytes and deterministic", async () => {
  const data = new TextEncoder().encode("Hallo RFOF");
  const a = await sha512(data);
  const b = await sha512(data);
  assert.equal(a.length, 64);
  assert.deepEqual(a, b);
});

test("HMAC-SHA256 signs and rejects tampered data", async () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const data = new TextEncoder().encode("message auth");
  const sig = await signHmac(key, data);
  assert.equal(sig.length, 32);
  assert.ok(await verifyHmac(key, data, sig));
  const tampered = new TextEncoder().encode("message autt");
  assert.ok(!(await verifyHmac(key, tampered, sig)));
  assert.ok(!(await verifyHmac(key, data, sig.slice(0, 31))));
});

test("ECDSA P-256 signs and verifies messages", async () => {
  const { privateKey, publicKey } = await generateSigningKeys();
  const data = new TextEncoder().encode("tx payload");
  const sig = await signData(privateKey, data);
  assert.ok(await verifyData(publicKey, data, sig));
  const other = new TextEncoder().encode("tx payloae");
  assert.ok(!(await verifyData(publicKey, other, sig)));
});

test("RSA-OAEP-3072 encrypts only for the key holder", async () => {
  const { privateKey, publicKey } = await generateEncryptionKeys();
  const data = new TextEncoder().encode("geheime nachricht");
  const cipher = new Uint8Array(await encryptAsymmetric(publicKey, data));
  assert.deepEqual(new Uint8Array(await decryptAsymmetric(privateKey, cipher)), data);
});

test("sealed box (ECDH P-256 + HKDF + AES-256-GCM) roundtrips", async () => {
  const { privateKey, publicKey } = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey", "deriveBits"]
  );
  const data = new TextEncoder().encode("off-chain sealed message");
  const sealed = await sealTo(publicKey, data);
  assert.equal(sealed.kdf, "ECDH-P256-HKDF-SHA256");
  assert.equal(sealed.cipher, "AES-256-GCM");
  assert.ok(!JSON.stringify(sealed).includes(toB64(data)));
  assert.deepEqual(await openSeal(privateKey, sealed), data);
});
