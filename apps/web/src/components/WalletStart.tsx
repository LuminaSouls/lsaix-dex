import { useMemo, useState } from 'react';
import { LOGO_IMAGE } from '../config';
import { useApp } from '../state/AppContext';
import { LegalLinks } from './Legal';
import { TestnetBadge } from './ui';
import {
  accountFromSecret, checkPhraseSelection, generatePhrase, hasWalletPassword,
  isValidMnemonic, isValidPrivateKey, makePhraseCheck, normalizePhrase,
  walletPasswordError, type PhraseCheck, type SecretKind,
} from '../lib/localWallet';
import { uidForAddress } from '../lib/uid';
import {
  decryptAnyDriveBackup, deleteDriveBackup, downloadDriveBackups,
  encryptDriveBackup, peekDriveBackupAddress, uploadDriveBackup, type DriveBackupPayload,
} from '../lib/driveBackup';
import { shortAddr } from '../lib/format';
import {
  backupPasswordUploadError, hasArabicPasswordText, normalizePasswordText,
} from '../lib/passwordText';

type Mode = 'choose' | 'phrase' | 'verify' | 'recover';
type RecoverTab = 'phrase' | 'key' | 'drive';

/**
 * Wallet start screen / settings card. No account sign-in: create a
 * new wallet (recovery phrase shown once, copy with a clipboard
 * warning, save checkbox, then a 3-word order check that must be
 * passed) or recover with the recovery phrase / private key. An
 * optional encrypted Google Drive backup can be uploaded/restored;
 * it is never the way in. When a wallet is open this card shows the
 * address and the Drive backup. There is no delete button here:
 * signing out (drawer) removes the wallet from this device.
 */
