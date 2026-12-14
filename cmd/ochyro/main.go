package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"ochyro/internal/rpc"
)

func main() {
	if len(os.Args) < 2 {
		printUsage()
		os.Exit(1)
	}

	sub := strings.ToLower(strings.TrimSpace(os.Args[1]))
	args := os.Args[2:]

	var err error
	switch sub {
	case "status":
		err = runStatus(args)
	case "simulate":
		err = runSimulate(args)
	case "swap":
		err = runSwap(args)
	case "revoke":
		err = runRevoke(args)
	case "freeze":
		err = runFreeze(args, true)
	case "unfreeze":
		err = runFreeze(args, false)
	case "help", "-h", "--help":
		printUsage()
		return
	default:
		fmt.Fprintf(os.Stderr, "ochyro: unknown command %q\n\n", sub)
		printUsage()
		os.Exit(1)
	}

	if err != nil {
		fmt.Fprintf(os.Stderr, "ERROR: %v\n", err)
		os.Exit(1)
	}
}

func printUsage() {
	fmt.Println(`Ochyro — Trade-Only Bot Keys for GnoSwap on Gno.land (Trade = YES, Withdraw = NEVER)

USAGE:
  ochyro <command> [flags]

COMMANDS:
  status      Show live GnoSwap vault balances (GNOT/GNS), active Bot Keys, and history
  simulate    Gas-free live GnoSwap quote + on-chain Bot Key rule check
  swap        Execute a Trade-Only GnoSwap swap using a local gnokey Bot Key
  revoke      1-click owner kill switch to revoke a Bot Key immediately
  freeze      Emergency owner lockdown pausing all bot swaps on a vault
  unfreeze    Resume bot swaps on a frozen vault

ENV:
  OCHYRO_KEY_PASSWORD   Optional passphrase for local gnokey keybase (never logged)`)
}

func addCommonRPCFlags(fs *flag.FlagSet) (rpcURL, chainID, realmPath *string) {
	rpcURL = fs.String("remote", rpc.DefaultRPCURL, "Gno.land RPC URL")
	chainID = fs.String("chainid", rpc.DefaultChainID, "Gno.land chain ID")
	realmPath = fs.String("realm", rpc.DefaultTradeRealmPath, "Ochyro trade vault realm path")
	return
}

func runStatus(args []string) error {
	fs := flag.NewFlagSet("status", flag.ContinueOnError)
	rpcURL, chainID, realmPath := addCommonRPCFlags(fs)
	vaultID := fs.String("vault", "v1", "Vault ID (e.g. v1)")
	asJSON := fs.Bool("json", false, "Output raw JSON")
	if err := fs.Parse(args); err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	client := rpc.NewClient(*rpcURL, *chainID, *realmPath)
	snap, err := client.GetTradeVault(ctx, *vaultID)
	if err != nil {
		return err
	}
	if *asJSON {
		b, _ := json.MarshalIndent(snap, "", "  ")
		fmt.Println(string(b))
		return nil
	}

	fmt.Printf("Ochyro Trade Vault %s (%s)\n", snap.ID, snap.Label)
	fmt.Printf("  Owner:          %s\n", snap.Owner)
	fmt.Printf("  GNOT in Vault:  %.2f GNOT\n", float64(snap.WugnotBalance)/1_000_000)
	fmt.Printf("  GNS in Vault:   %.3f GNS\n", float64(snap.GnsBalance)/1_000_000)
	fmt.Printf("  Frozen:         %t\n", snap.Frozen)
	fmt.Printf("  Block Height:   #%d\n", snap.CurrentHeight)
	fmt.Printf("  Swaps / Blocks: %d swaps · %d blocked thefts\n", snap.SwapCount, snap.BlockedCount)
	fmt.Printf("  Bot Keys (%d):\n", len(snap.BotKeys))
	for _, k := range snap.BotKeys {
		state := "LIVE"
		if k.Revoked {
			state = "KILLED"
		}
		fmt.Printf("    - %s (%s) [%s] | Left Today: %.2f / %.2f GNOT | Pairs: %s | Withdraw: NEVER\n",
			k.Label, k.BotAddr, state,
			float64(k.RemainingDaily)/1_000_000,
			float64(k.DailyVolumeCap)/1_000_000,
			strings.Join(k.AllowedPairs, ","),
		)
	}
	return nil
}

