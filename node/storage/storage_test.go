package storage

import (
	"testing"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/cell"
)

func mustCell(t *testing.T, data string) *cell.Cell {
	t.Helper()
	c, err := cell.New([]byte(data))
	if err != nil {
		t.Fatalf("cell.New: %v", err)
	}
	return c
}

func TestStoreAndLookup(t *testing.T) {
	s := NewStore()
	c := mustCell(t, "hello world")
	addr, err := s.Store("alice", c, 100, 2)
	if err != nil {
		t.Fatalf("Store: %v", err)
	}
	if addr != AddressOf(c) {
		t.Fatal("address must be content address")
	}
	rec, ok := s.Record(addr)
	if !ok {
		t.Fatal("record must be retrievable")
	}
	if rec.Owner != "alice" || rec.Expiry != 100 || rec.Replicas != 2 {
		t.Fatalf("unexpected record: %+v", rec)
	}
	if _, err := s.Store("bob", c, 100, 1); err != ErrAlreadyStored {
		t.Fatalf("duplicate store must fail, got %v", err)
	}
	if _, err := s.Store("bob", mustCell(t, "hello world"), 100, 1); err != ErrAlreadyStored {
		t.Fatal("identical content must deduplicate to same address")
	}
}

func TestRentAndExpiry(t *testing.T) {
	s := NewStore()
	addr, _ := s.Store("alice", mustCell(t, "data"), 100, 1)

	if err := s.Rent(addr, 200, 50); err != ErrRentExpired {
		t.Fatalf("renting expired cell must fail, got %v", err)
	}
	if err := s.Rent(addr, 50, 50); err != nil {
		t.Fatalf("Rent: %v", err)
	}
	rec, _ := s.Record(addr)
	if rec.Expiry != 150 {
		t.Fatalf("expiry must extend to 150, got %d", rec.Expiry)
	}

	other, _ := s.Store("bob", mustCell(t, "other"), 10, 1)
	if removed := s.Expire(150); removed != 1 {
		t.Fatalf("expected 1 expired record, got %d", removed)
	}
	if _, ok := s.Record(other); ok {
		t.Fatal("expired record must be removed")
	}
	if _, ok := s.Record(addr); !ok {
		t.Fatal("paid record must survive expiry sweep")
	}
	if err := s.Rent([32]byte{1}, 0, 10); err != ErrUnknownCell {
		t.Fatalf("expected ErrUnknownCell, got %v", err)
	}
}

func TestChallengeProofCycle(t *testing.T) {
	s := NewStore()
	c := mustCell(t, "payload")
	addr, _ := s.Store("alice", c, 100, 1)

	var seed [32]byte
	seed[0] = 42
	challenge := Challenge(addr, seed)
	proof := ProofFor(addr, challenge, c)

	if !s.Prove(addr, seed, proof) {
		t.Fatal("honest provider must pass the challenge")
	}
	proof[0] ^= 0xFF
	if s.Prove(addr, seed, proof) {
		t.Fatal("corrupted proof must fail")
	}

	other := mustCell(t, "different payload")
	wrong := ProofFor(addr, challenge, other)
	if s.Prove(addr, seed, wrong) {
		t.Fatal("proof from wrong data must fail")
	}
	if s.Prove([32]byte{9}, seed, proof) {
		t.Fatal("unknown address must fail")
	}
}

func TestNilCellRejected(t *testing.T) {
	s := NewStore()
	if _, err := s.Store("a", nil, 1, 1); err != cell.ErrNilCell {
		t.Fatalf("expected ErrNilCell, got %v", err)
	}
}

func TestReplicaDefault(t *testing.T) {
	s := NewStore()
	addr, _ := s.Store("a", mustCell(t, "x"), 10, 0)
	rec, _ := s.Record(addr)
	if rec.Replicas != 1 {
		t.Fatalf("replicas must default to 1, got %d", rec.Replicas)
	}
}