export function WalletStartCard({ gate = false, onDone, onCancel }: {
  gate?: boolean; onDone?: () => void; onCancel?: () => void;
}) {
  const app = useApp();
  const { t, lang, toast, errText, address, walletStatus, savedAddress } = app;
  const [mode, setMode] = useState<Mode>('choose');
  const [tab, setTab] = useState<RecoverTab>('phrase');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refCode, setRefCode] = useState(() => {
    try { return localStorage.getItem('lsaix.pendingReferral.v1') ?? ''; } catch { return ''; }
  });
  // Create flow
  const [phrase, setPhrase] = useState('');
  const [savedCheck, setSavedCheck] = useState(false);
  const [check, setCheck] = useState<PhraseCheck | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number[]>([]);
  const [verifyError, setVerifyError] = useState(false);
  const [verifyOk, setVerifyOk] = useState(false);
  // Wallet password/PIN set at creation (required) + gate for Drive upload
  const [walletPassword, setWalletPassword] = useState('');
  const [walletPassword2, setWalletPassword2] = useState('');
  // Recover flow
  const [phraseInput, setPhraseInput] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [drivePassword, setDrivePassword] = useState('');
  const [drivePassword2, setDrivePassword2] = useState('');
  const [drivePayload, setDrivePayload] = useState<DriveBackupPayload | null>(null);
  // Drive restore order: Google sign-in first, find the wallet, THEN
  // ask for the registered backup password. Ciphertext held in memory.
  const [driveJsons, setDriveJsons] = useState<string[]>([]);
  const [driveFoundAddress, setDriveFoundAddress] = useState<string | null>(null);
  const [driveNoneFound, setDriveNoneFound] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast(errText(e), 'err'); }
    finally { setBusy(false); }
  };
  const finish = (msg: string) => { toast(msg, 'ok'); onDone?.(); };

  const startCreate = () => {
    setPhrase(generatePhrase());
    setWalletPassword(''); setWalletPassword2('');
    setSavedCheck(false);
    setCheck(null); setSelectedIdx([]); setVerifyError(false); setVerifyOk(false);
    setMode('phrase');
  };
  const startVerify = () => {
    // Fresh crypto-random positions + order for every new wallet.
    const bytes = new Uint32Array(32);
    crypto.getRandomValues(bytes);
    let bi = 0;
    setCheck(makePhraseCheck(phrase, () => (bytes[bi++ % 32] as number) / 4294967296));
    setSelectedIdx([]); setVerifyError(false); setVerifyOk(false);
    setMode('verify');
  };
  const tapWord = (idx: number) => {
    if (!check || verifyOk || selectedIdx.includes(idx) || selectedIdx.length >= 3) return;
    const next = [...selectedIdx, idx];
    setSelectedIdx(next);
    setVerifyError(false);
    if (next.length === 3) {
      const words = next.map((i) => check.options[i] as string);
      if (checkPhraseSelection(phrase, check, words)) setVerifyOk(true);
      else { setVerifyError(true); setSelectedIdx([]); }
    }
  };

  const recoverPreview = useMemo((): { kind: SecretKind; secret: string; addr: string } | null => {
    try {
      if (tab === 'phrase') {
        const clean = normalizePhrase(phraseInput);
        if (!isValidMnemonic(clean)) return null;
        return { kind: 'mnemonic', secret: clean, addr: accountFromSecret('mnemonic', clean).address };
      }
      if (tab === 'key' && isValidPrivateKey(keyInput)) {
        return { kind: 'privateKey', secret: keyInput.trim(), addr: accountFromSecret('privateKey', keyInput).address };
      }
    } catch { return null; }
    return null;
  }, [tab, phraseInput, keyInput]);
  const phraseLooksWrong = tab === 'phrase'
    && normalizePhrase(phraseInput).split(' ').filter(Boolean).length >= 12
    && !isValidMnemonic(phraseInput);
  const keyLooksWrong = tab === 'key' && keyInput.trim().length >= 64
    && !isValidPrivateKey(keyInput);
  const overwrites = !!savedAddress && !!recoverPreview
    && recoverPreview.addr.toLowerCase() !== savedAddress.toLowerCase();

  const driveFind = () => run(async () => {
    // Step 1: Google sign-in + look for the encrypted wallet backup.
    const jsons = await downloadDriveBackups();
    if (!jsons.length) { setDriveNoneFound(true); toast(t('driveNone'), 'info'); return; }
    setDriveNoneFound(false);
    setDriveJsons(jsons);
    // Newest copy first; restore tries every copy of this wallet.
    setDriveFoundAddress(
      jsons.map(peekDriveBackupAddress).find((a) => a !== null) ?? null);
    setDrivePassword(''); setDrivePayload(null);
  });
  const driveRestore = () => run(async () => {
    // Step 2: only after the wallet is found, the registered password.
    if (!driveJsons.length) return;
    setDrivePayload(await decryptAnyDriveBackup(driveJsons, drivePassword));
  });
  const driveUpload = () => run(async () => {
    const uploadError = backupPasswordUploadError(drivePassword)
      ?? backupPasswordUploadError(drivePassword2);
    if (uploadError) throw new Error(uploadError);
    if (normalizePasswordText(drivePassword) !== normalizePasswordText(drivePassword2)) {
      throw new Error('WALLET_PASSWORD_WRONG');
    }
    // Uploading a backup exports the secret (encrypted), so it needs
    // the wallet password too, not only the Drive backup password.
    const secret = await app.revealSecret(walletPassword);
    setWalletPassword('');
    const payload = await encryptDriveBackup(
      { ...secret, address: address as string, createdAt: Date.now() }, drivePassword);
    await uploadDriveBackup(payload);
    setDrivePassword(''); setDrivePassword2('');
    toast(t('driveDone'), 'ok');
  });

  /* ---- Wallet open: address + optional Drive backup ---- */
  if (address && walletStatus === 'open') {
    return (
      <div className="card login-card">
        <img className="login-logo" src={LOGO_IMAGE} alt="LuminaSouls DEX" width={76} height={76} />
        <h2>{t('loginTitle')}</h2>
        <div><TestnetBadge /></div>
        <div className="kv" style={{ marginTop: 12 }}>
          <span className="k">{t('addressLabel')}</span>
          <span className="v mono small" dir="ltr" title={address}>{shortAddr(address)}</span>
        </div>
        <p className="mono small" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{address}</p>
        {uidForAddress(address) && (<>
          <div className="kv">
            <span className="k">{t('walletUidLabel')}</span>
            <span className="v mono small" dir="ltr">{uidForAddress(address)}</span>
          </div>
          <p className="xs muted">{t('walletUidNote')}</p>
        </>)}

        <h3 style={{ marginTop: 18 }}>{t('driveTitle')} <span className="badge warn">{t('driveOptional')}</span></h3>
        <p className="small muted">{t('driveNote')}</p>
        <p className="small muted">{lang === 'ar'
          ? 'كلمة سر نسخة Drive: اخترها الآن واكتبها مرتين بحروف وأرقام إنجليزية فقط (كبيرة وصغيرة) — كلمة سر عربية لن تُقبل عند الرفع. وهي اللي هتفتح النسخة عند الاستعادة، وممكن تكون مختلفة عن الرقم السري للمحفظة اللي عملته عند إنشائها — الخانتين اللي تحت مختلفتين.'
          : 'Drive backup password: choose it now and type it twice using English letters and digits only (upper and lower case) — an Arabic password will not be accepted at upload. It opens the backup on restore and may differ from the wallet PIN you set at creation — the two fields below are different.'}</p>
        <label className="field"><span>{lang === 'ar'
          ? '١) كلمة سر نسخة Drive (اخترها الآن)' : '1) Drive backup password (choose it now)'}</span>
          <input className="input" type="password" maxLength={128} placeholder={t('drivePassword')}
            aria-label={t('drivePassword')} value={drivePassword} autoComplete="new-password"
            onChange={(e) => setDrivePassword(e.target.value)} /></label>
        <label className="field"><span>{lang === 'ar'
          ? 'أعد إدخال كلمة سر نسخة Drive' : 'Re-enter the Drive backup password'}</span>
          <input className="input" type="password" maxLength={128} placeholder={t('drivePassword')}
            aria-label={lang === 'ar' ? 'أعد إدخال كلمة سر نسخة Drive' : 'Re-enter the Drive backup password'}
            value={drivePassword2} autoComplete="new-password"
            onChange={(e) => setDrivePassword2(e.target.value)} /></label>
        {(hasArabicPasswordText(drivePassword)
          || hasArabicPasswordText(drivePassword2)) && (
          <p className="small danger">{lang === 'ar'
            ? 'كلمة سر عربية غير مقبولة عند الرفع: اكتبها بحروف وأرقام إنجليزية فقط.'
            : 'An Arabic backup password is not accepted at upload: use English letters and digits only.'}</p>)}
        {!!drivePassword2
          && normalizePasswordText(drivePassword) !== normalizePasswordText(drivePassword2) && (
          <p className="small danger">{t('walletPasswordMismatch')}</p>)}
        {hasWalletPassword(address) && (
          <label className="field"><span>{lang === 'ar'
            ? '٢) الرقم السري للمحفظة (اللي عملته عند إنشائها) — للتأكيد فقط'
            : '2) Wallet PIN (set at creation) — confirmation only'}</span>
            <input className="input" type="password" maxLength={128}
              placeholder={t('walletPasswordLabel')} aria-label={t('walletPasswordLabel')}
              value={walletPassword} autoComplete="current-password"
              onChange={(e) => setWalletPassword(e.target.value)} /></label>
        )}
        <div className="row wrap" style={{ justifyContent: 'center' }}>
          <button className="btn"
            disabled={busy || !!backupPasswordUploadError(drivePassword)
              || hasArabicPasswordText(drivePassword2)
              || normalizePasswordText(drivePassword) !== normalizePasswordText(drivePassword2)
              || (hasWalletPassword(address) && !walletPassword)}
            onClick={() => void driveUpload()}>{t('driveUpload')}</button>
          <button className="btn danger" disabled={busy} onClick={() => void run(async () => {
            const deleted = await deleteDriveBackup();
            toast(deleted ? t('driveDeleted') : t('driveNone'), 'ok');
          })}>{t('driveDelete')}</button>
        </div>

      </div>
    );
  }

  /* ---- Start screen: create / recover ---- */
  return (
    <div className="card login-card">
      <img className="login-logo" src={LOGO_IMAGE} alt="LuminaSouls DEX" width={76} height={76} />
      <h2>{t('loginTitle')}</h2>
      <p className="small muted login-sub">{t('loginNote')}</p>
      <div><TestnetBadge /></div>

      {mode === 'choose' && (
        <>
          {walletStatus === 'error' && (
            <div className="notice danger">⚠️ {t('error')}</div>)}
          <label className="field"><span>{t('inviteCodeOptional')}</span>
            <input className="input mono" dir="ltr" maxLength={80} value={refCode}
              placeholder="LS-XXXXXX"
              onChange={(e) => {
                const v = e.target.value.toUpperCase(); setRefCode(v);
                try { localStorage.setItem('lsaix.pendingReferral.v1', v); } catch { /* ignore */ }
              }} /></label>
          {!!onCancel && (<>
            <p className="small muted">{lang === 'ar'
              ? 'إضافة محفظة جديدة أو استعادتها — محافظك الحالية تبقى محفوظة ومنفصلة تمامًا، وتقدر تبدّل بينها من السهم جنب العنوان فوق.'
              : 'Add or restore a wallet — your current wallets stay saved and fully separate; switch between them from the arrow next to the address at the top.'}</p>
            <p className="small" style={{ color: 'var(--warn, #f5c451)' }}>{lang === 'ar'
              ? '⚠️ لا تُدخل عبارة استرداد أو مفتاح محفظة OKX أو MetaMask أو أي محفظة أخرى.'
              : '⚠️ Do not enter a recovery phrase or key from OKX, MetaMask or any other wallet.'}</p>
          </>)}
          <div className="login-legal">
            <label className="consent-row">
              <input type="checkbox" checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)} />
              <span>{t('agreeTerms')}</span>
            </label>
            <LegalLinks />
          </div>
          {savedAddress && walletStatus !== 'loading' && !onCancel && (
            <>
              <div className="kv">
                <span className="k">{t('addressLabel')}</span>
                <span className="v mono small" dir="ltr">{shortAddr(savedAddress)}</span>
              </div>
              <button className="btn primary big block" disabled={busy}
                onClick={() => void run(async () => {
                  await app.openSaved(); finish(t('walletOpened'));
                })}>{t('openSavedWallet')}</button>
              <div style={{ height: 10 }} />
            </>
          )}
          <button className="btn primary big block" disabled={!agreed || busy}
            onClick={startCreate}>{t('createWallet')}</button>
          <div style={{ height: 10 }} />
          <button className="btn big block" disabled={!agreed || busy}
            onClick={() => setMode('recover')}>{t('recoverWallet')}</button>
          {onCancel ? (
            <>
              <div style={{ height: 10 }} />
              <button className="btn ghost block" onClick={onCancel}>{t('back')}</button>
            </>
          ) : gate && (
            <>
              <div style={{ height: 10 }} />
              <button className="btn ghost block" onClick={onDone}>{t('exploreGuest')}</button>
            </>
          )}
          <p className="xs muted login-trust">🔒 {t('walletTrustNote')}</p>
        </>
      )}

      {mode === 'phrase' && (
        <>
          <h3>{t('phraseTitle')}</h3>
          <div className="notice danger">⚠️ {t('phraseWarn')}</div>
          <ol className="phrase-grid" dir="ltr">
            {phrase.split(' ').map((w, i) => (
              <li key={i}><span className="phrase-num">{i + 1}</span> {w}</li>
            ))}
          </ol>
          <button className="btn block" onClick={() => void run(async () => {
            await navigator.clipboard.writeText(phrase);
            toast(t('copied'), 'ok');
          })}>{t('copyPhrase')}</button>
          <p className="small danger">⚠️ {t('clipboardWarn')}</p>
          <label className="consent-row" style={{ textAlign: 'start' }}>
            <input type="checkbox" checked={savedCheck}
              onChange={(e) => setSavedCheck(e.target.checked)} />
            <span>{t('phraseSavedCheck')}</span>
          </label>
          <div className="confirm-actions">
            <button className="btn ghost" onClick={() => { setPhrase(''); setMode('choose'); }}>
              {t('cancel')}</button>
            <button className="btn primary" disabled={!savedCheck} onClick={startVerify}>
              {t('confirm')}</button>
          </div>
        </>
      )}

      {mode === 'verify' && check && (
        <>
          <h3>{t('verifyTitle')}</h3>
          <p className="small muted">
            {t('verifyNote')
              .replace('{a}', String((check.positions[0] as number) + 1))
              .replace('{b}', String((check.positions[1] as number) + 1))
              .replace('{c}', String((check.positions[2] as number) + 1))}
          </p>
          <div className="verify-selected" aria-live="polite">
            {[0, 1, 2].map((i) => (
              <span key={i} className="verify-slot">
                <span className="verify-slot-bg" aria-hidden="true">
                  {(check.positions[i] as number) + 1}
                </span>
                <span className="verify-slot-num">
                  {t('verifyWord').replace('{n}', String((check.positions[i] as number) + 1))}
                </span>
                <span className="verify-slot-word" dir="ltr">
                  {selectedIdx[i] !== undefined ? check.options[selectedIdx[i] as number] : '···'}
                </span>
              </span>
            ))}
          </div>
          <div className="verify-options" dir="ltr">
            {check.options.map((w, i) => (
              <button key={i} type="button" className="btn"
                disabled={verifyOk || selectedIdx.includes(i)}
                aria-pressed={selectedIdx.includes(i)}
                onClick={() => tapWord(i)}>{w}</button>
            ))}
          </div>
          {verifyError && <p className="small danger">{t('verifyWrong')}</p>}
          <h3 style={{ marginTop: 16 }}>{t('walletPasswordTitle')}</h3>
          <p className="small muted">{t('walletPasswordNote')}</p>
          <label className="field"><span>{t('walletPasswordLabel')}</span>
            <input className="input" type="password" maxLength={128}
              placeholder={t('walletPasswordLabel')} aria-label={t('walletPasswordLabel')}
              value={walletPassword} autoComplete="new-password"
              onChange={(e) => setWalletPassword(e.target.value)} /></label>
          <label className="field"><span>{t('walletPasswordConfirm')}</span>
            <input className="input" type="password" maxLength={128}
              placeholder={t('walletPasswordConfirm')} aria-label={t('walletPasswordConfirm')}
              value={walletPassword2} autoComplete="new-password"
              onChange={(e) => setWalletPassword2(e.target.value)} /></label>
          {!!walletPassword && walletPasswordError(walletPassword) && (
            <p className="small danger">
              {t(walletPasswordError(walletPassword) === 'WALLET_PASSWORD_TOO_WEAK'
                ? 'walletPasswordWeak' : 'walletPasswordShort')}</p>)}
          {!!walletPassword2 && normalizePasswordText(walletPassword) !== normalizePasswordText(walletPassword2) && (
            <p className="small danger">{t('walletPasswordMismatch')}</p>)}
          {(() => {
            try {
              const addr = accountFromSecret('mnemonic', phrase).address;
              return (<>
                <div className="kv">
                  <span className="k">{t('addressLabel')}</span>
                  <span className="v mono small" dir="ltr">{shortAddr(addr)}</span>
                </div>
                <div className="kv">
                  <span className="k">{t('walletUidLabel')}</span>
                  <span className="v mono small" dir="ltr">{uidForAddress(addr)}</span>
                </div>
                <p className="xs muted">{t('walletUidNote')}</p>
              </>);
            } catch { return null; }
          })()}
          {verifyOk && <p className="small" style={{ color: 'var(--success)' }}>✓ {t('success')}</p>}
          <div className="row wrap" style={{ justifyContent: 'center', marginTop: 10 }}>
            <button className="btn ghost" disabled={verifyOk}
              onClick={() => { setSelectedIdx([]); setVerifyError(false); }}>
              {t('verifyClear')}</button>
            <button className="btn ghost" onClick={() => setMode('phrase')}>
              {t('backToPhrase')}</button>
          </div>
          <button className="btn primary big block" style={{ marginTop: 12 }}
            disabled={!verifyOk || busy || !!walletPasswordError(walletPassword)
              || normalizePasswordText(walletPassword) !== normalizePasswordText(walletPassword2)}
            onClick={() => void run(async () => {
              await app.saveWallet('mnemonic', phrase, walletPassword);
              setPhrase(''); setWalletPassword(''); setWalletPassword2('');
              finish(t('walletCreated'));
            })}>{t('finishCreate')}</button>
        </>
      )}

      {mode === 'recover' && (
        <>
          <h3>{t('recoverWallet')}</h3>
          <div className="row wrap" style={{ justifyContent: 'center', marginBottom: 12 }}>
            <button type="button" className={`chip${tab === 'phrase' ? ' active' : ''}`}
              onClick={() => setTab('phrase')}>{t('secretPhraseLabel')}</button>
            <button type="button" className={`chip${tab === 'key' ? ' active' : ''}`}
              onClick={() => setTab('key')}>{t('secretKeyLabel')}</button>
            <button type="button" className={`chip${tab === 'drive' ? ' active' : ''}`}
              onClick={() => setTab('drive')}>Google Drive · {t('driveOptional')}</button>
          </div>
          {(tab === 'phrase' || tab === 'key') && (
            <p className="small" style={{ color: 'var(--warn, #f5c451)' }}>{lang === 'ar'
              ? '⚠️ لا تضع هنا عبارة أو مفتاح محفظة OKX أو MetaMask أو أي محفظة أخرى — محفظة LuminaSouls فقط. المحفظة المستعادة تُضاف منفصلة ومحافظك الحالية تبقى كما هي.'
              : '⚠️ Do not put an OKX, MetaMask or any other wallet phrase/key here — LuminaSouls wallets only. The restored wallet is added separately; your current wallets stay untouched.'}</p>
          )}
          {tab === 'phrase' && (
            <label className="field"><span>{t('recoverPhraseLabel')}</span>
              <textarea className="input mono" dir="ltr" rows={3} maxLength={512}
                placeholder={t('phrasePlaceholder')} value={phraseInput}
                onChange={(e) => setPhraseInput(e.target.value)}
                autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} />
            </label>
          )}
          {tab === 'key' && (
            <label className="field"><span>{t('recoverKeyLabel')}</span>
              <input className="input mono" dir="ltr" type="password" maxLength={66}
                placeholder={t('privateKeyPlaceholder')} value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} />
            </label>
          )}
          {tab === 'drive' && (
            <>
              <p className="small muted">{t('driveNote')}</p>
              {!driveJsons.length && (<>
                {driveNoneFound && (
                  <div className="notice danger">⚠️ {t('driveNone')}
                    {' '}{lang === 'ar'
                      ? 'ربما اخترت حساب Google غير الذي رفعت عليه النسخة.'
                      : 'You may have chosen a different Google account than the one holding the backup.'}
                  </div>
                )}
                <button className="btn primary block" disabled={busy}
                  onClick={() => void driveFind()}>
                  {driveNoneFound
                    ? (lang === 'ar' ? 'جرّب حساب Google آخر' : 'Try another Google account')
                    : t('driveGoogleFirst')}</button>
              </>)}
              {!!driveJsons.length && !drivePayload && (<>
                <div className="notice ok">✓ {t('driveFoundWallet')}
                  {driveFoundAddress && <> · <span className="mono small" dir="ltr">
                    {shortAddr(driveFoundAddress)}</span></>}</div>
                <p className="small muted">{lang === 'ar'
                  ? 'دي كلمة سر نسخة Drive اللي اخترتها وقت رفع النسخة، وممكن تكون مختلفة عن الرقم السري للمحفظة اللي عملته عند إنشائها.'
                  : 'This is the Drive backup password you chose when uploading the backup; it may differ from the wallet PIN you set at creation.'}</p>
                <label className="field"><span>{t('driveEnterRegisteredPassword')}</span>
                  <input className="input" type="password" maxLength={128}
                    placeholder={t('drivePassword')} value={drivePassword} autoFocus
                    onChange={(e) => setDrivePassword(e.target.value)} />
                </label>
                <button className="btn primary block"
                  disabled={busy || drivePassword.length < 6}
                  onClick={() => void driveRestore()}>{t('driveRestore')}</button>
                {/* Not a second "back": this resets the Drive step to
                    pick another Google account; the pair below is the
                    one back button for the whole recover screen. */}
                <button className="btn ghost block" disabled={busy}
                  onClick={() => {
                    setDriveJsons([]); setDriveFoundAddress(null); setDrivePassword('');
                  }}>{lang === 'ar' ? 'جرّب حساب Google آخر' : 'Try another Google account'}</button>
              </>)}
              {drivePayload && (
                <div className="kv">
                  <span className="k">{t('addressLabel')}</span>
                  <span className="v mono small" dir="ltr">{shortAddr(drivePayload.address)}</span>
                </div>
              )}
            </>
          )}
          {phraseLooksWrong && <p className="small danger">{t('invalidPhrase')}</p>}
          {keyLooksWrong && <p className="small danger">{t('invalidPrivateKey')}</p>}
          {recoverPreview && (
            <div className="kv">
              <span className="k">{t('addressLabel')}</span>
              <span className="v mono small" dir="ltr">{shortAddr(recoverPreview.addr)}</span>
            </div>
          )}
          {(overwrites || (drivePayload && savedAddress
            && drivePayload.address.toLowerCase() !== savedAddress.toLowerCase())) && (
            <div className="notice ok">{lang === 'ar'
              ? 'المحفظة دي هتتضاف منفصلة، ومحافظك الحالية هتفضل محفوظة وتقدر تبدّل بينها من السهم جنب العنوان.'
              : 'This wallet will be added separately; your current wallets stay saved and you can switch from the arrow next to the address.'}</div>)}
          <div className="confirm-actions">
            <button className="btn ghost" onClick={() => setMode('choose')}>{t('back')}</button>
            <button className="btn primary"
              disabled={busy || (tab === 'drive' ? !drivePayload : !recoverPreview)}
              onClick={() => void run(async () => {
                if (tab === 'drive' && drivePayload) {
                  await app.saveWallet(drivePayload.kind, drivePayload.secret);
                  setDrivePayload(null); setDriveJsons([]); setDrivePassword('');
                } else if (recoverPreview) {
                  await app.saveWallet(recoverPreview.kind, recoverPreview.secret);
                  setPhraseInput(''); setKeyInput('');
                }
                finish(t('walletRecovered'));
              })}>{t('recoverWallet')}</button>
          </div>
          <p className="xs muted login-trust">🔒 {t('walletTrustNote')}</p>
        </>
      )}
    </div>
  );
}
