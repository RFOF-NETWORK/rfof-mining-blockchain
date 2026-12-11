# RFOF Mining-Blockchain (PoWS-Prototyp)

Umsetzung von `docs/konzept.md`: eine Layer-1-Blockchain, in der **Token-Erzeugung
und Cloud-Speicher-Erzeugung gleichzeitig** passieren — PoW und PoS verschmelzen
zu einem einzigen Konsens (**PoWS: Proof of Work & Stake**), und alle Daten
liegen als **inhaltadressierbare Cells** (BOC-Format, TON-inspiriert).

## ASCII-Übersichten: Was steht — und was kommt als Nächstes

### Systemarchitektur (jetzt)

```
                        ┌─────────────────────────────────────────┐
                        │              RFOF PoWS-Prototyp          │
                        └─────────────────────────────────────────┘

   Browser (Client, serverless)                Go-Node (serverfull)
  ┌───────────────────────────┐   REST/TLS   ┌───────────────────────────┐
  │  index.html (Login-Gate)  │  ──────────▶ │  /api/account/*  (OAuth)  │
  │   ├─ OAuth: Google (GIS)  │              │   ├─ Telegram-HMAC-Verify │
  │   ├─ Microsoft (PKCE)     │              │   └─ GitHub-Code-Exchange │
  │   ├─ Telegram (Widget)    │              │  /api/blocks  /api/mine   │
  │   └─ 12/24-Wörter-Phrasen │              │  /api/stake               │
  │  web/wallet-ui (React)    │              │  /api/storage/*  (Cells)  │
  │   ├─ BIP39 → rfof1-Adress │              ├───────────────────────────┤
  │   ├─ AES-256-GCM Vault    │              │  chain  pows  cell  token │
  │   ├─ TON / Web3 / SOL     │              │  SHA3-256-CellRoot        │
  │   └─ API & Docs-Runner    │              │  PBKDF2-Accounts (210k)   │
  └───────────────────────────┘              └───────────────────────────┘
        ▲ Node fällt aus? ▲                        ▲ eigene Cloud (on-chain) ▲
        └── Offchain-Fallback: alles bleibt live ──┘
```

### Wallet-Panel: funktioniert jetzt vs. Ziel

```
  ┌─────────────────────── JETZT ✅ ───────────────────────┐
  │  Topbar                                                │
  │  [TON Connect] [Web3 Connect ▾ EVM | SOL]             │
  │  [⚙ Einstellungen]                    [Abmelden]       │
  │────────────────────────────────────────────────────────│
  │  Balance-Hero (zentriert oben, alle Tabs)              │
  │   ✅ Gesamt in $ (CoinGecko-Kurse) + je Kette 0.000    │
  │────────────────────────────────────────────────────────│
  │  Sessions (wie in Tonkeeper, in den Einstellungen)     │
  │   ✅ entsteht erst durch Connect/Login                 │
  │   ✅ an/aus-Schalter (an = Freigabe in der Wallet)     │
  │   ✅ "+" speichert, Auto-Wiederherstellung beim Login  │
  │   ✅ Zeitstempel, ⏱ Stoppuhr, Hash, IP je Balken      │
  │   ✅ Session-Token nur via sessionStorage, nie in URLs │
  │────────────────────────────────────────────────────────│
  │  Wallet-Adressen                                       │
  │   ✅ RFOF (12 W)  rfof1q…   (BIP39, Settings-reveal)   │
  │   ✅ RFOF (24 W)  rfof1q…   (BIP39, Settings-reveal)   │
  │   ✅ TON             (TonConnect-Modal, Manifest ok)   │
  │   ✅ EVM (ETH)       (eth_requestAccounts, auch       │
  │   ✅ SOL              Phantom-EVM-Provider)            │
  │   ✅ API & Docs     (16 Endpunkte, direkt ausführbar)  │
  │────────────────────────────────────────────────────────│
  │  Wallet-Aktionen (aktive Buttons)                      │
  │   ✅ Balance      TON via tonapi, ETH/SOL via RPC      │
  │   ✅ Senden       TON (TonConnect), EVM, SOL signieren │
  │   ✅ Empfangen    Adresse wählen + QR-Code anzeigen    │
  │   ✅ QR-Scan      Kamera-Scan (jsQR)                   │
  │   ✅ Swap         DEX-Deep-Links (STON.fi/Uniswap/Jup) │
  └────────────────────────────────────────────────────────┘
  │────────────────────────────────────────────────────────│
  │  Mini-App-Bottom-Nav (Telegram-Stil, 5 Tabs)          │
  │   ✅ App Center · Home · AI · Gaming Hub · Docs        │
  │      (API-Runner + klickbare Endpunkt-Liste);         │
  │      Profil über Einstellungen → Person-Symbol        │

  │───────────────────────────────────────────────────────┐
  │  Roadmap (vormals ZIEL) — jetzt live ✅               │
  │   ✅ RFOF-Transfers — OpTransfer (Kind 3) on-chain,    │
  │      /api/transfer + /api/history/{id} (16 Endpunkte) │
  │   ✅ In-App-DEX-Quotes (CoinGecko) + Deep-Link-DEX     │
  │   ✅ Jetton/ERC-20/SPL-Token-Balances im Balance-Panel │
  │   ✅ Test/Mainnet-Umschaltung je Kette (RFOF/TON/EVM/  │
  │      SOL), gespeichert in rfof.networks.v1            │
  │   ✅ Transaktionshistorie je Adresse (RFOF via Node,   │
  │      TON via tonapi, EVM via Blockscout, SOL via RPC) │
  └───────────────────────────────────────────────────────┘
```

### OAuth-Login-Flow (jetzt)

```
   Login-Gate (index.html)
   ┌────────────────────────────────────────────────────┐
   │  [Google GIS]   [GitHub App]   [Telegram]  [MSFT]  │
   └───────┬──────────────────┬─────────────┬───────────┘
           │ JWT (RS256)      │ code        │ user + hash
           ▼                  ▼             ▼
   Browser-Verify       Node: /api/account/oauth  ──▶  HMAC-SHA256-Verify
   (aud/iss/exp,        Code→Token (GITHUB_CLIENT_    (TELEGRAM_BOT_TOKEN,
   Google-JWKS)         SECRET, Server-Env)           SHA-256-Bot-Token)
           │                  │                        │
           └──────────────────┴────────────────────────┘
                              ▼
              Maske anonym-<hex> → Auto-Phrasen (12+24)
                              ▼
              Redirect → web/wallet-ui (Topbar + Settings)
```

### PoWS-Mining-Loop (jetzt)

```
   Ops (Register/Store/Rent/Prove/Stake)
        │
        ▼
   ┌─────────┐   Score = f(HashRate, Stake, Storage)   ┌──────────┐
   │  Mempool │ ──────────────────────────────────────▶ │ Proposer │
   └─────────┘                                         └────┬─────┘
                                                            ▼
   Cell (BOC, SHA3-256) ──▶ CellRoot ──▶ Block ──▶ Kette ──▶ /api/blocks
                                              │
   PoST-Challenge ──▶ Proof ──▶ Verfügbarkeitsbeweis der Cells
```

## Repository-Struktur

