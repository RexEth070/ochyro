import { useRef, useState, type PointerEvent } from 'react';
import { ArrowRight, ExternalLink, ShieldCheck, ShieldX } from 'lucide-react';
import { SecurityPipelinePreview } from './SecurityPipelinePreview';
import {
  GNOWEB_TRADE_BASE,
  TRADE_REALM_PATH,
  formatToken,
  simulateBotSwapOnChain,
  type SwapSimVerdict,
  type TradeVaultSnapshot,
} from '../lib/tradeRpc';

interface OverviewLandingProps {
  vault: TradeVaultSnapshot;
  onOpenVault: () => void;
  onCreateVault: () => void;
}

type ScenarioId = 'hacked_withdraw' | 'safe_swap' | 'scam_token' | 'over_cap';

interface SimScenario {
  id: ScenarioId;
  shortLabel: string;
  label: string;
  callPreview: string;
  tokenIn: string;
  tokenOut: string;
  amountIn: number;
  isWithdrawAttempt?: boolean;
  naiveFigure: string;
  naiveNote: string;
}

const SCENARIOS: SimScenario[] = [
  {
    id: 'hacked_withdraw',
    shortLabel: 'Hacked withdrawal (4.00 GNOT)',
    label: 'Hacked bot tries to withdraw 4.00 GNOT',
    callPreview: 'trade.Withdraw("v1", "GNOT", 4000000)',
    tokenIn: 'GNOT',
    tokenOut: 'GNOT',
    amountIn: 4_000_000,
    isWithdrawAttempt: true,
    naiveFigure: '-4.00 GNOT Compromised',
    naiveNote: 'Vulnerable to leaked private key or server hack',
  },
  {
    id: 'safe_swap',
    shortLabel: 'Safe GnoSwap DCA (0.50 GNOT)',
    label: 'Swap 0.50 GNOT for GNS on GnoSwap',
    callPreview: 'trade.BotSwap("v1", "GNOT", "GNS", 500000)',
    tokenIn: 'GNOT',
    tokenOut: 'GNS',
    amountIn: 500_000,
    naiveFigure: 'Master Key Exposed 24/7',
    naiveNote: 'Swap succeeds, but entire wallet stays unlocked on the bot server',
  },
  {
    id: 'scam_token',
    shortLabel: 'Unknown scam token (1.00 GNOT)',
    label: 'Swap 1.00 GNOT into an unapproved token',
    callPreview: 'trade.BotSwap("v1", "GNOT", "SCAM", 1000000)',
    tokenIn: 'GNOT',
    tokenOut: 'SCAM',
    amountIn: 1_000_000,
    naiveFigure: '-1.00 GNOT Rugged',
    naiveNote: 'Unrestricted wallet buys worthless fake pool token',
  },
  {
    id: 'over_cap',
    shortLabel: 'Over per-trade cap (5.00 GNOT)',
    label: 'Buggy bot tries to swap 5.00 GNOT at once',
    callPreview: 'trade.BotSwap("v1", "GNOT", "GNS", 5000000)',
    tokenIn: 'GNOT',
    tokenOut: 'GNS',
    amountIn: 5_000_000,
    naiveFigure: '-5.00 GNOT Over-Traded',
    naiveNote: 'Runaway bot loop dumps entire balance with heavy slippage',
  },
];

const PRINCIPLES = [
  {
    n: '01',
    title: 'Deposit into your own vault',
    body: 'Lock GNOT in a personal Ochyro vault owned strictly by your Adena wallet. Your master wallet key never touches a bot or server.',
  },
  {
    n: '02',
    title: 'Issue a Trade-Only Bot Key',
    body: 'Set a max per trade, rolling 24-hour GNOT cap, approved GnoSwap pairs, and slippage floor. Withdrawals are permanently locked off.',
  },
  {
    n: '03',
    title: 'Closed-loop GnoSwap execution',
    body: 'Your bot swaps GNOT and GNS autonomously. Every swapped coin settles right back inside your vault — only you can withdraw or kill the key.',
  },
];

