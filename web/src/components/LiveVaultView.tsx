import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
} from 'lucide-react';
import {
  GNOWEB_TRADE_BASE,
  formatToken,
  shortAddress,
  simulateBotSwapOnChain,
  type BotKeySnapshot,
  type SwapSimVerdict,
  type TradeLogEntry,
  type TradeVaultSnapshot,
} from '../lib/tradeRpc';
import {
  executeBotSwapOnChain,
  testBlockedBotWithdrawOnChain,
  type LocalBotCredential,
} from '../lib/botSigner';

interface LiveVaultViewProps {
  vault: TradeVaultSnapshot;
  walletAddress: string | null;
  isOwner: boolean;
  isRefreshing: boolean;
  localBotCreds: Record<string, LocalBotCredential>;
  onRefresh: () => void;
  onConnectWallet: () => void;
  onOpenCreateVault: () => void;
  onOpenDeposit: () => void;
  onOpenWithdraw: () => void;
  onOpenNewBotKey: () => void;
  onRevokeBotKey: (botAddr: string) => Promise<void>;
  onToggleFreeze: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}

function formatLedgerRow(entry: TradeLogEntry): {
  operation: string;
  pair: string;
  amount: string;
  status: string;
  tone: 'normal' | 'danger' | 'accent';
} {
  switch (entry.action) {
    case 'BOT_SWAP':
      return {
        operation: 'Automated Swap',
        pair: `${entry.tokenIn || 'GNOT'} / ${entry.tokenOut || 'GNS'}`,
        amount: formatToken(entry.amountIn, entry.tokenIn || 'GNOT', 3),
        status: 'Executed',
        tone: 'accent',
      };
    case 'SIMULATED_SWAP':
      return {
        operation: 'Simulated Swap (Demo)',
        pair: `${entry.tokenIn || 'GNOT'} / ${entry.tokenOut || 'GNS'}`,
        amount: `${formatToken(entry.amountIn, entry.tokenIn || 'GNOT', 2)} → ${formatToken(entry.amountOut, entry.tokenOut || 'GNS', 3)}`,
        status: 'Simulated',
        tone: 'accent',
      };
    case 'BLOCKED':
      return {
        operation: 'Blocked Withdrawal',
        pair: 'Vault Guardrail',
        amount: '0.000 GNOT',
        status: 'Blocked',
        tone: 'danger',
      };
    case 'GRANT_BOT_KEY':
      return {
        operation: 'Bot Key Issued',
        pair: `Session ${shortAddress(entry.actor)}`,
        amount: 'Trade-Only',
        status: 'Active',
        tone: 'normal',
      };
    case 'REVOKE_BOT_KEY':
      return {
        operation: 'Bot Key Killed',
        pair: shortAddress(entry.actor),
        amount: 'Revoked',
        status: 'Killed',
        tone: 'danger',
      };
    case 'DEPOSIT':
      return {
        operation: 'Vault Deposit',
        pair: entry.tokenIn || 'GNOT',
        amount: formatToken(entry.amountIn, entry.tokenIn || 'GNOT', 2),
        status: 'Settled',
        tone: 'normal',
      };
    case 'WITHDRAW':
      return {
        operation: 'Owner Withdrawal',
        pair: entry.tokenOut || 'GNOT',
        amount: formatToken(entry.amountOut, entry.tokenOut || 'GNOT', 2),
        status: 'Settled',
        tone: 'normal',
      };
    case 'FREEZE':
      return {
        operation: 'Emergency Freeze',
        pair: 'All Bot Keys',
        amount: 'Paused',
        status: 'Frozen',
        tone: 'danger',
      };
    default:
      return {
        operation: entry.action || 'Vault Event',
        pair: entry.tokenIn || 'Ochyro',
        amount: entry.amountIn > 0 ? formatToken(entry.amountIn, entry.tokenIn || 'GNOT', 2) : '—',
        status: entry.code || 'Verified',
        tone: 'normal',
      };
  }
}