| Pfad | Sprache | Inhalt |
| --- | --- | --- |
| `node/` | Go | Vollknoten-Prototyp: Cell-Store, BOC-Codec, PoWS-Konsens, Token-Emission, Storage-Contract, REST-API, CLI |
| `simulator/` | Python | Tokenomics-/Konsens-Simulation (Szenarien: GPU-Farm, Whale, Storage-Schnitt) |
| `contracts/` | Tact + FunC | `StorageCell`-Contract für die TON-Sidechain (`store`, `rent`, `prove`) |
| `web/static/` | HTML/CSS/JS | Wallet-UI, direkt vom Node ausgeliefert |
| `web/wallet-ui/` | React + Vite | Wallet-UI als React-App |
| `sdk/js/` | JavaScript | Offizielles SDK (`@rfof-network/sdk`): API-Client, BIP39-Wallet, RBOC-Cells, ABI-Helfer |
| `sdk/abi/` | JSON | Maschinenlesbare ABI (`rfof-abi.json`): Ops, Cell-Format, Tokenomics, Contract-Messages, API-Endpunkte |
| `crates/rfof-core/` | Rust | Kernprimitive (Cells, BOC, PoWS-Score, Emission) als Bibliothek |
| `docs/` | Roff/Markdown | Konzept (`konzept.md`) und Man-Page (`rfof-node.1`) |

## PoWS-Kernidee

```
weight = sqrt(1 + stake) * sqrt(1 + storage_commitment)
target = 2^256 / (difficulty / weight)
PoWS-Score = weight * 2^leading_zero_bits(hash)
```

Nur wer **beide** Dimensionen bringt, hat eine Chance: eine GPU-Farm ohne
Stake und Speicherzusage hat Gewicht 1 (praktisch nie Slot-Gewinner), ein
Whale ohne Hashrate findet nie einen gültigen Hash. Der Block-Hash verankert
die Merkle-Wurzel aller im Block gespeicherten Cells (`CellRoot`).

## Tokenomics

- 50 RFOF pro Block, Halbierung alle 21.024.000 Blöcken (4 Jahre bei 6 s Slot-Zeit)
- Split: 80 % Miner, 20 % Ökosystem-Fonds
- Miete: 50 % werden verbrannt, 50 % gehen an Provider/Fonds
- `rfof-node tokenomics` rechnet den Emissionsplan vor

## Quickstart (Go-Node)

```bash
cd node
go test ./...
go run ./cmd/rfof-node simulate --blocks 12 --validators 4
go run ./cmd/rfof-node tokenomics --height 100000000
go run ./cmd/rfof-node run --addr :8080 --static ../web/static
```

Danach: Wallet-UI unter `http://localhost:8080`, API unter `/api/chaininfo`,
`/api/blocks`, `/api/balance/{id}`, `/api/storage/*`, `/api/mine`, `/api/stake`,
`/api/account/*` (siehe `docs/rfof-node.1`).

### App-Login auf der eigenen Cloud (on-chain)

Der Root-`index.html` registriert und meldet Benutzer über die eigene Node an:

- `POST /api/account/register` — Account wird als **Cell on-chain** verankert
  (`OpRegister`), Passwort nur als **PBKDF2-SHA256**-Hash (210.000 Iterationen,
  16-Byte-Zufalls-Salt) gespeichert — niemals im Klartext.
- `POST /api/account/login` — Prüfung gegen den On-Chain-Record, Rückgabe eines
  Session-Tokens (Node-seitig, 24 h gültig, Header `X-RFOF-Session`).
- `GET /api/account/me`, `POST /api/account/logout`.
- **Rate-Limiting:** `register` und `login` sind auf 10 Anfragen pro Minute
  je Kombination aus Client-IP und Benutzername begrenzt (`429` darüber).
- **Owner-Validierung:** `/api/storage/store` und `/api/storage/rent`
  akzeptieren Owner nur im Benutzernamen-Format (A-Z, a-z, 0-9, _ -);
  die Node-UI rendert alle API-Daten ohne `innerHTML` (XSS-sicher).

Ist die Node nicht erreichbar, fällt die Seite in einen **Offchain-Modus**
(`localStorage`) zurück und zeigt das per Badge an. Netzstruktur: je Kette
(RFOF, TON, ETH, SOL) existiert ein Test- und ein Main-Netz — Accounts sind
pro Netz on-chain, der lokale Fallback ist rein offchain. Für produktiven Betrieb:
`rfof-node run --tls-cert cert.pem --tls-key key.pem` (HTTPS).

### Maskierungsname (Pseudonym)

Jeder Account erhält zusätzlich zum echten Benutzernamen einen
**Maskierungsnamen**, unter dem öffentliche Daten (Cells in der Wallet-UI,
Owner-Felder) erscheinen:

- Manuell registrierte Accounts (eigener Benutzername + Passwort, kein
  Fremdanbieter) starten mit dem eigenen Benutzernamen als Maske.
- Bei Login über einen Fremdanbieter (Google/GitHub/Telegram/Microsoft) wird
  automatisch ein Fake-Name erzeugt (`anonym-<hex>`), den der Benutzer jederzeit
  über „Übernehmen" durch einen eigenen Namen ersetzen kann.
- Gespeichert wird die Maske pro Account in `localStorage`
  (`rfof.offchain.masks`); die Wallet-UI erhält nur die Maske als Account.

### Social-Login (Google / GitHub / Telegram / Microsoft)

Im Login-Panel gibt es zusätzlich OAuth-Buttons. Sie öffnen den
Konto-Auswahl-Popup des jeweiligen Anbieters und geben den Autorisierungs-Code
per `postMessage` an die Seite zurück (`web/oauth/callback.html` ist die
Redirect-URI). Bei Hosting auf GitHub Pages lautet sie konkret:

```
https://rfof-network.github.io/rfof-mining-blockchain/web/oauth/callback.html
```

Konfiguration in `index.html` unter `OAUTH_CONFIG`:

- `google.clientId` — Google Cloud Console → OAuth-Client (Web),
  Redirect-URI: `https://<host>/web/oauth/callback.html`
- `github.clientId` — GitHub → OAuth App, Callback-URL wie oben
- `microsoft.clientId` — Azure App-Registrierung (Plattform Web),
  Redirect-URI wie oben
- `telegram.botId` — Bot über @BotFather anlegen und die Domain freischalten
  (Telegram nutzt kein klassisches OAuth; der Rückgabewert kommt als
  Base64-Hash `tgAuthResult` und muss im Callback zusätzlich geparst werden)

Ohne hinterlegte Client-ID zeigt der Button einen klaren Hinweis. Die Flows:

- **Google (echter Login, serverless)**: Google Identity Services (GIS) —
  das offizielle Google-Widget rendert ein signiertes JWT (`credential`).
  Kein Code-Austausch, kein Client-Secret nötig. Das JWT wird clientseitig
  verifiziert (RS256-Signatur gegen die Google-JWKS, Prüfung von `aud`,
  `iss`, `exp`) und der Account offchain angelegt (Maskierungsname
  `anonym-…`, editierbar). Voraussetzung: die JavaScript-Origin
  `https://rfof-network.github.io` muss im Google-Client hinterlegt sein.
- **Microsoft (echter Login, serverless)**: Authorization Code Flow mit
  **PKCE** — kein Client-Secret nötig. Der Code wird direkt im Browser
  gegen den Token-Endpunkt getauscht, das `id_token` (JWT) geparst und der
  Account offchain angelegt. Funktioniert auch ohne Node.
- **Telegram (echter Login)**: `oauth.telegram.org`-Flow mit `bot_id`;
  die Rückgabe kommt als Base64-Hash `tg_auth_result` und wird im Callback
  geparst. Vorher per @BotFather `/setdomain` die Domain freischalten. Die
  Widget-Daten werden zusätzlich an `POST /api/account/oauth` der Node
  geschickt und dort serverseitig verifiziert (siehe unten).