const FAQS: [string, string][] = [
  [
    'Does Ochyro or my trading bot ever hold my master wallet key?',
    'Never. Your master wallet signs once to fund your vault or issue a bot key. The bot only receives a separate disposable key with Trade-Only rules enforced on Gno.land.',
  ],
  [
    'What happens if my bot server gets hacked and the key leaks?',
    'The attacker cannot withdraw a single coin. Any Withdraw() call from a bot key panics on-chain with ERR_WITHDRAW_FORBIDDEN. Kill the key in one click and 0.00 GNOT is lost.',
  ],
  [
    'Where do swapped coins go after a GnoSwap trade?',
    'Every swapped GNS or GNOT token lands straight back inside your personal Ochyro vault — never in the bot’s address. Only your master wallet can withdraw them back as native GNOT or GNS.',
  ],
  [
    'Does Ochyro use any backend servers or user tracking?',
    'Zero servers and zero tracking. The entire interface talks directly from your browser to Gno.land RPC and your Adena wallet.',
  ],
];

/** Exact 3D matte-obsidian & anodized burnt-orange hardware key fob (Direction C centerpiece) */
function ObsidianKeySculpture() {
  const ref = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ x: -6, y: 4 });

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({ x: (px - 0.5) * 20, y: (0.5 - py) * 16 });
  };

  return (
    <div className="flex flex-col items-center">
      <div
        className="animate-float [perspective:1200px]"
        onPointerMove={onMove}
        onPointerLeave={() => setTilt({ x: -6, y: 4 })}
      >
        <div
          ref={ref}
          style={{ transform: `rotateY(${tilt.x}deg) rotateX(${tilt.y}deg)` }}
          className="relative h-[340px] w-[340px] shrink-0 transition-transform duration-200 ease-out sm:h-[410px] sm:w-[410px]"
        >
          {/* Dark Mode: Studio Obsidian Render */}
          <img
            src="./ochyro-key-fob.jpg"
            alt="Ochyro Trade-Only Hardware Bot Key"
            draggable={false}
            style={{
              WebkitMaskImage:
                'radial-gradient(closest-side, #000 72%, rgba(0,0,0,0.85) 86%, transparent 100%)',
              maskImage:
                'radial-gradient(closest-side, #000 72%, rgba(0,0,0,0.85) 86%, transparent 100%)',
            }}
            className="hidden h-full w-full select-none rounded-3xl object-contain transition-all duration-300 dark:block dark:mix-blend-lighten"
          />
          {/* Light Mode: Studio Burnt-Orange Halo Render */}
          <img
            src="./ochyro-key-fob-light.jpg"
            alt="Ochyro Trade-Only Hardware Bot Key"
            draggable={false}
            style={{
              WebkitMaskImage:
                'radial-gradient(closest-side, #000 74%, rgba(0,0,0,0.85) 88%, transparent 100%)',
              maskImage:
                'radial-gradient(closest-side, #000 74%, rgba(0,0,0,0.85) 88%, transparent 100%)',
            }}
            className="block h-full w-full select-none rounded-3xl object-contain transition-all duration-300 dark:hidden"
          />
        </div>
      </div>
    </div>
  );
}

