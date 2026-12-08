# Mining-Blockchain mit Cell-Speicher (PoWS)

## 1. Kernidee

Eine eigene Layer-1-Blockchain, bei der **Token-Erzeugung und Cloud-Speicher-Erzeugung gleichzeitig** passieren: Jeder Block, der neue Tokens schürft, schafft in derselben Transaktion Speicherzellen (Cells) im Netz. Speicher und Wert entstehen parallel, nicht nacheinander.

Dazu ein einheitlicher Konsens: **PoWS (Proof of Work & Stake)**. Mining (PoW) und Staking (PoS) sind keine zwei getrennten Mechanismen mehr, sondern verschmelzen zu einem einzigen Blockproduktionsprozess. Die Richtung ist egal, beides geschieht in einem Akt.

## 2. Das PoWS-Konsensmodell

Jeder Validator/Knoten produziert einen Blockkandidaten über zwei kombinierte Faktoren:

- **W-Komponente (PoW):** Hashraten-Arbeit, z. B. Hashcash-ähnlich (SHA-3/Blake3) mit dynamischer Difficulty.
- **S-Komponente (PoS):** Einsatzzahl (Stake) des Knotens, gewichtet mit der Speichermenge, die er dem Netz langfristig garantiert.
- **PoWS-Score = f(Hardware-Arbeit × Stake × Speicherzusage × Zufall)**. Nur wer in *beiden* Dimensionen vorhanden ist, erhält einen gültigen PoWS-Slot. Dies verhindert reine GPU-Farmen ohne Ökonomie und reine Kapitalmasten ohne physische Arbeit.

```mermaid
flowchart TD
  A["Netz-Knoten"] --> B{"PoWS-Slot-Runde"}
  B --> C["PoW: Hasharbeit"]
  B --> D["PoS: Stake"]
  B --> E["Speicherzusage (Cells)"]
  C --> F["PoWS-Score"]
  D --> F
  E --> F
  F --> G["Gewinner erzeugt Block"]
  G --> H["Neue Tokens"]
  G --> I["Neue Cell-Speicherplätze"]
  H --> J["Belohnung + Ökosystem-Fonds"]
  I --> K["Marktplatz für Cloud-Speicher"]
```

### Regeln (Vorschlag)
- **Emissionskurve:** Halbierung alle 4 Jahre, Anfangsemission 50 T/RFOF pro Block.
- **Slashen:** Falsche Speicherzeuge verlieren Stake, nicht nur Tokens.
- **Speicher-PoW-Anker:** Der Hash des Blocks enthält die Wurzel (Merkle-Wurzel) aller belegten Cells, so ist Speicherbeweis direkt im Konsens verankert.

## 3. Cell-Modell (ANGELEHNT an TON)

Wie bei TON werden alle Daten in **Cells** organisiert: kleinste unveränderliche Einheiten mit Referenzen auf weitere Cells (DAG statt linearer Liste). Ein Cell enthält max. ~1023 Byte Nutzdaten + bis zu 4 Referenzen.

- **BOC (Bag of Cells):** Serialisierungsformat, jede Transaktion, jeder Smart Contract und jede Speicherdatei ist eine BOC.
- **Vorteil für den Cloud-Speicher:** Cells sind **inhaltadressierbar** (Hash = Adresse). Duplikate verschwinden automatisch (Deduplizierung), Integrität ist kryptografisch garantiert.
- **Speicher-Contract (TVM-ähnlich):** Ein Contract `StorageCell` verwaltet: `store(data)`, `rent(pay)`, `prove(challenge)`. Nutzer zahlen Miete in Tokens, Provider verdienen für Verfügbarkeitsnachweise (PoST-Challenges).

## 4. Token-Design

| Aspekt | Design |
| --- | --- |
| Tokenname | RFOF (Arbeitstitel) |
| Entstehung | Nur durch PoWS-Blockproduktion |
| Kopplung | Jeder Block erzeugt 1) Tokens, 2) Speicherkapazität (Cells) in paralleler Quote |
| Zahlungsmittel | Speichermiete, Transaktionsgebühren, Staking |
| Governance | On-Chain-Abstimmung (1 Token = 1 Stimme), Parameter: Emission, Speicherpreis, Difficulty |
| Brennen | Mietzahlungen werden teilweise verbrannt (deflationärer Druck) |

## 5. Architektur: L1 + Sidechains (TON & ETH/SOL)

```mermaid
flowchart LR
  subgraph L1["Eigene Layer-1 (PoWS)"]
    CORE["Konsens: PoWS"]
    CELL["Cell-Storage-Layer (BOC)"]
    TVM["Smart-Contract-VM"]
    TOKEN["Token-Modul RFOF"]
  end
  subgraph Bridges["Sidechain-Bridges"]
    BTON["TON-Bridge"]
    BETH["Ethereum-Bridge"]
    BSOL["Solana-Bridge"]
  end
  L1 --> BTON
  L1 --> BETH
  L1 --> BSOL
  USER["Nutzer / Apps"] --> L1
  USER --> BTON
  USER --> BETH
```

- **Layer-1 (Kern):** PoWS-Konsens, Cell-Storage, Token-Emission. Implementierung: Rust oder Go (Substrat-ähnlich oder eigenes Client-Framework).
- **TON-Sidechain:** Native Anbindung, da TON ebenfalls Cells/BOC nutzt: BOC-Darstellungen können fast 1:1 gespiegelt werden. Zusätzlich TVM-kompatible Contracts für TON-Nutzer.
- **Ethereum-/Solana-Sidechain:** EVM- und SPL-Wrapper des RFOF-Tokens, damit Storage-Mietverträge auch dort bezahlt werden können.

## 6. Interface & Rest (Knotensoftware)

Module der Vollknoten-Software:

1. **net:** Peer-to-Peer (libp2p), Block- und Cell-Propagation.
2. **consensus:** PoWS-Rundenlogik, Difficulty- und Slot-Regulierung.
3. **storage:** Cell-Store, BOC-Serialisierer, Erasure-Coding (Reed-Solomon) für Ausfallsicherheit.
4. **vm:** Contract-Ausführung (sandkasten, Wasm oder TVM-inspiriert).
5. **api:** RPC/REST + WebSocket für Wallets und Apps.
6. **wallet-ui:** Web- und Mobile-Interface: Senden/Empfangen, Speicher mieten, Staking, Explorer.

## 7. Roadmap

```mermaid
gantt
  title Projektplan Mining-Blockchain
  dateFormat YYYY-MM-DD
  section Phase 1
  Whitepaper + Tokenomics :done, p1, 2026-12-01, 14d
  section Phase 2
  PoWS-Prototyp (Simulation) :p2, after p1, 30d
  Cell-Store + BOC-Format :p3, after p1, 45d
  section Phase 3
  Testnet L1 :p4, after p2, 60d
  Wallet-Interface :p5, after p4, 30d
  section Phase 4
  TON-Bridge :p6, after p4, 45d
  ETH/SOL-Bridges :p7, after p6, 45d
```

## 8. Nächste Schritte

1. Tokenomics konkret rechnen (Emission, Mietpreis, Slash-Beträge).
2. PoWS-Score-Funktion festlegen und simulieren.
3. Cell/BOC-Spezifikation im Detail (wie TON: Hash-Berechnung, Repräsentations-Hash).
4. Prototyp-Code: erst Konsens-Simulation, dann Storage-Layer.