func runSimulate(args []string) error {
	fs := flag.NewFlagSet("simulate", flag.ContinueOnError)
	rpcURL, chainID, realmPath := addCommonRPCFlags(fs)
	vaultID := fs.String("vault", "v1", "Vault ID")
	botAddr := fs.String("bot", "", "Bot key address (g1...)")
	tokenIn := fs.String("in", "GNOT", "Input token symbol (GNOT or GNS)")
	tokenOut := fs.String("out", "GNS", "Output token symbol (GNS or GNOT)")
	amount := fs.Int64("amount", 500_000, "Input amount in base units (1_000_000 = 1.00)")
	asJSON := fs.Bool("json", false, "Output raw JSON")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*botAddr) == "" {
		return fmt.Errorf("-bot address is required")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	client := rpc.NewClient(*rpcURL, *chainID, *realmPath)
	v, err := client.SimulateBotSwap(ctx, *vaultID, *botAddr, *tokenIn, *tokenOut, *amount)
	if err != nil {
		return err
	}
	if *asJSON {
		b, _ := json.MarshalIndent(v, "", "  ")
		fmt.Println(string(b))
		return nil
	}

	verdict := "BLOCKED"
	if v.Allowed {
		verdict = "ALLOWED"
	}
	fmt.Printf("Verdict: %s (%s)\n", verdict, v.Code)
	fmt.Printf("  Reason:         %s\n", v.Reason)
	if v.Allowed {
		fmt.Printf("  GnoSwap Quote:  %.3f %s (min %.3f %s)\n",
			float64(v.QuotedOut)/1_000_000, *tokenOut,
			float64(v.MinOutWithSlippage)/1_000_000, *tokenOut)
		fmt.Printf("  Daily Left:     %.2f GNOT\n", float64(v.RemainingDailyBudget)/1_000_000)
	}
	return nil
}

func runSwap(args []string) error {
	fs := flag.NewFlagSet("swap", flag.ContinueOnError)
	rpcURL, chainID, realmPath := addCommonRPCFlags(fs)
	vaultID := fs.String("vault", "v1", "Vault ID")
	keyName := fs.String("key", "agent_session", "Local gnokey Bot Key name")
	tokenIn := fs.String("in", "GNOT", "Input token symbol (GNOT or GNS)")
	tokenOut := fs.String("out", "GNS", "Output token symbol (GNS or GNOT)")
	amount := fs.Int64("amount", 500_000, "Input amount in base units")
	minOut := fs.Int64("min-out", 1, "Minimum output base units")
	memo := fs.String("memo", "Automated GnoSwap bot trade", "Trade note")
	if err := fs.Parse(args); err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 35*time.Second)
	defer cancel()

	client := rpc.NewClient(*rpcURL, *chainID, *realmPath)
	res, err := client.CallRealm(ctx, rpc.TxOptions{
		KeyName:   *keyName,
		Password:  os.Getenv("OCHYRO_KEY_PASSWORD"),
		GasFee:    "1000000ugnot",
		GasWanted: 200_000_000,
	}, "BotSwap", *vaultID, *tokenIn, *tokenOut, strconv.FormatInt(*amount, 10), strconv.FormatInt(*minOut, 10), *memo)
	if err != nil {
		return err
	}
	fmt.Printf("GnoSwap BotSwap broadcast succeeded!\n  TX:     %s\n  Height: #%d\n", res.TxHash, res.Height)
	return nil
}

func runRevoke(args []string) error {
	fs := flag.NewFlagSet("revoke", flag.ContinueOnError)
	rpcURL, chainID, realmPath := addCommonRPCFlags(fs)
	vaultID := fs.String("vault", "v1", "Vault ID")
	keyName := fs.String("key", "owner", "Local gnokey owner key name")
	botAddr := fs.String("bot", "", "Bot key address to kill")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*botAddr) == "" {
		return fmt.Errorf("-bot address is required")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	client := rpc.NewClient(*rpcURL, *chainID, *realmPath)
	res, err := client.CallRealm(ctx, rpc.TxOptions{
		KeyName:   *keyName,
		Password:  os.Getenv("OCHYRO_KEY_PASSWORD"),
		GasFee:    "1000000ugnot",
		GasWanted: 12_000_000,
	}, "RevokeBotKey", *vaultID, *botAddr)
	if err != nil {
		return err
	}
	fmt.Printf("Bot key %s killed on-chain!\n  TX:     %s\n  Height: #%d\n", *botAddr, res.TxHash, res.Height)
	return nil
}

func runFreeze(args []string, freeze bool) error {
	fs := flag.NewFlagSet("freeze", flag.ContinueOnError)
	rpcURL, chainID, realmPath := addCommonRPCFlags(fs)
	vaultID := fs.String("vault", "v1", "Vault ID")
	keyName := fs.String("key", "owner", "Local gnokey owner key name")
	if err := fs.Parse(args); err != nil {
		return err
	}

	fn := "FreezeVault"
	if !freeze {
		fn = "UnfreezeVault"
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	client := rpc.NewClient(*rpcURL, *chainID, *realmPath)
	res, err := client.CallRealm(ctx, rpc.TxOptions{
		KeyName:   *keyName,
		Password:  os.Getenv("OCHYRO_KEY_PASSWORD"),
		GasFee:    "1000000ugnot",
		GasWanted: 12_000_000,
	}, fn, *vaultID)
	if err != nil {
		return err
	}
	fmt.Printf("%s succeeded!\n  TX:     %s\n  Height: #%d\n", fn, res.TxHash, res.Height)
	return nil
}
