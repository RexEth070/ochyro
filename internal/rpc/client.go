package rpc

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	DefaultRPCURL         = "https://rpc.onyx.testnets.gno.land:443"
	DefaultChainID        = "onyx-1"
	DefaultRealmPath      = "gno.land/r/nym-ochyro001/trade"
	DefaultTradeRealmPath = "gno.land/r/nym-ochyro001/trade"
)

// Client talks directly to a Gno.land ABCI RPC endpoint with zero intermediate
// servers, zero analytics, and zero third-party tracking.
type Client struct {
	RPCURL     string
	ChainID    string
	RealmPath  string
	HTTPClient *http.Client
}

// NewClient constructs a direct Gno.land RPC client using onyx-1 defaults.
func NewClient(rpcURL, chainID, realmPath string) *Client {
	if strings.TrimSpace(rpcURL) == "" {
		rpcURL = DefaultRPCURL
	}
	if strings.TrimSpace(chainID) == "" {
		chainID = DefaultChainID
	}
	if strings.TrimSpace(realmPath) == "" {
		realmPath = DefaultRealmPath
	}
	return &Client{
		RPCURL:    strings.TrimRight(rpcURL, "/"),
		ChainID:   chainID,
		RealmPath: realmPath,
		HTTPClient: &http.Client{
			Timeout: 20 * time.Second,
		},
	}
}

type abciQueryEnvelope struct {
	Result struct {
		Response struct {
			ResponseBase struct {
				Error any    `json:"Error"`
				Data  string `json:"Data"`
				Log   string `json:"Log"`
			} `json:"ResponseBase"`
		} `json:"response"`
	} `json:"result"`
	Error *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Data    string `json:"data"`
	} `json:"error"`
}

// ABCIQuery executes a gas-free read-only ABCI query (vm/qrender or vm/qeval).
func (c *Client) ABCIQuery(ctx context.Context, path string, data string) (string, error) {
	hexData := "0x" + hex.EncodeToString([]byte(data))
	q := url.Values{}
	q.Set("path", fmt.Sprintf("%q", path))
	q.Set("data", hexData)

	endpoint := c.RPCURL + "/abci_query?" + q.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", fmt.Errorf("build abci_query request: %w", err)
	}

	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("abci_query %s failed: %w", path, err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return "", fmt.Errorf("read abci_query body: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("abci_query HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	var env abciQueryEnvelope
	if err := json.Unmarshal(body, &env); err != nil {
		return "", fmt.Errorf("decode abci_query response: %w", err)
	}
	if env.Error != nil {
		return "", fmt.Errorf("rpc error %d: %s (%s)", env.Error.Code, env.Error.Message, env.Error.Data)
	}
	rb := env.Result.Response.ResponseBase
	if rb.Error != nil {
		return "", fmt.Errorf("abci error: %s", strings.TrimSpace(rb.Log))
	}
	if rb.Data == "" {
		return "", nil
	}
	raw, err := base64.StdEncoding.DecodeString(rb.Data)
	if err != nil {
		return "", fmt.Errorf("base64 decode abci data: %w", err)
	}
	return string(raw), nil
}

// QueryRender fetches Render(route) directly from the Ochyro realm.
func (c *Client) QueryRender(ctx context.Context, route string) (string, error) {
	return c.ABCIQuery(ctx, "vm/qrender", c.RealmPath+":"+route)
}

// QueryEval evaluates a read-only exported Gno expression on the Ochyro realm
// and unwraps a single Gno string return value like `("..." string)`.
func (c *Client) QueryEval(ctx context.Context, expr string) (string, error) {
	out, err := c.ABCIQuery(ctx, "vm/qeval", c.RealmPath+"."+expr)
	if err != nil {
		return "", err
	}
	return unwrapGnoStringResult(out)
}

// unwrapGnoStringResult extracts the inner Go string from GnoVM's qeval format:
// e.g. `("{\"allowed\":true}" string)` -> `{"allowed":true}`.
func unwrapGnoStringResult(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", nil
	}
	// Strip outer parentheses and trailing ` string)` if present.
	if strings.HasPrefix(s, "(") && strings.HasSuffix(s, " string)") {
		inner := strings.TrimSuffix(strings.TrimPrefix(s, "("), " string)")
		inner = strings.TrimSpace(inner)
		unquoted, err := strconv.Unquote(inner)
		if err != nil {
			return "", fmt.Errorf("unquote qeval string %q: %w", inner, err)
		}
		return unquoted, nil
	}
	return s, nil
}

