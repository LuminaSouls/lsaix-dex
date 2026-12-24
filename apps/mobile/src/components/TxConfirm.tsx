import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../state/AppContext';
import { ConfirmPair, Sub, Title, localizeError, s } from './ui';
import { colors } from '../theme';
import { waitTx } from '../chain/client';
import { shortAddr } from '../utils/format';
import { ROBINHOOD_EXPLORER_URL } from '../config/chains';

/**
 * Wallet-style (MetaMask-like) transaction confirmation sheet. Every
 * value-moving action goes through this before execution: type, from/to,
 * amounts, platform fee in SOUL (own line), ETH network fee (own
 * line), total, Confirm/Reject. After confirming it shows pending →
 * success/failed and the Robinhood Chain explorer link when a hash exists.
 */
export interface TxRequest {
  title: string;
  rows: [string, string][];
  /** Platform fee line, already formatted (e.g. "0.25 SOUL"); null = none. */
  platformFeeSoul?: string | null;
  /** Network fee line, already formatted (ETH). */
  networkFee: string;
  total?: string;
  to?: string;
  action: () => Promise<string | void>;
  after?: () => void;
  /** Close the sheet automatically after a successful action instead of
   *  leaving the success state open (daily check-in / faucet claims). */
  closeOnSuccess?: boolean;
}

interface TxToast { id: number; title: string; state: 'pending' | 'success' | 'failed'; hash?: string; err?: string }

export function useTxConfirm() {
  const app = useApp();
  const { t } = app;
  const insets = useSafeAreaInsets();
  const [req, setReq] = useState<TxRequest | null>(null);
  const [toasts, setToasts] = useState<TxToast[]>([]);
  const toastId = useRef(0);

  const confirm = (r: TxRequest) => {
    if (!app.unlocked || !app.address) {
      Alert.alert(t.createWallet, t.walletRequired);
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
    // MetaMask-style: the sheet closes immediately on approval and a
    // small floating toast spins while the tx runs, then shows ✓/✕.
    setReq(null);
    const id = ++toastId.current;
    setToasts((ts) => [...ts, { id, title: r.title, state: 'pending' }]);
    try {
      const h = await r.action();
      if (typeof h === 'string' && h.startsWith('0x')) {
        patch(id, { hash: h });
        if ((await waitTx(h as `0x${string}`)) !== 'success') {
          throw new Error('TX_REVERTED');
        }
      }
      await app.refresh();
      r.after?.();
      patch(id, { state: 'success' });
      setTimeout(() => dismiss(id), 6000);
    } catch (e) {
      patch(id, { state: 'failed', err: localizeError(t, e instanceof Error ? e.message : String(e)) });
      setTimeout(() => dismiss(id), 10000);
    }
  };

  const row = (label: string, value: string, gold?: boolean, last?: boolean) => (
    <View key={label} style={{
      flexDirection: app.rtl ? 'row-reverse' : 'row', alignItems: 'baseline',
      justifyContent: 'space-between', gap: 14, paddingVertical: 8,
      borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.borderSoft,
    }}>
      <Text style={[s.label, { flex: 1 }]}>{label}</Text>
      <Text style={[s.value, { flexShrink: 1, maxWidth: '62%', textAlign: app.rtl ? 'left' : 'right' },
        gold ? { color: colors.gold } : null]}>{value}</Text>
    </View>
  );

  const element = (<>
    <Modal visible={!!req} transparent animationType="slide" onRequestClose={close}>
      {/* Raised clear of the Android system navigation bar: the sheet
          floats above the bottom safe-area inset + 28px, so tapping
          Confirm can never hit the square/home system buttons. */}
      <Pressable style={[s.overlay, {
        paddingHorizontal: 12,
        paddingTop: insets.top + 12,
        paddingBottom: insets.bottom + 28,
      }]} onPress={close}>
        <Pressable style={[s.sheet, {
          maxHeight: '88%', borderBottomLeftRadius: 28, borderBottomRightRadius: 28,
        }]} onPress={() => undefined}>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: 4 }}>
            <Text style={{ color: colors.gold, fontSize: 26 }}>♛</Text>
            <Title>{req?.title ?? ''}</Title>
            <Sub>Robinhood Chain Testnet</Sub>
          </View>
          <View style={{ backgroundColor: colors.surface, borderRadius: 16, paddingVertical: 4, paddingHorizontal: 14 }}>
            {row(t.txFrom, shortAddr(app.address))}
            {req?.to ? row(t.txTo ?? 'To', shortAddr(req.to)) : null}
            {req?.rows.map(([label, value], i) => row(label, value, false, i === req.rows.length - 1))}
          </View>
          <View style={{ paddingHorizontal: 2 }}>
            {req && row(t.platformFeeSoul, req.platformFeeSoul ?? '0 SOUL', true)}
            {req && row(t.faucetEstFee, req.networkFee)}
            {req?.total && (
              <View style={{ borderTopWidth: 1, borderTopColor: colors.borderSoft, paddingTop: 8 }}>
                {row(`${t.txTotal} (${t.exclNetworkFee ?? 'excl. network fee'})`, req.total, true)}
              </View>
            )}
          </View>
          </ScrollView>
          <ConfirmPair rejectLabel={t.reject} onReject={close}
            confirmLabel={t.confirm} onConfirm={() => void execute()} />
        </Pressable>
      </Pressable>
    </Modal>
    {toasts.length > 0 && (
      <View pointerEvents="box-none" style={{ position: 'absolute', bottom: 92, start: 16, end: 16, gap: 8, zIndex: 999, elevation: 12 }}>
        {toasts.map((x) => (
          <Pressable key={x.id}
            onPress={() => { if (x.hash) void Linking.openURL(`${ROBINHOOD_EXPLORER_URL}/tx/${x.hash}`); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface2, borderWidth: 1,
              borderColor: x.state === 'success' ? colors.success : x.state === 'failed' ? colors.danger : colors.borderSoft,
              borderRadius: 16, paddingVertical: 12, paddingHorizontal: 16 }}>
            {x.state === 'pending'
              ? <ActivityIndicator color={colors.gold} />
              : <Text style={{ fontSize: 20, fontWeight: '900', color: x.state === 'success' ? colors.success : colors.danger }}>
                  {x.state === 'success' ? '✓' : '✕'}</Text>}
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '800' }}>{x.title}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {x.state === 'pending' ? t.txPending : x.state === 'success' ? t.txSuccess : (x.err ?? t.txFailed)}
                {x.hash ? ` · ${t.viewOnExplorerLink}` : ''}
              </Text>
            </View>
            {x.state !== 'pending' && (
              <Pressable onPress={() => dismiss(x.id)} hitSlop={10}>
                <Text style={{ color: colors.muted, fontSize: 16 }}>✕</Text>
              </Pressable>
            )}
          </Pressable>
        ))}
      </View>
    )}
  </>);
  return { confirm, element };
}
