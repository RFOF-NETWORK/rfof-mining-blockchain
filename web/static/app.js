const $ = (sel) => document.querySelector(sel);

async function api(path, options) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

function show(el, text, ok) {
  el.textContent = text;
  el.className = "result " + (ok ? "ok" : "err");
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function refreshChainInfo() {
  try {
    const info = await api("/api/chaininfo");
    $("#chaininfo").textContent =
      `height ${info.height} · difficulty ${info.difficulty} · ` +
      `cells ${info.cells} · fund ${info.ecosystemFund} RFOF · ` +
      `burned ${info.burned} RFOF · validators ${info.validators}`;
  } catch (err) {
    $("#chaininfo").textContent = "Node nicht erreichbar: " + err.message;
  }
}

function fillList(el, emptyText, buildEntries) {
  el.textContent = "";
  const entries = buildEntries();
  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "block";
    empty.textContent = emptyText;
    el.appendChild(empty);
    return;
  }
  entries.forEach((entry) => el.appendChild(entry));
}

function entryDiv(className) {
  const div = document.createElement("div");
  div.className = className;
  return div;
}

async function refreshBlocks() {
  const el = $("#blocks");
  try {
    const blocks = await api("/api/blocks");
    fillList(el, "noch keine Blöcke", () =>
      blocks.slice(-8).reverse().map((b) => {
        const div = entryDiv("block");
        div.textContent = `#${b.height} by `;
        const who = document.createElement("b");
        who.textContent = b.proposer;
        div.appendChild(who);
        div.appendChild(
          document.createTextNode(
            ` · ops ${b.ops} · score ${Number(b.score).toFixed(1)} · `
          )
        );
        const hash = document.createElement("span");
        hash.title = b.hash;
        hash.textContent = `${b.hash.slice(0, 16)}…`;
        div.appendChild(hash);
        return div;
      })
    );
  } catch (err) {
    fillList(el, "Fehler: " + err.message, () => []);
  }
}

async function refreshCells() {
  const el = $("#cells");
  try {
    const cells = await api("/api/storage/list");
    fillList(el, "keine Cells gespeichert", () =>
      cells.map((c) => {
        const div = entryDiv("cell-entry");
        const addr = document.createElement("b");
        addr.textContent = `${c.address.slice(0, 20)}…`;
        div.appendChild(addr);
        div.appendChild(
          document.createTextNode(
            ` · owner ${c.owner} · ${c.size} B · bis Block ${c.expiry}`
          )
        );
        return div;
      })
    );
  } catch (err) {
    fillList(el, "Fehler: " + err.message, () => []);
  }
}

$("#store-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const out = $("#store-result");
  const data = formData(event.target);
  try {
    const res = await api("/api/storage/store", {
      method: "POST",
      body: JSON.stringify({
        owner: data.owner,
        data: btoa(unescape(encodeURIComponent(data.data))),
        blocks: Number(data.blocks),
      }),
    });
    show(out, `gespeichert: ${res.address}\ngültig bis Block ${res.expiry}`, true);
    event.target.reset();
    refreshAll();
  } catch (err) {
    show(out, "Fehler: " + err.message, false);
  }
});

$("#rent-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const out = $("#rent-result");
  const data = formData(event.target);
  try {
    const res = await api("/api/storage/rent", {
      method: "POST",
      body: JSON.stringify({
        owner: data.owner,
        address: data.address.trim(),
        blocks: Number(data.blocks),
      }),
    });
    show(out, `Miete verlängert in Block ${res.height}`, true);
    refreshAll();
  } catch (err) {
    show(out, "Fehler: " + err.message, false);
  }
});

$("#prove-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const out = $("#prove-result");
  const data = formData(event.target);
  try {
    const res = await api("/api/storage/prove", {
      method: "POST",
      body: JSON.stringify({
        address: data.address.trim(),
        seed: data.seed.trim(),
      }),
    });
    show(
      out,
      `challenge ${res.challenge}\nproof ${res.proof}\nverified: ${res.verified}`,
      res.verified
    );
  } catch (err) {
    show(out, "Fehler: " + err.message, false);
  }
});

function refreshAll() {
  refreshChainInfo();
  refreshBlocks();
  refreshCells();
}

refreshAll();
setInterval(refreshAll, 5000);
