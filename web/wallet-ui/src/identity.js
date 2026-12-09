const SESSION_STORE = "rfof.offchain.session";
const WALLET_STORE = "rfof.wallet.v1";

export function sessionAccount() {
  return sessionStorage.getItem(SESSION_STORE) || "";
}

export function sessionToken() {
  return sessionStorage.getItem("rfof.offchain.token") || "";
}

export function clearSession() {
  sessionStorage.removeItem(SESSION_STORE);
  sessionStorage.removeItem("rfof.offchain.token");
}

export function deviceKey() {
  const account = sessionAccount();
  if (!account) return "";
  return localStorage.getItem("rfof.wallet.devicekey." + account) || "";
}

export function loadWalletRecords() {
  try {
    const raw = JSON.parse(localStorage.getItem(WALLET_STORE + "." + sessionAccount())) || null;
    if (!raw) return { "12": null, "24": null };
    if (raw.data && raw.iv) return { "12": null, "24": raw };
    return { "12": raw["12"] || null, "24": raw["24"] || null };
  } catch (err) {
    return { "12": null, "24": null };
  }
}

export function saveWalletRecords(records) {
  const payload = {};
  if (records["12"]) payload["12"] = records["12"];
  if (records["24"]) payload["24"] = records["24"];
  localStorage.setItem(WALLET_STORE + "." + sessionAccount(), JSON.stringify(payload));
}

function fromB64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

async function aesKey(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 210000 },
    key,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
}

export async function decryptPhrase(password, record) {
  const cryptoKey = await aesKey(password, fromB64(record.salt));
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(record.iv) },
    cryptoKey,
    fromB64(record.data)
  );
  return new TextDecoder().decode(data);
}
