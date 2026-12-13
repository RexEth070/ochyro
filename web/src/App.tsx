import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Moon,
  RefreshCw,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { OchyroLogo } from './components/OchyroLogo';
import { OverviewLanding } from './components/OverviewLanding';
import { LiveVaultView } from './components/LiveVaultView';
import {
  GNOWEB_TRADE_BASE,
  VERIFIED_TRADE_V1_FALLBACK,
  fetchTradeVault,
  findTradeVaultForOwner,
  formatToken,
  shortAddress,
  type TradeVaultSnapshot,
} from './lib/tradeRpc';
import {
  BOT_KEY_GAS_STAMP_UGNOT,
  generateTradeBotKey,
  loadLocalBotCredentials,
  saveLocalBotCredential,
  type LocalBotCredential,
} from './lib/botSigner';
import {
  AdenaDiagnosticError,
  callTradeVaultOwnerAction,
  clearCachedAdenaAddress,
  connectAdena,
  createTradeVaultInAdena,
  depositToTradeVaultInAdena,
  grantTradeBotKeyInAdena,
  withdrawFromTradeVaultInAdena,
} from './lib/adena';

type ViewMode = 'overview' | 'vault';

interface ToastState {
  kind: 'success' | 'error' | 'info';
  msg: string;
}

