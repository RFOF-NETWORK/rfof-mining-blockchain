package chain

import (
	"crypto/sha3"
	"encoding/binary"
	"errors"
	"time"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/accounts"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/cell"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/pows"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/storage"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/token"
)

var (
	ErrBadPrevHash    = errors.New("chain: previous hash mismatch")
	ErrBadCellRoot    = errors.New("chain: cell root mismatch")
	ErrNoCandidate    = errors.New("chain: no valid PoWS candidate")
	ErrBadHeight      = errors.New("chain: height mismatch")
	ErrNotStaked      = errors.New("chain: validator has no stake")
	ErrDuplicateUser       = errors.New("chain: username already registered")
	ErrUnknownUser         = errors.New("chain: username not registered")
	ErrInsufficientBalance = errors.New("chain: insufficient balance")
	ErrBadTransferTo       = errors.New("chain: invalid transfer recipient")
	TargetSlotTime    = 6.0
	RentPricePerCell  = 10
	RentBlocksPerUnit = 100
)

type OpKind uint8

const (
	OpStore OpKind = iota
	OpRent
	OpRegister
	OpTransfer
)

type Op struct {
	Kind    OpKind `json:"kind"`
	Owner   string `json:"owner"`
	Data    []byte `json:"data,omitempty"`
	Address []byte `json:"address,omitempty"`
	Blocks  uint64 `json:"blocks,omitempty"`
	To      string `json:"to,omitempty"`
	Amount  uint64 `json:"amount,omitempty"`
}

type Block struct {
	Height     uint64   `json:"height"`
	PrevHash   [32]byte `json:"prevHash"`
	Timestamp  int64    `json:"timestamp"`
	Proposer   string   `json:"proposer"`
	Nonce      uint64   `json:"nonce"`
	Difficulty uint64   `json:"difficulty"`
	CellRoot   [32]byte `json:"cellRoot"`
	Ops        []Op     `json:"ops,omitempty"`
	Hash       [32]byte `json:"hash"`
	Score      float64  `json:"score"`
}

type State struct {
	Balances      map[string]uint64
	Stakes        map[string]uint64
	Accounts      map[string]*accounts.Record
	EcosystemFund uint64
	Burned        uint64
	Height        uint64
	Difficulty    uint64
	Storage       *storage.Store
}

type Blockchain struct {
	State      State
	Blocks     []*Block
	Validators []pows.Validator
	MaxTries   uint64
}

func Genesis() *Blockchain {
	bc := &Blockchain{
		State: State{
			Balances:   make(map[string]uint64),
			Stakes:     make(map[string]uint64),
			Accounts:   make(map[string]*accounts.Record),
			Storage:    storage.NewStore(),
			Difficulty: 10_000,
		},
		MaxTries: 5_000_000,
	}
	genesis := &Block{
		Height:    0,
		Timestamp: time.Now().Unix(),
		Proposer:  "genesis",
	}
	genesis.Hash = BlockHash(genesis)
	bc.Blocks = append(bc.Blocks, genesis)
	return bc
}

func BlockHash(b *Block) [32]byte {
	h := sha3.New256()
	writeUint64(h, b.Height)
	h.Write(b.PrevHash[:])
	writeUint64(h, uint64(b.Timestamp))
	h.Write([]byte(b.Proposer))
	writeUint64(h, b.Nonce)
	writeUint64(h, b.Difficulty)
	h.Write(b.CellRoot[:])
	var out [32]byte
	copy(out[:], h.Sum(nil))
	return out
}

func (bc *Blockchain) opCells(ops []Op) ([]*cell.Cell, error) {
	cells := make([]*cell.Cell, 0, len(ops))
	for _, op := range ops {
		switch op.Kind {
		case OpStore:
			c, err := cell.New(op.Data)
			if err != nil {
				return nil, err
			}
			cells = append(cells, c)
		case OpRent:
			c, err := cell.New(op.Address)
			if err != nil {
				return nil, err
			}
			cells = append(cells, c)
		case OpRegister:
			c, err := cell.New(op.Data)
			if err != nil {
				return nil, err
			}
			cells = append(cells, c)
		}
	}
	return cells, nil
}

func (bc *Blockchain) CellRootOf(ops []Op) ([32]byte, error) {
	cells, err := bc.opCells(ops)
	if err != nil {
		return [32]byte{}, err
	}
	hashes := make([][32]byte, 0, len(cells))
	for _, c := range cells {
		hashes = append(hashes, c.Hash())
	}
	return cell.MerkleRoot(hashes), nil
}

func (bc *Blockchain) SetStake(id string, amount uint64) {
	bc.State.Stakes[id] = amount
}

func (bc *Blockchain) ValidatorOf(id string) (pows.Validator, bool) {
	for _, v := range bc.Validators {
		if v.ID == id {
			return v, true
		}
	}
	return pows.Validator{}, false
}

