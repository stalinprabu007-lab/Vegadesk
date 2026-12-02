import { useMemo, useState } from 'react';
import { Cloud, Download, Play } from 'lucide-react';
import { runBacktest } from '../engine/backtester';
import { backtestToCsv, downloadTextFile } from '../engine/exportUtils';
import { generateDeterministicCandles } from '../engine/seedData';
import type {
  AssetSymbol,
  BacktestResult,
  Candle,
  IndicatorTemplate,
  StrategyOptionStructure,
  Timeframe,
} from '../engine/types';
import type { SavedBacktestSummary } from '../firebase/cloudSync';

interface BacktestLabProps {
  candlesByAsset: Record<AssetSymbol, Candle[]>;
  savedBacktests: SavedBacktestSummary[];
  isSignedIn: boolean;
  onSaveBacktest: (result: BacktestResult) => Promise<void>;
}

export function BacktestLab({
  candlesByAsset,
  savedBacktests,
  isSignedIn,
  onSaveBacktest,
}: BacktestLabProps) {
  const [strategyName, setStrategyName] = useState('RSI + EMA Call Momentum');
  const [asset, setAsset] = useState<AssetSymbol>('BTC');
  const [timeframe, setTimeframe] = useState<Exclude<Timeframe, '1m'>>('1h');
  const [indicatorType, setIndicatorType] = useState<IndicatorTemplate>('BOLLINGER_IV');
  const [optionType, setOptionType] = useState<StrategyOptionStructure>('CALL');
  const [initialCapital, setInitialCapital] = useState('25000');
  const [lotSize, setLotSize] = useState('3');
  const [stopLossPct, setStopLossPct] = useState('25');
  const [takeProfitPct, setTakeProfitPct] = useState('55');
  const [feeBps, setFeeBps] = useState('5');
  const [result, setResult] = useState<BacktestResult>(() => {
    const initialCandles = generateDeterministicCandles('BTC', '1h', 240, 96400);
    return runBacktest(initialCandles, {
      strategyName: 'RSI + EMA Call Momentum',
      asset: 'BTC',
      timeframe: '1h',
      indicatorType: 'BOLLINGER_IV',
      optionType: 'CALL',
      initialCapital: 25000,
      lotSize: 3,
      targetDelta: 0.35,
      stopLossPct: 25,
      takeProfitPct: 55,
      rsiPeriod: 14,
      rsiOversold: 34,
      rsiOverbought: 66,
      emaFast: 9,
      emaSlow: 21,
      feeBps: 5,
      slippageBps: 4,
    });
  });
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const handleRunBacktest = (e: React.FormEvent) => {
    e.preventDefault();
    const baseCandles = candlesByAsset[asset];
    const anchor = baseCandles[baseCandles.length - 1]?.close;
    const candles = generateDeterministicCandles(asset, timeframe, 260, anchor);
    const res = runBacktest(candles, {
      strategyName: strategyName.trim() || 'Custom Options Backtest',
      asset,
      timeframe,
      indicatorType,
      optionType,
      initialCapital: Math.max(500, Number(initialCapital) || 25000),
      lotSize: Math.max(1, Number(lotSize) || 2),
      targetDelta: 0.35,
      stopLossPct: Math.max(2, Number(stopLossPct) || 25),
      takeProfitPct: Math.max(5, Number(takeProfitPct) || 55),
      rsiPeriod: 14,
      rsiOversold: 34,
      rsiOverbought: 66,
      emaFast: 9,
      emaSlow: 21,
      feeBps: Math.max(0, Number(feeBps) || 5),
      slippageBps: 4,
    });
    setResult(res);
    setSaveFeedback(null);
  };

  const handleExportCsv = () => {
    const csv = backtestToCsv(result);
    downloadTextFile(
      `vegadesk-backtest-${result.config.asset.toLowerCase()}-${result.config.timeframe}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  };

  const handleExportJson = () => {
    downloadTextFile(
      `vegadesk-backtest-${result.config.asset.toLowerCase()}.json`,
      JSON.stringify(result, null, 2),
      'application/json'
    );
  };

  const handleSaveCloud = async () => {
    setSaving(true);
    setSaveFeedback(null);
    try {
      await onSaveBacktest(result);
      setSaveFeedback(isSignedIn ? 'Backtest saved to cloud.' : 'Backtest saved locally (sign in to cloud sync).');
    } finally {
      setSaving(false);
    }
  };

  const equitySvg = useMemo(() => {
    const pts = result.equityCurve;
    if (pts.length === 0) return null;
    const w = 720;
    const h = 210;
    const equities = pts.map((p) => p.equity);
    const minE = Math.min(...equities) * 0.995;
    const maxE = Math.max(...equities) * 1.005;
    const span = Math.max(1, maxE - minE);

    const eqCoords = pts
      .map((p, i) => {
        const x = 16 + (i / Math.max(1, pts.length - 1)) * (w - 32);
        const y = h - 42 - ((p.equity - minE) / span) * (h - 60);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    return { w, h, eqCoords };
  }, [result.equityCurve]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Options Strategy Backtest Lab
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Bar-by-bar Black-Scholes options simulation with slippage, taker fees, Sharpe, Sortino, and drawdown metrics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export JSON
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveCloud}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save Run'}
          </button>
        </div>
      </div>

      {saveFeedback && (
        <div role="status" className="px-4 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300">
          {saveFeedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Parameters Form */}
        <form
          onSubmit={handleRunBacktest}
          className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3.5"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Backtest Configuration
          </h2>

          <div>
            <label htmlFor="bt-name" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Run Label
            </label>
            <input
              id="bt-name"
              type="text"
              value={strategyName}
              onChange={(e) => setStrategyName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="bt-asset" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Asset
              </label>
              <select
                id="bt-asset"
                value={asset}
                onChange={(e) => setAsset(e.target.value as AssetSymbol)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="BTC">BTC</option>
                <option value="ETH">ETH</option>
              </select>
            </div>
            <div>
              <label htmlFor="bt-tf" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Timeframe
              </label>
              <select
                id="bt-tf"
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value as Exclude<Timeframe, '1m'>)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="5m">5m</option>
                <option value="15m">15m</option>
                <option value="1h">1h</option>
                <option value="4h">4h</option>
                <option value="1d">1d</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="bt-ind" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Signal Rule
              </label>
              <select
                id="bt-ind"
                value={indicatorType}
                onChange={(e) => setIndicatorType(e.target.value as IndicatorTemplate)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="BOLLINGER_IV">Bollinger Band + IV</option>
                <option value="RSI_EMA">RSI + EMA Cross</option>
                <option value="MACD_MOMENTUM">MACD Momentum</option>
                <option value="DELTA_STRADDLE">Delta Straddle</option>
              </select>
            </div>
            <div>
              <label htmlFor="bt-opt" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Option Bias
              </label>
              <select
                id="bt-opt"
                value={optionType}
                onChange={(e) => setOptionType(e.target.value as StrategyOptionStructure)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="CALL">Call</option>
                <option value="PUT">Put</option>
                <option value="STRADDLE">Straddle</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="bt-cap" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Initial Capital ($)
              </label>
              <input
                id="bt-cap"
                type="number"
                min="500"
                step="500"
                value={initialCapital}
                onChange={(e) => setInitialCapital(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="bt-lots" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Lot Size
              </label>
              <input
                id="bt-lots"
                type="number"
                min="1"
                max="100"
                value={lotSize}
                onChange={(e) => setLotSize(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="bt-sl" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                SL %
              </label>
              <input
                id="bt-sl"
                type="number"
                min="1"
                max="100"
                value={stopLossPct}
                onChange={(e) => setStopLossPct(e.target.value)}
                className="w-full px-2 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="bt-tp" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                TP %
              </label>
              <input
                id="bt-tp"
                type="number"
                min="1"
                max="500"
                value={takeProfitPct}
                onChange={(e) => setTakeProfitPct(e.target.value)}
                className="w-full px-2 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="bt-fee" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Fee bps
              </label>
              <input
                id="bt-fee"
                type="number"
                min="0"
                max="100"
                value={feeBps}
                onChange={(e) => setFeeBps(e.target.value)}
                className="w-full px-2 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            Run Backtest
          </button>
        </form>

        {/* Results Panel */}
        <div className="lg:col-span-8 space-y-5">
          {/* Performance Tracking Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Net Return</div>
              <div
                className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                  result.netReturnPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {result.netReturnPct >= 0 ? '+' : ''}{result.netReturnPct}%
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Final ${result.finalEquity.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Sharpe / Sortino</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {result.sharpeRatio} / {result.sortinoRatio}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Profit Factor {result.profitFactor}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Max Drawdown</div>
              <div className="text-lg font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                -{result.maxDrawdownPct}%
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Fees ${result.totalFeesUsd.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {result.winRatePct}%
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {result.totalTrades} trades · Exp ${result.expectancyUsd}
              </div>
            </div>
          </div>

          {/* Equity Curve */}
          {equitySvg && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Simulated Equity Trajectory ({result.config.asset} · {result.config.timeframe})
                </h2>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Start ${result.config.initialCapital.toLocaleString()} → Final ${result.finalEquity.toLocaleString()}
                </span>
              </div>
              <svg
                viewBox={`0 0 ${equitySvg.w} ${equitySvg.h}`}
                preserveAspectRatio="none"
                className="w-full h-44 rounded-lg bg-slate-50/70 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800/70"
              >
                <defs>
                  <linearGradient id="btEqFill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={result.netReturnPct >= 0 ? '#10B981' : '#3B82F6'}
                      stopOpacity="0.22"
                    />
                    <stop
                      offset="100%"
                      stopColor={result.netReturnPct >= 0 ? '#10B981' : '#3B82F6'}
                      stopOpacity="0.0"
                    />
                  </linearGradient>
                </defs>
                {[0.25, 0.5, 0.75].map((frac) => (
                  <line
                    key={frac}
                    x1={0}
                    x2={equitySvg.w}
                    y1={equitySvg.h * frac}
                    y2={equitySvg.h * frac}
                    stroke="rgba(148,163,184,0.12)"
                    strokeWidth={1}
                  />
                ))}
                <polygon
                  fill="url(#btEqFill)"
                  points={`16,${equitySvg.h} ${equitySvg.eqCoords} ${equitySvg.w - 16},${equitySvg.h}`}
                />
                <polyline
                  fill="none"
                  stroke={result.netReturnPct >= 0 ? '#10B981' : '#3B82F6'}
                  strokeWidth={2.2}
                  vectorEffect="non-scaling-stroke"
                  points={equitySvg.eqCoords}
                />
              </svg>
            </section>
          )}

          {/* Trade Ledger */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Simulated Trade Ledger ({result.trades.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/40">
                    <th className="py-2 px-3 text-left font-medium">Contract</th>
                    <th className="py-2 px-3 text-left font-medium">Side</th>
                    <th className="py-2 px-3 text-right font-medium">Entry</th>
                    <th className="py-2 px-3 text-right font-medium">Exit</th>
                    <th className="py-2 px-3 text-right font-medium">Net P&L</th>
                    <th className="py-2 px-3 text-right font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {result.trades.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500 font-sans">
                        No trades triggered with current parameters. Try widening RSI thresholds or switching indicator.
                      </td>
                    </tr>
                  ) : (
                    result.trades.slice(0, 15).map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-2 px-3 text-slate-900 dark:text-slate-100">{t.symbol}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{t.side}</td>
                        <td className="py-2 px-3 text-right">${t.entryPrice.toFixed(2)}</td>
                        <td className="py-2 px-3 text-right">${t.exitPrice.toFixed(2)}</td>
                        <td
                          className={`py-2 px-3 text-right ${
                            t.pnlUsd >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {t.pnlUsd >= 0 ? '+' : ''}${t.pnlUsd.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                          {t.exitReason}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {savedBacktests.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Cloud Saved Backtest Runs
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {savedBacktests.slice(0, 5).map((b) => (
                  <div key={b.id} className="py-2 flex items-center justify-between gap-2 font-mono tabular-nums">
                    <span className="font-sans text-slate-800 dark:text-slate-200 truncate">
                      {b.strategyName} · {b.asset} {b.timeframe}
                    </span>
                    <span className={b.netReturnPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                      {b.netReturnPct >= 0 ? '+' : ''}{b.netReturnPct}% (Sharpe {b.sharpeRatio})
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
