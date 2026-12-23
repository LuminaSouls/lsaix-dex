import { useCallback, useState } from 'react';
import { Dimensions, type LayoutChangeEvent } from 'react-native';

/** Mirrors a CSS grid (`repeat(auto-fill, minmax(min(MINpx,100%),1fr))`,
 *  or a fixed column count) in React Native: measures the container and
 *  returns the exact item width so rows line up like the website instead
 *  of stretching the last item across the row. `inset` is only the
 *  pre-measure estimate (screen + card padding); onLayout corrects it. */
export function useGridLayout(opts: {
  gap: number;
  minItem?: number;
  maxCols?: number;
  colsForWidth?: (width: number) => number;
  inset?: number;
}): { cols: number; itemWidth: number; onLayout: (e: LayoutChangeEvent) => void } {
  const { gap, minItem, maxCols, colsForWidth, inset = 64 } = opts;
  const [width, setWidth] = useState(() =>
    Math.max(0, Math.min(Dimensions.get('window').width, 760) - inset));
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setWidth((prev) => (Math.abs(prev - w) > 1 ? w : prev));
  }, []);
  let cols = colsForWidth
    ? colsForWidth(width)
    : Math.floor((width + gap) / ((minItem ?? width) + gap));
  cols = Math.max(1, Math.min(cols, maxCols ?? cols));
  const itemWidth = width > 0 ? (width - gap * (cols - 1)) / cols : (minItem ?? 0);
  return { cols, itemWidth, onLayout };
}
