import { useEffect, useMemo, useRef, useState } from "react";

const STORE_KEY = "rfof.appcenter.v1";
const ADMINS_KEY = "rfof.appcenter.admins";
const ADMIN_CODE = "rfof-admin";
const VOTES_TO_PUBLISH = 3;

const PROFILE_APPS_KEY = "rfof.profile.apps.v1";

const BASE_URL = "https://rfof-network.github.io/rfof-mining-blockchain";
const REGISTRY_URL = BASE_URL + "/web/apps/rapp-registry.json";

const DEFAULT_APPS = [
  {
    id: "app-built-in-wallet",
    name: "RFOF PoWS Wallet",
    url: BASE_URL + "/web/wallet-ui/index.html",
    desc: "Balance in $, Senden, QR, Swap, Sessions",
    builtIn: true,
  },
  {
    id: "app-built-in-toncoin",
    name: "TON-Coin dApp",
    url: "https://rfof-network.github.io/TON-Coin/",
    desc: "Non-custodiale TON-dApp (Schwesterrepo)",
    builtIn: true,
  },
  {
    id: "app-built-in-tgram",
    name: "TGRAM Launchpad",
    url: "https://rfof-network.github.io/TGRAM/app/index.html",
    desc: "Telegram-Mini-App mit TON-Coin-Embedding",
    builtIn: true,
  },
  {
    id: "app-built-in-tonapi",
    name: "TON API Explorer",
    url: "https://tonapi.io/",
    desc: "Accounts, Transaktionen, NFTs auf TON",
    builtIn: true,
  },
  {
    id: "app-built-in-dyor",
    name: "DYOR.io",
    url: "https://dyor.io/",
    desc: "TON-Token-Analytics und Trust-Scores",
    builtIn: true,
  },
  {
    id: "app-built-in-stonfi",
    name: "STON.fi DEX",
    url: "https://ston.fi/",
    desc: "Swaps im TON-Ökosystem",
    builtIn: true,
  },
  {
    id: "app-built-in-tonvote",
    name: "ton.vote Governance",
    url: "https://ton.vote/",
    desc: "On-Chain-Governance-Muster (Orbs)",
    builtIn: true,
  },
  {
    id: "app-built-in-agents",
    name: "TON AI Agents",
    url: "https://agents.ton.org/getting-started#create-wallet",
    desc: "Agentic Wallets mit Operator/Owner-Muster",
    builtIn: true,
  },
  {
    id: "app-built-in-tondocs",
    name: "TON Docs",
    url: "https://docs.ton.org/contracts/standard/tokens/nft/comparison",
    desc: "NFT/SBT-Standard-Vergleich (Referenz)",
    builtIn: true,
  },
  {
    id: "app-built-in-tvmviewer",
    name: "TVM Web Viewer",
    url: "https://ton-blockchain.github.io/tvm-web-viewer/",
    desc: "BOC/Cell-Inspektor im Browser",
    builtIn: true,
  },
  {
    id: "app-built-in-verifier",
    name: "TON Verifier",
    url: "https://verifier.ton.org/",
    desc: "Contract-Quellen verifizieren",
    builtIn: true,
  },
];

function loadStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (raw && Array.isArray(raw.apps) && Array.isArray(raw.proposals)) {
      const known = new Set(raw.apps.map((a) => a.id));
      for (const app of DEFAULT_APPS) {
        if (!known.has(app.id)) raw.apps.push({ ...app });
      }
      return raw;
    }
  } catch (err) {}
  return { apps: DEFAULT_APPS.map((a) => ({ ...a })), proposals: [] };
}

function saveStore(store) {
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}

async function mergeRegistry(store) {
  let fetched;
  try {
    const res = await fetch(REGISTRY_URL, { cache: "no-cache" });
    if (!res.ok) return store;
    fetched = await res.json();
  } catch (err) {
    return store;
  }
  if (!fetched || !Array.isArray(fetched.apps)) return store;
  const known = new Map(store.apps.map((a) => [a.id, a]));
  const proposals = new Set(store.proposals.map((p) => p.id));
  for (const app of fetched.apps) {
    if (known.has(app.id)) {
      const have = known.get(app.id);
      if (app.builtIn && !have.builtIn) known.set(app.id, { ...have, builtIn: true });
      continue;
    }
    const entry = { ...app };
    known.set(entry.id, entry);
    if (!entry.builtIn && !proposals.has(entry.id)) {
      store.proposals.unshift({ ...entry, voters: [] });
      proposals.add(entry.id);
    }
  }
  return { ...store, apps: [...known.values()] };
}

