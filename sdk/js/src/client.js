export class RfofApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "RfofApiError";
    this.status = status;
  }
}

function textToBase64(text) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

export class RfofClient {
  constructor({ baseUrl = "", token = null, fetchImpl = globalThis.fetch } = {}) {
    if (typeof fetchImpl !== "function") {
      throw new Error("RfofClient: no fetch implementation available");
    }
    this.baseUrl = String(baseUrl).replace(/\/$/, "");
    this.token = token;
    this.fetch = fetchImpl;
  }

  setToken(token) {
    this.token = token;
  }

  headers(extra = {}) {
    const headers = { "Content-Type": "application/json", ...extra };
    if (this.token) headers["X-RFOF-Session"] = this.token;
    return headers;
  }

  async request(method, path, body) {
    const res = await this.fetch(this.baseUrl + path, {
      method,
      headers: this.headers(),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new RfofApiError(res.status, data.error || res.statusText);
    }
    return data;
  }

  async register(username, password) {
    return this.request("POST", "/api/account/register", { username, password });
  }

  async login(username, password) {
    const data = await this.request("POST", "/api/account/login", {
      username,
      password,
    });
    if (data.token) this.token = data.token;
    return data;
  }

  me() {
    return this.request("GET", "/api/account/me");
  }

  async logout() {
    const data = await this.request("POST", "/api/account/logout");
    this.token = null;
    return data;
  }

  chainInfo() {
    return this.request("GET", "/api/chaininfo");
  }

  blocks() {
    return this.request("GET", "/api/blocks");
  }

  balance(accountId) {
    return this.request("GET", "/api/balance/" + encodeURIComponent(accountId));
  }

  mine(account) {
    return this.request("POST", "/api/mine", { account });
  }

  stake(account, amount) {
    return this.request("POST", "/api/stake", { account, amount });
  }

  storageStore({ owner, data, blocks = 0 }) {
    const payload =
      typeof data === "string" ? textToBase64(data) : BufferlessToB64(data);
    return this.request("POST", "/api/storage/store", {
      owner,
      data: payload,
      blocks,
    });
  }

  storageRent({ owner, address, blocks }) {
    return this.request("POST", "/api/storage/rent", { owner, address, blocks });
  }

  storageProve({ address, seed }) {
    return this.request("POST", "/api/storage/prove", { address, seed });
  }

  storageList() {
    return this.request("GET", "/api/storage/list");
  }

  transfer({ from, to, amount }) {
    return this.request("POST", "/api/transfer", { from, to, amount });
  }

  history(accountId) {
    return this.request("GET", "/api/history/" + encodeURIComponent(accountId));
  }
}

function BufferlessToB64(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
