package accounts

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestRegisterAndVerify(t *testing.T) {
	rec, err := NewRecord("alice", "correct horse battery")
	if err != nil {
		t.Fatalf("NewRecord: %v", err)
	}
	if err := rec.Verify("correct horse battery"); err != nil {
		t.Fatalf("correct password must verify: %v", err)
	}
	if err := rec.Verify("wrong password"); !errors.Is(err, ErrBadPassword) {
		t.Fatalf("wrong password must fail, got %v", err)
	}
	if rec.Hash == rec.Salt {
		t.Fatal("hash and salt must differ")
	}
}

func TestUniqueSalts(t *testing.T) {
	a, _ := NewRecord("alice", "password123")
	b, _ := NewRecord("bob", "password123")
	if a.Salt == b.Salt {
		t.Fatal("salts must be unique per account")
	}
	if a.Hash == b.Hash {
		t.Fatal("same password must yield different hashes with different salts")
	}
}

func TestValidation(t *testing.T) {
	if _, err := NewRecord("a", "password123"); !errors.Is(err, ErrBadUsername) {
		t.Fatalf("too short username must fail, got %v", err)
	}
	if _, err := NewRecord("bad name!", "password123"); !errors.Is(err, ErrBadUsername) {
		t.Fatalf("invalid chars must fail, got %v", err)
	}
	if _, err := NewRecord("alice", "short"); !errors.Is(err, ErrBadPassword) {
		t.Fatalf("short password must fail, got %v", err)
	}
	if !ValidUsername("Alice_99-Test") {
		t.Fatal("mixed-case username with _ and - must be valid")
	}
}

func TestRecordCellRoundTrip(t *testing.T) {
	rec, err := NewRecord("alice", "password123")
	if err != nil {
		t.Fatalf("NewRecord: %v", err)
	}
	data, err := rec.CellData()
	if err != nil {
		t.Fatalf("CellData: %v", err)
	}
	if len(data) > MaxDataSize {
		t.Fatalf("record must fit in one cell, got %d bytes", len(data))
	}
	parsed, err := ParseRecord(data)
	if err != nil {
		t.Fatalf("ParseRecord: %v", err)
	}
	if parsed.Username != "alice" {
		t.Fatalf("username mismatch: %q", parsed.Username)
	}
	if err := parsed.Verify("password123"); err != nil {
		t.Fatalf("parsed record must verify: %v", err)
	}
	if _, err := ParseRecord([]byte("garbage")); err == nil {
		t.Fatal("garbage must not parse")
	}
	if !strings.Contains(rec.Hash, "") {
		t.Fatal("unreachable")
	}
}

func TestSessionStore(t *testing.T) {
	store := NewSessionStore(time.Hour)
	s, err := store.Create("alice")
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	got, ok := store.Lookup(s.Token)
	if !ok || got.Username != "alice" {
		t.Fatalf("session must round trip, got %+v ok=%v", got, ok)
	}
	store.Revoke(s.Token)
	if _, ok := store.Lookup(s.Token); ok {
		t.Fatal("revoked session must be gone")
	}
	if _, ok := store.Lookup("nonexistent"); ok {
		t.Fatal("unknown token must not resolve")
	}
}

func TestSessionExpiry(t *testing.T) {
	store := NewSessionStore(-time.Minute)
	s, err := store.Create("alice")
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if _, ok := store.Lookup(s.Token); ok {
		t.Fatal("expired session must not resolve")
	}
}
