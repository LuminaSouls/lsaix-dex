import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isAddress, type Address, type LocalAccount } from 'viem';
import { dict, isLang, type Dict, type Lang } from '../i18n';
import type { ChainId } from '../config/chains';
import { assertTradingChain } from '../config/chains';
import { isAdminWallet, OWNER_ADDRESS } from '../config/contracts';
import { BUILTIN_TOKENS, registerCustomTokens, type Token, type TokenSymbol } from '../config/tokens';
import {
  readLocalWallet, loadLocalMeta, saveLocalWalletSecret, deleteLocalWallet,
  listLocalWallets, switchLocalWallet, deleteOneLocalWallet,
  deleteGoogleWallet, migrateLegacyGoogleWallet,
  type WalletMeta, type SecretKind, type WalletRecord,
} from '../wallet/storage';
import {
  clearWalletPassword, hasWalletPassword, setWalletPassword,
  verifyWalletPassword,
} from '../wallet/password';
import {
  fetchBalances, fetchPools, swapOnChain, addLiquidityOnChain, removeLiquidityOnChain,
  createPairOnChain, faucetOnChain, sendOnChain, waitTx, fetchFeeBps, readCustomToken,
  type OnChainPool,
} from '../chain/client';
import { isPlausibleDiscordId, isPlausibleHandle, isPlausiblePromoCode, isTxHash, normalizePromoCode, safeHttpsUrl, sanitizeSymbol, sanitizeText } from '../utils/security';
import * as R from '../chain/rewards';
import * as L from '../chain/launch';
import * as M from '../chain/moderation';
import { moderationDeployed, escrowDeployed } from '../config/contracts';
import * as E from '../chain/escrow';
import * as B from '../chain/badges';
import { ensureDriveAccess, clearDriveAccess } from '../auth/driveAuth';
import {
  claimFuturesFaucetOnChain, withdrawFuturesOnChain,
} from '../futures/onchain';
import {
  uploadCloudBackup, restoreCloudBackup, deleteCloudBackup, findCloudBackup,
  downloadCloudBackups, parseCloudBackupAddress, restoreCloudBackupJsons,
} from '../auth/driveBackup';
import {
  loadUserProfile, saveUserProfile, profileAccountKey, EMPTY_PROFILE, type UserProfile,
} from './profile';

