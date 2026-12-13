import {
  DEFAULT_CHAIN_ID,
  FALLBACK_RPC_URL,
  TRADE_REALM_PATH,
  WUGNOT_REALM_PATH,
} from './tradeRpc';
import { BOT_KEY_GAS_STAMP_UGNOT, deriveRealmAddress } from './botSigner';

interface AdenaResponse<T = unknown> {
  code: number;
  status: string;
  type: string;
  message: string;
  data: T;
}

interface AdenaAccountData {
  address: string;
  chainId: string;
  status: string;
}

interface AdenaNetworkConfig {
  chainId: string;
  chainName: string;
  rpcUrl: string;
}

type AdenaContractMsg =
  | {
      type: '/vm.m_call';
      value: {
        caller: string;
        send: string;
        max_deposit?: string;
        pkg_path: string;
        func: string;
        args: string[];
      };
    }
  | {
      type: '/bank.MsgSend';
      value: {
        from_address: string;
        to_address: string;
        amount: string;
      };
    };

interface AdenaProvider {
  version?: string;
  AddEstablish: (name: string, chainIds?: string | string[]) => Promise<AdenaResponse>;
  GetAccount: () => Promise<AdenaResponse<AdenaAccountData>>;
  SwitchNetwork?: (chainId: string) => Promise<AdenaResponse>;
  AddNetwork?: (network: AdenaNetworkConfig) => Promise<AdenaResponse>;
  On?: (eventName: string, callback: (val: string) => void) => void;
  DoContract: (params: {
    messages: AdenaContractMsg[];
    gasFee?: number;
    gasWanted?: number;
    memo?: string;
    networkInfo?: {
      chainId: string;
      rpcUrl: string;
    };
  }) => Promise<AdenaResponse<{ hash?: string }>>;
}

declare global {
  interface Window {
    adena?: AdenaProvider;
  }
}

export type AdenaDiagnosticReason =
  | 'NOT_INSTALLED'
  | 'NO_ACCOUNT'
  | 'LOCKED'
  | 'STALE_TAB'
  | 'REJECTED';

export class AdenaDiagnosticError extends Error {
  reason: AdenaDiagnosticReason;
  adenaVersion?: string;

  constructor(reason: AdenaDiagnosticReason, message: string, adenaVersion?: string) {
    super(message);
    this.name = 'AdenaDiagnosticError';
    this.reason = reason;
    this.adenaVersion = adenaVersion;
  }
}

const CACHED_ADDR_KEY = 'ochyro_adena_addr';

export function getCachedAdenaAddress(): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(CACHED_ADDR_KEY) : null;
  } catch {
    return null;
  }
}

function setCachedAdenaAddress(addr: string): void {
  try {
    if (typeof window !== 'undefined' && addr) {
      window.localStorage.setItem(CACHED_ADDR_KEY, addr);
    }
  } catch {
    // ignore
  }
}

export function clearCachedAdenaAddress(): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(CACHED_ADDR_KEY);
    }
  } catch {
    // ignore
  }
}

async function waitForAdena(timeoutMs = 900): Promise<AdenaProvider | null> {
  if (typeof window === 'undefined') return null;
  if (window.adena) return window.adena;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await new Promise((r) => window.setTimeout(r, 100));
    if (window.adena) return window.adena;
  }
  return null;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | 'TIMEOUT'> {
  return Promise.race([
    promise,
    new Promise<'TIMEOUT'>((resolve) => window.setTimeout(() => resolve('TIMEOUT'), ms)),
  ]);
}

async function getAccountWithRetry(
  adena: AdenaProvider,
  attempts = 2,
): Promise<AdenaResponse<AdenaAccountData> | 'TIMEOUT'> {
  let lastRes: AdenaResponse<AdenaAccountData> | 'TIMEOUT' = 'TIMEOUT';
  for (let i = 0; i < attempts; i++) {
    const res = await withTimeout(adena.GetAccount(), 6000);
    lastRes = res;
    if (res === 'TIMEOUT') continue;
    const isNetTimeout =
      res.status === 'failure' &&
      /NETWORK_TIMEOUT|timed?\s*out|fetch|network/i.test(`${res.type} ${res.message}`);
    if (!isNetTimeout) return res;
    await new Promise((r) => window.setTimeout(r, 500));
  }
  return lastRes;
}

async function ensureOnyxNetwork(adena: AdenaProvider, currentChainId?: string): Promise<void> {
  if (currentChainId === DEFAULT_CHAIN_ID || !adena.SwitchNetwork) return;
  const sw = await adena.SwitchNetwork(DEFAULT_CHAIN_ID).catch(() => null);
  if (!sw) return;
  if (
    sw.status === 'failure' &&
    (sw.type === 'UNADDED_NETWORK' || /unadded|not.*exist/i.test(`${sw.type} ${sw.message}`)) &&
    adena.AddNetwork
  ) {
    const added = await adena
      .AddNetwork({
        chainId: DEFAULT_CHAIN_ID,
        chainName: 'Gno.land Onyx Testnet',
        rpcUrl: FALLBACK_RPC_URL,
      })
      .catch(() => null);
    if (added && (added.status === 'success' || added.type === 'NETWORK_ALREADY_EXISTS')) {
      await adena.SwitchNetwork(DEFAULT_CHAIN_ID).catch(() => null);
    }
  }
}

