# @rfof-network/sdk

Offizielles JavaScript-SDK für die RFOF Mining-Blockchain: Node-API-Client,
BIP39-Wallet-Identität, RBOC-Cells und ABI-Helfer. **Keine Runtime-Abhängigkeiten**
— nur Node.js >= 18 (WebCrypto, `node:crypto` für SHA3-256).

```bash
npm install @rfof-network/sdk
```

## Module

| Import | Inhalt |
| --- | --- |
| `@rfof-network/sdk` | Alles (Client, Wallet, RBOC, ABI, Crypto) |
| `@rfof-network/sdk/client` | `RfofClient`, `RfofApiError` |
| `@rfof-network/sdk/wallet` | `RfofWallet` (12/24-Wort-Phrasen, AES-256-GCM) |
| `@rfof-network/sdk/rboc` | `Cell`, `encodeCell`, `decodeCell`, `cellHash` |
| `@rfof-network/sdk/abi` | `OP`, `CELL`, `TOKENOMICS`, `STORAGE_CONTRACT`, `rentPrice` |
| `@rfof-network/sdk/crypto` | BIP39, PBKDF2/HKDF, Adressableitung, Verschlüsselung |

Die komplette maschinenlesable Spezifikation liegt in
[`sdk/abi/rfof-abi.json`](../abi/rfof-abi.json) (Ops, Cell-Format, Tokenomics,
Contract-Messages, API-Endpunkte) und ist per Test mit den SDK-Konstanten
abgeglichen.

## Wallet erstellen und öffnen

```js
import { RfofWallet } from "@rfof-network/sdk/wallet";

const wallet = await RfofWallet.create({
  wordCount: 24,
  password: "mein-starkes-passwort",
});

console.log(wallet.phrase);   // 24 BIP39-Wörter
console.log(wallet.address);  // rfof1... (44 Zeichen)

const envelope = wallet.toJSON(); // AES-256-GCM-verschlüsselt speichern

const wiederhergestellt = await RfofWallet.open(envelope, "mein-starkes-passwort");
console.log(wiederhergestellt.address === wallet.address); // true
```

Jede Wallet unterstützt 12 **und** 24 Wörter — zwei unabhängige Phrasen mit
zwei eigenen RFOF-Adressen (`wordCount: 12` bzw. `24`). Adressableitung:
PBKDF2-HMAC-SHA512 (BIP39-Seed) → HKDF-SHA256 (`RFOF/address/v1`) →
`rfof1` + Base32 (20-Byte-Payload + 4-Byte-SHA-256-Prüfsumme).

## Node-API-Client

```js
import { RfofClient } from "@rfof-network/sdk/client";

const client = new RfofClient({ baseUrl: "http://127.0.0.1:8080" });

await client.register("alice", "passwort");
await client.login("alice", "passwort"); // setzt X-RFOF-Session intern

const info = await client.chainInfo();
const blocks = await client.blocks();
const balance = await client.balance("alice");

const receipt = await client.storageStore({ owner: "alice", data: "Hallo RFOF" });
const rent = await client.storageRent({ owner: "alice", cell: receipt.cell, blocks: 100 });
console.log(rent.price === 10); // TOKENOMICS: 10 * 100 / 100
```

Fehler kommen als `RfofApiError` mit `status` und `message` (z. B. `429` beim
Rate-Limit von 10 Login/Register-Versuchen pro Minute).

## RBOC-Cells (inhaltadressierbare Daten)

```js
import { Cell, encodeCell, decodeCell, cellHash, cellHashToHex } from "@rfof-network/sdk/rboc";

const leaf = Cell.fromText("leaf payload");
const root = Cell.fromText("root data", [leaf]);

const bytes = encodeCell(root);            // RBOC-Bag (magic 52 42 4f 43)
const wiederhergestellt = decodeCell(bytes);
const hash = await cellHash(root);         // SHA3-256-Adresse
console.log(cellHashToHex(hash));          // 64 Hex-Zeichen, identisch zur Go-Node
```

`cellHash`/`decodeCell` sind byte-kompatibel zur Go-Node (`node/`-Referenzvektoren
in `test/rboc.test.js`). In Browsern ohne `node:crypto` eine eigene SHA3-256-
Implementierung injizieren: `cellHash(cell, meineSha3Funktion)`.

## Tests

```bash
npm test
```

11 Tests: Go-Quervektoren für RBOC (Encode/Decode/Hashes), BIP39 12/24,
deterministische Adressableitung, AES-256-GCM-Roundtrip, ABI-Konsistenz
gegen `rfof-abi.json`, Go-integer-exakte `rentPrice`, Client gegen Mock-HTTP-Server.

## Verschlüsselungs- und Signaturprimitive (serverless)

Alle Primitive laufen rein clientseitig über WebCrypto — ohne Server nutzbar:

```js
import {
  signHmac, verifyHmac, generateSigningKeys, signData, verifyData,
  generateEncryptionKeys, encryptAsymmetric, decryptAsymmetric,
  sealTo, openSeal, sha512,
} from "@rfof-network/sdk/crypto";

const sig = await signHmac(key, data);
await verifyHmac(key, data, sig);

const { privateKey, publicKey } = await generateSigningKeys();
const s = await signData(privateKey, data);
await verifyData(publicKey, data, s);

const { privateKey: sk, publicKey: pk } = await generateEncryptionKeys();
const c = await encryptAsymmetric(pk, data);
await decryptAsymmetric(sk, c);

const sealed = await sealTo(pk, data);
await openSeal(sk, sealed);
```

- **HMAC-SHA256**: Nachrichten-Authentizität (Verify in konstanter Zeit)
- **ECDSA P-256**: Signaturen (z. B. Auth-Nachrichten)
- **RSA-OAEP-3072**: asymmetrische Verschlüsselung
- **Sealed Box** (`sealTo`/`openSeal`): ECDH P-256 + HKDF-SHA256 +
  AES-256-GCM — verschlüsseln an einen Empfänger ohne Vorab-Secret
- **SHA-512**: zusätzliches Hashing

Damit sind 24 bewährte Verfahren implementiert (Matrix im Repo-README).
