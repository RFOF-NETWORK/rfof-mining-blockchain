package api

import (
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/accounts"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/cell"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/chain"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/pows"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/storage"
)

const sessionHeader = "X-RFOF-Session"

var ErrNoRegistrar = errors.New("api: no staked validator available as registrar")

type rateLimiter struct {
	mu       sync.Mutex
	attempts map[string][]time.Time
	limit    int
	window   time.Duration
}

func newRateLimiter(limit int, window time.Duration) *rateLimiter {
	return &rateLimiter{
		attempts: make(map[string][]time.Time),
		limit:    limit,
		window:   window,
	}
}

func (l *rateLimiter) allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	cutoff := now.Add(-l.window)
	recent := l.attempts[key][:0]
	for _, t := range l.attempts[key] {
		if t.After(cutoff) {
			recent = append(recent, t)
		}
	}
	if len(recent) >= l.limit {
		l.attempts[key] = recent
		return false
	}
	l.attempts[key] = append(recent, now)
	return true
}

var errRateLimited = errors.New("too many attempts, try again later")

func (s *Server) allowAuth(r *http.Request, username string) bool {
	return s.authLimit.allow(r.RemoteAddr + "|" + username)
}

type Server struct {
	Chain     *chain.Blockchain
	Mux       *http.ServeMux
	sessions  *accounts.SessionStore
	authLimit *rateLimiter

	sessionsMu sync.Mutex
}

func NewServer(bc *chain.Blockchain, staticDir string) *Server {
	s := &Server{
		Chain:     bc,
		Mux:       http.NewServeMux(),
		sessions:  accounts.NewSessionStore(24 * time.Hour),
		authLimit: newRateLimiter(10, time.Minute),
	}
	s.Mux.HandleFunc("POST /api/account/register", s.handleAccountRegister)
	s.Mux.HandleFunc("POST /api/account/login", s.handleAccountLogin)
	s.Mux.HandleFunc("GET /api/account/me", s.handleAccountMe)
	s.Mux.HandleFunc("POST /api/account/logout", s.handleAccountLogout)
	s.Mux.HandleFunc("POST /api/account/oauth", s.handleAccountOAuth)
	s.Mux.HandleFunc("GET /api/chaininfo", s.handleChainInfo)
	s.Mux.HandleFunc("GET /api/blocks", s.handleBlocks)
	s.Mux.HandleFunc("GET /api/balance/", s.handleBalance)
	s.Mux.HandleFunc("POST /api/mine", s.handleMine)
	s.Mux.HandleFunc("POST /api/stake", s.handleStake)
	s.Mux.HandleFunc("POST /api/transfer", s.handleTransfer)
	s.Mux.HandleFunc("GET /api/history/", s.handleHistory)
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

type credentials struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Server) registrar() (string, error) {
	for _, v := range s.Chain.Validators {
		if s.Chain.State.Stakes[v.ID] > 0 && v.HashRate > 0 {
			return v.ID, nil
		}
	}
	return "", ErrNoRegistrar
}

func (s *Server) handleAccountRegister(w http.ResponseWriter, r *http.Request) {
	var req credentials
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if !s.allowAuth(r, req.Username) {
		writeErr(w, http.StatusTooManyRequests, errRateLimited)
		return
	}
	rec, err := accounts.NewRecord(req.Username, req.Password)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if _, exists := s.Chain.State.Accounts[rec.Username]; exists {
		writeErr(w, http.StatusConflict, chain.ErrDuplicateUser)
		return
	}
	data, err := rec.CellData()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	proposer, err := s.registrar()
	if err != nil {
		writeErr(w, http.StatusServiceUnavailable, err)
		return
	}
	op := chain.Op{Kind: chain.OpRegister, Owner: rec.Username, Data: data}
	block, err := s.Chain.ProduceBlock(proposer, []chain.Op{op})
	if err != nil {
		writeErr(w, http.StatusConflict, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"username": rec.Username,
		"height":   block.Height,
		"anchor":   "on-chain cell (BOC)",
	})
}

