package cell

import (
	"crypto/sha3"
	"encoding/binary"
	"errors"
	"fmt"
)

const (
	MaxDataSize = 1023
	MaxRefs     = 4
)

var (
	ErrDataTooLarge     = errors.New("cell: data exceeds 1023 bytes")
	ErrTooManyRefs      = errors.New("cell: more than 4 references")
	ErrNilCell          = errors.New("cell: nil cell")
	ErrBadMagic         = errors.New("boc: bad magic")
	ErrTruncated        = errors.New("boc: truncated bag")
	ErrIndexOutOfBounds = errors.New("boc: reference index out of bounds")
)

var bocMagic = [4]byte{'R', 'B', 'O', 'C'}

type Cell struct {
	Data []byte
	Refs []*Cell
}

func New(data []byte, refs ...*Cell) (*Cell, error) {
	if len(data) > MaxDataSize {
		return nil, ErrDataTooLarge
	}
	if len(refs) > MaxRefs {
		return nil, ErrTooManyRefs
	}
	c := &Cell{Data: make([]byte, len(data)), Refs: make([]*Cell, 0, len(refs))}
	copy(c.Data, data)
	for _, r := range refs {
		if r == nil {
			return nil, ErrNilCell
		}
		c.Refs = append(c.Refs, r)
	}
	return c, nil
}

func (c *Cell) Validate() error {
	if c == nil {
		return ErrNilCell
	}
	if len(c.Data) > MaxDataSize {
		return ErrDataTooLarge
	}
	if len(c.Refs) > MaxRefs {
		return ErrTooManyRefs
	}
	for _, r := range c.Refs {
		if err := r.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (c *Cell) Hash() [32]byte {
	h := sha3.New256()
	writeU32(h, uint32(len(c.Data)))
	h.Write(c.Data)
	writeU32(h, uint32(len(c.Refs)))
	for _, r := range c.Refs {
		rh := r.Hash()
		h.Write(rh[:])
	}
	var out [32]byte
	copy(out[:], h.Sum(nil))
	return out
}

func (c *Cell) collect(order *[]*Cell, index map[[32]byte]uint32) uint32 {
	h := c.Hash()
	if idx, ok := index[h]; ok {
		return idx
	}
	idx := uint32(len(*order))
	*order = append(*order, c)
	index[h] = idx
	for _, r := range c.Refs {
		r.collect(order, index)
	}
	return idx
}

func (c *Cell) Encode() ([]byte, error) {
	if err := c.Validate(); err != nil {
		return nil, err
	}
	var order []*Cell
	index := make(map[[32]byte]uint32)
	c.collect(&order, index)

	buf := make([]byte, 0, 4096)
	buf = append(buf, bocMagic[:]...)
	buf = binary.BigEndian.AppendUint32(buf, uint32(len(order)))
	for _, cc := range order {
		buf = binary.BigEndian.AppendUint32(buf, uint32(len(cc.Data)))
		buf = append(buf, cc.Data...)
		buf = append(buf, byte(len(cc.Refs)))
		for _, r := range cc.Refs {
			buf = binary.BigEndian.AppendUint32(buf, index[r.Hash()])
		}
	}
	return buf, nil
}

func Decode(data []byte) (*Cell, error) {
	if len(data) < 8 {
		return nil, ErrTruncated
	}
	if string(data[:4]) != string(bocMagic[:]) {
		return nil, ErrBadMagic
	}
	count := binary.BigEndian.Uint32(data[4:8])
	if count == 0 || count > uint32(len(data)) {
		return nil, ErrTruncated
	}
	pos := 8
	cells := make([]*Cell, 0, count)
	refLists := make([][]uint32, 0, count)

	for i := uint32(0); i < count; i++ {
		if pos+4 > len(data) {
			return nil, ErrTruncated
		}
		dataLen := binary.BigEndian.Uint32(data[pos:])
		pos += 4
		if pos+int(dataLen)+1 > len(data) {
			return nil, ErrTruncated
		}
		cData := make([]byte, dataLen)
		copy(cData, data[pos:pos+int(dataLen)])
		pos += int(dataLen)
		refCount := int(data[pos])
		pos++
		if refCount > MaxRefs {
			return nil, ErrTooManyRefs
		}
		refs := make([]uint32, 0, refCount)
		for j := 0; j < refCount; j++ {
			if pos+4 > len(data) {
				return nil, ErrTruncated
			}
			refs = append(refs, binary.BigEndian.Uint32(data[pos:]))
			pos += 4
		}
		c := &Cell{Data: cData}
		cells = append(cells, c)
		refLists = append(refLists, refs)
	}

	for i := range cells {
		for _, idx := range refLists[i] {
			if idx >= uint32(len(cells)) {
				return nil, ErrIndexOutOfBounds
			}
			cells[i].Refs = append(cells[i].Refs, cells[idx])
		}
	}
	if count == 0 {
		return nil, ErrTruncated
	}
	return cells[0], nil
}

func writeU32(h interface{ Write([]byte) (int, error) }, v uint32) {
	var b [4]byte
	binary.BigEndian.PutUint32(b[:], v)
	h.Write(b[:])
}

func MerkleRoot(hashes [][32]byte) [32]byte {
	h := sha3.New256()
	writeU32(h, uint32(len(hashes)))
	for _, x := range hashes {
		h.Write(x[:])
	}
	var out [32]byte
	copy(out[:], h.Sum(nil))
	return out
}

func String(c *Cell) string {
	if c == nil {
		return "<nil>"
	}
	h := c.Hash()
	return fmt.Sprintf("cell(%x, refs=%d)", h[:8], len(c.Refs))
}
