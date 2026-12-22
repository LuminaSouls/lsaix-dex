import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import Svg, { Polyline, Polygon } from 'react-native-svg';
import { colors } from '../theme';
import { useApp } from '../state/AppContext';
import { Card, Row, Sub, s } from './ui';

/** Deterministic simulated history ending at the current price (demo, labeled). */
export function simulatedSeries(seedKey: string, currentPrice: number, points = 48): number[] {
  if (!currentPrice || !isFinite(currentPrice)) return [];
  let seed = 0;
  for (const ch of seedKey) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const out: number[] = [];
  let p = currentPrice * (0.82 + rand() * 0.2);
  for (let i = 0; i < points - 1; i++) {
    p *= 1 + (rand() - 0.47) * 0.045;
    out.push(p);
  }
  out.push(currentPrice);
  return out;
}

export function PriceChart({ title, series, currentLabel, source }: {
  title: string; series: number[]; currentLabel: string; source: 'demo' | 'onchain' | 'local';
}) {
  const { t } = useApp();
  const { line, area, min, max, changePct } = useMemo(() => {
    const w = 320, h = 110, pad = 6;
    if (series.length < 2) return { line: '', area: '', min: 0, max: 0, changePct: 0 };
    const mn = Math.min(...series), mx = Math.max(...series);
    const span = mx - mn || mx || 1;
    const pts = series.map((v, i) => [
      pad + (i / (series.length - 1)) * (w - pad * 2),
      h - pad - ((v - mn) / span) * (h - pad * 2),
    ] as const);
    const linePts = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    return {
      line: linePts,
      area: `${pad},${h} ${linePts} ${w - pad},${h}`,
      min: mn, max: mx,
      changePct: series[0] ? ((series[series.length - 1]! - series[0]) / series[0]) * 100 : 0,
    };
  }, [series]);
  const up = changePct >= 0;
  return (
    <Card>
      <Row>
        <Text style={s.value}>{t.chart}: {title}</Text>
        {line ? <Text style={{ color: up ? colors.success : colors.danger, fontWeight: '800' }}>
          {up ? '▲' : '▼'} {changePct.toFixed(2)}%
        </Text> : null}
      </Row>
      <Row><Text style={s.label}>{currentLabel}</Text>{line ? <Text style={s.label}>{min.toPrecision(4)} – {max.toPrecision(4)}</Text> : null}</Row>
      {line ? (
        <View style={{ alignItems: 'center' }}>
          <Svg width="100%" height={110} viewBox="0 0 320 110" preserveAspectRatio="none">
            <Polygon points={area} fill={colors.violet} opacity={0.22} />
            <Polyline points={line} fill="none" stroke={colors.gold} strokeWidth={2.2} />
          </Svg>
        </View>
      ) : <Sub>{t.noTradesYet ?? t.empty ?? 'No trades yet'}</Sub>}
      <Sub>{source === 'demo' ? t.chartDemo : source === 'onchain' ? t.chartOnChain : t.chart}</Sub>
    </Card>
  );
}
