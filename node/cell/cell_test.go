package cell

import (
	"bytes"
	"testing"
)

func mustCell(t *testing.T, data []byte, refs ...*Cell) *Cell {
	t.Helper()
	c, err := New(data, refs...)
	if err != nil {
		t.Fatalf("New(%q): %v", data, err)
	}
	return c
}

func TestCellHashDeterministic(t *testing.T) {
	leaf := mustCell(t, []byte("payload"))
	a := mustCell(t, []byte("root"), leaf)
	b := mustCell(t, []byte("root"), leaf)
	if a.Hash() != b.Hash() {
		t.Fatal("identical cells must have identical hashes")
	}
	c := mustCell(t, []byte("other"), leaf)
	if a.Hash() == c.Hash() {
		t.Fatal("different cells must not share a hash")
	}
}

func TestCellHashDependsOnStructure(t *testing.T) {
	x := mustCell(t, []byte("x"))
	y := mustCell(t, []byte("y"))
	left := mustCell(t, []byte("p"), x, y)
	right := mustCell(t, []byte("p"), y, x)
	if left.Hash() == right.Hash() {
		t.Fatal("reference order must affect the hash")
	}
}

func TestEncodeDecodeRoundTrip(t *testing.T) {
	leaf1 := mustCell(t, []byte("leaf-1"))
	leaf2 := mustCell(t, bytes.Repeat([]byte{0xAB}, 1023))
	root := mustCell(t, []byte("root"), leaf1, leaf2, leaf1)

	enc, err := root.Encode()
	if err != nil {
		t.Fatalf("Encode: %v", err)
	}
	dec, err := Decode(enc)
	if err != nil {
		t.Fatalf("Decode: %v", err)
	}
	if dec.Hash() != root.Hash() {
		t.Fatalf("hash mismatch after round trip: %x != %x", dec.Hash(), root.Hash())
	}
	if len(dec.Refs) != 3 {
		t.Fatalf("expected 3 refs, got %d", len(dec.Refs))
	}
	if len(dec.Refs[1].Data) != 1023 {
		t.Fatalf("large deduplicated ref must survive round trip")
	}
	if dec.Refs[0].Hash() != dec.Refs[2].Hash() {
		t.Fatal("deduplicated leaves must be equal")
	}
}

func TestEncodeDeduplicatesCells(t *testing.T) {
	leaf := mustCell(t, []byte("shared"))
	root := mustCell(t, []byte("root"), leaf, leaf)
	enc, err := root.Encode()
	if err != nil {
		t.Fatalf("Encode: %v", err)
	}
	var expected uint32 = 2
	if got := binaryCount(enc); got != expected {
		t.Fatalf("expected %d unique cells in bag, got %d", expected, got)
	}
}

func TestMaxLimits(t *testing.T) {
	if _, err := New(make([]byte, 1024)); err != ErrDataTooLarge {
		t.Fatalf("expected ErrDataTooLarge, got %v", err)
	}
	leaf := mustCell(t, []byte("l"))
	refs := make([]*Cell, 5)
	for i := range refs {
		refs[i] = leaf
	}
	if _, err := New([]byte("r"), refs...); err != ErrTooManyRefs {
		t.Fatalf("expected ErrTooManyRefs, got %v", err)
	}
	maxCell := mustCell(t, make([]byte, 1023), leaf, leaf, leaf, leaf)
	if err := maxCell.Validate(); err != nil {
		t.Fatalf("valid max cell rejected: %v", err)
	}
}

func TestDecodeErrors(t *testing.T) {
	if _, err := Decode([]byte("nonsense")); err != ErrBadMagic {
		t.Fatalf("expected ErrBadMagic, got %v", err)
	}
	if _, err := Decode([]byte("RB")); err != ErrTruncated {
		t.Fatalf("expected ErrTruncated, got %v", err)
	}
	enc, _ := mustCell(t, []byte("x")).Encode()
	corrupt := append([]byte{}, enc...)
	corrupt[4] = 0xFF
	corrupt[5] = 0xFF
	corrupt[6] = 0xFF
	corrupt[7] = 0xFF
	if _, err := Decode(corrupt); err == nil {
		t.Fatal("expected error for absurd cell count")
	}
}

func TestMerkleRoot(t *testing.T) {
	a := mustCell(t, []byte("a"))
	b := mustCell(t, []byte("b"))
	r1 := MerkleRoot([][32]byte{a.Hash(), b.Hash()})
	r2 := MerkleRoot([][32]byte{a.Hash(), b.Hash()})
	r3 := MerkleRoot([][32]byte{b.Hash(), a.Hash()})
	if r1 != r2 {
		t.Fatal("merkle root must be deterministic")
	}
	if r1 == r3 {
		t.Fatal("merkle root must depend on order")
	}
}

func binaryCount(enc []byte) uint32 {
	return uint32(enc[4])<<24 | uint32(enc[5])<<16 | uint32(enc[6])<<8 | uint32(enc[7])
}
