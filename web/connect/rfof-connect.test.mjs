import test from "node:test";
import assert from "node:assert/strict";
import {
  createRfofConnect,
  maskFor,
  memoryStorage,
  SESSION_KEY,
} from "./rfof-connect.js";

function mockNode() {
  const calls = [];
  const users = new Map();
  const sessions = new Map();
  let counter = 0;
  async function handler(url, options = {}) {
    calls.push({ url, options });
    const urlObj = new URL(url);
    const route = urlObj.pathname;
    const body = options.body ? JSON.parse(options.body) : {};
    if (route === "/api/account/register") {
      if (users.has(body.username)) return { ok: false, status: 409, text: async () => JSON.stringify({ error: "conflict" }) };
      users.set(body.username, body.password);
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
    }
    if (route === "/api/account/login") {
      if (users.get(body.username) !== body.password) {
        return { ok: false, status: 401, text: async () => JSON.stringify({ error: "invalid" }) };
      }
      const token = "sess-" + (++counter);
      sessions.set(token, body.username);
      return { ok: true, status: 200, text: async () => JSON.stringify({ token, username: body.username }) };
    }
    if (route === "/api/account/logout") {
      sessions.delete(options.headers["x-rfof-session"]);
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
    }
    if (route === "/api/account/me") {
      const token = options.headers["x-rfof-session"];
      const user = sessions.get(token);
      if (!user) return { ok: false, status: 401, text: async () => JSON.stringify({ error: "unauthorized" }) };
      return { ok: true, status: 200, text: async () => JSON.stringify({ account: user }) };
    }
    if (route === "/api/chaininfo") {
      return { ok: true, status: 200, text: async () => JSON.stringify({ height: 42 }) };
    }
    if (route.startsWith("/api/balance/")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: decodeURIComponent(route.split("/")[3]), balance: 7 }) };
    }
    return { ok: false, status: 404, text: async () => JSON.stringify({ error: "not_found" }) };
  }
  return { handler, calls, sessions };
}

test("maskFor is stable, prefixed and hex-only", async () => {
  const a = await maskFor("user-123");
  const b = await maskFor("user-123");
  const c = await maskFor("someone-else");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^rfof-[0-9a-f]{12}$/);
});

test("ensureSession registers then logs in and stores the unified session", async () => {
  const node = mockNode();
  const storage = memoryStorage();
  const rc = createRfofConnect({ nodeUrl: "https://node.example.com", storage, fetchImpl: node.handler });
  const out = await rc.ensureSession({ identity: "user-123" });
  assert.equal(out.plugged, true);
  assert.match(out.user, /^rfof-[0-9a-f]{12}$/);
  assert.ok(out.session.startsWith("sess-"));
  const stored = JSON.parse(storage.getItem(SESSION_KEY));
  assert.equal(stored.session, out.session);
  assert.equal(node.calls[0].url, "https://node.example.com/api/account/register");
  assert.equal(node.calls[1].url, "https://node.example.com/api/account/login");
  const sentBody = JSON.parse(node.calls[1].options.body);
  assert.equal(sentBody.username, out.user);
  assert.ok(sentBody.password.length >= 32);
  assert.notEqual(sentBody.password, "user-123");
});

test("existing account (409) still ends in a fresh session", async () => {
  const node = mockNode();
  const storage = memoryStorage();
  const rc = createRfofConnect({ nodeUrl: "https://node.example.com", storage, fetchImpl: node.handler });
  await rc.ensureSession({ identity: "user-123" });
  const again = await rc.ensureSession({ identity: "user-123" });
  assert.equal(again.plugged, true);
  const registerCalls = node.calls.filter(c => c.url.endsWith("/register")).length;
  assert.equal(registerCalls, 2);
});

test("call sends the unified session header only on auth sockets and works without it", async () => {
  const node = mockNode();
  const storage = memoryStorage();
  const rc = createRfofConnect({ nodeUrl: "https://node.example.com", storage, fetchImpl: node.handler });
  await rc.ensureSession({ identity: "user-123" });
  const info = await rc.call("chaininfo");
  assert.equal(info.data.height, 42);
  const me = await rc.call("accountMe");
  assert.equal(me.data.account, "rfof-" + (await maskFor("user-123")).slice(5));
  const meCall = node.calls.find(c => c.url.endsWith("/api/account/me"));
  const chainCall = node.calls.find(c => c.url.endsWith("/api/chaininfo"));
  assert.ok(meCall && chainCall);
  assert.equal(meCall.options.headers["x-rfof-session"], JSON.parse(storage.getItem(SESSION_KEY)).session);
  assert.equal("x-rfof-session" in chainCall.options.headers, false);
});

test("call substitutes path params encoded and reports missing params", async () => {
  const node = mockNode();
  const storage = memoryStorage();
  const rc = createRfofConnect({ nodeUrl: "https://node.example.com", storage, fetchImpl: node.handler });
  await rc.ensureSession({ identity: "user-123" });
  const balance = await rc.call("balance", { params: { id: "anon/x y" } });
  assert.equal(balance.data.balance, 7);
  const last = node.calls[node.calls.length - 1];
  assert.ok(last.url.endsWith("/api/balance/anon%2Fx%20y"));
  const bad = await rc.call("balance", {});
  assert.equal(bad.status, 400);
  assert.equal(bad.data.error, "param_missing");
});

test("logout invalidates the stored session server-side and locally", async () => {
  const node = mockNode();
  const storage = memoryStorage();
  const rc = createRfofConnect({ nodeUrl: "https://node.example.com", storage, fetchImpl: node.handler });
  await rc.ensureSession({ identity: "user-123" });
  const token = JSON.parse(storage.getItem(SESSION_KEY)).session;
  await rc.logout();
  assert.equal(storage.getItem(SESSION_KEY), null);
  assert.ok(!node.sessions.has(token));
});

test("box mode proxies every call through the cable box", async () => {
  const node = mockNode();
  const storage = memoryStorage();
  const seen = [];
  const boxFetch = async (url, options) => {
    seen.push({ url, options });
    const body = JSON.parse(options.body);
    const inner = await node.handler("https://node.example.com" + socketPath(body.socket, body.params), {
      method: body.session ? "POST" : "GET",
      headers: body.session ? { "x-rfof-session": body.session } : {},
      body: body.body && Object.keys(body.body).length ? JSON.stringify(body.body) : undefined,
    });
    return inner;
  };
  const rc = createRfofConnect({ boxUrl: "https://box.example.com", storage, fetchImpl: boxFetch });
  const out = await rc.ensureSession({ identity: "user-123" });
  assert.equal(out.plugged, true);
  assert.equal(seen.every(c => c.url === "https://box.example.com/api/rfof"), true);
  const first = JSON.parse(seen[0].options.body);
  assert.equal(first.action, "call");
  assert.equal(first.socket, "register");
});

function socketPath(socketId, params = {}) {
  const paths = {
    register: "/api/account/register",
    login: "/api/account/login",
    logout: "/api/account/logout",
    accountLogout: "/api/account/logout",
    chaininfo: "/api/chaininfo",
    balance: "/api/balance/" + encodeURIComponent(params.id || ""),
  };
  return paths[socketId] || "/api/unknown";
}
