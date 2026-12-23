import { useState } from 'react';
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

type Status = 'confirm' | 'pending' | 'success' | 'failed';

export function useTxConfirm() {
  const app = useApp();
  const { t, address, deployed, errText, refreshOnchain } = app;
  const [req, setReq] = useState<TxRequest | null>(null);
  const [status, setStatus] = useState<Status>('confirm');
  const [err, setErr] = useState<string | null>(null);
  const [hash, setHash] = useState<string | null>(null);

  const confirm = (r: TxRequest) => { setReq(r); setStatus('confirm'); setErr(null); setHash(null); };
  const close = () => { if (status !== 'pending') setReq(null); };
  const execute = async () => {
    if (!req) return;
    setStatus('pending'); setErr(null);
    try {
      const h = await req.action();
      if (typeof h === 'string' && h.startsWith('0x')) {
        setHash(h);
        // Balances must reflect the tx the moment success is shown:
        // wait for the receipt, then refresh wallet balances/points
        // before closing (faucet/check-in) or showing success.
        if (deployed) await waitForTx(h as `0x${string}`);
      }
      if (deployed) await refreshOnchain();
      req.after?.();
      if (req.closeOnSuccess) {
        setReq(null);
        setStatus('confirm');
        setHash(null);
        return;
      }
      setStatus('success');
    } catch (e) {
      setStatus('failed');
      setErr(errText(e));
    }
  };

  const element = req ? (
    <div className="modal-back" onClick={close}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={req.title} onClick={(e) => e.stopPropagation()}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ color: 'var(--gold)', fontSize: 26 }}>♛</div>
          <h2 style={{ margin: '4px 0' }}>{req.title}</h2>
          <p className="xs muted">Sepolia Testnet · {deployed ? 'Ethereum Sepolia' : t('demoBadge')}</p>
        </div>
        <div className="swap-box">
          <div className="kv"><span className="k">{t('txFrom')}</span>
            <span className="v mono" dir="ltr" title={address ?? undefined}>{address ? shortAddr(address) : '—'}</span></div>
          {req.to && <div className="kv"><span className="k">{t('txTo')}</span><span className="v mono" dir="ltr" title={req.to}>{shortAddr(req.to)}</span></div>}
          {req.rows.map(([label, value]) => (
            <div className="kv" key={label}><span className="k">{label}</span>
              <span className="v num">{value}</span></div>
          ))}
        </div>
        <div style={{ height: 10 }} />
        <div className="kv"><span className="k">{t('platformFeeSoul')}</span>
          <span className="v num" style={{ color: 'var(--gold)' }}>{req.platformFeeSoul ?? '0 SOUL'}</span></div>
        <div className="kv"><span className="k">{t('faucetEstFee')}</span>
          <span className="v num">{req.networkFee}</span></div>
        {req.total && (
          <div className="kv" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <span className="k"><b>{t('txTotal')} ({t('exclNetworkFee')})</b></span>
            <span className="v num" style={{ color: 'var(--gold)' }}><b>{req.total}</b></span></div>
        )}
        {status === 'pending' && <p className="small" style={{ textAlign: 'center' }}>⏳ {t('txPending')}</p>}
        {status === 'success' && (
          <p className="small" style={{ textAlign: 'center', color: 'var(--success)', fontWeight: 800 }}>
            ✓ {deployed ? t('txSuccess') : t('demoBadge')}</p>
        )}
        {status === 'failed' && (
          <p className="small danger" style={{ textAlign: 'center', fontWeight: 800 }}>✕ {t('txFailed')}</p>
        )}
        {err && <div className="notice danger">{err}</div>}
        {hash && (
          <a className="btn ghost block" target="_blank" rel="noopener noreferrer"
            href={`https://sepolia.etherscan.io/tx/${hash}`}>{t('viewTx')} ↗</a>
        )}
        <div style={{ height: 12 }} />
        {status === 'confirm' && (<>
          <button className="btn primary big block" onClick={() => void execute()}>{t('confirm')}</button>
          <div style={{ height: 8 }} />
          <button className="btn ghost block" onClick={close}>{t('reject')}</button>
        </>)}
        {(status === 'success' || status === 'failed') && (
          <button className="btn primary big block" onClick={close}>{t('done')}</button>
        )}
      </div>
    </div>
  ) : null;
  return { confirm, element };
}
