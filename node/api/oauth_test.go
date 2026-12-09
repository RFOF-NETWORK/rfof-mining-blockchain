package api

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func signTelegramUser(botToken string, user map[string]string) string {
	pairs := make([]string, 0, len(user))
	for k, v := range user {
		if k == "hash" {
			continue
		}
		pairs = append(pairs, k+"="+v)
	}
	sortStrings(pairs)
	secret := sha256.Sum256([]byte(botToken))
	mac := hmac.New(sha256.New, secret[:])
	mac.Write([]byte(strings.Join(pairs, "\n")))
	return hex.EncodeToString(mac.Sum(nil))
}

func sortStrings(pairs []string) {
	for i := 0; i < len(pairs); i++ {
		for j := i + 1; j < len(pairs); j++ {
			if pairs[j] < pairs[i] {
				pairs[i], pairs[j] = pairs[j], pairs[i]
			}
		}
	}
}

func telegramBody(user map[string]string) string {
	inner := map[string]any{}
	for k, v := range user {
		inner[k] = v
	}
	b, _ := json.Marshal(map[string]any{"provider": "telegram", "user": inner})
	return string(b)
}

func TestTelegramOAuthValid(t *testing.T) {
	s := newAuthServer(t)
	t.Setenv("TELEGRAM_BOT_TOKEN", "9213316422:test-secret")
	user := map[string]string{
		"id":         "912345678",
		"first_name": "Test",
		"username":   "test_user",
		"auth_date":  fmt.Sprint(time.Now().Unix()),
	}
	user["hash"] = signTelegramUser("9213316422:test-secret", user)
	rec := postAuth(t, s, "/api/account/oauth", telegramBody(user), nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d %s", rec.Code, rec.Body.String())
	}
	var body struct {
		Token    string `json:"token"`
		Username string `json:"username"`
		Provider string `json:"provider"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Token == "" || body.Username != "tg_test_user" || body.Provider != "telegram" {
		t.Fatalf("unexpected oauth session response: %+v", body)
	}
}

func TestTelegramOAuthTamperedHash(t *testing.T) {
	s := newAuthServer(t)
	t.Setenv("TELEGRAM_BOT_TOKEN", "9213316422:test-secret")
	user := map[string]string{
		"id":        "912345678",
		"auth_date": fmt.Sprint(time.Now().Unix()),
		"hash":      "0000000000000000000000000000000000000000000000000000000000000000",
	}
	rec := postAuth(t, s, "/api/account/oauth", telegramBody(user), nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestTelegramOAuthExpired(t *testing.T) {
	s := newAuthServer(t)
	t.Setenv("TELEGRAM_BOT_TOKEN", "9213316422:test-secret")
	user := map[string]string{
		"id":        "912345678",
		"auth_date": fmt.Sprint(time.Now().Add(-48 * time.Hour).Unix()),
	}
	user["hash"] = signTelegramUser("9213316422:test-secret", user)
	rec := postAuth(t, s, "/api/account/oauth", telegramBody(user), nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestTelegramOAuthNotConfigured(t *testing.T) {
	s := newAuthServer(t)
	user := map[string]string{"id": "1", "hash": "x", "auth_date": "1"}
	rec := postAuth(t, s, "/api/account/oauth", telegramBody(user), nil)
	if rec.Code != http.StatusNotImplemented {
		t.Fatalf("expected 501, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestGitHubOAuthExchange(t *testing.T) {
	s := newAuthServer(t)
	t.Setenv("GITHUB_CLIENT_ID", "test-client")
	t.Setenv("GITHUB_CLIENT_SECRET", "test-secret")
	previousTokenURL, previousUserURL := githubTokenURL, githubUserURL
	defer func() { githubTokenURL, githubUserURL = previousTokenURL, previousUserURL }()

	tokenSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			t.Fatal(err)
		}
		if r.Form.Get("client_id") != "test-client" || r.Form.Get("client_secret") != "test-secret" || r.Form.Get("code") != "abc" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"access_token":"tok"}`))
	}))
	defer tokenSrv.Close()
	userSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer tok" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"login":"octo-cat","id":583231}`))
	}))
	defer userSrv.Close()
	githubTokenURL, githubUserURL = tokenSrv.URL, userSrv.URL

	rec := postAuth(t, s, "/api/account/oauth", `{"provider":"github","code":"abc"}`, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d %s", rec.Code, rec.Body.String())
	}
	var body struct {
		Token    string `json:"token"`
		Username string `json:"username"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Token == "" || body.Username != "gh_octo-cat" {
		t.Fatalf("unexpected github session response: %+v", body)
	}
}

func TestGitHubOAuthNotConfigured(t *testing.T) {
	s := newAuthServer(t)
	rec := postAuth(t, s, "/api/account/oauth", `{"provider":"github","code":"abc"}`, nil)
	if rec.Code != http.StatusNotImplemented {
		t.Fatalf("expected 501, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestOAuthUnknownProvider(t *testing.T) {
	s := newAuthServer(t)
	rec := postAuth(t, s, "/api/account/oauth", `{"provider":"google"}`, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d %s", rec.Code, rec.Body.String())
	}
}