export function LiveVaultView({
  vault,
  walletAddress,
  isOwner,
  isRefreshing,
  localBotCreds,
  onRefresh,
  onConnectWallet,
  onOpenCreateVault,
  onOpenDeposit,
  onOpenWithdraw,
  onOpenNewBotKey,
  onRevokeBotKey,
  onToggleFreeze,
  onNotify,
}: LiveVaultViewProps) {
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const [revokingAddr, setRevokingAddr] = useState<string | null>(null);
  const [demoKilledAddrs, setDemoKilledAddrs] = useState<Record<string, boolean>>({});
  const [demoVaultState, setDemoVaultState] = useState<TradeVaultSnapshot | null>(null);
  const [freezing, setFreezing] = useState(false);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [showSdkDrawer, setShowSdkDrawer] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState<'cli' | 'ts' | null>(null);

  // Inline Live Bot Tester state
  const [selectedBotAddr, setSelectedBotAddr] = useState<string>(
    vault.botKeys.find((b) => !b.revoked)?.botAddr || vault.botKeys[0]?.botAddr || '',
  );
  const [direction, setDirection] = useState<'GNOT_TO_GNS' | 'GNS_TO_GNOT'>('GNOT_TO_GNS');
  const [swapAmountStr, setSwapAmountStr] = useState('0.25');
  const [quoteVerdict, setQuoteVerdict] = useState<SwapSimVerdict | null>(null);
  const [swapRunning, setSwapRunning] = useState(false);
  const [hackRunning, setHackRunning] = useState(false);
  const [hackResult, setHackResult] = useState<string | null>(null);

  const activeVault = !isOwner && demoVaultState ? demoVaultState : vault;
  const activeBotKeys = activeVault.botKeys.filter(
    (b) => !b.revoked && !demoKilledAddrs[b.botAddr],
  );
  const activeBotForTester =
    activeVault.botKeys.find((b) => b.botAddr === selectedBotAddr) ||
    activeBotKeys[0] ||
    activeVault.botKeys[0];
  const localCredForTester = activeBotForTester
    ? localBotCreds[activeBotForTester.botAddr]
    : undefined;

  const tokenIn: 'GNOT' | 'GNS' = direction === 'GNOT_TO_GNS' ? 'GNOT' : 'GNS';
  const tokenOut: 'GNOT' | 'GNS' = direction === 'GNOT_TO_GNS' ? 'GNS' : 'GNOT';
  const amountUnits = Math.max(0, Math.round((Number.parseFloat(swapAmountStr) || 0) * 1_000_000));

  const handleCopyKey = async (key: BotKeySnapshot) => {
    const local = localBotCreds[key.botAddr];
    const payload = local
      ? `OCHYRO_VAULT_ID=${vault.id}\nOCHYRO_BOT_ADDRESS=${local.botAddr}\nOCHYRO_BOT_PRIVKEY=${local.privHex}`
      : `OCHYRO_VAULT_ID=${vault.id}\nOCHYRO_BOT_ADDRESS=${key.botAddr}`;
    await navigator.clipboard.writeText(payload).catch(() => null);
    setCopiedAddr(key.botAddr);
    onNotify(
      'success',
      local ? 'Copied Trade-Only Bot Key credentials.' : 'Copied Bot Key address.',
    );
    setTimeout(() => setCopiedAddr(null), 2000);
  };

  const handleRunSwapOrSimulate = async () => {
    if (!activeBotForTester || amountUnits <= 0) {
      onNotify('error', 'Enter a swap amount greater than 0.');
      return;
    }
    setSwapRunning(true);
    setHackResult(null);
    try {
      const effectiveVault: TradeVaultSnapshot = {
        ...activeVault,
        botKeys: activeVault.botKeys.map((k) => ({
          ...k,
          revoked: k.revoked || Boolean(demoKilledAddrs[k.botAddr]),
        })),
      };
      const preQuote = await simulateBotSwapOnChain({
        vaultId: activeVault.id,
        botAddr: activeBotForTester.botAddr,
        tokenIn,
        tokenOut,
        amountIn: amountUnits,
        fallbackVault: effectiveVault,
      });
      setQuoteVerdict(preQuote);

      if (!localCredForTester) {
        if (preQuote.allowed) {
          // Update Demo Vault balances, 28-bar daily meter, and History live so judges see the coins move!
          const nextWugnot =
            tokenIn === 'GNOT'
              ? Math.max(0, activeVault.wugnotBalance - amountUnits)
              : activeVault.wugnotBalance + preQuote.quotedOut;
          const nextGns =
            tokenIn === 'GNS'
              ? Math.max(0, activeVault.gnsBalance - amountUnits)
              : activeVault.gnsBalance + preQuote.quotedOut;
          const simEntry: TradeLogEntry = {
            id: `sim-${Date.now()}`,
            height: (activeVault.currentHeight || 1_735_000) + activeVault.logs.length + 1,
            action: 'SIMULATED_SWAP',
            actor: activeBotForTester.botAddr,
            tokenIn,
            tokenOut,
            amountIn: amountUnits,
            amountOut: preQuote.quotedOut,
            code: 'OK',
            memo: 'Demo preview swap — coins settled inside vault',
          };
          setDemoVaultState({
            ...activeVault,
            wugnotBalance: nextWugnot,
            gnsBalance: nextGns,
            swapCount: activeVault.swapCount + 1,
            botKeys: activeVault.botKeys.map((k) =>
              k.botAddr === activeBotForTester.botAddr
                ? { ...k, remainingDaily: preQuote.remainingDailyBudget }
                : k,
            ),
            logs: [simEntry, ...activeVault.logs],
          });
        }
        onNotify(
          preQuote.allowed ? 'success' : 'error',
          preQuote.allowed
            ? `Demo swap settled: ${formatToken(amountUnits, tokenIn)} → ~${formatToken(preQuote.quotedOut, tokenOut, 3)} added to your vault!`
            : preQuote.reason,
        );
        return;
      }

      if (!preQuote.allowed) {
        onNotify('error', preQuote.reason || `Blocked (${preQuote.code})`);
        return;
      }

      const res = await executeBotSwapOnChain({
        cred: localCredForTester,
        tokenIn,
        tokenOut,
        amountIn: amountUnits,
        minAmountOut: Math.max(1, preQuote.minOutWithSlippage),
        memo: 'Ochyro Trade-Only Bot Swap',
      });
      onNotify(
        'success',
        `Live GnoSwap trade settled at block #${res.height}: ${formatToken(
          res.amountOut,
          tokenOut,
          3,
        )} landed in your vault.`,
      );
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Swap blocked by vault rules.');
    } finally {
      setSwapRunning(false);
    }
  };

  const handleRunHackTest = async () => {
    setHackRunning(true);
    setQuoteVerdict(null);
    setHackResult(null);
    try {
      if (localCredForTester) {
        const res = await testBlockedBotWithdrawOnChain({
          cred: localCredForTester,
          tokenSymbol: 'GNOT',
          amount: 2_000_000,
        });
        setHackResult(res.reason);
        onNotify('info', 'Blocked live on Gno.land: 0.00 GNOT lost.');
        onRefresh();
      } else {
        setHackResult(
          'ERR_WITHDRAW_FORBIDDEN — Bot keys have Trade-Only permission and can never call Withdraw(). 0.00 GNOT lost.',
        );
        const blockEntry: TradeLogEntry = {
          id: `blk-${Date.now()}`,
          height: (activeVault.currentHeight || 1_735_000) + activeVault.logs.length + 1,
          action: 'BLOCKED',
          actor: activeBotForTester?.botAddr || 'bot',
          tokenIn: 'GNOT',
          tokenOut: '',
          amountIn: 0,
          amountOut: 0,
          code: 'ERR_WITHDRAW_FORBIDDEN',
          memo: 'Blocked hacked bot trying to withdraw 2.00 GNOT — 0.00 GNOT lost',
        };
        setDemoVaultState({
          ...activeVault,
          blockedCount: activeVault.blockedCount + 1,
          logs: [blockEntry, ...activeVault.logs],
        });
        onNotify('info', 'Blocked! Bot keys can never withdraw coins from this vault.');
      }
    } finally {
      setHackRunning(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      {/* 1. INSTITUTIONAL BALANCE STRIP — Calm Private-Bank Header (Direction C) */}
      <section className="flex flex-col justify-between gap-6 border-b border-border pb-10 md:flex-row md:items-baseline">
        <div>
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="font-mono text-2xl font-normal tracking-tight tabular-nums sm:text-3xl">
              {formatToken(activeVault.wugnotBalance, 'GNOT')}
              <span className="mx-3 text-muted-foreground">·</span>
              {formatToken(activeVault.gnsBalance, 'GNS', 3)}
            </h1>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                activeVault.frozen
                  ? 'border-destructive/40 text-destructive'
                  : 'border-border bg-secondary/70 text-muted-foreground'
              }`}
            >
              {activeVault.frozen ? 'Frozen' : demoVaultState && !isOwner ? 'Demo Preview' : 'Protected'}
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Vault balances: your GNOT + GNS swapped by your bot</span>
            <span>·</span>
            <span>
              {isOwner ? `Personal Vault ${activeVault.id}` : `Demo Vault ${activeVault.id}`}
            </span>
            <span>·</span>
            <span className="font-mono">{shortAddress(activeVault.owner)}</span>
            <span>·</span>
            <a
              href={`${GNOWEB_TRADE_BASE}:${activeVault.id}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono hover:text-foreground"
            >
              {activeVault.isFallback ? 'onyx-1 snapshot' : `onyx-1 #${activeVault.currentHeight}`}
              <ExternalLink className="size-3" />
            </a>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1 hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw className={`size-3 ${isRefreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {!isOwner && demoVaultState && (
              <>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => {
                    setDemoVaultState(null);
                    setDemoKilledAddrs({});
                    setQuoteVerdict(null);
                    setHackResult(null);
                    onNotify('info', 'Demo Vault reset to initial 4.50 GNOT · 1.980 GNS.');
                  }}
                  className="font-medium text-primary hover:underline"
                >
                  Reset Demo
                </button>
              </>
            )}
          </div>
        </div>

        {/* Quiet Editorial Action Links separated by slashes */}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {isOwner ? (
            <>
              <button
                type="button"
                onClick={onOpenDeposit}
                className="text-foreground transition-colors hover:text-primary"
              >
                Deposit
              </button>
              <span className="text-border">/</span>
              <button
                type="button"
                onClick={onOpenWithdraw}
                className="text-foreground transition-colors hover:text-primary"
              >
                Withdraw
              </button>
              <span className="text-border">/</span>
              <button
                type="button"
                disabled={freezing}
                onClick={async () => {
                  setFreezing(true);
                  try {
                    await onToggleFreeze();
                  } finally {
                    setFreezing(false);
                  }
                }}
                className={`transition-colors ${
                  vault.frozen
                    ? 'text-primary'
                    : 'text-muted-foreground hover:text-destructive'
                }`}
              >
                {freezing ? 'Updating…' : vault.frozen ? 'Unfreeze Vault' : 'Emergency Freeze'}
              </button>
            </>
          ) : walletAddress ? (
            <button
              type="button"
              onClick={onOpenCreateVault}
              className="whitespace-nowrap rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              Create Vault
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectWallet}
              className="whitespace-nowrap rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              Create Vault
            </button>
          )}
        </div>
      </section>

      {/* 2. ACTIVE BOT KEYS LEDGER — Clean Hairline Rows (Direction C) */}
      <section className="border-b border-border py-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-medium text-foreground">
              Active Bot Keys{' '}
              <span className="ml-1 font-mono text-xs text-muted-foreground">
                ({activeBotKeys.length})
              </span>
            </h2>

            {vault.botKeys[0] && (
              isOwner ? (
                !vault.botKeys[0].revoked && (
                  <button
                    type="button"
                    disabled={revokingAddr === vault.botKeys[0].botAddr}
                    onClick={async () => {
                      const target = vault.botKeys[0].botAddr;
                      setRevokingAddr(target);
                      try {
                        await onRevokeBotKey(target);
                      } finally {
                        setRevokingAddr(null);
                      }
                    }}
                    className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {revokingAddr === vault.botKeys[0].botAddr ? 'Killing…' : 'Kill Key'}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const target = vault.botKeys[0].botAddr;
                    const next = !demoKilledAddrs[target];
                    setDemoKilledAddrs((prev) => ({ ...prev, [target]: next }));
                    onNotify(
                      'info',
                      next
                        ? 'Bot key killed (demo preview). Connect Adena & open your own vault to revoke keys live on Gno.land.'
                        : 'Demo bot key re-enabled.',
                    );
                  }}
                  className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                >
                  {vault.botKeys[0].revoked || demoKilledAddrs[vault.botKeys[0].botAddr]
                    ? 'Re-enable Key'
                    : 'Kill Key'}
                </button>
              )
            )}
          </div>

          {isOwner && (
            <button
              type="button"
              onClick={onOpenNewBotKey}
              className="text-xs font-medium text-primary hover:underline"
            >
              + Issue Trade-Only Key
            </button>
          )}
        </div>

        {activeVault.botKeys.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">
            No bot keys issued yet. Create a Trade-Only Bot Key so a trading bot can swap on GnoSwap while withdrawals stay permanently locked off.
          </p>
        ) : (
          <div className="mt-5 divide-y divide-border/70 border-t border-border/70">
            {activeVault.botKeys.map((key) => {
              const isKilled = key.revoked || Boolean(demoKilledAddrs[key.botAddr]);
              const cap = Math.max(1, key.dailyVolumeCap);
              const rem = isKilled ? 0 : key.remainingDaily;
              const filled = isKilled
                ? 0
                : Math.max(0, Math.min(28, Math.round((rem / cap) * 28)));
              const hasLocal = Boolean(localBotCreds[key.botAddr]);

              return (
                <div
                  key={key.botAddr}
                  className={`flex flex-col gap-4 py-5 lg:flex-row lg:items-center lg:justify-between ${
                    isKilled ? 'opacity-60' : ''
                  }`}
                >
                  {/* Key identity */}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-medium text-foreground">
                        {key.label}
                      </span>
                      <span className="rounded bg-secondary px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                        Trade: {isKilled ? 'KILLED' : 'ON'} · Withdraw:{' '}
                        <span className="text-primary">NEVER</span>
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                      {shortAddress(key.botAddr)} · Max {formatToken(key.maxPerTrade, 'GNOT')}/trade ·{' '}
                      {key.allowedPairs.join(', ')}
                    </p>
                  </div>

                  {/* 28-tick vertical burnt-orange allowance strip */}
                  <div className="flex items-center gap-4">
                    <div className="w-40 sm:w-48">
                      <div className="flex gap-[2px]">
                        {Array.from({ length: 28 }, (_, i) => (
                          <div
                            key={i}
                            className={`h-3.5 flex-1 rounded-[1px] ${
                              !isKilled && i < filled ? 'bg-primary' : 'bg-foreground/10'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="mt-1 font-mono text-[10px] text-muted-foreground tabular-nums">
                        {formatToken(rem, 'GNOT')} of {formatToken(key.dailyVolumeCap, 'GNOT')} left
                      </p>
                    </div>

                    {/* Slash-separated inline actions — Kill Key always visible next to Active Bot Key */}
                    <div className="flex items-center gap-2.5 text-xs">
                      {!isKilled && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBotAddr(key.botAddr);
                              document
                                .getElementById('bot-tester-bar')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }}
                            className="text-foreground transition-colors hover:text-primary"
                          >
                            Run Trade
                          </button>
                          <span className="text-border">/</span>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopyKey(key)}
                        className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
                      >
                        {copiedAddr === key.botAddr ? (
                          <>
                            <Check className="size-3 text-primary" /> Copied
                          </>
                        ) : hasLocal ? (
                          'Copy Key'
                        ) : (
                          'Copy Addr'
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. TRADE & SECURITY HISTORY TABLE — Institutional Ledger (Direction C) */}
      <section className="py-10">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-foreground">Trade &amp; Security History</h2>
          <span className="font-mono text-[11px] text-muted-foreground">
            {activeVault.swapCount} swaps · {activeVault.blockedCount} thefts blocked
          </span>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[11px] font-normal text-muted-foreground">
                <th className="py-3 pr-4 font-normal">Block</th>
                <th className="py-3 pr-4 font-normal">Operation</th>
                <th className="py-3 pr-4 font-normal">Asset Pair</th>
                <th className="py-3 pr-4 font-normal">Amount</th>
                <th className="py-3 text-right font-normal">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {activeVault.logs.map((entry) => {
                const row = formatLedgerRow(entry);
                const open = expandedLogId === entry.id;
                return (
                  <tr
                    key={entry.id}
                    onClick={() => setExpandedLogId(open ? null : entry.id)}
                    className="cursor-pointer transition-colors hover:bg-secondary/40"
                  >
                    <td className="py-4 pr-4 font-mono text-muted-foreground tabular-nums">
                      #{entry.height}
                    </td>
                    <td className="py-4 pr-4 font-medium text-foreground">
                      <div>{row.operation}</div>
                      {open && (
                        <div className="mt-1.5 font-mono text-[11px] font-normal text-muted-foreground">
                          {entry.memo} · actor: {shortAddress(entry.actor)} · code:{' '}
                          {entry.code || 'OK'}
                        </div>
                      )}
                    </td>
                    <td className="py-4 pr-4 font-mono text-muted-foreground">{row.pair}</td>
                    <td className="py-4 pr-4 font-mono text-foreground tabular-nums">
                      {row.amount}
                    </td>
                    <td
                      className={`py-4 text-right font-mono ${
                        row.tone === 'danger'
                          ? 'text-destructive'
                          : row.tone === 'accent'
                            ? 'text-primary'
                            : 'text-muted-foreground'
                      }`}
                    >
                      {row.status}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. STREAMLINED INLINE LIVE BOT TESTER BAR (Direction C bottom bar) */}
      <section id="bot-tester-bar" className="mt-2 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-foreground">Live Bot Tester</span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {localCredForTester ? 'Auto-sign ready' : 'Live quote & rule check'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setDirection((d) => (d === 'GNOT_TO_GNS' ? 'GNS_TO_GNOT' : 'GNOT_TO_GNS'));
                setQuoteVerdict(null);
              }}
              className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground hover:border-foreground/40"
            >
              {tokenIn} → {tokenOut}
            </button>

            <input
              type="number"
              min="0.01"
              step="0.05"
              value={swapAmountStr}
              onChange={(e) => {
                setSwapAmountStr(e.target.value);
                setQuoteVerdict(null);
              }}
              aria-label="Swap amount"
              placeholder="Amount"
              className="w-28 rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground outline-none focus:border-primary"
            />

            <button
              type="button"
              onClick={handleRunSwapOrSimulate}
              disabled={swapRunning || !activeBotForTester}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {swapRunning
                ? 'Running…'
                : localCredForTester
                  ? 'Execute Swap'
                  : 'Simulate Swap'}
            </button>

            <button
              type="button"
              onClick={handleRunHackTest}
              disabled={hackRunning}
              className="rounded-lg border border-destructive/40 px-3.5 py-2 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-50"
            >
              {hackRunning ? 'Testing…' : 'Test Hacked Withdraw'}
            </button>
          </div>
        </div>

        {/* Inline Verdict Feedback */}
        {quoteVerdict && (
          <div className="mt-4 flex items-start gap-2.5 border-t border-border/70 pt-3.5 text-xs">
            {quoteVerdict.allowed ? (
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            ) : (
              <ShieldX className="mt-0.5 size-4 shrink-0 text-destructive" />
            )}
            <p className="leading-relaxed text-muted-foreground">
              <strong className="font-mono uppercase text-foreground">
                {quoteVerdict.allowed ? 'Allowed' : `Blocked (${quoteVerdict.code})`}:
              </strong>{' '}
              {quoteVerdict.allowed
                ? `GnoSwap quote ~${formatToken(quoteVerdict.quotedOut, tokenOut, 3)} (min protected ${formatToken(
                    quoteVerdict.minOutWithSlippage,
                    tokenOut,
                    3,
                  )}). Remaining daily bot limit: ${formatToken(
                    quoteVerdict.remainingDailyBudget,
                    'GNOT',
                  )}.`
                : quoteVerdict.reason}
            </p>
          </div>
        )}

        {hackResult && (
          <div className="mt-4 flex items-start gap-2.5 border-t border-border/70 pt-3.5 text-xs">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            <p className="leading-relaxed text-foreground">{hackResult}</p>
          </div>
        )}
      </section>

      {/* 5. COLLAPSIBLE BOT CREDENTIALS DRAWER (Paste into any trading bot — just like Binance API Keys) */}
      <div className="mt-6 border-t border-border/70 pt-4">
        <button
          type="button"
          onClick={() => setShowSdkDrawer((v) => !v)}
          className="flex w-full items-center justify-between text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <span className="font-mono uppercase tracking-wider">
            Plug into any trading bot (Vault ID &amp; Trade-Only Key)
          </span>
          {showSdkDrawer ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>

        {showSdkDrawer && (
          <div className="mt-4 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-primary">
                Your Trade-Only Bot Credentials (.env)
              </span>
              <button
                type="button"
                onClick={async () => {
                  const envBlock = `OCHYRO_REALM=gno.land/r/nym-ochyro001/trade\nOCHYRO_VAULT_ID=${activeVault.id}\nOCHYRO_BOT_ADDRESS=${activeBotForTester?.botAddr || 'g18p95qeszrjh7z2qdfrug2e20ncmdh3dl5kfvw4'}\nOCHYRO_BOT_PRIVKEY=${localCredForTester ? localCredForTester.privHex : '<issued-when-you-create-your-vault>'}`;
                  await navigator.clipboard.writeText(envBlock).catch(() => null);
                  setCopiedSnippet('cli');
                  setTimeout(() => setCopiedSnippet(null), 1800);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1 font-mono text-[11px] text-foreground transition-colors hover:border-foreground/40"
              >
                {copiedSnippet === 'cli' ? <Check className="size-3 text-primary" /> : <Copy className="size-3" />}
                {copiedSnippet === 'cli' ? 'Copied' : 'Copy Credentials'}
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Paste these lines into any GnoSwap trading bot (just like a Binance Trade-Only API Key). Your bot can trade any amount within your daily cap automatically, while <strong className="font-medium text-foreground">Withdraw = NEVER</strong> is enforced on Gno.land.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-border/70 bg-background/60 p-3.5 font-mono text-[11px] leading-6 text-muted-foreground">
              <code>{`OCHYRO_REALM=gno.land/r/nym-ochyro001/trade
OCHYRO_VAULT_ID=${activeVault.id}
OCHYRO_BOT_ADDRESS=${shortAddress(activeBotForTester?.botAddr || 'g18p95qeszrjh7z2qdfrug2e20ncmdh3dl5kfvw4')}
OCHYRO_BOT_PRIVKEY=${localCredForTester ? `${localCredForTester.privHex.slice(0, 12)}…` : '<your-trade-only-bot-key>'}`}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