function loadProfileApps() {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_APPS_KEY) || "null");
    if (raw && Array.isArray(raw.repos)) return raw;
  } catch (err) {}
  return { repos: [] };
}

function saveProfileApps(store) {
  localStorage.setItem(PROFILE_APPS_KEY, JSON.stringify(store));
}

function profileEntry(app, status) {
  return {
    id: app.id,
    name: app.name,
    url: app.url,
    desc: app.desc || "",
    by: app.by || "",
    scope: "lokal",
    visibility: "privat",
    status,
    votes: app.voters ? app.voters.length : 0,
  };
}

function upsertProfileRepo(app, status) {
  const store = loadProfileApps();
  const existing = store.repos.find((r) => r.id === app.id);
  if (existing) {
    existing.status = status;
    if (app.voters) existing.votes = app.voters.length;
  } else {
    store.repos.unshift(profileEntry(app, status));
  }
  saveProfileApps(store);
  return store;
}

function isAdmin(accountKey) {
  try {
    return JSON.parse(localStorage.getItem(ADMINS_KEY) || "[]").includes(accountKey);
  } catch (err) {
    return false;
  }
}

function setAdmin(accountKey, on) {
  const list = new Set(JSON.parse(localStorage.getItem(ADMINS_KEY) || "[]"));
  if (on) list.add(accountKey);
  else list.delete(accountKey);
  localStorage.setItem(ADMINS_KEY, JSON.stringify([...list]));
}

