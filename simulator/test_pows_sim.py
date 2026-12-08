import hashlib
import inspect
import struct
import sys

import pows_sim


def test_weight_requires_both_dimensions():
    assert pows_sim.weight(0, 0) == 1.0
    assert pows_sim.weight(1_000_000, 0) > pows_sim.weight(1_000, 1_000) * 0.5
    assert pows_sim.weight(1_000_000, 1_000_000) > pows_sim.weight(1_000_000, 0)


def test_weight_sublinear_in_stake():
    small = pows_sim.weight(250_000, 0)
    big = pows_sim.weight(1_000_000, 0)
    assert big < 2 * small


def test_target_eases_with_weight():
    weak = pows_sim.target(1000, 1.0)
    strong = pows_sim.target(1000, 100.0)
    assert strong > weak
    assert pows_sim.target(0, 1.0) > 0


def test_leading_zero_bits():
    assert pows_sim.leading_zero_bits(b"\x00" * 32) == 256
    assert pows_sim.leading_zero_bits(struct.pack(">I", 0x00FF0000) + b"\x00" * 28) == 8
    assert pows_sim.leading_zero_bits(b"\xff" + b"\x00" * 31) == 0


def test_mine_respects_target():
    v = {"id": "v", "stake": 500, "storage": 500, "hashrate": 5_000}
    header = b"header"
    cand = pows_sim.mine_candidate(v, header, 500, 50_000)
    assert cand is not None
    w = pows_sim.weight(v["stake"], v["storage"])
    assert int.from_bytes(cand["hash"], "big") < pows_sim.target(500, w)


def test_mine_without_hashrate():
    v = {"id": "idle", "stake": 10**7, "storage": 10**7, "hashrate": 0}
    assert pows_sim.mine_candidate(v, b"h", 10, 1_000) is None


def test_gpu_farm_cannot_beat_pows_validator():
    validators = [
        {"id": "gpu-farm", "stake": 0, "storage": 0, "hashrate": 100_000},
        {"id": "pows", "stake": 10_000, "storage": 10_000, "hashrate": 5_000},
    ]
    wins = {"gpu-farm": 0, "pows": 0}
    for i in range(15):
        header = hashlib.sha3_256(f"slot-{i}".encode()).digest()
        winner = pows_sim.slot_round(validators, header, 2_000, 40_000)
        assert winner is not None
        wins[winner["validator"]] += 1
    assert wins["pows"] > 0
    assert wins["gpu-farm"] <= wins["pows"]


def test_emission_halving():
    assert pows_sim.reward_at(0) == 50
    assert pows_sim.reward_at(pows_sim.HALVING_INTERVAL) == 25
    assert pows_sim.reward_at(3 * pows_sim.HALVING_INTERVAL + 7) == 6


def test_reward_and_rent_split():
    assert pows_sim.split_reward(50) == (40, 10)
    assert pows_sim.split_rent(10) == (5, 5)
    b, p = pows_sim.split_rent(7)
    assert b + p == 7


def test_reward_exhausts():
    era = 0
    while pows_sim.reward_at(era * pows_sim.HALVING_INTERVAL) > 0:
        era += 1
        assert era < 64


if __name__ == "__main__":
    failed = 0
    for name, fn in sorted(inspect.getmembers(sys.modules[__name__], inspect.isfunction)):
        if not name.startswith("test_"):
            continue
        try:
            fn()
            print(f"PASS {name}")
        except AssertionError as exc:
            failed += 1
            print(f"FAIL {name}: {exc}")
    sys.exit(1 if failed else 0)