export interface PlatformSettings {
  announcement: string; announcementVisible: boolean;
  website: string; xUrl: string; discordUrl: string; supportEmail: string;
  features: { trade: boolean; stake: boolean; launch: boolean; checkin: boolean };
  pointsPer10k: number; socialPoints: number;
  referralReferrerPoints: number; referralInviteePoints: number;
  nftMintDate: string; nftMintPrice: string; nftOpenSeaUrl: string; nftAnnouncement: string;
  launchAnnouncement: string; launchMinLiquidityBps: number; launchMaxLockDays: number;
  faucetSoul: number; faucetCooldownHours: number;
  /** internal: referral-points default migrated 100 -> 20 */
  referralPointsMigrated?: boolean;
}
export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  announcement: 'Season 0 on Robinhood Chain Testnet — contracts are live on-chain; trade, stake and climb the leaderboard for OG / WL / FCFS mint spots.',
  announcementVisible: true,
  website: 'https://luminasouls.xyz', xUrl: 'https://x.com/LuminaSoulsNFT',
  discordUrl: '', supportEmail: 'support@luminasouls.xyz',
  features: { trade: true, stake: true, launch: true, checkin: true },
  pointsPer10k: 10, socialPoints: 50, referralReferrerPoints: 20, referralInviteePoints: 50,
  nftMintDate: '', nftMintPrice: '', nftOpenSeaUrl: 'https://opensea.io/collection/lumina-souls-283552440/overview',
  nftAnnouncement: '', launchAnnouncement: '', launchMinLiquidityBps: 5000, launchMaxLockDays: 365,
  faucetSoul: 0.01, faucetCooldownHours: 24,
};
export interface Activity { id: string; kind: string; label: string; at: number; hash?: string; status: 'pending' | 'success' | 'failed'; owner?: string; }
interface Ctx {
  lang: Lang; t: Dict; rtl: boolean; setLang: (l: Lang) => void;
  chainId: ChainId; setChainId: (c: ChainId) => void;
  meta: WalletMeta | null; address: Address | null; booted: boolean;
  unlocked: boolean; account: LocalAccount | null; secretKind: SecretKind | null;
  biometricEnabled: boolean; setBiometricEnabled: (v: boolean) => void;
  balances: Record<string, bigint>; poolsOnChain: OnChainPool[]; stakingOnChain: R.StakeData | null; loading: boolean; error: string | null;
  activity: Activity[];
  tokens: Token[]; customTokens: Token[];
  importCustomToken: (address: Address) => Promise<Token>;
  removeCustomToken: (symbol: string) => Promise<void>;
  feeBps: number; isOwner: boolean; adminUnlocked: boolean; ownerAddress: Address;
  /** New owner wallet designated on this device (public address only). */
  designatedOwner: string | null;
  designateOwnerWallet: () => Promise<void>;
  clearDesignatedOwner: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Open the saved local wallet (after lock/exit). */
  unlock: () => Promise<void>; lock: () => void;
  /** Every saved wallet on this device (active first), fully separate. */
  wallets: WalletMeta[];
  /** Switch the open wallet to another saved wallet. */
  switchWallet: (address: string) => Promise<void>;
  /** Add-wallet flow (create/restore) while a wallet is open. */
  addingWallet: boolean;
  startAddWallet: () => void; cancelAddWallet: () => void;
  /** Save a created/restored secret as the local wallet and open it. */
  saveAndOpenWallet: (kind: SecretKind, secret: string, password?: string) => Promise<WalletRecord>;
  removeWallet: () => Promise<void>;
  /** Reveal phrase/key: requires the wallet password set at creation
   *  for this address (Settings also asks the phone fingerprint). */
  revealSecret: (password?: string) => Promise<string>;
  /** Private key derived on-device from the stored secret; never persisted or sent anywhere. */
  revealPrivateKey: (password?: string) => Promise<string>;
  doSwap: (from: TokenSymbol, to: TokenSymbol, amountIn: bigint, minOut: bigint, route?: TokenSymbol[], deadlineMin?: number) => Promise<void>;
  doAdd: (a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint) => Promise<void>;
  doRemove: (a: TokenSymbol, b: TokenSymbol, pct: number) => Promise<void>;
  doCreatePool: (a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint) => Promise<void>;
  /** Combined faucet: SOUL leg and/or futures USDT leg (withdrawn to
   *  the wallet) in one flow; resolves with what arrived, throws the
   *  first failure after trying every requested leg. */
  doFaucet: (legs: { soul: boolean; futures: boolean }) => Promise<string[]>;
  doSend: (sym: TokenSymbol, to: Address, amount: bigint) => Promise<void>;
  /* stake / rewards / check-in */
  doStake: (amount: bigint, tier: number) => Promise<void>;
  doUnstake: (id: number, early: boolean) => Promise<void>;
  doClaimRewards: (id: number) => Promise<void>;
  doClaimStakingPoints: (id: number) => Promise<void>;
  doCheckIn: () => Promise<void>;
  doSubmitSocial: (handle: string) => Promise<void>;
  doSubmitDiscord: (discordId: string) => Promise<void>;
  doRedeemCode: (code: string) => Promise<void>;
  doClaimReferral: (referrer: Address) => Promise<void>;
  doRegisterReferralCode: () => Promise<void>;
  doApproveReferral: (rec: import('../chain/referral').ReferralRecord) => Promise<void>;
  /* admin */
  doCreateCode: (code: string, points: number, maxUsers: number, expiryDays: number) => Promise<string>;
  doDeactivateCode: (hash: string) => Promise<void>;
  doReviewSocial: (user: Address, approve: boolean) => Promise<void>;
  doReviewDiscord: (user: Address, approve: boolean) => Promise<void>;
  doAwardPoints: (user: Address, amount: number) => Promise<void>;
  doFaucetPause: (pause: boolean) => Promise<void>;
  doFaucetConfig: (soul: number, usdc: number, cooldownHours: number) => Promise<void>;
  doSetFeeTo: (feeTo: Address) => Promise<void>;
  doSetFeeBps: (bps: number) => Promise<void>;
  doSetSchedule: (base: number, milestone: number, cycleEnd: number) => Promise<void>;
  doSetTierApr: (tier: number, aprBps: number) => Promise<void>;
  /* launchpad */
  launchedTokens: Token[];
  doCreateToken: (name: string, symbol: string, totalSupply: bigint, logoUrl: string, description: string) => Promise<L.CreatedTokenRecord>;
  doCreatePresale: (params: L.PresaleParams & { tokenAddress?: Address; metadataURI?: string; tokensRequired: bigint }) => Promise<void>;
  doContribute: (id: number, amountEth: bigint) => Promise<void>;
  doClaimPresale: (id: number) => Promise<void>;
  doRefundPresale: (id: number) => Promise<void>;
  doFinalizePresale: (id: number) => Promise<void>;
  doCancelPresale: (id: number) => Promise<void>;
  /* moderation */
  modRecord: M.ModRecord | null;
  warnDismissed: boolean; dismissWarning: () => void;
  refreshModeration: () => Promise<void>;
  doModAction: (action: 'warn' | 'ban' | 'unban' | 'clearWarnings', user: Address, reason: string) => Promise<void>;
  doConfiscate: (kind: 'points' | 'staking' | 'presale', user: Address, reason: string, presaleId?: number) => Promise<void>;
  invalidCodeAttempts: number;
  escrowCase: E.EscrowCase | null;
  doSubmitAppeal: (caseId: number, text: string, evidenceURI: string, contact: string) => Promise<void>;
  doEscrowAdmin: (action: 'approve' | 'reject' | 'release', caseId: number, reason: string, unban: boolean) => Promise<void>;
  /** Sign-out DELETES the wallet from this device (encrypted copy,
   *  password, data); the Drive backup stays on Drive untouched. */
  signOut: () => Promise<void>;
  platformSettings: PlatformSettings;
  updatePlatformSettings: (patch: Partial<PlatformSettings>) => Promise<void>;
  /** Optional encrypted Google Drive backup (never a login). */
  cloudBackupUpload: (password: string) => Promise<void>;
  /** Google sign-in first: find the encrypted wallet on Drive and
   *  return its address (null = none). Password is asked after. */
  cloudBackupFind: () => Promise<string | null>;
  cloudBackupRestore: (password: string) => Promise<void>;
  cloudBackupDelete: () => Promise<boolean>;
  cloudBackupExists: () => Promise<boolean>;
  doPauseLaunchpad: (pause: boolean) => Promise<void>;
  doSetProjectFeeBps: (bps: number) => Promise<void>;
  doSetCreationFee: (feeWei: bigint) => Promise<void>;
  /* achievement badges (soulbound) */
  doClaimBadge: (id: number, priceWei: bigint) => Promise<void>;
  doCreateBadge: (params: B.BadgeParams) => Promise<void>;
  doUpdateBadge: (id: number, params: B.BadgeParams) => Promise<void>;
  doSetBadgeActive: (id: number, active: boolean) => Promise<void>;
  doSetBadgeWhitelist: (id: number, users: Address[], allowed: boolean) => Promise<void>;
  userProfile: UserProfile;
  saveUserProfile: (p: UserProfile) => Promise<void>;
}
const AppCtx = createContext<Ctx | null>(null);
const zeroBalances = (): Record<string, bigint> =>
  Object.fromEntries(BUILTIN_TOKENS.map((t) => [t.symbol, 0n]));
const PREFS = 'lsaix.prefs.v1'; const ACT = 'lsaix.activity.v2'; const ACT_LEGACY = 'lsaix.activity.v1'; const CUSTOM = 'lsaix.customTokens.v1';

/** Run after the current frame paints (InteractionManager was removed from
 *  RN core). Background work must never gate entering the app. */