export function AppCenter({ accountKey }) {
  const [store, setStore] = useState(loadStore);
  const [admin, setAdminState] = useState(() => isAdmin(accountKey));
  const [msg, setMsg] = useState("");
  const [msgOk, setMsgOk] = useState(true);
  const [code, setCode] = useState("");

  useEffect(() => {
    let alive = true;
    const base = loadStore();
    mergeRegistry(base).then((merged) => {
      if (!alive || merged === base) return;
      saveStore(merged);
      setStore(merged);
    });
    return () => {
      alive = false;
    };
  }, []);

  function say(text, isError) {
    setMsgOk(!isError);
    setMsg(text);
  }

  function publish(proposal, publishDirect) {
    const next = loadStore();
    if (publishDirect) {
      next.apps.unshift(proposal);
    } else {
      next.proposals.unshift({ ...proposal, voters: [] });
    }
    saveStore(next);
    setStore(next);
  }

  function onPublish(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    if (!data.name.trim() || !data.url.trim()) {
      say("Name und URL angeben.", true);
      return;
    }
    publish({ id: "app-" + Date.now(), name: data.name.trim(), url: data.url.trim(), desc: data.desc.trim(), by: accountKey }, true);
    event.target.reset();
    say("App veröffentlicht.");
  }

  function onPropose(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    if (!data.name.trim() || !data.url.trim()) {
      say("Name und URL angeben.", true);
      return;
    }
    const proposal = { id: "app-" + Date.now(), name: data.name.trim(), url: data.url.trim(), desc: data.desc.trim(), by: accountKey };
    publish(proposal, false);
    upsertProfileRepo(proposal, "pending");
    event.target.reset();
    say("Vorschlag eingereicht — liegt als Repo im Profil (lokal/privat) und im Voting.");
  }

  function vote(id) {
    const next = loadStore();
    const proposal = next.proposals.find((p) => p.id === id);
    if (!proposal) return;
    if (proposal.voters.includes(accountKey)) {
      say("Du hast bereits abgestimmt.", true);
      return;
    }
    proposal.voters.push(accountKey);
    if (proposal.voters.length >= VOTES_TO_PUBLISH) {
      next.proposals = next.proposals.filter((p) => p.id !== id);
      next.apps.unshift({ ...proposal, votes: proposal.voters.length });
      saveStore(next);
      setStore(next);
      upsertProfileRepo(proposal, "repo");
      say("Vorschlag angenommen — jetzt im rApp Center sichtbar (" + proposal.voters.length + " Stimmen).");
      return;
    }
    saveStore(next);
    setStore(next);
    say("Stimme gezählt (" + proposal.voters.length + "/" + VOTES_TO_PUBLISH + ").");
  }

  function removeApp(id) {
    const next = loadStore();
    next.apps = next.apps.filter((a) => a.id !== id);
    saveStore(next);
    setStore(next);
  }

  function unlock(event) {
    event.preventDefault();
    if (code.trim() === ADMIN_CODE) {
      setAdmin(accountKey, true);
      setAdminState(true);
      setCode("");
      say("Admin-Freischaltung aktiv.");
    } else {
      say("Falscher Admin-Code.", true);
    }
  }

  return (
    <section className="card">
      <h2>🧩 App Center</h2>
      <p className="docs-hint">
        Eigene Apps im RFOF-Ökosystem. Admins veröffentlichen direkt und unbegrenzt; alle anderen
        reichen Vorschläge ein, die per Voting ({VOTES_TO_PUBLISH} Stimmen) veröffentlicht werden.
      </p>
      {!admin && (
        <form onSubmit={unlock} className="inline-form">
          <label>
            Admin-Code
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Admin-Code eingeben" autoComplete="off" />
          </label>
          <button type="submit">Freischalten</button>
        </form>
      )}
      {admin ? (
        <form onSubmit={onPublish}>
          <h3>Neue App veröffentlichen (Admin)</h3>
          <label>
            Name
            <input name="name" placeholder="z. B. RFOF Explorer" required />
          </label>
          <label>
            URL
            <input name="url" type="url" placeholder="https://…" required />
          </label>
          <label>
            Beschreibung
            <input name="desc" placeholder="Was macht die App?" />
          </label>
          <button type="submit">Veröffentlichen</button>
        </form>
      ) : (
        <form onSubmit={onPropose}>
          <h3>App vorschlagen (Voting)</h3>
          <label>
            Name
            <input name="name" placeholder="z. B. RFOF Explorer" required />
          </label>
          <label>
            URL
            <input name="url" type="url" placeholder="https://…" required />
          </label>
          <label>
            Beschreibung
            <input name="desc" placeholder="Was macht die App?" />
          </label>
          <button type="submit">Vorschlag einreichen</button>
        </form>
      )}
      <h3>Apps ({store.apps.length})</h3>
      {store.apps.length === 0 && <div className="block muted">Noch keine Apps veröffentlicht.</div>}
      {store.apps.map((app) => (
        <div className="block addr-row" key={app.id}>
          <span>
            <b>{app.name}</b>
            {app.builtIn && <span className="app-badge">vorinstalliert</span>}
            {app.desc ? " · " + app.desc : ""}
          </span>
          <span className="addr-actions">
            <a className="copy-btn" href={app.url} target="_blank" rel="noopener noreferrer">Öffnen</a>
            {admin && !app.builtIn && (
              <button className="copy-btn" type="button" onClick={() => removeApp(app.id)}>Entfernen</button>
            )}
          </span>
        </div>
      ))}
      <h3>Voting ({store.proposals.length})</h3>
      {store.proposals.length === 0 && <div className="block muted">Keine offenen Vorschläge.</div>}
      {store.proposals.map((p) => (
        <div className="block addr-row" key={p.id}>
          <span>
            <b>{p.name}</b>
            {p.desc ? " · " + p.desc : ""}
          </span>
          <button className="copy-btn" type="button" onClick={() => vote(p.id)}>
            Upvote ({p.voters.length}/{VOTES_TO_PUBLISH})
          </button>
        </div>
      ))}
      {msg && <div className={msgOk ? "result ok" : "result err"}>{msg}</div>}
    </section>
  );
}

