// Package genesis derives the cross-chain identity of the RFOF genesis block
// and renders it as the genesis badge image (profile picture artifact).
//
// The badge is a cNFT + SBT: non-fungible (one genesis per chain) and
// soulbound (non-transferable, bound to the chain itself).
package genesis

import (
	"crypto/sha3"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math/big"
	"os"
)

// Badge holds the cross-chain anchors of the genesis block.
type Badge struct {
	Height   uint64 `json:"height"`
	Hash     string `json:"hash"`
	CellRoot string `json:"cellRoot"`
	Ton      string `json:"ton"`
	Eth      string `json:"eth"`
	Sol      string `json:"sol"`
	TokenType string `json:"tokenType"`
	Soulbound bool  `json:"soulbound"`
}

// Anchors derives the chain-native representations of a 32-byte genesis hash:
// TON user-friendly address (bounceable flag 0x11 + CRC16-XModem, base64url),
// EVM address (last 20 bytes, EIP-55 style lowercase hex) and a Solana
// ed25519 pubkey (base58 of all 32 bytes).
func Anchors(hash [32]byte) (ton, eth, sol string) {
	ton = tonUserFriendly(hash)
	eth = "0x" + fmt.Sprintf("%x", hash[12:])
	sol = base58Encode(hash[:])
	return
}

func tonUserFriendly(id [32]byte) string {
	payload := make([]byte, 0, 36)
	payload = append(payload, 0x11, 0x00)
	payload = append(payload, id[:]...)
	crc := crc16XModem(payload)
	payload = append(payload, byte(crc>>8), byte(crc&0xff))
	return base64.URLEncoding.WithPadding(base64.NoPadding).EncodeToString(payload)
}

func crc16XModem(data []byte) uint16 {
	crc := uint16(0)
	for _, b := range data {
		crc ^= uint16(b) << 8
		for i := 0; i < 8; i++ {
			if crc&0x8000 != 0 {
				crc = crc<<1 ^ 0x1021
			} else {
				crc <<= 1
			}
		}
	}
	return crc
}

const b58Alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

