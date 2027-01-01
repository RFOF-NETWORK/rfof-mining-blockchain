import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { chainInfo, blocks, cells, storeCell, rentCell, proveCell, api } from "./api.js";
import { sessionAccount, sessionToken, clearSession, deviceKey, loadWalletRecords, saveWalletRecords, decryptPhrase } from "./identity.js";
import { generateMnemonic, mnemonicToSeed, deriveRfofAddress, encryptPhrase } from "../../../sdk/js/src/crypto.js";
import {
  fetchBalances,
  fetchPortfolio,
  makeQr,
  sendTon,
  sendEvm,
  sendSol,
  openSwap,
  scanFromVideo,
  NETWORKS,
  networkFor,
  fetchTonJettons,
  fetchEvmTokens,
  fetchSolTokens,
  rfofBalance,
  rfofTransfer,
  fetchTonHistory,
  fetchEvmHistory,
  fetchSolHistory,
  fetchRfofHistory,
  fetchSwapQuote,
} from "./actions.js";
import { AppCenter, AiHub, GamingHub, ProfileHub } from "./hub.jsx";
import abi from "../../../sdk/abi/rfof-abi.json";

let tonConnectUI = null;

const SESSIONS_KEY = "rfof.sessions.v1";

function loadSessions() {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSIONS_KEY) || "{}") || {};
    const out = {};
    for (const [chain, val] of Object.entries(raw)) {
      if (typeof val === "string") {
        out[chain] = { addr: val, saved: true, startedAt: "", hash: "", ip: "" };
      } else if (val && val.addr) {
        out[chain] = {
          addr: val.addr,
          saved: !!val.saved,
          startedAt: val.startedAt || "",
          hash: val.hash || "",
          ip: val.ip || "",
        };
      }
    }
    return out;
  } catch (err) {
    return {};
  }
}

let ipCache = "";

async function clientIp() {
  if (ipCache) return ipCache;
  try {
    const res = await fetch("https://api.ipify.org?format=json");
    const data = await res.json();
    ipCache = (data && data.ip) || "";
  } catch (err) {
    ipCache = "";
  }
  return ipCache;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function shortHash(hash) {
  return hash.length > 16 ? hash.slice(0, 8) + "…" + hash.slice(-4) : hash;
}

function fmtDateTime(iso) {
  try {
    return new Date(iso).toLocaleString("de-DE");
  } catch (err) {
    return iso;
  }
}

function fmtElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return (h > 0 ? h + ":" : "") + pad(m) + ":" + pad(s);
}

