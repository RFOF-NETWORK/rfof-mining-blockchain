package pows

import (
	"encoding/binary"
	"math/big"
	"testing"
)

func TestWeightRequiresBothDimensions(t *testing.T) {
	idle := Validator{ID: "idle", HashRate: 0}
	if Weight(idle) != 1 {
		t.Fatalf("idle validator weight must be 1, got %f", Weight(idle))
	}
	gpuFarm := Validator{ID: "gpu", Stake: 0, Storage: 0, HashRate: 1_000_000}
	whale := Validator{ID: "whale", Stake: 1_000_000, Storage: 0, HashRate: 0}
	honest := Validator{ID: "honest", Stake: 1_000, Storage: 1_000, HashRate: 100}

	got := Weight(gpuFarm)
	if got != 1 {
		t.Fatalf("gpu farm without stake/storage must have weight 1, got %f", got)
	}
	if Weight(whale) >= Weight(Validator{ID: "whale2", Stake: whale.Stake, Storage: 1_000_000}) {
		t.Fatal("adding storage commitment must increase weight")
	}
	if Weight(honest) >= Weight(Validator{ID: "honest2", Stake: honest.Stake + 5_000, Storage: honest.Storage + 5_000}) {
		t.Fatal("more stake and storage must increase weight")
	}
	if Weight(whale) >= 2*Weight(Validator{ID: "small", Stake: 250_000, Storage: 0}) {
		t.Fatal("weight must grow sub-linearly in stake")
	}
}

func TestTargetScalesWithWeight(t *testing.T) {
	weak := Target(1000, 1)
	strong := Target(1000, 100)
	if strong.Cmp(weak) <= 0 {
		t.Fatal("higher weight must mean easier target")
	}
	if Target(0, 1).Sign() <= 0 {
		t.Fatal("target must stay positive")
	}
}

func TestMineFindsValidCandidate(t *testing.T) {
	v := Validator{ID: "v", Stake: 500, Storage: 500, HashRate: 200_000}
	header := []byte("test-header")
	c := Mine(v, header, 5000, 1_000_000)
	if c == nil {
		t.Fatal("expected a candidate")
	}
	if cmp := new(big.Int).SetBytes(c.Hash[:]).Cmp(Target(5000, Weight(v))); cmp >= 0 {
		t.Fatal("candidate hash must be under target")
	}
	if c.ValidatorID != "v" {
		t.Fatal("candidate must carry validator id")
	}
}

func TestMineWithoutHashrate(t *testing.T) {
	v := Validator{ID: "idle", Stake: 1_000_000, Storage: 1_000_000}
	if c := Mine(v, []byte("h"), 10, 1_000); c != nil {
		t.Fatal("validator without hashrate must never mine")
	}
}

func TestSlotRoundPicksBestScore(t *testing.T) {
	validators := []Validator{
		{ID: "a", Stake: 100, Storage: 100, HashRate: 50_000},
		{ID: "b", Stake: 10_000, Storage: 10_000, HashRate: 200_000},
		{ID: "c", Stake: 0, Storage: 0, HashRate: 500_000},
	}
	wins := map[string]int{}
	for i := 0; i < 20; i++ {
		h := append([]byte("slot-header-"), byte(i))
		w := SlotRound(validators, h, 2000, 2_000_000)
		if w == nil {
			t.Fatal("expected a slot winner")
		}
		wins[w.ValidatorID]++
	}
	if wins["c"] > wins["b"] {
		t.Fatalf("pure gpu farm must not outcompete PoWS validator: %v", wins)
	}
	if wins["b"] == 0 {
		t.Fatalf("strongest PoWS validator never won: %v", wins)
	}
}

func TestAdjustDifficultyClamped(t *testing.T) {
	if got := AdjustDifficulty(1000, 3, 6); got != 500 {
		t.Fatalf("fast blocks must raise difficulty to 500, got %d", got)
	}
	if got := AdjustDifficulty(1000, 24, 6); got != 2000 {
		t.Fatalf("slow blocks must lower difficulty to 2000, got %d", got)
	}
	if got := AdjustDifficulty(1000, 6, 6); got != 1000 {
		t.Fatalf("on-target blocks must keep difficulty, got %d", got)
	}
	if got := AdjustDifficulty(1000, 600, 6); got != 2000 {
		t.Fatalf("adjustment must be clamped to 2x, got %d", got)
	}
}

func TestLeadingZeroBits(t *testing.T) {
	var h [32]byte
	if got := leadingZeroBits(h); got != 256 {
		t.Fatalf("all-zero hash must have 256 leading zero bits, got %d", got)
	}
	binary.BigEndian.PutUint32(h[:], 0x00FF0000)
	if got := leadingZeroBits(h); got != 8 {
		t.Fatalf("expected 8 leading zero bits, got %d", got)
	}
}
