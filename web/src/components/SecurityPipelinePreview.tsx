import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ShieldCheck, ShieldX } from 'lucide-react';
import { formatToken, type SwapSimVerdict } from '../lib/tradeRpc';

export interface PipelineScenario {
  id: string;
  label: string;
  tokenIn: string;
  tokenOut: string;
  amountIn: number;
  isWithdrawAttempt?: boolean;
}

interface SecurityPipelinePreviewProps {
  scenario: PipelineScenario;
  verdict: SwapSimVerdict;
  vaultBalanceText: string;
}

/**
 * GSAP Choreographed 3-Beat Security Pipeline:
 * 1) Bot signs request -> 2) Ochyro Vault scans on-chain rules -> 3) Coins return to vault OR attack snaps shut.
 */
export function SecurityPipelinePreview({
  scenario,
  verdict,
  vaultBalanceText,
}: SecurityPipelinePreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<1 | 2 | 3>(1);
  const isAllowed = verdict.allowed;
  const targetTitle = scenario.isWithdrawAttempt
    ? 'Attacker Wallet'
    : scenario.id === 'scam_token'
      ? 'Unknown Scam Pool'
      : 'GnoSwap Pool';
  const quoteText = formatToken(verdict.quotedOut, scenario.tokenOut, 3);

  useEffect(() => {
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 0.85 });

      if (isAllowed) {
        tl.call(() => setPhase(1))
          .set('.gsap-packet', { x: 0, opacity: 0, scale: 0.85 })
          .set('.gsap-return', { x: 0, opacity: 0 })
          .set('.gsap-scan', { y: -24, opacity: 0 })
          .to('.gsap-packet', { opacity: 1, scale: 1, duration: 0.25 })
          .to('.gsap-packet', { x: 180, duration: 0.65, ease: 'power2.inOut' })
          .call(() => setPhase(2))
          .to('.gsap-scan', { opacity: 0.9, duration: 0.1 })
          .to('.gsap-scan', { y: 66, duration: 0.55, ease: 'power1.inOut' })
          .to('.gsap-scan', { opacity: 0, duration: 0.15 })
          .to('.gsap-packet', { x: 370, duration: 0.6, ease: 'power2.out' })
          .to('.gsap-packet', { opacity: 0, duration: 0.2 })
          .call(() => setPhase(3))
          .to('.gsap-return', { opacity: 1, duration: 0.2 })
          .to('.gsap-return', { x: -185, duration: 0.75, ease: 'power3.out' })
          .to('.gsap-vault-card', { scale: 1.02, duration: 0.18, yoyo: true, repeat: 1 })
          .to('.gsap-return', { opacity: 0, duration: 0.35, delay: 0.4 });
      } else {
        tl.call(() => setPhase(1))
          .set('.gsap-packet', { x: 0, opacity: 0, scale: 0.9 })
          .set('.gsap-wall', { scaleY: 0, opacity: 0 })
          .to('.gsap-packet', { opacity: 1, scale: 1, duration: 0.2 })
          .to('.gsap-packet', { x: 145, duration: 0.55, ease: 'power3.in' })
          .call(() => setPhase(2))
          .to('.gsap-wall', { scaleY: 1, opacity: 1, duration: 0.14, ease: 'back.out(2)' }, '-=0.1')
          .to('.gsap-vault-card', { x: 6, duration: 0.06, yoyo: true, repeat: 3, ease: 'none' })
          .to('.gsap-packet', { x: 96, duration: 0.32, ease: 'power2.out' }, '<')
          .call(() => setPhase(3))
          .to('.gsap-packet', { opacity: 0, duration: 0.4, delay: 0.7 })
          .to('.gsap-wall', { opacity: 0.35, duration: 0.3 }, '<');
      }
    }, containerRef);

    return () => ctx.revert();
  }, [isAllowed, scenario.id, verdict.code]);

  return (
    <div ref={containerRef} className="mb-10 rounded-xl border border-border bg-card/70 p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3.5">
        <div className="flex items-center gap-2.5">
          <span
            className={`size-1.5 rounded-full ${isAllowed ? 'bg-primary' : 'bg-destructive'}`}
          />
          <span className="font-mono text-[11px] uppercase tracking-wider text-foreground">
            {isAllowed ? 'Approved · Closed-Loop Swap' : `Blocked · ${verdict.code}`}
          </span>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          {scenario.label}
        </span>
      </div>

      <div className="grid items-center gap-4 md:grid-cols-[1fr_1.15fr_1fr] md:gap-8">
        {/* NODE 1 */}
        <div
          className={`rounded-xl border bg-background p-4 transition-colors ${
            phase === 1 ? 'border-foreground/50' : 'border-border'
          }`}
        >
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            01 · Request
          </p>
          <p className="mt-1 text-sm font-semibold text-foreground">
            {scenario.isWithdrawAttempt ? 'Hacked Bot Key' : 'Trading Bot Key'}
          </p>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            {scenario.isWithdrawAttempt
              ? 'Withdraw(4.00 GNOT)'
              : `BotSwap(${(scenario.amountIn / 1_000_000).toFixed(2)} ${scenario.tokenIn})`}
          </p>
        </div>

        {/* NODE 2: Vault with GSAP Vertical Scanner Bar or Armor Wall */}
        <div
          className={`gsap-vault-card relative overflow-hidden rounded-xl border bg-background p-4 ${
            phase >= 2
              ? isAllowed
                ? 'border-primary'
                : 'border-destructive'
              : 'border-border'
          }`}
        >
          {isAllowed && (
            <div
              aria-hidden
              className="gsap-scan pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-primary shadow-[0_0_12px_hsl(var(--primary))]"
            />
          )}
          {!isAllowed && (
            <div
              aria-hidden
              className="gsap-wall pointer-events-none absolute inset-y-2 left-0 w-1 origin-center rounded-r bg-destructive"
            />
          )}

          <div className="flex items-center justify-between">
            <p
              className={`font-mono text-[10px] uppercase tracking-wider ${
                isAllowed ? 'text-primary' : 'text-destructive'
              }`}
            >
              02 · Ochyro Rule Engine
            </p>
            {isAllowed ? (
              <ShieldCheck className="size-4 text-primary" />
            ) : (
              <ShieldX className="size-4 text-destructive" />
            )}
          </div>
          <p className="mt-1 text-sm font-semibold text-foreground">
            Ochyro Vault ({vaultBalanceText})
          </p>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            {phase === 1
              ? 'Listening for signed call…'
              : phase === 2
                ? isAllowed
                  ? 'Scanning cap & pair allowlist…'
                  : `LOCKED · ${verdict.code}`
                : isAllowed
                  ? `Settled +${quoteText} inside vault`
                  : 'Attack rejected · 0.00 GNOT lost'}
          </p>
        </div>

        {/* NODE 3 */}
        <div
          className={`rounded-xl border bg-background p-4 transition-opacity ${
            isAllowed ? 'border-border opacity-100' : 'border-border opacity-45'
          }`}
        >
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            03 · Settlement
          </p>
          <p className="mt-1 text-sm font-semibold text-foreground">{targetTitle}</p>
          <p
            className={`mt-1 font-mono text-[11px] ${
              isAllowed ? 'text-primary' : 'text-muted-foreground'
            }`}
          >
            {isAllowed ? `Swaps → ~${quoteText}` : 'Receives 0.00 GNOT'}
          </p>
        </div>
      </div>

      {/* GSAP Animated Packet Rail */}
      <div className="relative mt-4 flex h-10 items-center overflow-hidden rounded-lg border border-border/70 bg-background/70 px-4">
        <div className="h-px w-full bg-border" />
        <div
          className={`gsap-packet absolute left-6 flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-medium ${
            isAllowed
              ? 'bg-primary text-primary-foreground'
              : 'bg-destructive text-destructive-foreground'
          }`}
        >
          {scenario.isWithdrawAttempt
            ? 'Withdraw 4.00 GNOT'
            : `${(scenario.amountIn / 1_000_000).toFixed(2)} ${scenario.tokenIn}`}
        </div>
        {isAllowed && (
          <div className="gsap-return absolute right-10 rounded-full border border-primary bg-background px-2.5 py-0.5 font-mono text-[10px] font-medium text-primary">
            ↺ +{quoteText} → Vault
          </div>
        )}
      </div>

      {/* Choreographed 3-Beat Status Strip */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
        <span className={phase === 1 ? 'text-foreground' : ''}>1. Bot signs request</span>
        <span>→</span>
        <span className={phase === 2 ? (isAllowed ? 'text-primary' : 'text-destructive') : ''}>
          2. Ochyro checks on-chain rules
        </span>
        <span>→</span>
        <span className={phase === 3 ? (isAllowed ? 'text-primary' : 'text-destructive') : ''}>
          {isAllowed ? '3. Swapped coins return to vault' : '3. Blocked · 0.00 GNOT lost'}
        </span>
      </div>
    </div>
  );
}
