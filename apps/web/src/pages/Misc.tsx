import { useState } from 'react';
import {
  ALL_TOKENS, CHAINS, CONTRACTS, FAUCET_AMOUNTS, SEPOLIA_FAUCETS, MAX_FEE_BPS, OFFICIAL_LINKS,
  OWNER_ADDRESS, PREVIEW_IMAGE, PROMO_IMAGE, SUPPORT_EMAIL, ZERO, type ContractKey,
} from '../config';
import type { Address } from 'viem';
import {
  boundedInt, downloadText, generatePromoCode, isAddressLike, isTxHash,
} from '../lib/security';
import {
  demoLeaderboard, rankEntries, eligibleBelowTop500, drawRandomWinners,
  listHashOf, seedCommitmentOf, toCsv, LB_CONFIG_KEY, DEFAULT_LB_CONFIG,
  type LeaderboardConfig,
} from '../lib/leaderboard';
import { demoModRecordOf, demoTotalStaked } from '../lib/demo';
import { readModRecord } from '../lib/onchain';
import { renderGoogleButton } from '../lib/google';
import { useEffect, useRef } from 'react';
import { LANGS } from '../i18n';
import { useApp } from '../state/AppContext';
import { DemoBadge, Empty, Stat, TestnetBadge, TokenIcon } from '../components/ui';
import {
  FAUCET_COOLDOWN_MS, FAUCET_EST_FEE_ETH, demoAwardManual, demoCreateCode, demoDeactivateCode,
  demoFaucet, demoReviewSocial, demoValueTusdc,
} from '../lib/demo';
import { fmtDate, fmtNum, fmtRaw, fmtUsd, shortAddr, timeAgo } from '../lib/format';
import { claimFaucetOnchain, createCodeOnchain, setFeeBpsOnchain } from '../lib/onchain';
import { walletName } from '../lib/wallet';
import { Hero } from './HomeTrade';
import { BadgeAdminManager } from '../components/Badges';

