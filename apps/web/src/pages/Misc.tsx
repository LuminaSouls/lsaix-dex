import { useState } from 'react';
import { OfficialLinksList } from '../components/OfficialLinks';
import {
  BUILTIN_TOKENS, CHAINS, CONTRACTS, FAUCET_AMOUNTS, FAUCET_EST_FEE_ETH, GAS_FAUCETS, MAX_FEE_BPS, OFFICIAL_LINKS,
  LOGO_IMAGE, contractLabel, refPriceTusdc, tokenDisplayName,
  EXPLORER_URL, GAS_FAUCET_URL, OWNER_ADDRESS, SUPPORT_EMAIL, TRADING_CHAIN_ID, ZERO, explorerAddressUrl, explorerTxUrl, tokenBySymbol, type ContractKey, type TokenSymbol,
} from '../config';
import { formatUnits, type Address } from 'viem';
import {
  boundedInt, downloadText, generatePromoCode, isAddressLike, isTxHash,
} from '../lib/security';
import { normalizePasswordText } from '../lib/passwordText';
import {
  rankEntries, eligibleBelowTop500, drawRandomWinners,
  listHashOf, seedCommitmentOf, toCsv, LB_CONFIG_KEY, DEFAULT_LB_CONFIG,
  type LeaderboardConfig,
} from '../lib/leaderboard';
import { readLeaderboard, readModRecord, readPresaleCount, type EscrowCase, type ModRecord } from '../lib/onchain';
import { useCallback, useEffect, useRef } from 'react';
import { LANGS } from '../i18n';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Empty, NavIcon, Stat, TestnetBadge, TokenIcon } from '../components/ui';
import { WalletStartCard } from '../components/WalletStart';
import { fmtDate, fmtNum, fmtRaw, fmtUsdCompact, parseAmount, shortAddr, timeAgo } from '../lib/format';
import { addAdminLiquidityOnchain, awardPointsOnchain, claimFaucetOnchain, estimateAddLiquidityFeeWei, createCodeOnchain, readFaucetInventory, readFaucetStatus, refillFaucetOnchain, isUidActivatedOnchain, registerReferralCodeOnchain, resolveUidOnchain, sendOnchain, readFeeBps, setFeeBpsOnchain, waitForTx, type FaucetInventoryItem } from '../lib/onchain';
import { fetchBadges, safeBadgeImageUri, type BadgeView } from '../lib/badges';
import {
  FUTURES_FAUCET_AMOUNT_USDT, claimFuturesFaucetOnchain,
  fetchFuturesFaucetStatus, withdrawFuturesOnchain,
} from '../lib/futuresOnchain';
import { qrMatrix } from '../lib/qr';
import { addressFromUid, isNumericUid, uidForAddress } from '../lib/uid';
import {
  changeWalletPassword, hasWalletPassword, privateKeyFromSecret,
  setWalletPassword, walletPasswordError,
} from '../lib/localWallet';
import { ReferralAdmin } from '../components/Referral';
import { loadSettings, saveSettings } from '../lib/settings';
import { Hero } from './HomeTrade';
import { BadgeAdminManager } from '../components/Badges';
import { badgeArtKey, badgeDisplayName } from '../lib/referral';
import { BadgeArtImg } from '../components/BadgeArtImg';
import { ProfileEditor } from '../components/ProfileEditor';
import { LegalLinks } from '../components/Legal';