- **GitHub (Node-Backend)**: GitHub erlaubt den Token-Austausch nicht im
  Browser (kein CORS). Der Code wird an `POST /api/account/oauth` der Node
  geschickt; die Node tauscht ihn gegen ein Access-Token und legt eine
  Session an. Ohne Server-Env antwortet der Endpunkt mit
  `501 Not Implemented`.

CSRF-Schutz über zufällige, in der Session gehaltene `state`-Parameter,
die beim Rückkehr-Callback verifiziert werden.

#### Server-Konfiguration für den OAuth-Endpunkt

Die Node verifiziert Provider-Callbacks serverseitig — Secrets gehören
ausschließlich in die `.env` des Node-Servers (nie ins Repo, nie ins
Frontend):

- `GITHUB_CLIENT_ID` + `GITHUB_CLIENT_SECRET` — aktiviert den
  Code→Token-Austausch für GitHub (`POST /api/account/oauth` mit
  `{"provider":"github","code":"…"}`); die Node holt das GitHub-Profil
  und erstellt eine Node-Session (`gh_<login>`).
- `TELEGRAM_BOT_TOKEN` — aktiviert die serverseitige Prüfung des
  Telegram-Login-Widgets: HMAC-SHA256 über den sortierten
  data-check-string (Secret = SHA-256 des Bot-Tokens), konstantzeit-
  Vergleich und Frische-Prüfung von `auth_date` (max. 24 h) — gemäß
  [Telegram-Login-Doku](https://core.telegram.org/bots/telegram-login).
  Der Client schickt `{"provider":"telegram","user":{…}}` inklusive
  `hash` und `auth_date` mit.

Serverless-Login (Google GIS, Microsoft PKCE, Telegram offchain) bleibt
parallel voll funktionsfähig — fällt die Node aus, funktioniert der Login
weiter.

### RFOF-Wallet in den Einstellungen

Nach dem Login legt der Benutzer in „Einstellungen · RFOF-Wallet“ direkt zum
Account (kein separates Identitätsobjekt) **zwei Phrasen** an — daraus ergeben
sich **zwei RFOF-Adressen**:

- **12-Wörter-Phrase** (128 bit Entropie, BIP39-Prüfsumme 4 bit) → RFOF-Adresse 1
- **24-Wörter-Phrase** (256 bit Entropie, BIP39-Prüfsumme 8 bit) → RFOF-Adresse 2
- Wortliste: offizielle BIP39-Englisch-Wortliste aus
  `web/assets/bip39-english.js`
- **Seed:** PBKDF2-HMAC-SHA512(mnemonic, „mnemonic“, 2048 Iterationen) —
  BIP39-Spezifikation
- **RFOF-Adressen:** HKDF-SHA256-Subkey (`info = "RFOF/address/v1"`) →
  Bech32-artige Base32-Kodierung mit Prüfsumme, Format
  `rfof1…` (44 Zeichen); beide Phrasen liefern unabhängige Adressen
- **Speicherung:** beide Phrasen werden ausschließlich
  **AES-256-GCM-verschlüsselt** abgelegt; der Schlüssel wird per
  **PBKDF2-HMAC-SHA256 (210.000 Iterationen, 16-Byte-Salt, 12-Byte-IV)** aus
  dem Wallet-Passwort abgeleitet
- **Einsehen:** je Phrase nur nach Passworteingabe, Anzeige mit
  60-s-Auto-Ausblendung
- Pro Account ein eigener `localStorage`-Schlüssel (`rfof.wallet.v1.<user>`,
  Format `{"12": …, "24": …}`); einzelne Phrasen können unabhängig voneinander
  erzeugt werden. Bestehende Einzel-Records aus der vorherigen Version werden
  automatisch als 24-Wörter-Phrase weiterverwendet. TON-, EVM- und
  SOL-Adressen kommen von den verbundenen Wallets (TON Connect, MetaMask,
  Phantom) und werden daneben angezeigt

## RFOF Connect — der universelle Stecker

`web/connect/rfof-connect.js` ist ein abhängigkeitsfreies ES-Modul, das jede
statische RFOF-Frontend-Seite (GitHub Pages, Vercel, Telegram Mini App) mit
einem einzigen `<script type="module">` an die eigene Node anschließt:

- **Maske statt Identität:** aus jeder Provider-Identity (Supabase-ID,
  Benutzername, OAuth-Sub) wird per SHA-256 eine stabile Maske
  `rfof-<hex12>` abgeleitet — nie eine E-Mail, nie ein Klartext-Name.
- **Ein Account, eine Session:** Register (409-tolerant) → Login →
  vereinheitlichte `X-RFOF-Session` (24 h), abgelegt unter
  `rfof.connect.v1` — derselbe Schlüssel in allen Frontends.
- **Geräte-Passwort statt Passwort-Wiederverwendung:** einmalig 32 Byte
  CSPRNG, nur lokal (`rfof.connect.pw.v1`), nie im Repo.
- **Alle 16 ABI-Endpunkte** als Sockets (`call("balance", { params: { id } })`),
  direkt gegen die Node oder proxyt durch die TGRAM-Kabel-Box
  (`boxUrl` statt `nodeUrl`).
- **Session bleibt Träger:** auth-Pflichtige Dosen (`accountMe`,
  `accountLogout`, `transfer`) bekommen den Header automatisch.

```js
import { createRfofConnect } from './rfof-connect.js';
const rfof = createRfofConnect({ nodeUrl: 'https://node.example.com' });
await rfof.ensureSession({ identity: userId });   // Kabel einstecken
await rfof.call('chaininfo');                     // Dose benutzen
await rfof.logout();                              // überall abmelden
```

Getestet (`node --test web/connect/`, 7 Tests, auch in CI): Masken-Stabilität,
Register/Login-Flow inkl. 409, Session-Header nur bei auth-Dosen, Pfad-Param-
Encoding, Logout serverseitig + lokal, Box-Proxy-Modus.

## Ökosystem-Ordnung: verbinden statt ersetzen

Grundsatz: Alles, was bereits da ist, bleibt. Jede neue Fähigkeit wird
**parallel zum Alten** angeschlossen — Serverless ∥ Serverfull, RFOF Connect
∥ bestehende Logins, Kabel-Box ∥ direkte Node-Zugriffe. Nichts wird ersetzt
oder abgeschaltet; fällt ein Bein aus, tragen die anderen weiter. So entsteht
stetig mehr, und das Netz wird mit jedem Anschluss stabiler.

## Ökosystem-Matrix (identisch in allen READMEs)

Diese Matrix steht **wortgleich in allen Repos** — egal von wo aus man
sie liest, das Bild ist dasselbe: sieben Knoten, ein Netz, eine Ordnung
(**verbinden statt ersetzen**). Bestehendes bleibt, Neues wird parallel
angeschlossen; so entsteht stetig mehr und das Netz wird stabiler.

| # | Repo | Rolle im Netz | Connect-Punkt | Session | Grad |
|---|------|---------------|---------------|---------|------|
| 1 | [rfof-mining-blockchain](https://github.com/RFOF-NETWORK/rfof-mining-blockchain) | Zentrum: PoWS-Kette (Go), Wallet-UI, SDK/ABI, Unified rApp Center | Quelle des RFOF-Connect-Steckers + rApp-Registry (`web/apps/rapp-registry.json`) | `rfof.connect.v1` (Quelle) + on-chain `X-RFOF-Session` | 5 |
| 2 | [TGRAM](https://github.com/RFOF-NETWORK/TGRAM) | Telegram Mini App: Trading, Launchpad, Mining, Stars, KI-Gateway | Kabel-Box (16 Steckdosen, `api/_rfof.js`) | `rfof.connect.v1` via Box + Supabase + Telegram initData | 5 |
| 3 | [TON-Coin](https://github.com/RFOF-NETWORK/TON-Coin) | TON-dApp-Fundament: TonConnect, Swap, Launchpad, Global Profile API | TonConnect + ton_proof (TABU — korrekt) + Stecker-Anschluss vorbereitet | Telegram initData + GitHub Device-Flow | 5 |
| 4 | [rfof-network.github.ton](https://github.com/RFOF-NETWORK/rfof-network.github.ton) | PRAI-Hub: Auth, BIP39, KI-Chat, RBAC, Contracts | Stecker gekoppelt (`_rfofPlug`/`_rfofUnplug` in auth.js) | Hub-Session (15 min, CSRF, Lockout) + `rfof.connect.v1` | 4 |
| 5 | [PRAI-MTK-NEC](https://github.com/RFOF-NETWORK/PRAI-MTK-NEC) | AI-Studio-App + rApp-Center (Banking-rApp) + Alchemy-Demo | rApp in der Unified-Registry + Stecker-Anschluss | offen | 1 |
| 6 | [RFOF-NETWORK-CORE](https://github.com/RFOF-NETWORK/RFOF-NETWORK-CORE) | Android-Basis-App + frontend + contracts | Stecker anschließbar | Skeleton | 1 |
| 7 | [MajoranaQubitBytes-](https://github.com/RFOF-NETWORK/MajoranaQubitBytes-) | Quantum-Android-Skeleton | Stecker anschließbar | Skeleton | 1 |
| 8 | [RFOF-NETWORK.github.io](https://github.com/RFOF-NETWORK/RFOF-NETWORK.github.io) | **Ebene über allem**: reine Domain-Oberseite, keine Entwicklung | — | statisch | TABU |

Grad-Legende: **1** statisch + CI/Pages + Hygiene · **2** + Auth (eigen oder
fremd, CSRF/Lockout) · **3** + Settings/Profil mit Maske · **4** +
vereinheitlichte Session (`rfof.connect.v1`) · **5** + Kettendaten live
(Node/ABI-Sockets, Cells, Transfers). Grad 1 → 4 schafft der eine
RFOF-Connect-Stecker, ohne Design oder Theming anzutasten — jede Website
behält ihr Gesicht, alle sprechen dieselbe Session-Sprache.

Zeile 8 ist **TABU**: `RFOF-NETWORK.github.io` ist die Ebene über allem —
dieses Repo wird niemals von uns bzw. der KI angefasst oder
weiterentwickelt; es bleibt dauerhaft unberührt.

### Gemeinsamkeiten (Design unterschiedlich, Substanz gleich)

1. **Settings/Profil als alles-umfassende Ansicht** — Maske, Sessions,
   Wallets, Phrasen, API/Doku hängen in jeder Website an diesem einen Ort.
2. **Maske statt Identität** — `anonym-<hex>`, `tg<hex>`, `rfof-<hex12>`;
   E-Mails werden nie angezeigt oder gespeichert.
3. **Telegram-Identität über initData-HMAC** (WebAppData-Schema,
   konstantzeit, 24 h Frische) in TGRAM und TON-Coin.
4. **TON Connect + ton_proof** (TGRAM, TON-Coin) — korrekt, unangetastet.
5. **Serverless ∥ Serverfull** — statisches Frontend plus eigene Autorität;
   fällt eins aus, bleibt die Plattform live.
6. **Session mit TTL + CSRF + Lockout** — 15 min/5 Versuche (Hub),
   24 h `X-RFOF-Session` (Node), 30 d `tgw1.`-HMAC (TGRAM),
   `rfof.connect.v1` (Stecker).
7. **Dieselbe Krypto-Palette** — PBKDF2 (210k), SHA-256/512, HMAC
   konstantzeit, AES-256-GCM, BIP39.
8. **Härtungs-Grundgerüst** — CORS-Allowlists, Rate-Limits, Body-Caps,
   `.env` ignoriert (`.env.example` append-only), Security-CI.
9. **Cells & App-Center-Muster** — BOC-Cells im Zentrum, `cells.ts`
   (TON-Coin), App-Verzeichnisse als eigene Views (rApp-Center,
   Mini-App-Tabs, Hub-`apps/`).

### Entwickler-Grad je Repo-Website

| Grad | Kriterium | Erfüllt |
|------|-----------|---------|
| 1 | Statische Website + CI/Pages + Repo-Hygiene | alle 7 |
| 2 | + Auth (eigen oder fremd, CSRF/Lockout) | 1, 2, 3, 4 |
| 3 | + Settings/Profil mit Maske + Session-Sichtbarkeit | 1, 2, 4 |
| 4 | + vereinheitlichte Session (RFOF Connect, `rfof.connect.v1`) | 1 (Quelle), 2, 4 |
| 5 | + Kettendaten live (Node/ABI-Sockets, Cells, Transfers) | 1 (voll), 2 (via Box), 3 (TonConnect) |

Grad 1 → 4 ist mit dem einen RFOF-Connect-Stecker erreichbar, ohne Design
oder Theming anzutasten: jede Website behält ihr Gesicht, alle sprechen
dieselbe Session-Sprache.

## Unified rApp Center — ein Center für das ganze Ökosystem

Das rApp Center von rfof-mining-blockchain, das PRAI/MTK/NEC-rApp-Center und
das TGRAM-App-Center sind zu **einem einzigen Center** zusammengeführt. Die
Rollen sind fest verteilt:

- **Browser (Admin-Umgebung):** nur der Owner/Admin nutzt ihn — er
  veröffentlicht eigene rApps unbegrenzt und **ohne Voting**. Dritte nutzen
  hier nur die bereits existierenden Apps; nur wenige Admin-rApps liegen drin.
- **rApp Center (öffentlich):** ALLE Apps sind hier versammelt — aber fremde
  Deployments (über das Launchpad: Mini Game + Token) werden **erst nach dem
  Voting (3 Stimmen)** angezeigt.
- **Noch nicht durchs Voting:** diese Apps erscheinen **nirgends im Center** —
  sie existieren nur als **Repo im Profil** des Einreichers:
  - **lokal** (nur auf dem eigenen Gerät) oder **global** (im Netz),
  - global wiederum **privat** oder **öffentlich** einsehbar,
  - auffindbar über die **Accounts-Suchleiste** im Profil (sucht Masken-
    namen und App-Namen in global + öffentlich).

Die geteilte Katalog-Quelle ist die Registry:

```
https://rfof-network.github.io/rfof-mining-blockchain/web/apps/rapp-registry.json
```

Sie ist das Kabel für die Consumer: die Wallet-UI (Tab **App Center**) merged
sie fehlertolerant in den lokalen Store (`rfof.appcenter.v1`), TGRAM und das
PRAI-MTK-NEC-rApp-Center lesen dieselbe Datei. Struktur:
`{version, updatedAt, apps:[{id, name, url, desc, by, source, builtIn}]}`.

Der Profil-Zweig lebt im Store `rfof.profile.apps.v1`
(`{repos:[{id, name, url, desc, by, scope, visibility, status, votes}]}`):
`scope` = `lokal | global`, `visibility` = `privat | öffentlich`,
`status` = `pending | repo | rejected`. Beim Vorschlag (`onPropose`) entsteht
der Eintrag automatisch als **lokal/privat/pending**; mit der dritten Stimme
geht er in den Status `repo` und erscheint im Center. Der Profil-Bereich ist
über **Einstellungen → „👤 Profil-Website öffnen“** erreichbar — der Button
verlässt die Settings und leitet auf die eigene Profil-Website-Ansicht weiter
(Profil-Daten + rApp-Repos + Suchleiste), bleibt also nicht inline in den
Einstellungen hängen.

## TGRAM-Anschluss: knüpfen von außen, kein direktes Anfassen

Gleiche Ebene wie die Domain-Oberseite (Matrix-Zeile 8): **TGRAM wird von
uns bzw. der KI nicht direkt im Repo angefasst.** Angekoppelt wird nur
**von außen** — die anderen Repos knüpfen die Verbindungen, TGRAM selbst
bleibt unberührt und bleibt **abhängig von sich selbst**: sein eigenes
Serverless-Fundament (Vercel, Supabase, Telegram initData) läuft parallel
unabhängig weiter; fällt eine Außen-Verbindung aus, verliert TGRAM nichts.

Die Außen-Knüpfungen (alle in den *anderen* Repos gepflegt):

- **Zentrum:** TGRAM steht in der Ökosystem-Matrix (Zeile 2) und in der
  rApp-Registry (`source: tgram`); der Stecker kennt den Box-Modus.
- **Stecker:** `createRfofConnect({ boxUrl: "https://<tgram>/api/rfof" })`
  — jedes Frontend kann durch die TGRAM-Kabel-Box proxyen, ohne dass
  TGRAM dafür geändert wird.
- **Hub:** `globalThis.__RFOF_CONNECT_CONFIG__.boxUrl` zeigt optional auf
  die Box (siehe Hub-DEPLOYMENT.md).
- **Registry:** Apps von TGRAM (`TGRAM Launchpad`, `TGRAM Cell Miner`)
  werden im Zentrum geführt — Änderungen daran sind Zentrum-Commits.

Soll TGRAM selbst weiterentwickelt werden, passiert das nur durch den
Owner mit Hand — KI-Commits im TGRAM-Repo bleiben ausgesetzt (Draft
PR #51 wartet, bis entschieden wird).

## RFOF-SDK und ABI

Schlüsselfertige Entwickler-Infrastruktur: das SDK [`sdk/js/`](sdk/js/README.md)
ist eine npm-fähige, abhängigkeitsfreie Bibliothek mit denselben Kryptografie-
und Codec-Regeln wie die Go-Node (per Cross-Vektor-Tests abgeglichen):

- **Wallet**: BIP39 12/24 Wörter, PBKDF2-HMAC-SHA512 → HKDF-SHA256,
  `rfof1`-Adresse, Phrase at-rest AES-256-GCM (PBKDF2-SHA256, 210k Iterationen)
- **Client**: register/login/me/blocks/balance/mine/stake + Storage-Contract
  (`storageStore`, `storageRent`, `storageProve`, `storageList`) mit
  `X-RFOF-Session`-Header und `RfofApiError`
- **RBOC**: `Cell`/`encodeCell`/`decodeCell`/`cellHash` — byte-kompatibel zur
  Go-Node (magic `52424f43`, Pre-Order-DFS, Deduplication)
- **ABI**: [`sdk/abi/rfof-abi.json`](sdk/abi/rfof-abi.json) beschreibt Ops
  (OpStore=0, OpRent=1, OpRegister=2, OpTransfer=3), Tokenomics (Block-Reward 50,
  Rent 10/Cell/100 Blöcke, Burn 0.5), Account-/Session-Format und alle
  REST-Endpunkte; per Test mit den SDK-Konstanten abgeglichen

```bash
cd sdk/js
npm install
npm test
```

## Simulation (Python)

```bash
cd simulator
python3 test_pows_sim.py
python3 pows_sim.py 30 20000
```

Die Szenarien zeigen: GPU-Farm ohne Stake/Speicher → 0 % Blockanteil,
Whale ohne Hashrate → 0 %, Provider der seine Speicherzusage senkt →
sinkender Anteil.

### Verwendete Kryptografie (on-chain + off-chain)

| # | Verfahren | Zweck | Ort | Status |
|---|-----------|-------|-----|--------|
| 1 | PBKDF2-HMAC-SHA256, 210k Iter. | Account-Hash on-chain | `node/accounts` | implementiert |
| 2 | Zufalls-Salt (16 B, CSPRNG) | Account-/Wallet-KDF | Node + Client | implementiert |
| 3 | Konstantzeit-Vergleich (`crypto/subtle`) | Passwort-Prüfung | `node/accounts` | implementiert |
| 4 | Session-Tokens (32 B CSPRNG, 24 h TTL) | Login-Sitzungen | `node/accounts` | implementiert |
| 5 | PBKDF2-HMAC-SHA256, 210k Iter. | Wallet-Passwort → AES-Key | Client (`index.html`) | implementiert |
| 6 | AES-256-GCM (12-B-IV) | Phrase at rest | Client (`index.html`) | implementiert |
| 7 | PBKDF2-HMAC-SHA512, 2048 Iter. | BIP39-Seed | Client (`index.html`) | implementiert |
| 8 | BIP39-Prüfsumme (SHA-256) | Phrase-Integrität | Client (`index.html`) | implementiert |
| 9 | HKDF-SHA256 | Subkey-/Adressableitung | Client (`index.html`) | implementiert |
| 10 | Base32-Bech32-Adressen + SHA-256-Prüfsumme | RFOF-Adressformat | Client (`index.html`) | implementiert |
| 11 | SHA-256 | Offchain-Fallback-Auth + PoWS-Mining | `index.html`, `node/pows` | implementiert |
| 12 | SHA3-256 | Cell-Inhaltsadressen, Block-CellRoot | `node/cell`, `node/chain` | implementiert |
| 13 | ed25519-Keypairs | Wallet-Adressen (`rfof-node wallet new`) | `node/cmd/rfof-node` | implementiert |
| 14 | PoST-Challenge/Proof | Verfügbarkeitsbeweis für Cells | `node/storage`, `node/pows` | implementiert |
| 15 | TLS 1.3 (HTTPS) | Transport | `rfof-node run --tls-*` | implementiert |
| 16 | TON Connect (Ed25519-Signaturen) | TON-Wallet-Verbindung | `index.html` | implementiert |
| 17 | EIP-1193/`eth_requestAccounts` | EVM-Verbindung (MetaMask) | `index.html` | implementiert |
| 18 | Phantom-Provider | Solana-Verbindung | `index.html` | implementiert |
| 19 | secp256k1/ECDSA-Transaktionssignaturen | ETH/SOL-Sends aus der App | Client + Node | geplant |
| 20 | Argon2id (alternativer KDF) | Passwort-Hashing-Option | Node + Client | geplant |
| 21 | BLAKE3 | optionales Cell-Hashing | `crates/rfof-core` | geplant |
| 22 | CRC32C in BOC-Container | Cell-Integrität | `node/cell` | geplant |
| 23 | HMAC-SHA256 (konstantzeit-Verify) | Nachrichten-Authentizität off-chain | SDK (`sdk/js`) + Client | implementiert |
| 24 | SHA-512 | Hashing off-chain | SDK (`sdk/js`) | implementiert |
| 25 | ECDSA P-256 (SHA-256) | Signaturen off-chain (Messages, Auth) | SDK (`sdk/js`) | implementiert |
| 26 | RSA-OAEP-3072 (SHA-256) | Asymmetrische Verschlüsselung | SDK (`sdk/js`) | implementiert |
| 27 | ECDH P-256 + HKDF + AES-256-GCM (Sealed Box) | Hybrid-Verschlüsselung ohne Vorab-Secret | SDK (`sdk/js`) | implementiert |
| 28 | HMAC-SHA256 über SHA-256-Bot-Token (konstantzeit) | Telegram-Login-Callback serverseitig verifizieren | `node/api` (`oauth.go`) | implementiert |

## Governance (Muster aus dem TON-Ökosystem, geplant)

Vorlage ist [ton.vote](https://ton.vote) (betrieben von Orbs): Vö schläge und
Stimmen liegen als On-Chain-Operations in Contracts (`OpPropose`, `OpVote`,
`OpTally`), die Auszählung erfolgt aus den Kettendaten und ist per Verifier
prüfbar. Für RFOF ist vorgesehen, dass Miner über Protokoll-Parameter
abstimmen — blockReward, RentPricePerCell, RentBlocksPerUnit — gewichtet mit
Stake × PoWS-Score zum Snapshot-Block. Bis dahin sind die Parameter im
Prototyp konsensual fest verdrahtet (konzept.md).

## Genesis-Badge (cNFT + SBT) — `rfof-node genesis-badge`

Der Genesis-Block der RFOF-Chain ist die Identität des Netzes — und wird als
Profilbild-Artifact sichtbar gemacht: ein deterministisch gerenderter
1024x1024-PNG (stdlib-only, byte-reproduzierbar mit `--timestamp`), der
denselben Block in **TON-, ETH- und SOL-nativer Form** verankert:

```bash
cd node
go run ./cmd/rfof-node genesis-badge --timestamp 1735689600 --out genesis-badge.png
```

- **TON**: User-friendly-Adresse (Tag `0x11` + Workchain `0x00` + Genesis-Hash
  + CRC16-XModem, Base64URL, 48 Zeichen) — mit einem TON-Explorer prüfbar
- **ETH**: EVM-Adresse aus den letzten 20 Bytes des Genesis-Hash
- **SOL**: Ed25519-Pubkey (Base58 des vollen 32-Byte-Hash)
- **Token-Typ**: cNFT (eines pro Chain) + SBT (soulbound, nicht übertragbar,
  an das RFOF-Ledger gebunden) — Vorstufe der SBT-Identity unten
- Das PNG enthält Hash, CellRoot, alle drei Anker und ein aus dem Genesis-Hash
  abgeleitetes Block-Mosaik

Telegram-Hinweis: die Bot-API hat keinen Profilbild-Endpunkt — das Bild wird
einmalig per **@BotFather `/setuserpic`** hochgeladen (Rückgängig: dort ein
anderes Bild hochladen). Danach zeigt es der Bot überall: t.me-Link,
Login-Widget und TonConnect-Modal.

## SBT-Identity (geplant)

Miner-Badges als soulbound Token (SBT, nicht übertragbar, Ownership-Proof
+ Revocation) auf der geplanten TON-Sidechain: ein Badge beweist bindend
Mining-Leistung/Reputation einer Adresse. Referenz-Implementierungen:
[ton-blockchain/nft-contract](https://github.com/ton-blockchain/nft-contract)
und der [TON-NFT-Vergleich](https://docs.ton.org/contracts/standard/tokens/nft/comparison)
(Default/cNFT vs. Item/SBT vs. Single NFT). Tracking später in der
Wallet-UI über [tonapi.io](https://tonapi.io).

## Transparenz & Verifizierung

- **Contract-Integrität**: nach dem ersten Deploy der RFOF-Contracts werden
  die Sources auf [verifier.ton.org](https://verifier.ton.org) publiert
  (selbes Verfahren wie bei ton.vote-Proposals — jeder kann den Contract-
  Code gegen die Kette prüfen).
- **Reproduzierbare Builds**: das Repo nutzt Git SHA-256-Object-Format;
  Worker-/Node-Images werden mit Checksummen vergleichbar gebaut (Philosophie
  wie [COCOON](https://github.com/TelegramMessenger/cocoon): TEE-Release per
  SHA-256 gegen den reproduzierbaren Build verifizieren).
- **Token-Transparenz**: sobald ein RFOF-Jetton existiert, Analytics über
  [DYOR.io](https://dyor.io) (Trust-Score, Scam-Marks) und
  [tonapi.io](https://tonapi.io) abdeckbar.
- **Login-Integrität**: OAuth-Callbacks werden serverseitig verifiziert
  (Telegram-HMAC, GitHub-Secret-Austausch) — siehe Server-Konfiguration
  oben.

## API & Docs (in der App)

Nach dem Login zeigt die Wallet-UI unter **API & Docs** alle 16 Endpunkte der
Node-API aus der ABI (`sdk/abi/rfof-abi.json`) — mit Beschreibung, Parametern
und Ausführen-Button direkt in der App. Wer das System nutzt, kann die API
damit live benutzen, ohne selbst zu codieren. Dieselben Endpunkte sind im SDK
als Methoden vorhanden (`client.storageStore(...)` usw.).

## Serverless + Serverfull parallel

Die Plattform läuft doppelt:

- **Serverfull (on-chain)**: Go-Node liefert REST-API, Blocks, Storage-Contract,
  Accounts on-chain in der eigenen Cloud (TLS 1.3).
- **Serverless (offchain)**: läuft alles clientseitig im Browser — BIP39-Wallet,
  AES-256-GCM-Phrase-Vault, RBOC-Cells, Signatur- und Verschlüsselungsprimitive
  (SDK/WebCrypto) sowie der Offchain-Auth-Fallback über localStorage.

Die Wallet-UI zeigt oben den aktiven Modus als Badge an. Fällt die Node aus,
schaltet die App automatisch auf Serverless um und bleibt live — Wallet,
Docs und Kryptografie funktionieren ohne Server weiter.

## React-Wallet

```bash
cd web/wallet-ui
npm install
npm run dev
npm run build
```

## Rust-Kernbibliothek

```bash
cd crates/rfof-core
cargo test
```

## TON-Contracts

`contracts/StorageCell.tact` (Tact) und `contracts/StorageCell.fc` (FunC)
spiegeln den Storage-Contract für die geplante TON-Sidechain. Build benötigt
die TON-Toolchain (`tact` bzw. `func`), die nicht Teil dieses Prototyp-Repo ist.

## TON-Ökosystem: verwandte Projekte und Neben-Repos

Die Organisationen hinter dem TON-Ökosystem, aus dem RFOF Muster übernimmt
(Indexierung, Governance, Wallet-Connect, KI-Agenten, Compute-Mining):

### toncenter (Betreiber von toncenter.com)

- [ton-indexer](https://github.com/toncenter/ton-indexer) — SQL-basierter
  Blockchain-Indexer (C++/Docker/PostgreSQL); für Eigenbetrieb braucht er eine
  TON-Full-Node und beträchtliche Server-Hardware. Für den RFOF-Prototyp ist
  die [ton-http-api](https://github.com/toncenter/ton-http-api) (Public-API
  von toncenter.com) der pragmatischere Datenquellen-Ersatz.
- [tonweb](https://github.com/toncenter/tonweb) — JavaScript-SDK für TON;
  [tonweb-mnemonic](https://github.com/toncenter/tonweb-mnemonic) als
  Vergleichspunkt zur eigenen BIP39-Ableitung.
- [pytonlib](https://github.com/toncenter/pytonlib) — Python-SDK via tonlib,
  passend zum Python-Simulator in `simulator/`.
- [payment-processor](https://github.com/toncenter/payment-processor) —
  Webhook-basierter Payment-Prozessor (eine Wallet pro User, kein
  Payment-Commingling) — Muster für Miet-/Rent-Zahlungen.
- [ton-wallet](https://github.com/toncenter/ton-wallet) — Web-Wallet und
  Browser-Extension.

### ton-blockchain (117 Repos: Toolchain, Contracts, Verifier)

- [acton](https://github.com/ton-blockchain/acton) — offizielle TOLK-Toolchain
  (Rust-CLI, Simulator mit Mainnet-Fork, TS-Wrapper, CI-Image
  `ghcr.io/ton-blockchain/acton`, TON-Verifier-Integration);
  [acton-contracts](https://github.com/ton-blockchain/acton-contracts) enthält
  Ökosystem-Contracts in Tolk. RFOF-Contracts sind Tact/FunC — ein Port wäre
  über [convert-func-to-tolk](https://github.com/ton-blockchain/convert-func-to-tolk)
  machbar.
- [verifier](https://github.com/ton-blockchain/verifier) — verifier.ton.org
  selbst (Open Source): nach dem ersten Deploy der RFOF-Contracts dort die
  Sources publisieren, um Contract-Integrität beweisbar zu machen.
- [skills](https://github.com/ton-blockchain/skills) — wiederverwendbare
  Coding-Agent-Skills für TON-Entwicklung (offizielle KI-Agent-Unterstützung).
- [sandbox](https://github.com/ton-blockchain/sandbox) — lokaler TON-Emulator;
  [TxTracer](https://github.com/ton-blockchain/TxTracer) zum Tracen und
  Debuggen von Transaktionen;
  [tvm-web-viewer](https://github.com/ton-blockchain/tvm-web-viewer) führt
  Transaktionen im Browser aus.
- [jetton-contract](https://github.com/ton-blockchain/jetton-contract) und
  [nft-contract](https://github.com/ton-blockchain/nft-contract) —
  Referenz-Implementierungen für einen späteren RFOF-Jetton bzw.
  SBT-Miner-Badges (soulbound, Ownership-Proof, Revocation).
- [storage-gateway](https://github.com/ton-blockchain/storage-gateway) —
  TON-Storage-Gateway mit Bezahl-Muster, strukturell verwandt mit dem
  RFOF-OpRent-Flow.
- [ton-connect](https://github.com/ton-blockchain/ton-connect) — das Protokoll
  hinter dem TonConnect-Button der Wallet-UI.

### ton.vote — betrieben von Orbs (nicht ton-blockchain)

Vier Open-Source-Repos, deren Architektur (Contracts on-chain + Cache-API +
statisches Pages-Frontend + Verifier-Link) dem RFOF-Dualismus
Serverless/Serverfull entspricht:

- [ton-vote](https://github.com/orbs-network/ton-vote) — React-Frontend,
  deployed auf GitHub Pages.
- [ton-vote-contracts](https://github.com/orbs-network/ton-vote-contracts) —
  Governance-Contracts (Stimmabgabe = kleine TON-Transaktion mit Kommentar,
  Ergebnisse werden off-chain berechnet und sind per Verifier prüfbar).
- [ton-vote-contracts-sdk](https://github.com/orbs-network/ton-vote-contracts-sdk) —
  TypeScript-SDK für die Contracts.
- [ton-vote-cache](https://github.com/orbs-network/ton-vote-cache) —
  Cache-Server (das Muster hinter `api.ton.vote`).

Relevanz: Vorlage für eine spätere RFOF-Governance, in der Miner über
Protokoll-Parameter (blockReward, RentPricePerCell) abstimmen.

### tonapi.io / Tonkeeper

- [tonapi](https://github.com/tonkeeper/tonapi) — Dokumentation zu tonapi.io
  (REST/Streaming/Webhooks, Free-Tier); SDKs:
  [tonapi-js](https://github.com/tonkeeper/tonapi-js), tonapi-go, tonapi-ts.
- [ton-connect](https://github.com/tonkeeper/ton-connect) — Login-Protokoll
  von Tonkeeper;
  [tonapi-oauth-demo](https://github.com/tonkeeper/tonapi-oauth-demo) als
  Vergleichspunkt zum eigenen OAuth-Flow.
- [ton-console](https://github.com/tonkeeper/ton-console) — SaaS-Backend für
  dApps, Tokens und Payments;
  [wallet-api](https://github.com/tonkeeper/wallet-api) — Wallet-API-Backend.
- [ton-assets](https://github.com/tonkeeper/ton-assets) — Token-Metadaten und
  Scam-Listen (Datengrundlage für Trust-Scores).

### DYOR.io

Closed Source (GitHub-Org `DYOR-io` ohne öffentliche Repos) — nur die
öffentliche API ist konsumierbar (Token-Analytics, Trust-Score, Scam-Marks);
relevant, sobald ein RFOF-Jetton existiert.

### Telegram (Login-/Bot-Grundlage)

- [tdlib/td](https://github.com/tdlib/td) — Telegram-Database-Library
  (MTProto-Fundament).
- [tdlib/telegram-bot-api](https://github.com/tdlib/telegram-bot-api) —
  offizieller Bot-API-Server zur Selbsthaltung, falls die RFOF-Node
  Bot-Webhooks ohne Dritt-Abhängigkeit verarbeiten will.

### TON × KI-Agenten (agents.ton.org und Umgebung)

- **[agents.ton.org](https://agents.ton.org/getting-started#create-wallet)** —
  offizielle TON-Agentic-Wallets (Umsetzung:
  [ton-connect/kit](https://github.com/ton-connect/kit), `@ton/mcp`).
  Installation für beliebige MCP-Clients (Cursor, Claude Desktop, Windsurf,
  Codex): `npx skills add ton-connect/kit/packages/mcp`. Das Safety-Design:
  der Agent hält nur einen **Operator-Key** und signiert Transaktionen; der
  User deployt den Wallet-Contract aus seinem eigenen TON-Wallet und bleibt
  **Owner** — Zugriff ist jederzeit über das Dashboard entziehbar, Keys sind
  ohne Redeploy rotierbar. Dieses Operator/Owner-Muster passt zum
  RFOF-Maskierungsmodell: die Maske (Bot/Automation) agiert, der echte
  Account bleibt Herr der Daten.
- [teleton-agent](https://github.com/TONresistor/teleton-agent) (MIT) —
  autonomer Telegram-Agent mit nativer TON-Integration (131 Tools,
  DEX-Swaps, DNS, NFTs, Plugin-SDK).
- [ton-agent-kit](https://github.com/Andy00L/ton-agent-kit) — TypeScript-SDK,
  das beliebige KI-Agenten an TON anbindet (75 Actions, 12 Plugins,
  On-Chain-Agent-Registry mit Escrow + Reputation in Tact, x402-Payments,
  MCP-Server) — das Registry/Escrow-Muster passt konzeptionell zum
  PoWS-Mining.
- [TONAIAgent](https://github.com/xlabtg/TONAIAgent) — autonomes
  Trading-Agent-System als Telegram Mini App;
  [ton-ai-core](https://github.com/isopen/ton-ai-core) — leichtgewichtiges
  Agent-Framework für TON.

### Cocoon — Telegrams dezentrales KI-Compute-Netz

- [TelegramMessenger/cocoon](https://github.com/TelegramMessenger/cocoon) —
  offizielles Telegram-Repo. COCOON (Confidential Compute Open Network)
  betreibt KI-Modelle in Trusted Execution Environments: GPU-Besitzer
  verdienen TON für Compute-Dienste, App-Entwickler buchen verifizierbare
  KI-Rechenleistung, Worker- und Model-Images sind reproduzierbar buildbar
  (SHA-256-Checksums gegen das TEE-Release — dieselbe
  Integritäts-Philosophie wie verifier.ton.org).
- [gocoon](https://github.com/TONresistor/gocoon) — reiner Go-Client
  (Library + CLI + Browser-Runner) für das COCOON-Netz, gleiches Protokoll
  wie der offizielle C++-Client; von Teleton als keyless LLM-Provider
  genutzt. Da die RFOF-Node in Go geschrieben ist, wäre das die nativ
  passende Bibliothek für eine spätere Anbindung.

Relevanz für RFOF: Cocoon ist konzeptionell der nächste Verwandte —
Mining = Compute/Storage bereitstellen, dafür Coin verdienen. Konkrete
Anschlusspunkte: (1) ein RFOF-Miner könnte gleichzeitig COCOON-Worker sein
(Dual-Mining auf derselben Hardware), (2) das Operator-Key-Muster der
Agentic-Wallets für Bot-/Node-Automation übernehmen, (3) die
TEE-Integritätsnachweise von Cocoon als Richtung für den
Verfügbarkeitsbeweis (PoST) jenseits der Seed-Challenge, (4) gocoon als
Go-Bibliothek für die Node.


### App-Center-Standard-Apps (Quellen-Mapping)

Jede vorinstallierte App im Wallet-App-Center stammt aus einem Link in
dieser README oder aus den Swap-Buttons der Wallet-UI:

| App | Quelle |
|---|---|
| RFOF PoWS Wallet | dieses Repo (`web/wallet-ui/`) |
| TON-Coin dApp | [RFOF-NETWORK/TON-Coin](https://github.com/RFOF-NETWORK/TON-Coin) |
| TGRAM Launchpad | [RFOF-NETWORK/TGRAM](https://github.com/RFOF-NETWORK/TGRAM) |
| ton.vote Governance | [orbs-network/ton-vote](https://github.com/orbs-network/ton-vote) → [ton.vote](https://ton.vote/) |
| TON AI Agents | [agents.ton.org](https://agents.ton.org/getting-started#create-wallet) |
| TON Docs | [NFT/SBT-Vergleich](https://docs.ton.org/contracts/standard/tokens/nft/comparison) |
| TON API Explorer | [tonkeeper/tonapi](https://github.com/tonkeeper/tonapi) → [tonapi.io](https://tonapi.io/) |
| DYOR.io | [DYOR.io](https://dyor.io/) (closed source, nur API) |
| STON.fi DEX | [STON.fi](https://ston.fi/) (TON-Swap-Button) |
| TVM Web Viewer | [ton-blockchain/tvm-web-viewer](https://github.com/ton-blockchain/tvm-web-viewer) |
| TON Verifier | [ton-blockchain/verifier](https://github.com/ton-blockchain/verifier) → [verifier.ton.org](https://verifier.ton.org/) |

Entwickler-Repos aus dieser README (tdlib, tonweb, pytonlib, TxTracer,
sandbox, cocoon, gocoon u. a.) sind bewusst **nicht** App-Center-Einträge —
sie sind Werkzeuge, keine dApps.

### RFOF-NETWORK/TON-Coin (Schwesterrepo: binäre TON-Verwaltung)

- [TON-Coin](https://github.com/RFOF-NETWORK/TON-Coin) — non-custodiale
  TON-dApp-Grundlage der Organisation, in der TON-Anbindung bereits auf
  binärer Ebene begonnen ist: TON Connect mit Build-Zeit-Manifest
  (`VITE_APP_URL` ohne Trailing Slash — dasselbe Manifest-Muster wie
  `tonconnect-manifest.json` hier), Jetton-Starter-Contracts (Acton/Tolk),
  experimental STON.fi-Integration (standardmäßig deaktiviert) und
  Telegram-Mini-App-Embedding über
  [TGRAM](https://rfof-network.github.io/TGRAM/app/index.html)
  (Launchpad → TON-Coin dApp).
- Profil-API (`api/profile.py`, Vercel-Serverless): HMAC-verifizierte
  Telegram-Mini-App-`initData`, Speicherung als verschlüsseltes JSON
  (AES-256-GCM serverseitig, Key niemals im Browser) via GitHub Contents API
  mit Konflikt-Erkennung über Datei-SHA — passt zur AES-256-GCM-Policy der
  RFOF-Wallet (`rfof.wallet.v1.*`).
- Im App Center der Wallet-UI ist TON-Coin als vorinstallierte Standard-App
  verlinkt; Wallet-UI und TON-Coin teilen dasselbe Non-Custodial-Prinzip
  (Signieren nur nach expliziter Freigabe des Users).

### RFOF-NETWORK/TGRAM (Telegram-Launchpad, Mini-App-Plattform)

- [TGRAM](https://github.com/RFOF-NETWORK/TGRAM) — Telegram-Mini-App-Plattform
  der Organisation, live unter
  [rfof-network.github.io/TGRAM/app/index.html](https://rfof-network.github.io/TGRAM/app/index.html).
  Einbettungsmuster: die TON-Coin dApp läuft als **sandboxed iframe**
  (`allow-scripts allow-same-origin allow-forms allow-popups`, lazy
  `data-src`, `referrerpolicy="no-referrer"`) im Launchpad-Pane
  „TON-Coin dApp" — genau dieses Muster ist der vorgesehene Weg, die
  RFOF-Wallet-UI später als Mini-App-Pane einzubetten.
- Serverlose API unter `api/`: `stars.js` (Telegram-Stars-Zahlungsjournal,
  XTR-Rechnungen + Erstattungen via PostgreSQL-`DATABASE_URL` und
  Webhook-Secret, Sync über `scripts/sync-star-history.js`), `_tonproof.js`
  (TON Proof), `_liteserver.js`, `_cells.js` (Cell-Speicher), `profile.js`
  (Profil-API) und Copilot/KI-Module.
- Bekannter Stand: das `tonconnect-manifest.json` im TGRAM-Root ist ein
  Platzhalter (`url: https://github.io`) und muss vor echtem
  TON-Connect-Einsatz auf die echte Mini-App-URL umgestellt werden —
  gleiche Regel wie im RFOF-Hauptrepo (Manifest-URL ohne Trailing Slash,
  erreichbares `iconUrl`).
- Relevanz für RFOF: das Launchpad ist die Distributionsoberfläche für
  Mini-Apps (Tabs/Panes statt Bottom-Nav); die RFOF-Wallet-UI nutzt denselben
  Telegram-Mini-App-Ansatz mit eigener Bottom-Navigation.

## Stand bezogen auf die Roadmap (konzept.md, Abschnitt 7)

- ✅ Phase 1: Whitepaper/Tokenomics (`docs/konzept.md`, `token`-Paket, `tokenomics`-CLI)
- ✅ Phase 2: PoWS-Prototyp (Konsens-Simulation in Go + Python), Cell-Store + BOC-Format
- ⬜ Phase 3: Testnet L1 (echtes P2P via libp2p fehlt noch), Wallet-Interface (vorhanden, aber nicht signiert)
- ⬜ Phase 4: TON-/ETH-/SOL-Bridges (Contract-Quellen liegen, Bridges fehlen)

## Nächste Schritte (konzept.md, Abschnitt 8)

1. Tokenomics konkret rechnen → `rfof-node tokenomics` + `pows_sim.py`
2. PoWS-Score-Funktion festlegen und simulieren → `node/pows`, `simulator/`
3. Cell/BOC-Spezifikation im Detail → `node/cell`, `crates/rfof-core`
4. Prototyp-Code: erst Konsens-Simulation, dann Storage-Layer → erledigt
