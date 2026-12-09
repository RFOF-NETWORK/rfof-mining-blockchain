import QRCode from "qrcode";
import jsQR from "jsqr";

let solanaWeb3Promise = null;

function loadSolanaWeb3() {
  if (!solanaWeb3Promise) {
    solanaWeb3Promise = new Promise((resolve, reject) => {
      if (window.solanaWeb3) return resolve(window.solanaWeb3);
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@solana/web3.js@1.95.8/lib/index.iife.min.js";
      script.onload = () => (window.solanaWeb3 ? resolve(window.solanaWeb3) : reject(new Error("solanaWeb3 fehlt nach dem Laden")));
      script.onerror = () => reject(new Error("Solana web3.js konnte nicht geladen werden"));
      document.head.appendChild(script);
    });
  }
  return solanaWeb3Promise;
}

export const NETWORKS = {
  rfof: { test: "Testnet (RFOF Node)", main: "Mainnet (RFOF Node)" },
  ton: { test: "https://testnet.tonapi.io", main: "https://tonapi.io" },
  evm: { test: "https://ethereum-sepolia-rpc.publicnode.com", main: "https://ethereum-rpc.publicnode.com" },
  sol: { test: "https://api.devnet.solana.com", main: "https://api.mainnet-beta.solana.com" },
};

export const EVM_EXPLORER = {
  test: "https://eth-sepolia.blockscout.com",
  main: "https://eth.blockscout.com",
};

export function networkFor(networks, chainKey) {
  return (networks && networks[chainKey]) || "main";
}

async function tonBalance(addr, net = "main") {
  const res = await fetch(NETWORKS.ton[net] + "/v2/accounts/" + encodeURIComponent(addr), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error("tonapi " + res.status);
  const data = await res.json();
  return (Number(data.balance) / 1e9).toFixed(4) + " TON";
}

async function evmBalance(addr, net = "main") {
  const res = await fetch(NETWORKS.evm[net], {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [addr, "latest"] }),
  });
  if (!res.ok) throw new Error("RPC " + res.status);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "RPC-Fehler");
  return (Number(BigInt(data.result)) / 1e18).toFixed(6) + " ETH";
}

async function solBalance(addr, net = "main") {
  const res = await fetch(NETWORKS.sol[net], {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [addr] }),
  });
  if (!res.ok) throw new Error("RPC " + res.status);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "RPC-Fehler");
  return (data.result.value / 1e9).toFixed(6) + " SOL";
}

export async function rfofBalance(accountId) {
  const res = await fetch("/api/balance/" + encodeURIComponent(accountId), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error("Node " + res.status);
  const data = await res.json();
  return data.balance + " RFOF";
}

export async function fetchBalances({ rfof: rfofAccount, ton, evm, sol }, networks) {
  const rows = [];
  if (rfofAccount) rows.push(["RFOF", rfofBalance(rfofAccount).catch((e) => "Fehler: " + e.message)]);
  if (ton) rows.push(["TON (" + networkFor(networks, "ton") + ")", tonBalance(ton, networkFor(networks, "ton")).catch((e) => "Fehler: " + e.message)]);
  if (evm) rows.push(["EVM (ETH, " + networkFor(networks, "evm") + ")", evmBalance(evm, networkFor(networks, "evm")).catch((e) => "Fehler: " + e.message)]);
  if (sol) rows.push(["SOL (" + networkFor(networks, "sol") + ")", solBalance(sol, networkFor(networks, "sol")).catch((e) => "Fehler: " + e.message)]);
  return Promise.all(rows.map(async ([name, p]) => [name, await p]));
}

const EVM_TOKENS = [
  { symbol: "USDT", address: "0xdac17f958d2ee523a2206206994597c13d831ec7", decimals: 6 },
  { symbol: "USDC", address: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", decimals: 6 },
  { symbol: "DAI", address: "0x6b175474e89094c44da98b954eedeac495271d0f", decimals: 18 },
  { symbol: "WETH", address: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", decimals: 18 },
];

async function evmCall(rpc, to, data) {
  const res = await fetch(rpc, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }),
  });
  if (!res.ok) throw new Error("RPC " + res.status);
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || "RPC-Fehler");
  return j.result;
}

function padAddress(addr) {
  return addr.toLowerCase().replace("0x", "").padStart(64, "0");
}

export async function fetchEvmTokens(evmAddr, net = "main", customTokens = []) {
  const rpc = NETWORKS.evm[net];
  const list = net === "main" ? EVM_TOKENS.concat(customTokens) : customTokens;
  const rows = await Promise.all(
    list.map(async (t) => {
      try {
        const raw = await evmCall(rpc, t.address, "0x70a08231" + padAddress(evmAddr));
        const amount = BigInt(raw) / 10n ** BigInt(t.decimals || 18);
        return t.symbol + ": " + amount.toString();
      } catch (err) {
        return t.symbol + ": Fehler (" + (err.message || "?") + ")";
      }
    })
  );
  return rows.filter((r) => !/: 0$/.test(r));
}