export function WalletPage() {
  const app = useApp();
  const { t, address, chainId, connect, disconnect, connecting, toast, errText, addTx, lang, refreshOnchain, onchainBalances, onchainPoints, go } = app;
  const tx = useTxConfirm();
  const [busy, setBusy] = useState(false);
  const [walletPanel, setWalletPanel] = useState<'send' | 'receive' | null>(null);
  const [now, setNow] = useState(Date.now());
  const [faucetReadyAt, setFaucetReadyAt] = useState(0);
  const [faucetCooldownSec, setFaucetCooldownSec] = useState(86400);
  // Combined faucet: SOUL leg + futures USDT leg in one flow.
  const [futuresReadyAt, setFuturesReadyAt] = useState(0);
  // null = inventory unknown (read failed); true only on a confirmed
  // on-chain zero — never claim "empty" from a failed read.
  const [soulFaucetEmpty, setSoulFaucetEmpty] = useState<boolean | null>(null);
  const ar = lang === 'ar';
  // Activate-UID button: shown only until the UID resolves on-chain
  // (activation is once, forever). null = still checking, hidden so
  // it never flashes for an already-activated wallet. A local flag
  // remembers a confirmed activation across visits.
  const [uidActivated, setUidActivated] = useState<boolean | null>(null);
  useEffect(() => {
    if (!address) { setUidActivated(null); return undefined; }
    const key = `lsaix.uidActivated.v1.${address.toLowerCase()}`;
    try {
      if (localStorage.getItem(key) === '1') { setUidActivated(true); return undefined; }
    } catch { /* storage unavailable */ }
    let live = true;
    setUidActivated(null);
    void isUidActivatedOnchain(address).then((on) => {
      if (!live) return;
      setUidActivated(on);
      if (on) { try { localStorage.setItem(key, '1'); } catch { /* ignore */ } }
    }).catch(() => { if (live) setUidActivated(false); });
    return () => { live = false; };
  }, [address]);
  // Refresh real balances every time the wallet page opens (and when the
  // account changes); until they land, balances are "loading".
  useEffect(() => { void refreshOnchain(); }, [refreshOnchain]);
  const balancesLoaded = onchainBalances !== null;
  const bal = (sym: string): bigint => onchainBalances?.[sym] ?? 0n;
  const tokenList = BUILTIN_TOKENS;
  const rows = tokenList.map((tok) => {
    const b = bal(tok.symbol);
    const price = refPriceTusdc(tok.symbol);
    const val = (Number(b) / 10 ** tok.decimals) * price;
    return { tok, b, val, price };
  }).sort((x, y) => y.val - x.val);
  const total = rows.reduce((a, r) => a + r.val, 0);
  const loadFaucetStatus = useCallback(async () => {
    if (!address) return;
    const [st, fut, inv] = await Promise.all([
      readFaucetStatus(address).catch(() => null),
      fetchFuturesFaucetStatus(address).catch(() => null),
      readFaucetInventory().catch(() => null),
    ]);
    if (st) {
      setFaucetCooldownSec(Number(st.cooldownSec));
      // Never let a lagging RPC read erase the just-claimed countdown.
      setFaucetReadyAt((prev) => Math.max(prev, st.readyAtMs));
    }
    if (fut) setFuturesReadyAt((prev) => Math.max(prev, fut.readyAtMs));
    if (inv) {
      const soul = inv.find((x) => x.symbol === 'SOUL');
      setSoulFaucetEmpty(!!soul && soul.claimsLeft !== null && soul.claimsLeft === 0n);
    }
  }, [address]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    setFaucetReadyAt(0);
    setFuturesReadyAt(0);
    setSoulFaucetEmpty(null);
    void loadFaucetStatus();
  }, [loadFaucetStatus]);
  const cooldownLeft = faucetReadyAt - now;
  const fmtLeft = (ms: number) => `${String(Math.floor(Math.max(0, ms) / 3600000)).padStart(2, '0')}:${String(Math.floor(Math.max(0, ms) / 60000) % 60).padStart(2, '0')}:${String(Math.floor(Math.max(0, ms) / 1000) % 60).padStart(2, '0')}`;
  const cooldownText = fmtLeft(cooldownLeft);
  const futuresCooldownLeft = futuresReadyAt - now;
  const soulLegReady = cooldownLeft <= 0 && soulFaucetEmpty !== true;
  const futuresLegReady = futuresCooldownLeft <= 0;
  const anyLegReady = soulLegReady || futuresLegReady;
  // Faucet gating uses ONLY the confirmed real ETH balance, and
  // never while balances are still loading.
  const realEth = onchainBalances?.ETH;
  const ethConfirmedZero = !!address && onchainBalances !== null
    && (onchainBalances.ETH ?? 0n) === 0n;
  /* ---- send ---- */
  const [sendSym, setSendSym] = useState('SOUL');
  const [sendMode, setSendMode] = useState<'address' | 'uid'>('address');
  // Ordered send flow: 1) address or UID? 2) coin 3) amount + where.
  const [sendStep, setSendStep] = useState<1 | 2 | 3>(1);
  const [sendTo, setSendTo] = useState('');
  const [sendAmt, setSendAmt] = useState('');
  const sendTok = tokenList.find((x) => x.symbol === sendSym) ?? tokenList[0]!;
  const sendBalance = bal(sendTok.symbol);
  const sendRaw = parseAmount(sendAmt, sendTok.symbol);
  const sendToTrim = sendTo.trim();
  // Send by UID: the small numeric UID resolves against the platform's
  // on-chain participants; the legacy long UID still decodes offline.
  const [uidResolved, setUidResolved] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUidResolved(sendMode === 'uid' ? addressFromUid(sendToTrim) : null);
    if (sendMode === 'uid' && isNumericUid(sendToTrim)) {
      void resolveUidOnchain(sendToTrim)
        .then((a) => { if (live) setUidResolved(a); })
        .catch(() => { if (live) setUidResolved(null); });
    }
    return () => { live = false; };
  }, [sendMode, sendToTrim]);
  const sendDest = sendMode === 'uid' ? (uidResolved ?? '') : sendToTrim;
  const sendSelf = !!address && sendDest.toLowerCase() === address.toLowerCase();
  // Sending the full ETH balance can never cover gas on top.
  const sendEthAll = sendTok.symbol === 'ETH' && sendRaw >= sendBalance && sendRaw > 0n;
  const sendValid = isAddressLike(sendDest) && !sendSelf && sendRaw > 0n
    && sendRaw <= sendBalance && !sendEthAll && balancesLoaded && !busy;
  const doSend = () => {
    if (!sendValid) return;
    const sym = sendTok.symbol; const to = sendDest as Address; const amount = sendRaw;
    tx.confirm({
      title: ar ? `إرسال ${sym}` : `Send ${sym}`,
      to,
      rows: [
        [ar ? 'العملة' : 'Token', sym],
        [ar ? 'المبلغ' : 'Amount', `${fmtRaw(amount, sym, 6)} ${sym}`],
        ...(sendMode === 'uid'
          ? [[ar ? 'إلى UID' : 'To UID', sendToTrim.toUpperCase()] as [string, string],
             [ar ? 'عنوان المحفظة' : 'Wallet address', to] as [string, string]]
          : [[ar ? 'إلى' : 'To', shortAddr(to)] as [string, string]]),
      ],
      platformFeeSoul: null,
      networkFee: t('gasPaidInEth'),
      total: `${fmtRaw(amount, sym, 6)} ${sym}`,
      action: async () => {
        setBusy(true);
        try {
          if (!address) { await connect(); return; }
          const h = await sendOnchain(sym, to, amount);
          addTx(`${t('send')} ${fmtRaw(amount, sym, 6)} ${sym} → ${shortAddr(to)}`, h);
          toast(t('txSent'), 'ok'); setSendAmt(''); void refreshOnchain();
          return h;
        } finally { setBusy(false); }
      },
    });
  };
  /* ---- owned badge NFTs ---- */
  const [ownedBadges, setOwnedBadges] = useState<BadgeView[] | null>(null);
  const [nftErr, setNftErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!address) { setOwnedBadges(null); return undefined; }
    setOwnedBadges(null);
    fetchBadges(address)
      .then((all) => { if (live) { setOwnedBadges(all.filter((b) => b.owned)); setNftErr(null); } })
      .catch((e) => { if (live) { setOwnedBadges([]); setNftErr(errText(e)); } });
    return () => { live = false; };
  }, [address, errText]);
  const qr = address ? qrMatrix(address) : null;
  // One button, both faucets, one confirmation frame: 0.01 SOUL from
  // the SOUL faucet + 1,000 USDT from the futures faucet, withdrawn
  // straight into this wallet (USDT row) in the same flow. A leg on
  // cooldown (or a confirmed-empty SOUL faucet) is skipped with a
  // clear line in the frame; the available leg still runs.
  const claim = () => {
    if (!address) { go('settings'); return; }
    if (ethConfirmedZero || !anyLegReady) return;
    const soulReady = soulLegReady;
    const futReady = futuresLegReady;
    const soulSkip = soulFaucetEmpty === true
      ? (ar ? 'صنبور SOUL فارغ حاليًا — بانتظار إعادة التمويل من الإدارة' : 'SOUL faucet is empty right now — awaiting refill by the team')
      : (ar ? `SOUL في فترة انتظار (${cooldownText})` : `SOUL on cooldown (${cooldownText})`);
    const futSkip = ar
      ? `USDT العقود الآجلة في فترة انتظار (${fmtLeft(futuresCooldownLeft)})`
      : `Futures USDT on cooldown (${fmtLeft(futuresCooldownLeft)})`;
    tx.confirm({
      title: t('claimFaucet'),
      minimal: true,
      rows: [
        ['SOUL', soulReady ? '+0.01 SOUL' : soulSkip],
        ['USDT', futReady
          ? `+${FUTURES_FAUCET_AMOUNT_USDT.toLocaleString('en-US')} USDT ${ar ? 'إلى محفظتك' : 'to your wallet'}`
          : futSkip],
      ] as [string, string][],
      platformFeeSoul: null,
      networkFee: `~${FAUCET_EST_FEE_ETH} ETH`,
      closeOnSuccess: true,
      after: () => {
        if (soulReady) setFaucetReadyAt(Date.now() + faucetCooldownSec * 1000);
        if (futReady) setFuturesReadyAt(Date.now() + 24 * 3600 * 1000);
        void loadFaucetStatus();
      },
      action: async () => {
        setBusy(true);
        const arrived: string[] = [];
        const failures: unknown[] = [];
        let lastHash: string | undefined;
        try {
          if (!address) { await connect(); throw new Error('NO_WALLET'); }
          if (soulReady) {
            try {
              const h = await claimFaucetOnchain();
              await waitForTx(h);
              lastHash = h;
              addTx(`${t('claimFaucet')} · +0.01 SOUL`, h);
              arrived.push('+0.01 SOUL');
            } catch (e) { failures.push(e); }
          }
          if (futReady) {
            try {
              const h = await claimFuturesFaucetOnchain();
              await waitForTx(h);
              lastHash = h;
              addTx(`${t('claimFaucet')} · +${FUTURES_FAUCET_AMOUNT_USDT} USDT`, h);
              // The futures faucet credits the internal futures
              // balance; withdraw the claimed amount into the wallet
              // in the same flow so it shows in the USDT row.
              try {
                const wh = await withdrawFuturesOnchain(FUTURES_FAUCET_AMOUNT_USDT);
                await waitForTx(wh);
                lastHash = wh;
                addTx(ar ? 'سحب USDT إلى المحفظة' : 'Withdraw USDT to wallet', wh);
                arrived.push(`+${FUTURES_FAUCET_AMOUNT_USDT} USDT`);
              } catch (e) {
                toast(ar
                  ? `وصل ${FUTURES_FAUCET_AMOUNT_USDT} USDT إلى رصيد العقود الآجلة، وتعذّر سحبه للمحفظة الآن — اسحبه من صفحة العقود الآجلة.`
                  : `${FUTURES_FAUCET_AMOUNT_USDT} USDT reached your futures balance, but withdrawing to the wallet failed — withdraw it from the Futures page.`, 'err');
                failures.push(e);
              }
            } catch (e) { failures.push(e); }
          }
          void refreshOnchain();
          void loadFaucetStatus();
          if (arrived.length) {
            toast(ar
              ? `وصل إلى محفظتك: ${arrived.join(' · ')} ✓`
              : `Arrived in your wallet: ${arrived.join(' · ')} ✓`, 'ok');
          }
          if (failures.length) throw failures[0];
          return lastHash;
        } finally { setBusy(false); }
      },
    });
  };
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('wallet')}</h1><TestnetBadge /></div>
        <p>{t('walletNote')}</p>
      </div>
      {tx.element}
      <div className="grid cols-3 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('totalValue')} v={balancesLoaded ? fmtUsdCompact(total) : '…'} />
        <Stat k={t('myPoints')} v={onchainPoints !== null ? fmtNum(Number(onchainPoints), 0) : '…'} />
        <Stat k={t('network')} v="Robinhood Chain Testnet" />
      </div>
      {address && uidForAddress(address) && (
        <div className="card uid-card" style={{ marginBottom: 16 }}>
          <div className="row wrap" style={{ gap: 10, alignItems: 'center' }}>
            <span className="grow" style={{ minWidth: 0 }}>
              <span className="small muted">{ar ? 'معرّف حسابك (UID)' : 'Your account UID'}</span><br />
              <b className="mono num" dir="ltr">{uidForAddress(address)}</b>
            </span>
            <button type="button" className="btn sm primary" onClick={() => {
              void navigator.clipboard?.writeText(uidForAddress(address)!); toast(t('copied'), 'ok');
            }}>{ar ? 'نسخ UID' : 'Copy UID'}</button>
            {uidActivated === false && (
            <button type="button" className="btn sm" onClick={() => tx.confirm({
              title: ar ? 'تفعيل الإرسال عبر UID' : 'Activate send-by-UID',
              rows: [['UID', uidForAddress(address)!],
                [ar ? 'المحفظة' : 'Wallet', address]],
              platformFeeSoul: null,
              networkFee: t('gasPaidInEth'),
              total: '0 SOUL',
              action: async () => {
                const h = await registerReferralCodeOnchain();
                addTx(ar ? 'تفعيل UID' : 'UID activation', h);
                toast(t('success'), 'ok');
                return h;
              },
              after: () => {
                setUidActivated(true);
                try {
                  localStorage.setItem(
                    `lsaix.uidActivated.v1.${address.toLowerCase()}`, '1');
                } catch { /* ignore */ }
              },
            })}>{ar ? 'تفعيل UID' : 'Activate UID'}</button>
            )}
          </div>
          <p className="xs muted" style={{ marginTop: 8 }}>{ar
            ? 'شارك الـUID ليستلم أي حساب داخل المنصة بإرسال عبر UID، بدل مشاركة عنوان المحفظة.'
            : 'Share your UID so anyone on the platform can send to you by UID instead of your wallet address.'}</p>
        </div>
      )}
      <div className="wallet-quick-actions" role="group" aria-label={t('walletActions')}>
        <button type="button" className={`wallet-action${walletPanel === 'send' ? ' active' : ''}`}
          aria-pressed={walletPanel === 'send'}
          onClick={() => { setSendStep(1); setWalletPanel((v) => v === 'send' ? null : 'send'); }}>
          <NavIcon name="send" size={25} /><span>{t('send')}</span>
        </button>
        <button type="button" className={`wallet-action${walletPanel === 'receive' ? ' active' : ''}`}
          aria-pressed={walletPanel === 'receive'}
          onClick={() => setWalletPanel((v) => v === 'receive' ? null : 'receive')}>
          <NavIcon name="receive" size={25} /><span>{t('receive')}</span>
        </button>
        <button type="button" className="wallet-action" onClick={() => go('trade')}>
          <NavIcon name="swap" size={25} /><span>{t('swap')}</span>
        </button>
        <button type="button" className="wallet-action" onClick={() => go('stake')}>
          <NavIcon name="stake" size={25} /><span>{t('navStake')}</span>
        </button>
      </div>
      {walletPanel === 'send' && (
      <div className="card" id="sec-send">
        <h3><span className="row" style={{ gap: 8 }}>
          <NavIcon name="send" size={20} />{t('send')}</span></h3>
        <p className="small muted" aria-live="polite">
          {ar ? `الخطوة ${sendStep} من 3: ` : `Step ${sendStep} of 3: `}
          <b>{sendStep === 1
            ? (ar ? 'عبر العنوان ولا UID؟' : 'By address or UID?')
            : sendStep === 2
              ? (ar ? 'اختر العملة' : 'Choose the coin')
              : (ar ? 'هدفع كام ولأي عنوان؟' : 'How much, and to which address?')}</b>
        </p>
        {sendStep === 1 && (<>
        <div className="row" style={{ gap: 10 }} role="group"
          aria-label={ar ? 'طريقة الإرسال' : 'Send method'}>
          <button type="button" className={`btn grow${sendMode === 'address' ? ' primary' : ''}`}
            aria-pressed={sendMode === 'address'}
            onClick={() => { setSendMode('address'); setSendTo(''); setSendStep(2); }}>
            {ar ? 'إرسال إلى عنوان' : 'Send to address'}</button>
          <button type="button" className={`btn grow${sendMode === 'uid' ? ' primary' : ''}`}
            aria-pressed={sendMode === 'uid'}
            onClick={() => { setSendMode('uid'); setSendTo(''); setSendStep(2); }}>
            {ar ? 'إرسال عبر UID' : 'Send by UID'}</button>
        </div>
        </>)}
        {sendStep === 2 && (<>
        <div className="field"><span>{t('chooseToken')}</span>
          <div className="token-choice-grid">
            {tokenList.map((tok) => (
              <button key={tok.symbol} type="button"
                className={`token-choice${sendTok.symbol === tok.symbol ? ' selected' : ''}`}
                aria-pressed={sendTok.symbol === tok.symbol}
                onClick={() => { setSendSym(tok.symbol); setSendStep(3); }}>
                <TokenIcon sym={tok.symbol} size={30} />
                <span className="grow"><b>{tok.symbol}</b><br />
                  <span className="xs muted">{tokenDisplayName(tok, lang)}</span></span>
                <span className="num small">{balancesLoaded ? fmtRaw(bal(tok.symbol), tok.symbol, 6) : '…'}</span>
              </button>
            ))}
          </div>
        </div>
        <button type="button" className="btn ghost block"
          onClick={() => setSendStep(1)}>{t('back')}</button>
        </>)}
        {sendStep === 3 && (<>
        <label className="field"><span>{sendMode === 'uid'
          ? (ar ? 'UID المستلم' : 'Recipient UID')
          : (ar ? 'عنوان المستلم (شبكة Robinhood Chain التجريبية)' : 'Recipient address (Robinhood Chain Testnet)')}</span>
          <input className="input mono" dir="ltr"
            maxLength={sendMode === 'uid' ? 10 : 42}
            inputMode={sendMode === 'uid' ? 'numeric' : undefined}
            placeholder={sendMode === 'uid' ? '1234567890' : '0x…'}
            value={sendTo}
            onChange={(e) => setSendTo(sendMode === 'uid'
              ? e.target.value.replace(/[^0-9]/g, '') : e.target.value)} /></label>
        {sendMode === 'uid' && uidResolved && (
          <p className="small muted">{ar ? 'محفظة المستلم: ' : 'Recipient wallet: '}
            <b className="mono num" dir="ltr">{uidResolved}</b></p>)}
        {sendToTrim !== '' && sendMode === 'address' && !isAddressLike(sendToTrim) && (
          <p className="small danger">{ar ? 'العنوان غير صالح؛ يجب أن يبدأ بـ0x متبوعًا بـ40 حرفًا سداسيًا عشريًا.' : 'Invalid address — must be 0x followed by 40 hex characters.'}</p>)}
        {sendToTrim !== '' && sendMode === 'uid' && !uidResolved && (
          <p className="small danger">{isNumericUid(sendToTrim)
            ? (ar ? 'جارٍ البحث عن UID… إن لم يظهر فالمحفظة بلا نشاط على المنصة بعد، أو الرقم غير صحيح.'
              : 'Looking up UID… if it does not resolve, that wallet has no platform activity yet, or the number is wrong.')
            : (ar ? 'الـUID أرقام فقط من 10 خانات.' : 'UID is digits only, 10 numbers.')}</p>)}
        {sendSelf && <p className="small danger">{ar ? 'هذا هو حسابك نفسه.' : 'That is your own account.'}</p>}
        <label className="field"><span>{ar ? 'المبلغ' : 'Amount'} · {ar ? 'المتاح' : 'Available'}:{' '}
          <b className="num">{balancesLoaded ? `${fmtRaw(sendBalance, sendTok.symbol, 6)} ${sendTok.symbol}` : '…'}</b></span>
          <span className="row">
            <input className="input grow" dir="ltr" inputMode="decimal" placeholder="0.0"
              value={sendAmt} onChange={(e) => setSendAmt(e.target.value)} />
            <button className="btn sm" disabled={!balancesLoaded || sendBalance === 0n} onClick={() => {
              const maxRaw = sendTok.symbol === 'ETH'
                ? (sendBalance > 500000000000000n ? sendBalance - 500000000000000n : 0n)
                : sendBalance;
              setSendAmt(formatUnits(maxRaw, sendTok.decimals));
            }}>MAX</button>
          </span></label>
        {sendRaw > sendBalance && balancesLoaded && (
          <p className="small danger">{ar ? 'المبلغ أكبر من رصيدك.' : 'Amount exceeds your balance.'}</p>)}
        {sendEthAll && sendRaw <= sendBalance && (
          <p className="small danger">{ar ? 'احتفظ بكمية من ETH لرسوم الشبكة؛ لا يمكنك إرسال الرصيد بالكامل.' : 'Keep some ETH for the network fee — you cannot send the full balance.'}</p>)}
        <div className="kv"><span className="k">{ar ? 'هدفع' : 'You pay'}</span>
          <span className="v num"><b>{sendAmt || '0'} {sendTok.symbol}</b></span></div>
        <div className="kv"><span className="k">{ar ? 'إلى' : 'To'}</span>
          <span className="v mono small" dir="ltr">{sendMode === 'uid'
            ? `UID ${sendToTrim || '—'}${uidResolved ? ` · ${shortAddr(uidResolved)}` : ''}`
            : (sendToTrim ? shortAddr(sendToTrim) : '—')}</span></div>
        {!address ? (
          <button className="btn primary big block" onClick={() => go('settings')}>
            {t('connectWallet')}</button>
        ) : (
          <button className="btn primary big block" disabled={!sendValid} onClick={doSend}>
            {ar ? `إرسال ${sendTok.symbol}` : `Send ${sendTok.symbol}`}</button>
        )}
        <p className="xs muted">{ar
          ? 'الإرسال متاح على شبكة Robinhood Chain التجريبية فقط، والعملات تجريبية بلا قيمة حقيقية. تحقق من العنوان بعناية؛ لا يمكن إلغاء المعاملة بعد إرسالها.'
          : 'Robinhood Chain testnet only; tokens have no real value. Double-check the address — transfers cannot be undone.'}</p>
        <button type="button" className="btn ghost block"
          onClick={() => setSendStep(2)}>{t('back')}</button>
        </>)}
      </div>
      )}
      {walletPanel === 'receive' && (
      <div className="card" id="sec-receive">
        <h3><span className="row" style={{ gap: 8 }}>
          <NavIcon name="receive" size={20} />{t('receive')}</span></h3>
        {address ? (
          <>
            {qr && (
              <div style={{ display: 'grid', placeItems: 'center', margin: '4px 0 10px' }}>
                <svg width={184} height={184} viewBox="-4 -4 37 37" role="img"
                  aria-label={ar ? 'رمز QR لعنوان محفظتك' : 'QR code of your wallet address'}
                  style={{ background: '#fff', borderRadius: 12, padding: 0 }}>
                  <rect x={-4} y={-4} width={37} height={37} fill="#fff" />
                  <path fill="#111" d={qr.flatMap((row, y) => row.map((dark, x) =>
                    dark ? `M${x} ${y}h1v1h-1z` : '')).join('')} />
                </svg>
              </div>
            )}
            <p className="mono small" dir="ltr" style={{ overflowWrap: 'anywhere', textAlign: 'center' }}>{address}</p>
            {uidForAddress(address) && (
              <p className="small" style={{ textAlign: 'center', overflowWrap: 'anywhere' }}>
                UID: <b className="mono num" dir="ltr">{uidForAddress(address)}</b></p>
            )}
            <button className="btn primary block" onClick={() => {
              void navigator.clipboard?.writeText(address); toast(t('copied'), 'ok');
            }}>{t('copyAddress')}</button>
            <p className="xs muted">{ar
              ? 'شارك هذا العنوان لاستلام عملات شبكة Robinhood Chain التجريبية فقط. لا ترسل أموالًا حقيقية على الشبكة الرئيسية إلى هذا العنوان.'
              : 'Share this address to receive Robinhood Chain test tokens only. Do not send real mainnet funds to it from here.'}</p>
          </>
        ) : (
          <>
            <p className="small muted">{ar
              ? 'أنشئ محفظة أو استردها لعرض عنوانك ورمز الاستجابة السريعة.'
              : 'Create or recover your wallet to show your address + QR.'}</p>
            <button className="btn primary big block" onClick={() => go('settings')}>
              {t('connectWallet')}</button>
          </>
        )}
      </div>
      )}
      <div className="trade-layout">
        <div className="card" id="sec-portfolio">
          <h2>{t('portfolio')}</h2>
          <p className="small muted">{ar
            ? 'الأرصدة هنا من شبكة Robinhood Chain التجريبية مباشرة (أرصدة السلسلة لمحفظتك).'
            : 'Balances here come straight from the Robinhood Chain testnet (your on-chain wallet balances).'}</p>
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>{t('asset')}</th><th>{t('balance')}</th><th>{t('price')}</th><th>{t('value')}</th><th aria-label={t('send')} /></tr></thead>
            <tbody>
              {rows.map(({ tok, b, val, price }) => (
                <tr key={tok.symbol}>
                  <td><span className="row"><TokenIcon sym={tok.symbol} size={26} /><b>{tok.symbol}</b>
                    <span className="muted small hide-phone">{tokenDisplayName(tok, lang)}</span></span></td>
                  <td className="num">{balancesLoaded ? fmtRaw(b, tok.symbol, 6) : '…'}</td>
                  <td className="num">{fmtUsdCompact(price)}</td>
                  <td className="num">{balancesLoaded ? fmtUsdCompact(val) : '…'}</td>
                  <td><button className="btn sm" disabled={!balancesLoaded || b === 0n}
                    onClick={() => { setSendSym(tok.symbol); setWalletPanel('send');
                      setTimeout(() => document.getElementById('sec-send')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0); }}>
                    {t('send')}</button></td>
                </tr>
              ))}
            </tbody></table></div>
          <>
              <div style={{ height: 16 }} />
              <h3>{t('myPositions')}</h3>
              {(app.onchainPools ?? []).filter((x) => x.lpMine > 0n).length === 0
                ? <Empty text={app.onchainPools === null ? t('loading') : t('noPositions')} />
                : <div className="list">{(app.onchainPools ?? []).filter((x) => x.lpMine > 0n).map((x) => (
                    <div key={x.pair} className="list-item">
                      <TokenIcon sym={x.a} size={26} /><TokenIcon sym={x.b} size={26} />
                      <span className="grow"><b>{x.a}/{x.b}</b></span>
                      <span className="num">{fmtRaw(x.lpMine, 'SOUL', 8)} LP</span>
                    </div>))}</div>}
              <h3>{t('myStakes')}</h3>
              {(app.onchainStaking?.positions ?? []).filter((x) => x.active).length === 0
                ? <Empty text={app.onchainStaking === null ? t('loading') : t('noStakes')} />
                : <div className="list">{(app.onchainStaking?.positions ?? []).filter((x) => x.active).map((x) => (
                    <div key={x.id} className="list-item">
                      <span className="grow"><b>#{x.id}</b></span>
                      <span className="num">{fmtRaw(x.amount, 'SOUL', 6)} SOUL · {(x.aprBps / 100).toFixed(0)}%</span>
                    </div>))}</div>}
          </>
          <div style={{ height: 16 }} />
          <h3 id="sec-history">{t('txHistory')}</h3>
          {app.txs.length === 0 ? <Empty text={t('noTx')} /> : (
            <div className="list tx-history-scroll">
              {app.txs.map((tx) => (
                <div key={tx.id} className="list-item">
                  <span className="grow small">{tx.label}<br />
                    <span className="xs muted">{timeAgo(tx.at, lang)}</span></span>
                  {tx.hash && isTxHash(tx.hash) && <a className="small" target="_blank" rel="noopener noreferrer"
                    href={explorerTxUrl(tx.hash)}>{t('viewTx')} ↗</a>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="grid" style={{ gap: 16 }}>
          <div className="card glow">
            <h3>{t('navWallet')}</h3>
            {address ? (
              <>
                <p className="mono" dir="ltr" style={{ overflowWrap: 'anywhere', textAlign: 'center' }}>{address}</p>
                <p className="small muted">Robinhood Chain Testnet · {t('network')}: <span className="num">{chainId ?? '—'}</span></p>
                <div className="row wrap">
                  <button className="btn sm" onClick={() => { void navigator.clipboard?.writeText(address); toast(t('copied'), 'ok'); }}>{t('copyAddress')}</button>
                  <a className="btn sm" target="_blank" rel="noopener noreferrer" href={explorerAddressUrl(address)}>{t('viewExplorer')} ↗</a>
                  <button className="btn sm danger" onClick={() => {
                    // Sign-out deletes the wallet from this device
                    // (Drive backup untouched) — warn first.
                    if (window.confirm(ar
                      ? 'تسجيل الخروج يحذف المحفظة المفتوحة الآن فقط من هذا الجهاز: نسختها المشفرة وكلمة سرها وبياناتها، وباقي محافظك المحفوظة تبقى كما هي. نسخة Google Drive (إن وجدت) تبقى على Drive. العودة لهذه المحفظة بعبارة الاسترداد أو المفتاح الخاص أو نسخة Drive.'
                      : 'Signing out automatically deletes the wallet from this device: the encrypted copy, its password and its data. Your Google Drive backup (if any) stays on Drive untouched. Return with your recovery phrase, private key, or the Drive backup.')) {
                      disconnect();
                    }
                  }}>{t('signOutLock')}</button>
                </div>
              </>
            ) : (
              <>
                <button className="btn primary big block" onClick={() => go('settings')}>
                  {t('connectWallet')}
                </button>
              </>
            )}
          </div>
          <div className="card" id="sec-faucet">
            <h3><span className="row" style={{ gap: 8 }}><NavIcon name="faucet" size={20} />{t('faucet')}</span></h3>
            <p className="small muted">{t('faucetNote')} · {t('faucetEvery24')} · {t('faucetEstFee')}: ~{FAUCET_EST_FEE_ETH} ETH</p>
            <div className="list">
              {FAUCET_AMOUNTS.map((f) => (
                <div key={f.symbol} className="list-item">
                  <TokenIcon sym={f.symbol} size={26} />
                  <span className="grow"><b>{f.symbol}</b>
                    {address && soulFaucetEmpty === true && (
                      <><br /><span className="xs danger">{ar
                        ? 'الصنبور فارغ حاليًا — بانتظار إعادة التمويل من الإدارة'
                        : 'Faucet empty right now — awaiting refill by the team'}</span></>)}
                    {address && soulFaucetEmpty !== true && cooldownLeft > 0 && (
                      <><br /><span className="xs muted">⏳ {t('faucetCooldown')}{' '}
                        <span className="num" dir="ltr">{cooldownText}</span></span></>)}
                  </span>
                  <span className="num">+{f.amount}</span>
                </div>
              ))}
              <div className="list-item">
                <TokenIcon sym="USDT" size={26} />
                <span className="grow"><b>USDT</b>
                  <br /><span className="xs muted">{ar
                    ? 'صنبور العقود الآجلة — يوصل في محفظتك (صف USDT)'
                    : 'Futures faucet — lands in your wallet (USDT row)'}</span>
                  {address && futuresCooldownLeft > 0 && (
                    <><br /><span className="xs muted">⏳ {t('faucetCooldown')}{' '}
                      <span className="num" dir="ltr">{fmtLeft(futuresCooldownLeft)}</span></span></>)}
                </span>
                <span className="num">+{FUTURES_FAUCET_AMOUNT_USDT.toLocaleString('en-US')}</span>
              </div>
            </div>
            <p className="small muted">{ar
              ? 'زر واحد يطالب بالصنبورين معًا مرة واحدة كل 24 ساعة، ويوصلان في محفظتك. إن كان أحدهما في فترة انتظار أو فارغًا يُطلب المتاح فقط.'
              : 'One button claims both faucets together once every 24 hours, delivered to your wallet. If one is on cooldown or empty, only the available one is claimed.'}</p>
            {(
              <div className="kv"><span className="k">{ar ? 'رصيد ETH الحقيقي' : 'Real ETH balance'}</span>
                <span className="v num">{!address ? '—'
                  : realEth === undefined ? t('loading')
                    : `${fmtRaw(realEth, 'ETH', 6)} ETH`}</span></div>
            )}
            {address && realEth === undefined && (
              <p className="small muted">{ar ? 'نحدّث رصيدك الفعلي من الشبكة…' : 'Refreshing your real balance from the network…'}</p>)}
            {ethConfirmedZero && (
              <p className="small">⚠️ {ar
                ? 'رصيد ETH الفعلي المؤكد صفر، لذلك زر المطالبة معطّل حتى تحصل على ETH للرسوم من صنبور رسمي:'
                : 'Your confirmed real ETH balance is zero, so claiming is disabled until you top up ETH for gas from an official faucet:'}</p>)}
            <p className="small muted">⛽ {t('getGasEth')}:</p>
            <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
              {GAS_FAUCETS.map((f) => (
                <a key={f.url} className="btn sm" href={f.url} target="_blank" rel="noopener noreferrer">{f.name} ↗</a>
              ))}
            </div>
            {!address ? (
              <button className="btn primary big block" onClick={() => go('settings')}>
                {t('connectWallet')}
              </button>
            ) : (
              <button className="btn violet big block" disabled={busy || ethConfirmedZero || !anyLegReady} onClick={() => void claim()}>
                {!anyLegReady
                  ? <>⏳ {t('faucetCooldown')} <span className="num" dir="ltr">{fmtLeft(Math.min(
                      cooldownLeft > 0 ? cooldownLeft : Infinity,
                      futuresCooldownLeft > 0 ? futuresCooldownLeft : Infinity))}</span></>
                  : (ar ? 'المطالبة بالصنبورين معًا' : 'Claim both faucets')}
              </button>
            )}
            {address && (
              <button className="btn ghost block" style={{ marginTop: 8 }}
                onClick={() => void refreshOnchain()}>
                {ar ? 'تحديث الأرصدة' : 'Refresh balances'}</button>
            )}
          </div>
          <div className="card" id="sec-nfts">
            <h3><span className="row" style={{ gap: 8 }}>
              <NavIcon name="nft" size={20} />{ar ? 'شاراتي المسكوكة' : 'My minted badges'}</span></h3>
            <p className="small muted">{t('badgeWalletNote')}</p>
            {nftErr && <div className="notice danger">{nftErr}</div>}
            {!address ? (
              <p className="small muted">{ar
                ? 'أنشئ محفظة أو استردها لعرض الشارات المسكوكة في محفظتك.'
                : 'Create or recover your wallet to see the badges minted in it.'}</p>
            ) : ownedBadges === null ? (
              <p className="small muted">{t('loading')}</p>
            ) : ownedBadges.length === 0 ? (
              <Empty text={ar
                ? 'لم تقم بسك أي شارة بعد. أكمل أحد الإنجازات وقم بسك أول شارة من معرض الشارات.'
                : 'No badge NFTs minted yet. Complete an achievement and mint your first badge from the gallery.'} />
            ) : (
              <div style={{ display: 'grid', gap: 12,
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(140px, 100%), 1fr))' }}>
                {ownedBadges.map((b) => {
                  const artKey = badgeArtKey(b);
                  const uri = safeBadgeImageUri(b.imageURI);
                  return (
                    <div key={b.id} className="card" style={{ padding: 10, borderColor: 'var(--gold)' }}>
                      {artKey || uri ? (
                        <BadgeArtImg artKey={artKey} fallbackSrc={uri}
                          alt={badgeDisplayName(b.name, lang)}
                          style={{ width: '100%', aspectRatio: '1', objectFit: 'contain',
                            borderRadius: 10, background: 'var(--bg-2)', display: 'block' }} />
                      ) : (
                        <div style={{ width: '100%', aspectRatio: '1', display: 'grid', placeItems: 'center',
                          borderRadius: 10, background: 'var(--bg-2)', color: 'var(--gold)', fontSize: 40, fontWeight: 900 }}
                          aria-hidden>⬟</div>
                      )}
                      <b className="small" style={{ display: 'block', marginTop: 8 }}>{badgeDisplayName(b.name, lang)}</b>
                      <span className="xs muted">#{b.id} · {t('badgeOwned')}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <div style={{ height: 12 }} />
            <button className="btn primary block" onClick={() => go('rewards', 'badges')}>
              {t('badgeGoGallery')}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

export function AboutPage() {
  const { t, lang } = useApp();
  return (
    <>
      <Hero compact />
      <div className="page-head"><h1>{t('about')}</h1><p>{t('aboutIntro')}</p></div>
      <div className="grid cols-3" style={{ marginBottom: 16 }}>
        <div className="card"><div style={{ fontSize: 30 }}>✦</div><h3>{t('aboutNft')}</h3><p className="muted">{t('aboutNftText')}</p></div>
        <a className="card" href={OFFICIAL_LINKS.lsAiXChat} target="_blank" rel="noreferrer"
          style={{ display: 'block', textDecoration: 'none', borderColor: 'var(--gold)' }}>
          <div style={{ fontSize: 30 }}>💬</div><h3>{t('aboutChat')} ↗</h3>
          <p className="muted">{t('aboutChatText')}</p>
          <p className="small mono" dir="ltr" style={{ color: 'var(--gold)', fontWeight: 700 }}>{OFFICIAL_LINKS.lsAiXChat}</p>
        </a>
        <div className="card"><div style={{ fontSize: 30 }}>⇄</div><h3>{t('aboutDex')}</h3><p className="muted">{t('aboutDexText')}</p></div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 30 }}>♛</div><h3>{t('aboutMainnet')}</h3>
        <p className="muted">{t('aboutMainnetText')}</p>
      </div>
      <div className="grid cols-2">
        <div className="card">
          <h2>{t('officialLinks')}</h2>
          <OfficialLinksList />
        </div>
        <div className="card">
          <h2>{t('testnetBadge')}</h2>
          <div className="kv"><span className="k">{t('network')}</span><span className="v">Robinhood Chain Testnet · <span className="num">46630</span></span></div>
          <div className="kv"><span className="k">{t('getGasEth')}</span><span className="v"><a href={GAS_FAUCET_URL} target="_blank" rel="noopener noreferrer">faucet.testnet.chain.robinhood.com ↗</a></span></div>
          <div className="kv"><span className="k">{t('viewExplorer')}</span><span className="v"><a href={EXPLORER_URL} target="_blank" rel="noopener noreferrer">explorer.testnet.chain.robinhood.com ↗</a></span></div>
          <div className="kv"><span className="k">{t('ownerWallet')}</span><span className="v mono">{shortAddr(OWNER_ADDRESS)}</span></div>
          <div className="kv"><span className="k">SOUL</span><span className="v num">1 SOUL = 1 ETH = 3,000 tUSDC</span></div>
          <p className="small muted" style={{ marginTop: 8 }}>
            {lang === 'ar'
              ? 'كل العملات على هذه المنصة تجريبية وبلا قيمة حقيقية. لا ترسل أبدًا أموالًا حقيقية أو عبارة استرداد لأي شخص.'
              : 'All tokens here are test tokens with no real value. Never send real funds or a seed phrase to anyone.'}
          </p>
        </div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>🔎 {t('transparency')}</h2>
        <p className="muted">{t('transparencyBody')}</p>
        <p className="muted">{t('escrowCopy')}</p>
        <p className="muted">{t('lbTiersNote')}</p>
        <p className="muted">{t('privacyNote')}</p>
        <p><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
        <a className="btn sm" href="https://github.com/LuminaSouls/lsaix-dex"
          target="_blank" rel="noopener noreferrer">{t('transparencyRepo')} ↗</a>
        <p className="xs muted mono">https://github.com/LuminaSouls/lsaix-dex</p>
      </div>
    </>
  );
}

export function WarnedBanner() {
  const { t, modRecord, warnDismissed, dismissWarning } = useApp();
  if (!modRecord || modRecord.status !== 1 || warnDismissed) return null;
  return (
    <div className="notice danger" role="alert" style={{ margin: '12px auto 0', maxWidth: 1200 }}>
      ⚠ <b>{t('warnedTitle')}:</b> {modRecord.lastReason || t('warnedBody')} {t('warnedBody')}
      {' '}({t('modWarnings')}: {modRecord.warningCount})
      <button className="btn sm" style={{ marginInlineStart: 12 }} onClick={dismissWarning}>{t('dismiss')}</button>
    </div>
  );
}

export function BannedPage() {
  const app = useApp();
  const { t, modRecord, escrowCase: c, lang, toast, errText } = app;
  const [text, setText] = useState(''); const [evidence, setEvidence] = useState('');
  const [contact, setContact] = useState(''); const [busy, setBusy] = useState(false);
  const tx = useTxConfirm();
  if (!modRecord || modRecord.status !== 2) return null;
  const soul = c ? c.soul : 0n;
  const eth = c ? c.eth : 0n;
  const statusKey = c?.status === 1 ? 'escrowStatusAppeal' : c?.status === 2 ? 'escrowStatusReturned'
    : c?.status === 3 ? 'escrowStatusRejected' : c?.status === 4 ? 'escrowStatusReleased'
      : 'escrowStatusSeized';
  return (
    <>
      <div className="page-head"><h1>⛔ {t('bannedTitle')}</h1><p>{t('bannedBody')}</p></div>
      <div className="grid cols-2">
        <div className="card glow">
          <div className="kv"><span className="k">{t('bannedReason')}</span><span className="v">{modRecord.lastReason || '—'}</span></div>
          <div className="kv"><span className="k">{t('bannedDate')}</span>
            <span className="v">{modRecord.updatedAt ? fmtDate(modRecord.updatedAt, lang) : '—'}</span></div>
          <p className="small muted">{t('bannedLiquidityNote')}</p>
          <p className="small">{t('bannedAppeal')}</p>
          <div className="row wrap">
            <a className="btn sm" href={OFFICIAL_LINKS.x} target="_blank" rel="noopener noreferrer">{t('appealX')} ↗</a>
            <a className="btn sm" href={OFFICIAL_LINKS.discord} target="_blank" rel="noopener noreferrer">{t('appealDiscord')} ↗</a>
            <a className="btn sm" href={OFFICIAL_LINKS.website} target="_blank" rel="noopener noreferrer">{t('website')} ↗</a>
          </div>
        </div>
        <div className="grid" style={{ gap: 16 }}>
          {c && (
            <div className="card">
              <h2>{t('escrowTitle')} · {t('caseId')} #{c.id}</h2>
              <p className="small muted">{t('escrowCopy')}</p>
              <div className="kv"><span className="k">{t('escrowSeized')}</span>
                <span className="v num">{c.points} {t('escrowPoints')} · {fmtRaw(soul, 'SOUL', 4)} SOUL · {fmtRaw(eth, 'ETH', 4)} ETH</span></div>
              <div className="kv"><span className="k">{t('modStatus')}</span><span className="v">{t(statusKey)}</span></div>
              <div className="kv"><span className="k">{t('escrowDeadline')}</span>
                <span className="v">{fmtDate(c.appealDeadline, lang)}</span></div>
              <div className="kv"><span className="k">{t('escrowGrace')}</span>
                <span className="v">{fmtDate(c.graceEndsAt, lang)}</span></div>
            </div>
          )}
          {c && c.status === 0 && (
            <div className="card">
              <h2>{t('appealTitle')}</h2>
              <label className="field"><span>{t('appealExplain')}</span>
                <textarea className="input" rows={4} maxLength={2000} value={text}
                  onChange={(e) => setText(e.target.value)} placeholder={t('appealExplain')} /></label>
              <label className="field"><span>{t('appealEvidence')}</span>
                <input className="input" dir="ltr" maxLength={512} value={evidence}
                  onChange={(e) => setEvidence(e.target.value)} placeholder={t('appealEvidence')} /></label>
              <label className="field"><span>{t('appealContact')}</span>
                <input className="input" maxLength={120} value={contact}
                  onChange={(e) => setContact(e.target.value)} placeholder={t('appealContact')} /></label>
              <button className="btn primary big block" disabled={busy || !text.trim()} onClick={() => {
                tx.confirm({ title: t('appealTitle'), rows: [[t('caseId'), `#${c.id}`]],
                  platformFeeSoul: null,
                  networkFee: t('gasPaidInEth'),
                  action: async () => { setBusy(true);
                    try { await app.doSubmitAppeal(c.id, text, evidence.trim(), contact.trim());
                      toast(t('appealSent'), 'ok'); }
                    finally { setBusy(false); } } });
              }}>{t('appealSubmit')}</button>
            </div>
          )}
        </div>
      {tx.element}
      </div>
    </>
  );
}

const FAUCET_REFILL_KEY = 'lsaix.faucetRefill';
interface FaucetRefillSettings { enabled: boolean; thresholdClaims: number; targetClaims: number; }
const loadFaucetRefillSettings = (): FaucetRefillSettings => {
  try {
    const v = JSON.parse(localStorage.getItem(FAUCET_REFILL_KEY) ?? '{}') as Partial<FaucetRefillSettings>;
    return {
      enabled: v.enabled !== false,
      thresholdClaims: Math.min(1000000, Math.max(1, Number(v.thresholdClaims) || 200)),
      targetClaims: Math.min(10000000, Math.max(1, Number(v.targetClaims) || 1000)),
    };
  } catch { return { enabled: true, thresholdClaims: 200, targetClaims: 1000 }; }
};

/** Admin faucet monitor: mint-on-claim tokens never run dry; funded tokens
 *  (SOUL) are checked automatically, the admin is alerted when low, and the
 *  refill from the project wallet is prepared (signing stays with the
 *  project wallet — nobody else's funds can be moved). */
function FaucetAdminMonitor() {
  const app = useApp();
  const { t, isOwner, toast, errText, addTx } = app;
  const tx = useTxConfirm();
  const [settings, setSettings] = useState<FaucetRefillSettings>(loadFaucetRefillSettings);
  const [inventory, setInventory] = useState<FaucetInventoryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const alertedRef = useRef('');
  const autoOpenedRef = useRef('');
  const save = (next: FaucetRefillSettings) => {
    setSettings(next);
    try { localStorage.setItem(FAUCET_REFILL_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const refresh = useCallback(async () => {
    const inv = await readFaucetInventory().catch(() => [] as FaucetInventoryItem[]);
    setInventory(inv);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!settings.enabled) return undefined;
    const id = setInterval(() => { void refresh(); }, 60000);
    return () => clearInterval(id);
  }, [settings.enabled, refresh]);
  const low = inventory.filter((x) => x.claimsLeft !== null && x.claimsLeft < BigInt(settings.thresholdClaims));
  const refillItems = inventory
    .filter((x) => x.claimsLeft !== null && x.claimsLeft < BigInt(settings.targetClaims))
    .map((x) => {
      const want = BigInt(settings.targetClaims) * x.amount - x.faucetBalance;
      return { ...x, refill: want > x.ownerBalance ? x.ownerBalance : want };
    })
    .filter((x) => x.refill > 0n);
  const openRefill = useCallback(() => {
    if (!refillItems.length) return;
    tx.confirm({
      title: t('faucetRefill'),
      rows: refillItems.map((x) => [x.symbol, `${fmtRaw(x.refill, x.symbol, 6)} ${x.symbol}`] as [string, string]),
      platformFeeSoul: null,
      networkFee: t('gasPaidInEth'),
      action: async () => {
        setBusy(true);
        try {
          const h = await refillFaucetOnchain(refillItems.map((x) => ({ token: x.token, amount: x.refill })));
          addTx(t('faucetRefill'), h);
          toast(t('txSent'), 'ok');
          void refresh();
          return h;
        } finally { setBusy(false); }
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventory, settings.targetClaims, t]);
  useEffect(() => {
    if (!settings.enabled || low.length === 0) return;
    const key = low.map((x) => `${x.symbol}:${x.claimsLeft}`).join(',');
    if (alertedRef.current !== key) {
      alertedRef.current = key;
      toast(`${t('faucetLowBalance')} ${low.map((x) => `${x.symbol}: ${x.claimsLeft} ${t('faucetClaimsLeft')}`).join(' · ')}`, 'err');
    }
    // Automatic refill preparation: when the project wallet itself is the
    // active wallet, open the refill confirmation automatically. Signing
    // still happens in the confirmation form — funds never move silently.
    if (isOwner && autoOpenedRef.current !== key) {
      autoOpenedRef.current = key;
      openRefill();
    }
  }, [settings.enabled, low, isOwner, toast, t, openRefill]);
  return (
    <div className="card glow">
      <h2>{t('faucetRefillSettings')}</h2>
      <p className="small muted">{t('faucetRefillNote')}</p>
      {low.length > 0 && <div className="notice danger">⚠️ {t('faucetLowBalance')}</div>}
      <div className="list">
        {inventory.map((x) => (
          <div key={x.token} className="list-item">
            <TokenIcon sym={x.symbol} size={26} />
            <span className="grow"><b>{x.symbol}</b><br />
              <span className="xs muted">{fmtRaw(x.amount, x.symbol, 6)} / {t('claimFaucet')}</span></span>
            <span className="num small">{x.claimsLeft === null
              ? t('faucetUnlimited')
              : `${x.claimsLeft.toString()} ${t('faucetClaimsLeft')}`}</span>
          </div>
        ))}
        {inventory.length === 0 && <Empty text={t('loading')} />}
      </div>
      <label className="row" style={{ marginTop: 12, cursor: 'pointer', minHeight: 44 }}>
        <input type="checkbox" checked={settings.enabled} style={{ width: 22, height: 22 }}
          onChange={(e) => save({ ...settings, enabled: e.target.checked })} />
        <span>{t('faucetAutoRefill')}</span>
      </label>
      <div className="grid cols-2">
        <label className="field"><span>{t('faucetThresholdClaims')}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={settings.thresholdClaims}
            onChange={(e) => save({ ...settings, thresholdClaims: Math.min(1000000, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)) })} placeholder="0" /></label>
        <label className="field"><span>{t('faucetTargetClaims')}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={settings.targetClaims}
            onChange={(e) => save({ ...settings, targetClaims: Math.min(10000000, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)) })} placeholder="0" /></label>
      </div>
      <button className="btn primary big block" disabled={busy || !isOwner || refillItems.length === 0} onClick={openRefill}>
        {t('faucetRefill')}
      </button>
      {!isOwner && <p className="xs muted">{t('faucetOwnerSignNote')} {shortAddr(OWNER_ADDRESS)}</p>}
      {tx.element}
    </div>
  );
}



/** Admin liquidity top-up: pick any existing Robinhood pool, see its
 *  reserves and the owner wallet balances, enter one side (the other is
 *  quoted at the current pool ratio, still editable), quick amounts /
 *  balance percentages, then the equal accept/reject confirmation frame
 *  (amounts actually pulled, expected LP, share after, network fee)
 *  before approve + addLiquidity through the router. Owner wallet only:
 *  without it open, a clear message shows and nothing executes. The
 *  WETH side is paid in native ETH (addLiquidityETH wraps it), since
 *  the owner wallet holds ETH, not WETH. */
function AdminLiquidity() {
  const app = useApp();
  const { t, address, isOwner, toast, addTx, refreshOnchain } = app;
  const tx = useTxConfirm();
  const pools = app.onchainPools;
  const balances = app.onchainBalances;
  const [sel, setSel] = useState('');
  const [amtA, setAmtA] = useState('');
  const [amtB, setAmtB] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void refreshOnchain(); }, [refreshOnchain]);
  const pool = pools?.find((x) => `${x.a}/${x.b}` === sel)
    ?? pools?.find((x) => x.a === 'SOUL' && x.b === 'tUSDC') ?? pools?.[0] ?? null;
  const key = pool ? `${pool.a}/${pool.b}` : '';
  const execSym = (sym: TokenSymbol): TokenSymbol => (sym === 'WETH' ? 'ETH' : sym);
  const balOf = (sym: TokenSymbol): bigint => balances?.[execSym(sym)] ?? 0n;
  const balEff = (sym: TokenSymbol): bigint => {
    const bal = balOf(sym);
    // Keep a gas buffer when the side itself is paid in native ETH.
    return execSym(sym) === 'ETH' && bal > 10n ** 16n ? bal - 10n ** 16n : bal;
  };
  const rawToInput = (raw: bigint, sym: TokenSymbol): string =>
    formatUnits(raw, tokenBySymbol(execSym(sym)).decimals);
  const hasReserves = !!pool && pool.reserveA > 0n && pool.reserveB > 0n;
  const maxPossibleA = (): bigint => {
    if (!pool || !hasReserves) return balEff(pool?.a ?? 'SOUL');
    const byB = (balEff(pool.b) * pool.reserveA) / pool.reserveB;
    const byA = balEff(pool.a);
    return byA < byB ? byA : byB;
  };
  const setFromA = (rawA: bigint) => {
    if (!pool) return;
    setAmtA(rawA > 0n ? rawToInput(rawA, pool.a) : '');
    if (hasReserves && rawA > 0n) setAmtB(rawToInput((rawA * pool.reserveB) / pool.reserveA, pool.b));
  };
  // Prefill a substantial default once per selected pool: 10x the
  // current reserve of side A, capped at half of what the owner
  // balances can fund on both sides. Empty pool: 1,000 of side A with
  // side B at the reference ratio (both editable; they set the price).
  const prefilledFor = useRef('');
  useEffect(() => {
    if (!pool || !balances || prefilledFor.current === key) return;
    prefilledFor.current = key;
    if (hasReserves) {
      const cap = maxPossibleA() / 2n;
      const want = pool.reserveA * 10n;
      setFromA(want < cap ? want : cap > 0n ? cap : maxPossibleA());
    } else {
      const aRaw = parseAmount('1000', execSym(pool.a));
      const useA = aRaw <= balEff(pool.a) ? aRaw : balEff(pool.a) / 2n;
      setAmtA(useA > 0n ? rawToInput(useA, pool.a) : '');
      const refA = refPriceTusdc(pool.a), refB = refPriceTusdc(pool.b);
      if (useA > 0n && refA > 0 && refB > 0) {
        const bNum = (Number(formatUnits(useA, tokenBySymbol(execSym(pool.a)).decimals)) * refA) / refB;
        setAmtB(String(bNum));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, balances]);
  if (!pool) {
    return (
      <div className="card glow">
        <h2>💧 {t('addLiquidity')}</h2>
        <p className="small muted">{t('liqAdminNote')}</p>
        <Empty text={pools === null ? t('loading') : t('noPositions')} />
      </div>
    );
  }
  const eA = execSym(pool.a), eB = execSym(pool.b);
  const labelOf = (sym: TokenSymbol): string => (sym === 'WETH' ? 'ETH (WETH)' : sym);
  const amtARaw = parseAmount(amtA, eA), amtBRaw = parseAmount(amtB, eB);
  // Router-optimal pulled amounts (mirrors the router): editing one
  // side off-ratio never pulls more than the proportional amount.
  let optA = amtARaw, optB = amtBRaw;
  if (hasReserves && amtARaw > 0n && amtBRaw > 0n) {
    const bOptimal = (amtARaw * pool.reserveB) / pool.reserveA;
    if (bOptimal <= amtBRaw) optB = bOptimal; else optA = (amtBRaw * pool.reserveA) / pool.reserveB;
  }
  const sqrt = (v: bigint): bigint => {
    if (v <= 0n) return 0n;
    let x = v, y = (x + 1n) / 2n;
    while (y < x) { x = y; y = (x + v / x) / 2n; }
    return x;
  };
  const minted = optA <= 0n || optB <= 0n ? 0n
    : hasReserves && pool.lpTotal > 0n
      ? (() => { const mA = (optA * pool.lpTotal) / pool.reserveA; const mB = (optB * pool.lpTotal) / pool.reserveB; return mA < mB ? mA : mB; })()
      : sqrt(optA * optB);
  const shareAfter = pool.lpTotal + minted > 0n
    ? Number(((pool.lpMine + minted) * 10000n) / (pool.lpTotal + minted)) / 100 : 0;
  const ethBal = balances?.ETH ?? 0n;
  const insufficient = balances !== null && (optA > balOf(pool.a) || optB > balOf(pool.b)
    || ethBal === 0n || (eA === 'ETH' && optA >= ethBal) || (eB === 'ETH' && optB >= ethBal));
  const onAmtA = (v: string) => {
    setAmtA(v);
    if (hasReserves) {
      const raw = parseAmount(v, eA);
      if (raw > 0n) setAmtB(rawToInput((raw * pool.reserveB) / pool.reserveA, pool.b));
    }
  };
  const onAmtB = (v: string) => {
    setAmtB(v);
    if (hasReserves) {
      const raw = parseAmount(v, eB);
      if (raw > 0n) setAmtA(rawToInput((raw * pool.reserveA) / pool.reserveB, pool.a));
    }
  };
  const quickDisabled = (rawA: bigint): boolean => rawA <= 0n || rawA > balOf(pool.a)
    || (hasReserves && (rawA * pool.reserveB) / pool.reserveA > balOf(pool.b));
  const openConfirm = async () => {
    if (!isOwner || !address) { toast(t('liqOwnerOnlyNote'), 'err'); return; }
    const feeWei = await estimateAddLiquidityFeeWei(address, eA, eB, optA, optB).catch(() => null);
    tx.confirm({
      title: `${t('addLiquidity')}: ${key}`,
      rows: [
        [t('liqSelectPool'), key],
        [labelOf(pool.a), `${fmtRaw(optA, eA, 8)} ${eA}`],
        [labelOf(pool.b), `${fmtRaw(optB, eB, 8)} ${eB}`],
        [t('liqExpectedLp'), `≈ ${fmtRaw(minted, 'SOUL', 8)} LP`],
        [t('liqShareAfter'), `${shareAfter.toFixed(2)}%`],
        [t('reserves'), `${fmtRaw(pool.reserveA + optA, pool.a, 4)} ${pool.a} / ${fmtRaw(pool.reserveB + optB, pool.b, 4)} ${pool.b}`],
      ],
      platformFeeSoul: null,
      networkFee: feeWei !== null ? `≈ ${fmtRaw(feeWei, 'ETH', 8)} ETH` : t('gasPaidInEth'),
      total: `${fmtRaw(optA, eA, 8)} ${eA} + ${fmtRaw(optB, eB, 8)} ${eB}`,
      action: async () => {
        setBusy(true);
        try {
          const hash = await addAdminLiquidityOnchain(eA, eB, amtARaw, amtBRaw);
          addTx(`${t('addLiquidity')}: ${key}`, hash);
          toast(t('txSent'), 'ok');
          void refreshOnchain();
          return hash;
        } finally { setBusy(false); }
      },
    });
  };
  return (
    <div className="card glow">
      <div className="row between wrap">
        <h2 style={{ margin: 0 }}>💧 {t('addLiquidity')}</h2>
        <span className="badge testnet">{t('ownerWallet')}</span>
      </div>
      <p className="small muted">{t('liqAdminNote')}</p>
      {!isOwner && <div className="notice danger">🔒 {t('liqOwnerOnlyNote')}</div>}
      <label className="field"><span>{t('liqSelectPool')}</span></label>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        {(pools ?? []).map((x) => {
          const k = `${x.a}/${x.b}`;
          return (
            <button key={k} className={`chip${k === key ? ' active' : ''}`}
              onClick={() => { prefilledFor.current = ''; setSel(k); }}>{k}</button>
          );
        })}
      </div>
      <div className="kv"><span className="k">{t('reserves')}</span>
        <span className="v num">{fmtRaw(pool.reserveA, pool.a, 6)} {pool.a} / {fmtRaw(pool.reserveB, pool.b, 6)} {pool.b}</span></div>
      <div className="kv"><span className="k">{t('liqOwnerBalance')}</span>
        <span className="v num">{fmtRaw(balOf(pool.a), eA, 6)} {eA} / {fmtRaw(balOf(pool.b), eB, 6)} {eB}</span></div>
      <div className="kv"><span className="k">{t('yourShare')}</span>
        <span className="v num">{pool.lpTotal > 0n ? `${(Number((pool.lpMine * 10000n) / pool.lpTotal) / 100).toFixed(2)}% · ${fmtRaw(pool.lpMine, 'SOUL', 8)} LP` : '—'}</span></div>
      {!hasReserves && <p className="small" style={{ color: 'var(--warn)' }}>⚠️ {t('liqEmptyPool')}</p>}
      {(pool.a === 'WETH' || pool.b === 'WETH') && <p className="xs muted">{t('liqEthWethNote')}</p>}
      <div className="grid cols-2">
        <label className="field"><span>{labelOf(pool.a)} · {t('balance')}: <span className="num">{fmtRaw(balOf(pool.a), eA, 6)}</span></span>
          <div className="row">
            <input className="input grow" dir="ltr" inputMode="decimal" value={amtA} placeholder="0.0" aria-label={labelOf(pool.a)}
              onChange={(e) => onAmtA(e.target.value.replace(/[^0-9.]/g, ''))} />
            <span className="token-btn"><TokenIcon sym={pool.a} size={26} />{labelOf(pool.a)}</span>
          </div></label>
        <label className="field"><span>{labelOf(pool.b)} · {t('balance')}: <span className="num">{fmtRaw(balOf(pool.b), eB, 6)}</span></span>
          <div className="row">
            <input className="input grow" dir="ltr" inputMode="decimal" value={amtB} placeholder="0.0" aria-label={labelOf(pool.b)}
              onChange={(e) => onAmtB(e.target.value.replace(/[^0-9.]/g, ''))} />
            <span className="token-btn"><TokenIcon sym={pool.b} size={26} />{labelOf(pool.b)}</span>
          </div></label>
      </div>
      <div className="xs muted">{t('liqQuickAmounts')} ({labelOf(pool.a)})</div>
      <div className="row wrap" style={{ margin: '6px 0' }}>
        {[100, 1000, 10000, 100000].map((n) => {
          const raw = parseAmount(String(n), eA);
          return <button key={n} className="chip" disabled={quickDisabled(raw)} onClick={() => setFromA(raw)}>{n.toLocaleString('en-US')}</button>;
        })}
        {[1, 5, 10, 25, 50].map((pct) => {
          const raw = (balEff(pool.a) * BigInt(pct)) / 100n;
          return <button key={pct} className="chip" disabled={quickDisabled(raw)} onClick={() => setFromA(raw)}>{pct}%</button>;
        })}
        {hasReserves && (
          <button className="chip" disabled={maxPossibleA() <= 0n} onClick={() => setFromA(maxPossibleA())}>
            {t('liqMaxPossible')}
          </button>
        )}
      </div>
      <div className="kv"><span className="k">{t('liqExpectedLp')}</span>
        <span className="v num">≈ {fmtRaw(minted, 'SOUL', 8)} LP</span></div>
      <div className="kv"><span className="k">{t('liqShareAfter')}</span>
        <span className="v num">{shareAfter.toFixed(2)}%</span></div>
      <p className="xs muted">{t('liqApproveNote')}</p>
      <button className="btn primary big block"
        disabled={busy || !isOwner || balances === null || amtARaw <= 0n || amtBRaw <= 0n || insufficient}
        onClick={() => void openConfirm()}>
        {balances === null ? t('loading')
          : amtARaw <= 0n || amtBRaw <= 0n ? t('enterAmount')
            : insufficient ? t('insufficient') : `${t('addLiquidity')}: ${key}`}
      </button>
      {tx.element}
    </div>
  );
}

export function AdminPage() {
  const app = useApp();
  const { t, address, isOwner, adminUnlocked, toast, errText, addTx, lang, go } = app;
  const [code, setCode] = useState('');
  const [pts, setPts] = useState('100');
  const [maxUsers, setMaxUsers] = useState('50');
  const [expiry, setExpiry] = useState('30');
  const [fee, setFee] = useState('250');
  const [presaleCount, setPresaleCount] = useState<number | null>(null);
  useEffect(() => {
    readFeeBps().then((v) => setFee(String(Number(v)))).catch(() => undefined);
    readPresaleCount().then((v) => setPresaleCount(Number(v))).catch(() => undefined);
  }, []);
  const [awardAmt, setAwardAmt] = useState('50');
  const [awardAddr, setAwardAddr] = useState('');
  const [busy, setBusy] = useState(false);
  const tx = useTxConfirm();
  const run = (fn: () => Promise<void> | void, title?: string, rows?: [string, string][]) => {
    tx.confirm({ title: title ?? t('admin'), rows: rows ?? [[t('admin'), t('confirm')]],
      platformFeeSoul: null,
      networkFee: t('gasPaidInEth'),
      action: async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } } });
  };
  if (!adminUnlocked) {
    return (
      <>
        <div className="page-head"><h1>{t('admin')}</h1><p>{t('adminOnly')} {t('adminGateNote')}</p><p>💧 {t('liqOwnerOnlyNote')}</p></div>
        <div className="card glow" style={{ maxWidth: 560, marginInline: 'auto' }}>
          <div className="kv"><span className="k">{t('ownerWallet')}</span><span className="v mono">{OWNER_ADDRESS}</span></div>
          <div className="kv"><span className="k">{t('connected')}</span><span className="v mono">{address ?? '—'}</span></div>
          <div style={{ height: 12 }} />
          {!address && <button className="btn primary big block" onClick={() => go('settings')}>{t('connectWallet')}</button>}
        </div>
      </>
    );
  }
  const genCode = () => setCode(generatePromoCode()); // CSPRNG, 60 bits
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('admin')}</h1><TestnetBadge />
          {isOwner && <span className="badge testnet">{t('ownerWallet')}</span>}</div>
      </div>
      <div className="grid cols-4 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('statsUsers')} v="—" />
        <Stat k={t('totalTx')} v="—" />
        <Stat k={t('statsPoints')} v="—" />
        <Stat k={t('feesCollected')} v="—" />
      </div>
      <AdminLiquidity />
      <div style={{ height: 16 }} />
      <div className="grid cols-2">
        <div className="card glow">
          <h2>{t('createPromo')}</h2>
          <label className="field"><span>{t('codeText')}</span>
            <div className="row">
              <input className="input grow" dir="ltr" value={code} placeholder="LS-XXXX-XXXX-XXXX" maxLength={64}
                onChange={(e) => setCode(e.target.value.toUpperCase())} />
              <button className="btn" onClick={genCode}>{t('generate')}</button>
            </div></label>
          <div className="grid cols-3">
            <label className="field"><span>{t('codePoints')}</span>
              <input className="input" dir="ltr" inputMode="numeric" value={pts} onChange={(e) => setPts(e.target.value.replace(/\D/g, ''))} placeholder="0" /></label>
            <label className="field"><span>{t('codeMaxUsers')}</span>
              <input className="input" dir="ltr" inputMode="numeric" value={maxUsers} onChange={(e) => setMaxUsers(e.target.value.replace(/\D/g, ''))} placeholder="0" /></label>
            <label className="field"><span>{t('codeExpiryDays')}</span>
              <input className="input" dir="ltr" inputMode="numeric" value={expiry} onChange={(e) => setExpiry(e.target.value.replace(/\D/g, ''))} placeholder="0" /></label>
          </div>
          <button className="btn primary big block" disabled={busy || !code.trim()} onClick={() => run(async () => {
            const p = boundedInt(pts, 1, 1000000);
            const m = boundedInt(maxUsers, 1, 100000);
            const ex = boundedInt(expiry, 0, 3650);
            if ([p, m, ex].some(Number.isNaN) || !/^[A-Z0-9-]{4,64}$/.test(code.trim().toUpperCase())) {
              throw new Error('INVALID_CODE_PARAMS');
            }
            const h = await createCodeOnchain(code, p, m, ex);
            addTx(`${t('createPromo')}: ${code}`, h); toast(t('txSent'), 'ok');
          })}>{t('createPromo')}</button>
          <div style={{ height: 12 }} />
          <h3>{t('existingCodes')}</h3>
          <Empty text={t('empty')} />
        </div>
        <div className="grid" style={{ gap: 16 }}>
          <div className="card">
            <h2>{t('adminStats')}</h2>
            <div className="kv"><span className="k">{t('ownerWallet')}</span><span className="v mono">{shortAddr(OWNER_ADDRESS)}</span></div>
            <div className="kv"><span className="k">{t('statsPools')}</span><span className="v num">{app.onchainPools?.length ?? '…'}</span></div>
            <div className="kv"><span className="k">{t('presales')}</span><span className="v num">{presaleCount ?? '…'}</span></div>
            <div className="kv"><span className="k">{t('feesCollected')}</span><span className="v num">—</span></div>
          </div>
          <div className="card">
            <h2>{t('feeSettings')}</h2>
            <label className="field"><span>{t('feeBpsLabel')}</span>
              <input className="input" dir="ltr" inputMode="numeric" value={fee}
                onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} placeholder="0" /></label>
            <p className="small muted"><span className="num">{(Math.min(MAX_FEE_BPS, Number(fee) || 0) / 100).toFixed(2)}%</span> · {t('feeToProject')}</p>
            <button className="btn primary block" disabled={busy} onClick={() => run(async () => {
              const bps = Math.min(MAX_FEE_BPS, Math.max(0, Number(fee) || 0));
              const h = await setFeeBpsOnchain(bps); addTx(`${t('feeSettings')}: ${bps}`, h); toast(t('txSent'), 'ok');
            })}>{t('save')}</button>
          </div>
          <div className="card">
            <h2>{t('socialReview')}</h2>
            <Empty text={t('empty')} />
            <h3 style={{ marginTop: 16 }}>{t('discordClaim')}</h3>
            <Empty text={t('empty')} />
            <div style={{ height: 12 }} />
            <h3>{t('manualAward')}</h3>
            <div className="row wrap">
              <input className="input grow mono" dir="ltr" placeholder="0x…" value={awardAddr}
                onChange={(e) => setAwardAddr(e.target.value.trim())} aria-label={lang === 'ar' ? 'عنوان المستلم' : 'Recipient address'} />
              <input className="input" dir="ltr" inputMode="numeric" value={awardAmt} style={{ maxWidth: 140 }}
                onChange={(e) => setAwardAmt(e.target.value.replace(/\D/g, ''))} aria-label={t('awardAmount')} placeholder="0" />
              <button className="btn violet" disabled={busy || !isAddressLike(awardAddr) || !(Number(awardAmt) > 0)}
                onClick={() => run(async () => {
                  const amt = Math.min(1000000, Number(awardAmt) || 0);
                  const h = await awardPointsOnchain(awardAddr as Address, amt, 'manual');
                  addTx(`${t('manualAward')}: ${amt}`, h); toast(t('txSent'), 'ok');
                }, t('manualAward'), [[lang === 'ar' ? 'المستلم' : 'Recipient', awardAddr || shortAddr(address)], [t('points'), awardAmt]])}>{t('award')}</button>
            </div>
          </div>
        </div>
      </div>
      {tx.element}
      <div style={{ height: 16 }} /><FaucetAdminMonitor />
      <div style={{ height: 16 }} /><ReferralAdmin />
      <div style={{ height: 16 }} /><NftLaunchAdmin />
      <BadgeAdminManager />
      <ModerationAdmin />
      <LeaderboardAdmin />
    </>
  );
}

function NftLaunchAdmin() {
  const { lang, toast, t } = useApp();
  const ar = lang === 'ar';
  const [st, setSt] = useState(loadSettings);
  const save = () => { saveSettings(st); toast(t('settingsSaved'), 'ok'); };
  const field = (label: string, key: keyof typeof st, numeric = false) => (
    <label className="field"><span>{label}</span>
      <input className="input" dir={numeric || String(key).includes('Url') ? 'ltr' : undefined}
        inputMode={numeric ? 'numeric' : undefined} value={String(st[key])}
        onChange={(e) => setSt({ ...st, [key]: numeric ? Number(e.target.value.replace(/\D/g, '')) || 0 : e.target.value })} placeholder={label} /></label>
  );
  return (
    <div className="card glow">
      <h2>♛ {ar ? 'إعدادات الرموز غير القابلة للاستبدال والإطلاق' : 'NFT & launch settings'}</h2>
      <div className="grid cols-2">
        {field(ar ? 'موعد سك الرموز غير القابلة للاستبدال (فارغ = غير مؤكد)' : 'NFT mint date (empty = TBA)', 'nftMintDate')}
        {field(ar ? 'سعر سك الرموز غير القابلة للاستبدال (فارغ = غير مؤكد، OG مجاني)' : 'NFT mint price (empty = TBA, OG free)', 'nftMintPrice')}
      </div>
      {field('OpenSea URL', 'nftOpenSeaUrl')}
      {field(ar ? 'إعلان الرموز غير القابلة للاستبدال' : 'NFT announcement', 'nftAnnouncement')}
      {field(ar ? 'إعلان منصة الإطلاق' : 'Launch / Launchpad announcement', 'launchAnnouncement')}
      <div className="grid cols-2">
        {field(ar ? 'الحد الأدنى لسيولة الإطلاق (bps)' : 'Min launch liquidity (bps)', 'launchMinLiquidityBps', true)}
        {field(ar ? 'أقصى قفل LP (أيام)' : 'Max LP lock (days)', 'launchMaxLockDays', true)}
      </div>
      <button className="btn primary block" onClick={save}>{ar ? 'حفظ' : 'Save'}</button>
      <p className="xs muted">{ar
        ? 'إعدادات واجهة محلية على هذا الجهاز؛ حدود عقود منصة الإطلاق هي الحاكمة، وموعد/سعر NFT لا يُعرضان كمؤكدين إلا إذا كتبتهما هنا.'
        : 'Local UI settings on this device; Launchpad contract limits govern, and NFT date/price show as confirmed only if you set them here.'}</p>
    </div>
  );
}

function ModerationAdmin() {
  const app = useApp();
  const { t, toast, errText, lang } = app;
  const [addr, setAddr] = useState(''); const [reason, setReason] = useState('');
  const [profile, setProfile] = useState<ModRecord | null>(null);
  const [presaleId, setPresaleId] = useState('0');
  const [unbanToo, setUnbanToo] = useState(true);
  const [busy, setBusy] = useState(false);
  const tx = useTxConfirm();
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); toast(t('success'), 'ok'); }
    catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  const runTx = (title: string, fn: () => Promise<void>) => {
    tx.confirm({ title, rows: [[t('modTitle'), target ? shortAddr(target) : '—']],
      platformFeeSoul: null,
      networkFee: t('gasPaidInEth'),
      action: async () => { setBusy(true); try { await fn(); toast(t('success'), 'ok'); }
        finally { setBusy(false); } } });
  };
  const target = isAddressLike(addr.trim()) ? addr.trim() as Address : null;
  const confirm = (label: string, body: string, fn: () => Promise<void>) => {
    void body; runTx(`${t('modConfirmTitle')}: ${label}`, fn);
  };
  // No on-chain list read exists for warned/banned/flagged users or
  // the escrow queue; search by address above reads the chain record.
  const records: ModRecord[] = [];
  const cases: EscrowCase[] = [];
  const listFor = (label: string, rows: ModRecord[]) => (
    <>
      <h3>{label}</h3>
      {rows.length === 0 ? <Empty text={t('modNoRecords')} /> : (
        <div className="list">{rows.map((r) => (
          <button key={r.address} className="list-item" onClick={() => setAddr(r.address)}>
            <span className="grow small"><span className="mono">{shortAddr(r.address)}</span>
              {' · '}{r.status === 2 ? t('modBanned') : r.status === 1 ? t('modWarned') : t('modNone')}
              {' · '}{t('modWarnings')}: {r.warningCount}
              {r.lastReason && <><br /><span className="xs muted">{r.lastReason}</span></>}</span>
          </button>
        ))}</div>
      )}
    </>
  );
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h2>🛡 {t('modTitle')}</h2>
      <p className="small muted">{t('escrowCopy')}</p>
      <div className="row wrap">
        <input className="input grow mono" dir="ltr" maxLength={42} placeholder={t('modSearch')}
          value={addr} onChange={(e) => setAddr(e.target.value)} />
        <button className="btn" disabled={!target} onClick={() => void run(async () => {
          if (!target) return;
          setProfile(await readModRecord(target));
        })}>{t('search')}</button>
      </div>
      {profile && (
        <div style={{ marginTop: 12 }}>
          <h3>{t('modProfile')}</h3>
          <div className="kv"><span className="k">{t('modStatus')}</span>
            <span className="v">{profile.status === 2 ? t('modBanned') : profile.status === 1 ? t('modWarned') : t('modNone')}</span></div>
          <div className="kv"><span className="k">{t('modWarnings')}</span><span className="v num">{profile.warningCount}</span></div>
          {profile.lastReason && <div className="kv"><span className="k">{t('bannedReason')}</span><span className="v">{profile.lastReason}</span></div>}
        </div>
      )}
      <label className="field" style={{ marginTop: 12 }}><span>{t('modReason')}</span>
        <input className="input" maxLength={280} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('modReason')} /></label>
      <div className="row wrap">
        {(['warn', 'ban', 'unban', 'clearWarnings'] as const).map((a) => (
          <button key={a} className="btn" disabled={busy || !target}
            onClick={() => target && confirm(t(a === 'warn' ? 'modWarn' : a === 'ban' ? 'modBan'
              : a === 'unban' ? 'modUnban' : 'modClearWarnings'), reason,
              () => app.doModAction(a, target, reason))}>
            {t(a === 'warn' ? 'modWarn' : a === 'ban' ? 'modBan' : a === 'unban' ? 'modUnban' : 'modClearWarnings')}
          </button>
        ))}
      </div>
      <div className="row wrap" style={{ marginTop: 8 }}>
        <button className="btn danger" disabled={busy || !target}
          onClick={() => target && confirm(t('modConfiscatePoints'), `${t('modConfiscateWarn')}\n${reason}`,
            () => app.doConfiscate('points', target, reason))}>{t('modConfiscatePoints')}</button>
        <button className="btn danger" disabled={busy || !target}
          onClick={() => target && confirm(t('modConfiscateStaking'), `${t('modConfiscateWarn')}\n${reason}`,
            () => app.doConfiscate('staking', target, reason))}>{t('modConfiscateStaking')}</button>
        <input className="input" dir="ltr" inputMode="numeric" style={{ maxWidth: 90 }}
          value={presaleId} onChange={(e) => setPresaleId(e.target.value.replace(/\D/g, ''))}
          aria-label={t('modPresaleId')} placeholder="0" />
        <button className="btn danger" disabled={busy || !target}
          onClick={() => target && confirm(t('modConfiscatePresale'), `${t('modConfiscateWarn')}\n${reason}`,
            () => app.doConfiscate('presale', target, reason, boundedInt(presaleId, 0, 100000)))}>
          {t('modConfiscatePresale')}</button>
      </div>
      <div className="grid cols-3" style={{ marginTop: 16 }}>
        <div>{listFor(t('modWarnedList'), records.filter((r) => r.status === 1))}</div>
        <div>{listFor(t('modBannedList'), records.filter((r) => r.status === 2))}</div>
        <div>{listFor(t('modFlaggedList'), records.filter((r) => r.flagged || r.warningCount >= 2))}</div>
      </div>
      <h3 style={{ marginTop: 16 }}>{t('escrowQueue')}</h3>
      {cases.length === 0 ? <Empty text={t('modNoRecords')} /> : (
        <div className="list">{cases.map((c) => {
          const releaseOk = c.status === 3 || (c.status === 0 && Date.now() > c.graceEndsAt);
          const statusKey = c.status === 1 ? 'escrowStatusAppeal' : c.status === 2 ? 'escrowStatusReturned'
            : c.status === 3 ? 'escrowStatusRejected' : c.status === 4 ? 'escrowStatusReleased'
              : 'escrowStatusSeized';
          return (
            <div key={c.id} className="list-item" style={{ flexWrap: 'wrap' }}>
              <span className="grow small">
                <b>#{c.id}</b> <span className="mono">{shortAddr(c.user)}</span> · {t(statusKey)}<br />
                <span className="num">{c.points} {t('escrowPoints')} · {fmtRaw(BigInt(c.soul), 'SOUL', 4)} SOUL
                  · {fmtRaw(BigInt(c.eth), 'ETH', 4)} ETH</span><br />
                <span className="xs muted">{t('bannedReason')}: {c.reason} · {fmtDate(c.createdAt, lang)}<br />
                  {t('escrowDeadline')}: {fmtDate(c.appealDeadline, lang)} · {t('escrowGrace')}: {fmtDate(c.graceEndsAt, lang)}
                  {c.appealText && <><br />{t('escrowEvidence')}: {c.appealText}
                    {c.evidenceURI && <> · {c.evidenceURI}</>}{c.contact && <> · {c.contact}</>}</>}
                </span>
              </span>
              <span className="row wrap">
                <label className="small"><input type="checkbox" checked={unbanToo}
                  onChange={(e) => setUnbanToo(e.target.checked)} /> {t('escrowUnbanToo')}</label>
                <span className="confirm-actions" style={{ flexBasis: '100%', marginTop: 0 }}>
                  <button className="btn ghost" disabled={busy || c.status !== 1}
                    onClick={() => runTx(t('escrowReject'), () => app.doEscrowAdmin('reject', c.id, reason, false))}>
                    {t('escrowReject')}</button>
                  <button className="btn primary" disabled={busy || c.status > 1}
                    onClick={() => runTx(t('escrowApprove'), () => app.doEscrowAdmin('approve', c.id, reason, unbanToo))}>
                    {t('escrowApprove')}</button>
                </span>
                <button className="btn sm" disabled={busy || !releaseOk}
                  title={releaseOk ? '' : t('escrowReleaseLocked')}
                  onClick={() => runTx(t('escrowRelease'), () => app.doEscrowAdmin('release', c.id, reason, false))}>
                  {t('escrowRelease')}</button>
              </span>
              {!releaseOk && c.status <= 1 && <span className="xs muted">{t('escrowReleaseLocked')} ({fmtDate(c.graceEndsAt, lang)})</span>}
            </div>
          );
        })}</div>
      )}
      <h3 style={{ marginTop: 16 }}>{t('modHistory')}</h3>
      <Empty text={t('modNoRecords')} />
      {tx.element}
    </div>
  );
}

function LeaderboardAdmin() {
  const app = useApp();
  const { t, address, toast } = app;
  const [chainLb, setChainLb] = useState<{ address: string; points: number }[]>([]);
  useEffect(() => {
    readLeaderboard(address).then(setChainLb).catch(() => undefined);
  }, [address]);
  const [cfg, setCfg] = useState<LeaderboardConfig>(() => {
    try {
      return { ...DEFAULT_LB_CONFIG, ...(JSON.parse(localStorage.getItem(LB_CONFIG_KEY) ?? '{}') as LeaderboardConfig) };
    } catch { return DEFAULT_LB_CONFIG; }
  });
  const [seed, setSeed] = useState(''); const [commit, setCommit] = useState('');
  const [snapshot, setSnapshot] = useState(''); const [winners, setWinners] = useState('');
  const ranked = () => rankEntries(chainLb.map((x) => ({ ...x, checkIns: 1 })));
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h2>🏆 {t('lbAdminTitle')}</h2>
      <p className="small muted">{t('lbTiersNote')}</p>
      <div className="grid cols-3">
        <label className="field"><span>{t('lbMinPoints')}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={cfg.minPoints}
            onChange={(e) => setCfg({ ...cfg, minPoints: boundedInt(e.target.value, 0, 1000000) || 0 })} placeholder="0" /></label>
        <label className="field"><span>{t('lbMinCheckins')}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={cfg.minCheckIns}
            onChange={(e) => setCfg({ ...cfg, minCheckIns: boundedInt(e.target.value, 0, 10000) || 0 })} placeholder="0" /></label>
        <label className="field"><span>{t('lbSnapshotDate')}</span>
          <input className="input" dir="ltr" type="date" value={cfg.snapshotDate}
            onChange={(e) => setCfg({ ...cfg, snapshotDate: e.target.value })} placeholder="YYYY-MM-DD" /></label>
      </div>
      <div className="row wrap">
        <button className="btn" onClick={() => {
          localStorage.setItem(LB_CONFIG_KEY, JSON.stringify(cfg)); toast(t('success'), 'ok');
        }}>{t('lbSaveConfig')}</button>
        <button className="btn primary" onClick={() => {
          const snap = JSON.stringify({
            frozenAt: new Date().toISOString(), block: 'on-chain', config: cfg,
            entries: ranked().map((x) => ({ rank: x.rank, address: x.address, points: x.points, tier: x.tier })),
          }, null, 2);
          setSnapshot(snap);
          localStorage.setItem('lsaix.leaderboardSnapshot.v1', snap);
          toast(t('success'), 'ok');
        }}>{t('lbFreeze')}</button>
        {snapshot && <>
          <button className="btn" onClick={() => downloadText('leaderboard-snapshot.json', snapshot)}>
            {t('lbExportSnapshot')} JSON</button>
          <button className="btn" onClick={() => downloadText('leaderboard-snapshot.csv',
            toCsv(ranked().map((x) => ({ rank: x.rank, address: x.address, points: x.points, tier: x.tier ?? '' }))))}>
            {t('lbExportSnapshot')} CSV</button>
        </>}
      </div>
      <label className="field" style={{ marginTop: 12 }}><span>{t('lbSeed')}</span>
        <input className="input" dir="ltr" maxLength={128} value={seed}
          onChange={(e) => setSeed(e.target.value)} placeholder={t('lbSeed')} /></label>
      <div className="row wrap">
        <button className="btn" disabled={!seed} onClick={() => {
          const pool = eligibleBelowTop500(ranked(), cfg);
          setCommit(`${t('lbListHash')}: ${listHashOf(pool.map((e) => e.address))}\n${t('lbSeedCommit')}: ${seedCommitmentOf(seed)}`);
        }}>{t('lbCommit')}</button>
        <button className="btn primary" disabled={!seed} onClick={() => {
          const r = ranked();
          const pool = eligibleBelowTop500(r, cfg);
          const draw = drawRandomWinners(pool, seed, 200);
          const out = JSON.stringify({
            listHash: draw.listHash, seedCommitment: seedCommitmentOf(seed), revealedSeed: seed,
            tiers: (['OG', 'WL', 'FCFS'] as const).map((tier) => ({
              tier, winners: r.filter((x) => x.tier === tier)
                .map((x) => ({ rank: x.rank, address: x.address, points: x.points, tier })),
            })),
            random: draw.winners.map((w) => ({ address: w.address, points: w.points, tier: 'RANDOM' })),
          }, null, 2);
          setWinners(out);
          localStorage.setItem('lsaix.leaderboardWinners.v1', out);
          toast(t('success'), 'ok');
        }}>{t('lbRevealDraw')}</button>
        {winners && <>
          <button className="btn" onClick={() => downloadText('leaderboard-winners.json', winners)}>
            {t('lbExportWinners')} JSON</button>
          <button className="btn" onClick={() => {
            const r = ranked();
            const draw = drawRandomWinners(eligibleBelowTop500(r, cfg), seed, 200);
            downloadText('leaderboard-winners.csv', toCsv([
              ...r.filter((x) => x.tier).map((x) => ({ rank: x.rank, address: x.address, points: x.points, tier: x.tier! })),
              ...draw.winners.map((w) => ({ address: w.address, points: w.points, tier: 'RANDOM' })),
            ]));
          }}>{t('lbExportWinners')} CSV</button>
        </>}
      </div>
      {commit && <pre className="xs mono" style={{ whiteSpace: 'pre-wrap' }}>{commit}</pre>}
      {winners && <pre className="xs mono" style={{ whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto' }}>{winners.slice(0, 1200)}…</pre>}
    </div>
  );
}

export function SettingsPage() {
  const app = useApp();
  const { t, lang, setLang, slippage, setSlippage, address, chainId, switchChain } = app;
  const [secret, setSecret] = useState<{ kind: 'mnemonic' | 'privateKey'; secret: string } | null>(null);
  const [exportWarn, setExportWarn] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [exportPassword2, setExportPassword2] = useState('');
  const [changeOld, setChangeOld] = useState('');
  const [changeNew, setChangeNew] = useState('');
  const [changeNew2, setChangeNew2] = useState('');
  const [, setPasswordTick] = useState(0);
  useEffect(() => {
    if (!secret) return undefined;
    const id = setTimeout(() => setSecret(null), 30_000);
    return () => clearTimeout(id);
  }, [secret]);
  return (
    <>
      <div className="page-head"><h1>{t('settings')}</h1></div>
      <ProfileEditor />
      <div style={{ height: 16 }} />
      {/* KYC placeholder: locked, coming soon. No identity documents
          are requested or collected until this opens. */}
      <div className="card" id="sec-kyc" aria-label={lang === 'ar' ? 'التحقق من الهوية KYC' : 'Identity verification (KYC)'}>
        <div className="row wrap">
          <h2 style={{ margin: 0 }}>🔒 {lang === 'ar' ? 'التحقق من الهوية (KYC)' : 'Identity Verification (KYC)'}</h2>
          <span className="grow" />
          <span className="badge locked">🔒 {lang === 'ar' ? 'قريبًا' : 'Coming soon'}</span>
        </div>
        <p className="small muted">{lang === 'ar'
          ? 'التحقق من الهوية غير متاح بعد. عندما يفتح ستتمكن من تأكيد هويتك من هنا؛ حاليًا لا نطلب أي مستندات هوية ولا نجمعها.'
          : 'Identity verification is not available yet. When it opens you will be able to verify your identity here; for now we do not request or collect any identity documents.'}</p>
        <button type="button" className="btn primary big block" disabled aria-disabled="true">
          🔒 {lang === 'ar' ? 'ابدأ التحقق من الهوية — قريبًا' : 'Start identity verification — coming soon'}
        </button>
      </div>
      <div style={{ height: 16 }} />
      <WalletStartCard />
      <div style={{ height: 16 }} />
      <div className="grid cols-2">
        <div className="card">
          <h2>{t('language')}</h2>
          <div className="row wrap">
            {LANGS.map((l) => (
              <button key={l.id} className={`chip${lang === l.id ? ' active' : ''}`} onClick={() => setLang(l.id)}>{l.label}</button>
            ))}
          </div>
          <div style={{ height: 16 }} />
          <h2>{t('slippageSetting')}</h2>
          <div className="row wrap">
            {[0.1, 0.5, 1, 3].map((v) => (
              <button key={v} className={`chip${slippage === v ? ' active' : ''}`} onClick={() => setSlippage(v)}>{v}%</button>
            ))}
            <input className="input" style={{ maxWidth: 110 }} dir="ltr" inputMode="decimal" value={slippage}
              onChange={(e) => setSlippage(Number(e.target.value))} aria-label={t('slippageSetting')} placeholder="0.0" />
          </div>
          <div style={{ height: 16 }} />
          <h2>{t('mode')}</h2>
          <p><TestnetBadge /> {t('onchainMode')}</p>
          <p className="small muted">{t('walletConnectNote')}</p>
          <p className="small muted">{t('walletNote')}</p>
          <div style={{ height: 16 }} />
          <h2>🔒 {t('security')}</h2>
          <p className="small muted">{t('walletStaysOnDevice')}</p>
          {address && hasWalletPassword(address) && (<>
            <h3 style={{ marginTop: 16 }}>{lang === 'ar'
              ? 'تغيير كلمة سر المحفظة أو الرقم السري'
              : 'Change wallet password or PIN'}</h3>
            <p className="small muted">{lang === 'ar'
              ? 'اكتب الرقم السري القديم، ثم الجديد مرتين. إن نسيت القديم فلا حل عندنا: لا نحفظ كلمة سرك أبدًا ولا نستطيع إعادة تعيينها — عبارة الاسترداد هي طريقك للعودة.'
              : 'Enter the old password/PIN, then the new one twice. If you forgot the old one there is no fix on our side: we never store your password and cannot reset it — the recovery phrase is your way back.'}</p>
            <label className="field"><span>{lang === 'ar' ? 'الرقم السري القديم' : 'Old password or PIN'}</span>
              <input className="input" type="password" maxLength={128} value={changeOld}
                onChange={(e) => setChangeOld(e.target.value)}
                placeholder={lang === 'ar' ? 'الرقم السري القديم' : 'Old password or PIN'}
                aria-label={lang === 'ar' ? 'الرقم السري القديم' : 'Old password or PIN'}
                autoComplete="current-password" /></label>
            <label className="field"><span>{lang === 'ar' ? 'الرقم السري الجديد' : 'New password or PIN'}</span>
              <input className="input" type="password" maxLength={128} value={changeNew}
                onChange={(e) => setChangeNew(e.target.value)}
                placeholder={lang === 'ar' ? 'الرقم السري الجديد' : 'New password or PIN'}
                aria-label={lang === 'ar' ? 'الرقم السري الجديد' : 'New password or PIN'}
                autoComplete="new-password" /></label>
            <label className="field"><span>{lang === 'ar' ? 'أعد إدخال الرقم السري الجديد' : 'Re-enter the new password or PIN'}</span>
              <input className="input" type="password" maxLength={128} value={changeNew2}
                onChange={(e) => setChangeNew2(e.target.value)}
                placeholder={lang === 'ar' ? 'أعد إدخال الرقم السري الجديد' : 'Re-enter the new password or PIN'}
                aria-label={lang === 'ar' ? 'أعد إدخال الرقم السري الجديد' : 'Re-enter the new password or PIN'}
                autoComplete="new-password" /></label>
            {!!changeNew && walletPasswordError(changeNew) && (
              <p className="small danger">
                {t(walletPasswordError(changeNew) === 'WALLET_PASSWORD_TOO_WEAK'
                  ? 'walletPasswordWeak' : 'walletPasswordShort')}</p>)}
            {!!changeNew2 && normalizePasswordText(changeNew) !== normalizePasswordText(changeNew2) && (
              <p className="small danger">{t('walletPasswordMismatch')}</p>)}
            <button className="btn primary block"
              disabled={!changeOld || !!walletPasswordError(changeNew)
                || normalizePasswordText(changeNew) !== normalizePasswordText(changeNew2)}
              onClick={() => void changeWalletPassword(address, changeOld, changeNew)
                .then(() => {
                  setChangeOld(''); setChangeNew(''); setChangeNew2('');
                  setPasswordTick((n) => n + 1);
                  app.toast(lang === 'ar'
                    ? 'تم تغيير الرقم السري ✓' : 'Password changed ✓', 'ok');
                })
                .catch((e) => app.toast(app.errText(e), 'err'))}>
              {lang === 'ar' ? 'تغيير الرقم السري' : 'Change password'}</button>
            <div style={{ height: 16 }} />
          </>)}
          {!secret && !exportWarn && (
            <button className="btn" disabled={!address}
              onClick={() => setExportWarn(true)}>{t('exportPrivateKey')}</button>
          )}
          {exportWarn && !secret && (<>
            <div className="notice danger">⚠️ {t('privateKeyWarn')}</div>
            {address && !hasWalletPassword(address) && (<>
              <p className="small muted">{t('walletPasswordNote')}</p>
              <label className="field"><span>{t('walletPasswordLabel')}</span>
                <input className="input" type="password" maxLength={128} value={exportPassword}
                  onChange={(e) => setExportPassword(e.target.value)}
                  placeholder={t('walletPasswordLabel')} aria-label={t('walletPasswordLabel')}
                  autoComplete="new-password" /></label>
              <label className="field"><span>{t('walletPasswordConfirm')}</span>
                <input className="input" type="password" maxLength={128} value={exportPassword2}
                  onChange={(e) => setExportPassword2(e.target.value)}
                  placeholder={t('walletPasswordConfirm')} aria-label={t('walletPasswordConfirm')}
                  autoComplete="new-password" /></label>
              {!!exportPassword && walletPasswordError(exportPassword) && (
                <p className="small danger">
                  {t(walletPasswordError(exportPassword) === 'WALLET_PASSWORD_TOO_WEAK'
                    ? 'walletPasswordWeak' : 'walletPasswordShort')}</p>)}
              {!!exportPassword2 && normalizePasswordText(exportPassword) !== normalizePasswordText(exportPassword2) && (
                <p className="small danger">{t('walletPasswordMismatch')}</p>)}
              <button className="btn primary block"
                disabled={!!walletPasswordError(exportPassword)
                  || normalizePasswordText(exportPassword) !== normalizePasswordText(exportPassword2)}
                onClick={() => void setWalletPassword(address, exportPassword)
                  .then(() => {
                    setPasswordTick((n) => n + 1);
                    app.toast(t('walletPasswordSaved'), 'ok');
                  })
                  .catch((e) => app.toast(app.errText(e), 'err'))}>
                {t('walletPasswordSet')}</button>
            </>)}
            {address && hasWalletPassword(address) && (<>
              <label className="field"><span>{t('walletPasswordEnter')}</span>
                <input className="input" type="password" maxLength={128} value={exportPassword}
                  onChange={(e) => setExportPassword(e.target.value)}
                  placeholder={t('walletPasswordLabel')} aria-label={t('walletPasswordLabel')}
                  autoComplete="current-password" /></label>
              <div className="confirm-actions">
                <button className="btn ghost" onClick={() => {
                  setExportWarn(false); setExportPassword(''); setExportPassword2('');
                }}>{t('cancel')}</button>
                <button className="btn danger" disabled={!exportPassword}
                  onClick={() => void app.revealSecret(exportPassword)
                    .then((k) => {
                      setSecret(k); setExportWarn(false);
                      setExportPassword(''); setExportPassword2('');
                    })
                    .catch((e) => app.toast(app.errText(e), 'err'))}>
                  {t('exportPrivateKey')}</button>
              </div>
            </>)}
          </>)}
          {secret && (<>
            <div className="notice danger">⚠️ {t('secretAutoHide')} {t('clipboardWarn')}</div>
            <p className="small muted">{secret.kind === 'mnemonic' ? t('secretPhraseLabel') : t('secretKeyLabel')}</p>
            <p className="mono small" dir="ltr" style={{ wordBreak: 'break-all', userSelect: 'all' }}>{secret.secret}</p>
            {secret.kind === 'mnemonic' && (<>
              <p className="small muted">{t('secretKeyLabel')}</p>
              <p className="mono small" dir="ltr" style={{ wordBreak: 'break-all', userSelect: 'all' }}>
                {privateKeyFromSecret('mnemonic', secret.secret)}</p>
            </>)}
            <div className="row wrap">
              <button className="btn" onClick={() => void navigator.clipboard.writeText(secret.secret)
                .then(() => app.toast(t('copied'), 'ok'))}>{t('copySecret')}</button>
              <button className="btn ghost" onClick={() => setSecret(null)}>{t('hide')}</button>
            </div>
          </>)}
        </div>
        <div className="grid" style={{ gap: 16 }}>
          <div className="card">
            <h2>{t('network')}</h2>
            {CHAINS.map((c) => (
              <div key={c.id} className="kv">
                <span className="k">{lang === 'ar' ? c.nameAr : c.nameEn} · <span className="num">{c.id}</span></span>
                <span className={`badge ${c.tradingEnabled ? 'live' : 'locked'}`}>
                  {c.tradingEnabled ? t('tradingEnabled') : `🔒 ${t('readOnly')}`}
                </span>
              </div>
            ))}
            <p className="small muted" style={{ marginTop: 8 }}>{t('mainnetNotice')}</p>
            {address && chainId !== TRADING_CHAIN_ID && (
              <button className="btn primary" onClick={() => void switchChain()}>{t('switchNetwork')}</button>
            )}
          </div>
          <div className="card">
            <h2>{t('contracts')}</h2>
            <div className="list">
              {(Object.keys(CONTRACTS) as ContractKey[]).map((k) => (
                <div key={k} className="list-item">
                  <span className="grow small"><b>{contractLabel(k, lang)}</b></span>
                  {CONTRACTS[k] === ZERO
                    ? <span className="badge warn">{t('notDeployed')}</span>
                    : <a className="mono small" target="_blank" rel="noopener noreferrer"
                        href={explorerAddressUrl(CONTRACTS[k])}>{shortAddr(CONTRACTS[k])} ↗</a>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