// TradeVaultSnapshot mirrors the JSON returned by r/nym-ochyro001/trade:api/vault/<id>.
type TradeVaultSnapshot struct {
	ID            string          `json:"id"`
	Owner         string          `json:"owner"`
	Label         string          `json:"label"`
	WugnotBalance int64           `json:"wugnotBalance"`
	GnsBalance    int64           `json:"gnsBalance"`
	Frozen        bool            `json:"frozen"`
	CurrentHeight int64           `json:"currentHeight"`
	TotalVolume   int64           `json:"totalVolume"`
	SwapCount     int64           `json:"swapCount"`
	BlockedCount  int64           `json:"blockedCount"`
	BotKeys       []BotKeySnap    `json:"botKeys"`
	Logs          []TradeLogEntry `json:"logs"`
	Error         string          `json:"error,omitempty"`
}

type BotKeySnap struct {
	BotAddr         string   `json:"botAddr"`
	Label           string   `json:"label"`
	MaxPerTrade     int64    `json:"maxPerTrade"`
	DailyVolumeCap  int64    `json:"dailyVolumeCap"`
	RemainingDaily  int64    `json:"remainingDaily"`
	WindowBlocks    int64    `json:"windowBlocks"`
	CooldownBlocks  int64    `json:"cooldownBlocks"`
	ExpiresAtHeight int64    `json:"expiresAtHeight"`
	MaxSlippageBps  int64    `json:"maxSlippageBps"`
	AllowedPairs    []string `json:"allowedPairs"`
	Revoked         bool     `json:"revoked"`
	SwapCount       int64    `json:"swapCount"`
	TotalVolume     int64    `json:"totalVolume"`
}

type TradeLogEntry struct {
	ID        string `json:"id"`
	Height    int64  `json:"height"`
	Action    string `json:"action"`
	Actor     string `json:"actor"`
	TokenIn   string `json:"tokenIn"`
	TokenOut  string `json:"tokenOut"`
	AmountIn  int64  `json:"amountIn"`
	AmountOut int64  `json:"amountOut"`
	Code      string `json:"code"`
	Memo      string `json:"memo"`
}

type SwapSimVerdict struct {
	Allowed              bool   `json:"allowed"`
	Code                 string `json:"code"`
	Reason               string `json:"reason"`
	QuotedOut            int64  `json:"quotedOut"`
	MinOutWithSlippage   int64  `json:"minOutWithSlippage"`
	RemainingDailyBudget int64  `json:"remainingDailyBudget"`
	CurrentHeight        int64  `json:"currentHeight"`
}

// GetTradeVault fetches a live JSON snapshot of a GnoSwap Trade Vault.
func (c *Client) GetTradeVault(ctx context.Context, vaultID string) (*TradeVaultSnapshot, error) {
	raw, err := c.QueryRender(ctx, "api/vault/"+vaultID)
	if err != nil {
		return nil, err
	}
	var snap TradeVaultSnapshot
	if err := json.Unmarshal([]byte(raw), &snap); err != nil {
		return nil, fmt.Errorf("decode trade vault snapshot: %w (raw: %s)", err, raw)
	}
	if snap.Error != "" {
		return nil, fmt.Errorf("trade vault query error: %s", snap.Error)
	}
	return &snap, nil
}

// SimulateBotSwap evaluates GnoSwap pool quote + on-chain trade policy gas-free.
func (c *Client) SimulateBotSwap(ctx context.Context, vaultID, botAddr, tokenIn, tokenOut string, amountIn int64) (*SwapSimVerdict, error) {
	expr := fmt.Sprintf("SimulateBotSwap(%q,%q,%q,%q,%d)", vaultID, botAddr, tokenIn, tokenOut, amountIn)
	raw, err := c.QueryEval(ctx, expr)
	if err != nil {
		return nil, err
	}
	var v SwapSimVerdict
	if err := json.Unmarshal([]byte(raw), &v); err != nil {
		return nil, fmt.Errorf("decode SimulateBotSwap verdict: %w (raw: %s)", err, raw)
	}
	return &v, nil
}