const deferAfterPaint = (fn: () => void): (() => void) => {
  let cancelled = false;
  const raf = requestAnimationFrame(() => {
    requestAnimationFrame(() => { if (!cancelled) fn(); });
  });
  return () => { cancelled = true; cancelAnimationFrame(raf); };
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');
  const [chainId, setChainId] = useState<ChainId>(46630);
  const [meta, setMeta] = useState<WalletMeta | null>(null);
  const [wallets, setWallets] = useState<WalletMeta[]>([]);
  const [addingWallet, setAddingWallet] = useState(false);
  const refreshWallets = useCallback(async () => {
    setWallets(await listLocalWallets().catch(() => []));
  }, []);
  const [account, setAccount] = useState<LocalAccount | null>(null);
  const [secretKind, setSecretKind] = useState<SecretKind | null>(null);
  const [booted, setBooted] = useState(false);
  const [biometricEnabled, setBiometricState] = useState(true);
  const [balances, setBalances] = useState<Record<string, bigint>>(zeroBalances());
  const [poolsOnChain, setPoolsOnChain] = useState<OnChainPool[]>([]);
  const [stakingOnChain, setStakingOnChain] = useState<R.StakeData | null>(null);
  const [allActivity, setAllActivity] = useState<Activity[]>([]);
  const [customTokens, setCustomTokens] = useState<Token[]>([]);
  const [feeBps, setFeeBps] = useState(250);
  const [launchedTokens, setLaunchedTokens] = useState<Token[]>([]);
  const [chainModRecord, setChainModRecord] = useState<M.ModRecord | null>(null);
  const [warnDismissed, setWarnDismissed] = useState(false);
  const [chainInvalidAttempts, setChainInvalidAttempts] = useState(0);
  const [chainEscrowCase, setChainEscrowCase] = useState<E.EscrowCase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  useEffect(() => {
    AsyncStorage.getItem('lsaix.platformSettings.v1').then((raw) => {
      if (!raw) return;
      try {
        const p = JSON.parse(raw) as Partial<PlatformSettings>;
        const merged = { ...DEFAULT_PLATFORM_SETTINGS, ...p,
          features: { ...DEFAULT_PLATFORM_SETTINGS.features, ...(p.features ?? {}) } };
        if (!p.referralPointsMigrated && p.referralReferrerPoints === 100) {
          merged.referralReferrerPoints = 20;
        }
        merged.referralPointsMigrated = true;
        if (merged.announcement.includes('contracts are being deployed')) {
          merged.announcement = DEFAULT_PLATFORM_SETTINGS.announcement;
        }
        setPlatformSettings(merged);
      } catch { /* keep defaults */ }
    }).catch(() => undefined);
  }, []);
  const secretRef = useRef<string | null>(null);
  const pendingDriveBackupRef = useRef<string[] | null>(null);
  const openWalletRecord = useCallback((w: WalletRecord) => {
    secretRef.current = w.secret;
    // Wallet switch: drop the previous wallet's balances synchronously
    // so nothing of theirs can render under the new wallet.
    setBalances(zeroBalances());
    setMeta(w.meta); setAccount(w.account); setSecretKind(w.meta.kind);
    setError(null);
  }, []);
  const address = account?.address ?? null;
  // Only the open wallet's own history is ever exposed.
  const activity = useMemo(() => (account
    ? allActivity.filter((a) => a.owner?.toLowerCase() === account.address.toLowerCase()).slice(0, 100)
    : []),
  [allActivity, account]);
  // Editable profile (display name + owned-badge/uploaded avatar), local per account.
  const [userProfile, setUserProfile] = useState<UserProfile>(EMPTY_PROFILE);
  const profileKey = profileAccountKey(address);
  useEffect(() => {
    let live = true;
    void loadUserProfile(profileKey).then((p) => { if (live) setUserProfile(p); });
    return () => { live = false; };
  }, [profileKey]);
  const saveProfile = useCallback(async (p: UserProfile) => {
    setUserProfile(await saveUserProfile(profileKey, p));
  }, [profileKey]);
  // Admin = the unlocked OWNER wallet only: the contract owner wallet,
  // or a new owner wallet designated on this device (see isAdminWallet).
  // No email/Google admin path; contracts enforce onlyOwner on-chain.
  const [designatedOwner, setDesignatedOwner] = useState<string | null>(null);
  useEffect(() => {
    AsyncStorage.getItem('lsaix.designatedOwner.v1').then((v) => {
      if (v && /^0x[0-9a-fA-F]{40}$/.test(v)) setDesignatedOwner(v);
    }).catch(() => undefined);
  }, []);
  const isOwner = !!account && isAdminWallet(account.address, designatedOwner);
  const adminUnlocked = isOwner;
  const t = dict(lang);
  const stateRef = useRef({ account, chainId, address, customTokens, designatedOwner });
  stateRef.current = { account, chainId, address, customTokens, designatedOwner };

  const persistPrefs = useCallback(async (patch: object) => {
    const raw = await AsyncStorage.getItem(PREFS);
    await AsyncStorage.setItem(PREFS, JSON.stringify({ ...(raw ? JSON.parse(raw) : {}), ...patch }));
  }, []);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    // Manual RTL only (Row/drawer flip explicitly): native forceRTL would
    // double-flip after restart and cancel the manual layout.
    void persistPrefs({ lang: l });
  }, [persistPrefs]);
  const setBiometricEnabled = useCallback((v: boolean) => { setBiometricState(v); void persistPrefs({ biometric: v }); }, [persistPrefs]);

  const logActivity = useCallback(async (kind: string, label: string, hash?: string, status: Activity['status'] = 'success') => {
    // Per-wallet history: stamp the open wallet; no wallet, no entry.
    const owner = stateRef.current.account?.address;
    if (!owner) return ''; // no open wallet: no history entry, ever
    const item: Activity = {
      id: `${Date.now()}-${Math.random()}`, kind, label, at: Date.now(), hash, status,
      owner,
    };
    setAllActivity((prev) => { const next = [item, ...prev].slice(0, 300); void AsyncStorage.setItem(ACT, JSON.stringify(next)); return next; });
    return item.id;
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      if (!stateRef.current.address) {
        // Guest / pre-wallet: public pool + staking totals still load
        // (zero-address reads) and loading always settles.
        const zero = '0x0000000000000000000000000000000000000000' as Address;
        const [p, fee, staking] = await Promise.all([
          stateRef.current.chainId === 46630 ? fetchPools(null).catch(() => []) : Promise.resolve([]),
          fetchFeeBps().catch(() => 250),
          stateRef.current.chainId === 46630
            ? R.fetchStaking(zero).catch(() => null)
            : Promise.resolve(null),
        ]);
        setPoolsOnChain(p); setFeeBps(fee);
        if (staking) setStakingOnChain(staking);
      } else if (stateRef.current.address) {
        const [b, p, fee, staking] = await Promise.all([
          fetchBalances(stateRef.current.chainId, stateRef.current.address),
          stateRef.current.chainId === 46630 ? fetchPools(stateRef.current.address) : Promise.resolve([]),
          fetchFeeBps().catch(() => 250),
          stateRef.current.chainId === 46630
            ? R.fetchStaking(stateRef.current.address).catch(() => null)
            : Promise.resolve(null),
        ]);
        setBalances(b); setPoolsOnChain(p); setFeeBps(fee);
        if (staking) setStakingOnChain(staking);
        L.fetchLaunchedTokens().then((list) => {
          setLaunchedTokens(list);
          registerCustomTokens([...stateRef.current.customTokens, ...list]);
        }).catch(() => undefined);
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [prefsRaw, actRaw, customRaw, m] = await Promise.all([
          AsyncStorage.getItem(PREFS), AsyncStorage.getItem(ACT), AsyncStorage.getItem(CUSTOM), loadLocalMeta(),
        ]);
        // Persisted JSON is untrusted (backup restore / tampering): validate
        // shapes before use so a crafted entry can't inject a fake owner
        // address, a javascript: explorer link, or a crash-loop token.
        if (prefsRaw) {
          const p = JSON.parse(prefsRaw) as { lang?: Lang; biometric?: boolean };
          if (isLang(p.lang)) setLangState(p.lang);
          if (typeof p.biometric === 'boolean') setBiometricState(p.biometric);
        }
        void AsyncStorage.removeItem(ACT_LEGACY); // unowned history: never show to everyone
        if (actRaw) {
          const list = (JSON.parse(actRaw) as Activity[]).filter((a) =>
            a && typeof a.label === 'string' && Number.isFinite(a.at)
            && typeof a.owner === 'string'
            && /^0x[0-9a-fA-F]{40}$/.test(a.owner)
            && (a.hash === undefined || isTxHash(a.hash))).slice(0, 300);
          setAllActivity(list);
        }
        if (customRaw) {
          const seen = new Set<string>();
          const list = (JSON.parse(customRaw) as Token[]).filter((tok) => {
            if (!tok || !tok.address || !isAddress(tok.address)) return false;
            if (!Number.isInteger(tok.decimals) || tok.decimals < 0 || tok.decimals > 36) return false;
            const sym = sanitizeSymbol(tok.symbol);
            if (!sym || seen.has(sym) || BUILTIN_TOKENS.some((b) => b.symbol === sym)) return false;
            seen.add(sym);
            tok.symbol = sym; tok.name = sanitizeText(tok.name, 64) || sym; tok.custom = true;
            return true;
          }).slice(0, 50);
          setCustomTokens(list); registerCustomTokens(list);
        }
        setMeta(m);
        // Opening the app opens the saved local wallet. One-time legacy
        // migration: a previously Google-provisioned, Drive-synced
        // wallet already encrypted on this device becomes the local
        // wallet (same address) — no Google sign-in involved.
        let wallet = await readLocalWallet().catch((e: unknown) => {
          setError(e instanceof Error ? e.message : String(e));
          return null;
        });
        if (!wallet && !m) {
          try {
            const rawProfile = await AsyncStorage.getItem('lsaix.googleProfile.v1');
            const sub = rawProfile
              ? (JSON.parse(rawProfile) as { sub?: string }).sub : undefined;
            if (sub) wallet = await migrateLegacyGoogleWallet(sub);
          } catch { /* nothing safe to migrate: onboarding decides */ }
        }
        // An explicit lock/sign-out survives app restart: the saved
        // wallet must NOT sign itself back in. unlock() (explicit
        // user tap) clears the flag and opens it.
        const lockedFlag = await AsyncStorage.getItem('lsaix.walletLocked.v1')
          .catch(() => null);
        if (wallet && lockedFlag !== '1') openWalletRecord(wallet);
        await refreshWallets();
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      finally { setLoading(false); setBooted(true); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Background only: balances/pools load after the first frame paints,
  // so entering the app is never gated on RPC.
  useEffect(() => {
    return deferAfterPaint(() => { void refresh(); });
  }, [chainId, address, refresh]);


  const modRecord: M.ModRecord | null = chainModRecord;
  const refreshModeration = useCallback(async () => {
    if ((!moderationDeployed && !escrowDeployed) || !stateRef.current.address) return;
    try {
      const [rec, attempts] = await Promise.all([
        M.fetchModRecord(stateRef.current.address),
        M.invalidCodeAttemptsOnChain(stateRef.current.address),
      ]);
      setChainModRecord(rec); setChainInvalidAttempts(attempts);
      if (escrowDeployed) {
        setChainEscrowCase(await E.fetchEscrowCaseOf(stateRef.current.address).catch(() => null));
      }
    } catch { /* RPC hiccup: keep previous status */ }
  }, []);
  useEffect(() => {
    setWarnDismissed(false);
    return deferAfterPaint(() => { void refreshModeration(); });
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [address, account?.address]);
  const requireTrading = (allowBanned = false) => {
    assertTradingChain(stateRef.current.chainId);
    const rec = chainModRecord;
    if (!allowBanned && rec?.status === 2) throw new Error('BANNED');
  };
  // Defense in depth behind the Admin screen gate: on-chain admin writes
  // require the unlocked owner wallet (the contracts enforce this too).
  const requireAdmin = () => {
    const ownerWallet = stateRef.current.account
      && isAdminWallet(stateRef.current.account.address,
        stateRef.current.designatedOwner);
    if (!ownerWallet) throw new Error('ADMIN_ONLY');
  };
  const requireAccount = (): LocalAccount => {
    if (!stateRef.current.account) throw new Error('WALLET_LOCKED_OR_EXTERNAL: unlock the built-in test wallet to sign.');
    return stateRef.current.account;
  };
  const runTx = async (kind: string, label: string, fn: () => Promise<string | undefined>) => {
    const hash = await fn();
    if (hash) { const status = await waitTx(hash as `0x${string}`); if (status !== 'success') throw new Error('TX_REVERTED'); }
    await logActivity(kind, label, hash);
    await refresh();
  };
  // Sign-out = delete from this device: encrypted wallet + device key
  // + preserved copies (deleteLocalWallet), wallet password, legacy
  // Google-keyed copies, this wallet's activity + profile. The Google
  // Drive backup is NOT touched (only the Drive access token is
  // cleared); return is by phrase/key or that Drive backup.
  const wipeWalletFromDevice = async () => {
    // Sign-out deletes ONLY the open wallet from this device; other
    // saved wallets stay, fully separate, and the next one opens.
    // The Drive backup is not touched.
    const leaving = stateRef.current.account?.address
      ?? (await loadLocalMeta().catch(() => null))?.address;
    await AsyncStorage.removeItem('lsaix.walletLocked.v1').catch(() => undefined);
    if (leaving) await clearWalletPassword(leaving).catch(() => undefined);
    const promoted = leaving
      ? await deleteOneLocalWallet(leaving).catch(() => null)
      : null;
    if (!promoted) {
      // No wallet remains: also remove legacy Google-keyed copies.
      await deleteLocalWallet().catch(() => undefined);
      try {
        const rawProfile = await AsyncStorage.getItem('lsaix.googleProfile.v1');
        const sub = rawProfile
          ? (JSON.parse(rawProfile) as { sub?: string }).sub : undefined;
        if (sub) await deleteGoogleWallet(sub);
        await AsyncStorage.removeItem('lsaix.googleProfile.v1');
        await AsyncStorage.removeItem('lsaix.googleLinks.v1');
      } catch { /* legacy cleanup is best-effort */ }
      await clearDriveAccess().catch(() => undefined);
    }
    if (leaving) {
      await saveUserProfile(profileAccountKey(leaving), EMPTY_PROFILE)
        .catch(() => undefined);
      setAllActivity((prev) => {
        const next = prev.filter(
          (a) => a.owner?.toLowerCase() !== leaving.toLowerCase());
        void AsyncStorage.setItem(ACT, JSON.stringify(next));
        return next;
      });
    }
    secretRef.current = null;
    setBalances(zeroBalances());
    setAddingWallet(false);
    if (promoted) openWalletRecord(promoted);
    else { setMeta(null); setAccount(null); setSecretKind(null); setError(null); }
    await refreshWallets();
  };
  const value: Ctx = useMemo(() => ({
    lang, t, rtl: lang === 'ar', setLang, chainId,
    setChainId: (c: ChainId) => { if (c === 46630 || c === 1) setChainId(c); },
    meta, address, booted, unlocked: !!account, account, secretKind,
    wallets, addingWallet,
    startAddWallet: () => setAddingWallet(true),
    cancelAddWallet: () => setAddingWallet(false),
    switchWallet: async (addr: string) => {
      await AsyncStorage.removeItem('lsaix.walletLocked.v1').catch(() => undefined);
      const w = await switchLocalWallet(addr);
      setAddingWallet(false);
      openWalletRecord(w);
      await refreshWallets();
    },
    biometricEnabled, setBiometricEnabled, balances, poolsOnChain, stakingOnChain, loading, error, activity, refresh,
    tokens: [...BUILTIN_TOKENS, ...customTokens,
      ...launchedTokens.filter((x) => !customTokens.some((c) => c.symbol === x.symbol))],
    customTokens, launchedTokens, feeBps,
    isOwner, adminUnlocked, ownerAddress: OWNER_ADDRESS, designatedOwner,
    designateOwnerWallet: async () => {
      const addr = stateRef.current.account?.address;
      if (!addr) throw new Error('NO_WALLET');
      await AsyncStorage.setItem('lsaix.designatedOwner.v1', addr);
      setDesignatedOwner(addr);
    },
    clearDesignatedOwner: async () => {
      await AsyncStorage.removeItem('lsaix.designatedOwner.v1');
      setDesignatedOwner(null);
    },
    importCustomToken: async (addr) => {
      const info = await readCustomToken(addr);
      const existing = [...BUILTIN_TOKENS, ...stateRef.current.customTokens];
      if (existing.some((x) => x.address?.toLowerCase() === addr.toLowerCase())) throw new Error('TOKEN_EXISTS');
      let symbol = sanitizeSymbol(info.symbol) || 'CUSTOM';
      if (!Number.isInteger(info.decimals) || info.decimals < 0 || info.decimals > 36) throw new Error('TOKEN_DECIMALS');
      if (existing.some((x) => x.symbol === symbol)) symbol = `${symbol}·${addr.slice(2, 6)}`;
      const tok: Token = { symbol, name: `${sanitizeText(info.name, 48) || symbol} (custom)`, decimals: info.decimals, address: addr, color: '#d8b4fe', glyph: '◆', custom: true };
      const next = [...stateRef.current.customTokens, tok];
      setCustomTokens(next); registerCustomTokens(next);
      await AsyncStorage.setItem(CUSTOM, JSON.stringify(next));
      await refresh();
      return tok;
    },
    removeCustomToken: async (symbol) => {
      const next = stateRef.current.customTokens.filter((x) => x.symbol !== symbol);
      setCustomTokens(next); registerCustomTokens(next);
      await AsyncStorage.setItem(CUSTOM, JSON.stringify(next));
    },
    unlock: async () => {
      await AsyncStorage.removeItem('lsaix.walletLocked.v1').catch(() => undefined);
      const w = await readLocalWallet().catch(() => null)
        ?? await (async () => {
          const first = (await listLocalWallets().catch(() => []))[0];
          return first ? switchLocalWallet(first.address) : null;
        })();
      if (!w) throw new Error('NO_WALLET');
      openWalletRecord(w);
      await refreshWallets();
    },
    lock: () => {
      void AsyncStorage.setItem('lsaix.walletLocked.v1', '1').catch(() => undefined);
      secretRef.current = null;
      setBalances(zeroBalances());
      setAccount(null); setSecretKind(null); setError(null);
    },
    signOut: wipeWalletFromDevice,
    saveAndOpenWallet: async (kind, secret, password) => {
      await AsyncStorage.removeItem('lsaix.walletLocked.v1').catch(() => undefined);
      const w = await saveLocalWalletSecret(kind, secret);
      // Creation by phrase always passes a password/PIN, bound to
      // this wallet's address (each wallet, its own password).
      if (password) await setWalletPassword(w.meta.address, password);
      setAddingWallet(false);
      openWalletRecord(w);
      await refreshWallets();
      return w;
    },
    removeWallet: wipeWalletFromDevice,
    revealSecret: async (password) => {
      if (meta?.address && await hasWalletPassword(meta.address)
        && !(password && await verifyWalletPassword(meta.address, password))) {
        throw new Error('WALLET_PASSWORD_WRONG');
      }
      if (secretRef.current) return secretRef.current;
      const w = await readLocalWallet();
      if (!w) throw new Error('NO_WALLET');
      secretRef.current = w.secret;
      return w.secret;
    },
    revealPrivateKey: async (password) => {
      if (meta?.address && await hasWalletPassword(meta.address)
        && !(password && await verifyWalletPassword(meta.address, password))) {
        throw new Error('WALLET_PASSWORD_WRONG');
      }
      // Derived in memory only, on explicit user request from Settings
      // (behind biometric/device lock + warning). Never stored, logged,
      // or transmitted.
      let secret = secretRef.current;
      if (!secret) {
        const w = await readLocalWallet();
        if (w) { secret = w.secret; secretRef.current = w.secret; }
      }
      if (!secret) throw new Error('NO_WALLET');
      if (secretKind === 'privateKey') return secret.startsWith('0x') ? secret : `0x${secret}`;
      const { mnemonicToAccount } = await import('viem/accounts');
      const pk = mnemonicToAccount(secret, { path: "m/44'/60'/0'/0/0" }).getHdKey().privateKey;
      if (!pk) throw new Error('NO_WALLET');
      return `0x${Array.from(pk).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    },
    doSwap: async (from, to, amountIn, minOut, route, deadlineMin) => {
      if (!platformSettings.features.trade) throw new Error('FEATURE_DISABLED');
      requireTrading();
      if (amountIn <= 0n || minOut < 0n) throw new Error('INVALID_AMOUNT');
      await runTx('swap', `${from} → ${to}`, async () => swapOnChain(requireAccount(), from, to, amountIn, minOut, route, deadlineMin));
    },
    doAdd: async (a, b, amtA, amtB) => {
      requireTrading();
      await runTx('add', `${a}/${b}`, async () => addLiquidityOnChain(requireAccount(), a, b, amtA, amtB, 0.5));
    },
    doRemove: async (a, b, pct) => {
      requireTrading(true); // banned users may still withdraw their own liquidity
        const pool = poolsOnChain.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
        if (!pool) throw new Error('POOL_NOT_FOUND');
        await runTx('remove', `${a}/${b} ${pct}%`, async () => removeLiquidityOnChain(requireAccount(), pool, pct));
    },
    doCreatePool: async (a, b, amtA, amtB) => {
      requireTrading();
      await runTx('createPool', `${a}/${b}`, async () => {
        const acc = requireAccount();
        const h = await createPairOnChain(acc, a, b); if (!/^0x0+$/.test(h)) await waitTx(h); // zero hash = pair already existed
        return addLiquidityOnChain(acc, a, b, amtA, amtB, 0.5);
      });
    },
    doFaucet: async (legs) => {
      requireTrading();
      const acc = requireAccount();
      const arrived: string[] = [];
      const failures: unknown[] = [];
      const leg = async (label: string, fn: () => Promise<string>) => {
        const hash = await fn();
        const status = await waitTx(hash as `0x${string}`);
        if (status !== 'success') throw new Error('TX_REVERTED');
        await logActivity('faucet', label, hash);
        return hash;
      };
      if (legs.soul) {
        try {
          await leg('claim +0.01 SOUL', () => faucetOnChain(acc));
          arrived.push('+0.01 SOUL');
        } catch (e) { failures.push(e); }
      }
      if (legs.futures) {
        try {
          await leg('claim +1000 USDT', () => claimFuturesFaucetOnChain(acc));
          // Futures faucet credits the internal futures balance;
          // withdraw the claimed 1,000 USDT into the wallet in the
          // same flow so it shows in the wallet USDT row.
          try {
            await leg('withdraw 1000 USDT to wallet',
              () => withdrawFuturesOnChain(acc, 1000));
            arrived.push('+1000 USDT');
          } catch (e) {
            failures.push(new Error('FUTURES_WITHDRAW_FAILED'));
            void e;
          }
        } catch (e) { failures.push(e); }
      }
      await refresh();
      if (failures.length) {
        const err = failures[0] as Error;
        // Carry what arrived so the UI can say it precisely.
        (err as Error & { arrived?: string[] }).arrived = arrived;
        throw err;
      }
      return arrived;
    },
    doSend: async (sym, to, amount) => {
      requireTrading();
      if (!isAddress(to) || amount <= 0n) throw new Error('INVALID_RECIPIENT_OR_AMOUNT');
      await runTx('send', `${sym} → ${to.slice(0, 8)}…`, async () => sendOnChain(requireAccount(), sym, to, amount));
    },
    /* stake / rewards / check-in — mainnet lock applies to all */
    doStake: async (amount, tier) => {
      if (!platformSettings.features.stake) throw new Error('FEATURE_DISABLED');
      if (amount <= 0n || !Number.isInteger(tier) || tier < 0 || tier > 4) throw new Error('INVALID_STAKE');
      requireTrading(); await runTx('stake', `SOUL tier ${tier}`, async () => R.stakeOnChain(requireAccount(), amount, tier));
    },
    doUnstake: async (id, early) => {
      requireTrading(); await runTx('unstake', `#${id}`, async () => R.unstakeOnChain(requireAccount(), id, early));
    },
    doClaimRewards: async (id) => {
      requireTrading(); await runTx('claimRewards', `#${id}`, async () => R.claimRewardsOnChain(requireAccount(), id));
    },
    doClaimStakingPoints: async (id) => {
      requireTrading(); await runTx('claimPoints', `#${id}`, async () => R.claimStakingPointsOnChain(requireAccount(), id));
    },
    doCheckIn: async () => {
      if (!platformSettings.features.checkin) throw new Error('FEATURE_DISABLED');
      requireTrading(); await runTx('checkin', 'daily', async () => R.checkInOnChain(requireAccount()));
    },
    doSubmitSocial: async (handle) => {
      if (!isPlausibleHandle(handle)) throw new Error('INVALID_HANDLE');
      handle = handle.trim().replace(/^@/, '');
      requireTrading(); await runTx('social', handle, async () => R.submitSocialOnChain(requireAccount(), handle));
    },
    doSubmitDiscord: async (discordId) => {
      if (!isPlausibleDiscordId(discordId)) throw new Error('INVALID_HANDLE');
      discordId = discordId.trim().replace(/^@/, '');
      requireTrading(); await runTx('discord', discordId, async () => R.submitDiscordOnChain(requireAccount(), discordId));
    },
    doRedeemCode: async (code) => {
      if (!isPlausiblePromoCode(code)) throw new Error('CODE_INVALID_ATTEMPT');
      code = normalizePromoCode(code);
        requireTrading();
        const acc = requireAccount();
        const { hash, ok } = await M.tryRedeemCodeOnChain(acc, code);
        await waitTx(hash);
        await logActivity('redeem', ok ? 'promo code' : 'invalid promo code attempt', hash, ok ? 'success' : 'failed');
        await refresh(); void refreshModeration();
        if (!ok) throw new Error('CODE_INVALID_ATTEMPT');
    },
    doClaimReferral: async (referrer) => {
      const me = stateRef.current.address;
      if (me && referrer.toLowerCase() === me.toLowerCase()) throw new Error('REFERRAL_SELF');
      requireTrading(); await runTx('referral', referrer.slice(0, 10), async () => R.claimReferralOnChain(requireAccount(), referrer));
    },
    doRegisterReferralCode: async () => {
      requireTrading();
      await runTx('referralCode', 'LS', async () => R.registerReferralCodeOnChain(requireAccount()));
    },
    doApproveReferral: async (rec) => {
      requireAdmin();
        requireTrading();
        await runTx('referralApprove', rec.invitee.slice(0, 10), async () =>
          R.approveReferralOnChain(requireAccount(), rec, platformSettings.referralReferrerPoints, platformSettings.referralInviteePoints));
    },
    /* admin */
    doCreateCode: async (code, points, maxUsers, expiryDays) => {
      requireAdmin();
      if (!isPlausiblePromoCode(code)
        || !Number.isInteger(points) || points < 1 || points > 1_000_000
        || !Number.isInteger(maxUsers) || maxUsers < 1 || maxUsers > 100_000
        || !Number.isInteger(expiryDays) || expiryDays < 0 || expiryDays > 3650) {
        throw new Error('INVALID_CODE_PARAMS');
      }
      const hash = R.codeHashOf(normalizePromoCode(code));
        requireTrading();
        const expirySec = expiryDays > 0 ? Math.floor(Date.now() / 1000) + expiryDays * 86400 : 0;
        await runTx('createCode', `${points} pts ×${maxUsers}`, async () => R.createCodeOnChain(requireAccount(), hash, points, maxUsers, expirySec));
      return hash;
    },
    doDeactivateCode: async (hash) => {
      requireAdmin();
      requireTrading(); await runTx('deactivateCode', hash.slice(0, 10), async () => R.deactivateCodeOnChain(requireAccount(), hash));
    },
    doReviewSocial: async (user, approve) => {
      requireAdmin();
      requireTrading(); await runTx(approve ? 'approveSocial' : 'rejectSocial', user.slice(0, 10), async () => approve ? R.approveSocialOnChain(requireAccount(), user) : R.rejectSocialOnChain(requireAccount(), user));
    },
    doReviewDiscord: async (user, approve) => {
      requireAdmin();
      requireTrading(); await runTx(approve ? 'approveDiscord' : 'rejectDiscord', user.slice(0, 10), async () => approve ? R.approveDiscordOnChain(requireAccount(), user) : R.rejectDiscordOnChain(requireAccount(), user));
    },
    doAwardPoints: async (user, amount) => {
      requireAdmin();
      if (!isAddress(user) || !Number.isInteger(amount) || amount < 1 || amount > 1_000_000) throw new Error('INVALID_AWARD');
      requireTrading(); await runTx('award', `${amount} pts`, async () => R.awardPointsOnChain(requireAccount(), user, amount));
    },
    doFaucetPause: async (pause) => {
      requireAdmin();
      requireTrading(); await runTx(pause ? 'faucetPause' : 'faucetUnpause', '', async () => R.faucetPauseOnChain(requireAccount(), pause));
    },
    doFaucetConfig: async (soul, usdc, cooldownHours) => {
      requireAdmin();
      if (!(soul >= 0) || !(usdc >= 0) || !(cooldownHours >= 0)) throw new Error('INVALID_AMOUNT');
        requireTrading();
        await runTx('faucetAmounts', `${soul} SOUL · ${usdc} tUSDC`, async () =>
          R.faucetSetAmountsOnChain(requireAccount(), BigInt(Math.round(soul * 1e6)) * 10n ** 12n, BigInt(Math.round(usdc * 1e6))));
        await runTx('faucetCooldown', `${cooldownHours}h`, async () =>
          R.faucetSetCooldownOnChain(requireAccount(), Math.round(cooldownHours * 3600)));
    },
    doSetFeeTo: async (feeTo) => {
      requireAdmin();
      if (!isAddress(feeTo)) throw new Error('INVALID_ADDRESS');
      requireTrading(); await runTx('setFeeTo', feeTo.slice(0, 10), async () => R.setFeeToOnChain(requireAccount(), feeTo));
    },
    doSetFeeBps: async (bps) => {
      requireAdmin();
      if (!Number.isInteger(bps) || bps < 0 || bps > 500) throw new Error('FEE_BPS_CAP_500');
      requireTrading(); await runTx('setFeeBps', `${bps}`, async () => R.setFeeBpsOnChain(requireAccount(), bps));
    },
    doSetSchedule: async (base, milestone, cycleEnd) => {
      requireAdmin();
      if ([base, milestone, cycleEnd].some((v) => !Number.isInteger(v) || v < 0 || v > 1_000_000)) throw new Error('INVALID_SCHEDULE');
      requireTrading(); await runTx('setSchedule', `${base}/${milestone}/${cycleEnd}`, async () => R.setScheduleOnChain(requireAccount(), base, milestone, cycleEnd));
    },
    doSetTierApr: async (tier, aprBps) => {
      requireAdmin();
      if (!Number.isInteger(tier) || tier < 0 || tier > 4 || !Number.isInteger(aprBps) || aprBps < 0 || aprBps > 100_000) throw new Error('INVALID_APR');
      requireTrading(); await runTx('setTierApr', `tier ${tier} ${aprBps}`, async () => R.setTierAprOnChain(requireAccount(), tier, aprBps));
    },
    doCreateToken: async (name, symbol, totalSupply, logoUrl, description) => {
      if (!platformSettings.features.launch) throw new Error('FEATURE_DISABLED');
      name = sanitizeText(name, 64); symbol = sanitizeSymbol(symbol).toUpperCase();
      description = sanitizeText(description, 280);
      if (!name || !/^[A-Z0-9]{2,12}$/.test(symbol) || totalSupply <= 0n) throw new Error('INVALID_TOKEN');
      if (logoUrl && !safeHttpsUrl(logoUrl)) throw new Error('INVALID_LOGO_URL');
      logoUrl = safeHttpsUrl(logoUrl);
      requireTrading();
      let hash: `0x${string}` | undefined;
      await runTx('createToken', symbol, async () => {
        hash = await L.createTokenOnChain(requireAccount(), name, symbol, totalSupply, L.buildMetadataURI({ name, symbol, logoUrl, description }));
        return hash;
      });
      if (!hash) throw new Error('TOKEN_CREATED_NOT_FOUND');
      return L.fetchCreatedTokenByHash(hash);
    },
    doCreatePresale: async (params) => {
      if (!Number.isInteger(params.liquidityBps) || params.liquidityBps < 0 || params.liquidityBps > 10_000
        || !Number.isInteger(params.lockDays) || params.lockDays < 0 || params.lockDays > 3650
        || params.softCap < 0n || params.hardCap <= 0n || params.softCap > params.hardCap
        || params.minContribution < 0n || params.maxContribution < params.minContribution
        || params.tokensPerEth <= 0n || params.listingTokensPerEth <= 0n
        || !Number.isFinite(params.startTime) || !Number.isFinite(params.endTime)
        || params.endTime <= params.startTime) throw new Error('INVALID_PRESALE');
        requireTrading();
        if (!params.tokenAddress) throw new Error('TOKEN_ADDRESS_REQUIRED');
        await runTx('createPresale', params.symbol, async () => L.createPresaleOnChain(requireAccount(), {
          token: params.tokenAddress!, tokensPerEth: params.tokensPerEth, listingTokensPerEth: params.listingTokensPerEth,
          softCap: params.softCap, hardCap: params.hardCap, minContribution: params.minContribution,
          maxContribution: params.maxContribution, startTime: params.startTime, endTime: params.endTime,
          liquidityBps: params.liquidityBps, lockDays: params.lockDays,
          metadataURI: params.metadataURI ?? '', tokensRequired: params.tokensRequired,
        }));
    },
    doContribute: async (id, amountEth) => {
      if (!Number.isInteger(id) || id < 0 || amountEth <= 0n) throw new Error('INVALID_CONTRIBUTION');
      requireTrading(); await runTx('contribute', `#${id}`, async () => L.contributeOnChain(requireAccount(), id, amountEth));
    },
    doClaimPresale: async (id) => {
      requireTrading(); await runTx('claimPresale', `#${id}`, async () => L.claimPresaleOnChain(requireAccount(), id));
    },
    doRefundPresale: async (id) => {
      requireTrading(); await runTx('refundPresale', `#${id}`, async () => L.refundPresaleOnChain(requireAccount(), id));
    },
    doFinalizePresale: async (id) => {
      requireTrading(); await runTx('finalizePresale', `#${id}`, async () => L.finalizePresaleOnChain(requireAccount(), id));
    },
    doCancelPresale: async (id) => {
      if (!Number.isInteger(id) || id < 0) throw new Error('INVALID_ID');
      requireTrading(); await runTx('cancelPresale', `#${id}`, async () => L.cancelPresaleOnChain(requireAccount(), id));
    },
    modRecord, warnDismissed, dismissWarning: () => setWarnDismissed(true),
    refreshModeration,
    invalidCodeAttempts: chainInvalidAttempts,
    escrowCase: chainEscrowCase,
    doSubmitAppeal: async (caseId, text, evidenceURI, contact) => {
      if (!sanitizeText(text, 2000)) throw new Error('REASON_REQUIRED');
      if (evidenceURI && !safeHttpsUrl(evidenceURI)) throw new Error('INVALID_LOGO_URL');
        requireTrading(true); // banned users CAN appeal
        await runTx('appeal', `#${caseId}`, async () =>
          E.submitAppealOnChain(requireAccount(), caseId, text, safeHttpsUrl(evidenceURI), contact));
        void refreshModeration();
    },
    doEscrowAdmin: async (action, caseId, reason, unban) => {
      requireAdmin();
        requireTrading(true);
        const acc = requireAccount();
        await runTx(`escrow-${action}`, `#${caseId}`, async () =>
          action === 'approve' ? E.approveAppealOnChain(acc, caseId, unban)
            : action === 'reject' ? E.rejectAppealOnChain(acc, caseId, reason)
              : E.releaseToProjectOnChain(acc, caseId));
        void refreshModeration();
    },
    doModAction: async (action, user, reason) => {
      requireAdmin();
      if (!isAddress(user)) throw new Error('INVALID_ADDRESS');
      reason = sanitizeText(reason, 280);
      if ((action === 'warn' || action === 'ban') && !reason) throw new Error('REASON_REQUIRED');
        requireTrading(true);
        const acc = requireAccount();
        await runTx(`mod-${action}`, user.slice(0, 10), async () =>
          action === 'warn' ? M.warnOnChain(acc, user, reason)
            : action === 'ban' ? M.banOnChain(acc, user, reason)
              : action === 'unban' ? M.unbanOnChain(acc, user)
                : M.clearWarningsOnChain(acc, user));
        void refreshModeration();
    },
    doConfiscate: async (kind, user, reason, presaleId) => {
      requireAdmin();
      if (!isAddress(user)) throw new Error('INVALID_ADDRESS');
      reason = sanitizeText(reason, 280);
      if (!reason) throw new Error('REASON_REQUIRED');
      if (kind === 'presale' && (!Number.isInteger(presaleId) || (presaleId ?? -1) < 0)) throw new Error('INVALID_ID');
        requireTrading(true);
        const acc = requireAccount();
        await runTx(`confiscate-${kind}`, user.slice(0, 10), async () =>
          kind === 'points' ? M.confiscatePointsOnChain(acc, user, reason)
            : kind === 'staking' ? M.confiscateStakingOnChain(acc, user, reason)
              : M.confiscatePresaleOnChain(acc, presaleId!, user, reason));
    },
    platformSettings,
    updatePlatformSettings: async (patch) => {
      requireAdmin();
      const next = { ...platformSettings, ...patch, referralPointsMigrated: true,
        features: { ...platformSettings.features, ...(patch.features ?? {}) } };
      setPlatformSettings(next);
      await AsyncStorage.setItem('lsaix.platformSettings.v1', JSON.stringify(next));
    },
    userProfile, saveUserProfile: saveProfile,
    cloudBackupUpload: async (password) => {
      const w = await readLocalWallet();
      if (!w) throw new Error('NO_WALLET');
      const tok = await ensureDriveAccess();
      await uploadCloudBackup(tok, w.meta.kind, w.secret, password);
    },
    cloudBackupFind: async () => {
      const tok = await ensureDriveAccess();
      const jsons = await downloadCloudBackups(tok);
      pendingDriveBackupRef.current = jsons.length ? jsons : null;
      // Newest copy first; restore tries every copy of this wallet.
      for (const json of jsons) {
        const found = parseCloudBackupAddress(json);
        if (found) return found;
      }
      return null;
    },
    cloudBackupRestore: async (password) => {
      const pending = pendingDriveBackupRef.current;
      const restored = pending?.length
        ? await restoreCloudBackupJsons(pending, password)
        : await restoreCloudBackup(await ensureDriveAccess(), password);
      await AsyncStorage.removeItem('lsaix.walletLocked.v1').catch(() => undefined);
      const w = await saveLocalWalletSecret(restored.kind, restored.secret);
      pendingDriveBackupRef.current = null;
      setAddingWallet(false);
      openWalletRecord(w);
      await refreshWallets();
    },
    cloudBackupDelete: async () => deleteCloudBackup(await ensureDriveAccess()),
    cloudBackupExists: async () => !!(await findCloudBackup(await ensureDriveAccess())),
    doPauseLaunchpad: async (pause) => {
      requireAdmin();
      requireTrading(); await runTx(pause ? 'pauseLaunchpad' : 'unpauseLaunchpad', '', async () => L.pauseLaunchpadOnChain(requireAccount(), pause));
    },
    doSetProjectFeeBps: async (bps) => {
      requireAdmin();
      if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new Error('INVALID_BPS');
      requireTrading(); await runTx('setProjectFeeBps', `${bps}`, async () => L.setProjectFeeBpsOnChain(requireAccount(), bps));
    },
    doSetCreationFee: async (feeWei) => {
      requireAdmin();
      if (feeWei < 0n || feeWei > 10n ** 19n) throw new Error('INVALID_FEE');
      requireTrading(); await runTx('setCreationFee', feeWei.toString(), async () => L.setCreationFeeOnChain(requireAccount(), feeWei));
    },
    // Badges: claim is blocked for banned users (requireTrading);
    // admin writes keep the owner gate.
    doClaimBadge: async (id, priceWei) => {
      requireTrading(); await runTx('claimBadge', `#${id}`, async () => B.claimBadgeOnChain(requireAccount(), id, priceWei));
    },
    doCreateBadge: async (params) => {
      requireAdmin();
      requireTrading(); await runTx('createBadge', params.name, async () => B.createBadgeOnChain(requireAccount(), params));
    },
    doUpdateBadge: async (id, params) => {
      requireAdmin();
      requireTrading(); await runTx('updateBadge', `#${id}`, async () => B.updateBadgeOnChain(requireAccount(), id, params));
    },
    doSetBadgeActive: async (id, active) => {
      requireAdmin();
      requireTrading(); await runTx('setBadgeActive', `#${id}`, async () => B.setBadgeActiveOnChain(requireAccount(), id, active));
    },
    doSetBadgeWhitelist: async (id, users, allowed) => {
      requireAdmin();
      requireTrading(); await runTx('setBadgeWhitelist', `#${id}`, async () => B.setBadgeWhitelistOnChain(requireAccount(), id, users, allowed));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [lang, t, setLang, chainId, meta, address, booted, account, secretKind, biometricEnabled, setBiometricEnabled, balances, poolsOnChain, stakingOnChain, loading, error, activity, refresh, logActivity, customTokens, feeBps, isOwner, adminUnlocked, designatedOwner, launchedTokens, modRecord, warnDismissed, chainInvalidAttempts, refreshModeration, chainEscrowCase, platformSettings, userProfile, saveProfile, wallets, addingWallet, refreshWallets]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
export function useApp(): Ctx {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error('useApp outside provider');
  return ctx;
}
