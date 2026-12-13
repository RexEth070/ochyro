# Ochyro — Trade-Only Bot Keys for GnoSwap on Gno.land

> **Let bots trade your coins, *never* withdraw them.**

Ochyro brings exchange-style **Trade-Only API Keys (`Trade = YES · Withdraw = NEVER`)** to **GnoSwap** on **Gno.land** — 100% non-custodial, zero backend servers, zero user tracking.

**Built for the [Gnome Tavern Hackathon | Gno.land](https://dorahacks.io/hackathon/gnome-tavern/detail).**

---

### For Judges — No Wallet Needed (30-Second Check)

- **Inspect the Live Policy Package on `onyx-1`:** [`onyx.testnets.gno.land/p/nym-ochyro001/policy`](https://onyx.testnets.gno.land/p/nym-ochyro001/policy) *(Active & Live — Block `#1,714,745`)*
- **Verify the Trade Vault On-Chain Deployment:** `gno.land/r/nym-ochyro001/trade` *(Block `#1,802,861`, TX `BH7A1uzHAy9tOFG5SSFpPRVnKmvC7Y9XXxI0pBYKk5o=`, awaiting GPAS `MsgEnablePackage`)*
- **Run All 13 Gno Smart Contract Tests Locally (5 seconds, no keys):**
  ```bash
  cd gno && gno test -v ./p/policy ./r/trade
  ```
- **Run Zero-Key Vault Inspection CLI:**
  ```bash
  go run ./cmd/ochyro status -vault v1
  ```

---

## The Problem Ochyro Solves

On centralized exchanges like Binance or Bybit, traders issue a **Trade-Only API Key** so a DCA, grid, or rebalancing bot can trade 24/7 while withdrawals stay permanently disabled.

On-chain, traders are stuck with an impossible trade-off:
1. Hand a trading bot their real hot-wallet private key — so one leaked key, prompt bug, or server compromise **drains 100% of their wallet** (exactly the unlocked hot-wallet drain risk warned about on Gno.land), **OR**
2. Manually click "Approve" in Adena at 3:00 AM for every single swap.

**Ochyro solves this purely in Gno smart contracts with zero backend servers:**

| Scenario | Normal Bot Hot Wallet | Ochyro Trade-Only Bot Key |
| :--- | :--- | :--- |
| **Safe DCA swap (`0.50 GNOT → GNS`)** | Works, but your master key stays unlocked 24/7 | **Approved automatically.** Swaps via `r/gnoswap/router` and locks 100% of received `GNS` back inside your vault |
| **Hacked bot tries to withdraw `4.00 GNOT`** | **DRAINED** — 100% of wallet gone forever | **BLOCKED ON-CHAIN (`ERR_WITHDRAW_FORBIDDEN`)** — `0.00 GNOT` lost |
| **Bot tries to swap into unknown/scam token** | **RUGGED** — buys worthless pool token | **BLOCKED ON-CHAIN (`ERR_PAIR_DENIED`)** — only owner-approved pairs allowed |
| **Buggy bot tries `5.00 GNOT` in 1 swap (> `2.00` cap)** | **OVER-TRADED** — dumps balance with high slippage | **BLOCKED ON-CHAIN (`ERR_TX_CAP` / `ERR_WINDOW_CAP`)** — capped by GNOT-denominated sliding window |
| **Sandwich attack / sudden pool spike** | Filled at terrible price | **BLOCKED ON-CHAIN (`ERR_SLIPPAGE_EXCEEDED`)** — enforces `max(callerMinOut, onChainSlippageFloor)` |
| **You want to stop the bot immediately** | Must rotate & migrate your whole master wallet | **1-Click Kill Switch (`RevokeBotKey`)** or **Emergency Freeze** — master key never rotated |

---

## Closed-Loop Architecture (Zero Backend Servers)

```text
[ Master Wallet (Adena) ] ──(1-click create, fund, issue/kill bot key, withdraw)──▶ [ r/nym-ochyro001/trade ]
                                                                                            │
[ Trading Bot / Browser ] ──(BotSwap signed with disposable Trade-Only Key)─────────────────┤
    • Trade = ON                                                                            ├──▶ [ p/nym-ochyro001/policy ]
    • Withdraw = NEVER (ERR_WITHDRAW_FORBIDDEN)                                             │     (GNOT-denominated 24h cap,
    • Zero Adena popups                                                                     │      per-trade max, pair allowlist)
                                                                                            │
                                                                                            └──▶ [ r/gnoswap/router ]
                                                                                                  (Live GNOT <-> GNS swap;
                                                                                                   100% of output loops back
                                                                                                   inside your vault)
```

---

## Proof It Works (On-Chain `onyx-1` + Automated Test Suite)

| Proof Item | Details | Verifiable Reference |
| :--- | :--- | :--- |
| **Pure Policy Package Deployed** | `gno.land/p/nym-ochyro001/policy` (weighted 2-bucket sliding window, allowlist, expiry, cooldown) | [`onyx.testnets.gno.land/p/nym-ochyro001/policy`](https://onyx.testnets.gno.land/p/nym-ochyro001/policy) · Block `#1,714,745` |
| **GnoSwap Trade Vault Deployed** | `gno.land/r/nym-ochyro001/trade` (`BotSwap`, `Withdraw`, `GrantBotKey`, `RevokeBotKey`, `FreezeVault`, `SimulateBotSwap`) | Block `#1,802,861` · TX `BH7A1uzHAy9tOFG5SSFpPRVnKmvC7Y9XXxI0pBYKk5o=` *(queued under `onyx-1` GPAS `inert` policy awaiting `MsgEnablePackage`)* |
| **Wrapped GNOT Vault Funding** | `5.00 GNOT → wugnot` live on `onyx-1` | Block `#1,802,876` · TX `mQUJ8O+N6Tozpy1Muwqg0qfhNrhbg961AvWZMiaiSmA=` |
| **Gno Smart Contract Test Suite** | 13/13 test suites passing (including `GNOT → GNS`, `GNS → GNOT` GNOT-denominated cap math, anti-sandwich slippage guard, `ERR_WITHDRAW_FORBIDDEN`, `ERR_PAIR_DENIED`, `ERR_TX_CAP`, `RevokeBotKey`, and Owner `Withdraw`) | `cd gno && gno test -v ./p/policy ./r/trade` |
| **Go CLI & Web Build CI** | `go vet ./...`, `go test -v ./...`, `tsc -b && vite build` | Automated via [`.github/workflows/ci.yml`](.github/workflows/ci.yml) |

---

## Security Invariants Enforced On-Chain

1. **Strict Owner-Only Withdrawals:** `Withdraw()` verifies `caller == v.Owner` using Checks-Effects-Interactions (balance deducted before token transfer). Any Bot Key calling `Withdraw()` panics with `ERR_WITHDRAW_FORBIDDEN`.
2. **GNOT-Denominated Rolling 24h Cap:** Both `GNOT → GNS` and `GNS → GNOT` swaps are measured in true GNOT-equivalent value (via live `router.DrySwapRoute`) against the owner's weighted 2-bucket sliding window, blocking 200% epoch-boundary double-drains.
3. **End-to-End Slippage & Anti-Sandwich Protection:** Enforces `max(callerMinAmountOut, onChainSlippageFloor)` before and after execution.
4. **Exact Balance Conservation & Zero Residual Approval:** Measures exact `wugnot` and `gns` balances before and after `ExactInSingleSwapRoute` and resets router allowance to `0` immediately after every swap.
5. **1-Click Native GNOT Unwrap:** Owner withdrawals bundle `[trade.Withdraw, wugnot.Withdraw]` in a single Adena transaction so native `GNOT` returns straight to your wallet.
6. **Zero Tracking, Zero Servers:** Static frontend talks directly to Gno.land RPC (`rpc.onyx.testnets.gno.land` with automatic `gno.rpc.testnet.cumulo.me` failover) and Adena Wallet.

---

## Quick Start

### 1. Run Gno Smart Contract Tests (13/13 suites)
```bash
cd gno
gno lint ./p/policy ./r/trade
gno test -v ./p/policy ./r/trade
```

### 2. Run the Web Console Locally
```bash
cd web
npm install
npm run dev
```
Open `http://localhost:5173` (or `npm run build && npm run preview` on port `4173`).

### 3. Run the Go Bot CLI
```bash
# Inspect live vault balances & active Bot Keys (no keys needed)
go run ./cmd/ochyro status -vault v1

# Gas-free live GnoSwap quote + rule check
go run ./cmd/ochyro simulate -vault v1 -bot <bot_g1_address> -in GNOT -out GNS -amount 250000

# Execute a Trade-Only GnoSwap swap via local gnokey
go run ./cmd/ochyro swap -vault v1 -key agent_session -in GNOT -out GNS -amount 250000
```

---

## License

MIT — Built for the **Gnome Tavern Hackathon | Gno.land**.