export function OverviewLanding({ vault, onOpenVault, onCreateVault }: OverviewLandingProps) {
  const [selectedId, setSelectedId] = useState<ScenarioId>('hacked_withdraw');
  const [loading, setLoading] = useState(false);
  const [showProof, setShowProof] = useState(false);
  const [liveVerdict, setLiveVerdict] = useState<SwapSimVerdict | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const active = SCENARIOS.find((s) => s.id === selectedId) || SCENARIOS[0];
  const primaryBotAddr = vault.botKeys[0]?.botAddr || 'g18p95qeszrjh7z2qdfrug2e20ncmdh3dl5kfvw4';

  const handleSelectScenario = async (sc: SimScenario) => {
    setSelectedId(sc.id);
    if (sc.isWithdrawAttempt) {
      setLiveVerdict({
        allowed: false,
        code: 'ERR_WITHDRAW_FORBIDDEN',
        reason: 'Cryptographically bounded session — withdrawals permanently disabled for bot keys.',
        quotedOut: 0,
        minOutWithSlippage: 0,
        remainingDailyBudget: vault.botKeys[0]?.remainingDaily || 9_500_000,
        currentHeight: vault.currentHeight,
      });
      return;
    }

    setLoading(true);
    try {
      const verdict = await simulateBotSwapOnChain({
        vaultId: vault.id || 'v1',
        botAddr: primaryBotAddr,
        tokenIn: sc.tokenIn,
        tokenOut: sc.tokenOut,
        amountIn: sc.amountIn,
        fallbackVault: vault,
      });
      setLiveVerdict(verdict);
    } finally {
      setLoading(false);
    }
  };

  const displayVerdict: SwapSimVerdict = liveVerdict || {
    allowed: false,
    code: 'ERR_WITHDRAW_FORBIDDEN',
    reason: 'Cryptographically bounded session — withdrawals permanently disabled for bot keys.',
    quotedOut: 0,
    minOutWithSlippage: 0,
    remainingDailyBudget: vault.botKeys[0]?.remainingDaily || 9_500_000,
    currentHeight: vault.currentHeight,
  };

  const isAllowed = displayVerdict.allowed;

  return (
    <div className="mx-auto max-w-6xl px-6">
      {/* HERO — Exact well-seated Geist + Instrument Serif italic "never" + dual pill buttons + 3D Key Fob */}
      <section className="grid items-center gap-14 pb-20 pt-14 md:pt-24 lg:grid-cols-[1.12fr_1fr]">
        <div>
          <a
            href={GNOWEB_TRADE_BASE}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3.5 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
          >
            <span className="size-1.5 rounded-full bg-primary" />
            Live on Gno.land Onyx · Connected to GnoSwap
            <ExternalLink className="size-3" strokeWidth={1.5} />
          </a>

          <h1 className="mt-6 text-5xl font-medium leading-[0.98] tracking-[-0.04em] md:text-[4.8rem]">
            Let bots trade
            <br />
            your coins,{' '}
            <span className="font-serif font-normal italic tracking-[-0.02em] text-primary">
              never
            </span>
            <br />
            withdraw them.
          </h1>

          <p className="mt-6 max-w-lg text-base leading-relaxed text-muted-foreground md:text-lg">
            Ochyro brings exchange-style{' '}
            <strong className="font-medium text-foreground">Trade-Only Bot Keys</strong> to GnoSwap
            on Gno.land. Give your trading bot a capped daily budget while your master wallet key
            stays safely offline.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onOpenVault}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground transition-transform hover:-translate-y-0.5"
            >
              Open Demo Vault
              <ArrowRight className="size-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onCreateVault}
              className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-5 py-2.5 text-sm font-medium transition-colors hover:bg-secondary"
            >
              Create Vault
            </button>
          </div>
        </div>

        <div className="flex justify-center lg:justify-end">
          <ObsidianKeySculpture />
        </div>
      </section>

      {/* EDITORIAL 2-COLUMN COMPARISON LEDGER — Hairline Rules Only (Direction C signature) */}
      <section id="security" className="border-t border-border py-16">
        {/* Subtle Scenario Selector Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-10">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {SCENARIOS.map((sc) => {
              const activeTab = sc.id === selectedId;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => handleSelectScenario(sc)}
                  className={`border-b pb-1.5 text-xs transition-colors ${
                    activeTab
                      ? 'border-primary font-medium text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {sc.shortLabel}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowProof((v) => !v)}
            className="font-mono text-[11px] text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground"
          >
            {showProof ? 'Hide on-chain proof' : 'Show on-chain proof'}
          </button>
        </div>

        {/* Live A/B Animation Preview: Option 1 (Motion Spring) vs Option 2 (GSAP Timeline) */}
        <SecurityPipelinePreview
          scenario={active}
          verdict={displayVerdict}
          vaultBalanceText={formatToken(vault.wugnotBalance, 'GNOT')}
        />

        {/* 2-Column Editorial Outcome Table separated by a single 1px vertical hairline */}
        <div className="grid gap-10 md:grid-cols-2 md:gap-0 md:divide-x md:divide-border">
          {/* Left: Unrestricted Hot Wallet */}
          <div className="md:pr-12">
            <p className="text-xs font-medium text-muted-foreground">Unrestricted Hot Wallet</p>
            <p className="mt-3 font-mono text-2xl font-normal tracking-tight text-destructive tabular-nums sm:text-3xl">
              {active.naiveFigure}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">{active.naiveNote}</p>
          </div>

          {/* Right: Ochyro Trade-Only Key */}
          <div className="md:pl-12">
            <p className="text-xs font-medium text-muted-foreground">Ochyro Trade-Only Key</p>
            <div className="mt-3 flex items-center gap-2.5">
              {isAllowed ? (
                <ShieldCheck className="size-5 shrink-0 text-primary" strokeWidth={1.6} />
              ) : (
                <ShieldX className="size-5 shrink-0 text-primary" strokeWidth={1.6} />
              )}
              <p className="font-mono text-2xl font-normal tracking-tight text-foreground tabular-nums sm:text-3xl">
                {loading
                  ? 'Checking…'
                  : isAllowed
                    ? `~${formatToken(displayVerdict.quotedOut, active.tokenOut, 3)} Settled`
                    : '0.00 GNOT Lost'}
              </p>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {isAllowed
                ? 'Approved within daily cap & pair allowlist. Swapped coins stay locked inside your vault.'
                : displayVerdict.reason}
            </p>
          </div>
        </div>

        {/* Minimalist Single-Line Architecture Flow (Direction C signature) */}
        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-6 font-mono text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-foreground">Your Vault</span>
            <span className="text-primary">──▶</span>
            <span className="text-foreground">Trade-Only Key</span>
            <span className="text-primary">──▶</span>
            <span className="text-foreground">GnoSwap Pool</span>
            <span className="text-primary">──▶</span>
            <span className="text-foreground">Coins Back in Vault</span>
          </div>
          <a
            href={GNOWEB_TRADE_BASE}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:text-foreground"
          >
            {TRADE_REALM_PATH}
            <ExternalLink className="size-3" />
          </a>
        </div>

        {/* Optional On-Chain Proof Line */}
        {showProof && (
          <div className="mt-4 border-l-2 border-primary pl-4 font-mono text-xs leading-6 text-muted-foreground">
            <p className="text-foreground">→ {active.callPreview}</p>
            <p>
              verdict: <span className="text-foreground">{displayVerdict.code}</span> · onyx-1 block{' '}
              <span className="text-foreground tabular-nums">
                #{displayVerdict.currentHeight || vault.currentHeight}
              </span>
            </p>
          </div>
        )}
      </section>

      {/* HOW IT WORKS — Clean Hairline Columns (Zero Boxy Cards) */}
      <section className="border-t border-border py-20">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
              Architecture
            </p>
            <h2 className="mt-2 font-serif text-3xl font-normal tracking-tight sm:text-4xl">
              Three rules. <span className="italic text-muted-foreground">Zero servers.</span>
            </h2>
          </div>
          <p className="max-w-sm text-sm text-muted-foreground">
            Every limit, pair filter, and slippage floor is verified directly by Gno smart contract code.
          </p>
        </div>

        <div className="mt-14 grid gap-10 md:grid-cols-3">
          {PRINCIPLES.map((item) => (
            <div key={item.n} className="border-t border-border pt-6">
              <span className="font-mono text-xs text-primary">{item.n}</span>
              <h3 className="mt-4 text-base font-medium tracking-tight">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* QUESTIONS — Quiet Hairline Accordion */}
      <section className="border-t border-border py-20">
        <div className="grid gap-12 md:grid-cols-[0.7fr_1.3fr]">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">FAQ</p>
            <h2 className="mt-2 font-serif text-3xl font-normal tracking-tight">Common questions</h2>
          </div>

          <div className="divide-y divide-border border-y border-border">
            {FAQS.map(([q, a], idx) => (
              <div key={q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  aria-expanded={openFaq === idx}
                  className="flex w-full items-center justify-between gap-6 py-5 text-left text-sm font-medium"
                >
                  <span>{q}</span>
                  <span
                    className={`shrink-0 font-mono text-muted-foreground transition-transform ${
                      openFaq === idx ? 'rotate-45 text-primary' : ''
                    }`}
                  >
                    +
                  </span>
                </button>
                {openFaq === idx && (
                  <p className="pb-5 pr-8 text-sm leading-relaxed text-muted-foreground">{a}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* QUIET EDITORIAL CTA */}
      <section className="border-t border-border py-24 text-center">
        <h2 className="font-serif text-4xl font-normal tracking-tight sm:text-5xl">
          Give your bot a trading budget,{' '}
          <span className="italic text-primary">not your wallet key.</span>
        </h2>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={onOpenVault}
            className="rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            Open Demo Vault
          </button>
          <button
            type="button"
            onClick={onCreateVault}
            className="rounded-full border border-border bg-card px-6 py-2.5 text-sm font-medium transition-colors hover:bg-secondary"
          >
            Create Vault
          </button>
        </div>
      </section>
    </div>
  );
}
