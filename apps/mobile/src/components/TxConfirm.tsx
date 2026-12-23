import React, { useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { ErrorText, GhostButton, GoldButton, Row, Sub, Title, localizeError, s } from './ui';
import { colors } from '../theme';
import { shortAddr } from '../utils/format';
import { waitTx } from '../chain/client';

/**
 * Wallet-style (MetaMask-like) transaction confirmation sheet. Every
 * value-moving action goes through this before execution: type, from/to,
 * amounts, platform fee in SOUL (own line), Sepolia ETH network fee (own
 * line), total, Confirm/Reject. After confirming it shows pending →
 * success/failed and the Etherscan Sepolia link when a hash exists.
 */
export interface TxRequest {
  title: string;
  rows: [string, string][];
  /** Platform fee line, already formatted (e.g. "0.25 SOUL"); null = none. */
  platformFeeSoul?: string | null;
  /** Network fee line, already formatted (Sepolia ETH). */
  networkFee: string;
  total?: string;
  to?: string;
  action: () => Promise<string | void>;
  after?: () => void;
  /** Close the sheet automatically after a successful action instead of
   *  leaving the success state open (daily check-in / faucet claims). */
  closeOnSuccess?: boolean;
}

type Status = 'confirm' | 'pending' | 'success' | 'failed';

export function useTxConfirm() {
  const app = useApp();
  const { t } = app;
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
        if (!app.demoMode && (await waitTx(h as `0x${string}`)) !== 'success') {
          throw new Error('TX_REVERTED');
        }
      }
      // Wallet balances/pools refresh immediately after every successful
      // tx, before the sheet closes or success is shown. (runTx already
      // refreshes; this also covers direct actions like approvals/badges.)
      await app.refresh();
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
      setErr(localizeError(t, e instanceof Error ? e.message : String(e)));
    }
  };

  const row = (label: string, value: string, gold?: boolean) => (
    <Row key={label}>
      <Text style={s.label}>{label}</Text>
      <Text style={[s.value, gold ? { color: colors.gold } : null]}>{value}</Text>
    </Row>
  );

  const element = (
    <Modal visible={!!req} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={s.overlay} onPress={close}>
        <Pressable style={[s.sheet, { maxHeight: '92%' }]} onPress={() => undefined}>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: 4 }}>
            <Text style={{ color: colors.gold, fontSize: 26 }}>♛</Text>
            <Title>{req?.title ?? ''}</Title>
            <Sub>Sepolia Testnet · {app.demoMode ? t.simulated : 'Ethereum Sepolia'}</Sub>
          </View>
          <View style={{ backgroundColor: colors.surface, borderRadius: 20, padding: 16, gap: 10 }}>
            {row(t.txFrom, app.address ?? '—')}
            {req?.to ? row(t.txTo ?? 'To', req.to) : null}
            {req?.rows.map(([label, value]) => row(label, value))}
          </View>
          <View style={{ gap: 8 }}>
            {req && row(t.platformFeeSoul, req.platformFeeSoul ?? '0 SOUL', true)}
            {req && row(t.faucetEstFee, req.networkFee)}
            {req?.total && (
              <View style={{ borderTopWidth: 1, borderTopColor: colors.borderSoft, paddingTop: 8 }}>
                {row(`${t.txTotal} (${t.exclNetworkFee ?? 'excl. network fee'})`, req.total, true)}
              </View>
            )}
          </View>
          {status === 'pending' && (
            <View style={{ alignItems: 'center', gap: 8 }}>
              <ActivityIndicator color={colors.gold} />
              <Sub>{t.txPending}</Sub>
            </View>
          )}
          {status === 'success' && <Text style={{ color: colors.success, fontWeight: '900', textAlign: 'center' }}>✓ {app.demoMode ? t.simulated : t.txSuccess}</Text>}
          {status === 'failed' && <Text style={{ color: colors.danger, fontWeight: '900', textAlign: 'center' }}>✕ {t.txFailed}</Text>}
          <ErrorText text={err} />
          {hash && (
            <GhostButton label={t.viewOnEtherscan}
              onPress={() => void Linking.openURL(`https://sepolia.etherscan.io/tx/${hash}`)} />
          )}
          </ScrollView>
          {status === 'confirm' && (
            <>
              <GoldButton label={t.confirm} onPress={() => void execute()} />
              <GhostButton label={t.reject} onPress={close} />
            </>
          )}
          {(status === 'success' || status === 'failed') && (
            <GoldButton label={t.done} onPress={close} />
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
  return { confirm, element };
}
