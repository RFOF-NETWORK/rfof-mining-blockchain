package main

import (
	"bufio"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"sort"
	"strings"

	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/api"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/chain"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/genesis"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/pows"
	"github.com/RFOF-NETWORK/rfof-mining-blockchain/node/token"
)

const usage = `rfof-node — RFOF Mining-Blockchain (PoWS Prototyp)

Usage:
  rfof-node run [--addr :8080] [--static web/static]
  rfof-node simulate [--blocks 20] [--validators 4]
  rfof-node wallet new
  rfof-node tokenomics [--height 10000000]
  rfof-node genesis-badge [--out genesis-badge.png] [--timestamp 0]
`

func main() {
	loadDotEnv(".env")
	if len(os.Args) < 2 {
		fmt.Fprint(os.Stderr, usage)
		os.Exit(2)
	}
	switch os.Args[1] {
	case "run":
		runCmd(os.Args[2:])
	case "simulate":
		simulateCmd(os.Args[2:])
	case "wallet":
		walletCmd(os.Args[2:])
	case "tokenomics":
		tokenomicsCmd(os.Args[2:])
	case "genesis-badge":
		genesisBadgeCmd(os.Args[2:])
	case "version":
		fmt.Println("rfof-node 0.1.0 (PoWS prototype)")
	default:
		fmt.Fprint(os.Stderr, usage)
		os.Exit(2)
	}
}

func loadDotEnv(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		line = strings.TrimPrefix(line, "export ")
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.TrimSpace(value)
		if len(value) >= 2 && (value[0] == '"' && value[len(value)-1] == '"' || value[0] == '\'' && value[len(value)-1] == '\'') {
			value = value[1 : len(value)-1]
		}
		if key == "" || value == "" {
			continue
		}
		if _, exists := os.LookupEnv(key); !exists {
			os.Setenv(key, value)
		}
	}
}

func buildChain(n int, stake uint64) *chain.Blockchain {
	bc := chain.Genesis()
	for i := 0; i < n; i++ {
		id := fmt.Sprintf("validator-%d", i+1)
		v := pows.Validator{
			ID:       id,
			Stake:    stake,
			Storage:  stake * 1024,
			HashRate: 300_000 + uint64(i)*50_000,
		}
		bc.Validators = append(bc.Validators, v)
		bc.SetStake(id, stake)
	}
	return bc
}

func runCmd(args []string) {
	fs := flag.NewFlagSet("run", flag.ExitOnError)
	addr := fs.String("addr", ":8080", "HTTP listen address")
	staticDir := fs.String("static", "", "directory with the wallet UI")
	validators := fs.Int("validators", 4, "seed validators")
	stake := fs.Uint64("stake", 10_000, "seed stake per validator")
	tlsCert := fs.String("tls-cert", "", "TLS certificate (enables HTTPS; recommended in production)")
	tlsKey := fs.String("tls-key", "", "TLS private key")
	fs.Parse(args)

	bc := buildChain(*validators, *stake)
	server := api.NewServer(bc, *staticDir)
	scheme := "http"
	if *tlsCert != "" && *tlsKey != "" {
		scheme = "https"
	}
	fmt.Printf("rfof-node listening on %s://%s (validators=%d, stake each=%d)\n", scheme, *addr, *validators, *stake)
	if *tlsCert != "" && *tlsKey != "" {
		log.Fatal(http.ListenAndServeTLS(*addr, *tlsCert, *tlsKey, server.Mux))
	}
	log.Println("WARNING: running without TLS - use --tls-cert and --tls-key in production")
	log.Fatal(http.ListenAndServe(*addr, server.Mux))
}

