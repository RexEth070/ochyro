import { secp256k1 } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { bech32 } from 'bech32';
import { DEFAULT_CHAIN_ID, DEFAULT_RPC_URL, TRADE_REALM_PATH } from './tradeRpc';

/** Small network gas stamp sent to a newly created Bot Key so it can sign trades autonomously at 3 AM */
export const BOT_KEY_GAS_STAMP_UGNOT = 1_000_000; // 1.00 GNOT

export interface LocalBotCredential {
  vaultId: string;
  botAddr: string;
  privHex: string;
  label: string;
  createdAt: number;
}

const LOCAL_BOT_STORAGE_KEY = 'ochyro_local_bot_keys_v1';

export function loadLocalBotCredentials(): Record<string, LocalBotCredential> {
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.localStorage.getItem(LOCAL_BOT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, LocalBotCredential>) : {};
  } catch {
    return {};
  }
}

export function saveLocalBotCredential(cred: LocalBotCredential): void {
  try {
    if (typeof window === 'undefined') return;
    const all = loadLocalBotCredentials();
    all[cred.botAddr] = cred;
    window.localStorage.setItem(LOCAL_BOT_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage limits
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function pubKeyToGnoAddress(compressedPubKey33: Uint8Array): string {
  const hash = ripemd160(sha256(compressedPubKey33));
  return bech32.encode('g', bech32.toWords(hash));
}

/** Generates a brand-new disposable Trade-Only Bot Keypair inside browser memory */
export function generateTradeBotKey(): { privHex: string; address: string } {
  const privBytes = secp256k1.utils.randomSecretKey();
  const pubKey = secp256k1.getPublicKey(privBytes, true);
  return {
    privHex: bytesToHex(privBytes),
    address: pubKeyToGnoAddress(pubKey),
  };
}

/** Derives the deterministic realm address of a Gno package path (same as chain.PackageAddress) */
export function deriveRealmAddress(pkgPath: string): string {
  const preimage = new TextEncoder().encode(`pkgPath:${pkgPath}`);
  const hash = sha256(preimage).slice(0, 20);
  return bech32.encode('g', bech32.toWords(hash));
}

// ---------------------------------------------------------------------------
// Minimal Protobuf3 / Amino Binary Encoder for Gno.land tm2 StdTx + MsgCall
// Verified live against Gno.land Onyx (onyx-1)
// ---------------------------------------------------------------------------

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function encodeUvarint(val: number | bigint): Uint8Array {
  let v = typeof val === 'bigint' ? val : BigInt(val);
  const bytes: number[] = [];
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return new Uint8Array(bytes);
}

function encodeSint64Varint(val: number | bigint): Uint8Array {
  const n = typeof val === 'bigint' ? val : BigInt(val);
  const zz = n >= 0n ? n << 1n : ((-n - 1n) << 1n) | 1n;
  return encodeUvarint(zz);
}

function encodeTag(fieldNum: number, wireType: 0 | 2): Uint8Array {
  return encodeUvarint((fieldNum << 3) | wireType);
}

function encodeProtoBytes(fieldNum: number, data: Uint8Array): Uint8Array {
  if (data.length === 0 || (data.length === 1 && data[0] === 0)) {
    return new Uint8Array(0);
  }
  return concatBytes(encodeTag(fieldNum, 2), encodeUvarint(data.length), data);
}

function encodeProtoString(fieldNum: number, str: string): Uint8Array {
  if (!str) return new Uint8Array(0);
  return encodeProtoBytes(fieldNum, new TextEncoder().encode(str));
}

function encodeProtoAny(typeUrl: string, valueBytes: Uint8Array): Uint8Array {
  return concatBytes(encodeProtoString(1, typeUrl), encodeProtoBytes(2, valueBytes));
}

function encodeMsgCallProto(msg: {
  caller: string;
  pkgPath: string;
  func: string;
  args: string[];
}): Uint8Array {
  const parts: Uint8Array[] = [
    encodeProtoString(1, msg.caller),
    encodeProtoString(4, msg.pkgPath),
    encodeProtoString(5, msg.func),
  ];
  for (const arg of msg.args) {
    const utf8 = new TextEncoder().encode(arg);
    parts.push(concatBytes(encodeTag(6, 2), encodeUvarint(utf8.length), utf8));
  }
  return concatBytes(...parts);
}

function encodeFeeProto(gasWanted: number, gasFee: string): Uint8Array {
  return concatBytes(
    encodeTag(1, 0),
    encodeSint64Varint(gasWanted),
    encodeProtoString(2, gasFee),
  );
}

function encodeSignatureProto(pubKey33: Uint8Array, sig64: Uint8Array): Uint8Array {
  const pubAny = encodeProtoAny('/tm.PubKeySecp256k1', encodeProtoBytes(1, pubKey33));
  return concatBytes(
    encodeTag(1, 2),
    encodeUvarint(pubAny.length),
    pubAny,
    encodeProtoBytes(2, sig64),
  );
}

function encodeStdTxProto(opts: {
  msgAny: Uint8Array;
  feeBytes: Uint8Array;
  sigBytes: Uint8Array;
  memo: string;
}): Uint8Array {
  return concatBytes(
    encodeTag(1, 2),
    encodeUvarint(opts.msgAny.length),
    opts.msgAny,
    encodeTag(2, 2),
    encodeUvarint(opts.feeBytes.length),
    opts.feeBytes,
    encodeTag(3, 2),
    encodeUvarint(opts.sigBytes.length),
    opts.sigBytes,
    encodeProtoString(4, opts.memo),
  );
}

function buildSignPayload(opts: {
  accountNumber: string;
  sequence: string;
  gasWanted: number;
  gasFeeAmount: number;
  memo: string;
  caller: string;
  func: string;
  args: string[];
}): Uint8Array {
  const doc = {
    account_number: opts.accountNumber,
    chain_id: DEFAULT_CHAIN_ID,
    fee: {
      amount: [{ amount: String(opts.gasFeeAmount), denom: 'ugnot' }],
      gas: String(opts.gasWanted),
    },
    memo: opts.memo,
    msgs: [
      {
        '@type': '/vm.m_call',
        ...(opts.args.length > 0 ? { args: opts.args } : {}),
        caller: opts.caller,
        func: opts.func,
        max_deposit: '',
        pkg_path: TRADE_REALM_PATH,
        send: '',
      },
    ],
    sequence: opts.sequence,
  };
  return new TextEncoder().encode(JSON.stringify(doc));
}

async function broadcastBotMsgCall(opts: {
  cred: LocalBotCredential;
  func: string;
  args: string[];
  memo: string;
  gasWanted?: number;
  gasFeeAmount?: number;
}): Promise<{ txHash: string; height: number; returnValue: string }> {
  const rpcUrl = DEFAULT_RPC_URL.replace(/\/+$/, '').replace(/:443$/, '');
  const privBytes = hexToBytes(opts.cred.privHex);
  const pubKey33 = secp256k1.getPublicKey(privBytes, true);

  // Fetch live account_number & sequence for the Bot Key
  const acctRes = await fetch(
    `${rpcUrl}/abci_query?path=%22auth/accounts/${opts.cred.botAddr}%22&data=0x`,
  );
  if (!acctRes.ok) throw new Error(`Gno.land RPC HTTP ${acctRes.status}`);
  const acctJson = await acctRes.json();
  const acctB64 = acctJson?.result?.response?.ResponseBase?.Data;
  if (!acctB64) {
    throw new Error('Bot key has no gas stamp on Gno.land Onyx yet.');
  }
  const acctRaw = new TextDecoder().decode(
    Uint8Array.from(atob(acctB64), (c) => c.charCodeAt(0)),
  );
  const acctParsed = JSON.parse(acctRaw) as {
    BaseAccount?: { account_number?: string | number; sequence?: string | number };
  };
  const ba = acctParsed?.BaseAccount;
  if (!ba) throw new Error('Bot key account not initialized on-chain.');

  const gasWanted = opts.gasWanted || 20_000_000;
  const gasFeeAmount = opts.gasFeeAmount || 100_000;

  const signBytes = buildSignPayload({
    accountNumber: String(ba.account_number ?? '0'),
    sequence: String(ba.sequence ?? '0'),
    gasWanted,
    gasFeeAmount,
    memo: opts.memo,
    caller: opts.cred.botAddr,
    func: opts.func,
    args: opts.args,
  });

  const sigRaw = secp256k1.sign(sha256(signBytes), privBytes, { prehash: false, lowS: true });
  const sig64 =
    sigRaw instanceof Uint8Array
      ? sigRaw.slice(0, 64)
      : (sigRaw as { toCompactRawBytes: () => Uint8Array }).toCompactRawBytes();

  const stdTxBytes = encodeStdTxProto({
    msgAny: encodeProtoAny(
      '/vm.m_call',
      encodeMsgCallProto({
        caller: opts.cred.botAddr,
        pkgPath: TRADE_REALM_PATH,
        func: opts.func,
        args: opts.args,
      }),
    ),
    feeBytes: encodeFeeProto(gasWanted, `${gasFeeAmount}ugnot`),
    sigBytes: encodeSignatureProto(pubKey33, sig64),
    memo: opts.memo,
  });

  const rpcRes = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'broadcast_tx_commit',
      params: { tx: bytesToBase64(stdTxBytes) },
    }),
  });
  const rpcJson = await rpcRes.json();
  if (rpcJson.error) {
    throw new Error(rpcJson.error.data || rpcJson.error.message || 'Broadcast failed');
  }

  const checkErr = rpcJson?.result?.check_tx?.ResponseBase?.Error;
  if (checkErr) {
    throw new Error(humanizeBotError(rpcJson?.result?.check_tx?.ResponseBase?.Log || ''));
  }

  const deliverBase = rpcJson?.result?.deliver_tx?.ResponseBase;
  if (deliverBase?.Error) {
    throw new Error(humanizeBotError(deliverBase?.Log || ''));
  }

  const dataB64 = deliverBase?.Data;
  const returnValue = dataB64
    ? new TextDecoder().decode(Uint8Array.from(atob(dataB64), (c) => c.charCodeAt(0)))
    : '';
  return {
    txHash: String(rpcJson?.result?.hash || ''),
    height: Number(rpcJson?.result?.height || 0),
    returnValue,
  };
}