func base58Encode(input []byte) string {
	zeros := 0
	for zeros < len(input) && input[zeros] == 0 {
		zeros++
	}
	num := new(big.Int).SetBytes(input)
	base := big.NewInt(58)
	mod := new(big.Int)
	out := make([]byte, 0, len(input)*137/100+1)
	for num.Sign() > 0 {
		num.DivMod(num, base, mod)
		out = append(out, b58Alphabet[mod.Int64()])
	}
	for i := 0; i < zeros; i++ {
		out = append(out, b58Alphabet[0])
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return string(out)
}

// RenderPNG draws the deterministic genesis badge (1024x1024) from the
// genesis hash: title, hashes, cross-chain anchors, a hash-derived block
// mosaic and the cNFT + SBT marks.
func RenderPNG(hash [32]byte, cellRoot [32]byte, path string) error {
	img := image.NewRGBA(image.Rect(0, 0, 1024, 1024))
	bg := color.RGBA{R: 10, G: 13, B: 20, A: 255}
	accent := color.RGBA{R: 77, G: 163, B: 255, A: 255}
	dim := color.RGBA{R: 130, G: 140, B: 155, A: 255}
	white := color.RGBA{R: 235, G: 240, B: 248, A: 255}
	green := color.RGBA{R: 62, G: 207, B: 142, A: 255}
	for y := 0; y < 1024; y++ {
		for x := 0; x < 1024; x++ {
			img.Set(x, y, bg)
		}
	}
	for i := 0; i < 1024; i++ {
		img.Set(i, 0, accent)
		img.Set(i, 1023, accent)
		img.Set(0, i, accent)
		img.Set(1023, i, accent)
	}

	drawText(img, 48, 56, "RFOF GENESIS", 10, accent)
	drawText(img, 48, 140, "BLOCK 0 - PoWS PROOF OF WORK AND STAKE", 4, white)

	ton, eth, sol := Anchors(hash)
	drawText(img, 48, 210, "HASH", 4, dim)
	drawText(img, 200, 210, toHex(hash[:]), 4, white)
	drawText(img, 48, 266, "CELLROOT", 4, dim)
	drawText(img, 260, 266, toHex(cellRoot[:]), 4, white)

	drawText(img, 48, 346, "CROSS-CHAIN ANCHORS", 5, white)
	drawText(img, 48, 410, "TON", 5, accent)
	drawText(img, 160, 410, ton, 4, white)
	drawText(img, 48, 466, "ETH", 5, accent)
	drawText(img, 160, 466, eth, 4, white)
	drawText(img, 48, 522, "SOL", 5, accent)
	drawText(img, 160, 522, sol, 4, white)

	for row := 0; row < 12; row++ {
		for col := 0; col < 32; col++ {
			b := hash[(row*32+col)%len(hash)]
			if b>>3 == 0 {
				continue
			}
			x0 := 48 + col*28
			y0 := 600 + row*22
			shade := color.RGBA{
				R: uint8(40 + b/4),
				G: uint8(90 + b/3),
				B: uint8(160 + b/4),
				A: 255,
			}
			for dy := 0; dy < 18; dy++ {
				for dx := 0; dx < 24; dx++ {
					img.Set(x0+dx, y0+dy, shade)
				}
			}
		}
	}

	drawText(img, 48, 900, "CNFT + SBT", 6, green)
	drawText(img, 400, 900, "SOULBOUND - TRANSFERABLE: NO", 4, dim)
	drawText(img, 48, 962, "ONE GENESIS PER CHAIN - BOUND TO THE RFOF LEDGER", 3, dim)

	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer f.Close()
	return png.Encode(f, img)
}

func toHex(b []byte) string {
	const hexDigits = "0123456789ABCDEF"
	out := make([]byte, 0, len(b)*2)
	for _, x := range b {
		out = append(out, hexDigits[x>>4], hexDigits[x&0x0f])
	}
	return string(out)
}

var font = map[rune][7]string{
	'0': {"XXXXX", "X...X", "X...X", "X...X", "X...X", "X...X", "XXXXX"},
	'1': {"..X..", ".XX..", "..X..", "..X..", "..X..", "..X..", "XXXXX"},
	'2': {"XXXXX", "....X", "....X", "XXXXX", "X....", "X....", "XXXXX"},
	'3': {"XXXXX", "....X", "....X", "XXXXX", "....X", "....X", "XXXXX"},
	'4': {"X...X", "X...X", "X...X", "XXXXX", "....X", "....X", "....X"},
	'5': {"XXXXX", "X....", "X....", "XXXXX", "....X", "....X", "XXXXX"},
	'6': {"XXXXX", "X....", "X....", "XXXXX", "X...X", "X...X", "XXXXX"},
	'7': {"XXXXX", "....X", "....X", "...X.", "..X..", "..X..", "..X.."},
	'8': {"XXXXX", "X...X", "X...X", "XXXXX", "X...X", "X...X", "XXXXX"},
	'9': {"XXXXX", "X...X", "X...X", "XXXXX", "....X", "....X", "XXXXX"},
	'A': {".XXX.", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"},
	'B': {"XXXX.", "X...X", "X...X", "XXXX.", "X...X", "X...X", "XXXX."},
	'C': {".XXX.", "X...X", "X....", "X....", "X....", "X...X", ".XXX."},
	'D': {"XXXX.", "X...X", "X...X", "X...X", "X...X", "X...X", "XXXX."},
	'E': {"XXXXX", "X....", "X....", "XXXX.", "X....", "X....", "XXXXX"},
	'F': {"XXXXX", "X....", "X....", "XXXX.", "X....", "X....", "X...."},
	'G': {".XXX.", "X...X", "X....", "X.XXX", "X...X", "X...X", ".XXXX"},
	'H': {"X...X", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"},
	'I': {"XXXXX", "..X..", "..X..", "..X..", "..X..", "..X..", "XXXXX"},
	'K': {"X...X", "X..X.", "X.X..", "XX...", "X.X..", "X..X.", "X...X"},
	'L': {"X....", "X....", "X....", "X....", "X....", "X....", "XXXXX"},
	'M': {"X...X", "XX.XX", "X.X.X", "X.X.X", "X...X", "X...X", "X...X"},
	'N': {"X...X", "XX..X", "X.X.X", "X..XX", "X...X", "X...X", "X...X"},
	'O': {".XXX.", "X...X", "X...X", "X...X", "X...X", "X...X", ".XXX."},
	'P': {"XXXX.", "X...X", "X...X", "XXXX.", "X....", "X....", "X...."},
	'R': {"XXXX.", "X...X", "X...X", "XXXX.", "X.X..", "X..X.", "X...X"},
	'S': {".XXXX", "X....", "X....", ".XXX.", "....X", "....X", "XXXX."},
	'T': {"XXXXX", "..X..", "..X..", "..X..", "..X..", "..X..", "..X.."},
	'U': {"X...X", "X...X", "X...X", "X...X", "X...X", "X...X", ".XXX."},
	'V': {"X...X", "X...X", "X...X", "X...X", "X...X", ".X.X.", "..X.."},
	'W': {"X...X", "X...X", "X...X", "X.X.X", "X.X.X", "XX.XX", "X...X"},
	'X': {"X...X", "X...X", ".X.X.", "..X..", ".X.X.", "X...X", "X...X"},
	'Y': {"X...X", "X...X", ".X.X.", "..X..", "..X..", "..X..", "..X.."},
	'Z': {"XXXXX", "....X", "...X.", "..X..", ".X...", "X....", "XXXXX"},
	' ': {".....", ".....", ".....", ".....", ".....", ".....", "....."},
	'+': {".....", "..X..", "..X..", "XXXXX", "..X..", "..X..", "....."},
	'-': {".....", ".....", ".....", "XXXXX", ".....", ".....", "....."},
	':': {".....", "..X..", "..X..", ".....", "..X..", "..X..", "....."},
	'.': {".....", ".....", ".....", ".....", ".....", "..XX.", "..XX."},
}

func drawText(img *image.RGBA, x0, y0 int, text string, scale int, c color.Color) {
	x := x0
	for _, r := range text {
		glyph, ok := font[r]
		if !ok {
			glyph = font[' ']
		}
		for row, line := range glyph {
			for col, ch := range line {
				if ch != 'X' {
					continue
				}
				for dy := 0; dy < scale; dy++ {
					for dx := 0; dx < scale; dx++ {
						img.Set(x+col*scale+dx, y0+row*scale+dy, c)
					}
				}
			}
		}
		x += 6 * scale
	}
}

// HashOf returns a SHA3-256 over the provided parts, used to freeze a
// reproducible genesis identity for badges (e.g. timestamp-pinned genesis).
func HashOf(parts ...[]byte) [32]byte {
	h := sha3.New256()
	for _, p := range parts {
		var l [8]byte
		binary.BigEndian.PutUint64(l[:], uint64(len(p)))
		h.Write(l[:])
		h.Write(p)
	}
	var out [32]byte
	copy(out[:], h.Sum(nil))
	return out
}
