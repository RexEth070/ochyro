# Ochyro

> **Let bots trade your coins, *never* withdraw them.**

**Exchange-style Trade-Only Bot Keys (`Trade = YES · Withdraw = NEVER`) for GnoSwap on Gno.land — 100% non-custodial, zero backend servers, zero user tracking.**

**Demo Video:** [Watch 2:58 Demo on YouTube](https://youtu.be/Eln9cZyrYjY) · **Live App:** [rexeth070.github.io/ochyro](https://rexeth070.github.io/ochyro/) · **Repository:** [RexEth070/ochyro](https://github.com/RexEth070/ochyro) · **Built for:** [Gnome Tavern Hackathon | Gno.land](https://dorahacks.io/hackathon/gnome-tavern/detail)

---

### For Judges — No Wallet Needed (30-Second Check)

- **Inspect the Live GnoSwap Trade Vault on `onyx-1`:** [`onyx.testnets.gno.land/r/nym-ochyro001/trade`](https://onyx.testnets.gno.land/r/nym-ochyro001/trade) *(GPAS Approved & Active — Live Vault `v1`: `4.50 GNOT · 1.951 GNS`)*
- **Inspect the Live Policy Engine on `onyx-1`:** [`onyx.testnets.gno.land/p/nym-ochyro001/policy`](https://onyx.testnets.gno.land/p/nym-ochyro001/policy) *(Active & Live — Block `#1,714,745`)*
- **Run All 13 Gno Smart Contract Tests Locally (5 seconds, no keys):**
  ```bash
  cd gno && gno test -v ./p/policy ./r/trade
  ```
- **Inspect Live Vault `v1` Directly From Your Terminal (zero keys):**
  ```bash
  go run ./cmd/ochyro status -vault v1
  ```

![Ochyro Home Page](docs/images/hero.png)

*Ochyro's Swiss editorial landing page — zero AI slop, zero backend servers, instant access to the interactive Demo Vault or personal vault creation with Adena Wallet.*

---

## The Story Behind It

On centralized exchanges like Binance or Bybit, traders can issue a **Trade-Only API Key** in 10 seconds: a DCA, grid, or Telegram trading bot can buy and sell 24/7, while withdrawals remain permanently locked off.

On-chain, traders are forced into an impossible choice:
1. Hand a trading bot their real hot-wallet private key — so a single leaked key, compromised Telegram bot, or runaway loop **drains 100% of their wallet** (the exact unlocked hot-wallet drain risk warned about on Gno.land), **OR**
2. Manually click "Approve" in Adena at 3:00 AM for every single swap.

**Ochyro solves this purely in Gno smart contracts — with zero centralized servers:**
- Lock your `GNOT` inside a personal vault (`gno.land/r/nym-ochyro001/trade`) owned strictly by your Adena wallet.
- Issue a disposable **Trade-Only Bot Key** with a max per trade, rolling 24-hour **GNOT-denominated** volume cap, approved GnoSwap pairs (`GNOT/GNS`, `GNS/GNOT`), and max slippage floor.
- Paste your `OCHYRO_VAULT_ID` and `OCHYRO_BOT_PRIVKEY` into any trading bot. Every swap executes live on `gno.land/r/gnoswap/router`, and **100% of swapped coins settle straight back inside your vault**.
- If the bot ever gets hacked and tries to call `Withdraw()`, Gno.land reverts immediately with `ERR_WITHDRAW_FORBIDDEN` — **`0.00 GNOT` lost**.

---

## Unrestricted Hot Wallet vs. Ochyro Trade-Only Bot Key

| Attack or Trade Scenario | Unrestricted Hot Wallet | Ochyro Trade-Only Bot Key |
| :--- | :--- | :--- |
| **Safe DCA swap (`0.50 GNOT → GNS`)** | Succeeds, but your master key stays unlocked 24/7 | **Approved automatically.** Swaps via `r/gnoswap/router` and settles 100% of received `GNS` back inside your vault |
| **Hacked bot tries to withdraw `4.00 GNOT`** | **DRAINED** — 100% of wallet gone forever | **BLOCKED ON-CHAIN (`ERR_WITHDRAW_FORBIDDEN`)** — `0.00 GNOT` lost |
| **Bot tries to swap into an unknown/scam token** | **RUGGED** — buys worthless fake pool token | **BLOCKED ON-CHAIN (`ERR_PAIR_DENIED`)** — only owner-approved pairs allowed |
| **Buggy bot tries `5.00 GNOT` in 1 swap (`> 2.00` cap)** | **OVER-TRADED** — dumps balance with heavy slippage | **BLOCKED ON-CHAIN (`ERR_TX_CAP` / `ERR_WINDOW_CAP`)** — capped by weighted 2-bucket sliding window |
| **Sandwich attack / sudden pool spike** | Filled at a manipulated price | **BLOCKED ON-CHAIN (`ERR_SLIPPAGE_EXCEEDED`)** — enforces `max(callerMinOut, onChainSlippageFloor)` |
| **You want to stop the bot immediately** | Must rotate & migrate your entire master wallet | **1-Click `Kill Key` (`RevokeBotKey`)** or **Emergency Freeze** — master wallet key is never touched |

![Ochyro Live Security Pipeline](docs/images/security-pipeline.png)

*Interactive 3-beat GSAP security pipeline showing a hacked `Withdraw(4.00 GNOT)` attempt slammed shut at the on-chain Ochyro guardrail (`ERR_WITHDRAW_FORBIDDEN · 0.00 GNOT Lost`) side-by-side against an unrestricted hot wallet.*

---

## How a Trade Works (Closed-Loop Architecture)

```text
[ Master Wallet (Adena) ] ──(create vault, deposit, issue/kill bot key, withdraw)──▶ [ r/nym-ochyro001/trade ]
                                                                                            │
[ Any Trading Bot       ] ──(BotSwap signed with disposable Trade-Only Key)─────────────────┤
    • Trade = ON                                                                            ├──▶ [ p/nym-ochyro001/policy ]
    • Withdraw = NEVER (ERR_WITHDRAW_FORBIDDEN)                                             │     (GNOT-denominated 24h cap,
    • Zero Adena popups                                                                     │      per-trade max, pair allowlist)
                                                                                            │
                                                                                            └──▶ [ r/gnoswap/router ]
                                                                                                  (Live GNOT <-> GNS swap;
                                                                                                   100% of output loops back
                                                                                                   inside your vault)
```

1. **You deposit once.** Adena wraps `GNOT → wugnot` and funds your personal vault in 1 multi-message click.
2. **You issue a Trade-Only Bot Key.** Ochyro generates a fresh `secp256k1` keypair inside your browser, stamps it with `1.00 GNOT` network gas, and locks its on-chain trading policy (`Trade = ON · Withdraw = NEVER`).
3. **Your bot trades autonomously.** Calling `BotSwap` evaluates `p/nym-ochyro001/policy` in true **GNOT-equivalent value** (via live `router.DrySwapRoute` for both `GNOT → GNS` and `GNS → GNOT`), executes `router.ExactInSingleSwapRoute`, verifies exact before/after balance conservation, and immediately resets router approval to `0`.
4. **Only you withdraw.** Clicking **Withdraw** bundles `[trade.Withdraw, wugnot.Withdraw]` in 1 Adena click so native `GNOT` (or `GNS`) returns straight to your master wallet.

![Ochyro Interactive Demo Vault](docs/images/demo-vault.png)

*Ochyro's private-bank Demo Vault showing live GNOT & GNS balances (`4.25 GNOT · 2.970 GNS`), the 28-tick burnt-orange daily cap meter, 1-click `Kill Key`, expandable Trade & Security History, and the inline Live Bot Tester.*

---

## Proof It Works (Live On-Chain `onyx-1` Transactions + Automated Tests)

| Proof Item | Details | Verifiable On-Chain Reference (`onyx-1`) |
| :--- | :--- | :--- |
| **Pure Policy Package (Live)** | `gno.land/p/nym-ochyro001/policy` — weighted 2-bucket sliding window, allowlist, expiry, cooldown (12/12 tests) | [`onyx.testnets.gno.land/p/nym-ochyro001/policy`](https://onyx.testnets.gno.land/p/nym-ochyro001/policy) · Block `#1,714,745` |
| **GnoSwap Trade Vault (GPAS Approved & Live)** | `gno.land/r/nym-ochyro001/trade` — `BotSwap`, `Withdraw`, `GrantBotKey`, `RevokeBotKey`, `FreezeVault` | [`onyx.testnets.gno.land/r/nym-ochyro001/trade`](https://onyx.testnets.gno.land/r/nym-ochyro001/trade) · Block `#1,802,861` · TX `BH7A1uzHAy9tOFG5SSFpPRVnKmvC7Y9XXxI0pBYKk5o=` |
| **Vault `v1` Created & Funded (`5.00 GNOT`)** | Wrapped `5.00 GNOT → wugnot` and created Vault `v1` owned by master wallet | Block `#1,861,460` · TX `XXGV/91SFZL50T/uk87iP8VfeGNZVnFPgipfdBN5uc4=` |
| **Trade-Only Bot Key Issued** | Authorized `GnoSwap DCA Bot` (`2.00 GNOT/trade`, `10.00 GNOT/day`, `GNOT/GNS` & `GNS/GNOT`, `2%` max slippage, `Withdraw = NEVER`) | Block `#1,861,461` · TX `GYugheiBEfl/Yi14C6Pl0SngcZ4qeaaQqbiBeDgpqkY=` |
| **REAL LIVE GnoSwap `BotSwap` (`0.50 GNOT → 1.951 GNS`)** | Bot swapped `500,000 wugnot` → `1,950,828 GNS` via live `r/gnoswap/router/v2` + `r/gnoswap/pool/v1`; 100% of `GNS` settled inside Vault `v1`, router allowance reset to `0` | [`onyx.testnets.gno.land/r/nym-ochyro001/trade:v/v1`](https://onyx.testnets.gno.land/r/nym-ochyro001/trade:v/v1) · Block `#1,861,493` · TX `0PaHzV0YLaRDM6D0tfpCEtg/NlgYu8utK27wF7xAx2k=` |
| **Hacked Bot Withdrawal Blocked On-Chain** | Bot called `Withdraw("v1", "GNOT", 4000000)` → reverted with `ERR_WITHDRAW_FORBIDDEN` (`0.00 GNOT` lost), anchored in Vault `v1` audit log | Block `#1,861,479` · TX `SexVsvpPaBuWfB7D/0RyJj7E4WTlcQRH6FAHm1eI1k0=` |
| **Gno Smart Contract Suite + Go/Web CI** | 13/13 Gno contract tests + `go vet` + `go test` + `tsc -b && vite build` | Automated via [`.github/workflows/ci.yml`](.github/workflows/ci.yml) |

---

## Security Invariants Enforced On-Chain

1. **Strict Owner-Only Withdrawals:** `Withdraw()` checks `caller == v.Owner` using Checks-Effects-Interactions (balance deducted before token transfer). Any Bot Key calling `Withdraw()` panics with `ERR_WITHDRAW_FORBIDDEN`.
2. **GNOT-Denominated Rolling 24h Cap:** Both `GNOT → GNS` and `GNS → GNOT` swaps are measured in true GNOT-equivalent value against the weighted 2-bucket sliding window, preventing 200% epoch-boundary double-drains.
3. **End-to-End Slippage & Anti-Sandwich Protection:** Enforces `max(callerMinAmountOut, onChainSlippageFloor)` before and after execution.
4. **Exact Balance Conservation & Zero Residual Approval:** Measures exact `wugnot` and `gns` balances before and after `ExactInSingleSwapRoute` and resets router allowance to `0` immediately after every swap.
5. **Zero Tracking, Zero Servers:** Static React frontend talks directly from your browser to Gno.land RPC (`rpc.onyx.testnets.gno.land` with automatic `gno.rpc.testnet.cumulo.me` failover) and Adena Wallet.

---

## Repository Structure

```text
ochyro/
├── gno/
│   ├── p/policy/            # Pure reusable Gno policy engine (live on onyx-1)
│   └── r/trade/             # Non-custodial GnoSwap Trade Vault realm
├── cmd/ochyro/              # Zero-dependency Go Bot CLI (status, simulate, swap, revoke, freeze)
├── internal/rpc/            # Direct Gno.land ABCI RPC client + unit tests
├── web/                     # React + TypeScript + Tailwind + GSAP static console ($0 hosting)
├── docs/images/             # Live app screenshots
├── demo/run_demo.ps1        # Zero-secret CLI demo script
└── .github/workflows/       # Automated CI + GitHub Pages deployment
```

---

## Quick Start

### 1. Run Gno Smart Contract Tests (13/13 suites)
```bash
cd gno
gno lint ./p/policy ./r/trade
gno test -v ./p/policy ./r/trade
```

### 2. Run the Web App Locally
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

[MIT](LICENSE) — Built for the **Gnome Tavern Hackathon | Gno.land**.
