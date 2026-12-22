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
import { connectInjected, getInjected, switchToSepolia } from '../lib/wallet';
import {
  googleConfigured, loadGoogleProfile, loadWalletLinks, saveWalletLinks,
  linkMessage, unlinkMessage, googleSignOut as gisSignOut, ensureDriveAccess,
  encryptLinksBackup, decryptLinksBackup, uploadLinksBackup, downloadLinksBackup,
  deleteLinksBackup, type GoogleProfile, type WalletLink,
} from '../lib/google';
import { readBalances, readPoints } from '../lib/onchain';

export type Route = 'home' | 'trade' | 'pools' | 'stake' | 'launch' | 'rewards' | 'wallet' | 'about' | 'admin' | 'settings' | 'info';
export const ROUTES: Route[] = ['home', 'trade', 'pools', 'stake', 'launch', 'rewards', 'wallet', 'about', 'admin', 'settings', 'info'];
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
export interface TxRecord { id: string; label: string; hash?: string; at: number; demo: boolean; }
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
  const [txs, setTxs] = useState<TxRecord[]>(() => {
    try {
      const v = JSON.parse(ls('lsaix.txs') ?? '[]') as TxRecord[];
      return Array.isArray(v) ? v.filter((x) => x && typeof x.label === 'string'
        && Number.isFinite(x.at) && (x.hash === undefined || isTxHash(x.hash))).slice(0, 100) : [];
    } catch { return []; }
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [onchainBalances, setOnchainBalances] = useState<Record<string, bigint> | null>(null);
  const [onchainPoints, setOnchainPoints] = useState<bigint | null>(null);
  const toastId = useRef(0);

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
    setTxs((prev) => {
      const next = [{ id: `${Date.now()}-${Math.random()}`, label, hash, at: Date.now(), demo: !hash }, ...prev].slice(0, 100);
      lsSet('lsaix.txs', JSON.stringify(next));
      return next;
    });
  }, []);
  const errText = useCallback((e: unknown): string => {
    const msg = e instanceof Error ? e.message : String(e);
    const map: Record<string, [string, string]> = {
      INSUFFICIENT: ['رصيد غير كافٍ', 'Insufficient balance'],
      INSUFFICIENT_TOKENS: ['رصيد العملة غير كافٍ للإيداع في البيع المسبق', 'Insufficient token balance for presale escrow'],
      SLIPPAGE: ['تجاوز الانزلاق المسموح — حاول مجددًا', 'Slippage exceeded — try again'],
      NO_ROUTE: ['لا يوجد مسار سيولة', 'No liquidity route'],
      NO_WALLET: ['لا توجد محفظة متصفح — ثبّت MetaMask أو OKX', 'No browser wallet — install MetaMask or OKX'],
      COOLDOWN: ['الصنبور في فترة انتظار (24 ساعة)', 'Faucet cooling down (24 hours)'],
      FAUCET_PAUSED: ['الصنبور متوقف مؤقتًا', 'Faucet is paused'],
      ALREADY_CHECKED_IN: ['سجلت دخولك اليوم بالفعل', 'Already checked in today'],
      CODE_INVALID: ['الكود غير صحيح', 'Invalid code'],
      CODE_INVALID_ATTEMPT: ['كود غير صالح — سُجّلت المحاولة', 'Invalid code — attempt recorded'],
      FAUCET_ABUSE: ['طلبات صنبور كثيرة — انتظر', 'Too many faucet requests — wait'],
      BANNED: ['حسابك محظور', 'Your account is banned'],
      CODE_INACTIVE: ['الكود معطّل', 'Code is inactive'],
      CODE_EXPIRED: ['انتهت صلاحية الكود', 'Code expired'],
      CODE_ALREADY: ['استخدمت هذا الكود من قبل', 'You already redeemed this code'],
      CODE_FULL: ['اكتمل عدد مستخدمي الكود', 'Code fully redeemed'],
      CODE_EXISTS: ['الكود موجود بالفعل', 'Code already exists'],
      ALREADY_APPROVED: ['تم اعتماد متابعتك من قبل', 'Follow already approved'],
      NO_LP: ['لا توجد سيولة لسحبها', 'No liquidity to remove'],
      NO_POSITION: ['لا يوجد مركز ستيك', 'No staking position'],
      NOT_LIVE: ['البيع المسبق ليس مباشرًا الآن', 'Presale is not live'],
      BELOW_MIN: ['أقل من الحد الأدنى للمساهمة', 'Below minimum contribution'],
      ABOVE_MAX: ['أعلى من الحد الأقصى للمساهمة', 'Above maximum contribution'],
      HARD_CAP: ['سيتجاوز الحد الأقصى للبيع', 'Would exceed hard cap'],
      CANNOT_FINALIZE: ['لا يمكن الإنهاء الآن', 'Cannot finalize now'],
      NOT_FINALIZED: ['لم يتم إنهاء البيع بعد', 'Presale not finalized yet'],
      NOTHING_TO_CLAIM: ['لا شيء لاستلامه', 'Nothing to claim'],
      NO_REFUND: ['الاسترداد غير متاح', 'Refund not available'],
      NOTHING_TO_REFUND: ['لا شيء لاسترداده', 'Nothing to refund'],
      CANNOT_CANCEL: ['لا يمكن الإلغاء', 'Cannot cancel'],
      SYMBOL_TAKEN: ['الرمز مستخدم بالفعل', 'Symbol already taken'],
      NO_TOKEN: ['اختر عملة موجودة أولًا', 'Create/select a token first'],
    };
    if (msg.includes('MAINNET_LOCKED')) return lang === 'ar' ? 'مقفل: التداول على Sepolia فقط، والشبكة الرئيسية للقراءة فقط.' : 'Locked: trading is Sepolia-only; mainnet is read-only.';
    if (msg.includes('User rejected') || msg.includes('user rejected')) return lang === 'ar' ? 'رفضت المعاملة في المحفظة' : 'Transaction rejected in wallet';
    const hit = map[msg];
    if (hit) return lang === 'ar' ? hit[0] : hit[1];
    return msg.length > 220 ? msg.slice(0, 220) + '…' : msg;
  }, [lang]);

  const refreshOnchain = useCallback(async () => {
    if (!isDeployed || !address) return;
    try {
      const [bals, pts] = await Promise.all([
        readBalances(address),
        readPoints(address).catch(() => null),
      ]);
      setOnchainBalances(bals);
      setOnchainPoints(pts ? pts.points : null);
    } catch { /* RPC hiccup: keep previous */ }
  }, [address]);
  useEffect(() => { void refreshOnchain(); }, [refreshOnchain]);

  const connect = useCallback(async () => {
    setConnecting(true);
    try {
      const { address: addr, chainId: cid } = await connectInjected();
      setAddress(addr); setChainId(cid);
      toast(`${translate(lang, 'connected')}: ${addr.slice(0, 6)}…${addr.slice(-4)}`, 'ok');
      if (cid !== 11155111) {
        try { await switchToSepolia(); } catch { /* user can switch manually */ }
      }
    } catch (e) {
      toast(errText(e), 'err');
    } finally { setConnecting(false); }
  }, [lang, toast, errText]);
  const disconnect = useCallback(() => { setAddress(null); setChainId(null); setOnchainBalances(null); }, []);
  const switchChain = useCallback(async () => {
    try { await switchToSepolia(); } catch (e) { toast(errText(e), 'err'); }
  }, [toast, errText]);

  // Wallet events + silent reconnect if already authorized.
  useEffect(() => {
    const p = getInjected();
    if (!p) return;
    let cancelled = false;
    (async () => {
      try {
        const accounts = (await p.request({ method: 'eth_accounts' })) as string[];
        const cid = parseInt((await p.request({ method: 'eth_chainId' })) as string, 16);
        if (!cancelled && accounts[0] && isAddressLike(accounts[0]) && Number.isInteger(cid)) { setAddress(accounts[0] as Address); setChainId(cid); }
      } catch { /* ignore */ }
    })();
    const onAccounts = (accs: string[]) => setAddress(accs[0] && isAddressLike(accs[0]) ? (accs[0] as Address) : null);
    const onChain = (hex: string) => {
      const id = parseInt(hex, 16);
      setChainId(Number.isInteger(id) && id > 0 ? id : null);
    };
    p.on?.('accountsChanged', onAccounts as never);
    p.on?.('chainChanged', onChain as never);
    return () => {
      cancelled = true;
      p.removeListener?.('accountsChanged', onAccounts as never);
      p.removeListener?.('chainChanged', onChain as never);
    };
  }, []);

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

  const [googleProfile, setGoogleProfile] = useState<GoogleProfile | null>(() => loadGoogleProfile());
  const [walletLinks, setWalletLinks] = useState<WalletLink[]>(() => loadWalletLinks());
  const personalSign = useCallback(async (message: string): Promise<string> => {
    const eth = getInjected();
    if (!eth || !address) throw new Error('NO_WALLET');
    const sig = await eth.request({ method: 'personal_sign', params: [message, address] });
    if (typeof sig !== 'string') throw new Error('SIGN_FAILED');
    return sig;
  }, [address]);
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
    const tok = await ensureDriveAccess();
    await uploadLinksBackup(tok, await encryptLinksBackup(walletLinks, password));
  }, [walletLinks]);
  const cloudBackupRestore = useCallback(async (password: string): Promise<boolean> => {
    const tok = await ensureDriveAccess();
    const json = await downloadLinksBackup(tok);
    if (!json) return false;
    const links = await decryptLinksBackup(json, password);
    setWalletLinks(links); saveWalletLinks(links);
    return true;
  }, []);
  const cloudBackupDelete = useCallback(async (): Promise<boolean> =>
    deleteLinksBackup(await ensureDriveAccess()), []);
  const googleSignOut = useCallback(() => { gisSignOut(); setGoogleProfile(null); }, []);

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
  const value = useMemo<AppCtx>(() => ({
    lang, setLang, t, route, go, section, demo, setDemo, resetDemo,
    address, chainId, connecting, connect, disconnect, switchChain,
    isOwner, isAdminEmail, demoAdmin, setDemoAdmin, adminUnlocked: isOwner || isAdminEmail || (!isDeployed && demoAdmin),
    deployed: isDeployed, onchainBalances, onchainPoints, refreshOnchain,
    favorites, toggleFavorite, slippage, setSlippage, txs, addTx, toast, toasts, errText,
    modRecord, escrowCase, warnDismissed, dismissWarning: () => setWarnDismissed(true),
    invalidCodeAttempts: isDeployed ? chainInvalidAttempts : demo.moderation.invalidCodeAttempts,
    refreshModeration, doModAction, doConfiscate, doSubmitAppeal, doEscrowAdmin,
    googleProfile, googleConfigured: googleConfigured(), setGoogleProfile, googleSignOut,
    walletLinks, linkWalletToGoogle, unlinkWalletFromGoogle,
    cloudBackupUpload, cloudBackupRestore, cloudBackupDelete,
  }), [lang, setLang, t, route, go, section, demo, setDemo, resetDemo, address, chainId, connecting,
    connect, disconnect, switchChain, isOwner, isAdminEmail, demoAdmin, onchainBalances, onchainPoints,
    refreshOnchain, favorites, toggleFavorite, slippage, setSlippage, txs, addTx, toast, toasts, errText,
    modRecord, escrowCase, warnDismissed, chainInvalidAttempts, refreshModeration,
    doModAction, doConfiscate, doSubmitAppeal, doEscrowAdmin,
    googleProfile, googleSignOut, walletLinks, linkWalletToGoogle,
    unlinkWalletFromGoogle, cloudBackupUpload, cloudBackupRestore, cloudBackupDelete]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