func (s *Server) handleAccountLogin(w http.ResponseWriter, r *http.Request) {
	var req credentials
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if !s.allowAuth(r, req.Username) {
		writeErr(w, http.StatusTooManyRequests, errRateLimited)
		return
	}
	rec, ok := s.Chain.State.Accounts[req.Username]
	if !ok {
		writeErr(w, http.StatusUnauthorized, chain.ErrUnknownUser)
		return
	}
	if err := rec.Verify(req.Password); err != nil {
		writeErr(w, http.StatusUnauthorized, errors.New("invalid credentials"))
		return
	}
	s.sessionsMu.Lock()
	session, err := s.sessions.Create(rec.Username)
	s.sessionsMu.Unlock()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":     session.Token,
		"username":  session.Username,
		"expiresAt": session.ExpiresAt.Unix(),
		"storage":   "own blockchain (on-chain record) + node session",
	})
}

func (s *Server) sessionUser(r *http.Request) (string, bool) {
	token := r.Header.Get(sessionHeader)
	if token == "" {
		return "", false
	}
	s.sessionsMu.Lock()
	defer s.sessionsMu.Unlock()
	session, ok := s.sessions.Lookup(token)
	if !ok {
		return "", false
	}
	return session.Username, true
}

func (s *Server) handleAccountMe(w http.ResponseWriter, r *http.Request) {
	username, ok := s.sessionUser(r)
	if !ok {
		writeErr(w, http.StatusUnauthorized, errors.New("api: missing or expired session token"))
		return
	}
	registered := false
	if _, exists := s.Chain.State.Accounts[username]; exists {
		registered = true
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"username": username,
		"onChain":  registered,
	})
}

func (s *Server) handleAccountLogout(w http.ResponseWriter, r *http.Request) {
	token := r.Header.Get(sessionHeader)
	s.sessionsMu.Lock()
	s.sessions.Revoke(token)
	s.sessionsMu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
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

type transferRequest struct {
	From   string `json:"from"`
	To     string `json:"to"`
	Amount uint64 `json:"amount"`
}

func (s *Server) handleTransfer(w http.ResponseWriter, r *http.Request) {
	var req transferRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if user, ok := s.sessionUser(r); ok {
		req.From = user
	}
	if req.Amount == 0 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("amount must be positive"))
		return
	}
	if !accounts.ValidUsername(req.From) {
		writeErr(w, http.StatusBadRequest, accounts.ErrBadUsername)
		return
	}
	if !accounts.ValidUsername(req.To) {
		writeErr(w, http.StatusBadRequest, accounts.ErrBadUsername)
		return
	}
	if !s.allowAuth(r, req.From) {
		writeErr(w, http.StatusTooManyRequests, errRateLimited)
		return
	}
	op := chain.Op{Kind: chain.OpTransfer, Owner: req.From, To: req.To, Amount: req.Amount}
	block, err := s.Chain.ProduceBlock(req.From, []chain.Op{op})
	if err != nil {
		status := http.StatusConflict
		if err == chain.ErrInsufficientBalance {
			status = http.StatusBadRequest
		}
		writeErr(w, status, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"from":     req.From,
		"to":       req.To,
		"amount":   req.Amount,
		"height":   block.Height,
		"hash":     hex.EncodeToString(block.Hash[:]),
	})
}

func (s *Server) handleHistory(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/api/history/")
	if id == "" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("missing account id"))
		return
	}
	events := make([]map[string]any, 0)
	for _, b := range s.Chain.Blocks {
		for _, op := range b.Ops {
			if op.Kind != chain.OpTransfer {
				continue
			}
			if op.Owner != id && op.To != id {
				continue
			}
			direction := "out"
			counterparty := op.To
			if op.To == id {
				direction = "in"
				counterparty = op.Owner
			}
			events = append(events, map[string]any{
				"height":       b.Height,
				"direction":    direction,
				"counterparty": counterparty,
				"amount":       op.Amount,
				"blockHash":    hex.EncodeToString(b.Hash[:]),
				"timestamp":    b.Timestamp,
			})
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"account": id,
		"count":   len(events),
		"events":  events,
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
	if !accounts.ValidUsername(req.Owner) {
		writeErr(w, http.StatusBadRequest, accounts.ErrBadUsername)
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
	if !accounts.ValidUsername(req.Owner) {
		writeErr(w, http.StatusBadRequest, accounts.ErrBadUsername)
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
