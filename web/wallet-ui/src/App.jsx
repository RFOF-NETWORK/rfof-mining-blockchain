import { useCallback, useEffect, useMemo, useState } from "react";
import { chainInfo, blocks, cells, storeCell, rentCell, proveCell, api } from "./api.js";
import abi from "../../../sdk/abi/rfof-abi.json";

export default function App() {
  const identity = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      account: params.get("account") || "",
      rfof12: params.get("rfof12") || "",
      rfof24: params.get("rfof24") || "",
      ton: params.get("ton") || "",
      evm: params.get("evm") || "",
      sol: params.get("sol") || "",
    };
  }, []);
  const [info, setInfo] = useState(null);
  const [chainBlocks, setChainBlocks] = useState([]);
  const [storedCells, setStoredCells] = useState([]);
  const [message, setMessage] = useState("");
  const [ok, setOk] = useState(true);
  const [docsEndpoint, setDocsEndpoint] = useState(abi.api.endpoints[0].name);
  const [docsValues, setDocsValues] = useState({});
  const [docsResult, setDocsResult] = useState("");
  const [docsOk, setDocsOk] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setInfo(await chainInfo());
      setChainBlocks((await blocks()).slice(-8).reverse());
      setStoredCells(await cells());
    } catch (err) {
      setOk(false);
      setMessage("Node nicht erreichbar: " + err.message);
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function run(action, form) {
    try {
      const res = await action(form);
      setOk(true);
      setMessage(JSON.stringify(res));
      refresh();
    } catch (err) {
      setOk(false);
      setMessage("Fehler: " + err.message);
    }
  }

  function onStore(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    run(() => storeCell(data.owner, data.data, Number(data.blocks)), null);
  }

  function onRent(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    run(() => rentCell(data.owner, data.address.trim(), Number(data.blocks)), null);
  }

  function onProve(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    run(() => proveCell(data.address.trim(), data.seed.trim()), null);
  }

  const docsEp = abi.api.endpoints.find((e) => e.name === docsEndpoint);

  async function executeEndpoint(event) {
    event.preventDefault();
    let path = docsEp.path.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(docsValues[k] || ""));
    const body = {};
    for (const p of docsEp.params) {
      if (p.in !== "body") continue;
      const v = docsValues[p.name];
      if (v === undefined || v === "") continue;
      body[p.name] = p.type === "number" ? Number(v) : v;
    }
    try {
      const res = await api(path, {
        method: docsEp.method,
        body: docsEp.method === "POST" ? JSON.stringify(body) : undefined,
      });
      setDocsOk(true);
      setDocsResult(JSON.stringify(res, null, 2));
      refresh();
    } catch (err) {
      setDocsOk(false);
      setDocsResult(err.message);
    }
  }

  return (
    <>
      <header>
        <h1>
          RFOF <span>PoWS</span> Wallet
        </h1>
        <div className="chaininfo">
          <span className={ok ? "mode on" : "mode off"}>
            {ok ? "Serverfull (on-chain)" : "Serverless (offchain)"}
          </span>
          {" · "}
          {info
            ? `height ${info.height} · difficulty ${info.difficulty} · cells ${info.cells} · fund ${info.ecosystemFund} RFOF · burned ${info.burned} RFOF`
            : "verbinde mit Node …"}
        </div>
      </header>
      <main>
        <section className="card">
          <h2>Wallet-Adressen</h2>
          <div className="block">
            Account: <b>{identity.account || "-"}</b>
          </div>
          {[
            ["RFOF (12 W)", identity.rfof12],
            ["RFOF (24 W)", identity.rfof24],
            ["TON", identity.ton],
            ["EVM (ETH)", identity.evm],
            ["SOL", identity.sol],
          ].map(([name, value]) => (
            <div className="block" key={name}>
              {name}: <b>{value || "nicht verbunden"}</b>
            </div>
          ))}
        </section>

        <section className="card">
          <h2>Chain</h2>
          {chainBlocks.map((b) => (
            <div className="block" key={b.height}>
              #{b.height} by <b>{b.proposer}</b> · ops {b.ops} · score{" "}
              {Number(b.score).toFixed(1)} · {b.hash.slice(0, 16)}…
            </div>
          ))}
        </section>

        <section className="card">
          <h2>Speicher mieten</h2>
          <form onSubmit={onStore}>
            <label>
              Account (Maskierungsname)
              <input name="owner" defaultValue={identity.account || "alice"} required />
            </label>
            <label>
              Daten (Text)
              <input name="data" placeholder="Meine Cloud-Datei" required />
            </label>
            <label>
              Blöcke vorausbezahlt
              <input name="blocks" type="number" defaultValue={100} min={1} required />
            </label>
            <button type="submit">Cell storen</button>
          </form>
        </section>

        <section className="card">
          <h2>Cell-Verlängerung</h2>
          <form onSubmit={onRent}>
            <label>
              Account (Maskierungsname)
              <input name="owner" defaultValue={identity.account || "alice"} required />
            </label>
            <label>
              Cell-Adresse (hex)
              <input name="address" required />
            </label>
            <label>
              Blöcke
              <input name="blocks" type="number" defaultValue={100} min={1} required />
            </label>
            <button type="submit">Miete verlängern</button>
          </form>
        </section>

        <section className="card">
          <h2>Verfügbarkeitsbeweis (PoST)</h2>
          <form onSubmit={onProve}>
            <label>
              Cell-Adresse (hex)
              <input name="address" required />
            </label>
            <label>
              Seed (hex)
              <input
                name="seed"
                defaultValue="000000000000000000000000000000000000000000000000000000000000002a"
                required
              />
            </label>
            <button type="submit">Challenge stellen</button>
          </form>
        </section>

        <section className="card">
          <h2>Gespeicherte Cells</h2>
          {storedCells.map((c) => (
            <div className="cell-entry" key={c.address}>
              <b>{c.address.slice(0, 20)}…</b> · owner {c.owner} · {c.size} B · bis
              Block {c.expiry}
            </div>
          ))}
        </section>

        <section className="card docs">
          <h2>API &amp; Docs</h2>
          <p className="docs-hint">
            Alle {abi.api.endpoints.length} Endpunkte der Node-API (ABI v{abi.version}) —
            direkt hier ausführen, ohne selbst zu codieren. Spezifikation:
            <code> sdk/abi/rfof-abi.json</code>
          </p>
          <select
            value={docsEndpoint}
            onChange={(e) => {
              setDocsEndpoint(e.target.value);
              setDocsValues({});
              setDocsResult("");
            }}
          >
            {abi.api.endpoints.map((e) => (
              <option key={e.name} value={e.name}>
                {e.method} {e.path}
              </option>
            ))}
          </select>
          <p className="docs-desc">{docsEp.description}</p>
          <form onSubmit={executeEndpoint}>
            {docsEp.params.map((p) => (
              <label key={p.name}>
                {p.name}
                {p.in === "body" && p.format === "base64" ? " (base64)" : ""}
                <input
                  value={docsValues[p.name] || ""}
                  onChange={(e) => setDocsValues({ ...docsValues, [p.name]: e.target.value })}
                  required={p.in === "path"}
                />
              </label>
            ))}
            {docsEp.auth && (
              <p className="docs-desc">Benötigt X-RFOF-Session (zuerst einloggen).</p>
            )}
            <button type="submit">{docsEp.method === "GET" ? "Abfragen" : "Ausführen"}</button>
          </form>
          {docsResult && <pre className={docsOk ? "docs-result ok" : "docs-result err"}>{docsResult}</pre>}
        </section>

        <section className="card">
          <h2>Status</h2>
          <div className={ok ? "result ok" : "result err"}>
            {message || "bereit"}
          </div>
        </section>
      </main>
      <footer>RFOF Mining-Blockchain — PoWS-Prototyp (Proof of Work &amp; Stake)</footer>
    </>
  );
}
