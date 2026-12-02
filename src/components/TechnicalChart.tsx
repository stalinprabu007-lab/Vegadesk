import { useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { Crosshair, Minus, RotateCcw, TrendingUp } from 'lucide-react';
import {
  computeBollingerBands,
  computeEMA,
  computeMACD,
  computeRSI,
  computeVWAP,
} from '../engine/indicators';
import type { AssetSymbol, Candle, Timeframe } from '../engine/types';

interface TechnicalChartProps {
  asset: AssetSymbol;
  timeframe: Timeframe;
  candles: Candle[];
  isDark: boolean;
  onAssetChange: (asset: AssetSymbol) => void;
  onTimeframeChange: (tf: Timeframe) => void;
  feedSource: 'delta_live' | 'synthetic_fallback';
}

type SubPaneMode = 'RSI' | 'MACD';
type DrawingTool = 'crosshair' | 'hline' | 'trendline';

interface HorizontalLine {
  id: string;
  price: number;
}

interface TrendLine {
  id: string;
  x1Idx: number;
  p1: number;
  x2Idx: number;
  p2: number;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export function TechnicalChart({
  asset,
  timeframe,
  candles,
  isDark,
  onAssetChange,
  onTimeframeChange,
  feedSource,
}: TechnicalChartProps) {
  const [showEma9, setShowEma9] = useState(true);
  const [showEma21, setShowEma21] = useState(true);
  const [showBollinger, setShowBollinger] = useState(true);
  const [showVwap, setShowVwap] = useState(false);
  const [subPane, setSubPane] = useState<SubPaneMode>('RSI');
  const [tool, setTool] = useState<DrawingTool>('crosshair');
  const [hLines, setHLines] = useState<HorizontalLine[]>([]);
  const [trendLines, setTrendLines] = useState<TrendLine[]>([]);
  const [pendingPoint, setPendingPoint] = useState<{ idx: number; price: number } | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const visibleCandles = useMemo(() => candles.slice(-90), [candles]);
  const offsetStart = Math.max(0, candles.length - visibleCandles.length);

  const indicators = useMemo(() => {
    const closes = candles.map((c) => c.close);
    return {
      ema9: computeEMA(closes, 9).slice(offsetStart),
      ema21: computeEMA(closes, 21).slice(offsetStart),
      bb: {
        upper: computeBollingerBands(closes, 20, 2).upper.slice(offsetStart),
        lower: computeBollingerBands(closes, 20, 2).lower.slice(offsetStart),
      },
      vwap: computeVWAP(candles).slice(offsetStart),
      rsi: computeRSI(closes, 14).slice(offsetStart),
      macd: {
        macd: computeMACD(closes).macd.slice(offsetStart),
        signal: computeMACD(closes).signal.slice(offsetStart),
        histogram: computeMACD(closes).histogram.slice(offsetStart),
      },
    };
  }, [candles, offsetStart]);

  const width = 920;
  const mainHeight = 310;
  const subHeight = 110;
  const padTop = 16;
  const padRight = 68;
  const padLeft = 12;
  const plotW = width - padLeft - padRight;

  const { minPrice, maxPrice, maxVol } = useMemo(() => {
    if (visibleCandles.length === 0) {
      return { minPrice: 0, maxPrice: 100, maxVol: 1 };
    }
    let lo = Infinity;
    let hi = -Infinity;
    let mv = 1;
    visibleCandles.forEach((c, idx) => {
      lo = Math.min(lo, c.low);
      hi = Math.max(hi, c.high);
      if (showBollinger) {
        if (indicators.bb.lower[idx] !== null) lo = Math.min(lo, indicators.bb.lower[idx]!);
        if (indicators.bb.upper[idx] !== null) hi = Math.max(hi, indicators.bb.upper[idx]!);
      }
      if (c.volume > mv) mv = c.volume;
    });
    const pad = (hi - lo) * 0.08 || 1;
    return { minPrice: lo - pad, maxPrice: hi + pad, maxVol: mv };
  }, [visibleCandles, indicators, showBollinger]);

  const count = Math.max(1, visibleCandles.length);
  const stepX = plotW / count;
  const candleW = Math.max(2.5, Math.min(9, stepX * 0.62));

  const xAt = (i: number) => padLeft + (i + 0.5) * stepX;
  const yAt = (price: number) => {
    const ratio = (price - minPrice) / Math.max(1e-6, maxPrice - minPrice);
    return padTop + (1 - ratio) * (mainHeight - padTop - 28);
  };
  const priceFromY = (svgY: number) => {
    const usable = mainHeight - padTop - 28;
    const ratio = 1 - (svgY - padTop) / Math.max(1, usable);
    return minPrice + ratio * (maxPrice - minPrice);
  };

  const activeIdx = hoverIdx !== null && hoverIdx < visibleCandles.length ? hoverIdx : visibleCandles.length - 1;
  const activeCandle = visibleCandles[activeIdx];
  const prevCandle = activeIdx > 0 ? visibleCandles[activeIdx - 1] : activeCandle;
  const changePct =
    activeCandle && prevCandle
      ? ((activeCandle.close - prevCandle.close) / Math.max(1e-6, prevCandle.close)) * 100
      : 0;

  const buildPolyline = (series: (number | null)[]) =>
    series
      .map((v, i) => (v !== null ? `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}` : null))
      .filter(Boolean)
      .join(' ');

  const handleSvgMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || visibleCandles.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = width / Math.max(1, rect.width);
    const localX = (e.clientX - rect.left) * scaleX;
    const idx = Math.floor((localX - padLeft) / stepX);
    if (idx >= 0 && idx < visibleCandles.length) {
      setHoverIdx(idx);
    }
  };

  const handleSvgClick = (e: MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || visibleCandles.length === 0 || tool === 'crosshair') return;
    const rect = svgRef.current.getBoundingClientRect();
    const totalHeight = mainHeight + subHeight + 16;
    const scaleX = width / Math.max(1, rect.width);
    const scaleY = totalHeight / Math.max(1, rect.height);
    const localX = (e.clientX - rect.left) * scaleX;
    const localY = (e.clientY - rect.top) * scaleY;
    if (localY > mainHeight) return;

    const idx = Math.max(0, Math.min(visibleCandles.length - 1, Math.floor((localX - padLeft) / stepX)));
    const price = Number(priceFromY(localY).toFixed(2));

    if (tool === 'hline') {
      setHLines((prev) => [...prev, { id: `hl-${Date.now()}`, price }]);
    } else if (tool === 'trendline') {
      if (!pendingPoint) {
        setPendingPoint({ idx, price });
      } else {
        setTrendLines((prev) => [
          ...prev,
          {
            id: `tl-${Date.now()}`,
            x1Idx: pendingPoint.idx,
            p1: pendingPoint.price,
            x2Idx: idx,
            p2: price,
          },
        ]);
        setPendingPoint(null);
      }
    }
  };

  // Sub-pane calculations
  const macdRange = useMemo(() => {
    let lo = -1;
    let hi = 1;
    indicators.macd.macd.forEach((v, i) => {
      const s = indicators.macd.signal[i];
      const h = indicators.macd.histogram[i];
      if (v !== null) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      if (s !== null) {
        lo = Math.min(lo, s);
        hi = Math.max(hi, s);
      }
      if (h !== null) {
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    });
    return { lo, hi: hi === lo ? lo + 1 : hi };
  }, [indicators.macd]);

  const subTop = mainHeight + 16;
  const subPlotTop = subTop + 14;
  const subPlotBottom = subTop + subHeight - 10;

  const yRsi = (v: number) => {
    const ratio = Math.max(0, Math.min(1, v / 100));
    return subPlotBottom - ratio * (subPlotBottom - subPlotTop);
  };

  const yMacd = (v: number) => {
    const ratio = (v - macdRange.lo) / Math.max(1e-6, macdRange.hi - macdRange.lo);
    return subPlotBottom - ratio * (subPlotBottom - subPlotTop);
  };

  const gridStroke = isDark ? 'rgba(148,163,184,0.1)' : 'rgba(15,23,42,0.08)';
  const axisText = isDark ? '#94A3B8' : '#64748B';

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Asset selector */}
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800/80 p-0.5">
            {(['BTC', 'ETH'] as AssetSymbol[]).map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => onAssetChange(sym)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  asset === sym
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {sym}/USD
              </button>
            ))}
          </div>

          {/* Timeframe buttons */}
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800/80 p-0.5">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`px-2.5 py-1.5 text-xs font-mono rounded-md transition-colors whitespace-nowrap ${
                  timeframe === tf
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 font-semibold shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {feedSource === 'delta_live' ? 'Delta Exchange Live Feed' : 'Simulated Feed'}
          </span>
        </div>

        {/* Indicator & drawing controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowEma9((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              showEma9
                ? 'border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            EMA 9
          </button>
          <button
            type="button"
            onClick={() => setShowEma21((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              showEma21
                ? 'border-blue-500/50 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            EMA 21
          </button>
          <button
            type="button"
            onClick={() => setShowBollinger((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              showBollinger
                ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            BB (20,2)
          </button>
          <button
            type="button"
            onClick={() => setShowVwap((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              showVwap
                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            VWAP
          </button>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" />

          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800/80 p-0.5">
            {(['RSI', 'MACD'] as SubPaneMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSubPane(mode)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  subPane === mode
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" />

          <button
            type="button"
            aria-label="Crosshair cursor"
            onClick={() => {
              setTool('crosshair');
              setPendingPoint(null);
            }}
            className={`p-1.5 rounded-md border transition-colors ${
              tool === 'crosshair'
                ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Draw horizontal support/resistance line"
            onClick={() => {
              setTool('hline');
              setPendingPoint(null);
            }}
            className={`p-1.5 rounded-md border transition-colors ${
              tool === 'hline'
                ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Draw trendline"
            onClick={() => {
              setTool('trendline');
              setPendingPoint(null);
            }}
            className={`p-1.5 rounded-md border transition-colors ${
              tool === 'trendline'
                ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
          </button>
          {(hLines.length > 0 || trendLines.length > 0) && (
            <button
              type="button"
              aria-label="Clear chart drawings"
              onClick={() => {
                setHLines([]);
                setTrendLines([]);
                setPendingPoint(null);
              }}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Live OHLCV + Indicator Strip */}
      {activeCandle && (
        <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono tabular-nums">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {asset}-PERP / SPOT
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            O <span className="text-slate-900 dark:text-slate-200">${activeCandle.open.toLocaleString()}</span>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            H <span className="text-slate-900 dark:text-slate-200">${activeCandle.high.toLocaleString()}</span>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            L <span className="text-slate-900 dark:text-slate-200">${activeCandle.low.toLocaleString()}</span>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            C{' '}
            <span className={changePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
              ${activeCandle.close.toLocaleString()} ({changePct >= 0 ? '+' : ''}{changePct.toFixed(2)}%)
            </span>
          </span>
          {indicators.rsi[activeIdx] !== null && (
            <span className="text-slate-500 dark:text-slate-400">
              RSI(14) <span className="text-slate-900 dark:text-slate-200">{indicators.rsi[activeIdx]}</span>
            </span>
          )}
          {indicators.ema9[activeIdx] !== null && showEma9 && (
            <span className="text-amber-600 dark:text-amber-400">
              EMA9 ${indicators.ema9[activeIdx]!.toLocaleString()}
            </span>
          )}
          {indicators.ema21[activeIdx] !== null && showEma21 && (
            <span className="text-blue-600 dark:text-blue-400">
              EMA21 ${indicators.ema21[activeIdx]!.toLocaleString()}
            </span>
          )}
          {tool !== 'crosshair' && (
            <span className="text-blue-600 dark:text-blue-400 font-sans">
              {tool === 'hline'
                ? 'Click chart to place horizontal level'
                : pendingPoint
                  ? 'Click second point for trendline'
                  : 'Click first point for trendline'}
            </span>
          )}
        </div>
      )}

      {/* Interactive SVG Chart */}
      <div className="p-2">
        <svg
          ref={svgRef}
          data-testid="technical-chart-svg"
          viewBox={`0 0 ${width} ${mainHeight + subHeight + 34}`}
          className="w-full h-auto select-none cursor-crosshair"
          onMouseMove={handleSvgMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          onClick={handleSvgClick}
        >
          {/* Horizontal Price Grid */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const p = minPrice + (maxPrice - minPrice) * (1 - frac);
            const y = yAt(p);
            return (
              <g key={frac}>
                <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke={gridStroke} strokeWidth={1} />
                <text
                  x={width - padRight + 6}
                  y={y + 4}
                  fontSize={10}
                  fill={axisText}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {p >= 1000 ? p.toFixed(0) : p.toFixed(2)}
                </text>
              </g>
            );
          })}

          {/* Volume bars */}
          {visibleCandles.map((c, i) => {
            const barH = (c.volume / maxVol) * 32;
            const isUp = c.close >= c.open;
            return (
              <rect
                key={`vol-${c.time}`}
                x={xAt(i) - candleW / 2}
                y={mainHeight - barH - 4}
                width={candleW}
                height={barH}
                fill={isUp ? 'rgba(16,185,129,0.22)' : 'rgba(244,63,94,0.22)'}
              />
            );
          })}

          {/* Bollinger Bands */}
          {showBollinger && (
            <>
              <polyline
                fill="none"
                stroke="#6366F1"
                strokeWidth={1.1}
                strokeDasharray="3 3"
                points={buildPolyline(indicators.bb.upper)}
              />
              <polyline
                fill="none"
                stroke="#6366F1"
                strokeWidth={1.1}
                strokeDasharray="3 3"
                points={buildPolyline(indicators.bb.lower)}
              />
            </>
          )}

          {/* VWAP */}
          {showVwap && (
            <polyline
              fill="none"
              stroke="#10B981"
              strokeWidth={1.3}
              points={buildPolyline(indicators.vwap)}
            />
          )}

          {/* EMA 9 & 21 */}
          {showEma9 && (
            <polyline
              fill="none"
              stroke="#F59E0B"
              strokeWidth={1.4}
              points={buildPolyline(indicators.ema9)}
            />
          )}
          {showEma21 && (
            <polyline
              fill="none"
              stroke="#3B82F6"
              strokeWidth={1.4}
              points={buildPolyline(indicators.ema21)}
            />
          )}

          {/* Candlesticks */}
          {visibleCandles.map((c, i) => {
            const cx = xAt(i);
            const isUp = c.close >= c.open;
            const color = isUp ? '#10B981' : '#F43F5E';
            const bodyTop = yAt(Math.max(c.open, c.close));
            const bodyBottom = yAt(Math.min(c.open, c.close));
            const bodyH = Math.max(1.5, bodyBottom - bodyTop);
            return (
              <g key={c.time}>
                <line x1={cx} x2={cx} y1={yAt(c.high)} y2={yAt(c.low)} stroke={color} strokeWidth={1.1} />
                <rect
                  x={cx - candleW / 2}
                  y={bodyTop}
                  width={candleW}
                  height={bodyH}
                  fill={color}
                  rx={0.5}
                />
              </g>
            );
          })}

          {/* Drawn Horizontal Levels */}
          {hLines.map((hl) => {
            const y = yAt(hl.price);
            return (
              <g key={hl.id}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="#38BDF8"
                  strokeWidth={1.2}
                  strokeDasharray="5 3"
                />
                <text
                  x={width - padRight + 6}
                  y={y + 3}
                  fontSize={10}
                  fill="#38BDF8"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {hl.price.toFixed(0)}
                </text>
              </g>
            );
          })}

          {/* Drawn Trendlines */}
          {trendLines.map((tl) => (
            <line
              key={tl.id}
              x1={xAt(tl.x1Idx)}
              y1={yAt(tl.p1)}
              x2={xAt(tl.x2Idx)}
              y2={yAt(tl.p2)}
              stroke="#F59E0B"
              strokeWidth={1.6}
            />
          ))}

          {/* Crosshair */}
          {hoverIdx !== null && activeCandle && (
            <g>
              <line
                x1={xAt(hoverIdx)}
                x2={xAt(hoverIdx)}
                y1={padTop}
                y2={subPlotBottom}
                stroke={isDark ? 'rgba(148,163,184,0.3)' : 'rgba(15,23,42,0.2)'}
                strokeDasharray="3 3"
              />
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={yAt(activeCandle.close)}
                y2={yAt(activeCandle.close)}
                stroke={isDark ? 'rgba(148,163,184,0.3)' : 'rgba(15,23,42,0.2)'}
                strokeDasharray="3 3"
              />
            </g>
          )}

          {/* Divider to Sub-pane */}
          <line x1={padLeft} x2={width - padRight} y1={subTop} y2={subTop} stroke={gridStroke} strokeWidth={1} />

          {/* Sub-pane: RSI or MACD */}
          {subPane === 'RSI' ? (
            <g>
              <text x={padLeft + 4} y={subTop + 12} fontSize={10} fill={axisText} fontFamily="JetBrains Mono, monospace">
                RSI (14) · 70 / 30
              </text>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={yRsi(70)}
                y2={yRsi(70)}
                stroke="rgba(244,63,94,0.3)"
                strokeDasharray="3 3"
              />
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={yRsi(30)}
                y2={yRsi(30)}
                stroke="rgba(16,185,129,0.3)"
                strokeDasharray="3 3"
              />
              <polyline
                fill="none"
                stroke="#38BDF8"
                strokeWidth={1.4}
                points={indicators.rsi
                  .map((v, i) => (v !== null ? `${xAt(i).toFixed(1)},${yRsi(v).toFixed(1)}` : null))
                  .filter(Boolean)
                  .join(' ')}
              />
            </g>
          ) : (
            <g>
              <text x={padLeft + 4} y={subTop + 12} fontSize={10} fill={axisText} fontFamily="JetBrains Mono, monospace">
                MACD (12, 26, 9)
              </text>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={yMacd(0)}
                y2={yMacd(0)}
                stroke={gridStroke}
              />
              {indicators.macd.histogram.map((h, i) => {
                if (h === null) return null;
                const y0 = yMacd(0);
                const yh = yMacd(h);
                return (
                  <rect
                    key={`hist-${i}`}
                    x={xAt(i) - candleW / 2}
                    y={Math.min(y0, yh)}
                    width={candleW}
                    height={Math.max(1, Math.abs(yh - y0))}
                    fill={h >= 0 ? 'rgba(16,185,129,0.55)' : 'rgba(244,63,94,0.55)'}
                  />
                );
              })}
              <polyline
                fill="none"
                stroke="#3B82F6"
                strokeWidth={1.3}
                points={indicators.macd.macd
                  .map((v, i) => (v !== null ? `${xAt(i).toFixed(1)},${yMacd(v).toFixed(1)}` : null))
                  .filter(Boolean)
                  .join(' ')}
              />
              <polyline
                fill="none"
                stroke="#F59E0B"
                strokeWidth={1.2}
                points={indicators.macd.signal
                  .map((v, i) => (v !== null ? `${xAt(i).toFixed(1)},${yMacd(v).toFixed(1)}` : null))
                  .filter(Boolean)
                  .join(' ')}
              />
            </g>
          )}

          {/* Bottom Time Axis Labels */}
          {visibleCandles.length > 4 &&
            [0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const i = Math.min(
                visibleCandles.length - 1,
                Math.floor(frac * (visibleCandles.length - 1))
              );
              const d = new Date(visibleCandles[i].time * 1000);
              const label =
                timeframe === '1d'
                  ? d.toLocaleDateString([], { month: 'short', day: 'numeric' })
                  : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              return (
                <text
                  key={`t-${frac}`}
                  x={xAt(i)}
                  y={mainHeight + subHeight + 26}
                  textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                  fontSize={10}
                  fill={axisText}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {label}
                </text>
              );
            })}
        </svg>
      </div>
    </section>
  );
}
