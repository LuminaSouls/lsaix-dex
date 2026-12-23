import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Address } from 'viem';
import { isDeployed, isOwnerAddress, moderationDeployed, escrowDeployed } from '../config';
import { t as translate, isLang, type Lang, type MsgKey } from '../i18n';
import {
  loadDemo, saveDemo, resetDemo as resetDemoState, demoModRecordOf, demoCaseOf,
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
import { setAutoAccount, personalSignAuto } from '../lib/wallet';
import { exportAutoWalletPrivateKey } from '../lib/autowallet';
import { openUnifiedWallet, openSyncedWallet } from '../lib/walletVault';
import {
  googleConfigured, loadGoogleProfile, loadWalletLinks, saveWalletLinks,
  linkMessage, unlinkMessage, googleSignOut as gisSignOut, ensureDriveAccess, getDriveToken, resetDriveAttempt,
  encryptLinksBackup, decryptLinksBackup, uploadLinksBackup, downloadLinksBackup,
  deleteLinksBackup, type GoogleProfile, type WalletLink,
} from '../lib/google';
import { readBalances, readPoints, readPools, readStaking, type OnchainPoolView, type OnchainStaking } from '../lib/onchain';
import {
  loadUserProfile, saveUserProfile, profileAccountKey, EMPTY_PROFILE, type UserProfile,
} from '../lib/profile';

export type Route = 'home' | 'trade' | 'pools' | 'stake' | 'launch' | 'rewards' | 'referral' | 'wallet' | 'about' | 'admin' | 'settings' | 'info' | 'nft';
export const ROUTES: Route[] = ['home', 'trade', 'pools', 'stake', 'launch', 'rewards', 'referral', 'wallet', 'about', 'admin', 'settings', 'info', 'nft'];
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
  isOwner: boolean; isAdminEmail: boolean; demoAdmin: boolean; setDemoAdmin: (v: boolean) => void; adminUnlocked: boolean;
  deployed: boolean;
  onchainBalances: Record<string, bigint> | null; onchainPoints: bigint | null;
  onchainPools: OnchainPoolView[] | null; onchainStaking: OnchainStaking | null;
  refreshOnchain: () => Promise<void>;
  favorites: string[]; toggleFavorite: (sym: string) => void;
  slippage: number; setSlippage: (v: number) => void;
  txs: TxRecord[]; addTx: (label: string, hash?: string) => void;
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
  googleProfile: GoogleProfile | null; googleConfigured: boolean;
  setGoogleProfile: (p: GoogleProfile | null) => void; googleSignOut: () => void;
  walletLinks: WalletLink[];
  linkWalletToGoogle: () => Promise<void>;
  unlinkWalletFromGoogle: (address: Address) => Promise<void>;
  cloudBackupUpload: (password: string) => Promise<void>;
  cloudBackupRestore: (password: string) => Promise<boolean>;
  cloudBackupDelete: () => Promise<boolean>;
  revealPrivateKey: () => Promise<string>;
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
  const [demo, setDemoState] = useState<DemoState>(() => loadDemo());
  const [address, setAddress] = useState<Address | null>(null);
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
  const toastId = useRef(0);
  useEffect(() => { addressRef.current = address; }, [address]);
  const txs = useMemo(() => (address
    ? allTxs.filter((x) => x.owner.toLowerCase() === address.toLowerCase()).slice(0, 100)
    : []), [allTxs, address]);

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
  const setDemo = useCallback((s: DemoState) => { setDemoState(s); saveDemo(s); }, []);
  const resetDemo = useCallback(() => { setDemoState(resetDemoState()); }, []);
  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 5200);
  }, []);
  const addTx = useCallback((label: string, hash?: string) => {
    const owner = addressRef.current;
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
    if (has('WALLET_SYNC_SIGNIN_REQUIRED', 'GOOGLE_DRIVE_SCOPE_DENIED', 'GOOGLE_CANCELLED', 'GOOGLE_ACCOUNT_MISMATCH')) return t('googleSignInSettings');
    if (has('WALLET_SYNC_FAILED', 'DRIVE_', 'INVALID_VAULT')) return t('networkError');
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
    const [bals, pts, pools, staking] = await Promise.all([
      address ? readBalances(address).catch(() => null) : Promise.resolve(null),
      address ? readPoints(address).catch(() => null) : Promise.resolve(null),
      readPools(address).catch(() => null),
      readStaking(address ?? zero).catch(() => null),
    ]);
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

  // Automatic Google wallet: opened/created on Google sign-in; there is
  // no Connect Wallet. `connect` (kept for page call-sites) just ensures
  // the automatic wallet is open, prompting Google sign-in via Settings.
  const [googleProfile, setGoogleProfileState] = useState<GoogleProfile | null>(() => loadGoogleProfile());
  // Which account's synced wallet is currently open, the profile object
  // that arrived via a fresh sign-in, and a generation guard so a stale
  // async sync can never reopen a wallet after sign-out/account switch.
  const openWalletRef = useRef<{ sub: string; address: Address } | null>(null);
  const freshProfileRef = useRef<GoogleProfile | null>(null);
  const walletGenRef = useRef(0);
  const toastRef = useRef(toast); toastRef.current = toast;
  const errTextRef = useRef(errText); errTextRef.current = errText;
  const openWalletFor = useCallback(async (prof: GoogleProfile | null, freshSignIn = false) => {
    const gen = ++walletGenRef.current;
    if (!prof) {
      openWalletRef.current = null;
      setAutoAccount(null); setAddress(null); setChainId(null);
      return;
    }
    try {
      // Unified wallet: same Google account = same wallet web + app.
      // Fresh sign-in always re-syncs against the Drive vault, even for
      // the same account. A restored session opens only the previously
      // synced local wallet. There is NO unsynced local fallback: on
      // Drive failure nothing is opened/created and the error is shown
      // so the user can retry (connect / sign in again).
      const account = freshSignIn
        ? await openUnifiedWallet(prof.sub, getDriveToken(prof.email) ?? await ensureDriveAccess(false, prof.email))
        : await openSyncedWallet(prof.sub);
      if (gen !== walletGenRef.current) return;
      openWalletRef.current = { sub: prof.sub, address: account.address };
      setAutoAccount(account);
      setAddress(account.address);
      setChainId(11155111);
    } catch (e) {
      // Keep an already-open synced wallet for this same account (a
      // failed re-sync must not kick the user out of a synced wallet);
      // otherwise clear everything so no divergent wallet stays open.
      if (gen === walletGenRef.current && openWalletRef.current?.sub !== prof.sub) {
        openWalletRef.current = null;
        setAutoAccount(null); setAddress(null); setChainId(null);
      }
      throw e;
    }
  }, []);
  useEffect(() => {
    // The fresh sign-in path already syncs this exact profile object;
    // the restored-session path must not race it or reopen unsynced.
    if (googleProfile && googleProfile === freshProfileRef.current) return;
    void openWalletFor(googleProfile).catch((e) => {
      if (googleProfile) toastRef.current(errTextRef.current(e), 'err');
    });
  }, [googleProfile, openWalletFor]);
  const setGoogleProfile = useCallback((prof: GoogleProfile | null) => {
    if (prof) {
      freshProfileRef.current = prof;
      resetDriveAttempt();
      void openWalletFor(prof, true).catch((e) => toastRef.current(errTextRef.current(e), 'err'));
    } else freshProfileRef.current = null;
    setGoogleProfileState(prof);
  }, [openWalletFor]);
  const connect = useCallback(async () => {
    if (address) return;
    if (!googleProfile) { toast(t('googleSignInSettings'), 'info'); go('settings'); return; }
    setConnecting(true);
    // User-gesture retry: interactive Drive consent + full vault sync.
    try { await openWalletFor(googleProfile, true); }
    catch (e) { toast(errText(e), 'err'); }
    finally { setConnecting(false); }
  }, [address, googleProfile, openWalletFor, t, toast, errText, go]);
  const disconnect = useCallback(() => {
    // Lock the automatic wallet in memory (encrypted copy stays on device)
    // and invalidate any in-flight sync so it cannot reopen afterwards.
    walletGenRef.current += 1;
    openWalletRef.current = null;
    setAutoAccount(null); setAddress(null); setChainId(null); setOnchainBalances(null); setOnchainPoints(null); setOnchainPools(null); setOnchainStaking(null);
  }, []);
  const switchChain = useCallback(async () => { /* pinned to Sepolia */ }, []);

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

  const [chainModRecord, setChainModRecord] = useState<ModRecord | null>(null);
  const [chainEscrowCase, setChainEscrowCase] = useState<EscrowCase | null>(null);
  const [chainInvalidAttempts, setChainInvalidAttempts] = useState(0);
  const [warnDismissed, setWarnDismissed] = useState(false);
  const demoAddress = address ?? ('0x000000000000000000000000000000000000dEaD' as Address);
  const modRecord = isDeployed ? chainModRecord : demoModRecordOf(demo, demoAddress);
  const escrowCase = isDeployed ? chainEscrowCase : demoCaseOf(demo, demoAddress);
  const refreshModeration = useCallback(async () => {
    if (!isDeployed || !address) return;
    try {
      if (moderationDeployed) setChainModRecord(await readModRecord(address));
      if (escrowDeployed) setChainEscrowCase(await readEscrowCaseOf(address));
      setChainInvalidAttempts(await readInvalidCodeAttempts(address));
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
    const h = await submitAppealOnchain(caseId, text, safeHttpsUrl(evidenceURI), contact);
    addTx(`appeal #${caseId}`, h);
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

  const [walletLinks, setWalletLinks] = useState<WalletLink[]>(() => loadWalletLinks());
  const personalSign = useCallback(async (message: string): Promise<string> => personalSignAuto(message), []);
  const linkWalletToGoogle = useCallback(async () => {
    if (!googleProfile) throw new Error('GOOGLE_SETUP_NEEDED');
    if (!address) throw new Error('NO_WALLET');
    const message = linkMessage(googleProfile, address);
    const signature = await personalSign(message);
    const next = [...walletLinks.filter((l) => l.address.toLowerCase() !== address.toLowerCase()),
      { sub: googleProfile.sub, email: googleProfile.email, address, message, signature, linkedAt: Date.now() }];
    setWalletLinks(next); saveWalletLinks(next);
  }, [googleProfile, address, personalSign, walletLinks]);
  const unlinkWalletFromGoogle = useCallback(async (addr: Address) => {
    if (!googleProfile) throw new Error('GOOGLE_SETUP_NEEDED');
    if (!address || address.toLowerCase() !== addr.toLowerCase()) throw new Error('NO_WALLET');
    await personalSign(unlinkMessage(googleProfile, addr));
    const next = walletLinks.filter((l) => !(l.sub === googleProfile.sub
      && l.address.toLowerCase() === addr.toLowerCase()));
    setWalletLinks(next); saveWalletLinks(next);
  }, [googleProfile, address, personalSign, walletLinks]);
  const cloudBackupUpload = useCallback(async (password: string) => {
    const tok = await ensureDriveAccess(false, googleProfile?.email);
    await uploadLinksBackup(tok, await encryptLinksBackup(walletLinks, password));
  }, [walletLinks]);
  const cloudBackupRestore = useCallback(async (password: string): Promise<boolean> => {
    const tok = await ensureDriveAccess(false, googleProfile?.email);
    const json = await downloadLinksBackup(tok);
    if (!json) return false;
    const links = await decryptLinksBackup(json, password);
    setWalletLinks(links); saveWalletLinks(links);
    return true;
  }, []);
  const cloudBackupDelete = useCallback(async (): Promise<boolean> =>
    deleteLinksBackup(await ensureDriveAccess(false, googleProfile?.email)), [googleProfile?.email]);
  const googleSignOut = useCallback(() => { gisSignOut(); setGoogleProfile(null); disconnect(); }, [disconnect]);

  const isOwner = isOwnerAddress(address);
  // Admin-by-email: owner's Google email stored only as SHA-256 hash.
  const [isAdminEmail, setIsAdminEmail] = useState(false);
  useEffect(() => {
    const email = googleProfile?.email?.trim().toLowerCase();
    if (!email) { setIsAdminEmail(false); return; }
    let live = true;
    void crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)).then((buf) => {
      const hex = Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0')).join('');
      if (live) setIsAdminEmail(
        hex === '24f5bb26776ddfdf9715384bba5f67cd5fc9f61cffc5775261439acfcdc07f35');
    }).catch(() => { if (live) setIsAdminEmail(false); });
    return () => { live = false; };
  }, [googleProfile?.email]);
  // Editable profile (display name + owned-badge avatar), local per account.
  const accountKey = profileAccountKey(googleProfile?.sub, address);
  const [userProfile, setUserProfile] = useState<UserProfile>(EMPTY_PROFILE);
  useEffect(() => { setUserProfile(loadUserProfile(accountKey)); }, [accountKey]);
  const saveProfile = useCallback((p: UserProfile) => {
    setUserProfile(saveUserProfile(accountKey, p));
  }, [accountKey]);
  const revealPrivateKey = useCallback(async (): Promise<string> => {
    // Only the open, synced wallet's key may be revealed — never an
    // unsynced local wallet left over from a failed Drive sync.
    if (!googleProfile || openWalletRef.current?.sub !== googleProfile.sub) {
      throw new Error('WALLET_SYNC_SIGNIN_REQUIRED');
    }
    return exportAutoWalletPrivateKey(googleProfile.sub);
  }, [googleProfile]);
  const value = useMemo<AppCtx>(() => ({
    lang, setLang, t, route, go, section, demo, setDemo, resetDemo,
    address, chainId, connecting, connect, disconnect, switchChain,
    isOwner, isAdminEmail, demoAdmin, setDemoAdmin, adminUnlocked: isOwner || isAdminEmail || (!isDeployed && demoAdmin),
    deployed: isDeployed, onchainBalances, onchainPoints, onchainPools, onchainStaking, refreshOnchain,
    favorites, toggleFavorite, slippage, setSlippage, txs, addTx, toast, toasts, errText,
    modRecord, escrowCase, warnDismissed, dismissWarning: () => setWarnDismissed(true),
    invalidCodeAttempts: isDeployed ? chainInvalidAttempts : demo.moderation.invalidCodeAttempts,
    refreshModeration, doModAction, doConfiscate, doSubmitAppeal, doEscrowAdmin,
    googleProfile, googleConfigured: googleConfigured(), setGoogleProfile, googleSignOut,
    walletLinks, linkWalletToGoogle, unlinkWalletFromGoogle,
    cloudBackupUpload, cloudBackupRestore, cloudBackupDelete, revealPrivateKey,
    userProfile, saveUserProfile: saveProfile,
  }), [lang, setLang, t, route, go, section, demo, setDemo, resetDemo, address, chainId, connecting,
    connect, disconnect, switchChain, isOwner, isAdminEmail, demoAdmin, onchainBalances, onchainPoints, onchainPools, onchainStaking,
    refreshOnchain, favorites, toggleFavorite, slippage, setSlippage, txs, addTx, toast, toasts, errText,
    modRecord, escrowCase, warnDismissed, chainInvalidAttempts, refreshModeration,
    doModAction, doConfiscate, doSubmitAppeal, doEscrowAdmin,
    googleProfile, googleSignOut, walletLinks, linkWalletToGoogle,
    unlinkWalletFromGoogle, cloudBackupUpload, cloudBackupRestore, cloudBackupDelete, revealPrivateKey,
    userProfile, saveProfile]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
