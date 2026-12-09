# RFOF Mining-Blockchain (PoWS-Prototyp)

Umsetzung von `docs/konzept.md`: eine Layer-1-Blockchain, in der **Token-Erzeugung
und Cloud-Speicher-Erzeugung gleichzeitig** passieren — PoW und PoS verschmelzen
zu einem einzigen Konsens (**PoWS: Proof of Work & Stake**), und alle Daten
liegen als **inhaltadressierbare Cells** (BOC-Format, TON-inspiriert).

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
  geparst. Vorher per @BotFather `/setdomain` die Domain freischalten.
- **GitHub (braucht Node-Backend)**: GitHub erlaubt den Token-Austausch nicht
  im Browser (kein CORS). Der Code wird an `POST /api/account/oauth` der Node
  geschickt — dort sind Provider-Client-ID/-Secret zu hinterlegen; bis dahin
  antwortet der Endpunkt mit `501 Not Implemented`.

CSRF-Schutz über zufällige, in der Session gehaltene `state`-Parameter,
die beim Rückkehr-Callback verifiziert werden.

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
  (OpStore=0, OpRent=1, OpRegister=2), Tokenomics (Block-Reward 50,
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

## API & Docs (in der App)

Nach dem Login zeigt die Wallet-UI unter **API & Docs** alle 14 Endpunkte der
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