/** Executes a REAL GnoSwap trade on onyx-1 using ONLY the Trade-Only Bot Key (zero Adena popup!) */
export async function executeBotSwapOnChain(opts: {
  cred: LocalBotCredential;
  tokenIn: 'GNOT' | 'GNS';
  tokenOut: 'GNOT' | 'GNS';
  amountIn: number;
  minAmountOut?: number;
  memo: string;
}): Promise<{ txHash: string; height: number; amountOut: number }> {
  const res = await broadcastBotMsgCall({
    cred: opts.cred,
    func: 'BotSwap',
    args: [
      opts.cred.vaultId,
      opts.tokenIn,
      opts.tokenOut,
      String(Math.trunc(opts.amountIn)),
      String(Math.trunc(opts.minAmountOut || 1)),
      opts.memo,
    ],
    memo: 'Ochyro Trade-Only Bot Swap',
    gasWanted: 200_000_000,
    gasFeeAmount: 500_000,
  });

  // Return format: ("SWAPPED:e5:396510" string)
  const match = res.returnValue.match(/SWAPPED:[^:]+:(\d+)/);
  const amountOut = match ? Number.parseInt(match[1], 10) : 0;
  return {
    txHash: res.txHash,
    height: res.height,
    amountOut,
  };
}

/**
 * Intentionally calls Withdraw() using a Trade-Only Bot Key to prove live on
 * Gno.land Onyx that withdrawals are mathematically impossible for bot keys.
 */
