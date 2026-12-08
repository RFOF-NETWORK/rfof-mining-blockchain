package accounts

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

const (
	Iterations        = 210_000
	KeyLength         = 32
	SaltLength        = 16
	MinPasswordLength = 8
	MaxDataSize       = 1023
)

var (
	ErrBadUsername    = errors.New("accounts: username must be 2-32 chars (A-Z, a-z, 0-9, _ -)")
	ErrBadPassword    = errors.New("accounts: password must be at least 8 chars")
	ErrUnknownAccount = errors.New("accounts: unknown account")
)

type Record struct {
	Username  string `json:"username"`
	Salt      string `json:"salt"`
	Hash      string `json:"hash"`
	CreatedAt int64  `json:"createdAt"`
}

func ValidUsername(username string) bool {
	if len(username) < 2 || len(username) > 32 {
		return false
	}
	for _, r := range username {
		switch {
		case r >= 'A' && r <= 'Z':
		case r >= 'a' && r <= 'z':
		case r >= '0' && r <= '9':
		case r == '_' || r == '-':
		default:
			return false
		}
	}
	return true
}

func HashPassword(password string, salt []byte) ([]byte, error) {
	return pbkdf2.Key(sha256.New, password, salt, Iterations, KeyLength)
}

func NewRecord(username, password string) (*Record, error) {
	if !ValidUsername(username) {
		return nil, ErrBadUsername
	}
	if len(password) < MinPasswordLength {
		return nil, ErrBadPassword
	}
	salt := make([]byte, SaltLength)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	hash, err := HashPassword(password, salt)
	if err != nil {
		return nil, err
	}
	return &Record{
		Username:  username,
		Salt:      hex.EncodeToString(salt),
		Hash:      hex.EncodeToString(hash),
		CreatedAt: time.Now().Unix(),
	}, nil
}

func (r *Record) Verify(password string) error {
	salt, err := hex.DecodeString(r.Salt)
	if err != nil {
		return err
	}
	expected, err := hex.DecodeString(r.Hash)
	if err != nil {
		return err
	}
	hash, err := HashPassword(password, salt)
	if err != nil {
		return err
	}
	if !bytesEqual(hash, expected) {
		return ErrBadPassword
	}
	return nil
}

func (r *Record) CellData() ([]byte, error) {
	data, err := json.Marshal(r)
	if err != nil {
		return nil, err
	}
	if len(data) > MaxDataSize {
		return nil, fmt.Errorf("accounts: record too large for a cell (%d bytes)", len(data))
	}
	return data, nil
}

func ParseRecord(data []byte) (*Record, error) {
	var r Record
	if err := json.Unmarshal(data, &r); err != nil {
		return nil, err
	}
	if !ValidUsername(r.Username) {
		return nil, ErrBadUsername
	}
	return &r, nil
}

func bytesEqual(a, b []byte) bool {
	if len(a) != len(b) {
		return false
	}
	var diff byte
	for i := range a {
		diff |= a[i] ^ b[i]
	}
	return diff == 0
}

type Session struct {
	Token     string
	Username  string
	ExpiresAt time.Time
}

type SessionStore struct {
	tokens map[string]*Session
	maxAge time.Duration
}

func NewSessionStore(maxAge time.Duration) *SessionStore {
	return &SessionStore{tokens: make(map[string]*Session), maxAge: maxAge}
}

func (s *SessionStore) Create(username string) (*Session, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return nil, err
	}
	session := &Session{
		Token:     hex.EncodeToString(raw),
		Username:  username,
		ExpiresAt: time.Now().Add(s.maxAge),
	}
	s.tokens[session.Token] = session
	return session, nil
}

func (s *SessionStore) Lookup(token string) (*Session, bool) {
	session, ok := s.tokens[token]
	if !ok {
		return nil, false
	}
	if time.Now().After(session.ExpiresAt) {
		delete(s.tokens, token)
		return nil, false
	}
	return session, true
}

func (s *SessionStore) Revoke(token string) {
	delete(s.tokens, token)
}
