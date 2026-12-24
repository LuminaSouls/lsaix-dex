import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { isAddress, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Card, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, Row, Screen, Sub, TestnetBadge, Title, s, localizeError } from '../components/ui';
import { colors } from '../theme';
import { fmt, fmtCountdown, fmtDate, parseAmount, shortAddr } from '../utils/format';
import { fetchCreatedTokens, fetchPresales, fetchCreationFee, fetchLaunchStats, presaleTokensRequired, buildMetadataURI, type CreatedTokenRecord, type PresaleView } from '../chain/launch';
import { launchpadDeployed } from '../config/contracts';
import { safeHttpsUrl } from '../utils/security';

interface PView {
  id: number; symbol: string; name: string; logoUrl: string; description: string; mine: boolean;
  tokensPerEth: bigint; listingTokensPerEth: bigint; softCap: bigint; hardCap: bigint;
  minContribution: bigint; maxContribution: bigint; startTime: number; endTime: number;
  liquidityBps: number; lockDays: number; raised: bigint; participants: number;
  myContribution: bigint; state: number; tokenAddress?: Address;
}
type Mode = 'browse' | 'detail' | 'createToken' | 'createPresale' | 'mine';
export default function Launch() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const netFee = t.gasPaidInEth;
  const [mode, setMode] = useState<Mode>('browse');
  const [selected, setSelected] = useState<PView | null>(null);
  const [chainList, setChainList] = useState<PresaleView[]>([]);
  const [createdTokens, setCreatedTokens] = useState<CreatedTokenRecord[] | null>(null);
  const [latestCreated, setLatestCreated] = useState<CreatedTokenRecord | null>(null);
  const [creationFee, setCreationFee] = useState<bigint>(0n);
  const [projectFeeBps, setProjectFeeBps] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [contrib, setContrib] = useState('');
  // create token form
  const [tkName, setTkName] = useState(''); const [tkSymbol, setTkSymbol] = useState('');
  const [tkSupply, setTkSupply] = useState('1000000'); const [tkLogo, setTkLogo] = useState(''); const [tkDesc, setTkDesc] = useState('');
  // create presale form
  const [psSymbol, setPsSymbol] = useState(''); const [psAddr, setPsAddr] = useState('');
  const [psRate, setPsRate] = useState('100000'); const [psListRate, setPsListRate] = useState('80000');
  const [psSoft, setPsSoft] = useState('5'); const [psHard, setPsHard] = useState('20');
  const [psMin, setPsMin] = useState('0.01'); const [psMax, setPsMax] = useState('2');
  const [psStartH, setPsStartH] = useState('0'); const [psDays, setPsDays] = useState('7');
  const [psLiq, setPsLiq] = useState('70'); const [psLock, setPsLock] = useState('180');
  const locked = app.chainId === 1;
  const onChain = launchpadDeployed;

  const load = useCallback(async () => {
    if (!onChain) return;
    setLoading(true);
    try {
      const [list, fee, stats, created] = await Promise.all([
        fetchPresales(app.address), fetchCreationFee(),
        fetchLaunchStats().catch(() => null),
        fetchCreatedTokens(app.address).catch(() => [] as CreatedTokenRecord[]),
      ]);
      setChainList(list); setCreationFee(fee); setCreatedTokens(created);
      if (stats) setProjectFeeBps(stats.projectFeeBps);
    } catch (e) { setErr(localizeError(t, e instanceof Error ? e.message : String(e))); }
    finally { setLoading(false); }
  }, [onChain, app.address]);
  useEffect(() => { setLatestCreated(null); void load(); }, [load, app.activity.length]);

  const list: PView[] = chainList.map((p) => ({
    ...p, mine: !!app.address && p.creator.toLowerCase() === app.address.toLowerCase(), tokenAddress: p.token,
  }));
  const sel = selected ? list.find((x) => x.id === selected.id) ?? selected : null;
  const stateLabel = [t.stateUpcoming, t.stateActive, t.stateSuccess, t.stateFailed, t.stateFinalized, t.stateCancelled];
  const stateColor = [colors.muted, colors.success, colors.gold, colors.danger, colors.violet, colors.danger];
  // Every منصة الإطلاق transaction goes through the wallet-style confirm sheet.
  const run = (title: string, rows: [string, string][], fn: () => Promise<void>, after?: () => void) => {
    tx.confirm({ title, rows, platformFeeSoul: null, networkFee: netFee,
      action: async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } },
      after: () => { after?.(); void load(); } });
  };
  const progressBar = (p: PView) => {
    const pct = p.hardCap > 0n ? Math.min(100, Number(p.raised * 10000n / p.hardCap) / 100) : 0;
    const softPct = p.hardCap > 0n ? Math.min(100, Number(p.softCap * 10000n / p.hardCap) / 100) : 0;
    return (
      <View style={{ height: 12, borderRadius: 999, backgroundColor: colors.bg2, borderColor: colors.border, borderWidth: 1, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: '100%', backgroundColor: colors.gold }} />
        <View style={{ position: 'absolute', left: `${softPct}%`, top: 0, bottom: 0, width: 2, backgroundColor: colors.success }} />
      </View>
    );
  };
  const presaleCard = (p: PView) => (
    <Pressable key={p.id} onPress={() => { setSelected(p); setMode('detail'); }}>
      <Card>
        <Row>
          {safeHttpsUrl(p.logoUrl) ? <Image source={{ uri: safeHttpsUrl(p.logoUrl) }} style={{ width: 40, height: 40, borderRadius: 20 }} />
            : <Text style={{ fontSize: 30 }}>🚀</Text>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.value} numberOfLines={1}>{p.name} ({p.symbol})</Text>
            <Text style={s.label}>{p.description}</Text>
          </View>
          <View style={{ backgroundColor: colors.bg2, borderColor: stateColor[p.state], borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
            <Text style={{ color: stateColor[p.state], fontWeight: '800', fontSize: 12 }}>{stateLabel[p.state]}</Text>
          </View>
        </Row>
        {progressBar(p)}
        <Row><Text style={s.label}>{t.raised}: {fmt(p.raised, 18, 3)} ETH</Text>
          <Text style={s.label}>Soft {fmt(p.softCap, 18, 2)} · Hard {fmt(p.hardCap, 18, 2)} ETH</Text></Row>
        <Row><Text style={s.label}>👥 {p.participants} {t.participants}</Text>
          <Text style={s.label}>{p.state === 0 ? `${t.startsIn} ${fmtCountdown(p.startTime - Date.now())}`
            : p.state === 1 ? `${t.endsIn} ${fmtCountdown(p.endTime - Date.now())}` : fmtDate(p.endTime)}</Text></Row>
        {p.myContribution > 0n && <Text style={{ color: colors.gold, fontWeight: '700' }}>{t.yourContribution}: {fmt(p.myContribution, 18, 4)} ETH</Text>}
      </Card>
    </Pressable>
  );

  const psRequired = useMemo(() => {
    try {
      return presaleTokensRequired(parseAmount(psHard, 18), parseAmount(psRate, 18), parseAmount(psListRate, 18),
        Math.round((parseFloat(psLiq) || 0) * 100));
    } catch { return 0n; }
  }, [psHard, psRate, psListRate, psLiq]);
  const rateNum = parseFloat(psRate) || 0;
  const myTokens = (createdTokens ?? []).map((x) => ({
    symbol: x.symbol, name: x.name, logoUrl: '', description: '', mine: true, token: x.token,
  }));
  const copyText = (v: string) => void Clipboard.setStringAsync(v).then(() => Alert.alert(t.copied));
  const useCreatedForPresale = (x: CreatedTokenRecord) => {
    setPsSymbol(x.symbol); setPsAddr(x.token); setMode('createPresale');
  };
  const createdTokenCard = (x: CreatedTokenRecord, latest = false) => (
    <Card key={x.token}>
      <Text style={s.value}>{latest ? `${t.createdTokenContract}: ` : ''}{x.name} ({x.symbol})</Text>
      <Text style={[s.label, { writingDirection: 'ltr' }]} selectable>{x.token}</Text>
      <Text style={s.label}>{t.totalSupply}: {fmt(x.totalSupply, 18, 0)} {x.symbol}</Text>
      <Row>
        <GhostButton label={t.copyName} onPress={() => copyText(x.name)} />
        <GhostButton label={t.copyContract} onPress={() => copyText(x.token)} />
      </Row>
      <GhostButton label={t.useForPresale} onPress={() => useCreatedForPresale(x)} />
    </Card>
  );

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>🚀 {t.launch}</Title>
        <TestnetBadge compact />
        <MainnetBanner /><ErrorText text={err} />
        <Row>
          <GhostButton label={t.browsePresales} onPress={() => setMode('browse')} />
          <GhostButton label={t.createToken} onPress={() => setMode('createToken')} />
        </Row>
        <Row>
          <GhostButton label={t.createPresale} onPress={() => setMode('createPresale')} />
          <GhostButton label={`${t.myLaunches} / ${t.myContributions}`} onPress={() => setMode('mine')} />
        </Row>
        {loading && <ActivityIndicator color={colors.gold} />}

        {mode === 'browse' && <>
          {list.length === 0 && !loading && <Card><Sub>{t.noPresales}</Sub></Card>}
          {list.map(presaleCard)}
        </>}

        {mode === 'mine' && <>
          <Title>{t.myLaunches}</Title>
          {myTokens.length === 0 && list.filter((p) => p.mine).length === 0 && <Card><Sub>{t.noLaunches}</Sub></Card>}
          {(createdTokens ?? []).map((x) => createdTokenCard(x))}
          {list.filter((p) => p.mine).map(presaleCard)}
          <Title>{t.myContributions}</Title>
          {list.filter((p) => p.myContribution > 0n).length === 0 && <Card><Sub>{t.noContributions}</Sub></Card>}
          {list.filter((p) => p.myContribution > 0n).map(presaleCard)}
        </>}

        {mode === 'detail' && sel && <>
          <GhostButton label={t.back} onPress={() => setMode('browse')} />
          {presaleCard(sel)}
          <Card>
            <Title>{t.presaleDetail}</Title>
            <Row><Text style={s.label}>{t.tokensPerEth}</Text><Text style={s.value}>{fmt(sel.tokensPerEth, 18, 0)} {sel.symbol}</Text></Row>
            <Row><Text style={s.label}>{t.listingTokensPerEth}</Text><Text style={s.value}>{fmt(sel.listingTokensPerEth, 18, 0)} {sel.symbol}</Text></Row>
            <Row><Text style={s.label}>{t.minContribution} / {t.maxContribution}</Text>
              <Text style={s.value}>{fmt(sel.minContribution, 18, 4)} / {fmt(sel.maxContribution, 18, 4)} ETH</Text></Row>
            <Row><Text style={s.label}>{t.liquidityPct} · {t.lockInfo}</Text>
              <Text style={s.value}>{(sel.liquidityBps / 100).toFixed(0)}% · {sel.lockDays} {t.tierDays}</Text></Row>
            <Row><Text style={s.label}>{t.projectFee}</Text>
              <Text style={s.value}>{projectFeeBps === null ? '—' : `${(projectFeeBps / 100).toFixed(2)}%`}</Text></Row>
            <Row><Text style={s.label}>{t.yourContribution}</Text><Text style={s.value}>{fmt(sel.myContribution, 18, 4)} ETH</Text></Row>
            {sel.state === 4 && <Sub>✓ {t.listedInDex}</Sub>}
          </Card>
          {sel.state === 1 && <Card>
            <Text style={s.label}>{t.contributeAmount} · {t.balance}: {fmt(app.balances.ETH ?? 0n, 18, 4)} ETH</Text>
            <Field value={contrib} onChangeText={setContrib} placeholder="0.1" keyboardType="decimal-pad" />
            <Sub>{t.estTokens}: {fmt(parseAmount(contrib, 18) * sel.tokensPerEth / 10n ** 18n, 18, 2)} {sel.symbol}</Sub>
            <GoldButton busy={busy} disabled={locked || parseAmount(contrib, 18) === 0n} label={t.contribute}
              onPress={() => run(`${t.contribute}: ${sel.symbol}`, [[t.contributeAmount, `${contrib || '0'} ETH`], [t.estTokens, `${fmt(parseAmount(contrib, 18) * sel.tokensPerEth / 10n ** 18n, 18, 2)} ${sel.symbol}`]], () => app.doContribute(sel.id, parseAmount(contrib, 18)), () => setContrib(''))} />
          </Card>}
          {sel.state === 4 && sel.myContribution > 0n && (
            <GoldButton busy={busy} disabled={locked} label={`${t.claimTokens} (${fmt(sel.myContribution * sel.tokensPerEth / 10n ** 18n, 18, 2)} ${sel.symbol})`}
              onPress={() => run(`${t.claimTokens}: ${sel.symbol}`, [[t.claimTokens, `${fmt(sel.myContribution * sel.tokensPerEth / 10n ** 18n, 18, 2)} ${sel.symbol}`]], () => app.doClaimPresale(sel.id))} />
          )}
          {(sel.state === 3 || sel.state === 5) && sel.myContribution > 0n && (
            <GoldButton busy={busy} disabled={locked} label={`${t.refund} (${fmt(sel.myContribution, 18, 4)} ETH)`}
              onPress={() => run(t.refund, [[t.refund, `${fmt(sel.myContribution, 18, 4)} ETH`]], () => app.doRefundPresale(sel.id))} />
          )}
          {sel.state === 2 && (
            <GoldButton busy={busy} disabled={locked} label={t.finalize} onPress={() => run(`${t.finalize}: ${sel.symbol}`, [[t.raised, `${fmt(sel.raised, 18, 4)} ETH`]], () => app.doFinalizePresale(sel.id))} />
          )}
          {sel.mine && sel.state !== 4 && sel.state !== 5 && (
            <GoldButton danger busy={busy} disabled={locked} label={t.cancelPresale} onPress={() => run(`${t.cancelPresale}: ${sel.symbol}`, [[t.raised, `${fmt(sel.raised, 18, 4)} ETH`]], () => app.doCancelPresale(sel.id))} />
          )}
        </>}

        {mode === 'createToken' && <Card>
          <Title>{t.createToken}</Title>
          <Sub>{t.creationFee}: {fmt(creationFee, 18, 4)} ETH</Sub>
          <Field value={tkName} onChangeText={setTkName} placeholder={t.tokenName} maxLength={64} />
          <Field value={tkSymbol} onChangeText={(v) => setTkSymbol(v.toUpperCase())} placeholder={t.tokenSymbol} autoCapitalize="characters" maxLength={12} />
          <Field value={tkSupply} onChangeText={setTkSupply} placeholder={t.totalSupply} keyboardType="number-pad" />
          <Field value={tkLogo} onChangeText={setTkLogo} placeholder={t.logoUrl} autoCapitalize="none" autoCorrect={false} maxLength={512} />
          <Field value={tkDesc} onChangeText={setTkDesc} placeholder={t.description} multiline maxLength={280} />
          <GoldButton busy={busy} disabled={locked || !tkName.trim() || !tkSymbol.trim() || parseAmount(tkSupply, 18) === 0n}
            label={t.deployToken}
            onPress={() => run(`${t.createToken}: ${tkSymbol.trim()}`,
              [[t.tokenName, tkName.trim()], [t.totalSupply, `${tkSupply} ${tkSymbol.trim()}`],
               [t.creationFee, `${fmt(creationFee, 18, 4)} ETH`]],
              async () => {
                const created = await app.doCreateToken(tkName.trim(), tkSymbol.trim(), parseAmount(tkSupply, 18), tkLogo.trim(), tkDesc.trim());
                setLatestCreated(created);
                setCreatedTokens((prev) => [created, ...(prev ?? []).filter((x) => x.token.toLowerCase() !== created.token.toLowerCase())]);
              })} />
          {latestCreated && createdTokenCard(latestCreated, true)}
        </Card>}
        {mode === 'createToken' && <>
          <Title>{t.creationHistory}</Title>
          {createdTokens === null ? <ActivityIndicator color={colors.gold} />
            : createdTokens.length === 0 ? <Card><Sub>{t.noCreatedTokens}</Sub></Card>
              : createdTokens.map((x) => createdTokenCard(x))}
        </>}

        {mode === 'createPresale' && <Card>
          <Title>{t.createPresale}</Title>
          <Text style={s.label}>{t.selectMyToken}</Text>
          <Row>
            {myTokens.map((x) => (
              <GhostButton key={x.token} label={psAddr === x.token ? `✓ ${x.symbol}` : x.symbol}
                onPress={() => { setPsSymbol(x.symbol); setPsAddr(x.token); }} />
            ))}
          </Row>
          <Field value={psSymbol} onChangeText={(v) => setPsSymbol(v.toUpperCase())} placeholder={t.tokenSymbol} autoCapitalize="characters" maxLength={12} />
          <Field value={psAddr} onChangeText={setPsAddr} placeholder="0x… token address" autoCapitalize="none" />
          <Text style={s.label}>{t.balance}: {fmt(app.balances[psSymbol] ?? 0n, 18, 2)} {psSymbol}</Text>
          <Field value={psRate} onChangeText={setPsRate} placeholder={t.tokensPerEth} keyboardType="decimal-pad" />
          <Field value={psListRate} onChangeText={setPsListRate} placeholder={t.listingTokensPerEth} keyboardType="decimal-pad" />
          {rateNum > 0 && <Sub>{t.impliedPrice}: {(1 / rateNum).toExponential(3)} ETH ≈ {(3000 / rateNum).toFixed(4)} tUSDC</Sub>}
          <Row>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.label}>{t.softCap}</Text><Field value={psSoft} onChangeText={setPsSoft} keyboardType="decimal-pad" /></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.label}>{t.hardCap}</Text><Field value={psHard} onChangeText={setPsHard} keyboardType="decimal-pad" /></View>
          </Row>
          <Row>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.label}>{t.minContribution}</Text><Field value={psMin} onChangeText={setPsMin} keyboardType="decimal-pad" /></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.label}>{t.maxContribution}</Text><Field value={psMax} onChangeText={setPsMax} keyboardType="decimal-pad" /></View>
          </Row>
          <Row>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.label}>{t.startsInHours}</Text><Field value={psStartH} onChangeText={setPsStartH} keyboardType="number-pad" /></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.label}>{t.durationDays}</Text><Field value={psDays} onChangeText={setPsDays} keyboardType="number-pad" /></View>
          </Row>
          <Row>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.label}>{t.liquidityPct}</Text><Field value={psLiq} onChangeText={setPsLiq} keyboardType="number-pad" /></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.label}>{t.lpLockDays}</Text><Field value={psLock} onChangeText={setPsLock} keyboardType="number-pad" /></View>
          </Row>
          <Card>
            <Title>{t.summary}</Title>
            <Row><Text style={s.label}>{t.tokensRequired}</Text><Text style={s.value}>{fmt(psRequired, 18, 2)} {psSymbol}</Text></Row>
            <Sub>{t.approveTokens}</Sub>
          </Card>
          <GoldButton busy={busy} disabled={locked || !psSymbol || !isAddress(psAddr.trim())}
            label={t.createPresale}
            onPress={() => {
              const start = Date.now() + (parseFloat(psStartH) || 0) * 3600000;
              run(`${t.createPresale}: ${psSymbol}`,
                [[t.tokensRequired, `${fmt(psRequired, 18, 2)} ${psSymbol}`],
                 [t.softCap, `${psSoft} ETH`], [t.hardCap, `${psHard} ETH`]],
                () => app.doCreatePresale({
                symbol: psSymbol, tokenAddress: isAddress(psAddr.trim()) ? psAddr.trim() as Address : undefined,
                tokensPerEth: parseAmount(psRate, 18), listingTokensPerEth: parseAmount(psListRate, 18),
                softCap: parseAmount(psSoft, 18), hardCap: parseAmount(psHard, 18),
                minContribution: parseAmount(psMin, 18), maxContribution: parseAmount(psMax, 18),
                startTime: start, endTime: start + (parseFloat(psDays) || 7) * 86400000,
                liquidityBps: Math.round((parseFloat(psLiq) || 0) * 100), lockDays: parseInt(psLock, 10) || 0,
                metadataURI: buildMetadataURI({ symbol: psSymbol }), tokensRequired: psRequired,
              }), () => setMode('browse'));
            }} />
        </Card>}
        <GhostButton label={t.refresh} onPress={() => { void app.refresh(); void load(); }} />
        <Sub>{shortAddr(app.address)}</Sub>
      </ScrollView>
      {tx.element}
    </Screen>
  );
}
