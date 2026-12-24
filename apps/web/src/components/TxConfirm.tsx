import { useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { shortAddr } from '../lib/format';
import { waitForTx } from '../lib/onchain';
import { explorerTxUrl } from '../config';

/**
 * Wallet-style (MetaMask-like) transaction confirmation modal. Every
 * value-moving action goes through this before execution: type, from,
 * amounts, platform fee in SOUL (own line), ETH network fee
 * (own line), total, Confirm/Reject. After confirming: pending →
 * success/failed with the Robinhood Chain explorer link when a hash exists.
 */
export interface TxRequest {
  title: string;
  rows: [string, string][];
  platformFeeSoul?: string | null;
  /** Custom fee row (e.g. futures fee in USDT) instead of the SOUL row. */
  feeLabel?: string;
  feeText?: string;
  /** Local testnet action (futures simulation): labeled as such in the
   *  form and result; never presented as an on-chain transaction. */
  local?: boolean;
  networkFee: string;
  total?: string;
  to?: string;
  /** Returns tx hash when on-chain. */
  action: () => Promise<string | void>;
  after?: () => void;
  /** Close the modal automatically after a successful action instead of
   *  leaving the success state open (daily check-in / faucet claims). */
  closeOnSuccess?: boolean;
  /** Faucet claims: show ONLY the claim row (e.g. +0.01 SOUL) —
   *  no from/to, fee or total rows cluttering the frame. */
  minimal?: boolean;
}

interface TxToast { id: number; title: string; state: 'pending' | 'success' | 'failed'; hash?: string; err?: string; local?: boolean }

export function useTxConfirm() {
  const app = useApp();
  const { t, address, deployed, errText, refreshOnchain, toast, go, setTxOwnerOverride } = app;
  const [req, setReq] = useState<TxRequest | null>(null);
  const [toasts, setToasts] = useState<TxToast[]>([]);
  const toastId = useRef(0);

  const confirm = (r: TxRequest) => {
    // Live transactions need the local wallet open. A guest must be
    // sent to create/recover a wallet instead of seeing a confirmation
    // form they cannot execute (liquidity, daily check-in, faucet...).
    if (deployed && !address) {
      toast(t('walletOpenSettings'), 'info');
      go('settings');
      return;
    }
    setReq(r);
  };
  const close = () => setReq(null);
  const dismiss = (id: number) => setToasts((ts) => ts.filter((x) => x.id !== id));
  const patch = (id: number, patchToast: Partial<TxToast>) =>
    setToasts((ts) => ts.map((x) => (x.id === id ? { ...x, ...patchToast } : x)));

  const execute = async () => {
    if (!req) return;
    const r = req;
    // MetaMask-style: the form closes immediately on approval and a
    // small floating toast spins while the tx runs, then shows ✓/✕.
    setReq(null);
    // The action belongs to the wallet that confirmed it: stamp any
    // addTx it makes with that wallet even if the user switches
    // wallets while the transaction is in flight.
    const owner = address;
    setTxOwnerOverride(owner);
    const id = ++toastId.current;
    setToasts((ts) => [...ts, { id, title: r.title, state: 'pending', local: r.local }]);
    try {
      const h = await r.action();
      if (typeof h === 'string' && h.startsWith('0x')) {
        patch(id, { hash: h });
        if (deployed) await waitForTx(h as `0x${string}`);
      }
      if (deployed) await refreshOnchain();
      r.after?.();
      patch(id, { state: 'success' });
      setTimeout(() => dismiss(id), 6000);
    } catch (e) {
      patch(id, { state: 'failed', err: errText(e) });
      setTimeout(() => dismiss(id), 10000);
    } finally {
      setTxOwnerOverride(null);
    }
  };

  const element = (<>
    {req ? (
    <div className="modal-back" onClick={close}>
      <div className="modal tx-modal" role="dialog" aria-modal="true" aria-label={req.title} onClick={(e) => e.stopPropagation()}>
        <div className="tx-scroll">
        <div className="tx-head">
          <div className="tx-crown" aria-hidden>♛</div>
          <h2>{req.title}</h2>
          <p className="xs muted">{req.local ? t('futuresLocalBadge') : `Robinhood Chain Testnet · ${deployed ? t('liveBadge') : t('demoBadge')}`}</p>
        </div>
        <div className="tx-group">
          {!req.minimal && (<>
          <div className="kv"><span className="k">{t('txFrom')}</span>
            <span className="v mono" dir="ltr" title={address ?? undefined}>{address ? shortAddr(address) : '—'}</span></div>
          {req.to && <div className="kv"><span className="k">{t('txTo')}</span><span className="v mono" dir="ltr" title={req.to}>{shortAddr(req.to)}</span></div>}
          </>)}
          {req.rows.map(([label, value]) => (
            <div className="kv" key={label}><span className="k">{label}</span>
              <span className="v num">{value}</span></div>
          ))}
        </div>
        {!req.minimal && (
        <div className="tx-fees">
          <div className="kv"><span className="k">{req.feeLabel ?? t('platformFeeSoul')}</span>
            <span className="v num" style={{ color: 'var(--gold)' }}>{req.feeText ?? req.platformFeeSoul ?? '0 SOUL'}</span></div>
          <div className="kv"><span className="k">{t('faucetEstFee')}</span>
            <span className="v num">{req.networkFee}</span></div>
          {req.total && (
            <div className="kv tx-total">
              <span className="k"><b>{t('txTotal')} ({t('exclNetworkFee')})</b></span>
              <span className="v num" style={{ color: 'var(--gold)' }}><b>{req.total}</b></span></div>
          )}
        </div>
        )}
        </div>
        <div className="tx-actions">
          <button className="btn ghost" onClick={close}>{t('reject')}</button>
          <button className="btn primary" onClick={() => void execute()}>{t('confirm')}</button>
        </div>
      </div>
    </div>
    ) : null}
    {toasts.length > 0 && (
      <div className="toasts" aria-live="polite">
        {toasts.map((x) => (
          <div key={x.id} className={`toast tx-toast ${x.state === 'success' ? 'ok' : x.state === 'failed' ? 'err' : ''}`}>
            <span className={`tx-ic ${x.state === 'success' ? 'ok' : x.state === 'failed' ? 'err' : ''}`}>
              {x.state === 'pending' ? <span className="tx-spinner" /> : x.state === 'success' ? '✓' : '✕'}
            </span>
            <span className="tx-body">
              <span className="tx-title">{x.title}</span>
              <span className="tx-sub" style={{ display: 'block' }}>
                {x.state === 'pending' ? (x.local ? t('futuresLocalBadge') : t('txPending')) : x.state === 'success' ? (x.local ? t('futuresLocalBadge') : deployed ? t('txSuccess') : t('demoBadge')) : (x.err ?? t('txFailed'))}
              </span>
              {x.hash && (
                <a target="_blank" rel="noopener noreferrer" href={explorerTxUrl(x.hash)}>{t('viewTx')} ↗</a>
              )}
            </span>
            {x.state !== 'pending' && (
              <button className="tx-x" aria-label={t('done')} onClick={() => dismiss(x.id)}>✕</button>
            )}
          </div>
        ))}
      </div>
    )}
  </>);
  return { confirm, element };
}
