package chain

import (
	"testing"
	"time"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/pows"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/token"
)

func testValidators() []pows.Validator {
	return []pows.Validator{
		{ID: "alice", Stake: 5_000, Storage: 5_000, HashRate: 400_000},
		{ID: "bob", Stake: 5_000, Storage: 5_000, HashRate: 400_000},
	}
}

func newTestChain() *Blockchain {
	bc := Genesis()
	bc.Validators = testValidators()
	bc.SetStake("alice", 5_000)
	bc.SetStake("bob", 5_000)
	bc.MaxTries = 5_000_000
	return bc
}

func TestGenesis(t *testing.T) {
	bc := Genesis()
	if len(bc.Blocks) != 1 {
		t.Fatalf("genesis must contain exactly one block, got %d", len(bc.Blocks))
	}
	if bc.Blocks[0].Height != 0 || bc.Blocks[0].Proposer != "genesis" {
		t.Fatalf("unexpected genesis block: %+v", bc.Blocks[0])
	}
	if bc.State.Difficulty == 0 {
		t.Fatal("genesis difficulty must be positive")
	}
}

func TestProduceBlockEmitsTokensAndStoresCells(t *testing.T) {
	bc := newTestChain()
	ops := []Op{{Kind: OpStore, Owner: "alice", Data: []byte("my cloud file"), Blocks: 100}}

	block, err := bc.ProduceBlock("alice", ops)
	if err != nil {
		t.Fatalf("ProduceBlock: %v", err)
	}
	if block.Height != 1 {
		t.Fatalf("expected height 1, got %d", block.Height)
	}

	minerReward := uint64(40)
	rentPaid := uint64(RentPricePerCell) * uint64(ops[0].Blocks) / uint64(RentBlocksPerUnit)
	_, providerShare := token.SplitRent(rentPaid)
	expected := minerReward - rentPaid
	if got := bc.Balance("alice"); got != expected {
		t.Fatalf("alice must hold %d after reward minus rent, got %d", expected, got)
	}
	wantFund := uint64(10) + providerShare/2
	if bc.State.EcosystemFund != wantFund {
		t.Fatalf("ecosystem fund must hold %d, got %d", wantFund, bc.State.EcosystemFund)
	}
	if bc.State.Storage.Count() != 1 {
		t.Fatalf("storage must hold 1 cell, got %d", bc.State.Storage.Count())
	}
	if bc.State.Burned == 0 {
		t.Fatal("rent payments must partially burn")
	}
}

func TestCellRootAnchorsStorage(t *testing.T) {
	bc := newTestChain()
	ops := []Op{{Kind: OpStore, Owner: "bob", Data: []byte("payload"), Blocks: 50}}
	block, err := bc.ProduceBlock("bob", ops)
	if err != nil {
		t.Fatalf("ProduceBlock: %v", err)
	}
	root, err := bc.CellRootOf(ops)
	if err != nil {
		t.Fatalf("CellRootOf: %v", err)
	}
	if block.CellRoot != root {
		t.Fatal("block cell root must match merkle root of ops")
	}
	if root == (Block{}.CellRoot) {
		t.Fatal("cell root must not be zero for non-empty ops")
	}
}

func TestRejectsUnstakedProposer(t *testing.T) {
	bc := newTestChain()
	bc.Validators = append(bc.Validators, pows.Validator{ID: "mallory", HashRate: 999_999})
	if _, err := bc.ProduceBlock("mallory", nil); err != ErrNotStaked {
		t.Fatalf("expected ErrNotStaked, got %v", err)
	}
	if _, err := bc.ProduceBlock("stranger", nil); err != ErrNotStaked {
		t.Fatalf("expected ErrNotStaked for unknown validator, got %v", err)
	}
}

