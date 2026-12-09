package api

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/chain"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/pows"
)

func TestApiSmokeFlow(t *testing.T) {
	bc := chain.Genesis()
	bc.Validators = append(bc.Validators, pows.Validator{ID: "alice", Stake: 5000, Storage: 5000, HashRate: 500_000})
	bc.SetStake("alice", 5000)
	srv := NewServer(bc, "")
	rec := httptest.NewRecorder()
	srv.Mux.ServeHTTP(rec, httptest.NewRequest("POST", "/api/stake", bytes.NewBufferString(`{"account":"bob","amount":9000}`)))
	if rec.Code != 200 {
		t.Fatalf("stake failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = httptest.NewRecorder()
	srv.Mux.ServeHTTP(rec, httptest.NewRequest("POST", "/api/storage/store", bytes.NewBufferString(`{"owner":"alice","data":"SGFsbG8gUmZvZg==","blocks":100}`)))
	if rec.Code != 200 {
		t.Fatalf("store failed: %d %s", rec.Code, rec.Body.String())
	}
	var storeResp map[string]any
	json.Unmarshal(rec.Body.Bytes(), &storeResp)
	if storeResp["address"] == nil {
		t.Fatalf("no address returned: %v", storeResp)
	}
	rec = httptest.NewRecorder()
	srv.Mux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/chaininfo", nil))
	var info map[string]any
	json.Unmarshal(rec.Body.Bytes(), &info)
	if info["height"].(float64) != 1 {
		t.Fatalf("expected height 1, got %v", info["height"])
	}
	if info["cells"].(float64) != 1 {
		t.Fatalf("expected 1 cell, got %v", info["cells"])
	}
	rec = httptest.NewRecorder()
	srv.Mux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/balance/alice", nil))
	var bal map[string]any
	json.Unmarshal(rec.Body.Bytes(), &bal)
	if bal["balance"].(float64) != 30 {
		t.Fatalf("expected alice balance 30, got %v", bal)
	}
}

func TestTransferAndHistoryFlow(t *testing.T) {
	bc := chain.Genesis()
	bc.Validators = append(bc.Validators, pows.Validator{ID: "alice", Stake: 5000, Storage: 5000, HashRate: 500_000})
	bc.SetStake("alice", 5000)
	srv := NewServer(bc, "")

	post := func(path, body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		srv.Mux.ServeHTTP(rec, httptest.NewRequest("POST", path, bytes.NewBufferString(body)))
		return rec
	}

	if rec := post("/api/mine", `{"proposer":"alice"}`); rec.Code != 200 {
		t.Fatalf("mine failed: %d %s", rec.Code, rec.Body.String())
	}
	rec := post("/api/transfer", `{"from":"alice","to":"bob","amount":10}`)
	if rec.Code != 200 {
		t.Fatalf("transfer failed: %d %s", rec.Code, rec.Body.String())
	}
	var tx map[string]any
	json.Unmarshal(rec.Body.Bytes(), &tx)
	if tx["height"].(float64) != 2 {
		t.Fatalf("transfer must anchor at height 2, got %v", tx)
	}

	rec = httptest.NewRecorder()
	srv.Mux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/history/bob", nil))
	var hist map[string]any
	json.Unmarshal(rec.Body.Bytes(), &hist)
	if hist["count"].(float64) != 1 {
		t.Fatalf("bob must have exactly one transfer event, got %v", hist)
	}
	events := hist["events"].([]any)
	first := events[0].(map[string]any)
	if first["direction"] != "in" || first["counterparty"] != "alice" || first["amount"].(float64) != 10 {
		t.Fatalf("unexpected history event: %v", first)
	}

	if rec := post("/api/transfer", `{"from":"alice","to":"bob","amount":999999}`); rec.Code != 400 {
		t.Fatalf("overdraft transfer must fail with 400, got %d %s", rec.Code, rec.Body.String())
	}
	if rec := post("/api/transfer", `{"from":"alice","to":"bad name!","amount":1}`); rec.Code != 400 {
		t.Fatalf("invalid recipient must fail with 400, got %d", rec.Code)
	}
}
