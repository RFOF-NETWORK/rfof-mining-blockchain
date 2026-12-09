import { BIP39_ENGLISH_WORDS } from "./bip39-english.js";

export const KDF_ITERATIONS = 210000;
export const BIP39_SEED_ITERATIONS = 2048;

export function toB64(bytes) {
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

export function fromB64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

export function toHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function fromHex(hex) {
  if (hex.length % 2 !== 0) throw new Error("hex string must have even length");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBits(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(2).padStart(8, "0"))
    .join("");
}

const B32 = "abcdefghijklmnopqrstuvwxyz234567";

export function base32(bytes) {
  let bits = bytesToBits(bytes);
  while (bits.length % 5) bits += "0";
  return bits.match(/.{5}/g).map((chunk) => B32[parseInt(chunk, 2)]).join("");
}

export async function generateMnemonic(wordCount = 24) {
  if (wordCount !== 12 && wordCount !== 24) {
    throw new Error("wordCount must be 12 or 24");
  }
  const entropyLen = wordCount === 12 ? 16 : 32;
  const entropy = crypto.getRandomValues(new Uint8Array(entropyLen));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", entropy));
  const checksumBits = (entropyLen * 8) / 32;
  const bits = bytesToBits(entropy) + bytesToBits(digest).slice(0, checksumBits);
  return bits
    .match(/.{11}/g)
    .map((chunk) => BIP39_ENGLISH_WORDS[parseInt(chunk, 2)])
    .join(" ");
}

export async function mnemonicToSeed(mnemonic, passphrase = "") {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(mnemonic),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-512",
        salt: new TextEncoder().encode("mnemonic" + passphrase),
        iterations: BIP39_SEED_ITERATIONS,
      },
      key,
      512
    )
  );
}

export async function deriveSubkey(seed, label) {
  const key = await crypto.subtle.importKey("raw", seed, "HKDF", false, [
    "deriveBits",
  ]);
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: new Uint8Array(0),
        info: new TextEncoder().encode(label),
      },
      key,
      256
    )
  );
}

export async function deriveRfofAddress(seed) {
  const subkey = await deriveSubkey(seed, "RFOF/address/v1");
  const payload = subkey.slice(0, 20);
  const checksum = new Uint8Array(
    await crypto.subtle.digest("SHA-256", payload)
  ).slice(0, 4);
  return "rfof1" + base32(payload) + base32(checksum);
}

export async function walletAesKey(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: KDF_ITERATIONS },
    key,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptPhrase(password, mnemonic) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await walletAesKey(password, salt);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(mnemonic)
  );
  return {
    v: 1,
    kdf: "PBKDF2-HMAC-SHA256-210000",
    cipher: "AES-256-GCM",
    salt: toB64(salt),
    iv: toB64(iv),
    data: toB64(new Uint8Array(data)),
  };
}

export async function decryptPhrase(password, envelope) {
  const key = await walletAesKey(password, fromB64(envelope.salt));
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(envelope.iv) },
    key,
    fromB64(envelope.data)
  );
  return new TextDecoder().decode(data);
}

export async function sha512(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-512", bytes));
}

export async function signHmac(keyBytes, data) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}

export async function verifyHmac(keyBytes, data, signature) {
  const expected = await signHmac(keyBytes, data);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ signature[i];
  return diff === 0;
}

export async function generateSigningKeys() {
  return crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
}

export async function signData(privateKey, data) {
  return new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, data)
  );
}

export async function verifyData(publicKey, data, signature) {
  return crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    signature,
    data
  );
}

export async function encryptAsymmetric(publicKey, data) {
  return crypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    publicKey,
    data
  );
}

export async function decryptAsymmetric(privateKey, cipher) {
  return crypto.subtle.decrypt(
    { name: "RSA-OAEP" },
    privateKey,
    cipher
  );
}

export async function generateEncryptionKeys() {
  return crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 3072,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"]
  );
}

export async function sealTo(recipientPublicKey, data) {
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey", "deriveBits"]
  );
  const aes = await deriveSealKey(ephemeral.privateKey, recipientPublicKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, data)
  );
  return {
    v: 1,
    kdf: "ECDH-P256-HKDF-SHA256",
    cipher: "AES-256-GCM",
    ephemeralPublicKey: toB64(
      new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey))
    ),
    iv: toB64(iv),
    data: toB64(cipher),
  };
}

export async function openSeal(recipientPrivateKey, sealed) {
  const ephemeralPublicKey = await crypto.subtle.importKey(
    "raw",
    fromB64(sealed.ephemeralPublicKey),
    { name: "ECDH", namedCurve: "P-256" },
    true,
    []
  );
  const aes = await deriveSealKey(recipientPrivateKey, ephemeralPublicKey);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(sealed.iv) },
    aes,
    fromB64(sealed.data)
  );
  return new Uint8Array(plain);
}

async function deriveSealKey(privateKey, peerPublicKey) {
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: peerPublicKey },
    privateKey,
    256
  );
  const hkdf = await crypto.subtle.importKey("raw", shared, "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(0),
      info: new TextEncoder().encode("RFOF/seal/v1"),
    },
    hkdf,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