func TestChainGrowsAndAdjustsDifficulty(t *testing.T) {
	bc := newTestChain()
	seen := map[string]bool{}
	for i := 0; i < 5; i++ {
		proposer := "alice"
		if i%2 == 1 {
			proposer = "bob"
		}
		if _, err := bc.ProduceBlock(proposer, nil); err != nil {
			t.Fatalf("block %d: %v", i+1, err)
		}
	}
	for _, b := range bc.Blocks {
		seen[b.Proposer] = true
		if b.Height >= 2 && b.PrevHash != bc.Blocks[b.Height-1].Hash {
			t.Fatalf("block %d must link to its predecessor", b.Height)
		}
	}
	if !seen["alice"] || !seen["bob"] {
		t.Fatalf("both validators must win slots over time: %v", seen)
	}
	if bc.State.Height != 5 {
		t.Fatalf("state height must be 5, got %d", bc.State.Height)
	}
	if bc.State.Difficulty == 0 {
		t.Fatal("difficulty must stay positive")
	}
}

func TestTimestampMonotonic(t *testing.T) {
	bc := newTestChain()
	first, err := bc.ProduceBlock("alice", nil)
	if err != nil {
		t.Fatalf("ProduceBlock: %v", err)
	}
	second, err := bc.ProduceBlock("bob", nil)
	if err != nil {
		t.Fatalf("ProduceBlock: %v", err)
	}
	if second.Timestamp < first.Timestamp {
		t.Fatal("timestamps must not go backwards")
	}
	if second.Height != first.Height+1 {
		t.Fatal("heights must increment")
	}
	_ = time.Now()
}

func TestOpTransferMovesBalance(t *testing.T) {
	bc := newTestChain()
	if _, err := bc.ProduceBlock("alice", nil); err != nil {
		t.Fatalf("ProduceBlock: %v", err)
	}
	start := bc.Balance("alice")
	if start == 0 {
		t.Fatal("alice must hold a reward before transferring")
	}

	ops := []Op{{Kind: OpTransfer, Owner: "alice", To: "bob", Amount: 10}}
	if _, err := bc.ProduceBlock("bob", ops); err != nil {
		t.Fatalf("ProduceBlock transfer: %v", err)
	}
	if got := bc.Balance("bob"); got != 10+uint64(token.RewardAt(2)*8/10) {
		t.Fatalf("bob must hold transfer plus reward, got %d", got)
	}
	if got := bc.Balance("alice"); got != start-10 {
		t.Fatalf("alice must hold %d after transfer, got %d", start-10, got)
	}

	var found bool
	for _, b := range bc.Blocks {
		for _, op := range b.Ops {
			if op.Kind == OpTransfer && op.To == "bob" {
				found = true
			}
		}
	}
	if !found {
		t.Fatal("transfer op must be anchored in a block")
	}
}

func TestOpTransferInsufficientBalance(t *testing.T) {
	bc := newTestChain()
	if _, err := bc.ProduceBlock("alice", nil); err != nil {
		t.Fatalf("ProduceBlock: %v", err)
	}
	ops := []Op{{Kind: OpTransfer, Owner: "alice", To: "bob", Amount: bc.Balance("alice") + 1}}
	if _, err := bc.ProduceBlock("bob", ops); err != ErrInsufficientBalance {
		t.Fatalf("expected ErrInsufficientBalance, got %v", err)
	}
	if bc.Balance("bob") != 0 {
		t.Fatalf("failed transfer must not credit the recipient, bob holds %d", bc.Balance("bob"))
	}
}

func TestOpTransferBadRecipient(t *testing.T) {
	bc := newTestChain()
	if _, err := bc.ProduceBlock("alice", nil); err != nil {
		t.Fatalf("ProduceBlock: %v", err)
	}
	ops := []Op{{Kind: OpTransfer, Owner: "alice", To: "alice", Amount: 1}}
	if _, err := bc.ProduceBlock("alice", ops); err != ErrBadTransferTo {
		t.Fatalf("expected ErrBadTransferTo, got %v", err)
	}
}