export async function connectAdena(): Promise<{ address: string; chainId: string }> {
  const adena = await waitForAdena();
  if (!adena) {
    throw new AdenaDiagnosticError(
      'NOT_INSTALLED',
      'Adena browser extension was not found in this browser tab. Make sure Adena is enabled in Chrome.',
    );
  }

  // Always call AddEstablish FIRST so the Adena wallet popup opens immediately
  // without waiting on a slow/timing-out testnet RPC call!
  const est = await withTimeout(adena.AddEstablish('Ochyro'), 15000);
  if (est === 'TIMEOUT') {
    throw new AdenaDiagnosticError(
      'LOCKED',
      'Adena did not respond. Click the Adena icon in your browser toolbar to unlock it, then try again.',
      adena.version,
    );
  }
  if (est && est.status === 'failure' && est.type !== 'ALREADY_CONNECTED') {
    if (est.type === 'NO_ACCOUNT') {
      throw new AdenaDiagnosticError(
        'NO_ACCOUNT',
        'Open the Adena extension icon and create a wallet account first.',
        adena.version,
      );
    }
    if (/LOCKED/i.test(`${est.type} ${est.message}`)) {
      throw new AdenaDiagnosticError(
        'LOCKED',
        'Your Adena wallet is locked. Click the Adena icon in your browser toolbar to unlock it.',
        adena.version,
      );
    }
    if (/REJECT|CANCEL/i.test(`${est.type} ${est.message}`)) {
      throw new AdenaDiagnosticError('REJECTED', 'Wallet connection canceled.', adena.version);
    }
    throw new Error(est.message || 'Could not connect to Adena Wallet.');
  }

  const acctRes = await getAccountWithRetry(adena, 2);
  if (acctRes !== 'TIMEOUT' && acctRes.status === 'success' && acctRes.data?.address) {
    setCachedAdenaAddress(acctRes.data.address);
    await ensureOnyxNetwork(adena, acctRes.data.chainId);
    return {
      address: acctRes.data.address,
      chainId: acctRes.data.chainId || DEFAULT_CHAIN_ID,
    };
  }

  const cached = getCachedAdenaAddress();
  if (cached) {
    return { address: cached, chainId: DEFAULT_CHAIN_ID };
  }

  throw new AdenaDiagnosticError(
    'STALE_TAB',
    'Adena connected, but its default Onyx RPC (rpc.onyx.testnets.gno.land) is currently down. In Adena Settings → Change Network, set Onyx RPC to https://gno.rpc.testnet.cumulo.me and click Connect Adena again.',
    adena.version,
  );
}

async function sendAdenaTx(messages: AdenaContractMsg[], memo: string): Promise<string> {
  const adena = await waitForAdena();
  if (!adena) {
    throw new AdenaDiagnosticError(
      'NOT_INSTALLED',
      'Adena browser extension was not found in this browser tab.',
    );
  }
  await adena.AddEstablish('Ochyro').catch(() => null);
  const acct = await adena.GetAccount().catch(() => null);
  await ensureOnyxNetwork(adena, acct?.data?.chainId);

  const normalizedMessages: AdenaContractMsg[] = messages.map((m) =>
    m.type === '/vm.m_call' && !m.value.max_deposit
      ? { ...m, value: { ...m.value, max_deposit: '2000000ugnot' } }
      : m,
  );

  const res = await adena.DoContract({
    messages: normalizedMessages,
    gasFee: 2_000_000,
    gasWanted: 35_000_000,
    memo,
    networkInfo: {
      chainId: DEFAULT_CHAIN_ID,
      rpcUrl: FALLBACK_RPC_URL,
    },
  });
  if (res.status === 'failure' || (res.code !== 0 && res.status !== 'success')) {
    throw new Error(res.message || 'Transaction canceled or failed in Adena');
  }
  return res.data?.hash || 'submitted';
}

/**
 * 1-Click Adena transaction that wraps GNOT -> wugnot, approves the Ochyro Trade Vault,
 * and creates the user's personal GnoSwap Trading Vault!
 */
export async function createTradeVaultInAdena(opts: {
  caller: string;
  label: string;
  depositUgnot: number;
}): Promise<string> {
  const tradeRealmAddr = deriveRealmAddress(TRADE_REALM_PATH);
  const amt = Math.max(0, Math.trunc(opts.depositUgnot));
  const msgs: AdenaContractMsg[] = [];
  if (amt > 0) {
    msgs.push({
      type: '/vm.m_call',
      value: {
        caller: opts.caller,
        send: `${amt}ugnot`,
        pkg_path: WUGNOT_REALM_PATH,
        func: 'Deposit',
        args: [],
      },
    });
    msgs.push({
      type: '/vm.m_call',
      value: {
        caller: opts.caller,
        send: '',
        pkg_path: WUGNOT_REALM_PATH,
        func: 'Approve',
        args: [tradeRealmAddr, String(amt)],
      },
    });
  }
  msgs.push({
    type: '/vm.m_call',
    value: {
      caller: opts.caller,
      send: '',
      pkg_path: TRADE_REALM_PATH,
      func: 'CreateVault',
      args: [opts.label, String(amt)],
    },
  });
  return sendAdenaTx(msgs, 'Create Ochyro GnoSwap Vault');
}

