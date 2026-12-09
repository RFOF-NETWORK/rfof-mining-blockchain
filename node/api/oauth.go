package api

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/accounts"
)

var (
	githubTokenURL = "https://github.com/login/oauth/access_token"
	githubUserURL  = "https://api.github.com/user"
)

const telegramAuthMaxAge = 24 * time.Hour

type oauthRequest struct {
	Provider string         `json:"provider"`
	Code     string         `json:"code"`
	User     map[string]any `json:"user"`
}

func normalizeUser(raw map[string]any) map[string]string {
	user := make(map[string]string, len(raw))
	for k, v := range raw {
		user[k] = fmt.Sprint(v)
	}
	return user
}

func oauthUsername(prefix, raw string) string {
	var b strings.Builder
	b.WriteString(prefix)
	b.WriteString("_")
	for _, r := range raw {
		switch {
		case r >= 'A' && r <= 'Z', r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '_', r == '-':
			b.WriteRune(r)
		default:
			b.WriteRune('_')
		}
	}
	name := b.String()
	if len(name) > 32 {
		name = name[:32]
	}
	if !accounts.ValidUsername(name) {
		return prefix + "_" + strconv.FormatInt(time.Now().UnixNano(), 36)
	}
	return name
}

func (s *Server) finishOAuth(w http.ResponseWriter, r *http.Request, provider, username string) {
	if !s.allowAuth(r, username) {
		writeErr(w, http.StatusTooManyRequests, errRateLimited)
		return
	}
	s.sessionsMu.Lock()
	session, err := s.sessions.Create(username)
	s.sessionsMu.Unlock()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":     session.Token,
		"username":  session.Username,
		"provider":  provider,
		"expiresAt": session.ExpiresAt.Unix(),
	})
}

func verifyTelegramUser(botToken string, user map[string]string) error {
	if botToken == "" {
		return errors.New("telegram login is not configured: set TELEGRAM_BOT_TOKEN on the node")
	}
	hash := user["hash"]
	if hash == "" {
		return errors.New("telegram callback is missing the hash field")
	}
	pairs := make([]string, 0, len(user))
	for k, v := range user {
		if k == "hash" {
			continue
		}
		pairs = append(pairs, k+"="+v)
	}
	sort.Strings(pairs)
	checkString := strings.Join(pairs, "\n")
	secret := sha256.Sum256([]byte(botToken))
	mac := hmac.New(sha256.New, secret[:])
	mac.Write([]byte(checkString))
	expected := mac.Sum(nil)
	got, err := hex.DecodeString(hash)
	if err != nil || subtle.ConstantTimeCompare(expected, got) != 1 {
		return errors.New("telegram callback hash is invalid")
	}
	authDate, err := strconv.ParseInt(user["auth_date"], 10, 64)
	if err != nil {
		return errors.New("telegram callback is missing a valid auth_date")
	}
	if time.Since(time.Unix(authDate, 0)) > telegramAuthMaxAge {
		return errors.New("telegram callback is expired")
	}
	return nil
}

func (s *Server) handleTelegramOAuth(w http.ResponseWriter, r *http.Request, req oauthRequest) {
	botToken := os.Getenv("TELEGRAM_BOT_TOKEN")
	if botToken == "" {
		writeErr(w, http.StatusNotImplemented, errors.New("telegram login is not configured: set TELEGRAM_BOT_TOKEN on the node"))
		return
	}
	user := normalizeUser(req.User)
	if err := verifyTelegramUser(botToken, user); err != nil {
		writeErr(w, http.StatusUnauthorized, err)
		return
	}
	id := user["id"]
	if id == "" {
		writeErr(w, http.StatusBadRequest, errors.New("telegram callback is missing the id field"))
		return
	}
	username := user["username"]
	if username == "" {
		username = "tg" + id
	}
	s.finishOAuth(w, r, "telegram", oauthUsername("tg", username))
}

func exchangeGitHubCode(clientID, clientSecret, code string) (string, error) {
	form := url.Values{}
	form.Set("client_id", clientID)
	form.Set("client_secret", clientSecret)
	form.Set("code", code)
	tokenReq, err := http.NewRequest(http.MethodPost, githubTokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	tokenReq.Header.Set("Accept", "application/json")
	tokenReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	client := &http.Client{Timeout: 10 * time.Second}
	tokenRes, err := client.Do(tokenReq)
	if err != nil {
		return "", fmt.Errorf("github token exchange failed: %w", err)
	}
	defer tokenRes.Body.Close()
	var tokenBody struct {
		AccessToken      string `json:"access_token"`
		Error            string `json:"error"`
		ErrorDescription string `json:"error_description"`
	}
	if err := json.NewDecoder(tokenRes.Body).Decode(&tokenBody); err != nil {
		return "", fmt.Errorf("github token exchange failed: %w", err)
	}
	if tokenBody.AccessToken == "" {
		if tokenBody.Error != "" {
			return "", fmt.Errorf("github token exchange failed: %s", tokenBody.ErrorDescription)
		}
		return "", errors.New("github token exchange failed: no access token")
	}
	userReq, err := http.NewRequest(http.MethodGet, githubUserURL, nil)
	if err != nil {
		return "", err
	}
	userReq.Header.Set("Authorization", "Bearer "+tokenBody.AccessToken)
	userRes, err := client.Do(userReq)
	if err != nil {
		return "", fmt.Errorf("github user lookup failed: %w", err)
	}
	defer userRes.Body.Close()
	if userRes.StatusCode != http.StatusOK {
		return "", fmt.Errorf("github user lookup failed: %s", userRes.Status)
	}
	var userBody struct {
		Login string `json:"login"`
		ID    int64  `json:"id"`
	}
	if err := json.NewDecoder(userRes.Body).Decode(&userBody); err != nil {
		return "", fmt.Errorf("github user lookup failed: %w", err)
	}
	if userBody.Login == "" && userBody.ID == 0 {
		return "", errors.New("github user lookup returned an empty profile")
	}
	return userBody.Login, nil
}

func (s *Server) handleGitHubOAuth(w http.ResponseWriter, r *http.Request, req oauthRequest) {
	clientID := os.Getenv("GITHUB_CLIENT_ID")
	clientSecret := os.Getenv("GITHUB_CLIENT_SECRET")
	if clientID == "" || clientSecret == "" {
		writeErr(w, http.StatusNotImplemented, errors.New("github login is not configured: set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET on the node"))
		return
	}
	if req.Code == "" {
		writeErr(w, http.StatusBadRequest, errors.New("github login requires an authorization code"))
		return
	}
	login, err := exchangeGitHubCode(clientID, clientSecret, req.Code)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, err)
		return
	}
	s.finishOAuth(w, r, "github", oauthUsername("gh", login))
}

func (s *Server) handleAccountOAuth(w http.ResponseWriter, r *http.Request) {
	var req oauthRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	switch req.Provider {
	case "github":
		s.handleGitHubOAuth(w, r, req)
	case "telegram":
		s.handleTelegramOAuth(w, r, req)
	case "":
		writeErr(w, http.StatusBadRequest, errors.New("provider is required"))
	default:
		writeErr(w, http.StatusBadRequest, fmt.Errorf("provider %q uses a serverless flow and needs no node exchange", req.Provider))
	}
}