export async function fetchTonJettons(tonAddr, net = "main") {
  const res = await fetch(NETWORKS.ton[net] + "/v2/accounts/" + encodeURIComponent(tonAddr) + "/jettons", {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error("tonapi " + res.status);
  const data = await res.json();
  const rows = (data.jettons || []).map((j) => {
    const meta = j.jetton || {};
    const decimals = Number(meta.decimals ?? 9);
    const amount = Number(j.balance) / 10 ** decimals;
    const symbol = meta.symbol || meta.name || "Jetton";
    return symbol + ": " + amount.toFixed(Math.min(decimals, 4));
  });
  return rows.filter((r) => !/: 0(\.0+)?$/.test(r));
}

export async function fetchSolTokens(solAddr, net = "main") {
  const solanaWeb3 = await loadSolanaWeb3();
  const res = await fetch(NETWORKS.sol[net], {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getParsedTokenAccountsByOwner",
      params: [solAddr, { encoding: "jsonParsed" }],
    }),
  });
  if (!res.ok) throw new Error("RPC " + res.status);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "RPC-Fehler");
  const rows = (data.result.value || [])
    .map((acc) => {
      const info = acc.account.data.parsed.info;
      const ta = info.tokenAmount || {};
      const amount = Number(ta.uiAmountString || 0);
      return "SPL " + String(info.mint).slice(0, 8) + "…: " + amount.toFixed(4);
    })
    .filter((r) => !/: 0(\.0+)?$/.test(r));
  return rows;
}

export async function rfofTransfer(accountId, to, amount, token) {
  const res = await fetch("/api/transfer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "X-RFOF-Session": token } : {}),
    },
    body: JSON.stringify({ from: accountId, to, amount }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "Transfer fehlgeschlagen (" + res.status + ")");
  return body;
}

export async function fetchTonHistory(tonAddr, net = "main") {
  const res = await fetch(NETWORKS.ton[net] + "/v2/accounts/" + encodeURIComponent(tonAddr) + "/transactions", {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error("tonapi " + res.status);
  const data = await res.json();
  return (data.transactions || []).slice(0, 15).map((tx) => {
    const msg = tx.in_msg || {};
    const outgoing = !msg.source || msg.source === tonAddr;
    return {
      chain: "TON (" + net + ")",
      direction: outgoing && msg.destination ? "out" : "in",
      counterparty: outgoing ? msg.destination || "—" : msg.source || "—",
      amount: msg.value ? (Number(msg.value) / 1e9).toFixed(4) + " TON" : "—",
      when: tx.utime ? new Date(tx.utime * 1000).toLocaleString("de-DE") : "",
      ref: tx.hash || "",
    };
  });
}

export async function fetchEvmHistory(evmAddr, net = "main") {
  const res = await fetch(EVM_EXPLORER[net] + "/api/v2/addresses/" + encodeURIComponent(evmAddr) + "/transactions");
  if (!res.ok) throw new Error("Blockscout " + res.status);
  const data = await res.json();
  return (data.items || []).slice(0, 15).map((tx) => {
    const outgoing = (tx.from && tx.from.hash || "").toLowerCase() === evmAddr.toLowerCase();
    return {
      chain: "EVM (" + net + ")",
      direction: outgoing ? "out" : "in",
      counterparty: outgoing ? tx.to && tx.to.hash : tx.from && tx.from.hash,
      amount: tx.value ? (Number(tx.value) / 1e18).toFixed(6) + " ETH" : "—",
      when: tx.timestamp ? new Date(tx.timestamp).toLocaleString("de-DE") : "",
      ref: tx.hash || "",
    };
  });
}

export async function fetchSolHistory(solAddr, net = "main") {
  const res = await fetch(NETWORKS.sol[net], {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getSignaturesForAddress",
      params: [solAddr, { limit: 15 }],
    }),
  });
  if (!res.ok) throw new Error("RPC " + res.status);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "RPC-Fehler");
  return (data.result || []).map((s) => ({
    chain: "SOL (" + net + ")",
    direction: s.err ? "err" : "ok",
    counterparty: "—",
    amount: s.err ? "fehlgeschlagen" : "—",
    when: s.blockTime ? new Date(s.blockTime * 1000).toLocaleString("de-DE") : "",
    ref: s.signature || "",
  }));
}

