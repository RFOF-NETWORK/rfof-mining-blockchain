package token

import "testing"

func TestRewardHalving(t *testing.T) {
	if got := RewardAt(0); got != 50 {
		t.Fatalf("era 0 reward must be 50, got %d", got)
	}
	if got := RewardAt(HalvingInterval); got != 25 {
		t.Fatalf("era 1 reward must be 25, got %d", got)
	}
	if got := RewardAt(3*HalvingInterval + 7); got != 6 {
		t.Fatalf("era 3 reward must be 6, got %d", got)
	}
}

func TestRewardExhaustion(t *testing.T) {
	var reward uint64 = BlockReward
	era := 0
	for reward > 0 {
		reward = RewardAt(uint64(era) * HalvingInterval)
		era++
		if era > 64 {
			t.Fatal("reward must reach zero within 64 halvings")
		}
	}
}

func TestSplitReward(t *testing.T) {
	miner, eco := SplitReward(50)
	if miner != 40 || eco != 10 {
		t.Fatalf("expected 40/10, got %d/%d", miner, eco)
	}
	miner, eco = SplitReward(3)
	if miner+eco != 3 {
		t.Fatalf("split must conserve supply, got %d/%d", miner, eco)
	}
}

func TestSplitRentBurn(t *testing.T) {
	burned, providers := SplitRent(10)
	if burned != 5 || providers != 5 {
		t.Fatalf("expected 5 burned / 5 providers, got %d/%d", burned, providers)
	}
	burned, providers = SplitRent(7)
	if burned+providers != 7 {
		t.Fatalf("rent split must conserve amount, got %d/%d", burned, providers)
	}
}

func TestMaxSupply(t *testing.T) {
	max := MaxSupply()
	if max == 0 {
		t.Fatal("max supply must be positive")
	}
	if max > BlockReward*2*HalvingInterval {
		t.Fatalf("max supply implausibly large: %d", max)
	}
}