const AI_KNOWLEDGE = [
  [/mining|pows|mine/i, "RFOF nutzt PoWS: Score = f(HashRate, Stake, Storage). Mining passiert über POST /api/mine an die Node — der Block mit dem besten Score gewinnt. Details siehe README-Abschnitt PoWS-Kernidee."],
  [/storage|cell|speicher|mieten/i, "Cells sind BOC-Container (SHA3-256-adressiert). Storen: POST /api/storage/store, Miete: /api/storage/rent (RentPricePerCell 10, RentBlocksPerUnit 100), Verfügbarkeitsbeweis: /api/storage/prove (PoST)."],
  [/wallet|phrase|12|24/i, "Deine RFOF-Phrasen (12 + 24 Wörter) wurden beim Login automatisch generiert und liegen AES-256-GCM-verschlüsselt in den Einstellungen. Die 24er-Phrase ist der Master — niemals teilen."],
  [/login|oauth|google|github|telegram|microsoft/i, "Login läuft serverless (Google GIS-JWT, Microsoft PKCE, Telegram-Widget) oder über die Node (GitHub-Code-Austausch, Telegram-HMAC-Prüfung). Nach dem Login geht es automatisch weiter zur Wallet-UI."],
  [/ton connect|tonconnect/i, "TON Connect öffnet das offizielle Modal (Tonkeeper & Co.). Voraussetzung ist das tonconnect-manifest.json im Repo-Root mit erreichbarem icon.png."],
  [/web3|metamask|phantom|evm|eth/i, "Der Web3-Button spricht EIP-1193 — MetaMask oder auch Phantom (EVM-Modus). Senden nutzt eth_sendTransaction mit Betrag in Wei."],
  [/solana|sol\b/i, "Solana läuft über Phantom: connect() für die Adresse, Transfers via SystemProgram.transfer mit web3.js (dynamisch geladen)."],
  [/balance|saldo/i, "Balance fragt öffentliche APIs ab: TON via tonapi.io, ETH via Public-RPC (eth_getBalance), SOL via Solana-RPC. RFOF-Saldo kommt später direkt vom Prototyp-Ledger."],
  [/swap|dex|ston|uniswap|jupiter/i, "Swap öffnet aktuell die DEX per Deep-Link: STON.fi (TON), Uniswap (EVM), Jupiter (SOL). In-App-Routing steht auf der Roadmap."],
  [/sdk|abi/i, "Das SDK liegt unter sdk/js (16 Tests grün), die ABI mit allen 14 Endpunkten unter sdk/abi/rfof-abi.json — in der Wallet-UI unter Docs direkt ausführbar."],
  [/tokenomics|reward|block reward|burn/i, "Tokenomics: blockReward 50 RFOF, RentPricePerCell 10, RentBlocksPerUnit 100, Burn 0,5 %. Details in docs/konzept.md und dem tokenomics-CLI."],
  [/governance|voting|abstim/i, "Governance folgt dem ton.vote-Muster (OpPropose/OpVote/OpTally), gewichtet mit Stake × PoWS-Score. Im App Center wird Voting bereits für App-Vorschläge genutzt."],
  [/agent|ki|ai/i, "Für echte KI-Agenten auf TON: agents.ton.org (Agentic Wallets, @ton/mcp) und TelegramMessenger/cocoon für dezentrales KI-Compute. Links unten in dieser Antwort."],
];

