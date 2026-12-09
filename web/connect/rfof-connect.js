// RFOF Connect — the universal plug for every RFOF-NETWORK frontend.
// Any static site (GitHub Pages, Vercel, Telegram Mini App) can include this
// dependency-free module to plug into the rfof-mining-blockchain node:
// register + login with a derived mask name, one unified session
// (X-RFOF-Session), logout, and calls against all 16 ABI endpoints —
// directly against the node or proxied through a TGRAM cable box.
// No secrets: only a locally generated random device password is kept in
// storage, never a reused or user-chosen password.
export const SESSION_KEY = "rfof.connect.v1";
export const PASSWORD_KEY = "rfof.connect.pw.v1";
export const SESSION_TTL_MS = 24 * 3600 * 1000;

export const RFOF_SOCKETS = Object.freeze([
  { id: "register", label: "Account registrieren", group: "Account", method: "POST", path: "/api/account/register", auth: false },
  { id: "login", label: "Account-Login", group: "Account", method: "POST", path: "/api/account/login", auth: false },
  { id: "accountMe", label: "Session-Profil", group: "Account", method: "GET", path: "/api/account/me", auth: true },
  { id: "accountLogout", label: "Session beenden", group: "Account", method: "POST", path: "/api/account/logout", auth: true },
  { id: "oauth", label: "OAuth-Callback (GitHub/Telegram)", group: "Account", method: "POST", path: "/api/account/oauth", auth: false },
  { id: "chaininfo", label: "Chain-Infos", group: "Chain", method: "GET", path: "/api/chaininfo", auth: false },
  { id: "blocks", label: "Blockliste", group: "Chain", method: "GET", path: "/api/blocks", auth: false },
  { id: "balance", label: "Kontostand", group: "Chain", method: "GET", path: "/api/balance/{id}", auth: false },
  { id: "mine", label: "Block minen (PoWS)", group: "Mining", method: "POST", path: "/api/mine", auth: false },
  { id: "stake", label: "Stake setzen", group: "Mining", method: "POST", path: "/api/stake", auth: false },
  { id: "storageStore", label: "Cell speichern", group: "Storage", method: "POST", path: "/api/storage/store", auth: false },
  { id: "storageRent", label: "Cell-Miete verlängern", group: "Storage", method: "POST", path: "/api/storage/rent", auth: false },
  { id: "storageProve", label: "Verfügbarkeitsbeweis (PoST)", group: "Storage", method: "POST", path: "/api/storage/prove", auth: false },
  { id: "storageList", label: "Gespeicherte Cells", group: "Storage", method: "GET", path: "/api/storage/list", auth: false },
  { id: "transfer", label: "RFOF-Transfer (OpTransfer)", group: "Token", method: "POST", path: "/api/transfer", auth: true },
  { id: "history", label: "Transfer-Historie", group: "Token", method: "GET", path: "/api/history/{id}", auth: false },
]);

const SOCKET_BY_ID = new Map(RFOF_SOCKETS.map(s => [s.id, s]));

export function memoryStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
  };
}

function subtle() {
  const api = globalThis.crypto;
  if (!api || !api.subtle) throw new Error("webcrypto_unavailable");
  return api;
}

function bytesToHex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

export async function maskFor(identity) {
  const data = new TextEncoder().encode(String(identity ?? ""));
  const digest = await subtle().subtle.digest("SHA-256", data);
  return "rfof-" + bytesToHex(new Uint8Array(digest).slice(0, 6));
}

async function devicePassword(storage) {
  let pw = storage.getItem(PASSWORD_KEY);
  if (!pw) {
    const bytes = new Uint8Array(32);
    subtle().getRandomValues(bytes);
    pw = bytesToHex(bytes);
    storage.setItem(PASSWORD_KEY, pw);
  }
  return pw;
}

function extractToken(data) {
  return (data && (data.token || data.session || data.sessionToken)) || "";
}

export function createRfofConnect({
  nodeUrl = "",
  boxUrl = "",
  storage = null,
  fetchImpl = null,
  timeoutMs = 8000,
} = {}) {
  const store = storage || globalThis.localStorage || memoryStorage();
  const doFetch = fetchImpl || globalThis.fetch.bind(globalThis);
  const base = String(nodeUrl || "").trim().replace(/\/+$/, "");
  const box = String(boxUrl || "").trim().replace(/\/+$/, "");

  function readSession() {
    try {
      const raw = JSON.parse(store.getItem(SESSION_KEY) || "null");
      return raw && raw.session && Date.now() < Number(raw.exp) ? raw : null;
    } catch {
      return null;
    }
  }

  async function request(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await doFetch(url, { ...options, signal: controller.signal });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 2000) }; }
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      return { ok: false, status: 0, data: { error: err && err.name === "AbortError" ? "timeout" : "network" } };
    } finally {
      clearTimeout(timer);
    }
  }

  async function socketCall(socketId, { params = {}, body = {}, session = "" } = {}) {
    const socket = SOCKET_BY_ID.get(socketId);
    if (!socket) return { ok: false, status: 404, data: { error: "socket_unknown" } };
    if (box) {
      return request(box + "/api/rfof", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "call", socket: socketId, params, body, session }),
      });
    }
    if (!base) return { ok: false, status: 503, data: { error: "not_configured" } };
    const missing = [];
    const path = socket.path.replace(/\{(\w+)\}/g, (_, key) => {
      const value = params[key] === undefined || params[key] === null ? "" : String(params[key]);
      if (!value) missing.push(key);
      return encodeURIComponent(value);
    });
    if (missing.length) {
      return { ok: false, status: 400, data: { error: "param_missing", params: missing } };
    }
    const headers = { "content-type": "application/json" };
    if (socket.auth && session) headers["x-rfof-session"] = String(session).slice(0, 256);
    return request(base + path, {
      method: socket.method,
      headers,
      body: socket.method === "POST" ? JSON.stringify(body) : undefined,
    });
  }

  async function ensureSession({ identity, password = "" } = {}) {
    if (!base && !box) return { plugged: false, reason: "not_configured" };
    const mask = await maskFor(identity);
    const pw = password || (await devicePassword(store));
    const reg = await socketCall("register", { body: { username: mask, password: pw } });
    if (!reg.ok && reg.status !== 409 && reg.status !== 0) {
      return { plugged: false, reason: "register_failed", status: reg.status };
    }
    const login = await socketCall("login", { body: { username: mask, password: pw } });
    const token = login.ok ? extractToken(login.data) : "";
    if (!token) return { plugged: false, reason: "login_failed", status: login.status };
    const record = { user: mask, session: token, exp: Date.now() + SESSION_TTL_MS };
    store.setItem(SESSION_KEY, JSON.stringify(record));
    return { plugged: true, user: mask, ...record };
  }

  async function logout() {
    const current = readSession();
    if (current) {
      await socketCall("accountLogout", { session: current.session }).catch(() => {});
    }
    store.removeItem(SESSION_KEY);
  }

  return {
    sockets: RFOF_SOCKETS,
    isConfigured: () => Boolean(base || box),
    getSession: readSession,
    ensureSession,
    logout,
    call: (socketId, args = {}) => {
      const current = readSession();
      return socketCall(socketId, { ...args, session: current ? current.session : args.session || "" });
    },
  };
}