export function WalletPage() {
  const app = useApp();
  const { t, demo, setDemo, deployed, address, chainId, connect, disconnect, connecting, toast, errText, addTx, lang, resetDemo, refreshOnchain, onchainBalances, go } = app;
  const [busy, setBusy] = useState(false);
  const bal = (sym: string) => deployed && onchainBalances?.[sym] !== undefined
    ? onchainBalances[sym]! : BigInt(demo.balances[sym] ?? '0');
  const rows = ALL_TOKENS.map((tok) => {
    const b = bal(tok.symbol);
    const val = Number(demoValueTusdc(demo, tok.symbol, b)) / 1e6;
    const price = b > 0n ? val / (Number(b) / 10 ** tok.decimals) : Number(demoValueTusdc(demo, tok.symbol, 10n ** BigInt(tok.decimals))) / 1e6;
    return { tok, b, val, price };
  }).sort((x, y) => y.val - x.val);
  const total = rows.reduce((a, r) => a + r.val, 0);
  const cooldownLeft = FAUCET_COOLDOWN_MS - (Date.now() - demo.lastFaucetAt);
  const claim = async () => {
    const amounts = FAUCET_AMOUNTS.map((f) => `+${f.amount} ${f.symbol}`).join('\n');
    if (!window.confirm(`${t('claimFaucet')}\n${amounts}\n\n${t('faucetEstFee')}: ~${FAUCET_EST_FEE_ETH} Sepolia ETH${deployed ? '' : ` (${t('demoBadge')})`}\n${t('faucetEvery24')}\n${deployed ? t('faucetConfirmInWallet') : t('faucetConfirmInApp')}`)) return;
    setBusy(true);
    try {
      if (deployed) {
        if (!address) { await connect(); return; }
        const h = await claimFaucetOnchain(); addTx(t('claimFaucet'), h); toast(t('txSent'), 'ok'); void refreshOnchain();
      } else {
        setDemo(demoFaucet(demo));
        addTx(`${t('claimFaucet')} (${t('demoBadge')})`);
        toast(t('success'), 'ok');
      }
    } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('wallet')}</h1><TestnetBadge /><DemoBadge /></div>
        <p>{t('walletNote')}</p>
      </div>
      <div className="grid cols-3 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('totalValue')} v={fmtUsd(total)} />
        <Stat k={t('myPoints')} v={fmtNum(demo.rewards.points, 0)} />
        <Stat k={t('network')} v={chainId === 1 ? 'Mainnet 🔒' : 'Sepolia'} />
      </div>
      <div className="trade-layout">
        <div className="card" id="sec-portfolio">
          <h2>{t('portfolio')}</h2>
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>{t('asset')}</th><th>{t('balance')}</th><th>{t('price')}</th><th>{t('value')}</th></tr></thead>
            <tbody>
              {rows.map(({ tok, b, val, price }) => (
                <tr key={tok.symbol}>
                  <td><span className="row"><TokenIcon sym={tok.symbol} size={26} /><b>{tok.symbol}</b>
                    <span className="muted small hide-phone">{tok.name}</span></span></td>
                  <td className="num">{fmtRaw(b, tok.symbol, 6)}</td>
                  <td className="num">{fmtUsd(price)}</td>
                  <td className="num">{fmtUsd(val)}</td>
                </tr>
              ))}
            </tbody></table></div>
          <div style={{ height: 16 }} />
          <h3 id="sec-history">{t('txHistory')}</h3>
          {app.txs.length === 0 ? <Empty text={t('noTx')} /> : (
            <div className="list">
              {app.txs.slice(0, 15).map((tx) => (
                <div key={tx.id} className="list-item">
                  <span className="grow small">{tx.label}<br />
                    <span className="xs muted">{timeAgo(tx.at, lang)}{tx.demo ? ` · ${t('demoBadge')}` : ''}</span></span>
                  {tx.hash && isTxHash(tx.hash) && <a className="small" target="_blank" rel="noopener noreferrer"
                    href={`https://sepolia.etherscan.io/tx/${tx.hash}`}>{t('viewTx')} ↗</a>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="grid" style={{ gap: 16 }}>
          <div className="card glow">
            <h3>{t('connectWallet')}</h3>
            {address ? (
              <>
                <p className="mono">{address}</p>
                <p className="small muted">{walletName()} · {t('network')}: <span className="num">{chainId ?? '—'}</span>
                  {chainId === 1 && <> · <span className="danger">{t('mainnetLocked')}</span></>}</p>
                <div className="row wrap">
                  <button className="btn sm" onClick={() => { void navigator.clipboard?.writeText(address); toast(t('copied'), 'ok'); }}>{t('copyAddress')}</button>
                  <a className="btn sm" target="_blank" rel="noopener noreferrer" href={`https://sepolia.etherscan.io/address/${address}`}>{t('viewExplorer')} ↗</a>
                  <button className="btn sm danger" onClick={disconnect}>{t('disconnect')}</button>
                </div>
              </>
            ) : (
              <>
                <p className="small muted">{t('exploreDemo')} · {t('demoAccount')}</p>
                <button className="btn primary big block" disabled={connecting} onClick={() => void connect()}>
                  {connecting ? t('loading') : t('connectWallet')}
                </button>
              </>
            )}
          </div>
          <div className="card" id="sec-faucet">
            <h3>🚰 {t('faucet')}</h3>
            <p className="small muted">{t('faucetNote')} · {t('faucetEvery24')} · {t('faucetEstFee')}: ~{FAUCET_EST_FEE_ETH} Sepolia ETH</p>
            <div className="list">
              {FAUCET_AMOUNTS.map((f) => (
                <div key={f.symbol} className="list-item">
                  <TokenIcon sym={f.symbol} size={26} />
                  <span className="grow"><b>{f.symbol}</b></span>
                  <span className="num">+{f.amount}</span>
                </div>
              ))}
            </div>
            {bal('ETH') === 0n && <p className="small">⚠️ {t('needSepoliaEth')}</p>}
            <p className="small muted">⛽ {t('getSepoliaEth')}:</p>
            <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
              {SEPOLIA_FAUCETS.map((f) => (
                <a key={f.url} className="btn sm" href={f.url} target="_blank" rel="noopener noreferrer">{f.name} ↗</a>
              ))}
            </div>
            <button className="btn violet big block" disabled={busy || bal('ETH') === 0n || (!deployed && cooldownLeft > 0)} onClick={() => void claim()}>
              {!deployed && cooldownLeft > 0
                ? `${t('faucetCooldown')} (${Math.floor(cooldownLeft / 3600000)}h ${Math.floor(cooldownLeft / 60000) % 60}m)` : t('claimFaucet')}
            </button>
          </div>
          <div className="card">
            <h3>⬟ {t('badgesTitle')}</h3>
            <p className="small muted">{t('badgeWalletNote')}</p>
            <button className="btn primary block" onClick={() => go('rewards', 'badges')}>
              {t('badgeGoGallery')}
            </button>
          </div>
          {!deployed && (
            <div className="card">
              <h3>{t('resetDemo')}</h3>
              <p className="small muted">{t('resetDemoNote')}</p>
              <button className="btn danger" onClick={() => { resetDemo(); toast(t('success'), 'ok'); }}>{t('resetDemo')}</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export function AboutPage() {
  const { t, lang } = useApp();
  const links: [string, string][] = [
    [t('website'), OFFICIAL_LINKS.website], [t('chatApp'), OFFICIAL_LINKS.lsAiXChat],
    ['X — @LuminaSoulsNFT', OFFICIAL_LINKS.x], [t('discord'), OFFICIAL_LINKS.discord],
    [t('github'), OFFICIAL_LINKS.github],
  ];
  return (
    <>
      <Hero compact />
      <div className="page-head"><h1>{t('about')}</h1><p>{t('aboutIntro')}</p></div>
      <div className="grid cols-3" style={{ marginBottom: 16 }}>
        <div className="card"><div style={{ fontSize: 30 }}>✦</div><h3>{t('aboutNft')}</h3><p className="muted">{t('aboutNftText')}</p></div>
        <div className="card"><div style={{ fontSize: 30 }}>💬</div><h3>{t('aboutChat')}</h3><p className="muted">{t('aboutChatText')}</p></div>
        <div className="card"><div style={{ fontSize: 30 }}>⇄</div><h3>{t('aboutDex')}</h3><p className="muted">{t('aboutDexText')}</p></div>
      </div>
      <div className="grid cols-2">
        <div className="card">
          <h2>{t('officialLinks')}</h2>
          <div className="list">
            {links.map(([label, url]) => (
              <div key={url} className="list-item">
                <span className="grow"><b>{label}</b><br /><span className="xs muted mono">{url}</span></span>
                <a className="btn sm" href={url} target="_blank" rel="noopener noreferrer">↗</a>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h2>{t('testnetBadge')}</h2>
          <img src={PROMO_IMAGE} alt="LuminaSouls DEX Sepolia Testnet" style={{ borderRadius: 14, marginBottom: 12 }} />
          <div className="kv"><span className="k">{t('network')}</span><span className="v">Ethereum Sepolia · <span className="num">11155111</span></span></div>
          <div className="kv"><span className="k">Mainnet</span><span className="v danger">🔒 {t('readOnly')}</span></div>
          <div className="kv"><span className="k">{t('ownerWallet')}</span><span className="v mono">{shortAddr(OWNER_ADDRESS)}</span></div>
          <div className="kv"><span className="k">SOUL</span><span className="v num">1 SOUL = 0.5 ETH = 1,500 tUSDC</span></div>
          <img src={PREVIEW_IMAGE} alt="LuminaSouls DEX app preview"
            style={{ borderRadius: 14, marginTop: 12, maxWidth: '100%' }} loading="lazy" />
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
        <p className="muted">{t('googlePrivacy')}</p>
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
  const { t, modRecord, escrowCase: c, lang, toast, errText, deployed, address, doModAction } = app;
  const [text, setText] = useState(''); const [evidence, setEvidence] = useState('');
  const [contact, setContact] = useState(''); const [busy, setBusy] = useState(false);
  if (!modRecord || modRecord.status !== 2) return null;
  const soul = c ? (typeof c.soul === 'bigint' ? c.soul : BigInt(c.soul)) : 0n;
  const eth = c ? (typeof c.eth === 'bigint' ? c.eth : BigInt(c.eth)) : 0n;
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
          {!deployed && (
            <button className="btn sm" style={{ marginTop: 12 }} onClick={() => {
              const target = (address ?? '0x000000000000000000000000000000000000dEaD') as Address;
              void doModAction('unban', target, 'demo self-test').catch((e) => toast(errText(e), 'err'));
            }}>{t('demoUnbanSelf')}</button>
          )}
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
                  onChange={(e) => setText(e.target.value)} /></label>
              <label className="field"><span>{t('appealEvidence')}</span>
                <input className="input" dir="ltr" maxLength={512} value={evidence}
                  onChange={(e) => setEvidence(e.target.value)} /></label>
              <label className="field"><span>{t('appealContact')}</span>
                <input className="input" maxLength={120} value={contact}
                  onChange={(e) => setContact(e.target.value)} /></label>
              <button className="btn primary big block" disabled={busy || !text.trim()} onClick={() => {
                setBusy(true);
                app.doSubmitAppeal(c.id, text, evidence.trim(), contact.trim())
                  .then(() => toast(t('appealSent'), 'ok'))
                  .catch((e) => toast(errText(e), 'err'))
                  .finally(() => setBusy(false));
              }}>{t('appealSubmit')}</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export function AdminPage() {
  const app = useApp();
  const { t, demo, setDemo, deployed, address, connect, isOwner, demoAdmin, setDemoAdmin, adminUnlocked, toast, errText, addTx, lang } = app;
  const [code, setCode] = useState('');
  const [pts, setPts] = useState('100');
  const [maxUsers, setMaxUsers] = useState('50');
  const [expiry, setExpiry] = useState('30');
  const [fee, setFee] = useState(String(demo.rewards.feeBps));
  const [awardAmt, setAwardAmt] = useState('50');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void> | void) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  if (!adminUnlocked) {
    return (
      <>
        <div className="page-head"><h1>{t('admin')}</h1><p>{t('adminOnly')} {t('adminGateNote')}</p></div>
        <div className="card glow" style={{ maxWidth: 560, marginInline: 'auto' }}>
          <div className="kv"><span className="k">{t('ownerWallet')}</span><span className="v mono">{OWNER_ADDRESS}</span></div>
          <div className="kv"><span className="k">{t('connected')}</span><span className="v mono">{address ?? '—'}</span></div>
          <div style={{ height: 12 }} />
          {!address && <button className="btn primary big block" onClick={() => void connect()}>{t('connectWallet')}</button>}
          {!deployed && (
            <label className="row" style={{ marginTop: 16, cursor: 'pointer', minHeight: 44 }}>
              <input type="checkbox" checked={demoAdmin} onChange={(e) => setDemoAdmin(e.target.checked)}
                style={{ width: 22, height: 22 }} />
              <span>{t('demoAdminToggle')}</span><span className="badge demo">{t('demoBadge')}</span>
            </label>
          )}
        </div>
      </>
    );
  }
  const feesUsd = Object.entries(demo.rewards.feesCollected)
    .reduce((a, [sym, raw]) => a + Number(demoValueTusdc(demo, sym, BigInt(raw))) / 1e6, 0);
  const genCode = () => setCode(generatePromoCode()); // CSPRNG, 60 bits
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('admin')}</h1><TestnetBadge /><DemoBadge />
          {isOwner && <span className="badge testnet">{t('ownerWallet')}</span>}
          {!isOwner && demoAdmin && <span className="badge demo">{t('demoAdminToggle')}</span>}</div>
      </div>
      <div className="grid cols-4 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('statsUsers')} v={fmtNum(demo.usersBase, 0)} />
        <Stat k={t('totalTx')} v={fmtNum(demo.txCountBase, 0)} />
        <Stat k={t('statsPoints')} v={fmtNum(demo.rewards.points, 0)} />
        <Stat k={t('feesCollected')} v={fmtUsd(feesUsd)} />
      </div>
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
              <input className="input" dir="ltr" inputMode="numeric" value={pts} onChange={(e) => setPts(e.target.value.replace(/\D/g, ''))} /></label>
            <label className="field"><span>{t('codeMaxUsers')}</span>
              <input className="input" dir="ltr" inputMode="numeric" value={maxUsers} onChange={(e) => setMaxUsers(e.target.value.replace(/\D/g, ''))} /></label>
            <label className="field"><span>{t('codeExpiryDays')}</span>
              <input className="input" dir="ltr" inputMode="numeric" value={expiry} onChange={(e) => setExpiry(e.target.value.replace(/\D/g, ''))} /></label>
          </div>
          <button className="btn primary big block" disabled={busy || !code.trim()} onClick={() => run(async () => {
            const p = boundedInt(pts, 1, 1000000);
            const m = boundedInt(maxUsers, 1, 100000);
            const ex = boundedInt(expiry, 0, 3650);
            if ([p, m, ex].some(Number.isNaN) || !/^[A-Z0-9-]{4,64}$/.test(code.trim().toUpperCase())) {
              throw new Error('INVALID_CODE_PARAMS');
            }
            if (deployed) {
              const h = await createCodeOnchain(code, p, m, ex);
              addTx(`${t('createPromo')}: ${code}`, h); toast(t('txSent'), 'ok');
            } else {
              setDemo(demoCreateCode(demo, code, p, m, ex));
              addTx(`${t('createPromo')}: ${code} (${t('demoBadge')})`);
              toast(`${t('success')}: ${code}`, 'ok');
            }
          })}>{t('createPromo')}</button>
          <div style={{ height: 12 }} />
          <h3>{t('existingCodes')}</h3>
          {demo.rewards.codes.length === 0 ? <Empty text={t('empty')} /> : (
            <div className="list">
              {demo.rewards.codes.map((c) => (
                <div key={c.hash} className="list-item" style={{ flexWrap: 'wrap' }}>
                  <span className="grow small"><span className="mono">{c.hash.slice(0, 14)}…</span><br />
                    <span className="xs muted"><span className="num">{c.points}</span> {t('points')} · {t('redeemed')}:{' '}
                      <span className="num">{c.redeemedCount}/{c.maxRedemptions}</span>
                      {c.expiry > 0 && <> · {fmtDate(c.expiry, lang)}</>}</span></span>
                  <span className={`badge ${c.active ? 'live' : 'locked'}`}>{c.active ? t('active') : t('inactive')}</span>
                  {c.active && !deployed && (
                    <button className="btn sm danger" disabled={busy} onClick={() => run(() => {
                      setDemo(demoDeactivateCode(demo, c.hash)); toast(t('success'), 'ok');
                    })}>{t('deactivate')}</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="grid" style={{ gap: 16 }}>
          <div className="card">
            <h2>{t('adminStats')}</h2>
            <div className="kv"><span className="k">{t('ownerWallet')}</span><span className="v mono">{shortAddr(OWNER_ADDRESS)}</span></div>
            <div className="kv"><span className="k">{t('statsPools')}</span><span className="v num">{demo.pools.length}</span></div>
            <div className="kv"><span className="k">{t('presales')}</span><span className="v num">{demo.launch.presales.length}</span></div>
            <div className="kv"><span className="k">{t('feesCollected')} (ETH)</span>
              <span className="v num">{fmtRaw(demo.launch.feesCollectedEth, 'ETH', 4)}</span></div>
            {Object.entries(demo.rewards.feesCollected).map(([sym, raw]) => (
              <div key={sym} className="kv"><span className="k">{t('fee')} {sym}</span>
                <span className="v num">{fmtRaw(raw, sym, 6)}</span></div>
            ))}
            <p className="xs muted">{t('demoDataNote')}</p>
          </div>
          <div className="card">
            <h2>{t('feeSettings')}</h2>
            <label className="field"><span>{t('feeBpsLabel')}</span>
              <input className="input" dir="ltr" inputMode="numeric" value={fee}
                onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} /></label>
            <p className="small muted"><span className="num">{(Math.min(MAX_FEE_BPS, Number(fee) || 0) / 100).toFixed(2)}%</span> · {t('feeToProject')}</p>
            <button className="btn primary block" disabled={busy} onClick={() => run(async () => {
              const bps = Math.min(MAX_FEE_BPS, Math.max(0, Number(fee) || 0));
              if (deployed) {
                const h = await setFeeBpsOnchain(bps); addTx(`${t('feeSettings')}: ${bps}`, h); toast(t('txSent'), 'ok');
              } else {
                setDemo({ ...demo, rewards: { ...demo.rewards, feeBps: bps } });
                toast(t('success'), 'ok');
              }
            })}>{t('save')}</button>
          </div>
          <div className="card">
            <h2>{t('socialReview')}</h2>
            {demo.rewards.social.state === 1 ? (
              <div className="row wrap">
                <span className="grow mono" dir="ltr">{demo.rewards.social.handle}</span>
                <button className="btn sm primary" disabled={busy || deployed} onClick={() => run(() => {
                  setDemo(demoReviewSocial(demo, true)); toast(t('success'), 'ok');
                })}>{t('approveClaim')}</button>
                <button className="btn sm danger" disabled={busy || deployed} onClick={() => run(() => {
                  setDemo(demoReviewSocial(demo, false)); toast(t('success'), 'ok');
                })}>{t('rejectClaim')}</button>
              </div>
            ) : <Empty text={t('empty')} />}
            <div style={{ height: 12 }} />
            <h3>{t('manualAward')}</h3>
            <div className="row wrap">
              <input className="input grow" dir="ltr" inputMode="numeric" value={awardAmt} style={{ maxWidth: 160 }}
                onChange={(e) => setAwardAmt(e.target.value.replace(/\D/g, ''))} aria-label={t('awardAmount')} />
              <button className="btn violet" disabled={busy || deployed} onClick={() => run(() => {
                setDemo(demoAwardManual(demo, Number(awardAmt) || 0)); toast(t('success'), 'ok');
              })}>{t('award')}</button>
            </div>
          </div>
        </div>
      </div>
      <BadgeAdminManager />
      <ModerationAdmin />
      <LeaderboardAdmin />
    </>
  );
}

function ModerationAdmin() {
  const app = useApp();
  const { t, demo, deployed, address, toast, errText, lang } = app;
  const [addr, setAddr] = useState(''); const [reason, setReason] = useState('');
  const [profile, setProfile] = useState<ReturnType<typeof demoModRecordOf>>(null);
  const [presaleId, setPresaleId] = useState('0');
  const [unbanToo, setUnbanToo] = useState(true);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); toast(t('success'), 'ok'); }
    catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  const target = isAddressLike(addr.trim()) ? addr.trim() as Address : null;
  const confirm = (label: string, body: string, fn: () => Promise<void>) => {
    if (window.confirm(`${t('modConfirmTitle')}: ${label} — ${target ? shortAddr(target) : ''}\n${body}`)) void run(fn);
  };
  const records = deployed ? [] : demo.moderation.records;
  const cases = deployed ? [] : demo.moderation.cases;
  const listFor = (label: string, rows: typeof records) => (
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
      <h2>🛡 {t('modTitle')}{!deployed && <> <span className="badge demo">{t('demoBadge')}</span></>}</h2>
      <p className="small muted">{t('escrowCopy')}</p>
      <div className="row wrap">
        <input className="input grow mono" dir="ltr" maxLength={42} placeholder={t('modSearch')}
          value={addr} onChange={(e) => setAddr(e.target.value)} />
        <button className="btn" disabled={!target} onClick={() => void run(async () => {
          if (!target) return;
          setProfile(deployed ? await readModRecord(target)
            : demoModRecordOf(demo, target) ?? {
              address: target, status: 0, warningCount: 0, lastReason: '',
              updatedAt: 0, actor: '', flagged: false,
            });
        })}>{t('search')}</button>
        {!deployed && (
          <button className="btn" onClick={() =>
            setAddr(address ?? '0x000000000000000000000000000000000000dEaD')}>{t('modSelfTest')}</button>
        )}
      </div>
      {profile && (
        <div style={{ marginTop: 12 }}>
          <h3>{t('modProfile')}</h3>
          <div className="kv"><span className="k">{t('modStatus')}</span>
            <span className="v">{profile.status === 2 ? t('modBanned') : profile.status === 1 ? t('modWarned') : t('modNone')}</span></div>
          <div className="kv"><span className="k">{t('modWarnings')}</span><span className="v num">{profile.warningCount}</span></div>
          {profile.lastReason && <div className="kv"><span className="k">{t('bannedReason')}</span><span className="v">{profile.lastReason}</span></div>}
          {!deployed && <>
            <div className="kv"><span className="k">{t('statsPoints')}</span><span className="v num">{demo.rewards.points}</span></div>
            <div className="kv"><span className="k">{t('modStaked')}</span>
              <span className="v num">{fmtRaw(demoTotalStaked(demo), 'SOUL', 2)} SOUL</span></div>
            <div className="kv"><span className="k">{t('modPresales')}</span>
              <span className="v num">{demo.launch.presales.filter((x) => BigInt(x.myContribution) > 0n).length}</span></div>
            <div className="kv"><span className="k">{t('codeAttempts')}</span>
              <span className="v num">{demo.moderation.invalidCodeAttempts}</span></div>
          </>}
        </div>
      )}
      <label className="field" style={{ marginTop: 12 }}><span>{t('modReason')}</span>
        <input className="input" maxLength={280} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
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
          aria-label={t('modPresaleId')} />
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
                <button className="btn sm primary" disabled={busy || c.status > 1}
                  onClick={() => { if (window.confirm(t('escrowApprove'))) void run(() => app.doEscrowAdmin('approve', c.id, reason, unbanToo)); }}>
                  {t('escrowApprove')}</button>
                <button className="btn sm danger" disabled={busy || c.status !== 1}
                  onClick={() => { if (window.confirm(t('escrowReject'))) void run(() => app.doEscrowAdmin('reject', c.id, reason, false)); }}>
                  {t('escrowReject')}</button>
                <button className="btn sm" disabled={busy || !releaseOk}
                  title={releaseOk ? '' : t('escrowReleaseLocked')}
                  onClick={() => { if (window.confirm(t('escrowRelease'))) void run(() => app.doEscrowAdmin('release', c.id, reason, false)); }}>
                  {t('escrowRelease')}</button>
              </span>
              {!releaseOk && c.status <= 1 && <span className="xs muted">{t('escrowReleaseLocked')} ({fmtDate(c.graceEndsAt, lang)})</span>}
            </div>
          );
        })}</div>
      )}
      <h3 style={{ marginTop: 16 }}>{t('modHistory')}</h3>
      {!deployed && demo.moderation.history.length > 0 ? (
        <div className="list">{demo.moderation.history.slice(0, 20).map((h) => (
          <div key={h.id} className="list-item"><span className="grow small">
            {fmtDate(h.at, lang)} · {h.action} · <span className="mono">{shortAddr(h.address)}</span> · {h.reason}
          </span></div>
        ))}</div>
      ) : <Empty text={t('modNoRecords')} />}
    </div>
  );
}

function LeaderboardAdmin() {
  const app = useApp();
  const { t, demo, deployed, address, toast } = app;
  const [cfg, setCfg] = useState<LeaderboardConfig>(() => {
    try {
      return { ...DEFAULT_LB_CONFIG, ...(JSON.parse(localStorage.getItem(LB_CONFIG_KEY) ?? '{}') as LeaderboardConfig) };
    } catch { return DEFAULT_LB_CONFIG; }
  });
  const [seed, setSeed] = useState(''); const [commit, setCommit] = useState('');
  const [snapshot, setSnapshot] = useState(''); const [winners, setWinners] = useState('');
  const ranked = () => rankEntries(deployed ? [] : demoLeaderboard(
    address, demo.rewards.points, demo.rewards.checkin.total));
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h2>🏆 {t('lbAdminTitle')}{!deployed && <> <span className="badge demo">{t('demoBadge')}</span></>}</h2>
      <p className="small muted">{t('lbTiersNote')}</p>
      <div className="grid cols-3">
        <label className="field"><span>{t('lbMinPoints')}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={cfg.minPoints}
            onChange={(e) => setCfg({ ...cfg, minPoints: boundedInt(e.target.value, 0, 1000000) || 0 })} /></label>
        <label className="field"><span>{t('lbMinCheckins')}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={cfg.minCheckIns}
            onChange={(e) => setCfg({ ...cfg, minCheckIns: boundedInt(e.target.value, 0, 10000) || 0 })} /></label>
        <label className="field"><span>{t('lbSnapshotDate')}</span>
          <input className="input" dir="ltr" type="date" value={cfg.snapshotDate}
            onChange={(e) => setCfg({ ...cfg, snapshotDate: e.target.value })} /></label>
      </div>
      <div className="row wrap">
        <button className="btn" onClick={() => {
          localStorage.setItem(LB_CONFIG_KEY, JSON.stringify(cfg)); toast(t('success'), 'ok');
        }}>{t('lbSaveConfig')}</button>
        <button className="btn primary" onClick={() => {
          const snap = JSON.stringify({
            frozenAt: new Date().toISOString(), block: deployed ? 'on-chain' : 'demo', config: cfg,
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
          onChange={(e) => setSeed(e.target.value)} /></label>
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

export function GoogleCard() {
  const app = useApp();
  const { t, toast, errText } = app;
  const btnRef = useRef<HTMLDivElement>(null);
  const [password, setPassword] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); toast(t('success'), 'ok'); }
    catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!app.googleProfile && app.googleConfigured && btnRef.current) {
      renderGoogleButton(btnRef.current, app.setGoogleProfile,
        (e) => toast(errText(e), 'err')).catch((e) => toast(errText(e), 'err'));
    }
  }, [app.googleProfile, app.googleConfigured]); // eslint-disable-line react-hooks/exhaustive-deps
  const prof = app.googleProfile;
  return (
    <div className="card">
      <h2>G&nbsp; {t('googleSignIn')}</h2>
      <p className="small muted">{t('googleProfileOnly')}</p>
      {prof ? (
        <>
          <div className="row wrap">
            {!!prof.picture && <img src={prof.picture} alt="" width={44} height={44}
              style={{ borderRadius: '50%' }} referrerPolicy="no-referrer" />}
            <span><b>{prof.name}</b><br /><span className="small muted">{prof.email}</span></span>
          </div>
          {app.walletLinks.filter((l) => l.sub === prof.sub).map((l) => (
            <div key={l.address} className="kv">
              <span className="k">✓ {t('googleLinked')}</span>
              <span className="v mono small">{shortAddr(l.address)}
                <button className="btn sm" style={{ marginInlineStart: 8 }} disabled={busy}
                  onClick={() => void run(() => app.unlinkWalletFromGoogle(l.address))}>{t('googleUnlink')}</button>
              </span>
            </div>
          ))}
          {app.address ? (
            <button className="btn primary" disabled={busy}
              onClick={() => void run(app.linkWalletToGoogle)}>{t('googleLinkWallet')}</button>
          ) : <p className="small muted">{t('googleConnectFirst')}</p>}
          <h3 style={{ marginTop: 16 }}>{t('cloudBackup')}</h3>
          <p className="small muted">{t('cloudBackupNote')}</p>
          <div className="row wrap">
            <input className="input" type="password" maxLength={128} placeholder={t('cloudBackupPassword')}
              value={password} onChange={(e) => setPassword(e.target.value)} style={{ maxWidth: 260 }} />
            <button className="btn" disabled={busy || password.length < 8}
              onClick={() => void run(async () => { await app.cloudBackupUpload(password); setPassword(''); })}>
              {t('cloudBackupUpload')}</button>
            <button className="btn" disabled={busy || password.length < 8}
              onClick={() => void run(async () => {
                const ok = await app.cloudBackupRestore(password); setPassword('');
                if (!ok) throw new Error(t('cloudBackupNone'));
              })}>{t('cloudBackupRestore')}</button>
            <button className="btn danger" disabled={busy}
              onClick={() => void run(async () => {
                const deleted = await app.cloudBackupDelete();
                toast(deleted ? t('cloudBackupDeleted') : t('cloudBackupNone'), 'ok');
              })}>{t('cloudBackupDelete')}</button>
          </div>
          <button className="btn" style={{ marginTop: 12 }} onClick={app.googleSignOut}>{t('googleSignOut')}</button>
        </>
      ) : app.googleConfigured ? (
        <div ref={btnRef} />
      ) : (
        <>
          <button className="btn primary" onClick={() => toast(t('googleSetupNeeded'), 'info')}>
            G&nbsp; {t('googleSignIn')}</button>
          <p className="small muted">{t('googleSetupNeeded')}</p>
        </>
      )}
    </div>
  );
}

export function SettingsPage() {
  const { t, lang, setLang, deployed, slippage, setSlippage, address, chainId, switchChain } = useApp();
  return (
    <>
      <div className="page-head"><h1>{t('settings')}</h1></div>
      <GoogleCard />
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
              onChange={(e) => setSlippage(Number(e.target.value))} aria-label={t('slippageSetting')} />
          </div>
          <div style={{ height: 16 }} />
          <h2>{t('mode')}</h2>
          <p><DemoBadge /> {deployed ? t('onchainMode') : t('demoMode')}</p>
          <p className="small muted">{t('walletConnectNote')}</p>
          <p className="small muted">{t('walletNote')}</p>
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
            {address && chainId !== 11155111 && (
              <button className="btn primary" onClick={() => void switchChain()}>{t('switchSepolia')}</button>
            )}
          </div>
          <div className="card">
            <h2>{t('contracts')}</h2>
            <div className="list">
              {(Object.keys(CONTRACTS) as ContractKey[]).map((k) => (
                <div key={k} className="list-item">
                  <span className="grow small"><b>{k}</b></span>
                  {CONTRACTS[k] === ZERO
                    ? <span className="badge demo">{t('notDeployed')}</span>
                    : <a className="mono small" target="_blank" rel="noopener noreferrer"
                        href={`https://sepolia.etherscan.io/address/${CONTRACTS[k]}`}>{shortAddr(CONTRACTS[k])} ↗</a>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
