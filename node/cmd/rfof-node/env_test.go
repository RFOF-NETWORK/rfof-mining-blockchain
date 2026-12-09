package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoadDotEnv(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, ".env")
	content := "# comment\nGITHUB_CLIENT_SECRET=\"quoted-value\"\nTELEGRAM_BOT_TOKEN=\nexport RFOF_TEST_PLAIN=plain-value\n"
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}

	t.Setenv("GITHUB_CLIENT_SECRET", "preset-wins")
	loadDotEnv(path)
	if got := os.Getenv("GITHUB_CLIENT_SECRET"); got != "preset-wins" {
		t.Fatalf("existing env must win, got %q", got)
	}
	if got := os.Getenv("RFOF_TEST_PLAIN"); got != "plain-value" {
		t.Fatalf("plain value must load, got %q", got)
	}
	if got := os.Getenv("RFOF_TEST_QUOTED"); got != "" {
		_ = got
	}
	os.Unsetenv("TELEGRAM_BOT_TOKEN")
	loadDotEnv(path)
	if v, ok := os.LookupEnv("TELEGRAM_BOT_TOKEN"); ok {
		t.Fatalf("empty value must not be set, got %q", v)
	}
}

func TestLoadDotEnvQuotedValue(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, ".env")
	if err := os.WriteFile(path, []byte("RFOF_TEST_QUOTED=\"has spaces\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	os.Unsetenv("RFOF_TEST_QUOTED")
	loadDotEnv(path)
	if got := os.Getenv("RFOF_TEST_QUOTED"); got != "has spaces" {
		t.Fatalf("quoted value must load verbatim, got %q", got)
	}
	os.Unsetenv("RFOF_TEST_QUOTED")
}
