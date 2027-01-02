import { useEffect, useMemo, useRef, useState } from "react";

const STORE_KEY = "rfof.appcenter.v1";
const VOTES_TO_PUBLISH = 3;

// Vereinte Registry: dieselbe Quelle wie TGRAM (rApp Center, Browser-Pane 3) und PRAI-MTK-NEC.
// Gleiche rApps, gleiche Menge, gleiche Reihenfolge — geladen mit cache:'no-cache'.
const REGISTRY_URL = "https://rfof-network.github.io/rfof-mining-blockchain/web/apps/rapp-registry.json";

const safeUrl = (u) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : "");

async function fetchRegistry() {
  const res = await fetch(REGISTRY_URL, { cache: "no-cache" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

// Admin ist festcodiert: nur diese zwei Owner-Adressen (Chefs von Widerstand) koennen Admin sein.
// Es gibt keinen Admin-Code mehr, den jemand erraten oder kopieren koennte — Admin wird
// ausschließlich durch den Wallet-Beweis einer dieser Adressen aktiv.
const OWNER_ADDRESSES = [
  "UQDk-1Gqc4YIC22LTAAZLxomhkyp-V52B0yaeHgmk3t9Lli6", // satoramy-on.ton
  "UQBC897o_c95hU1CH0ehymckpE4m1C8wbn0EzMHnJC-_BpKW", // rfof-network-on.ton
];
function isOwnerAddress(a) {
  const v = String(a || "").trim().toLowerCase();
  return v.length > 0 && OWNER_ADDRESSES.some((o) => o.toLowerCase() === v);
}

const BASE_URL = "https://rfof-network.github.io/rfof-mining-blockchain";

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

function isAdmin(accountKey, tonAddress) {
  return isOwnerAddress(accountKey) || isOwnerAddress(tonAddress);
}

export function AppCenter({ accountKey, tonAddress }) {
  const [store, setStore] = useState(loadStore);
  const [admin, setAdminState] = useState(() => isAdmin(accountKey, tonAddress));
  const [msg, setMsg] = useState("");
  const [msgOk, setMsgOk] = useState(true);

  useEffect(() => {
    setAdminState(isAdmin(accountKey, tonAddress));
  }, [accountKey, tonAddress]);

  useEffect(() => {
    let alive = true;
    fetchRegistry()
      .then((data) => {
        if (!alive || !Array.isArray(data.apps)) return;
        const current = loadStore();
        const own = current.apps.filter((a) => !a.builtIn && !data.apps.some((x) => x.id === a.id));
        const merged = { ...current, apps: [...data.apps.map((a) => ({ ...a })), ...own] };
        saveStore(merged);
        setStore(merged);
      })
      .catch(() => {});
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
    publish({ id: "app-" + Date.now(), name: data.name.trim(), url: data.url.trim(), desc: data.desc.trim(), by: accountKey }, false);
    event.target.reset();
    say("Vorschlag eingereicht — jetzt im Voting.");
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
      say("Vorschlag angenommen und veröffentlicht (" + proposal.voters.length + " Stimmen).");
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


  return (
    <section className="card">
      <h2>🧩 App Center</h2>
      <p className="docs-hint">
        Eigene Apps im RFOF-Ökosystem. Admins veröffentlichen direkt und unbegrenzt; alle anderen
        reichen Vorschläge ein, die per Voting ({VOTES_TO_PUBLISH} Stimmen) veröffentlicht werden.
      </p>
      {!admin && (
        <p className="docs-hint">
          Admin ist festcodiert: Admin ist ausschließlich die Owner-Wallet
          (satoramy-on.ton oder rfof-network-on.ton). Verbinde die Owner-Wallet
          per TON Connect, um die Admin-Session automatisch zu starten.
        </p>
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
      {store.apps.map((app) => {
        const web = safeUrl(app.url);
        const apk = safeUrl(app.apk);
        return (
          <div className="block addr-row" key={app.id}>
            <span>
              <b>{app.name}</b>
              {app.builtIn ? <span className="app-badge">vorinstalliert</span> : <span className="app-badge">Voting</span>}
              {app.desc ? " · " + app.desc : ""}
            </span>
            <span className="addr-actions">
              {web ? (
                <a className="copy-btn" href={web} target="_blank" rel="noopener noreferrer">Web</a>
              ) : (
                <span className="copy-btn">Web (ungültige URL)</span>
              )}
              {apk ? (
                <a className="copy-btn" href={apk} target="_blank" rel="noopener noreferrer">APK</a>
              ) : (
                <span className="copy-btn">APK folgt</span>
              )}
              {admin && !app.builtIn && (
                <button className="copy-btn" type="button" onClick={() => removeApp(app.id)}>Entfernen</button>
              )}
            </span>
          </div>
        );
      })}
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

export function ProfileHub({ account, maskName, rfof12, rfof24, ton, evm, sol, ok, info, phraseStatus, hasDeviceKey }) {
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
    </section>
  );
}
