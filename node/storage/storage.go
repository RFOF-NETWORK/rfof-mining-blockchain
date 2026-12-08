package storage

import (
	"crypto/sha3"
	"errors"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/cell"
)

var (
	ErrUnknownCell   = errors.New("storage: unknown cell address")
	ErrNotOwner      = errors.New("storage: caller is not the owner")
	ErrRentExpired   = errors.New("storage: rent already expired")
	ErrAlreadyStored = errors.New("storage: address already in use")
	ErrInvalidProof  = errors.New("storage: proof did not verify")
)

type Record struct {
	Address  [32]byte
	Owner    string
	Cell     *cell.Cell
	Expiry   uint64
	Replicas int
}

type Store struct {
	records map[[32]byte]*Record
}

func NewStore() *Store {
	return &Store{records: make(map[[32]byte]*Record)}
}

func AddressOf(c *cell.Cell) [32]byte {
	return c.Hash()
}

func (s *Store) Store(owner string, c *cell.Cell, paidUntil uint64, replicas int) ([32]byte, error) {
	if c == nil {
		return [32]byte{}, cell.ErrNilCell
	}
	addr := AddressOf(c)
	if _, ok := s.records[addr]; ok {
		return [32]byte{}, ErrAlreadyStored
	}
	if replicas < 1 {
		replicas = 1
	}
	s.records[addr] = &Record{
		Address:  addr,
		Owner:    owner,
		Cell:     c,
		Expiry:   paidUntil,
		Replicas: replicas,
	}
	return addr, nil
}

func (s *Store) Rent(addr [32]byte, currentHeight uint64, extraBlocks uint64) error {
	rec, ok := s.records[addr]
	if !ok {
		return ErrUnknownCell
	}
	if rec.Expiry < currentHeight {
		return ErrRentExpired
	}
	rec.Expiry += extraBlocks
	return nil
}

func (s *Store) Expire(currentHeight uint64) int {
	removed := 0
	for addr, rec := range s.records {
		if rec.Expiry < currentHeight {
			delete(s.records, addr)
			removed++
		}
	}
	return removed
}

func Challenge(addr [32]byte, seed [32]byte) [32]byte {
	h := sha3.New256()
	h.Write(addr[:])
	h.Write(seed[:])
	var out [32]byte
	copy(out[:], h.Sum(nil))
	return out
}

func ProofFor(addr [32]byte, challenge [32]byte, c *cell.Cell) [32]byte {
	dataHash := c.Hash()
	h := sha3.New256()
	h.Write(challenge[:])
	h.Write(addr[:])
	h.Write(dataHash[:])
	var out [32]byte
	copy(out[:], h.Sum(nil))
	return out
}

func (s *Store) Prove(addr [32]byte, seed [32]byte, proof [32]byte) bool {
	rec, ok := s.records[addr]
	if !ok {
		return false
	}
	challenge := Challenge(addr, seed)
	expected := ProofFor(addr, challenge, rec.Cell)
	return proof == expected
}

func (s *Store) Record(addr [32]byte) (*Record, bool) {
	rec, ok := s.records[addr]
	return rec, ok
}

func (s *Store) All() map[[32]byte]*Record {
	out := make(map[[32]byte]*Record, len(s.records))
	for k, v := range s.records {
		out[k] = v
	}
	return out
}

func (s *Store) Count() int {
	return len(s.records)
}