export function AiHub() {
  const [messages, setMessages] = useState([
    { from: "ai", text: "RFOF-Assistent bereit. Frag mich nach Mining, Cells, Wallet, Login, SDK, Tokenomics …" },
  ]);
  const [input, setInput] = useState("");
  const listRef = useRef(null);

  function answer(text) {
    for (const [pattern, reply] of AI_KNOWLEDGE) {
      if (pattern.test(text)) return reply;
    }
    return "Dazu habe ich noch kein Lokal-Wissen. Tiefere Antworten liefert die Doku (Docs-Tab), das README im Repo — oder echte TON-KI-Agenten: https://agents.ton.org";
  }

  function ask(event) {
    event.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput("");
    setMessages((prev) => [...prev, { from: "user", text }, { from: "ai", text: answer(text) }]);
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    });
  }

  return (
    <section className="card">
      <h2>🤖 AI</h2>
      <p className="docs-hint">
        Lokaler RFOF-Assistent (serverless, ohne API-Keys). Für autonome On-Chain-Agenten:
        <a href="https://agents.ton.org" target="_blank" rel="noopener noreferrer"> agents.ton.org</a> ·
        <a href="https://github.com/TelegramMessenger/cocoon" target="_blank" rel="noopener noreferrer"> COCOON</a>
      </p>
      <div className="chat-box" ref={listRef}>
        {messages.map((m, i) => (
          <div className={m.from === "ai" ? "chat-msg ai" : "chat-msg user"} key={i}>
            {m.text}
          </div>
        ))}
      </div>
      <form onSubmit={ask} className="inline-form">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Frage stellen …" autoComplete="off" />
        <button type="submit">Senden</button>
      </form>
    </section>
  );
}

const MINER_KEY = "rfof.gaming.cellminer.v1";

function loadMiner() {
  try {
    const raw = JSON.parse(localStorage.getItem(MINER_KEY) || "null");
    if (raw && typeof raw.cells === "number") return raw;
  } catch (err) {}
  return { cells: 0, power: 1, clicks: 0 };
}

export function GamingHub() {
  const [state, setState] = useState(loadMiner);
  const upgradeCost = useMemo(() => state.power * 25, [state.power]);

  function persist(next) {
    localStorage.setItem(MINER_KEY, JSON.stringify(next));
    setState(next);
  }

  function mine() {
    persist({ ...state, cells: state.cells + state.power, clicks: state.clicks + 1 });
  }

  function upgrade() {
    if (state.cells < upgradeCost) return;
    persist({ ...state, cells: state.cells - upgradeCost, power: state.power + 1 });
  }

  return (
    <section className="card">
      <h2>🎮 Gaming Hub</h2>
      <div className="game-grid">
        <div className="game-card active-game">
          <h3>Cell Miner</h3>
          <p className="docs-hint">Klicke Zellen herbei und verbessere deine Hashrate.</p>
          <div className="block">
            Cells: <b>{state.cells}</b> · Hashrate: <b>+{state.power}</b>/Klick · Klicks: <b>{state.clicks}</b>
          </div>
          <div className="target-row">
            <button type="button" onClick={mine}>⛏ Zelle minen</button>
            <button type="button" onClick={upgrade} disabled={state.cells < upgradeCost}>
              ⬆ Hashrate +1 (kostet {upgradeCost})
            </button>
          </div>
        </div>
        <div className="game-card">
          <h3>Cell Runner</h3>
          <p className="docs-hint">Endless-Runner über die BOC-Kette.</p>
          <div className="block muted">Bald verfügbar</div>
        </div>
        <div className="game-card">
          <h3>Merkle Sweep</h3>
          <p className="docs-hint">Rätsel-Game um Merkle-Proofs.</p>
          <div className="block muted">Bald verfügbar</div>
        </div>
      </div>
    </section>
  );
}