/** 1-Click Adena deposit: wraps GNOT -> wugnot and adds it to the user's vault */
export async function depositToTradeVaultInAdena(opts: {
  caller: string;
  vaultId: string;
  depositUgnot: number;
}): Promise<string> {
  const tradeRealmAddr = deriveRealmAddress(TRADE_REALM_PATH);
  const amt = Math.trunc(opts.depositUgnot);
  return sendAdenaTx(
    [
      {
        type: '/vm.m_call',
        value: {
          caller: opts.caller,
          send: `${amt}ugnot`,
          pkg_path: WUGNOT_REALM_PATH,
          func: 'Deposit',
          args: [],
        },
      },
      {
        type: '/vm.m_call',
        value: {
          caller: opts.caller,
          send: '',
          pkg_path: WUGNOT_REALM_PATH,
          func: 'Approve',
          args: [tradeRealmAddr, String(amt)],
        },
      },
      {
        type: '/vm.m_call',
        value: {
          caller: opts.caller,
          send: '',
          pkg_path: TRADE_REALM_PATH,
          func: 'DepositWugnot',
          args: [opts.vaultId, String(amt)],
        },
      },
    ],
    'Deposit GNOT into Ochyro Vault',
  );
}

/**
 * 1-Click Adena transaction that stamps the new Trade-Only Bot Key with 1.00 GNOT gas
 * and registers its strict GnoSwap trading rules (Withdraw = NEVER) on-chain!
 */
export async function grantTradeBotKeyInAdena(opts: {
  caller: string;
  vaultId: string;
  botAddr: string;
  label: string;
  maxPerTradeUgnot: number;
  dailyCapUgnot: number;
  maxSlippageBps: number;
  expiresAtHeight: number;
  allowedPairsCsv: string;
  includeGasStamp?: boolean;
}): Promise<string> {
  const msgs: AdenaContractMsg[] = [];
  if (opts.includeGasStamp !== false) {
    msgs.push({
      type: '/bank.MsgSend',
      value: {
        from_address: opts.caller,
        to_address: opts.botAddr,
        amount: `${BOT_KEY_GAS_STAMP_UGNOT}ugnot`,
      },
    });
  }
  msgs.push({
    type: '/vm.m_call',
    value: {
      caller: opts.caller,
      send: '',
      pkg_path: TRADE_REALM_PATH,
      func: 'GrantBotKey',
      args: [
        opts.vaultId,
        opts.botAddr,
        opts.label,
        String(Math.trunc(opts.maxPerTradeUgnot)),
        String(Math.trunc(opts.dailyCapUgnot)),
        '17280',
        '1',
        String(Math.trunc(opts.expiresAtHeight)),
        String(Math.trunc(opts.maxSlippageBps)),
        opts.allowedPairsCsv,
      ],
    },
  });
  return sendAdenaTx(msgs, 'Issue Trade-Only Bot Key');
}

export async function callTradeVaultOwnerAction(opts: {
  caller: string;
  func: 'Withdraw' | 'RevokeBotKey' | 'FreezeVault' | 'UnfreezeVault';
  args: string[];
}): Promise<string> {
  return sendAdenaTx(
    [
      {
        type: '/vm.m_call',
        value: {
          caller: opts.caller,
          send: '',
          pkg_path: TRADE_REALM_PATH,
          func: opts.func,
          args: opts.args,
        },
      },
    ],
    `Ochyro ${opts.func}`,
  );
}

/**
 * 1-Click Owner Withdrawal: pulls GNOT (wugnot) or GNS from the vault.
 * When withdrawing GNOT, automatically unwraps wugnot -> native GNOT in the same
 * Adena transaction so real native GNOT lands straight back in the owner's wallet!
 */
export async function withdrawFromTradeVaultInAdena(opts: {
  caller: string;
  vaultId: string;
  tokenSymbol: 'GNOT' | 'GNS';
  amount: number;
}): Promise<string> {
  const amt = Math.trunc(opts.amount);
  const msgs: AdenaContractMsg[] = [
    {
      type: '/vm.m_call',
      value: {
        caller: opts.caller,
        send: '',
        pkg_path: TRADE_REALM_PATH,
        func: 'Withdraw',
        args: [opts.vaultId, opts.tokenSymbol, String(amt)],
      },
    },
  ];
  if (opts.tokenSymbol === 'GNOT') {
    msgs.push({
      type: '/vm.m_call',
      value: {
        caller: opts.caller,
        send: '',
        pkg_path: WUGNOT_REALM_PATH,
        func: 'Withdraw',
        args: [String(amt)],
      },
    });
  }
  return sendAdenaTx(msgs, `Withdraw ${opts.tokenSymbol} from Ochyro Vault`);
}