export async function fetchRfofHistory(accountId) {
  const res = await fetch("/api/history/" + encodeURIComponent(accountId), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error("Node " + res.status);
  const data = await res.json();
  return (data.events || []).map((e) => ({
    chain: "RFOF",
    direction: e.direction,
    counterparty: e.counterparty,
    amount: e.amount + " RFOF",
    when: e.timestamp ? new Date(e.timestamp * 1000).toLocaleString("de-DE") : "Block " + e.height,
    ref: e.blockHash || "",
  }));
}

const COINGECKO_IDS = { ton: "the-open-network", evm: "ethereum", sol: "solana" };

export async function fetchSwapQuote(fromKey, toKey, amount) {
  const keys = [...new Set([fromKey, toKey])].filter((k) => COINGECKO_IDS[k]);
  if (keys.length < (fromKey === toKey ? 1 : 2)) return null;
  const ids = keys.map((k) => COINGECKO_IDS[k]).join(",");
  const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=" + ids + "&vs_currencies=usd");
  if (!res.ok) throw new Error("CoinGecko " + res.status);
  const prices = await res.json();
  const usd = (k) => prices[COINGECKO_IDS[k]] && prices[COINGECKO_IDS[k]].usd;
  const fromUsd = usd(fromKey);
  const toUsd = usd(toKey);
  if (!fromUsd || !toUsd) return null;
  const usdValue = Number(amount) * fromUsd;
  return { usdValue, outAmount: (usdValue / toUsd).toFixed(6) };
}

const PRICES_URL =
  "https://api.coingecko.com/api/v3/simple/price?ids=the-open-network,ethereum,solana&vs_currencies=usd";

export async function fetchPortfolio({ ton, evm, sol }) {
  const entries = [];
  if (ton) entries.push(["ton", "TON", tonBalance(ton)]);
  if (evm) entries.push(["evm", "ETH", evmBalance(evm)]);
  if (sol) entries.push(["sol", "SOL", solBalance(sol)]);
  const jobs = [
    fetch(PRICES_URL)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})),
    ...entries.map(([key, label, p]) =>
      p
        .then((text) => [key, label, parseFloat(text)])
        .catch(() => [key, label, null])
    ),
  ];
  const [prices, ...results] = await Promise.all(jobs);
  const rate = {
    ton: prices["the-open-network"] && prices["the-open-network"].usd,
    evm: prices.ethereum && prices.ethereum.usd,
    sol: prices.solana && prices.solana.usd,
  };
  const rows = results.map(([key, label, amount]) => ({
    key,
    label,
    amount: Number.isFinite(amount) ? amount : null,
    usd: Number.isFinite(amount) && rate[key] ? amount * rate[key] : null,
  }));
  const totalUsd = rows.reduce((sum, r) => sum + (r.usd || 0), 0);
  return { rows, totalUsd: rows.length && Number.isFinite(totalUsd) ? totalUsd : null };
}

export async function makeQr(text) {
  return QRCode.toDataURL(text, { width: 220, margin: 1 });
}

export async function sendTon(tonConnectUI, to, amountTon) {
  if (!tonConnectUI) throw new Error("TON zuerst verbinden");
  const value = BigInt(Math.round(Number(amountTon) * 1e9));
  if (value <= 0n) throw new Error("Betrag zu klein");
  const tx = {
    validUntil: Math.floor(Date.now() / 1000) + 600,
    messages: [{ address: to, amount: value.toString() }],
  };
  return tonConnectUI.sendTransaction(tx);
}

export async function sendEvm(from, to, amountEth) {
  if (!window.ethereum) throw new Error("Web3-Provider zuerst verbinden");
  const wei = BigInt(Math.round(Number(amountEth) * 1e18));
  if (wei <= 0n) throw new Error("Betrag zu klein");
  return window.ethereum.request({
    method: "eth_sendTransaction",
    params: [{ from, to, value: "0x" + wei.toString(16) }],
  });
}

export async function sendSol(provider, from, to, amountSol) {
  const lamports = Math.round(Number(amountSol) * 1e9);
  if (!Number.isFinite(lamports) || lamports <= 0) throw new Error("Betrag zu klein");
  if (!provider) throw new Error("Phantom zuerst verbinden");
  const solanaWeb3 = await loadSolanaWeb3();
  const connection = new solanaWeb3.Connection(solanaWeb3.clusterApiUrl("mainnet-beta"));
  const tx = new solanaWeb3.Transaction().add(
    solanaWeb3.SystemProgram.transfer({
      fromPubkey: new solanaWeb3.PublicKey(from),
      toPubkey: new solanaWeb3.PublicKey(to),
      lamports,
    })
  );
  tx.feePayer = new solanaWeb3.PublicKey(from);
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  const res = await provider.signAndSendTransaction(tx);
  return res.signature || res;
}

export const SWAP_LINKS = {
  ton: "https://ston.fi/swap?ft=TON",
  evm: "https://app.uniswap.org/swap",
  sol: "https://jup.ag/swap/SOL-USDC",
};

export function openSwap(chainKey) {
  window.open(SWAP_LINKS[chainKey], "_blank", "noopener");
}

export function scanFromVideo(video, canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!video.videoWidth || !video.videoHeight) return null;
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  ctx.drawImage(video, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
  return code ? code.data : null;
}