export function ProfileAppRepo({ accountKey }) {
  const [repos, setRepos] = useState(loadProfileApps);
  const [query, setQuery] = useState("");
  const [msg, setMsg] = useState("");

  function update(mutate) {
    const store = loadProfileApps();
    mutate(store);
    saveProfileApps(store);
    setRepos(store);
    setMsg("Gespeichert.");
  }

  function setScope(id, scope) {
    update((store) => {
      const entry = store.repos.find((r) => r.id === id);
      if (entry) entry.scope = scope;
    });
  }

  function setVisibility(id, visibility) {
    update((store) => {
      const entry = store.repos.find((r) => r.id === id);
      if (entry) entry.visibility = visibility;
    });
  }

  const statusLabel = { pending: "im Voting", repo: "im Center", rejected: "abgelehnt" };
  const q = query.trim().toLowerCase();
  const mine = repos.filter((r) => r.by === accountKey || !r.by);
  const discoverable = repos.filter(
    (r) =>
      r.scope === "global" &&
      r.visibility === "public" &&
      r.by !== accountKey &&
      (!q || (r.by || "").toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
  );

  return (
    <section className="card">
      <h2>🗂 Meine rApps (Repo)</h2>
      <p className="docs-hint">
        Apps, die noch nicht durchs Voting sind, existieren hier als Repo — lokal oder global
        (global: privat oder öffentlich). Erst nach dem Voting ({VOTES_TO_PUBLISH} Stimmen)
        erscheinen sie im rApp Center.
      </p>
      {mine.length === 0 && <div className="block muted">Noch keine rApp-Repos.</div>}
      {mine.map((r) => (
        <div className="block" key={r.id}>
          <div className="addr-row">
            <span>
              <b>{r.name}</b> · {statusLabel[r.status] || r.status}
              {r.desc ? " · " + r.desc : ""}
            </span>
            <span className="addr-actions">
              <a className="copy-btn" href={r.url} target="_blank" rel="noopener noreferrer">Öffnen</a>
            </span>
          </div>
          <div className="addr-row">
            <span className="repo-controls">
              <button
                className="copy-btn"
                type="button"
                onClick={() => setScope(r.id, r.scope === "lokal" ? "global" : "lokal")}
              >
                scope: {r.scope === "lokal" ? "lokal → global" : "global → lokal"}
              </button>
              {r.scope === "global" && (
                <button
                  className="copy-btn"
                  type="button"
                  onClick={() => setVisibility(r.id, r.visibility === "privat" ? "öffentlich" : "privat")}
                >
                  sichtbar: {r.visibility === "privat" ? "privat → öffentlich" : "öffentlich → privat"}
                </button>
              )}
            </span>
          </div>
        </div>
      ))}
      <h3>Accounts durchsuchen (global · öffentlich)</h3>
      <form className="inline-form" onSubmit={(e) => e.preventDefault()}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Account (Maske) oder App-Name suchen …"
          autoComplete="off"
        />
        <button type="submit">Suchen</button>
      </form>
      {discoverable.length === 0 && <div className="block muted">Keine öffentlichen globalen rApps gefunden.</div>}
      {discoverable.map((r) => (
        <div className="block addr-row" key={r.id}>
          <span>
            <b>{r.name}</b> · von {r.by || "unbekannt"}
            {r.desc ? " · " + r.desc : ""}
          </span>
          <span className="addr-actions">
            <a className="copy-btn" href={r.url} target="_blank" rel="noopener noreferrer">Öffnen</a>
          </span>
        </div>
      ))}
      {msg && <div className="result ok">{msg}</div>}
    </section>
  );
}

export function ProfileHub({ account, maskName, rfof12, rfof24, ton, evm, sol, ok, info, phraseStatus, hasDeviceKey, children }) {
  return (
    <section className="card">
      <h2>👤 Profil</h2>
      <div className="block">Account (intern): <b>{account || "—"}</b></div>
      <div className="block">Öffentliche Maske: <b>{maskName || account || "—"}</b></div>
      <div className="block">
        Modus: <b>{ok ? "Serverfull (on-chain)" : "Serverless (offchain)"}</b>
        {info ? " · Height " + info.height : ""}
      </div>
      <h3>RFOF-Wallets</h3>
      <div className="block">12-Wörter-Phrase: <b>{phraseStatus["12"] ? "vorhanden ✓" : "fehlt"}</b></div>
      <div className="block">24-Wörter-Phrase: <b>{phraseStatus["24"] ? "vorhanden ✓" : "fehlt"}</b></div>
      <div className="block">Geräte-Schlüssel: <b>{hasDeviceKey ? "aktiv ✓" : "nicht gesetzt"}</b></div>
      <h3>Verbundene Chains</h3>
      <div className="block">TON: <b>{ton ? "verbunden ✓" : "—"}</b></div>
      <div className="block">EVM (ETH): <b>{evm ? "verbunden ✓" : "—"}</b></div>
      <div className="block">SOL: <b>{sol ? "verbunden ✓" : "—"}</b></div>
      <div className="block muted">Phrasen einsehen und Wallets verwalten: Einstellungen oben rechts.</div>
      {children}
    </section>
  );
}
