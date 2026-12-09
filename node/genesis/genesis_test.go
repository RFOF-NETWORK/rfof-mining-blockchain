package genesis

import (
	"encoding/base64"
	"image/png"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAnchorsDeterministic(t *testing.T) {
	var hash [32]byte
	for i := range hash {
		hash[i] = byte(i)
	}
	ton1, eth1, sol1 := Anchors(hash)
	ton2, eth2, sol2 := Anchors(hash)
	if ton1 != ton2 || eth1 != eth2 || sol1 != sol2 {
		t.Fatal("anchors must be deterministic")
	}
}

func TestTonUserFriendly(t *testing.T) {
	var hash [32]byte
	for i := range hash {
		hash[i] = byte(i)
	}
	ton, _, _ := Anchors(hash)
	if len(ton) != 48 {
		t.Fatalf("TON user-friendly address must be 48 chars, got %d: %s", len(ton), ton)
	}
	raw, err := base64NoPad(ton)
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	if len(raw) != 36 {
		t.Fatalf("payload must be 36 bytes, got %d", len(raw))
	}
	if raw[0] != 0x11 || raw[1] != 0x00 {
		t.Fatalf("tag must be 0x11 0x00 (bounceable basechain), got %x %x", raw[0], raw[1])
	}
	for i := 0; i < 32; i++ {
		if raw[2+i] != byte(i) {
			t.Fatalf("payload byte %d mismatch", i)
		}
	}
	crc := uint16(raw[34])<<8 | uint16(raw[35])
	if crc != crc16XModem(raw[:34]) {
		t.Fatal("CRC16-XModem checksum mismatch")
	}
}

func base64NoPad(s string) ([]byte, error) {
	return base64.RawURLEncoding.DecodeString(s)
}

func TestEthAddress(t *testing.T) {
	var hash [32]byte
	for i := range hash {
		hash[i] = 0xAB
	}
	_, eth, _ := Anchors(hash)
	if !strings.HasPrefix(eth, "0x") || len(eth) != 42 {
		t.Fatalf("EVM address must be 0x + 40 hex chars, got %s", eth)
	}
	if eth != "0x"+strings.Repeat("ab", 20) {
		t.Fatalf("EVM address must use last 20 bytes, got %s", eth)
	}
}

func TestSolBase58RoundTrip(t *testing.T) {
	var hash [32]byte
	for i := range hash {
		hash[i] = byte(255 - i)
	}
	_, _, sol := Anchors(hash)
	if strings.ContainsAny(sol, "0OIl") {
		t.Fatalf("base58 must not contain 0, O, I, l: %s", sol)
	}
	back := decodeBase58Test(sol)
	if back.Cmp(new(big.Int).SetBytes(hash[:])) != 0 {
		t.Fatal("base58 round-trip failed")
	}
	if len(sol) < 43 || len(sol) > 44 {
		t.Fatalf("32-byte base58 should be 43-44 chars, got %d", len(sol))
	}
}

func decodeBase58Test(s string) *big.Int {
	n := new(big.Int)
	radix := big.NewInt(58)
	for _, c := range s {
		idx := strings.IndexRune(b58Alphabet, c)
		if idx < 0 {
			panic("invalid base58 char")
		}
		n.Mul(n, radix)
		n.Add(n, big.NewInt(int64(idx)))
	}
	return n
}

func TestRenderPNGDeterministic(t *testing.T) {
	var hash, root [32]byte
	for i := range hash {
		hash[i] = byte(i * 7)
		root[i] = byte(i * 13)
	}
	dir := t.TempDir()
	p1 := filepath.Join(dir, "a.png")
	p2 := filepath.Join(dir, "b.png")
	if err := RenderPNG(hash, root, p1); err != nil {
		t.Fatalf("RenderPNG: %v", err)
	}
	if err := RenderPNG(hash, root, p2); err != nil {
		t.Fatalf("RenderPNG: %v", err)
	}
	f1, err := os.Open(p1)
	if err != nil {
		t.Fatal(err)
	}
	defer f1.Close()
	img1, err := png.Decode(f1)
	if err != nil {
		t.Fatalf("png.Decode: %v", err)
	}
	b := img1.Bounds()
	if b.Dx() != 1024 || b.Dy() != 1024 {
		t.Fatalf("badge must be 1024x1024, got %dx%d", b.Dx(), b.Dy())
	}
	data1, _ := os.ReadFile(p1)
	data2, _ := os.ReadFile(p2)
	if string(data1) != string(data2) {
		t.Fatal("badge PNG must be byte-identical for identical input (reproducible build)")
	}
}
