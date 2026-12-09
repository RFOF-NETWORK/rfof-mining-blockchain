import { test } from "node:test";
import assert from "node:assert/strict";
import { Cell, encodeCell, decodeCell, cellHash, cellHashToHex } from "../src/rboc.js";

const GO_VECTOR_HEX =
  "52424f430000000200000009726f6f74206461746101000000010000000c6c656166207061796c6f616400";
const GO_ROOT_HASH = "16915037dd711c29c29c15495c6ef5589daf3ee8b4e4575fed1857c984db0e9a";
const GO_LEAF_HASH = "81cbad9ee3dfc70cf3eb3dbe40164f26ce0a5da166c7f6b73bf70b1a5faac58f";

function goVectorCell() {
  return Cell.fromText("root data", [Cell.fromText("leaf payload")]);
}

test("decodeCell matches the Go reference byte stream", () => {
  const bytes = Uint8Array.from(
    GO_VECTOR_HEX.match(/.{2}/g).map((b) => parseInt(b, 16))
  );
  const root = decodeCell(bytes);
  assert.equal(root.text(), "root data");
  assert.equal(root.refs.length, 1);
  assert.equal(root.refs[0].text(), "leaf payload");
});

test("encodeCell reproduces the Go reference bytes", () => {
  const encoded = encodeCell(goVectorCell());
  assert.equal(
    Array.from(encoded)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""),
    GO_VECTOR_HEX
  );
});

test("cellHash matches Go sha3-256 hashes", async () => {
  const root = goVectorCell();
  assert.equal(cellHashToHex(await cellHash(root)), GO_ROOT_HASH);
  assert.equal(cellHashToHex(await cellHash(root.refs[0])), GO_LEAF_HASH);
});

test("decode rejects bad magic and truncated data", () => {
  assert.throws(() => decodeCell(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /bad magic/);
  assert.throws(() => decodeCell(new Uint8Array([0x52, 0x42, 0x4f, 0x43])), /truncated/);
});

test("roundtrip with shared child keeps structure", () => {
  const shared = Cell.fromText("shared");
  const a = Cell.fromText("a", [shared]);
  const b = Cell.fromText("b", [shared]);
  const root = Cell.fromText("root", [a, b]);
  const decoded = decodeCell(encodeCell(root));
  assert.equal(decoded.text(), "root");
  assert.equal(decoded.refs[0].refs[0].text(), "shared");
  assert.equal(decoded.refs[1].refs[0].text(), "shared");
});
