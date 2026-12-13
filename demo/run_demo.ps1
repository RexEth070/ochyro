<#
.SYNOPSIS
  Ochyro Live Demo Script — Trade-Only Bot Keys for GnoSwap on Gno.land (onyx-1)
  Demonstrates:
    1. Live Vault status (GNOT & GNS balances + Trade-Only Bot Keys)
    2. Gas-free live GnoSwap quote + on-chain rule check
    3. Autonomous BotSwap (GNOT -> GNS) keeping 100% of tokens inside the vault
    4. Hacked Bot withdrawal attempt blocked on-chain (ERR_WITHDRAW_FORBIDDEN, 0 GNOT lost)

.NOTES
  Set $env:OCHYRO_KEY_PASSWORD in your shell before running broadcast steps.
  Never hardcode wallet passwords in scripts or git history.
#>

param(
  [string]$VaultId = "v1",
  [string]$BotKeyName = "agent_session",
  [string]$BotAddress = "g18p95qeszrjh7z2qdfrug2e20ncmdh3dl5kfvw4",
  [string]$Remote = "https://rpc.onyx.testnets.gno.land:443",
  [string]$Realm = "gno.land/r/nym-ochyro001/trade"
)

$ErrorActionPreference = "Stop"

Write-Host "`n=== 1. Live Ochyro Trade Vault Status ($VaultId) ===" -ForegroundColor Cyan
go run ./cmd/ochyro status -vault $VaultId -remote $Remote -realm $Realm

Write-Host "`n=== 2. Gas-Free GnoSwap Quote & Policy Check (0.25 GNOT -> GNS) ===" -ForegroundColor Cyan
go run ./cmd/ochyro simulate -vault $VaultId -bot $BotAddress -in GNOT -out GNS -amount 250000 -remote $Remote -realm $Realm

Write-Host "`n=== 3. Blocked Scam Token Check (GNOT -> RUGTOKEN) ===" -ForegroundColor Yellow
go run ./cmd/ochyro simulate -vault $VaultId -bot $BotAddress -in GNOT -out RUGTOKEN -amount 250000 -remote $Remote -realm $Realm

if (-not $env:OCHYRO_KEY_PASSWORD) {
  Write-Host "`nSet `$env:OCHYRO_KEY_PASSWORD to broadcast live BotSwap & Withdraw-Block proof transactions." -ForegroundColor DarkGray
  exit 0
}

Write-Host "`n=== 4. Live Autonomous BotSwap on GnoSwap (0.25 GNOT -> GNS) ===" -ForegroundColor Green
go run ./cmd/ochyro swap -vault $VaultId -key $BotKeyName -in GNOT -out GNS -amount 250000 -memo "Live CLI DCA bot trade" -remote $Remote -realm $Realm

Write-Host "`n=== 5. Updated Vault Status (Swapped GNS landed inside vault!) ===" -ForegroundColor Cyan
go run ./cmd/ochyro status -vault $VaultId -remote $Remote -realm $Realm
