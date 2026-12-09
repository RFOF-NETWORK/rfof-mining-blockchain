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

const EVM_RPC = "https://ethereum-rpc.publicnode.com";
const SOL_RPC = "https://api.mainnet-beta.solana.com";

async function tonBalance(addr) {
  const res = await fetch("https://tonapi.io/v2/accounts/" + encodeURIComponent(addr), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error("tonapi " + res.status);
  const data = await res.json();
  return (Number(data.balance) / 1e9).toFixed(4) + " TON";
}

async function evmBalance(addr) {
  const res = await fetch(EVM_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [addr, "latest"] }),
  });
  if (!res.ok) throw new Error("RPC " + res.status);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "RPC-Fehler");
  return (Number(BigInt(data.result)) / 1e18).toFixed(6) + " ETH";
}

async function solBalance(addr) {
  const res = await fetch(SOL_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [addr] }),
  });
  if (!res.ok) throw new Error("RPC " + res.status);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "RPC-Fehler");
  return (data.result.value / 1e9).toFixed(6) + " SOL";
}

export async function fetchBalances({ ton, evm, sol }) {
  const rows = [];
  if (ton) rows.push(["TON", tonBalance(ton).catch((e) => "Fehler: " + e.message)]);
  if (evm) rows.push(["EVM (ETH)", evmBalance(evm).catch((e) => "Fehler: " + e.message)]);
  if (sol) rows.push(["SOL", solBalance(sol).catch((e) => "Fehler: " + e.message)]);
  return Promise.all(rows.map(async ([name, p]) => [name, await p]));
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
