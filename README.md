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

Ist die Node nicht erreichbar, fällt die Seite in einen **Offchain-Modus**
(`localStorage`) zurück und zeigt das per Badge an. Netzstruktur: je Kette
(RFOF, TON, ETH, SOL) existiert ein Test- und ein Main-Netz — Accounts sind
pro Netz on-chain, der lokale Fallback ist rein offchain. Für produktiven Betrieb:
`rfof-node run --tls-cert cert.pem --tls-key key.pem` (HTTPS).

## Simulation (Python)

```bash
cd simulator
python3 test_pows_sim.py
python3 pows_sim.py 30 20000
```

Die Szenarien zeigen: GPU-Farm ohne Stake/Speicher → 0 % Blockanteil,
Whale ohne Hashrate → 0 %, Provider der seine Speicherzusage senkt →
sinkender Anteil.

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
