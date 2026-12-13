package rpc

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"runtime"
	"strconv"
	"strings"
)

// TxResult holds structured metadata parsed from a gnokey broadcast.
type TxResult struct {
	OK          bool
	ReturnValue string
	TxHash      string
	Height      int64
	GasUsed     int64
	RawOutput   string
}

// TxOptions configures a gnokey maketx call broadcast.
type TxOptions struct {
	KeyName   string
	Password  string // If empty, reads OCHYRO_KEY_PASSWORD env var
	GasWanted int64
	GasFee    string
	Send      string
}

var (
	reTxHash  = regexp.MustCompile(`(?m)^TX HASH:\s*(\S+)`)
	reHeight  = regexp.MustCompile(`(?m)^HEIGHT:\s*(\d+)`)
	reGasUsed = regexp.MustCompile(`(?m)^GAS USED:\s*(\d+)`)
	reRetStr  = regexp.MustCompile(`(?m)^\("([^"]*)"\s+string\)\s*$`)
	reKeyLine = regexp.MustCompile(`^\d+\.\s+(\S+)\s+\([^)]+\)\s+-\s+addr:\s+(g1[a-z0-9]+)`)
)

// ResolveKeyAddress looks up the g1... address for a local gnokey key name.
// If keyOrAddr already looks like a g1... bech32 address, it returns it directly.
func ResolveKeyAddress(ctx context.Context, keyOrAddr string) (string, error) {
	trimmed := strings.TrimSpace(keyOrAddr)
	if strings.HasPrefix(trimmed, "g1") && len(trimmed) >= 38 {
		return trimmed, nil
	}
	cmd := exec.CommandContext(ctx, "gnokey", "list")
	out, err := cmd.CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("gnokey list failed: %w (%s)", err, strings.TrimSpace(string(out)))
	}
	for _, line := range strings.Split(string(out), "\n") {
		m := reKeyLine.FindStringSubmatch(strings.TrimSpace(line))
		if len(m) == 3 && m[1] == trimmed {
			return m[2], nil
		}
	}
	return "", fmt.Errorf("local gnokey key %q not found (run `gnokey list` to check)", trimmed)
}

// CallRealm broadcasts a MsgCall transaction against the Ochyro realm via the
// user's encrypted local gnokey keybase.
func (c *Client) CallRealm(ctx context.Context, opts TxOptions, funcName string, args ...string) (*TxResult, error) {
	if strings.TrimSpace(opts.KeyName) == "" {
		return nil, fmt.Errorf("key name is required to sign transaction")
	}
	pw := opts.Password
	if pw == "" {
		pw = os.Getenv("OCHYRO_KEY_PASSWORD")
	}
	gasWanted := opts.GasWanted
	if gasWanted <= 0 {
		gasWanted = 25000000
	}
	gasFee := opts.GasFee
	if gasFee == "" {
		gasFee = "2000000ugnot"
	}

	cliArgs := []string{
		"maketx", "call",
		"-pkgpath", c.RealmPath,
		"-func", funcName,
	}
	for _, a := range args {
		cliArgs = append(cliArgs, "-args", a)
	}
	if opts.Send != "" {
		cliArgs = append(cliArgs, "-send", opts.Send)
	}
	cliArgs = append(cliArgs,
		"-gas-fee", gasFee,
		"-gas-wanted", strconv.FormatInt(gasWanted, 10),
		"-broadcast",
		"-chainid", c.ChainID,
		"-remote", c.RPCURL,
	)
	if pw != "" {
		cliArgs = append(cliArgs, "-insecure-password-stdin")
	}
	cliArgs = append(cliArgs, opts.KeyName)

	cmd := exec.CommandContext(ctx, "gnokey", cliArgs...)
	if pw != "" {
		eol := "\n"
		if runtime.GOOS == "windows" {
			eol = "\r\n"
		}
		cmd.Stdin = strings.NewReader(pw + eol)
	}
	var buf bytes.Buffer
	cmd.Stdout = &buf
	cmd.Stderr = &buf

	err := cmd.Run()
	raw := buf.String()
	res := parseTxOutput(raw)

	if err != nil {
		if idx := strings.Index(raw, "[OCHYRO BLOCKED:"); idx >= 0 {
			line := raw[idx:]
			if nl := strings.IndexAny(line, "\r\n\""); nl > 0 {
				line = line[:nl]
			}
			return res, fmt.Errorf("on-chain enforcement rejected tx: %s", strings.TrimSpace(line))
		}
		return res, fmt.Errorf("gnokey call %s failed: %w\n%s", funcName, err, strings.TrimSpace(raw))
	}
	res.OK = true
	return res, nil
}

func parseTxOutput(raw string) *TxResult {
	res := &TxResult{RawOutput: raw}
	if m := reTxHash.FindStringSubmatch(raw); len(m) == 2 {
		res.TxHash = m[1]
	}
	if m := reHeight.FindStringSubmatch(raw); len(m) == 2 {
		res.Height, _ = strconv.ParseInt(m[1], 10, 64)
	}
	if m := reGasUsed.FindStringSubmatch(raw); len(m) == 2 {
		res.GasUsed, _ = strconv.ParseInt(m[1], 10, 64)
	}
	if m := reRetStr.FindStringSubmatch(raw); len(m) == 2 {
		res.ReturnValue = m[1]
	}
	return res
}

// Spend executes r/nym-ochyro001/ochyro.Spend using the agent's disposable key.
func (c *Client) Spend(ctx context.Context, opts TxOptions, vaultID, recipient string, amount int64, memo string) (*TxResult, error) {
	return c.CallRealm(ctx, opts, "Spend", vaultID, recipient, strconv.FormatInt(amount, 10), memo)
}

// RevokeSessionKey executes 1-click owner panic revocation on-chain.
func (c *Client) RevokeSessionKey(ctx context.Context, opts TxOptions, vaultID, agentAddr string) (*TxResult, error) {
	return c.CallRealm(ctx, opts, "RevokeSessionKey", vaultID, agentAddr)
}

// FreezeVault freezes all agent spends on vaultID.
func (c *Client) FreezeVault(ctx context.Context, opts TxOptions, vaultID string) (*TxResult, error) {
	return c.CallRealm(ctx, opts, "FreezeVault", vaultID)
}

// UnfreezeVault resumes agent spends on vaultID.
func (c *Client) UnfreezeVault(ctx context.Context, opts TxOptions, vaultID string) (*TxResult, error) {
	return c.CallRealm(ctx, opts, "UnfreezeVault", vaultID)
}

// ApprovePending lets the owner approve a 2-tier queued spend.
func (c *Client) ApprovePending(ctx context.Context, opts TxOptions, vaultID, pendingID string) (*TxResult, error) {
	return c.CallRealm(ctx, opts, "ApprovePending", vaultID, pendingID)
}

// VetoPending lets the owner veto a 2-tier queued spend.
func (c *Client) VetoPending(ctx context.Context, opts TxOptions, vaultID, pendingID string) (*TxResult, error) {
	return c.CallRealm(ctx, opts, "VetoPending", vaultID, pendingID)
}

// RecordBlockedAttempt anchors an off-chain blocked threat onto the vault audit log.
func (c *Client) RecordBlockedAttempt(ctx context.Context, opts TxOptions, vaultID, agentAddr, recipient string, amount int64, code, memo string) (*TxResult, error) {
	return c.CallRealm(ctx, opts, "RecordBlockedAttempt", vaultID, agentAddr, recipient, strconv.FormatInt(amount, 10), code, memo)
}