export default function App() {
  const [view, setView] = useState<ViewMode>('overview');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    const saved = window.localStorage.getItem('ochyro_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [vault, setVault] = useState<TradeVaultSnapshot>(VERIFIED_TRADE_V1_FALLBACK);
  const [activeVaultId, setActiveVaultId] = useState<string>('v1');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [adenaDiag, setAdenaDiag] = useState<AdenaDiagnosticError | null>(null);
  const [localBotCreds, setLocalBotCreds] = useState<Record<string, LocalBotCredential>>(() =>
    loadLocalBotCredentials(),
  );

  const [toast, setToast] = useState<ToastState | null>(null);

  // Modals
  const [showCreateVault, setShowCreateVault] = useState(false);
  const [createLabel, setCreateLabel] = useState('My GnoSwap Bot Vault');
  const [createDepositGnot, setCreateDepositGnot] = useState('5');
  const [submitting, setSubmitting] = useState(false);

  const [showDeposit, setShowDeposit] = useState(false);
  const [depositGnot, setDepositGnot] = useState('2');

  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawToken, setWithdrawToken] = useState<'GNOT' | 'GNS'>('GNOT');
  const [withdrawAmount, setWithdrawAmount] = useState('1');

  const [showNewBotKey, setShowNewBotKey] = useState(false);
  const [botLabel, setBotLabel] = useState('GnoSwap DCA Bot');
  const [botDailyCap, setBotDailyCap] = useState('10');
  const [botMaxPerTrade, setBotMaxPerTrade] = useState('2');
  const [botSlippagePct, setBotSlippagePct] = useState('2');
  const [botPairs, setBotPairs] = useState<string[]>(['GNOT/GNS', 'GNS/GNOT']);
  const [createdCred, setCreatedCred] = useState<LocalBotCredential | null>(null);
  const [copiedNewKey, setCopiedNewKey] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('ochyro_theme', theme);
  }, [theme]);

  const notify = useCallback((kind: 'success' | 'error' | 'info', msg: string) => {
    setToast({ kind, msg });
    window.setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 5200);
  }, []);

  const refreshVault = useCallback(
    async (vaultIdToLoad = activeVaultId) => {
      setIsRefreshing(true);
      try {
        const snap = await fetchTradeVault(vaultIdToLoad);
        setVault(snap);
      } finally {
        setIsRefreshing(false);
      }
    },
    [activeVaultId],
  );

  useEffect(() => {
    refreshVault(activeVaultId);
  }, [activeVaultId, refreshVault]);

  const handleConnectWallet = async () => {
    setConnecting(true);
    setAdenaDiag(null);
    try {
      const { address } = await connectAdena();
      setWalletAddress(address);
      const personalVault = await findTradeVaultForOwner(address);
      if (personalVault) {
        setActiveVaultId(personalVault.id);
        setVault(personalVault);
        notify('success', `Connected ${shortAddress(address)} · Loaded your Vault ${personalVault.id}.`);
      } else {
        notify('success', `Connected ${shortAddress(address)} on Gno.land Onyx!`);
      }
    } catch (err) {
      if (err instanceof AdenaDiagnosticError) {
        setAdenaDiag(err);
      } else {
        notify('error', err instanceof Error ? err.message : 'Could not connect Adena wallet.');
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectWallet = () => {
    clearCachedAdenaAddress();
    setWalletAddress(null);
    setActiveVaultId('v1');
    notify('info', 'Wallet disconnected.');
  };

  const isOwner = Boolean(
    walletAddress && vault.owner && walletAddress.toLowerCase() === vault.owner.toLowerCase(),
  );

  const handleCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress) return;
    const depositUgnot = Math.max(0, Math.round((Number.parseFloat(createDepositGnot) || 0) * 1_000_000));
    setSubmitting(true);
    try {
      await createTradeVaultInAdena({
        caller: walletAddress,
        label: createLabel.trim() || 'My GnoSwap Bot Vault',
        depositUgnot,
      });
      setShowCreateVault(false);
      notify('success', 'Your personal Ochyro Trading Vault is live! Loading it now…');
      // Wait briefly for block inclusion then locate the new vault
      window.setTimeout(async () => {
        const found = await findTradeVaultForOwner(walletAddress);
        if (found) {
          setActiveVaultId(found.id);
          setVault(found);
        } else {
          await refreshVault(activeVaultId);
        }
      }, 2800);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create vault.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress) return;
    const amt = Math.round((Number.parseFloat(depositGnot) || 0) * 1_000_000);
    if (amt <= 0) {
      notify('error', 'Enter a GNOT amount greater than 0.');
      return;
    }
    setSubmitting(true);
    try {
      await depositToTradeVaultInAdena({
        caller: walletAddress,
        vaultId: vault.id,
        depositUgnot: amt,
      });
      setShowDeposit(false);
      notify('success', `Deposited ${formatToken(amt, 'GNOT')} into Vault ${vault.id}!`);
      window.setTimeout(() => refreshVault(vault.id), 2500);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Deposit failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress) return;
    const amt = Math.round((Number.parseFloat(withdrawAmount) || 0) * 1_000_000);
    if (amt <= 0) {
      notify('error', 'Enter an amount greater than 0.');
      return;
    }
    setSubmitting(true);
    try {
      await withdrawFromTradeVaultInAdena({
        caller: walletAddress,
        vaultId: vault.id,
        tokenSymbol: withdrawToken,
        amount: amt,
      });
      setShowWithdraw(false);
      notify(
        'success',
        `Withdrew ${formatToken(amt, withdrawToken)} straight back to your master wallet!`,
      );
      window.setTimeout(() => refreshVault(vault.id), 2500);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Withdrawal failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateBotKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress) return;
    const dailyUgnot = Math.max(100_000, Math.round((Number.parseFloat(botDailyCap) || 10) * 1_000_000));
    const maxTradeUgnot = Math.max(
      100_000,
      Math.min(dailyUgnot, Math.round((Number.parseFloat(botMaxPerTrade) || 2) * 1_000_000)),
    );
    const slippageBps = Math.max(10, Math.min(2000, Math.round((Number.parseFloat(botSlippagePct) || 2) * 100)));
    const pairsCsv = botPairs.length > 0 ? botPairs.join(',') : 'GNOT/GNS';

    setSubmitting(true);
    try {
      const generated = generateTradeBotKey();
      const expiresAtHeight = (vault.currentHeight || 1_735_000) + 520_000; // ~30 days
      await grantTradeBotKeyInAdena({
        caller: walletAddress,
        vaultId: vault.id,
        botAddr: generated.address,
        label: botLabel.trim() || 'GnoSwap Bot',
        maxPerTradeUgnot: maxTradeUgnot,
        dailyCapUgnot: dailyUgnot,
        maxSlippageBps: slippageBps,
        expiresAtHeight,
        allowedPairsCsv: pairsCsv,
        includeGasStamp: true,
      });

      const cred: LocalBotCredential = {
        vaultId: vault.id,
        botAddr: generated.address,
        privHex: generated.privHex,
        label: botLabel.trim() || 'GnoSwap Bot',
        createdAt: Date.now(),
      };
      saveLocalBotCredential(cred);
      setLocalBotCreds(loadLocalBotCredentials());
      setCreatedCred(cred);
      notify('success', 'Trade-Only Bot Key is live! Withdrawals are permanently locked off.');
      window.setTimeout(() => refreshVault(vault.id), 2500);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create Bot Key.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeBotKey = async (botAddr: string) => {
    if (!walletAddress) return;
    try {
      await callTradeVaultOwnerAction({
        caller: walletAddress,
        func: 'RevokeBotKey',
        args: [vault.id, botAddr],
      });
      notify('success', 'Bot key killed immediately on Gno.land.');
      window.setTimeout(() => refreshVault(vault.id), 2500);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not kill bot key.');
    }
  };

  const handleToggleFreeze = async () => {
    if (!walletAddress) return;
    try {
      await callTradeVaultOwnerAction({
        caller: walletAddress,
        func: vault.frozen ? 'UnfreezeVault' : 'FreezeVault',
        args: [vault.id],
      });
      notify(
        'success',
        vault.frozen ? 'Vault unfrozen — bot trading resumed.' : 'Emergency freeze active — all bots paused.',
      );
      window.setTimeout(() => refreshVault(vault.id), 2500);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update vault freeze state.');
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Whisper-Quiet Editorial Top Navigation (Direction C) */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-6">
          {/* Brand: Custom Octagonal Logo + Instrument Serif Wordmark */}
          <button
            type="button"
            onClick={() => setView('overview')}
            className="flex items-center gap-2.5 text-left"
          >
            <OchyroLogo className="size-6" />
            <span className="font-serif text-xl tracking-tight">Ochyro</span>
          </button>

          {/* Clean Editorial Underline Tabs (No bulky pill box) */}
          <nav className="flex h-full items-center gap-8">
            <button
              type="button"
              onClick={() => setView('overview')}
              className={`relative flex h-full items-center text-xs transition-colors ${
                view === 'overview'
                  ? 'font-medium text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Overview
              {view === 'overview' && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-primary" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setView('vault')}
              className={`relative flex h-full items-center text-xs transition-colors ${
                view === 'vault'
                  ? 'font-medium text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {isOwner ? 'My Vault' : 'Demo Vault'}
              {view === 'vault' && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-primary" />
              )}
            </button>
          </nav>

          {/* Right Controls: Quiet Theme Toggle + Monochrome Adena Pill */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle light and dark theme"
              className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
            >
              {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
            </button>

            {walletAddress ? (
              <button
                type="button"
                onClick={handleDisconnectWallet}
                title="Click to disconnect Adena wallet"
                className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary/70 px-3.5 py-1.5 font-mono text-[11px] text-foreground transition-colors hover:border-foreground/30"
              >
                <span className="size-1.5 rounded-full bg-primary" />
                Adena · {shortAddress(walletAddress)}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleConnectWallet}
                disabled={connecting}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/40 disabled:opacity-60"
              >
                <Wallet className="size-3" />
                {connecting ? 'Connecting…' : 'Connect Adena'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main>
        {view === 'overview' ? (
          <OverviewLanding
            vault={vault}
            onOpenVault={() => setView('vault')}
            onCreateVault={() => {
              if (walletAddress) {
                setView('vault');
                setShowCreateVault(true);
              } else {
                handleConnectWallet();
              }
            }}
          />
        ) : (
          <LiveVaultView
            vault={vault}
            walletAddress={walletAddress}
            isOwner={isOwner}
            isRefreshing={isRefreshing}
            localBotCreds={localBotCreds}
            onRefresh={() => refreshVault(activeVaultId)}
            onConnectWallet={handleConnectWallet}
            onOpenCreateVault={() => setShowCreateVault(true)}
            onOpenDeposit={() => setShowDeposit(true)}
            onOpenWithdraw={() => setShowWithdraw(true)}
            onOpenNewBotKey={() => {
              setCreatedCred(null);
              setShowNewBotKey(true);
            }}
            onRevokeBotKey={handleRevokeBotKey}
            onToggleFreeze={handleToggleFreeze}
            onNotify={notify}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-6 py-7 text-xs text-muted-foreground sm:flex-row">
          <span className="flex items-center gap-2">
            <OchyroLogo className="size-5" />
            Ochyro · Trade-Only Bot Keys for GnoSwap on Gno.land
          </span>
          <a
            href={GNOWEB_TRADE_BASE}
            target="_blank"
            rel="noreferrer"
            className="font-mono hover:text-foreground"
          >
            gno.land/r/nym-ochyro001/trade
          </a>
        </div>
      </footer>

      {/* Toast Banner */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md rounded-2xl border border-border bg-card px-4 py-3 text-sm shadow-lg">
          <div className="flex items-start gap-3">
            <span
              className={`mt-1.5 size-2 shrink-0 rounded-full ${
                toast.kind === 'error' ? 'bg-destructive' : 'bg-primary'
              }`}
            />
            <p className="leading-snug text-foreground">{toast.msg}</p>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Modal: Open Personal Vault */}
      {showCreateVault && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Open your personal vault</h2>
              <button type="button" onClick={() => setShowCreateVault(false)}>
                <X className="size-4 text-muted-foreground" />
              </button>
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Only your Adena wallet can withdraw coins from this vault. Bots can only trade inside it.
            </p>
            <form onSubmit={handleCreateVault} className="mt-5 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Vault Name
                </label>
                <input
                  type="text"
                  required
                  value={createLabel}
                  onChange={(e) => setCreateLabel(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Starting Deposit (GNOT)
                </label>
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  required
                  value={createDepositGnot}
                  onChange={(e) => setCreateDepositGnot(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 font-mono text-sm outline-none focus:border-primary"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-full bg-primary py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                {submitting ? 'Confirm in Adena…' : 'Create Vault on Gno.land'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Deposit GNOT */}
      {showDeposit && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Deposit GNOT into Vault {vault.id}</h2>
              <button type="button" onClick={() => setShowDeposit(false)}>
                <X className="size-4 text-muted-foreground" />
              </button>
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Adds GNOT to your vault balance so your Trade-Only Bot Keys can swap on GnoSwap.
            </p>
            <form onSubmit={handleDeposit} className="mt-5 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Amount (GNOT)
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="0.5"
                  required
                  value={depositGnot}
                  onChange={(e) => setDepositGnot(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 font-mono text-sm outline-none focus:border-primary"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-full bg-primary py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                {submitting ? 'Confirm in Adena…' : 'Deposit GNOT'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Owner-Only Withdraw */}
      {showWithdraw && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Withdraw to your master wallet</h2>
              <button type="button" onClick={() => setShowWithdraw(false)}>
                <X className="size-4 text-muted-foreground" />
              </button>
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Only you (the vault owner) can withdraw GNOT or swapped GNS back to your Adena wallet.
            </p>
            <form onSubmit={handleWithdraw} className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {(['GNOT', 'GNS'] as const).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => setWithdrawToken(sym)}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                      withdrawToken === sym
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-background'
                    }`}
                  >
                    {sym} (
                    {sym === 'GNOT'
                      ? formatToken(vault.wugnotBalance, 'GNOT')
                      : formatToken(vault.gnsBalance, 'GNS', 3)}
                    )
                  </button>
                ))}
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Amount ({withdrawToken})
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.1"
                  required
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 font-mono text-sm outline-none focus:border-primary"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-full bg-foreground py-2.5 text-sm font-medium text-background disabled:opacity-50"
              >
                {submitting ? 'Confirm in Adena…' : `Withdraw ${withdrawToken}`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Create Trade-Only Bot Key */}
      {showNewBotKey && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <KeyRound className="size-4 text-primary" />
                {createdCred ? 'Your Trade-Only Bot Key is ready' : 'Create Trade-Only Bot Key'}
              </h2>
              <button type="button" onClick={() => setShowNewBotKey(false)}>
                <X className="size-4 text-muted-foreground" />
              </button>
            </div>

            {createdCred ? (
              <div className="mt-4 space-y-4">
                <p className="text-sm text-muted-foreground">
                  This key can <strong>trade on GnoSwap</strong> within your daily cap and can{' '}
                  <strong>never withdraw</strong> your coins. It is also saved in this browser so you can test live swaps right now!
                </p>
                <div className="rounded-xl border border-border bg-background p-3.5 font-mono text-[11px] leading-5">
                  <p>OCHYRO_VAULT_ID={createdCred.vaultId}</p>
                  <p className="truncate">OCHYRO_BOT_ADDRESS={createdCred.botAddr}</p>
                  <p className="truncate text-primary">OCHYRO_BOT_PRIVKEY={createdCred.privHex}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard
                        .writeText(
                          `OCHYRO_VAULT_ID=${createdCred.vaultId}\nOCHYRO_BOT_ADDRESS=${createdCred.botAddr}\nOCHYRO_BOT_PRIVKEY=${createdCred.privHex}`,
                        )
                        .catch(() => null);
                      setCopiedNewKey(true);
                      setTimeout(() => setCopiedNewKey(false), 2000);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-primary py-2.5 text-xs font-medium text-primary-foreground"
                  >
                    {copiedNewKey ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    {copiedNewKey ? 'Copied!' : 'Copy Bot Key'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewBotKey(false)}
                    className="rounded-full border border-border px-5 py-2.5 text-xs font-medium"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateBotKey} className="mt-4 space-y-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  We generate a fresh disposable key inside your browser and include{' '}
                  {formatToken(BOT_KEY_GAS_STAMP_UGNOT, 'GNOT')} for network gas so your bot can trade 24/7 without asking your master wallet.
                </p>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Bot Name
                  </label>
                  <input
                    type="text"
                    required
                    value={botLabel}
                    onChange={(e) => setBotLabel(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-sm outline-none focus:border-primary"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                      Daily Cap (GNOT)
                    </label>
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      value={botDailyCap}
                      onChange={(e) => setBotDailyCap(e.target.value)}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                      Max / Trade
                    </label>
                    <input
                      type="number"
                      min="0.1"
                      step="0.5"
                      value={botMaxPerTrade}
                      onChange={(e) => setBotMaxPerTrade(e.target.value)}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                      Max Slippage %
                    </label>
                    <input
                      type="number"
                      min="0.1"
                      max="10"
                      step="0.5"
                      value={botSlippagePct}
                      onChange={(e) => setBotSlippagePct(e.target.value)}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Approved GnoSwap Pairs
                  </label>
                  <div className="flex gap-2">
                    {['GNOT/GNS', 'GNS/GNOT'].map((pair) => {
                      const active = botPairs.includes(pair);
                      return (
                        <button
                          key={pair}
                          type="button"
                          onClick={() =>
                            setBotPairs((prev) =>
                              prev.includes(pair)
                                ? prev.length > 1
                                  ? prev.filter((p) => p !== pair)
                                  : prev
                                : [...prev, pair],
                            )
                          }
                          className={`rounded-full border px-3.5 py-1.5 font-mono text-xs ${
                            active
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border bg-background text-muted-foreground'
                          }`}
                        >
                          {pair}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-full bg-primary py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
                >
                  {submitting ? 'Confirm in Adena…' : 'Create Trade-Only Bot Key'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal: Adena Diagnostic Helper */}
      {adenaDiag && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Adena Wallet Connection</h2>
              <button type="button" onClick={() => setAdenaDiag(null)}>
                <X className="size-4 text-muted-foreground" />
              </button>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {adenaDiag.message}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setAdenaDiag(null);
                  handleConnectWallet();
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground"
              >
                <RefreshCw className="size-3.5" />
                Try Again
              </button>
              <button
                type="button"
                onClick={() => setAdenaDiag(null)}
                className="rounded-full border border-border px-4 py-2 text-xs font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
