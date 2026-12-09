import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  OP,
  TOKENOMICS,
  STORAGE_CONTRACT,
  rentPrice,
} from "../src/abi.js";
import { MAX_DATA_SIZE, MAX_REFS } from "../src/rboc.js";

const abi = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../abi/rfof-abi.json"), "utf8")
);

test("ABI JSON matches the SDK constants", () => {
  const kinds = Object.fromEntries(abi.ops.map((o) => [o.name, o.kind]));
  assert.equal(kinds.store, OP.STORE);
  assert.equal(kinds.rent, OP.RENT);
  assert.equal(kinds.register, OP.REGISTER);
  assert.equal(abi.cell.maxDataSize, MAX_DATA_SIZE);
  assert.equal(abi.cell.maxRefs, MAX_REFS);
  assert.equal(abi.tokenomics.rentPricePerCell, TOKENOMICS.RENT_PRICE_PER_CELL);
  for (const msg of Object.keys(STORAGE_CONTRACT.messages)) {
    assert.ok(abi.contracts[0].messages[msg], `contract message ${msg} missing in ABI JSON`);
  }
});

test("rentPrice uses Go integer semantics", () => {
  assert.equal(rentPrice(100), 10);
  assert.equal(rentPrice(150), 15);
  assert.equal(rentPrice(99), 9);
  assert.equal(rentPrice(0), 0);
});