func simulateCmd(args []string) {
	fs := flag.NewFlagSet("simulate", flag.ExitOnError)
	blocks := fs.Int("blocks", 20, "number of blocks to produce")
	validators := fs.Int("validators", 4, "number of validators")
	stake := fs.Uint64("stake", 10_000, "stake per validator")
	store := fs.Bool("store", true, "include a storage op in every 3rd block")
	fs.Parse(args)

	bc := buildChain(*validators, *stake)
	wins := make(map[string]int)
	data := []byte("RFOF cloud payload for the cell store")

	for i := 0; i < *blocks; i++ {
		proposer := bc.Validators[i%len(bc.Validators)].ID
		var ops []chain.Op
		if *store && i%3 == 2 {
			payload := append([]byte{}, data...)
			payload = append(payload, byte(i), byte(i>>8))
			ops = append(ops, chain.Op{
				Kind:   chain.OpStore,
				Owner:  proposer,
				Data:   payload,
				Blocks: uint64(chain.RentBlocksPerUnit),
			})
		}
		block, err := bc.ProduceBlock(proposer, ops)
		if err != nil {
			log.Fatalf("block %d: %v", i+1, err)
		}
		wins[block.Proposer]++
	}

	fmt.Printf("=== PoWS simulation: %d blocks, %d validators ===\n\n", *blocks, *validators)
	fmt.Printf("block rewards (80/20 miner/ecosystem, halving every %d blocks):\n", token.HalvingInterval)
	ids := make([]string, 0, len(wins))
	for id := range wins {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		fmt.Printf("  %-14s blocks=%-4d balance=%-6d stake=%d\n", id, wins[id], bc.Balance(id), bc.State.Stakes[id])
	}
	fmt.Printf("\nheight        = %d\necosystem fund= %d RFOF\nburned        = %d RFOF\ncells stored  = %d\ndifficulty    = %d -> %d\n",
		bc.State.Height, bc.State.EcosystemFund, bc.State.Burned,
		bc.State.Storage.Count(), 10_000, bc.State.Difficulty)
}

func walletCmd(args []string) {
	fs := flag.NewFlagSet("wallet", flag.ExitOnError)
	fs.Parse(args)
	if fs.NArg() < 1 || fs.Arg(0) != "new" {
		fmt.Fprint(os.Stderr, "usage: rfof-node wallet new\n")
		os.Exit(2)
	}
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("address: %s\npublic:  %s\nprivate: %s\n",
		hex.EncodeToString(pub[:16]),
		hex.EncodeToString(pub),
		hex.EncodeToString(priv.Seed()))
}

func tokenomicsCmd(args []string) {
	fs := flag.NewFlagSet("tokenomics", flag.ExitOnError)
	height := fs.Uint64("height", 10_000_000, "height to report rewards for")
	fs.Parse(args)

	fmt.Printf("=== RFOF tokenomics (block reward %d, halving every %d blocks) ===\n\n", token.BlockReward, token.HalvingInterval)
	era := uint64(0)
	for h := uint64(0); h < *height; h += token.HalvingInterval {
		reward := token.RewardAt(h)
		if reward == 0 {
			break
		}
		miner, eco := token.SplitReward(reward)
		fmt.Printf("era %d: blocks %9d-%9d  reward=%2d  miner=%2d  ecosystem=%2d\n",
			era, h, h+token.HalvingInterval-1, reward, miner, eco)
		era++
	}
	burned, providers := token.SplitRent(100)
	fmt.Printf("\nrent split per 100 RFOF: %d burned, %d to providers\n", burned, providers)
	fmt.Printf("max supply: %d RFOF\n", token.MaxSupply())
}

func genesisBadgeCmd(args []string) {
	fs := flag.NewFlagSet("genesis-badge", flag.ExitOnError)
	out := fs.String("out", "genesis-badge.png", "output PNG path")
	timestamp := fs.Int64("timestamp", 0, "pin the genesis timestamp (0 = now; pin it for a reproducible badge)")
	fs.Parse(args)

	bc := chain.Genesis()
	if *timestamp != 0 {
		bc.Blocks[0].Timestamp = *timestamp
		bc.Blocks[0].Hash = chain.BlockHash(bc.Blocks[0])
	}
	gb := bc.Blocks[0]
	ton, eth, sol := genesis.Anchors(gb.Hash)
	if err := genesis.RenderPNG(gb.Hash, gb.CellRoot, *out); err != nil {
		log.Fatalf("render: %v", err)
	}
	fmt.Printf("=== RFOF Genesis-Badge (cNFT + SBT, soulbound) ===\n\n")
	fmt.Printf("height   = %d\n", gb.Height)
	fmt.Printf("hash     = %x\n", gb.Hash)
	fmt.Printf("cellroot = %x\n", gb.CellRoot)
	fmt.Printf("TON      = %s\n", ton)
	fmt.Printf("ETH      = %s\n", eth)
	fmt.Printf("SOL      = %s\n", sol)
	fmt.Printf("token    = cNFT + SBT (non-fungible, non-transferable, bound to the RFOF ledger)\n")
	fmt.Printf("\nbadge written to %s (1024x1024 PNG, byte-reproducible with --timestamp)\n", *out)
	fmt.Printf("\nTelegram: die Bot-API hat keinen Profilbild-Endpunkt - Bild 1x per @BotFather /setuserpic\n")
	fmt.Printf("hochladen (Rueckgaengig = dort ein anderes Bild hochladen). Danach zeigt es der Bot\n")
	fmt.Printf("ueberall: t.me-Link, Login-Widget und TonConnect-Modal.\n")
}
