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

async function refreshBlocks() {
  try {
    const blocks = await api("/api/blocks");
    const list = blocks
      .slice(-8)
      .reverse()
      .map(
        (b) =>
          `<div class="block">#${b.height} by <b>${b.proposer}</b> · ` +
          `ops ${b.ops} · score ${Number(b.score).toFixed(1)} · ` +
          `<span title="${b.hash}">${b.hash.slice(0, 16)}…</span></div>`
      )
      .join("");
    $("#blocks").innerHTML = list || "<div class='block'>noch keine Blöcke</div>";
  } catch (err) {
    $("#blocks").innerHTML = `<div class="block">${err.message}</div>`;
  }
}

async function refreshCells() {
  try {
    const cells = await api("/api/storage/list");
    const list = cells
      .map(
        (c) =>
          `<div class="cell-entry"><b>${c.address.slice(0, 20)}…</b> · ` +
          `owner ${c.owner} · ${c.size} B · bis Block ${c.expiry}</div>`
      )
      .join("");
    $("#cells").innerHTML = list || "<div class='cell-entry'>keine Cells gespeichert</div>";
  } catch (err) {
    $("#cells").innerHTML = `<div class="cell-entry">${err.message}</div>`;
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
