import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { RfofClient, RfofApiError } from "../src/client.js";

function startMockServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/api/account/register" && req.method === "POST") {
          res.statusCode = 201;
          res.end(JSON.stringify({ username: JSON.parse(body).username }));
        } else if (req.url === "/api/account/login" && req.method === "POST") {
          const { username, password } = JSON.parse(body);
          if (password === "secret-pass") {
            res.end(JSON.stringify({ token: "tok-1", username }));
          } else {
            res.statusCode = 401;
            res.end(JSON.stringify({ error: "invalid credentials" }));
          }
        } else if (req.url === "/api/account/me") {
          if (req.headers["x-rfof-session"] === "tok-1") {
            res.end(JSON.stringify({ username: "alice" }));
          } else {
            res.statusCode = 401;
            res.end(JSON.stringify({ error: "missing session" }));
          }
        } else if (req.url === "/api/storage/store") {
          res.end(JSON.stringify({ received: JSON.parse(body) }));
        } else if (req.url === "/api/transfer" && req.method === "POST") {
          const { from, to, amount } = JSON.parse(body);
          if (from === "alice" && to === "bob" && amount > 0) {
            res.end(JSON.stringify({ from, to, amount, height: 2 }));
          } else {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "chain: insufficient balance" }));
          }
        } else if (req.url === "/api/history/bob" && req.method === "GET") {
          res.end(JSON.stringify({ account: "bob", count: 1, events: [{ height: 2, direction: "in", counterparty: "alice", amount: 5 }] }));
        } else if (req.url === "/api/blocks") {
          res.statusCode = 429;
          res.end(JSON.stringify({ error: "too many attempts, try again later" }));
        } else {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "not found" }));
        }
      });
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

test("client registers, logs in, sends the session header and encodes data", async () => {
  const { server, port } = await startMockServer();
  try {
    const client = new RfofClient({ baseUrl: `http://127.0.0.1:${port}` });
    const reg = await client.register("alice", "secret-pass");
    assert.equal(reg.username, "alice");
    await client.login("alice", "secret-pass");
    assert.equal(client.token, "tok-1");
    const me = await client.me();
    assert.equal(me.username, "alice");
    const stored = await client.storageStore({ owner: "alice", data: "Hallo RFOF" });
    assert.equal(stored.received.data, "SGFsbG8gUkZPRg==");
    assert.equal(stored.received.owner, "alice");
    const err = await client.blocks().catch((e) => e);
    assert.ok(err instanceof RfofApiError);
    assert.equal(err.status, 429);
  } finally {
    server.close();
  }
});

test("client sends transfers and reads history", async () => {
  const { server, port } = await startMockServer();
  try {
    const client = new RfofClient({ baseUrl: `http://127.0.0.1:${port}` });
    const tx = await client.transfer({ from: "alice", to: "bob", amount: 5 });
    assert.equal(tx.height, 2);
    const hist = await client.history("bob");
    assert.equal(hist.count, 1);
    assert.equal(hist.events[0].direction, "in");
    await assert.rejects(
      () => client.transfer({ from: "alice", to: "bob", amount: 0 }),
      RfofApiError
    );
  } finally {
    server.close();
  }
});
