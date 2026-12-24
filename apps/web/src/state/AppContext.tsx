import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Address } from 'viem';
import { TRADING_CHAIN_ID, isDeployed, isOwnerAddress, moderationDeployed, escrowDeployed } from '../config';
import { t as translate, isLang, type Lang, type MsgKey } from '../i18n';
import {
  loadDemo, saveDemo, resetDemo as resetDemoState, demoOwnerKey, demoModRecordOf, demoCaseOf,
  demoModAction, demoConfiscate, demoSubmitAppeal, demoEscrowAdmin,
  type DemoState, type DemoModRecord, type DemoEscrowCase,
} from '../lib/demo';
import { isAddressLike, isTxHash, safeHttpsUrl, sanitizeText } from '../lib/security';
import {
  readModRecord, readEscrowCaseOf, readInvalidCodeAttempts,
  warnOnchain, banOnchain, unbanOnchain, clearWarningsOnchain,
  confiscatePointsOnchain, confiscateStakingOnchain, confiscatePresaleOnchain,
  submitAppealOnchain, approveAppealOnchain, rejectAppealOnchain, releaseToProjectOnchain,
  type ModRecord, type EscrowCase,
} from '../lib/onchain';
import { setAutoAccount } from '../lib/wallet';
import {
  accountFromSecret, deleteSavedWallet, hasSavedWallet, hasWalletPassword,
  migrateLegacyWallet, openSavedWallet, readSavedSecret, saveWalletSecret,
  savedWalletMeta, setWalletPassword, verifyWalletPassword,
  type SecretKind, type WalletSecret,
} from '../lib/localWallet';
import { readBalances, readPoints, readPools, readStaking, type OnchainPoolView, type OnchainStaking } from '../lib/onchain';
import {
  loadUserProfile, saveUserProfile, profileAccountKey, EMPTY_PROFILE, type UserProfile,
} from '../lib/profile';

export type Route = 'home' | 'trade' | 'pools' | 'stake' | 'futures' | 'launch' | 'rewards' | 'referral' | 'wallet' | 'about' | 'admin' | 'settings' | 'info' | 'nft';
export const ROUTES: Route[] = ['home', 'trade', 'pools', 'stake', 'futures', 'launch', 'rewards', 'referral', 'wallet', 'about', 'admin', 'settings', 'info', 'nft'];
const routeFromHash = (): Route => {
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0] as Route;
  return ROUTES.includes(h) ? h : 'home';
};
/** Drawer deep-link section, e.g. #/rewards?section=checkin&n=123 */
export interface RouteSection { name: string; nonce: string }
const sectionFromHash = (): RouteSection | null => {
  const q = window.location.hash.split('?')[1];
  if (!q) return null;
  const params = new URLSearchParams(q);
  const name = params.get('section');
  return name && /^[a-z-]{1,32}$/.test(name) ? { name, nonce: params.get('n') ?? '' } : null;
};
export interface TxRecord { id: string; label: string; hash?: string; at: number; demo: boolean; owner: string; }
interface Toast { id: number; text: string; kind: 'ok' | 'err' | 'info'; }