func (bc *Blockchain) ProduceBlock(proposerID string, ops []Op) (*Block, error) {
	v, ok := bc.ValidatorOf(proposerID)
	if !ok || v.HashRate == 0 {
		return nil, ErrNotStaked
	}
	if bc.State.Stakes[proposerID] == 0 {
		return nil, ErrNotStaked
	}
	prev := bc.Blocks[len(bc.Blocks)-1]
	opsCopy := make([]Op, len(ops))
	copy(opsCopy, ops)

	cellRoot, err := bc.CellRootOf(opsCopy)
	if err != nil {
		return nil, err
	}
	header := bc.header(prev, cellRoot)
	cand := pows.Mine(v, header, bc.State.Difficulty, bc.MaxTries)
	if cand == nil {
		return nil, ErrNoCandidate
	}
	block := &Block{
		Height:     prev.Height + 1,
		PrevHash:   prev.Hash,
		Timestamp:  time.Now().Unix(),
		Proposer:   proposerID,
		Nonce:      cand.Nonce,
		Difficulty: bc.State.Difficulty,
		CellRoot:   cellRoot,
		Ops:        opsCopy,
		Score:      cand.Score,
	}
	block.Hash = BlockHash(block)
	if err := bc.apply(block); err != nil {
		return nil, err
	}
	return block, nil
}

func (bc *Blockchain) header(prev *Block, cellRoot [32]byte) []byte {
	h := sha3.New256()
	writeUint64(h, prev.Height+1)
	h.Write(prev.Hash[:])
	h.Write(cellRoot[:])
	writeUint64(h, uint64(time.Now().Unix()))
	h.Write([]byte("pows"))
	return h.Sum(nil)
}

func (bc *Blockchain) apply(b *Block) error {
	prev := bc.Blocks[b.Height-1]
	if b.Height != prev.Height+1 {
		return ErrBadHeight
	}
	if b.PrevHash != prev.Hash {
		return ErrBadPrevHash
	}
	root, err := bc.CellRootOf(b.Ops)
	if err != nil {
		return err
	}
	if root != b.CellRoot {
		return ErrBadCellRoot
	}
	for _, op := range b.Ops {
		if op.Kind != OpTransfer {
			continue
		}
		if op.To == "" || op.To == op.Owner {
			return ErrBadTransferTo
		}
		if bc.State.Balances[op.Owner] < op.Amount {
			return ErrInsufficientBalance
		}
	}

	reward := token.RewardAt(b.Height)
	miner, eco := token.SplitReward(reward)
	bc.State.Balances[b.Proposer] += miner
	bc.State.EcosystemFund += eco

	for _, op := range b.Ops {
		switch op.Kind {
		case OpStore:
			c, err := cell.New(op.Data)
			if err != nil {
				return err
			}
			price := uint64(RentPricePerCell) * op.Blocks / uint64(RentBlocksPerUnit)
			if bc.State.Balances[op.Owner] < price {
				bc.State.Balances[op.Owner] = 0
			} else {
				bc.State.Balances[op.Owner] -= price
			}
			burned, providers := token.SplitRent(price)
			bc.State.Burned += burned
			bc.State.EcosystemFund += providers / 2
			if _, err := bc.State.Storage.Store(op.Owner, c, b.Height+op.Blocks, 1); err != nil {
				return err
			}
		case OpRent:
			var addr [32]byte
			copy(addr[:], op.Address)
			price := uint64(RentPricePerCell) * op.Blocks / uint64(RentBlocksPerUnit)
			if bc.State.Balances[op.Owner] >= price {
				bc.State.Balances[op.Owner] -= price
			}
			burned, providers := token.SplitRent(price)
			bc.State.Burned += burned
			bc.State.EcosystemFund += providers / 2
			if err := bc.State.Storage.Rent(addr, b.Height, op.Blocks); err != nil {
				return err
			}
		case OpRegister:
			rec, err := accounts.ParseRecord(op.Data)
			if err != nil {
				return err
			}
			if _, exists := bc.State.Accounts[rec.Username]; exists {
				return ErrDuplicateUser
			}
			bc.State.Accounts[rec.Username] = rec
		case OpTransfer:
			bc.State.Balances[op.Owner] -= op.Amount
			bc.State.Balances[op.To] += op.Amount
		}
	}

	bc.State.Height = b.Height
	bc.Blocks = append(bc.Blocks, b)

	last := bc.Blocks[len(bc.Blocks)-2]
	elapsed := float64(b.Timestamp - last.Timestamp)
	if elapsed <= 0 {
		elapsed = TargetSlotTime
	}
	bc.State.Difficulty = pows.AdjustDifficulty(bc.State.Difficulty, elapsed, TargetSlotTime)
	return nil
}

func (bc *Blockchain) Balance(id string) uint64 {
	return bc.State.Balances[id]
}

func writeUint64(h interface{ Write([]byte) (int, error) }, v uint64) {
	var buf [8]byte
	binary.BigEndian.PutUint64(buf[:], v)
	h.Write(buf[:])
}
