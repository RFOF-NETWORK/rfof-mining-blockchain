import {
  deriveRfofAddress,
  decryptPhrase,
  encryptPhrase,
  generateMnemonic,
  mnemonicToSeed,
} from "./crypto.js";

export class RfofWallet {
  constructor({ wordCount, mnemonic, address, envelope }) {
    this.wordCount = wordCount;
    this.mnemonic = mnemonic;
    this.address = address;
    this.envelope = envelope;
  }

  static async create({ wordCount = 24, password, passphrase = "" } = {}) {
    const mnemonic = await generateMnemonic(wordCount);
    const seed = await mnemonicToSeed(mnemonic, passphrase);
    const address = await deriveRfofAddress(seed);
    const envelope = await encryptPhrase(password, mnemonic);
    envelope.address = address;
    envelope.words = wordCount;
    return new RfofWallet({ wordCount, mnemonic, address, envelope });
  }

  static async open(envelope, password, { passphrase = "" } = {}) {
    const mnemonic = await decryptPhrase(password, envelope);
    const seed = await mnemonicToSeed(mnemonic, passphrase);
    const address = await deriveRfofAddress(seed);
    if (envelope.address && envelope.address !== address) {
      throw new Error("wallet: derived address does not match envelope");
    }
    return new RfofWallet({
      wordCount: envelope.words || mnemonic.split(" ").length,
      mnemonic,
      address,
      envelope,
    });
  }

  toJSON() {
    return { ...this.envelope };
  }
}