interface AppCtx {
  lang: Lang; setLang: (l: Lang) => void; t: (k: MsgKey) => string;
  route: Route; go: (r: Route, section?: string) => void; section: RouteSection | null;
  demo: DemoState; setDemo: (s: DemoState) => void; resetDemo: () => void;
  address: Address | null; chainId: number | null; connecting: boolean;
  connect: () => Promise<void>; disconnect: () => void; switchChain: () => Promise<void>;
  isOwner: boolean; demoAdmin: boolean; setDemoAdmin: (v: boolean) => void; adminUnlocked: boolean;
  deployed: boolean;
  onchainBalances: Record<string, bigint> | null; onchainPoints: bigint | null;
  onchainPools: OnchainPoolView[] | null; onchainStaking: OnchainStaking | null;
  refreshOnchain: () => Promise<void>;
  favorites: string[]; toggleFavorite: (sym: string) => void;
  slippage: number; setSlippage: (v: number) => void;
  txs: TxRecord[]; addTx: (label: string, hash?: string) => void;
  /** Internal: stamp addTx calls made while `owner`'s confirmed action
   *  runs with that owner, even if the wallet is switched mid-flight. */
  setTxOwnerOverride: (owner: Address | null) => void;
  toast: (text: string, kind?: Toast['kind']) => void; toasts: Toast[];
  errText: (e: unknown) => string;
  modRecord: DemoModRecord | ModRecord | null;
  escrowCase: DemoEscrowCase | EscrowCase | null;
  warnDismissed: boolean; dismissWarning: () => void;
  invalidCodeAttempts: number;
  refreshModeration: () => Promise<void>;
  doModAction: (action: 'warn' | 'ban' | 'unban' | 'clearWarnings', user: Address, reason: string) => Promise<void>;
  doConfiscate: (kind: 'points' | 'staking' | 'presale', user: Address, reason: string, presaleId?: number) => Promise<void>;
  doSubmitAppeal: (caseId: number, text: string, evidenceURI: string, contact: string) => Promise<void>;
  doEscrowAdmin: (action: 'approve' | 'reject' | 'release', caseId: number, reason: string, unban: boolean) => Promise<void>;
  /** Local wallet lifecycle: 'loading' while the saved wallet is being
   *  opened on site load, 'none' when no wallet is saved on this
   *  device (start screen), 'saved' when one is saved but locked in
   *  this session, 'open' when it is open, 'error' when a saved wallet
   *  could not be decrypted/validated. */
  walletStatus: 'loading' | 'none' | 'saved' | 'open' | 'error';
  savedAddress: Address | null; walletKind: SecretKind | null;
  /** Validate + save + open a created/recovered wallet secret. */
  saveWallet: (kind: SecretKind, secret: string, password?: string) => Promise<Address>;
  openSaved: () => Promise<void>;
  deleteWallet: () => void;
  /** Reveal phrase/key: requires the wallet password when one is set
   *  for this address (always set at creation). The Drive-backup upload
   *  passes its own backup password field as the gate instead. */
  revealSecret: (password?: string) => Promise<WalletSecret>;
  userProfile: UserProfile;
  saveUserProfile: (p: UserProfile) => void;
}
const Ctx = createContext<AppCtx | null>(null);
export const useApp = (): AppCtx => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
};
const ls = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => { const v = ls('lsaix.lang'); return isLang(v) ? v : 'en'; });
  const [route, setRoute] = useState<Route>(() => routeFromHash());
  const [section, setSection] = useState<RouteSection | null>(() => sectionFromHash());
  const [address, setAddress] = useState<Address | null>(null);
  // Demo state is PER WALLET (points/log/volume/check-in/faucet/
  // positions/badges/...): the box is tagged with its owner and a
  // wallet switch swaps it synchronously during render, so the new
  // wallet never sees — even for one frame — the previous wallet's
  // demo data, and setDemo saves under the state's own owner.
  const [demoBox, setDemoBox] = useState<{ owner: string; state: DemoState }>(
    () => ({ owner: 'guest', state: loadDemo(null) }));
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [demoAdmin, setDemoAdmin] = useState(false);
  // Stored JSON is untrusted: validate shapes (a crafted tx hash must not
  // become an explorer-link injection; slippage must stay in safe bounds).
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const v = JSON.parse(ls('lsaix.favs') ?? '["SOUL","ETH"]') as unknown;
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 16).slice(0, 50)
        : ['SOUL', 'ETH'];
    } catch { return ['SOUL', 'ETH']; }
  });
  const [slippage, setSlippageState] = useState<number>(() => {
    const v = Number(ls('lsaix.slippage') ?? '1');
    return Number.isFinite(v) ? Math.min(50, Math.max(0.05, v || 1)) : 1;
  });
  // Tx history is PER WALLET: every record is stamped with its owner
  // address and only the open wallet's records are exposed. Legacy
  // unowned records (lsaix.txs) are dropped, never shown to everyone.
  const [allTxs, setAllTxs] = useState<TxRecord[]>(() => {
    try { localStorage.removeItem('lsaix.txs'); } catch { /* ignore */ }
    try {
      const v = JSON.parse(ls('lsaix.txs.v2') ?? '[]') as TxRecord[];
      return Array.isArray(v) ? v.filter((x) => x && typeof x.label === 'string'
        && typeof x.owner === 'string' && /^0x[0-9a-fA-F]{40}$/.test(x.owner)
        && Number.isFinite(x.at) && (x.hash === undefined || isTxHash(x.hash))).slice(0, 300) : [];
    } catch { return []; }
  });
  const addressRef = useRef<Address | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [onchainBalances, setOnchainBalances] = useState<Record<string, bigint> | null>(null);
  const [onchainPoints, setOnchainPoints] = useState<bigint | null>(null);
  const [onchainPools, setOnchainPools] = useState<OnchainPoolView[] | null>(null);
  const [onchainStaking, setOnchainStaking] = useState<OnchainStaking | null>(null);
  const [chainModRecord, setChainModRecord] = useState<ModRecord | null>(null);
  const [chainEscrowCase, setChainEscrowCase] = useState<EscrowCase | null>(null);
  const [chainInvalidAttempts, setChainInvalidAttempts] = useState(0);
  const [warnDismissed, setWarnDismissed] = useState(false);
  const toastId = useRef(0);
  const txOwnerOverrideRef = useRef<Address | null>(null);
  const setTxOwnerOverride = useCallback((owner: Address | null) => {
    txOwnerOverrideRef.current = owner;
  }, []);
  const txs = useMemo(() => (address
    ? allTxs.filter((x) => x.owner.toLowerCase() === address.toLowerCase()).slice(0, 100)
    : []), [allTxs, address]);
  const demoOwner = demoOwnerKey(address);
  let demo = demoBox.state;
  if (demoBox.owner !== demoOwner) {
    demo = loadDemo(address);
    setDemoBox({ owner: demoOwner, state: demo });
  }

  const t = useCallback((k: MsgKey) => translate(lang, k), [lang]);
  const setLang = useCallback((l: Lang) => { setLangState(l); lsSet('lsaix.lang', l); }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  useEffect(() => {
    const onHash = () => {
      setRoute(routeFromHash());
      const sec = sectionFromHash();
      setSection(sec);
      if (!sec) window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const go = useCallback((r: Route, sec?: string) => {
    window.location.hash = sec ? `/${r}?section=${sec}&n=${Date.now()}` : `/${r}`;
  }, []);
  const setDemo = useCallback((s: DemoState) => {
    // Save under the state's own owner; only display it if that owner
    // is still the open wallet (a late completion for wallet A must
    // not leak into wallet B's screen after a switch).
    saveDemo(s, addressRef.current);
    const owner = s.owner ?? demoOwnerKey(addressRef.current);
    if (owner === demoOwnerKey(addressRef.current)) {
      setDemoBox({ owner, state: { ...s, owner } });
    }
  }, []);
  const resetDemo = useCallback(() => {
    const owner = demoOwnerKey(addressRef.current);
    setDemoBox({ owner, state: resetDemoState(addressRef.current) });
  }, []);
  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 5200);
  }, []);
  const addTx = useCallback((label: string, hash?: string) => {
    const owner = txOwnerOverrideRef.current ?? addressRef.current;
    if (!owner) return; // no open wallet = no one's history to write
    setAllTxs((prev) => {
      const next = [{ id: `${Date.now()}-${Math.random()}`, label, hash, at: Date.now(), demo: !hash, owner }, ...prev].slice(0, 300);
      lsSet('lsaix.txs.v2', JSON.stringify(next));
      return next;
    });
  }, []);
  const errText = useCallback((e: unknown): string => {
    // Collect nested viem/RPC messages so contract error names/selectors
    // buried in `cause` still map to a message in the selected UI language.
    // Raw payloads are NEVER shown to the user.
    const parts: string[] = [];
    let cur: unknown = e;
    for (let i = 0; i < 5 && cur; i++) {
      if (cur instanceof Error) { parts.push(cur.message); cur = (cur as { cause?: unknown }).cause; }
      else { parts.push(String(cur)); break; }
    }
    const msg = parts.join(' | ');
    const has = (...needles: string[]) => needles.some((n) => msg.includes(n));
    if (has('MAINNET_LOCKED')) return t('mainnetLocked');
    if (has('TransferFromFailed', '0x7939f424', 'ERC20InsufficientAllowance', 'ERC20InsufficientBalance', 'TRANSFER_FROM_FAILED')) return t('transferFromFailed');
    if (has('ApproveFailed', 'ALLOWANCE_FAILED')) return t('allowanceFailed');
    if (has('InsufficientSoulForFee', 'NEED_SOUL_FEE')) return t('needSoulFee');
    if (has('InsufficientFaucetBalance', 'FAUCET_EMPTY')) return t('faucetEmpty');
    if (has('CooldownActive', 'COOLDOWN')) return t('faucetCooldown');
    if (has('InsufficientAAmount', 'InsufficientBAmount', '0x8dc525d1', '0xef71d091')) return t('liquidityRatio');
    if (has('InsufficientLiquidity', 'LIQUIDITY_TOO_LOW')) return t('liquidityTooLow');
    if (has('InsufficientOutputAmount', 'SLIPPAGE', 'Expired', 'ExcessiveInputAmount')) return t('swapBalanceChanged');
    if (has('NO_ROUTE', 'PairNotFound', 'SoulFeePairMissing')) return t('noRoute');
    if (has('INVALID_MNEMONIC')) return t('invalidPhrase');
    if (has('INVALID_KEY')) return t('invalidPrivateKey');
    if (has('BACKUP_DECRYPT_FAILED', 'INVALID_BACKUP')) return t('driveWrongPassword');
    if (has('BACKUP_PASSWORD_TOO_SHORT')) return t('backupPasswordShort');
    if (has('WALLET_PASSWORD_WRONG')) return t('walletPasswordWrong');
    if (has('WALLET_PASSWORD_TOO_WEAK')) return t('walletPasswordWeak');
    if (has('WALLET_PASSWORD_TOO_SHORT')) return t('walletPasswordShort');
    if (has('DRIVE_')) return t('driveError');
    if (has('INVALID_SL')) return t('invalidSl');
    if (has('INVALID_TP')) return t('invalidTp');
    if (has('NO_WALLET', 'NO_ACCOUNT', 'WALLET_LOCKED')) return t('noWallet');
    if (has('OWNER_ONLY', 'OwnableUnauthorizedAccount', 'ADMIN_ONLY')) return t('ownerOnly');
    if (has('BANNED', 'Banned')) return t('bannedTitle');
    if (has('ALREADY_CHECKED_IN')) return t('checkedInToday');
    if (has('CODE_INVALID_ATTEMPT', 'CODE_INVALID')) return t('codeInvalidAttempt');
    if (has('FAUCET_ABUSE')) return t('faucetAbuse');
    if (/user rejected|denied|rejected the request/i.test(msg)) return t('txRejected');
    if (/insufficient funds|exceeds balance|INSUFFICIENT/i.test(msg)) return t('insufficient');
    if (/network|fetch|timeout|RPC|HTTP request failed/i.test(msg)) return t('networkError');
    return t('error');
  }, [t]);
  const refreshOnchain = useCallback(async () => {
    if (!isDeployed) return;
    // Guests still see live pools/staking totals (zero-address reads);
    // only balances/points need a wallet. Independent reads: a staking/
    // pool RPC hiccup must not wipe balances, and TxConfirm awaits this
    // after the receipt so positions appear right after a transaction.
    // A failed first read settles to empty instead of loading forever.
    const zero = '0x0000000000000000000000000000000000000000' as Address;
    const forAddress = address;
    const [bals, pts, pools, staking] = await Promise.all([
      forAddress ? readBalances(forAddress).catch(() => null) : Promise.resolve(null),
      forAddress ? readPoints(forAddress).catch(() => null) : Promise.resolve(null),
      readPools(forAddress).catch(() => null),
      readStaking(forAddress ?? zero).catch(() => null),
    ]);
    // Wallet switched while reads were in flight: these balances /
    // points / pool shares / staking positions belong to the previous
    // wallet and must never land on the new wallet's screen.
    if (demoOwnerKey(addressRef.current) !== demoOwnerKey(forAddress)) return;
    if (bals) setOnchainBalances(bals);
    if (pts) setOnchainPoints(pts.points);
    if (pools) setOnchainPools(pools);
    else setOnchainPools((prev) => prev ?? []);
    if (staking) setOnchainStaking(staking);
    else setOnchainStaking((prev) => prev ?? {
      count: 0n, totalStaked: 0n, rewardsPool: 0n, positions: [], tiers: [],
    });
  }, [address]);
  useEffect(() => { void refreshOnchain(); }, [refreshOnchain]);

  // Local self-custody wallet: created/recovered with a recovery
  // phrase (or private key), encrypted on this device, and re-opened
  // automatically when the site loads. No account sign-in anywhere.
  const [walletStatus, setWalletStatus] = useState<AppCtx['walletStatus']>('loading');
  const [savedAddress, setSavedAddress] = useState<Address | null>(
    () => savedWalletMeta()?.address ?? null);
  const [walletKind, setWalletKind] = useState<SecretKind | null>(
    () => savedWalletMeta()?.kind ?? null);
  const walletGenRef = useRef(0);
  const applyAccount = useCallback((account: { address: Address } | null) => {
    const next = account?.address ?? null;
    const prev = addressRef.current;
    const switched = demoOwnerKey(prev) !== demoOwnerKey(next);
    // A pending referral code captured for one wallet must not be
    // offered to a different wallet after a switch (guest -> first
    // wallet keeps it: that is the invite-link flow).
    if (prev && next && switched) {
      try { localStorage.removeItem('lsaix.pendingReferral.v1'); } catch { /* ignore */ }
    }
    // Synchronous ref update: addTx/setDemo called right after a
    // switch stamp the NEW wallet, never the previous one.
    addressRef.current = next;
    setAutoAccount(account as Parameters<typeof setAutoAccount>[0]);
    setAddress(next);
    setChainId(account ? TRADING_CHAIN_ID : null);
    if (switched) {
      // Nothing wallet-scoped survives a switch: balances, points,
      // pool shares, staking, moderation/escrow, invalid-code count,
      // demo-admin privilege, warning dismissal and toasts all reset
      // and reload for the new wallet. (Tx history, demo state,
      // futures and profile are owner-keyed and filtered/loaded per
      // wallet; pages remount by wallet key in App.tsx.)
      setOnchainBalances(null); setOnchainPoints(null);
      setOnchainPools(null); setOnchainStaking(null);
      setChainModRecord(null); setChainEscrowCase(null);
      setChainInvalidAttempts(0); setWarnDismissed(false);
      setDemoAdmin(false); setToasts([]);
    }
  }, []);
  const refreshSavedMeta = useCallback(() => {
    const meta = savedWalletMeta();
    setSavedAddress(meta?.address ?? null);
    setWalletKind(meta?.kind ?? null);
    return meta;
  }, []);
  useEffect(() => {
    // Open the saved wallet on site load (migrating the pre-existing
    // on-device wallet once, if present). A generation guard stops a
    // stale async open from reopening after lock/delete.
    const gen = ++walletGenRef.current;
    void (async () => {
      try {
        let account = await openSavedWallet();
        if (!account) account = await migrateLegacyWallet();
        if (gen !== walletGenRef.current) return;
        refreshSavedMeta();
        if (account) { applyAccount(account); setWalletStatus('open'); }
        else setWalletStatus(hasSavedWallet() ? 'saved' : 'none');
      } catch {
        if (gen !== walletGenRef.current) return;
        refreshSavedMeta();
        setWalletStatus(hasSavedWallet() ? 'error' : 'none');
      }
    })();
  }, [applyAccount, refreshSavedMeta]);
  const saveWallet = useCallback(async (
    kind: SecretKind, secret: string, password?: string,
  ): Promise<Address> => {
    // accountFromSecret inside saveWalletSecret rejects a wrong phrase
    // or key before anything is stored or opened.
    const account = await saveWalletSecret(kind, secret);
    // Creation by phrase always passes a password/PIN: its verifier is
    // bound to this wallet's address (each wallet, its own password).
    if (password) await setWalletPassword(account.address, password);
    walletGenRef.current += 1;
    refreshSavedMeta();
    applyAccount(account);
    setWalletStatus('open');
    return account.address;
  }, [applyAccount, refreshSavedMeta]);
  const openSaved = useCallback(async () => {
    const gen = ++walletGenRef.current;
    const account = await openSavedWallet();
    if (gen !== walletGenRef.current) return;
    if (!account) { setWalletStatus('none'); throw new Error('NO_WALLET'); }
    refreshSavedMeta();
    applyAccount(account);
    setWalletStatus('open');
  }, [applyAccount, refreshSavedMeta]);
  const connect = useCallback(async () => {
    if (address) return;
    if (hasSavedWallet()) {
      setConnecting(true);
      try { await openSaved(); }
      catch (e) { toast(errText(e), 'err'); }
      finally { setConnecting(false); }
      return;
    }
    toast(t('walletOpenSettings'), 'info');
    go('settings');
  }, [address, openSaved, t, toast, errText, go]);
  const disconnect = useCallback(() => {
    // Lock: close the wallet for this session only. The encrypted copy
    // stays on the device and re-opens on site reload / openSaved.
    walletGenRef.current += 1;
    applyAccount(null);
    setOnchainBalances(null); setOnchainPoints(null);
    setOnchainPools(null); setOnchainStaking(null);
    setWalletStatus(hasSavedWallet() ? 'saved' : 'none');
  }, [applyAccount]);
  const deleteWallet = useCallback(() => {
    walletGenRef.current += 1;
    deleteSavedWallet();
    applyAccount(null);
    setOnchainBalances(null); setOnchainPoints(null);
    setOnchainPools(null); setOnchainStaking(null);
    refreshSavedMeta();
    setWalletStatus('none');
  }, [applyAccount, refreshSavedMeta]);
  const revealSecret = useCallback(async (password?: string): Promise<WalletSecret> => {
    if (!address) throw new Error('NO_WALLET');
    if (hasWalletPassword(address)
      && !(password && await verifyWalletPassword(address, password))) {
      throw new Error('WALLET_PASSWORD_WRONG');
    }
    const secret = await readSavedSecret();
    if (!secret) throw new Error('NO_WALLET');
    // Only the currently open wallet's secret may be revealed.
    if (accountFromSecret(secret.kind, secret.secret).address.toLowerCase()
      !== address.toLowerCase()) throw new Error('NO_WALLET');
    return secret;
  }, [address]);
  const switchChain = useCallback(async () => { /* pinned to Robinhood Chain Testnet */ }, []);

  const toggleFavorite = useCallback((sym: string) => {
    setFavorites((prev) => {
      const next = prev.includes(sym) ? prev.filter((x) => x !== sym) : [...prev, sym];
      lsSet('lsaix.favs', JSON.stringify(next));
      return next;
    });
  }, []);
  const setSlippage = useCallback((v: number) => {
    const clamped = Math.min(50, Math.max(0.05, v || 1));
    setSlippageState(clamped); lsSet('lsaix.slippage', String(clamped));
  }, []);

  const demoAddress = address ?? ('0x000000000000000000000000000000000000dEaD' as Address);
  const modRecord = isDeployed ? chainModRecord : demoModRecordOf(demo, demoAddress);
  const escrowCase = isDeployed ? chainEscrowCase : demoCaseOf(demo, demoAddress);
  const refreshModeration = useCallback(async () => {
    if (!isDeployed || !address) {
      setChainModRecord(null); setChainEscrowCase(null); setChainInvalidAttempts(0);
      return;
    }
    const forAddress = address;
    try {
      const mod = moderationDeployed ? await readModRecord(forAddress) : null;
      const esc = escrowDeployed ? await readEscrowCaseOf(forAddress) : null;
      const attempts = await readInvalidCodeAttempts(forAddress);
      if (demoOwnerKey(addressRef.current) !== demoOwnerKey(forAddress)) return;
      setChainModRecord(mod); setChainEscrowCase(esc);
      setChainInvalidAttempts(attempts);
    } catch { /* RPC hiccup */ }
  }, [address]);
  useEffect(() => { setWarnDismissed(false); void refreshModeration(); }, [refreshModeration]);
  const requireAdmin = useCallback(() => {
    if (isDeployed && !isOwnerAddress(address)) throw new Error('ADMIN_ONLY'); // on-chain writes: owner wallet only
  }, [address]);
  const doModAction = useCallback(async (
    action: 'warn' | 'ban' | 'unban' | 'clearWarnings', user: Address, reason: string,
  ) => {
    requireAdmin();
    if (!isAddressLike(user)) throw new Error('INVALID_ADDRESS');
    reason = sanitizeText(reason, 280);
    if ((action === 'warn' || action === 'ban') && !reason) throw new Error('REASON_REQUIRED');
    if (!isDeployed) { setDemo(demoModAction(demo, action, user, reason)); return; }
    const h = action === 'warn' ? await warnOnchain(user, reason)
      : action === 'ban' ? await banOnchain(user, reason)
        : action === 'unban' ? await unbanOnchain(user)
          : await clearWarningsOnchain(user);
    addTx(`mod-${action}: ${user.slice(0, 10)}`, h);
    void refreshModeration();
  }, [requireAdmin, demo, setDemo, addTx, refreshModeration]);
  const doConfiscate = useCallback(async (
    kind: 'points' | 'staking' | 'presale', user: Address, reason: string, presaleId?: number,
  ) => {
    requireAdmin();
    if (!isAddressLike(user)) throw new Error('INVALID_ADDRESS');
    reason = sanitizeText(reason, 280);
    if (!reason) throw new Error('REASON_REQUIRED');
    if (!isDeployed) { setDemo(demoConfiscate(demo, kind, user, reason, presaleId)); return; }
    const h = kind === 'points' ? await confiscatePointsOnchain(user, reason)
      : kind === 'staking' ? await confiscateStakingOnchain(user, reason)
        : await confiscatePresaleOnchain(presaleId ?? 0, user, reason);
    addTx(`confiscate-${kind}: ${user.slice(0, 10)}`, h);
  }, [requireAdmin, demo, setDemo, addTx]);
  const doSubmitAppeal = useCallback(async (
    caseId: number, text: string, evidenceURI: string, contact: string,
  ) => {
    if (!sanitizeText(text, 2000)) throw new Error('REASON_REQUIRED');
    if (evidenceURI && !safeHttpsUrl(evidenceURI)) throw new Error('INVALID_EVIDENCE_URL');
    if (!isDeployed) {
      setDemo(demoSubmitAppeal(demo, caseId, sanitizeText(text, 2000),
        safeHttpsUrl(evidenceURI), sanitizeText(contact, 120)));
      return;
    }
    const owner = addressRef.current;
    const prevOverride = txOwnerOverrideRef.current;
    txOwnerOverrideRef.current = owner;
    try {
      const h = await submitAppealOnchain(caseId, text, safeHttpsUrl(evidenceURI), contact);
      addTx(`appeal #${caseId}`, h);
    } finally { txOwnerOverrideRef.current = prevOverride; }
    void refreshModeration();
  }, [demo, setDemo, addTx, refreshModeration]);
  const doEscrowAdmin = useCallback(async (
    action: 'approve' | 'reject' | 'release', caseId: number, reason: string, unban: boolean,
  ) => {
    requireAdmin();
    if (!isDeployed) { setDemo(demoEscrowAdmin(demo, action, caseId, sanitizeText(reason, 280), unban)); return; }
    const h = action === 'approve' ? await approveAppealOnchain(caseId, unban)
      : action === 'reject' ? await rejectAppealOnchain(caseId, reason)
        : await releaseToProjectOnchain(caseId);
    addTx(`escrow-${action} #${caseId}`, h);
    void refreshModeration();
  }, [requireAdmin, demo, setDemo, addTx, refreshModeration]);

  const isOwner = isOwnerAddress(address);
  // Editable profile (display name + owned-badge avatar), local per wallet.
  const accountKey = profileAccountKey(address);
  const [profileBox, setProfileBox] = useState<{ key: string | null; profile: UserProfile }>(
    () => ({ key: null, profile: EMPTY_PROFILE }));
  let userProfile = profileBox.profile;
  if (profileBox.key !== accountKey) {
    userProfile = loadUserProfile(accountKey);
    setProfileBox({ key: accountKey, profile: userProfile });
  }
  const saveProfile = useCallback((prof: UserProfile) => {
    const key = profileAccountKey(addressRef.current);
    setProfileBox({ key, profile: saveUserProfile(key, prof) });
  }, []);
  const value = useMemo<AppCtx>(() => ({
    lang, setLang, t, route, go, section, demo, setDemo, resetDemo,
    address, chainId, connecting, connect, disconnect, switchChain,
    isOwner, demoAdmin, setDemoAdmin, adminUnlocked: isOwner || (!isDeployed && demoAdmin),
    deployed: isDeployed, onchainBalances, onchainPoints, onchainPools, onchainStaking, refreshOnchain,
    favorites, toggleFavorite, slippage, setSlippage, txs, addTx, setTxOwnerOverride, toast, toasts, errText,
    modRecord, escrowCase, warnDismissed, dismissWarning: () => setWarnDismissed(true),
    invalidCodeAttempts: isDeployed ? chainInvalidAttempts : demo.moderation.invalidCodeAttempts,
    refreshModeration, doModAction, doConfiscate, doSubmitAppeal, doEscrowAdmin,
    walletStatus, savedAddress, walletKind, saveWallet, openSaved, deleteWallet, revealSecret,
    userProfile, saveUserProfile: saveProfile,
  }), [lang, setLang, t, route, go, section, demo, setDemo, resetDemo, address, chainId, connecting,
    connect, disconnect, switchChain, isOwner, demoAdmin, onchainBalances, onchainPoints, onchainPools, onchainStaking,
    refreshOnchain, favorites, toggleFavorite, slippage, setSlippage, txs, addTx, setTxOwnerOverride, toast, toasts, errText,
    modRecord, escrowCase, warnDismissed, chainInvalidAttempts, refreshModeration,
    doModAction, doConfiscate, doSubmitAppeal, doEscrowAdmin,
    walletStatus, savedAddress, walletKind, saveWallet, openSaved, deleteWallet, revealSecret,
        userProfile, saveProfile]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
