#!/usr/bin/env python3
"""PoWS tokenomics simulator for the RFOF mining blockchain.

Mirrors the Go implementation in node/pows and node/token:
  weight = sqrt(1 + stake) * sqrt(1 + storage)
  target = 2^256 / (base_difficulty / weight)
  PoWS-Score = weight * 2^leading_zero_bits(hash)

Scenarios:
  1. fair field        - heterogeneous honest validators
  2. gpu farm          - huge hashrate, zero stake/storage
  3. whale             - huge stake, zero hashrate
  4. syril storage cut - providers drop their storage commitment
"""

from __future__ import annotations

import hashlib
import math
import struct
import sys

BLOCK_REWARD = 50
HALVING_INTERVAL = 4 * 365 * 24 * 3600 // 6
MINER_SHARE = 80
ECOSYSTEM_SHARE = 20
RENT_BURN_RATE = 50

MAX_TARGET = (1 << 256) - 1


def weight(stake: int, storage: int) -> float:
    return math.sqrt(1 + stake) * math.sqrt(1 + storage)


def target(base_difficulty: int, w: float) -> int:
    effective = base_difficulty / w
    if effective < 1:
        effective = 1.0
    return int(MAX_TARGET // effective)


def leading_zero_bits(h: bytes) -> int:
    zeros = 0
    for byte in h:
        if byte == 0:
            zeros += 8
            continue
        for bit in range(7, -1, -1):
            if byte & (1 << bit):
                return zeros
            zeros += 1
    return zeros


def mine_candidate(validator: dict, header: bytes, base_difficulty: int,
                   tries: int) -> dict | None:
    if validator["hashrate"] == 0:
        return None
    w = weight(validator["stake"], validator["storage"])
    tgt = target(base_difficulty, w)
    best = None
    work = min(validator["hashrate"], tries)
    for nonce in range(work):
        digest = hashlib.sha3_256(header + struct.pack("<Q", nonce)).digest()
        if int.from_bytes(digest, "big") >= tgt:
            continue
        score = w * (2.0 ** leading_zero_bits(digest))
        if best is None or score > best["score"]:
            best = {
                "validator": validator["id"],
                "hash": digest,
                "nonce": nonce,
                "score": score,
            }
    return best


def slot_round(validators: list[dict], header: bytes, base_difficulty: int,
               tries: int) -> dict | None:
    winner = None
    for v in validators:
        cand = mine_candidate(v, header, base_difficulty, tries)
        if cand and (winner is None or cand["score"] > winner["score"]):
            winner = cand
    return winner


def reward_at(height: int) -> int:
    reward = BLOCK_REWARD
    for _ in range(height // HALVING_INTERVAL):
        reward //= 2
        if reward == 0:
            return 0
    return reward


def split_reward(reward: int) -> tuple[int, int]:
    miner = reward * MINER_SHARE // 100
    return miner, reward - miner


def split_rent(rent: int) -> tuple[int, int]:
    burned = rent * RENT_BURN_RATE // 100
    return burned, rent - burned


def run_scenario(name: str, validators: list[dict], blocks: int,
                 base_difficulty: int, tries: int) -> dict:
    wins: dict[str, int] = {}
    total_miner = 0.0
    for i in range(blocks):
        header = hashlib.sha3_256(f"pows-slot-{name}-{i}".encode()).digest()
        winner = slot_round(validators, header, base_difficulty, tries)
        if winner is None:
            continue
        wins[winner["validator"]] = wins.get(winner["validator"], 0) + 1
        total_miner += split_reward(reward_at(i))[0]
    return {"wins": wins, "blocks": blocks, "miner_rewards": total_miner}


def print_result(name: str, result: dict) -> None:
    print(f"\n--- {name} ---")
    for vid, count in sorted(result["wins"].items(),
                             key=lambda kv: -kv[1]):
        share = 100.0 * count / max(1, result["blocks"])
        print(f"  {vid:<22} blocks={count:<5} share={share:5.1f}%")
    print(f"  miner rewards minted: {result['miner_rewards']:.0f} RFOF")


def main() -> int:
    blocks = int(sys.argv[1]) if len(sys.argv) > 1 else 30
    tries = int(sys.argv[2]) if len(sys.argv) > 2 else 20_000
    difficulty = 2_000

    fair = [
        {"id": "home-node-1", "stake": 2_000, "storage": 2_000, "hashrate": 8_000},
        {"id": "home-node-2", "stake": 5_000, "storage": 5_000, "hashrate": 5_000},
        {"id": "datacenter", "stake": 50_000, "storage": 50_000, "hashrate": 20_000},
    ]
    gpu_farm = [
        {"id": "gpu-farm", "stake": 0, "storage": 0, "hashrate": 200_000},
        {"id": "home-node-2", "stake": 5_000, "storage": 5_000, "hashrate": 5_000},
    ]
    whale = [
        {"id": "whale", "stake": 10_000_000, "storage": 0, "hashrate": 0},
        {"id": "home-node-2", "stake": 5_000, "storage": 5_000, "hashrate": 5_000},
    ]
    storage_cut = [
        {"id": "provider", "stake": 50_000, "storage": 0, "hashrate": 20_000},
        {"id": "honest", "stake": 5_000, "storage": 5_000, "hashrate": 5_000},
    ]

    print(f"PoWS simulation: {blocks} blocks, max {tries} hashes per slot, "
          f"difficulty {difficulty}")
    print(f"weight = sqrt(1+stake) * sqrt(1+storage)")
    for v in fair:
        print(f"  {v['id']:<14} weight={weight(v['stake'], v['storage']):10.1f}")

    for name, vals in [
        ("S1 fair field", fair),
        ("S2 gpu farm without stake/storage", gpu_farm),
        ("S3 whale without hashrate", whale),
        ("S4 provider cuts storage commitment", storage_cut),
    ]:
        print_result(name, run_scenario(name, vals, blocks, difficulty, tries))

    print("\n--- emission schedule ---")
    height = 0
    while True:
        r = reward_at(height)
        if r == 0:
            break
        miner, eco = split_reward(r)
        print(f"  era {height // HALVING_INTERVAL}: reward={r:<3} "
              f"miner={miner:<3} ecosystem={eco}")
        height += HALVING_INTERVAL
    burned, providers = split_rent(100)
    print(f"\n  rent split per 100 RFOF: {burned} burned / {providers} providers")
    return 0


if __name__ == "__main__":
    sys.exit(main())
