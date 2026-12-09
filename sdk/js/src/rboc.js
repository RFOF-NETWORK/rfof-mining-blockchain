import { fromHex, toHex } from "./crypto.js";

export const RBOC_MAGIC = [0x52, 0x42, 0x4f, 0x43];
export const MAX_DATA_SIZE = 1023;
export const MAX_REFS = 4;

export class Cell {
  constructor(data, refs = []) {
    if (!(data instanceof Uint8Array)) {
      throw new Error("cell data must be Uint8Array");
    }
    if (data.length > MAX_DATA_SIZE) {
      throw new Error(`cell: data exceeds ${MAX_DATA_SIZE} bytes`);
    }
    if (refs.length > MAX_REFS) {
      throw new Error(`cell: more than ${MAX_REFS} references`);
    }
    for (const r of refs) {
      if (!(r instanceof Cell)) throw new Error("cell: refs must be Cells");
    }
    this.data = Uint8Array.from(data);
    this.refs = refs;
  }

  static fromText(text, refs = []) {
    return new Cell(new TextEncoder().encode(text), refs);
  }

  text() {
    return new TextDecoder().decode(this.data);
  }
}

function structuralKey(cell) {
  return JSON.stringify([
    toHex(cell.data),
    ...cell.refs.map((r) => structuralKey(r)),
  ]);
}

function collect(cell, order, index) {
  const key = structuralKey(cell);
  if (index.has(key)) return index.get(key);
  const idx = order.length;
  order.push(cell);
  index.set(key, idx);
  for (const r of cell.refs) collect(r, order, index);
  return idx;
}

function appendU32(buf, v) {
  buf.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}

function readU32(bytes, pos) {
  return (
    ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0
  );
}

export function encodeCell(cell) {
  const order = [];
  const index = new Map();
  collect(cell, order, index);
  const buf = [...RBOC_MAGIC];
  appendU32(buf, order.length);
  for (const c of order) {
    appendU32(buf, c.data.length);
    buf.push(...c.data);
    buf.push(c.refs.length);
    for (const r of c.refs) appendU32(buf, index.get(structuralKey(r)));
  }
  return Uint8Array.from(buf);
}

export function decodeCell(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new Error("rboc: input must be Uint8Array");
  }
  if (bytes.length < 8) throw new Error("rboc: truncated bag");
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== RBOC_MAGIC[i]) throw new Error("rboc: bad magic");
  }
  const count = readU32(bytes, 4);
  if (count === 0 || count > bytes.length) {
    throw new Error("rboc: truncated bag");
  }
  let pos = 8;
  const cells = [];
  const refLists = [];
  for (let i = 0; i < count; i++) {
    if (pos + 4 > bytes.length) throw new Error("rboc: truncated bag");
    const dataLen = readU32(bytes, pos);
    pos += 4;
    if (pos + dataLen + 1 > bytes.length) throw new Error("rboc: truncated bag");
    const data = bytes.slice(pos, pos + dataLen);
    pos += dataLen;
    const refCount = bytes[pos];
    pos += 1;
    if (refCount > MAX_REFS) throw new Error(`cell: more than ${MAX_REFS} references`);
    const refs = [];
    for (let j = 0; j < refCount; j++) {
      if (pos + 4 > bytes.length) throw new Error("rboc: truncated bag");
      refs.push(readU32(bytes, pos));
      pos += 4;
    }
    cells.push(new Cell(data));
    refLists.push(refs);
  }
  for (let i = 0; i < cells.length; i++) {
    for (const idx of refLists[i]) {
      if (idx >= cells.length) throw new Error("rboc: reference index out of bounds");
      cells[i].refs.push(cells[idx]);
    }
  }
  return cells[0];
}

async function nodeSha3() {
  try {
    const { createHash } = await import("node:crypto");
    return (bytes) => new Uint8Array(createHash("sha3-256").update(bytes).digest());
  } catch (err) {
    return null;
  }
}

let cachedSha3;

export async function sha3_256(bytes) {
  if (!cachedSha3) cachedSha3 = await nodeSha3();
  if (!cachedSha3) {
    throw new Error(
      "sha3-256 unavailable: inject an implementation via cellHash(cell, sha3) in browser environments"
    );
  }
  return cachedSha3(bytes);
}

function appendU32Into(parts, v) {
  parts.push(new Uint8Array([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]));
}

async function computeHash(c, sha3) {
  const refHashes = [];
  for (const r of c.refs) refHashes.push(await computeHash(r, sha3));
  const parts = [];
  appendU32Into(parts, c.data.length);
  parts.push(c.data);
  appendU32Into(parts, c.refs.length);
  for (const rh of refHashes) parts.push(rh);
  const total = parts.reduce((n, p) => n + p.length, 0);
  const merged = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    merged.set(p, off);
    off += p.length;
  }
  return sha3(merged);
}

export async function cellHash(cell, sha3 = sha3_256) {
  return computeHash(cell, sha3);
}

export function cellHashToHex(hashBytes) {
  return toHex(hashBytes);
}

export function hexToCellAddress(hex) {
  return fromHex(hex);
}