function loadTonSdk() {
  return new Promise((resolve, reject) => {
    if (window.TonConnectUI) return resolve();
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/@tonconnect/ui@2/dist/tonconnect-ui.min.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("TON Connect SDK konnte nicht geladen werden"));
    document.head.appendChild(script);
  });
}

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
  const session = useMemo(() => sessionAccount(), []);
  const [info, setInfo] = useState(null);
  const [chainBlocks, setChainBlocks] = useState([]);
  const [storedCells, setStoredCells] = useState([]);
  const [message, setMessage] = useState("");
  const [ok, setOk] = useState(true);
  const [docsEndpoint, setDocsEndpoint] = useState(abi.api.endpoints[0].name);
  const [docsValues, setDocsValues] = useState({});
  const [docsResult, setDocsResult] = useState("");
  const [docsOk, setDocsOk] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tonAddress, setTonAddress] = useState(identity.ton);
  const [evmAddress, setEvmAddress] = useState(identity.evm);
  const [solAddress, setSolAddress] = useState(identity.sol);
  const [walletMsg, setWalletMsg] = useState("");
  const [walletOk, setWalletOk] = useState(true);
  const [records, setRecords] = useState(() => loadWalletRecords());
  const [phrase, setPhrase] = useState({ "12": "", "24": "" });
  const phraseTimers = useRef({});
  const [panel, setPanel] = useState("");
  const [balanceRows, setBalanceRows] = useState([]);
  const [qrImage, setQrImage] = useState("");
  const [scanText, setScanText] = useState("");
  const [actionMsg, setActionMsg] = useState("");
  const [actionOk, setActionOk] = useState(true);
  const [sending, setSending] = useState(false);
  const [receiveAddr, setReceiveAddr] = useState("");
  const [tab, setTab] = useState("home");
  const [sessions, setSessions] = useState(() => loadSessions());
  const [nowTs, setNowTs] = useState(Date.now());
  const [portfolio, setPortfolio] = useState(null);
  const [portfolioMsg, setPortfolioMsg] = useState("");
  const [networks, setNetworks] = useState(() => {
    try {
      return { ton: "main", evm: "main", sol: "main", ...JSON.parse(localStorage.getItem("rfof.networks.v1") || "{}") };
    } catch (err) {
      return { ton: "main", evm: "main", sol: "main" };
    }
  });
  const [tokenRows, setTokenRows] = useState([]);
  const [historyRows, setHistoryRows] = useState([]);
  const [quote, setQuote] = useState(null);
  const [quoteMsg, setQuoteMsg] = useState("");
  const [quoteOk, setQuoteOk] = useState(true);
  const [quoteLabel, setQuoteLabel] = useState("");
  const [web3Open, setWeb3Open] = useState(false);
  const [settingsView, setSettingsView] = useState("main");
  const networksRef = useRef(networks);
  const sessionsRef = useRef(sessions);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const scanRafRef = useRef(0);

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

  function setConnectMsg(text, isError) {
    setWalletOk(!isError);
    setWalletMsg(text);
  }

  function short(addr) {
    return addr && addr.length > 14 ? addr.slice(0, 6) + "…" + addr.slice(-4) : addr;
  }

  function setAction(text, isError) {
    setActionOk(!isError);
    setActionMsg(text);
  }

  function stopScan() {
    cancelAnimationFrame(scanRafRef.current);
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  useEffect(() => () => stopScan(), []);

  useEffect(() => () => stopScan(), []);

  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    networksRef.current = networks;
    localStorage.setItem("rfof.networks.v1", JSON.stringify(networks));
  }, [networks]);

  function toggleNetwork(chainKey) {
    setNetworks((cur) => ({ ...cur, [chainKey]: cur[chainKey] === "main" ? "test" : "main" }));
  }

  useEffect(() => {
    let live = true;
    if (!tonAddress && !evmAddress && !solAddress) {
      setPortfolio(null);
      setPortfolioMsg("");
      return () => {};
    }
    setPortfolioMsg("");
    fetchPortfolio({ ton: tonAddress, evm: evmAddress, sol: solAddress })
      .then((res) => {
        if (live) setPortfolio(res);
      })
      .catch((err) => {
        if (live) setPortfolioMsg("Saldenabruf fehlgeschlagen: " + err.message);
      });
    return () => {
      live = false;
    };
  }, [tonAddress, evmAddress, solAddress]);

  useEffect(() => {
    const store = loadSessions();
    if (store.ton && store.ton.saved && store.ton.addr) {
      loadTonSdk()
        .then(() => {
          if (!tonConnectUI) {
            tonConnectUI = new window.TonConnectUI.TonConnectUI({
              manifestUrl: new URL("../../tonconnect-manifest.json", window.location.href).toString(),
            });
            tonConnectUI.onStatusChange((wallet) => {
              const addr = wallet && wallet.account ? wallet.account.address : "";
              setTonAddress(addr);
              if (addr) {
                touchSession("ton", addr, false);
                setConnectMsg("TON-Session wiederhergestellt: " + short(addr));
              }
            });
          }
        })
        .catch(() => {});
    }
    if (store.evm && store.evm.saved && store.evm.addr && window.ethereum) {
      window.ethereum
        .request({ method: "eth_accounts" })
        .then((accs) => {
          if (accs && accs[0]) {
            setEvmAddress(accs[0]);
            touchSession("evm", accs[0], false);
            setConnectMsg("Web3-Session wiederhergestellt: " + short(accs[0]));
          }
        })
        .catch(() => {});
    }
    if (store.sol && store.sol.saved && store.sol.addr) {
      const provider = (window.phantom && window.phantom.solana) || window.solana;
      if (provider && provider.connect) {
        provider
          .connect({ onlyIfTrusted: true })
          .then((res) => {
            const pk = (res && res.publicKey) || provider.publicKey;
            if (pk) {
              setSolAddress(pk.toString());
              touchSession("sol", pk.toString(), false);
              setConnectMsg("Solana-Session wiederhergestellt.");
            }
          })
          .catch(() => {});
      }
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    let startedAt = sessionStorage.getItem("rfof.offchain.loginat");
    if (!startedAt) {
      startedAt = new Date().toISOString();
      try {
        sessionStorage.setItem("rfof.offchain.loginat", startedAt);
      } catch (err) {}
    }
    touchSession("login", session, false, startedAt);
  }, [session]);

  function writeSessions(next) {
    sessionsRef.current = next;
    setSessions(next);
    try {
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(next));
    } catch (err) {}
  }

  async function touchSession(chain, addr, fresh, startedAtOverride) {
    if (!addr) return;
    const cur = sessionsRef.current[chain];
    const startedAt =
      startedAtOverride ||
      (!fresh && cur && cur.startedAt ? cur.startedAt : new Date().toISOString());
    const entry = {
      ...(cur || {}),
      addr,
      saved: cur ? cur.saved : false,
      startedAt,
      hash: cur && cur.startedAt === startedAt ? cur.hash : "",
      ip: cur ? cur.ip : "",
    };
    writeSessions({ ...sessionsRef.current, [chain]: entry });
    try {
      const hash = await sha256Hex(chain + "|" + addr + "|" + startedAt);
      const s = sessionsRef.current[chain];
      if (s && s.startedAt === startedAt) {
        writeSessions({ ...sessionsRef.current, [chain]: { ...s, hash } });
      }
    } catch (err) {}
    const ip = await clientIp();
    const s2 = sessionsRef.current[chain];
    if (s2 && s2.startedAt === startedAt) {
      writeSessions({ ...sessionsRef.current, [chain]: { ...s2, ip } });
    }
  }

  function toggleSession(chain) {
    const connected = { ton: tonAddress, evm: evmAddress, sol: solAddress, login: session }[chain];
    if (chain === "login") {
      if (connected) logout();
      return;
    }
    if (connected) {
      if (chain === "ton") disconnectTon();
      if (chain === "evm") disconnectEvm();
      if (chain === "sol") disconnectSol();
      return;
    }
    setConnectMsg("Freigabe in der Wallet erforderlich …");
    if (chain === "ton") connectTon();
    if (chain === "evm") connectWeb3();
    if (chain === "sol") connectSol();
  }

  function toggleSaveSession(chain) {
    const entry = sessionsRef.current[chain];
    if (!entry) return;
    writeSessions({ ...sessionsRef.current, [chain]: { ...entry, saved: !entry.saved } });
    setConnectMsg(
      entry.saved
        ? "Session-Speicherung entfernt."
        : "Session gespeichert — wird beim nächsten Login wiederhergestellt."
    );
  }

  async function showPanel(name) {
    stopScan();
    setScanText("");
    setQrImage("");
    setActionMsg("");
    setPanel(name);
    if (name === "balance") {
      setBalanceRows([]);
      setTokenRows([]);
      const net = networksRef.current;
      const jobs = [
        tonAddress
          ? fetchTonJettons(tonAddress, networkFor(net, "ton")).then((rows) =>
              rows.map((r) => ["Jetton (TON " + networkFor(net, "ton") + ")", r])
            )
          : Promise.resolve([]),
        evmAddress
          ? fetchEvmTokens(evmAddress, networkFor(net, "evm")).then((rows) =>
              rows.map((r) => ["ERC-20 (EVM " + networkFor(net, "evm") + ")", r])
            )
          : Promise.resolve([]),
        solAddress
          ? fetchSolTokens(solAddress, networkFor(net, "sol")).then((rows) =>
              rows.map((r) => ["SPL-Token (SOL " + networkFor(net, "sol") + ")", r])
            )
          : Promise.resolve([]),
      ];
      try {
        setBalanceRows(await fetchBalances({ rfof: sessionAccount() || identity.account, ton: tonAddress, evm: evmAddress, sol: solAddress }, net));
        setTokenRows((await Promise.all(jobs)).flat());
      } catch (err) {
        setAction("Saldenabruf fehlgeschlagen: " + err.message, true);
      }
    }
    if (name === "history") {
      setHistoryRows([]);
      const net = networksRef.current;
      const jobs = [];
      if (sessionAccount() || identity.account) {
        jobs.push(fetchRfofHistory(sessionAccount() || identity.account).catch((e) => [{ chain: "RFOF", direction: "err", counterparty: "—", amount: e.message, when: "", ref: "" }]));
      }
      if (tonAddress) {
        jobs.push(fetchTonHistory(tonAddress, networkFor(net, "ton")).catch((e) => [{ chain: "TON", direction: "err", counterparty: "—", amount: e.message, when: "", ref: "" }]));
      }
      if (evmAddress) {
        jobs.push(fetchEvmHistory(evmAddress, networkFor(net, "evm")).catch((e) => [{ chain: "EVM", direction: "err", counterparty: "—", amount: e.message, when: "", ref: "" }]));
      }
      if (solAddress) {
        jobs.push(fetchSolHistory(solAddress, networkFor(net, "sol")).catch((e) => [{ chain: "SOL", direction: "err", counterparty: "—", amount: e.message, when: "", ref: "" }]));
      }
      setHistoryRows((await Promise.all(jobs)).flat());
    }
    if (name === "receive") {
      const addr = tonAddress || evmAddress || solAddress || rfofAddressFor("12");
      if (addr) {
        setReceiveAddr(addr);
        try {
          setQrImage(await makeQr(addr));
        } catch (err) {
          setAction("QR-Fehler: " + err.message, true);
        }
      }
    }
    if (name === "scan") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const tick = () => {
          if (!streamRef.current) return;
          const text = scanFromVideo(videoRef.current, canvasRef.current);
          if (text) {
            stopScan();
            setScanText(text);
            setAction("QR erkannt: " + text);
            return;
          }
          scanRafRef.current = requestAnimationFrame(tick);
        };
        scanRafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        setAction("Kamera nicht verfügbar: " + err.message, true);
      }
    }
  }

  function rfofAddressFor(words) {
    return (records[words] && records[words].address) || (words === "12" ? identity.rfof12 : identity.rfof24) || "";
  }

  async function disconnectTon() {
    if (tonConnectUI) {
      try {
        await tonConnectUI.disconnect();
      } catch (err) {}
    }
    setTonAddress("");
    setConnectMsg("TON getrennt.");
  }

  function disconnectEvm() {
    setEvmAddress("");
    setConnectMsg("Web3 getrennt (Provider bleibt installiert).");
  }

  async function disconnectSol() {
    const provider = (window.phantom && window.phantom.solana) || window.solana;
    if (provider && provider.disconnect) {
      try {
        await provider.disconnect();
      } catch (err) {}
    }
    setSolAddress("");
    setConnectMsg("Solana getrennt.");
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      setAction(label + " kopiert.");
    } catch (err) {
      setAction("Kopieren fehlgeschlagen — bitte manuell markieren.", true);
    }
  }

  async function onSend(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    const chainKey = data.chain;
    const to = data.to.trim();
    const amountRaw = data.amount.trim();
    if (!to || !amountRaw) {
      setAction("Adresse und Betrag angeben.", true);
      return;
    }
    const jobs = {
      rfof: () =>
        rfofTransfer(
          sessionAccount() || identity.account,
          to,
          Math.floor(Number(amountRaw)),
          sessionToken()
        ).then((res) => "OpTransfer verankert in Block " + res.height + " (" + res.hash.slice(0, 16) + "…)"),
      ton: () => sendTon(tonConnectUI, to, amountRaw),
      evm: () => sendEvm(evmAddress, to, amountRaw),
      sol: () => sendSol((window.phantom && window.phantom.solana) || window.solana, solAddress, to, amountRaw),
    };
    if (!jobs[chainKey]) {
      setAction("Kette nicht verbunden.", true);
      return;
    }
    setSending(true);
    setAction("Warte auf Bestätigung in der Wallet …");
    try {
      const res = await jobs[chainKey]();
      setAction("Transaktion gesendet: " + (res && res.hash ? res.hash : res));
    } catch (err) {
      setAction("Senden fehlgeschlagen: " + (err.message || err), true);
    } finally {
      setSending(false);
    }
  }

  async function onSwapQuote(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setQuoteOk(false);
      setQuoteMsg("Betrag angeben.");
      return;
    }
    setQuote(null);
    setQuoteMsg("Lade Quote …");
    setQuoteOk(true);
    try {
      const res = await fetchSwapQuote(data.from, data.to, amount);
      setQuoteLabel(data.to.toUpperCase());
      if (res) {
        setQuote(res);
        setQuoteMsg("");
      } else {
        setQuoteOk(false);
        setQuoteMsg("Keine Kurse für diese Paarung verfügbar.");
      }
    } catch (err) {
      setQuoteOk(false);
      setQuoteMsg("Quote fehlgeschlagen: " + err.message);
    }
  }

  async function onReceiveChain(event) {
    const addr = event.target.value;
    if (!addr) return;
    setReceiveAddr(addr);
    try {
      setQrImage(await makeQr(addr));
    } catch (err) {
      setAction("QR-Fehler: " + err.message, true);
    }
  }

  async function connectTon() {
    if (tonAddress) {
      setConnectMsg("TON bereits verbunden: " + tonAddress);
      return;
    }
    try {
      await loadTonSdk();
      if (!tonConnectUI) {
        tonConnectUI = new window.TonConnectUI.TonConnectUI({
          manifestUrl: new URL("../../tonconnect-manifest.json", window.location.href).toString(),
        });
        tonConnectUI.onStatusChange((wallet) => {
          const addr = wallet && wallet.account ? wallet.account.address : "";
          setTonAddress(addr);
          if (addr) {
            touchSession("ton", addr, true);
            setConnectMsg("TON verbunden: " + addr);
          }
        });
      }
      setConnectMsg("TON Connect geöffnet - Wallet im Modal auswählen …");
      tonConnectUI.openModal();
    } catch (err) {
      setConnectMsg("TON Connect Fehler: " + err.message, true);
    }
  }

  async function connectWeb3() {
    if (evmAddress) {
      setConnectMsg("Web3 bereits verbunden: " + evmAddress);
      return;
    }
    if (!window.ethereum) {
      setConnectMsg("Kein Web3-Provider gefunden (z. B. MetaMask installieren).", true);
      return;
    }
    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      setEvmAddress(accounts[0] || "");
      if (accounts[0]) touchSession("evm", accounts[0], true);
      setConnectMsg("Web3 verbunden: " + (accounts[0] || ""));
      if (!window.ethereum._rfofBound) {
        window.ethereum._rfofBound = true;
        window.ethereum.on?.("accountsChanged", (accs) => {
          setEvmAddress(accs[0] || "");
          if (accs[0]) setConnectMsg("Web3-Konto gewechselt: " + short(accs[0]));
        });
      }
    } catch (err) {
      setConnectMsg("Web3-Verbindung abgelehnt: " + (err.message || err.code), true);
    }
  }

  async function connectSol() {
    if (solAddress) {
      setConnectMsg("Solana bereits verbunden: " + solAddress);
      return;
    }
    const provider = (window.phantom && window.phantom.solana) || window.solana;
    if (!provider) {
      setConnectMsg("Kein Solana-Provider gefunden (z. B. Phantom installieren).", true);
      return;
    }
    try {
      const res = await provider.connect();
      const pk = (res.publicKey || provider.publicKey).toString();
      setSolAddress(pk);
      touchSession("sol", pk, true);
      setConnectMsg("Solana verbunden.");
    } catch (err) {
      setConnectMsg("Solana-Verbindung abgelehnt: " + (err.message || err.code), true);
    }
  }

  async function logout() {
    const token = sessionToken();
    if (token) {
      try {
        await api("/api/account/logout", { method: "POST", headers: { "X-RFOF-Session": token } });
      } catch (err) {}
    }
    if (tonConnectUI) {
      try {
        tonConnectUI.disconnect();
      } catch (err) {}
    }
    clearSession();
    window.location.href = "../../index.html";
  }

  async function createPhrases(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    if (data.password !== data.password2) {
      setWalletOk(false);
      setWalletMsg("Wallet-Passwörter stimmen nicht überein.");
      return;
    }
    if (data.password.length < 8) {
      setWalletOk(false);
      setWalletMsg("Wallet-Passwort: mindestens 8 Zeichen.");
      return;
    }
    try {
      const next = { ...records };
      for (const words of ["12", "24"]) {
        if (next[words]) continue;
        const mnemonic = await generateMnemonic(Number(words));
        const seed = await mnemonicToSeed(mnemonic);
        const address = await deriveRfofAddress(seed);
        const record = await encryptPhrase(data.password, mnemonic);
        record.address = address;
        record.words = Number(words);
        next[words] = record;
      }
      saveWalletRecords(next);
      setRecords(next);
      setWalletOk(true);
      setWalletMsg("RFOF-Wallet erzeugt (12 + 24 Wörter). Beide liegen nur AES-256-GCM verschlüsselt ab.");
    } catch (err) {
      setWalletOk(false);
      setWalletMsg("Fehler: " + err.message);
    }
  }

  function showPhrase(words, mnemonic) {
    setPhrase((prev) => ({ ...prev, [words]: mnemonic }));
    if (phraseTimers.current[words]) clearTimeout(phraseTimers.current[words]);
    phraseTimers.current[words] = setTimeout(() => {
      setPhrase((prev) => ({ ...prev, [words]: "" }));
    }, 60000);
  }

  async function revealPhrase(event, words) {
    event.preventDefault();
    const record = records[words];
    if (!record) return;
    const password = new FormData(event.target).get("password") || "";
    try {
      showPhrase(words, await decryptPhrase(password, record));
      setWalletOk(true);
      setWalletMsg("Die Phrase wird in 60 s automatisch ausgeblendet.");
    } catch (err) {
      const dk = deviceKey();
      if (dk) {
        try {
          showPhrase(words, await decryptPhrase(dk, record));
          setWalletOk(true);
          setWalletMsg("Geräteschlüssel verwendet - Phrase wird in 60 s ausgeblendet.");
          return;
        } catch (err2) {}
      }
      setWalletOk(false);
      setWalletMsg("Falsches Wallet-Passwort.");
    }
  }

  if (!session) {
    return (
      <>
        <header>
          <h1>
            RFOF <span>PoWS</span> Wallet
          </h1>
          <div className="chaininfo">Nicht eingeloggt.</div>
        </header>
        <main>
          <section className="card">
            <h2>Login erforderlich</h2>
            <p>
              Diese Wallet-UI ist nur nach Login erreichbar. Bitte zuerst im
              Haupt-Portal anmelden (Benutzername/Passwort oder Social-Login).
            </p>
            <a className="gate-link" href="../../index.html">
              Zum Login →
            </a>
          </section>
        </main>
        <footer>RFOF Mining-Blockchain — PoWS-Prototyp (Proof of Work &amp; Stake)</footer>
      </>
    );
  }

  const rfof12 = (records["12"] && records["12"].address) || identity.rfof12;
  const rfof24 = (records["24"] && records["24"].address) || identity.rfof24;

  return (
    <>
      <header>
        <div className="topbar">
          <div className="topbar-left">
            <button
              className={tonAddress ? "connect-btn ton connected" : "connect-btn ton"}
              type="button"
              title={tonAddress ? "TON verbunden — klicken zum Trennen" : "TON-Wallet per TonConnect verbinden"}
              onClick={() => (tonAddress ? disconnectTon() : connectTon())}
            >
              <b>TON Connect</b>&nbsp;{tonAddress ? "✓ " + short(tonAddress) : ""}
            </button>
            <div className="web3-wrap">
              <button
                className={evmAddress || solAddress ? "connect-btn web3 connected" : "connect-btn web3"}
                type="button"
                title={evmAddress || solAddress ? "Web3 verbunden — Wallets verwalten" : "EVM- und Solana-Wallets verbinden (MetaMask, Phantom)"}
                onClick={() => setWeb3Open(!web3Open)}
              >
                <b>Web3 Connect</b>&nbsp;{
                  evmAddress && solAddress
                    ? "✓ " + short(evmAddress) + " · " + short(solAddress)
                    : evmAddress
                      ? "✓ " + short(evmAddress)
                      : solAddress
                        ? "✓ " + short(solAddress)
                        : ""
                }
                <span className={"web3-caret" + (web3Open ? " open" : "")}>▾</span>
            </button>
              {web3Open && (
                <div className="web3-menu">
                  <div className="web3-menu-row">
                    <span className="web3-menu-name">EVM (ETH) — MetaMask / Phantom</span>
                    {evmAddress ? (
                      <>
                        <span className="web3-menu-addr" title={evmAddress}>{evmAddress}</span>
                        <button type="button" className="web3-menu-btn" onClick={() => { disconnectEvm(); }}>Trennen</button>
                      </>
                    ) : (
                      <button type="button" className="web3-menu-btn primary" onClick={() => { connectWeb3(); setWeb3Open(false); }}>Verbinden</button>
                    )}
                  </div>
                  <div className="web3-menu-row">
                    <span className="web3-menu-name">SOL — Phantom</span>
                    {solAddress ? (
                      <>
                        <span className="web3-menu-addr" title={solAddress}>{solAddress}</span>
                        <button type="button" className="web3-menu-btn" onClick={() => { disconnectSol(); }}>Trennen</button>
                      </>
                    ) : (
                      <button type="button" className="web3-menu-btn primary" onClick={() => { connectSol(); setWeb3Open(false); }}>Verbinden</button>
                    )}
                  </div>
                  <div className="web3-menu-hint">SOL-Wallets (Phantom) sind unter Web3 Connect; TON-Wallets unter TON Connect.</div>
                </div>
              )}
            </div>
          </div>
          <div className="topbar-right">
            <button
              className={settingsOpen ? "settings-btn active" : "settings-btn"}
              type="button"
              onClick={() => setSettingsOpen(!settingsOpen)}
            >
              Einstellungen
            </button>
            <button className="logout-btn" type="button" onClick={logout}>
              Abmelden
            </button>
          </div>
        </div>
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
        <section className="card balance-hero">
          <div className="balance-label">
            Gesamtbalance (USD · {Object.values(networks).some((n) => n === "test") ? "Testnet aktiv" : "Mainnet"})
          </div>
          <div className="balance-total">
            {!tonAddress && !evmAddress && !solAddress
              ? "0.000"
              : portfolio && portfolio.totalUsd != null
                ? "$" + portfolio.totalUsd.toFixed(2)
                : "…"}
          </div>
          <div className="balance-coins">
            {portfolio && portfolio.rows.length
              ? portfolio.rows.map((r) => (
                  <span className="balance-coin" key={r.key}>
                    <b>{r.amount != null ? r.amount.toFixed(4) : "—"} {r.label}</b>
                    {r.usd != null ? " ≈ $" + r.usd.toFixed(2) : ""}
                  </span>
                ))
              : (!tonAddress && !evmAddress && !solAddress) && (
                  <span className="balance-coin muted">RFOF · TON · ETH · SOL — oben links verbinden</span>
                )}
          </div>
          {portfolioMsg && <div className="block muted">{portfolioMsg}</div>}
        </section>
        {settingsOpen && (
          <section className="card settings">
            <div className="settings-head">
              {settingsView === "profile" ? (
                <button type="button" className="settings-back" onClick={() => setSettingsView("main")}>← Einstellungen</button>
              ) : (
                <button type="button" className="settings-back" onClick={() => setSettingsView("profile")}>👤 Profil</button>
              )}
            </div>
            {settingsView === "profile" ? (
              <ProfileHub
                account={session || identity.account}
                maskName={identity.account}
                rfof12={rfof12}
                rfof24={rfof24}
                ton={tonAddress}
                evm={evmAddress}
                sol={solAddress}
                ok={ok}
                info={info}
                phraseStatus={{ "12": !!(records["12"] || identity.rfof12), "24": !!(records["24"] || identity.rfof24) }}
                hasDeviceKey={!!deviceKey()}
              />
            ) : (
            <>
            <h2>Einstellungen · RFOF-Wallet</h2>
            <div className="block">
              Account: <b>{session}</b>
            </div>
            <div className="block">
              Maskierungsname: <b>{identity.account || "-"}</b>
            </div>
            <div className="block">
              RFOF-Adresse (12 W): <b>{rfof12 || "-"}</b>
            </div>
            <div className="block">
              RFOF-Adresse (24 W): <b>{rfof24 || "-"}</b>
            </div>
            <div className="block">
              TON: <b>{tonAddress || "nicht verbunden"}</b>
            </div>
            <div className="block">
              EVM (ETH): <b>{evmAddress || "nicht verbunden"}</b>
            </div>
            <div className="block">
              SOL: <b>{solAddress || "nicht verbunden"}</b>
            </div>
            <h3>Sessions (wie in Tonkeeper)</h3>
            {Object.keys(sessions).length === 0 && (
              <div className="block muted">
                Noch keine Session — oben links mit TON, Web3 oder Solana verbinden.
              </div>
            )}
            {Object.entries(sessions).map(([chain, entry]) => {
              const labels = {
                ton: "TON Connect",
                evm: "Web3 (EVM)",
                sol: "Solana",
                login: "Login-Session (Node)",
              };
              const addr = { ton: tonAddress, evm: evmAddress, sol: solAddress, login: session }[chain];
              const elapsed = entry.startedAt
                ? fmtElapsed(nowTs - new Date(entry.startedAt).getTime())
                : "";
              return (
                <div className="session-row" key={chain}>
                  <div className="session-info">
                    <span className="session-name">
                      {labels[chain] || chain}: <b>{addr ? addr : "aus"}</b>
                      {entry.saved && <span className="session-saved"> · gespeichert</span>}
                    </span>
                    <span className="session-meta">
                      {entry.startedAt
                        ? "aktiv seit " + fmtDateTime(entry.startedAt) + " · ⏱ " + (elapsed || "…")
                        : "Zeitstempel folgt bei der nächsten Freigabe"}
                      {entry.hash ? " · hash " + shortHash(entry.hash) : ""}
                      {entry.ip ? " · IP " + entry.ip : ""}
                    </span>
                  </div>
                  <label
                    className="switch"
                    title={chain === "login" ? "Abmelden" : "Aktivieren fordert Freigabe in der Wallet an (z. B. Tonkeeper)"}
                  >
                    <input
                      type="checkbox"
                      checked={!!addr}
                      onChange={() => toggleSession(chain)}
                    />
                    <span className="slider" />
                  </label>
                  {chain !== "login" && (
                    <button
                      className={entry.saved ? "session-save saved" : "session-save"}
                      type="button"
                      title="Session mit + speichern (wird beim nächsten Login wiederhergestellt) bzw. Speicherung entfernen"
                      onClick={() => toggleSaveSession(chain)}
                    >
                      {entry.saved ? "✓" : "+"}
                    </button>
                  )}
                </div>
              );
            })}
            <div className="block muted">
              Sessions erscheinen erst, wenn sie entstanden sind — über die Connect-Buttons (TON / Web3 / Solana) oder den Login.
              Schalter an = Freigabe in der Wallet anfordern (Tonkeeper/MetaMask/Phantom), aus = trennen. Mit + bleibt die
              Session gespeichert und wird beim nächsten Login automatisch wiederhergestellt.
            </div>
            {(!records["12"] || !records["24"]) && (
              <div className="phrase-block">
                <h3>RFOF-Wallet erzeugen</h3>
                <form onSubmit={createPhrases}>
                  <label>
                    Wallet-Passwort (verschlüsselt die Phrasen)
                    <input name="password" type="password" autoComplete="new-password" minLength={8} required />
                  </label>
                  <label>
                    Wallet-Passwort wiederholen
                    <input name="password2" type="password" autoComplete="new-password" minLength={8} required />
                  </label>
                  <button type="submit">RFOF-Wallet erzeugen (12 + 24 Wörter)</button>
                </form>
              </div>
            )}
            {["12", "24"].filter((words) => records[words]).map((words) => (
              <div className="phrase-block" key={words}>
                <h3>
                  {words}-Wörter-Phrase (RFOF-Adresse {words === "12" ? "1" : "2"})
                </h3>
                <form onSubmit={(event) => revealPhrase(event, words)}>
                  <label>
                    Wallet-Passwort{!deviceKey() ? "" : " (leer = Geräteschlüssel)"}
                    <input
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required={!deviceKey()}
                    />
                  </label>
                  <button type="submit">RFOF-Phrase einsehen</button>
                </form>
                {phrase[words] && <pre className="phrase-box">{phrase[words]}</pre>}
              </div>
            ))}
            {walletMsg && <div className={walletOk ? "result ok" : "result err"}>{walletMsg}</div>}
            </>
            )}
          </section>
        )}

        {tab === "home" && (
        <>
        <section className="card">
          <h2>Wallet-Adressen</h2>
          <div className="block">
            Account: <b>{identity.account || session}</b>
          </div>
          {[
            ["RFOF (12 W)", rfof12],
            ["RFOF (24 W)", rfof24],
            ["TON", tonAddress],
            ["EVM (ETH)", evmAddress],
            ["SOL", solAddress],
          ].map(([name, value]) => (
            <div className="block addr-row" key={name}>
              <span>
                {name}: <b>{value || "nicht verbunden"}</b>
              </span>
              {value && (
                <button className="copy-btn" type="button" title="Adresse kopieren" onClick={() => copyText(value, name)}>
                  Kopieren
                </button>
              )}
            </div>
          ))}
          <div className="net-row">
            <span className="net-label">Netzwerke (Test/Main je Kette):</span>
            {["rfof", "ton", "evm", "sol"].map((key) => (
              <button
                type="button"
                key={key}
                title="Zwischen Test- und Mainnet dieser Kette umschalten"
                className={networks[key] === "test" ? "net-btn test" : "net-btn"}
                onClick={() => toggleNetwork(key)}
              >
                {key.toUpperCase()} · {networks[key] === "test" ? "Testnet" : "Mainnet"}
              </button>
            ))}
          </div>
          <div className="target-row">
            {[
              ["balance", "Balance"],
              ["send", "Senden"],
              ["receive", "Empfangen"],
              ["scan", "QR-Scan"],
              ["swap", "Swap"],
              ["history", "Historie"],
            ].map(([key, label]) => (
              <button
                className={panel === key ? "target-btn active" : "target-btn"}
                type="button"
                key={key}
                onClick={() => (panel === key ? setPanel("") : showPanel(key))}
              >
                {label}
              </button>
            ))}
          </div>
          {panel === "balance" && (
            <div className="action-panel">
              <div className="panel-head">
                <h3>Balance (je Kette im gewählten Netz)</h3>
                <button className="panel-close" type="button" title="Panel schließen" onClick={() => setPanel("")}>✕</button>
              </div>
              {balanceRows.length === 0 && <div className="block muted">Lade Salden …</div>}
              {balanceRows.map(([name, value]) => (
                <div className="block" key={name}>
                  {name}: <b>{value || "…"}</b>
                </div>
              ))}
              {tokenRows.length > 0 && (
                <>
                  <h3 className="token-head">Token-Balances</h3>
                  {tokenRows.map(([name, value]) => (
                    <div className="block" key={name + value}>
                      {name}: <b>{value}</b>
                    </div>
                  ))}
                </>
              )}
              {!tonAddress && !evmAddress && !solAddress && !(sessionAccount() || identity.account) && (
                <div className="block muted">Keine Chain verbunden — oben verbinden.</div>
              )}
              <button className="refresh-btn" type="button" onClick={() => showPanel("balance")}>Aktualisieren</button>
            </div>
          )}
          {panel === "send" && (
            <div className="action-panel">
              <div className="panel-head">
                <h3>Senden</h3>
                <button className="panel-close" type="button" title="Panel schließen" onClick={() => setPanel("")}>✕</button>
              </div>
              <form onSubmit={onSend}>
                <label>
                  Kette
                  <select name="chain" defaultValue={(sessionAccount() || identity.account) ? "rfof" : "ton"}>
                    <option value="rfof" disabled={!(sessionAccount() || identity.account)}>RFOF (on-chain OpTransfer)</option>
                    <option value="ton" disabled={!tonAddress}>TON (TonConnect)</option>
                    <option value="evm" disabled={!evmAddress}>EVM (MetaMask)</option>
                    <option value="sol" disabled={!solAddress}>SOL (Phantom)</option>
                  </select>
                </label>
                <label>
                  Empfänger
                  <input name="to" autoComplete="off" defaultValue={scanText} placeholder="Account-Name oder Adresse einfügen oder per QR scannen" />
                </label>
                <label>
                  Betrag
                  <input name="amount" inputMode="decimal" placeholder="z. B. 0.1" />
                </label>
                <button type="submit" disabled={sending}>{sending ? "Warte auf Bestätigung …" : "Transfer senden"}</button>
              </form>
              <div className="block muted">RFOF-Transfers verankert die Node als OpTransfer (Kind 3) on-chain; Empfänger ist der Account-Name (Maskierungsname).</div>
            </div>
          )}
          {panel === "receive" && (
            <div className="action-panel">
              <div className="panel-head">
                <h3>Empfangen</h3>
                <button className="panel-close" type="button" title="Panel schließen" onClick={() => setPanel("")}>✕</button>
              </div>
              <label>
                Adresse
                <select defaultValue="" onChange={onReceiveChain}>
                  <option value="" disabled>Adresse wählen</option>
                  {rfofAddressFor("12") && <option value={rfofAddressFor("12")}>RFOF (12 W)</option>}
                  {rfofAddressFor("24") && <option value={rfofAddressFor("24")}>RFOF (24 W)</option>}
                  {tonAddress && <option value={tonAddress}>TON</option>}
                  {evmAddress && <option value={evmAddress}>EVM (ETH)</option>}
                  {solAddress && <option value={solAddress}>SOL</option>}
                </select>
              </label>
              {receiveAddr && (
                <div className="block addr-row">
                  <span><b>{receiveAddr}</b></span>
                  <button className="copy-btn" type="button" onClick={() => copyText(receiveAddr, "Adresse")}>Kopieren</button>
                </div>
              )}
              {qrImage && (
                <div className="qr-box">
                  <img src={qrImage} alt="QR-Code der Empfangsadresse" width="220" height="220" />
                </div>
              )}
            </div>
          )}
          {panel === "scan" && (
            <div className="action-panel">
              <div className="panel-head">
                <h3>QR-Scan (Kamera)</h3>
                <button className="panel-close" type="button" title="Panel schließen" onClick={() => setPanel("")}>✕</button>
              </div>
              <div className="block muted">Kamera aktiv — QR ins Bild halten.</div>
              <video ref={videoRef} className="scan-video" muted playsInline />
              <canvas ref={canvasRef} className="scan-canvas" />
              <button type="button" onClick={stopScan}>Scan beenden</button>
            </div>
          )}
          {panel === "swap" && (
            <div className="action-panel">
              <div className="panel-head">
                <h3>Swap (DEX-Integration)</h3>
                <button className="panel-close" type="button" title="Panel schließen" onClick={() => setPanel("")}>✕</button>
              </div>
              <div className="target-row">
                <button type="button" onClick={() => openSwap("ton")} disabled={!tonAddress}>TON → STON.fi</button>
                <button type="button" onClick={() => openSwap("evm")} disabled={!evmAddress}>ETH → Uniswap</button>
                <button type="button" onClick={() => openSwap("sol")} disabled={!solAddress}>SOL → Jupiter</button>
              </div>
              <SwapQuoteForm onSubmit={onSwapQuote} />
              {quote && (
                <div className="block">
                  Quote: <b>{quote.usdValue != null ? "$" + quote.usdValue.toFixed(2) : "…"}</b>
                  {quote.outAmount ? <> → <b>{quote.outAmount} {quoteLabel}</b></> : null}
                </div>
              )}
              {quoteMsg && <div className={quoteOk ? "result ok" : "result err"}>{quoteMsg}</div>}
              <div className="block muted">In-App-Quote via CoinGecko-Kurse; Ausführung weiterhin als Deep-Link in die DEX.</div>
            </div>
          )}
          {panel === "history" && (
            <div className="action-panel">
              <div className="panel-head">
                <h3>Transaktionshistorie (je Adresse, gewähltes Netz)</h3>
                <button className="panel-close" type="button" title="Panel schließen" onClick={() => setPanel("")}>✕</button>
              </div>
              {historyRows.length === 0 && <div className="block muted">Lade Historie …</div>}
              {historyRows.map((row, i) => (
                <div className={"history-row" + (row.direction === "err" ? " err" : "")} key={row.ref + i}>
                  <span className={"history-dir " + row.direction}>{row.direction === "in" ? "↓ eingehend" : row.direction === "out" ? "↑ ausgehend" : "· " + row.chain}</span>
                  <span className="history-main">{row.amount} · {row.chain}</span>
                  <span className="history-meta">{row.counterparty && row.counterparty !== "—" ? "von/zu " + row.counterparty + " · " : ""}{row.when}</span>
                  {row.ref && <span className="history-ref">{row.ref}</span>}
                </div>
              ))}
              {!tonAddress && !evmAddress && !solAddress && !(sessionAccount() || identity.account) && (
                <div className="block muted">Keine Chain verbunden — oben verbinden.</div>
              )}
              <button className="refresh-btn" type="button" onClick={() => showPanel("history")}>Aktualisieren</button>
            </div>
          )}
          {scanText && <div className="block">Gescannt: <b>{scanText}</b></div>}
          {actionMsg && <div className={actionOk ? "result ok" : "result err"}>{actionMsg}</div>}
          {walletMsg && <div className={walletOk ? "result ok" : "result err"}>{walletMsg}</div>}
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

        </>
        )}
        {tab === "docs" && (
        <section className="card docs">
          <h2>API &amp; Docs</h2>
          <p className="docs-hint">
            Alle {abi.api.endpoints.length} Endpunkte der Node-API (ABI v{abi.version}) —
            direkt hier ausführen, ohne selbst zu codieren. Spezifikation:
            <code> sdk/abi/rfof-abi.json</code>
          </p>
          <div className="docs-overview">
            {abi.api.endpoints.map((e) => (
              <button
                type="button"
                className={docsEndpoint === e.name ? "docs-row active" : "docs-row"}
                key={e.name}
                onClick={() => {
                  setDocsEndpoint(e.name);
                  setDocsValues({});
                  setDocsResult("");
                }}
              >
                <span className={"docs-method m-" + e.method.toLowerCase()}>{e.method}</span>
                <span className="docs-path">{e.path}</span>
                <span className="docs-desc-short">{e.description}</span>
              </button>
            ))}
          </div>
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
          <section className="card">
            <h3>TGRAM-Doku (zusammengeführt — kopiert und hinzugefügt, nichts entfernt)</h3>
            <p className="docs-desc">
              Die Doku-Zentrale der TGRAM-Mini-App bündelt dieselben Themen: Kabel-Box
              (16 Steckdosen), TLPFG-Launchpad, Browser mit vereinter Registry, Stars,
              KI-Wächter. Hier direkt ausführbar:
            </p>
            <p className="docs-desc">
              <a href="https://rfof-network.github.io/TGRAM/app/index.html#docs" target="_blank" rel="noopener noreferrer">TGRAM-Doku öffnen</a>
              {" · "}
              <a href="https://rfof-network.github.io/TGRAM/app/index.html" target="_blank" rel="noopener noreferrer">TGRAM-Mini-App öffnen</a>
            </p>
          </section>
          <section className="card">
            <h3>PRAI-Doku (zusammengeführt — kopiert und hinzugefügt, nichts entfernt)</h3>
            <p className="docs-desc">
              Die PRAI-MTK-NEC-Website dokumentiert: Alchemy 14 APIs (Node, NFT,
              Prices, Transfers), Byte-Matrix, Bonding Curves und souveräne Parität
              sowie PRAI Guardian &amp; Axiome:
            </p>
            <p className="docs-desc">
              <a href="https://rfof-network.github.io/PRAI-MTK-NEC/" target="_blank" rel="noopener noreferrer">PRAI-MTK-NEC öffnen</a>
            </p>
          </section>
        </section>
        )}
        {tab === "home" && (
        <section className="card">
          <h2>Status</h2>
          <div className={ok ? "result ok" : "result err"}>
            {message || "bereit"}
          </div>
        </section>
        )}
        {tab === "appcenter" && <AppCenter accountKey={session || identity.account} tonAddress={tonAddress} />}
        {tab === "ai" && <AiHub />}
        {tab === "gaming" && <GamingHub />}
        <nav className="bottom-nav">
          {[
            ["appcenter", "🧩", "App Center"],
            ["home", "🏠", "Home"],
            ["ai", "🤖", "AI"],
            ["gaming", "🎮", "Gaming Hub"],
            ["docs", "📄", "Docs"],
          ].map(([key, icon, label]) => (
            <button
              key={key}
              type="button"
              className={tab === key ? "nav-btn active" : "nav-btn"}
              onClick={() => setTab(key)}
            >
              <span className="nav-icon">{icon}</span>
              <span className="nav-label">{label}</span>
            </button>
          ))}
        </nav>
      </main>
      <footer>RFOF Mining-Blockchain — PoWS-Prototyp (Proof of Work &amp; Stake)</footer>
    </>
  );
}

function SwapQuoteForm({ onSubmit }) {
  return (
    <form onSubmit={onSubmit} className="quote-form">
      <label>
        Von
        <select name="from" defaultValue="ton">
          <option value="ton">TON</option>
          <option value="evm">ETH</option>
          <option value="sol">SOL</option>
        </select>
      </label>
      <label>
        Nach
        <select name="to" defaultValue="evm">
          <option value="ton">TON</option>
          <option value="evm">ETH</option>
          <option value="sol">SOL</option>
        </select>
      </label>
      <label>
        Betrag
        <input name="amount" inputMode="decimal" placeholder="z. B. 1" />
      </label>
      <button type="submit">Quote berechnen</button>
    </form>
  );
}
