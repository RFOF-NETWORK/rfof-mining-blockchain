package api

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/chain"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/pows"
)

func newAuthServer(t *testing.T) *Server {
	t.Helper()
	bc := chain.Genesis()
	bc.Validators = append(bc.Validators, pows.Validator{ID: "registrar", Stake: 5000, Storage: 5000, HashRate: 500_000})
	bc.SetStake("registrar", 5000)
	return NewServer(bc, "")
}

func postAuth(t *testing.T, s *Server, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest("POST", path, bytes.NewBufferString(body))
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	s.Mux.ServeHTTP(rec, req)
	return rec
}

func TestRegisterAndLoginOnChain(t *testing.T) {
	s := newAuthServer(t)

	rec := postAuth(t, s, "/api/account/register", `{"username":"alice","password":"password123"}`, nil)
	if rec.Code != 201 {
		t.Fatalf("register failed: %d %s", rec.Code, rec.Body.String())
	}

	if _, ok := s.Chain.State.Accounts["alice"]; !ok {
		t.Fatal("account record must be anchored on-chain")
	}

	rec = postAuth(t, s, "/api/account/register", `{"username":"alice","password":"password456"}`, nil)
	if rec.Code != 409 {
		t.Fatalf("duplicate registration must 409, got %d", rec.Code)
	}

	rec = postAuth(t, s, "/api/account/login", `{"username":"alice","password":"wrongpass1"}`, nil)
	if rec.Code != 401 {
		t.Fatalf("wrong password must 401, got %d", rec.Code)
	}

	rec = postAuth(t, s, "/api/account/login", `{"username":"alice","password":"password123"}`, nil)
	if rec.Code != 200 {
		t.Fatalf("login failed: %d %s", rec.Code, rec.Body.String())
	}
	var login map[string]any
	json.Unmarshal(rec.Body.Bytes(), &login)
	token, _ := login["token"].(string)
	if token == "" {
		t.Fatal("login must return a session token")
	}

	headers := map[string]string{"X-RFOF-Session": token}
	rec = postAuth(t, s, "/api/account/logout", `{}`, headers)
	if rec.Code != 200 {
		t.Fatalf("logout failed: %d", rec.Code)
	}

	req := httptest.NewRequest("GET", "/api/account/me", nil)
	req.Header.Set("X-RFOF-Session", token)
	rec = httptest.NewRecorder()
	s.Mux.ServeHTTP(rec, req)
	if rec.Code != 401 {
		t.Fatalf("revoked token must 401, got %d", rec.Code)
	}
}

func TestLoginUnknownUser(t *testing.T) {
	s := newAuthServer(t)
	rec := postAuth(t, s, "/api/account/login", `{"username":"ghost","password":"password123"}`, nil)
	if rec.Code != 401 {
		t.Fatalf("unknown user must 401, got %d", rec.Code)
	}
}

func TestRegisterInvalidInput(t *testing.T) {
	s := newAuthServer(t)
	rec := postAuth(t, s, "/api/account/register", `{"username":"a","password":"password123"}`, nil)
	if rec.Code != 400 {
		t.Fatalf("short username must 400, got %d", rec.Code)
	}
	rec = postAuth(t, s, "/api/account/register", `{"username":"bob","password":"short"}`, nil)
	if rec.Code != 400 {
		t.Fatalf("short password must 400, got %d", rec.Code)
	}
}

func TestRegisterAnchorsCellInBlock(t *testing.T) {
	s := newAuthServer(t)
	rec := postAuth(t, s, "/api/account/register", `{"username":"carol","password":"password123"}`, nil)
	if rec.Code != 201 {
		t.Fatalf("register failed: %d %s", rec.Code, rec.Body.String())
	}
	block := s.Chain.Blocks[1]
	if len(block.Ops) != 1 || block.Ops[0].Kind != chain.OpRegister {
		t.Fatalf("registration must be a block op, got %+v", block.Ops)
	}
	rec = postAuth(t, s, "/api/account/login", `{"username":"carol","password":"password123"}`, nil)
	if rec.Code != 200 {
		t.Fatalf("login from on-chain record must work: %d %s", rec.Code, rec.Body.String())
	}
}

func TestRateLimitBlocksBruteForce(t *testing.T) {
	s := newAuthServer(t)
	var last *httptest.ResponseRecorder
	for i := 0; i < 12; i++ {
		last = postAuth(t, s, "/api/account/login", `{"username":"ratelimit","password":"wrongpass1"}`, nil)
	}
	if last.Code != 429 {
		t.Fatalf("after repeated attempts expect 429, got %d", last.Code)
	}
}

func TestStoreRejectsInvalidOwner(t *testing.T) {
	s := newAuthServer(t)
	rec := postAuth(t, s, "/api/storage/store", `{"owner":"<img src=x onerror=alert(1)>","data":"aGk=","blocks":10}`, nil)
	if rec.Code != 400 {
		t.Fatalf("invalid owner must 400, got %d %s", rec.Code, rec.Body.String())
	}
}
