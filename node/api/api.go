package api

import (
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/cell"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/chain"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/pows"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/storage"
)

type Server struct {
	Chain *chain.Blockchain
	Mux   *http.ServeMux
}

func NewServer(bc *chain.Blockchain, staticDir string) *Server {
	s := &Server{Chain: bc, Mux: http.NewServeMux()}
	s.Mux.HandleFunc("GET /api/chaininfo", s.handleChainInfo)
	s.Mux.HandleFunc("GET /api/blocks", s.handleBlocks)
	s.Mux.HandleFunc("GET /api/balance/", s.handleBalance)
	s.Mux.HandleFunc("POST /api/mine", s.handleMine)
	s.Mux.HandleFunc("POST /api/stake", s.handleStake)
	s.Mux.HandleFunc("POST /api/storage/store", s.handleStore)
	s.Mux.HandleFunc("POST /api/storage/rent", s.handleRent)
	s.Mux.HandleFunc("POST /api/storage/prove", s.handleProve)
	s.Mux.HandleFunc("GET /api/storage/list", s.handleStorageList)
	if staticDir != "" {
		s.Mux.Handle("GET /", http.FileServer(http.Dir(staticDir)))
	}
	return s
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, status int, err error) {
	writeJSON(w, status, map[string]string{"error": err.Error()})
}

func (s *Server) handleChainInfo(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"height":        s.Chain.State.Height,
		"difficulty":    s.Chain.State.Difficulty,
		"ecosystemFund": s.Chain.State.EcosystemFund,
		"burned":        s.Chain.State.Burned,
		"cells":         s.Chain.State.Storage.Count(),
		"validators":    len(s.Chain.Validators),
	})
}

func (s *Server) handleBlocks(w http.ResponseWriter, r *http.Request) {
	blocks := make([]map[string]any, 0, len(s.Chain.Blocks))
	for _, b := range s.Chain.Blocks {
		blocks = append(blocks, map[string]any{
			"height":     b.Height,
			"hash":       hex.EncodeToString(b.Hash[:]),
			"proposer":   b.Proposer,
			"cellRoot":   hex.EncodeToString(b.CellRoot[:]),
			"difficulty": b.Difficulty,
			"score":      b.Score,
			"ops":        len(b.Ops),
		})
	}
	writeJSON(w, http.StatusOK, blocks)
}

func (s *Server) handleBalance(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/api/balance/")
	if id == "" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("missing account id"))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"account": id,
		"balance": s.Chain.Balance(id),
		"stake":   s.Chain.State.Stakes[id],
	})
}

type mineRequest struct {
	Proposer string     `json:"proposer"`
	Ops      []chain.Op `json:"ops"`
}

func (s *Server) handleMine(w http.ResponseWriter, r *http.Request) {
	var req mineRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	block, err := s.Chain.ProduceBlock(req.Proposer, req.Ops)
	if err != nil {
		writeErr(w, http.StatusConflict, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"height":   block.Height,
		"hash":     hex.EncodeToString(block.Hash[:]),
		"proposer": block.Proposer,
		"score":    block.Score,
	})
}

type stakeRequest struct {
	Account string `json:"account"`
	Amount  uint64 `json:"amount"`
}

func (s *Server) handleStake(w http.ResponseWriter, r *http.Request) {
	var req stakeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if req.Account == "" || req.Amount == 0 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("account and amount required"))
		return
	}
	s.Chain.SetStake(req.Account, req.Amount)
	found := false
	for i := range s.Chain.Validators {
		if s.Chain.Validators[i].ID == req.Account {
			s.Chain.Validators[i].Stake = req.Amount
			found = true
		}
	}
	if !found {
		s.Chain.Validators = append(s.Chain.Validators, pows.Validator{
			ID:       req.Account,
			Stake:    req.Amount,
			HashRate: 1_000_000,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"account": req.Account,
		"stake":   s.Chain.State.Stakes[req.Account],
	})
}

type storeRequest struct {
	Owner  string `json:"owner"`
	Data   string `json:"data"`
	Blocks uint64 `json:"blocks"`
}

func (s *Server) handleStore(w http.ResponseWriter, r *http.Request) {
	var req storeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	data, err := base64.StdEncoding.DecodeString(req.Data)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if req.Blocks == 0 {
		req.Blocks = uint64(chain.RentBlocksPerUnit)
	}
	op := chain.Op{Kind: chain.OpStore, Owner: req.Owner, Data: data, Blocks: req.Blocks}
	block, err := s.Chain.ProduceBlock(req.Owner, []chain.Op{op})
	if err != nil {
		writeErr(w, http.StatusConflict, err)
		return
	}
	c, err := cell.New(data)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	addr := storage.AddressOf(c)
	rec, _ := s.Chain.State.Storage.Record(addr)
	writeJSON(w, http.StatusOK, map[string]any{
		"address": hex.EncodeToString(addr[:]),
		"height":  block.Height,
		"expiry":  rec.Expiry,
	})
}

type rentRequest struct {
	Owner   string `json:"owner"`
	Address string `json:"address"`
	Blocks  uint64 `json:"blocks"`
}

func (s *Server) handleRent(w http.ResponseWriter, r *http.Request) {
	var req rentRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	addr, err := hex.DecodeString(req.Address)
	if err != nil || len(addr) != 32 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("address must be 32-byte hex"))
		return
	}
	op := chain.Op{Kind: chain.OpRent, Owner: req.Owner, Address: addr, Blocks: req.Blocks}
	block, err := s.Chain.ProduceBlock(req.Owner, []chain.Op{op})
	if err != nil {
		writeErr(w, http.StatusConflict, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"height": block.Height})
}

type proveRequest struct {
	Address string `json:"address"`
	Seed    string `json:"seed"`
}

func (s *Server) handleProve(w http.ResponseWriter, r *http.Request) {
	var req proveRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	addrRaw, err := hex.DecodeString(req.Address)
	if err != nil || len(addrRaw) != 32 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("address must be 32-byte hex"))
		return
	}
	seedRaw, err := hex.DecodeString(req.Seed)
	if err != nil || len(seedRaw) != 32 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("seed must be 32-byte hex"))
		return
	}
	var addr, seed [32]byte
	copy(addr[:], addrRaw)
	copy(seed[:], seedRaw)
	challenge := storage.Challenge(addr, seed)
	rec, ok := s.Chain.State.Storage.Record(addr)
	if !ok {
		writeErr(w, http.StatusNotFound, storage.ErrUnknownCell)
		return
	}
	proof := storage.ProofFor(addr, challenge, rec.Cell)
	writeJSON(w, http.StatusOK, map[string]any{
		"challenge": hex.EncodeToString(challenge[:]),
		"proof":     hex.EncodeToString(proof[:]),
		"verified":  s.Chain.State.Storage.Prove(addr, seed, proof),
	})
}

func (s *Server) handleStorageList(w http.ResponseWriter, r *http.Request) {
	records := make([]map[string]any, 0)
	for addr, rec := range s.Chain.State.Storage.All() {
		records = append(records, map[string]any{
			"address":  hex.EncodeToString(addr[:]),
			"owner":    rec.Owner,
			"expiry":   rec.Expiry,
			"replicas": rec.Replicas,
			"size":     len(rec.Cell.Data),
		})
	}
	writeJSON(w, http.StatusOK, records)
}