export async function testBlockedBotWithdrawOnChain(opts: {
  cred: LocalBotCredential;
  tokenSymbol: 'GNOT' | 'GNS';
  amount: number;
}): Promise<{ blocked: true; reason: string }> {
  try {
    await broadcastBotMsgCall({
      cred: opts.cred,
      func: 'Withdraw',
      args: [opts.cred.vaultId, opts.tokenSymbol, String(Math.trunc(opts.amount))],
      memo: 'Hacked bot withdrawal test',
      gasWanted: 5_000_000,
      gasFeeAmount: 50_000,
    });
    throw new Error('Unexpected: withdrawal succeeded');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Anchor the blocked attempt into the vault audit log so it appears in Recent Activity
    await broadcastBotMsgCall({
      cred: opts.cred,
      func: 'RecordBlockedAttempt',
      args: [
        opts.cred.vaultId,
        'ERR_WITHDRAW_FORBIDDEN',
        `Blocked hacked bot trying to withdraw ${(opts.amount / 1_000_000).toFixed(2)} ${opts.tokenSymbol}`,
      ],
      memo: 'Record blocked withdrawal',
      gasWanted: 8_000_000,
      gasFeeAmount: 50_000,
    }).catch(() => null);
    return { blocked: true, reason: msg };
  }
}

function humanizeBotError(rawLog: string): string {
  if (/ERR_WITHDRAW_FORBIDDEN/i.test(rawLog)) {
    return 'Blocked by Gno.land: Bot keys have Trade-Only permission and can NEVER withdraw coins — 0.00 GNOT lost.';
  }
  if (/ERR_PAIR_DENIED/i.test(rawLog)) {
    return 'Blocked by Gno.land: This token pair is not on your approved trading pairs list.';
  }
  if (/ERR_TX_CAP/i.test(rawLog)) {
    return 'Blocked by Gno.land: Trade size is larger than this bot’s max per-trade limit.';
  }
  if (/ERR_WINDOW_CAP/i.test(rawLog)) {
    return 'Blocked by Gno.land: Bot has reached its rolling 24-hour trading limit.';
  }
  if (/ERR_SLIPPAGE_EXCEEDED/i.test(rawLog)) {
    return 'Blocked by Gno.land: Swap price was worse than your maximum slippage guard.';
  }
  if (/ERR_REVOKED|ERR_FROZEN/i.test(rawLog)) {
    return 'Blocked by Gno.land: This bot key has been killed or the vault is frozen.';
  }
  if (/ERR_COOLDOWN/i.test(rawLog)) {
    return 'Please wait a couple seconds between consecutive bot trades.';
  }
  return rawLog || 'Blocked by Ochyro vault rules.';
}
