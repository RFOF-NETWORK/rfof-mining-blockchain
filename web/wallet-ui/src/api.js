export async function api(path, options) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

export async function chainInfo() {
  return api("/api/chaininfo");
}

export async function blocks() {
  return api("/api/blocks");
}

export async function cells() {
  return api("/api/storage/list");
}

export function encodeText(text) {
  return btoa(unescape(encodeURIComponent(text)));
}

export async function storeCell(owner, text, blocks) {
  return api("/api/storage/store", {
    method: "POST",
    body: JSON.stringify({ owner, data: encodeText(text), blocks }),
  });
}

export async function rentCell(owner, address, blocks) {
  return api("/api/storage/rent", {
    method: "POST",
    body: JSON.stringify({ owner, address, blocks }),
  });
}

export async function proveCell(address, seed) {
  return api("/api/storage/prove", {
    method: "POST",
    body: JSON.stringify({ address, seed }),
  });
}
