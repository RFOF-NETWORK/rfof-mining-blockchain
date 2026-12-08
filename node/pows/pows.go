package pows

import (
	"crypto/sha3"
	"encoding/binary"
	"math"
	"math/big"
)

var (
	maxTarget = new(big.Int).Sub(new(big.Int).Lsh(big.NewInt(1), 256), big.NewInt(1))
)

type Validator struct {
	ID       string
	Stake    uint64
	Storage  uint64
	HashRate uint64
}

type Candidate struct {
	ValidatorID string
	Hash        [32]byte
	Nonce       uint64
	Score       float64
}

func Weight(v Validator) float64 {
	stakeFactor := math.Sqrt(float64(1 + v.Stake))
	storageFactor := math.Sqrt(float64(1 + v.Storage))
	return stakeFactor * storageFactor
}

func Target(baseDifficulty uint64, weight float64) *big.Int {
	if baseDifficulty == 0 {
		baseDifficulty = 1
	}
	effDifficulty := float64(baseDifficulty) / weight
	if effDifficulty < 1 {
		effDifficulty = 1
	}
	t := new(big.Float).Quo(
		new(big.Float).SetInt(maxTarget),
		big.NewFloat(effDifficulty),
	)
	target, _ := t.Int(nil)
	if target.Sign() <= 0 {
		return big.NewInt(1)
	}
	return target
}

func hashCandidate(header []byte, nonce uint64) [32]byte {
	h := sha3.New256()
	h.Write(header)
	var n [8]byte
	binary.BigEndian.PutUint64(n[:], nonce)
	h.Write(n[:])
	var out [32]byte
	copy(out[:], h.Sum(nil))
	return out
}

func leadingZeroBits(hash [32]byte) int {
	zeros := 0
	for _, b := range hash {
		if b == 0 {
			zeros += 8
			continue
		}
		for bit := 7; bit >= 0; bit-- {
			if b&(1<<uint(bit)) == 0 {
				zeros++
			} else {
				return zeros
			}
		}
	}
	return zeros
}

func Mine(v Validator, header []byte, baseDifficulty uint64, maxTries uint64) *Candidate {
	if v.HashRate == 0 {
		return nil
	}
	weight := Weight(v)
	target := Target(baseDifficulty, weight)
	tries := v.HashRate
	if tries > maxTries {
		tries = maxTries
	}
	var best *Candidate
	for nonce := uint64(0); nonce < tries; nonce++ {
		hash := hashCandidate(header, nonce)
		if new(big.Int).SetBytes(hash[:]).Cmp(target) >= 0 {
			continue
		}
		score := weight * math.Pow(2, float64(leadingZeroBits(hash)))
		if best == nil || score > best.Score {
			best = &Candidate{
				ValidatorID: v.ID,
				Hash:        hash,
				Nonce:       nonce,
				Score:       score,
			}
		}
	}
	return best
}

func SlotRound(validators []Validator, header []byte, baseDifficulty uint64, maxTries uint64) *Candidate {
	var winner *Candidate
	for _, v := range validators {
		c := Mine(v, header, baseDifficulty, maxTries)
		if c == nil {
			continue
		}
		if winner == nil || c.Score > winner.Score {
			winner = c
		}
	}
	return winner
}

func AdjustDifficulty(current uint64, actualSlotSeconds float64, targetSlotSeconds float64) uint64 {
	if actualSlotSeconds <= 0 {
		actualSlotSeconds = targetSlotSeconds
	}
	ratio := actualSlotSeconds / targetSlotSeconds
	if ratio < 0.5 {
		ratio = 0.5
	}
	if ratio > 2 {
		ratio = 2
	}
	next := uint64(math.Round(float64(current) * ratio))
	if next < 1 {
		next = 1
	}
	return next
}
