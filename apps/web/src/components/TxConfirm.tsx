import { useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { shortAddr } from '../lib/format';
import { waitForTx } from '../lib/onchain';

/**
 * Wallet-style (MetaMask-like) transaction confirmation modal. Every
 * value-moving action goes through this before execution: type, from,
 * amounts, platform fee in SOUL (own line), Sepolia ETH network fee
 * (own line), total, Confirm/Reject. After confirming: pending →
 * success/failed with the Etherscan Sepolia link when a hash exists.
 */
export interface TxRequest {
  title: string;
  rows: [string, string][];
  platformFeeSoul?: string | null;
  networkFee: string;
  total?: string;
  to?: string;
  /** Returns tx hash when on-chain. */
  action: () => Promise<string | void>;
  after?: () => void;
  /** Close the modal automatically after a successful action instead of
   *  leaving the success state open (daily check-in / faucet claims). */
  closeOnSuccess?: boolean;
}

interface TxToast { id: number; title: string; state: 'pending' | 'success' | 'failed'; hash?: string; err?: string }

export function useTxConfirm() {
  const app = useApp();
  const { t, address, deployed, errText, refreshOnchain, toast, go } = app;
  const [req, setReq] = useState<TxRequest | null>(null);
  const [toasts, setToasts] = useState<TxToast[]>([]);
  const toastId = useRef(0);

  const confirm = (r: TxRequest) => {
    // Live transactions need the Google-created wallet. A guest must be
    // sent to sign-in instead of seeing a confirmation form they cannot
    // execute (liquidity, daily check-in, faucet, ...).
    if (deployed && !address) {
      toast(t('googleSignInSettings'), 'info');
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
    const id = ++toastId.current;
    setToasts((ts) => [...ts, { id, title: r.title, state: 'pending' }]);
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
    }
  };

  const element = (<>
    {req ? (
    <div className="modal-back" onClick={close}>
      <div className="modal tx-modal" role="dialog" aria-modal="true" aria-label={req.title} onClick={(e) => e.stopPropagation()}>
        <div className="tx-head">
          <div className="tx-crown" aria-hidden>♛</div>
          <h2>{req.title}</h2>
          <p className="xs muted">Sepolia Testnet · {deployed ? 'Ethereum Sepolia' : t('demoBadge')}</p>
        </div>
        <div className="tx-group">
          <div className="kv"><span className="k">{t('txFrom')}</span>
            <span className="v mono" dir="ltr" title={address ?? undefined}>{address ? shortAddr(address) : '—'}</span></div>
          {req.to && <div className="kv"><span className="k">{t('txTo')}</span><span className="v mono" dir="ltr" title={req.to}>{shortAddr(req.to)}</span></div>}
          {req.rows.map(([label, value]) => (
            <div className="kv" key={label}><span className="k">{label}</span>
              <span className="v num">{value}</span></div>
          ))}
        </div>
        <div className="tx-fees">
          <div className="kv"><span className="k">{t('platformFeeSoul')}</span>
            <span className="v num" style={{ color: 'var(--gold)' }}>{req.platformFeeSoul ?? '0 SOUL'}</span></div>
          <div className="kv"><span className="k">{t('faucetEstFee')}</span>
            <span className="v num">{req.networkFee}</span></div>
          {req.total && (
            <div className="kv tx-total">
              <span className="k"><b>{t('txTotal')} ({t('exclNetworkFee')})</b></span>
              <span className="v num" style={{ color: 'var(--gold)' }}><b>{req.total}</b></span></div>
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
                {x.state === 'pending' ? t('txPending') : x.state === 'success' ? (deployed ? t('txSuccess') : t('demoBadge')) : (x.err ?? t('txFailed'))}
              </span>
              {x.hash && (
                <a target="_blank" rel="noopener noreferrer" href={`https://sepolia.etherscan.io/tx/${x.hash}`}>{t('viewTx')} ↗</a>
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
