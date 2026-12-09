export const OP = { STORE: 0, RENT: 1, REGISTER: 2, TRANSFER: 3 };

export const CELL = {
  FORMAT: "RBOC",
  MAGIC: "RBOC",
  MAX_DATA_SIZE: 1023,
  MAX_REFS: 4,
  ADDRESS_ALGO: "sha3-256(length-prefixed data + child hashes)",
  ADDRESS_SIZE: 32,
};

export const TOKENOMICS = {
  BLOCK_REWARD: 50,
  RENT_PRICE_PER_CELL: 10,
  RENT_BLOCKS_PER_UNIT: 100,
  BURN_RATIO: 0.5,
  HALVING_INTERVAL_YEARS: 4,
};

export const ACCOUNT = {
  USERNAME_PATTERN: "^[A-Za-z0-9_-]{2,32}$",
  KDF: "PBKDF2-HMAC-SHA256",
  KDF_ITERATIONS: 210000,
  SALT_BYTES: 16,
  HASH_BYTES: 32,
};

export const SESSION = {
  HEADER: "X-RFOF-Session",
  TOKEN_BYTES: 32,
  TTL_HOURS: 24,
};

export const STORAGE_CONTRACT = {
  name: "StorageCell",
  language: "tact",
  source: "contracts/StorageCell.tact",
  messages: {
    StoreCell: {
      fields: [
        { name: "data", type: "Slice" },
        { name: "prepaidBlocks", type: "Int" },
      ],
    },
    RentCell: {
      fields: [
        { name: "address", type: "Int" },
        { name: "blocks", type: "Int" },
      ],
    },
    StorageChallenge: {
      fields: [
        { name: "address", type: "Int" },
        { name: "seed", type: "Int" },
      ],
    },
    StorageProof: {
      fields: [
        { name: "address", type: "Int" },
        { name: "seed", type: "Int" },
        { name: "proof", type: "Int" },
      ],
    },
    WithdrawFees: {
      fields: [{ name: "amount", type: "Int" }],
    },
  },
};

export function rentPrice(blocks) {
  const b = BigInt(blocks);
  if (b < 0n) throw new Error("blocks must be >= 0");
  return Number(
    (BigInt(TOKENOMICS.RENT_PRICE_PER_CELL) * b) /
      BigInt(TOKENOMICS.RENT_BLOCKS_PER_UNIT)
  );
}

export const WALLET = {
  MNEMONIC_WORD_COUNTS: [12, 24],
  WORDLIST: "BIP39-English (2048 words)",
  SEED: "PBKDF2-HMAC-SHA512(mnemonic, 'mnemonic'+passphrase, 2048) -> 512 bit",
  ADDRESS: "HKDF-SHA256(info='RFOF/address/v1') -> base32(20B payload + 4B sha256 checksum), prefix 'rfof1'",
  AT_REST: "AES-256-GCM, key = PBKDF2-HMAC-SHA256(password, 16B salt, 210000 iterations)",
};
