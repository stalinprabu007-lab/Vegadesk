import { useState } from 'react';
import { Play, Pause, Plus, Trash2, Zap } from 'lucide-react';
import { evaluateStrategySignal } from '../engine/indicators';
import type {
  AssetSymbol,
  Candle,
  IndicatorTemplate,
  OptionContract,
  StrategyConfig,
  StrategyOptionStructure,
  Timeframe,
} from '../engine/types';

interface StrategyBuilderProps {
  strategies: StrategyConfig[];
  candlesByAsset: Record<AssetSymbol, Candle[]>;
  contractsByAsset: Record<AssetSymbol, OptionContract[]>;
  killSwitchActive: boolean;
  onCreateStrategy: (s: Omit<StrategyConfig, 'id' | 'ownerId' | 'createdAtMs' | 'updatedAtMs'>) => Promise<void>;
  onToggleStatus: (strategy: StrategyConfig) => Promise<void>;
  onDeleteStrategy: (strategyId: string) => Promise<void>;
  onExecuteSignalTrade: (
    strategy: StrategyConfig,
    contract: OptionContract,
    side: 'BUY' | 'SELL',
    reason: string
  ) => Promise<void>;
}

export function StrategyBuilder({
  strategies,
  candlesByAsset,
  contractsByAsset,
  killSwitchActive,
  onCreateStrategy,
  onToggleStatus,
  onDeleteStrategy,
  onExecuteSignalTrade,
}: StrategyBuilderProps) {
  const [name, setName] = useState('BTC Momentum Breakout Call');
  const [asset, setAsset] = useState<AssetSymbol>('BTC');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [indicatorType, setIndicatorType] = useState<IndicatorTemplate>('RSI_EMA');
  const [optionType, setOptionType] = useState<StrategyOptionStructure>('CALL');
  const [targetDelta, setTargetDelta] = useState('0.35');
  const [lotSize, setLotSize] = useState('2');
  const [stopLossPct, setStopLossPct] = useState('25');
  const [takeProfitPct, setTakeProfitPct] = useState('60');
  const [rsiOversold, setRsiOversold] = useState('32');
  const [rsiOverbought, setRsiOverbought] = useState('68');
  const [evalMessage, setEvalMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await onCreateStrategy({
        name: name.trim(),
        asset,
        timeframe,
        indicatorType,
        optionType,
        targetDelta: Math.min(0.95, Math.max(0.05, Number(targetDelta) || 0.35)),
        lotSize: Math.min(1000, Math.max(1, Number(lotSize) || 1)),
        stopLossPct: Math.min(100, Math.max(1, Number(stopLossPct) || 25)),
        takeProfitPct: Math.min(500, Math.max(1, Number(takeProfitPct) || 60)),
        rsiPeriod: 14,
        rsiOversold: Math.min(50, Math.max(5, Number(rsiOversold) || 32)),
        rsiOverbought: Math.min(95, Math.max(50, Number(rsiOverbought) || 68)),
        emaFast: 9,
        emaSlow: 21,
        status: 'ACTIVE',
        signalsCount: 0,
        lastSignal: 'Initialized · monitoring live bars',
      });
      setEvalMessage(`Created strategy "${name.trim()}"`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEvaluateNow = async (strategy: StrategyConfig, forceDemoTrigger = false) => {
    if (killSwitchActive) {
      setEvalMessage('Kill switch is active. Automatic strategy execution is blocked.');
      return;
    }

    const candles = candlesByAsset[strategy.asset] || [];
    const signal = evaluateStrategySignal(candles, strategy);
    const contracts = contractsByAsset[strategy.asset] || [];

    const effectiveAction =
      signal.action !== 'HOLD'
        ? signal.action
        : forceDemoTrigger
          ? strategy.optionType === 'PUT'
            ? 'BUY_PUT'
            : 'BUY_CALL'
          : 'HOLD';

    if (effectiveAction === 'HOLD') {
      setEvalMessage(
        `${strategy.name}: HOLD (RSI ${signal.rsi ?? '—'}, Price $${signal.price.toLocaleString()})`
      );
      return;
    }

    const wantType = effectiveAction === 'BUY_PUT' ? 'PUT' : 'CALL';
    const matching = contracts
      .filter((c) => c.optionType === wantType)
      .sort(
        (a, b) =>
          Math.abs(Math.abs(a.greeks.delta) - strategy.targetDelta) -
          Math.abs(Math.abs(b.greeks.delta) - strategy.targetDelta)
      );

    const chosen = matching[0];
    if (!chosen) {
      setEvalMessage(`${strategy.name}: Signal ${effectiveAction} fired, waiting for option chain quote.`);
      return;
    }

    const side = effectiveAction === 'SELL_STRADDLE' ? 'SELL' : 'BUY';
    const reasonText =
      signal.action !== 'HOLD'
        ? signal.reason
        : `Manual signal test on ${strategy.indicatorType} (${strategy.targetDelta}Δ)`;

    await onExecuteSignalTrade(strategy, chosen, side, reasonText);
    setEvalMessage(`Executed ${side} ${chosen.symbol} from ${strategy.name}: ${reasonText}`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Algorithmic Options Strategies
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Combine technical indicator triggers with target Delta strike selection and automated SL/TP execution.
        </p>
      </div>

      {evalMessage && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10 text-xs text-blue-700 dark:text-blue-300"
        >
          {evalMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Strategy Creation Form */}
        <form
          onSubmit={handleCreate}
          className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            New Algo Rule
          </h2>

          <div>
            <label htmlFor="strat-name" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Strategy Name
            </label>
            <input
              id="strat-name"
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="strat-asset" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Asset
              </label>
              <select
                id="strat-asset"
                value={asset}
                onChange={(e) => setAsset(e.target.value as AssetSymbol)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="BTC">BTC</option>
                <option value="ETH">ETH</option>
              </select>
            </div>
            <div>
              <label htmlFor="strat-tf" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Timeframe
              </label>
              <select
                id="strat-tf"
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value as Timeframe)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="1m">1m</option>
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
              <label htmlFor="strat-ind" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Indicator Engine
              </label>
              <select
                id="strat-ind"
                value={indicatorType}
                onChange={(e) => setIndicatorType(e.target.value as IndicatorTemplate)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="RSI_EMA">RSI + EMA Cross</option>
                <option value="BOLLINGER_IV">Bollinger Band + IV</option>
                <option value="MACD_MOMENTUM">MACD Momentum</option>
                <option value="DELTA_STRADDLE">Delta Straddle</option>
              </select>
            </div>
            <div>
              <label htmlFor="strat-opt" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Option Leg
              </label>
              <select
                id="strat-opt"
                value={optionType}
                onChange={(e) => setOptionType(e.target.value as StrategyOptionStructure)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="CALL">Long Call</option>
                <option value="PUT">Long Put</option>
                <option value="STRADDLE">Short Straddle</option>
                <option value="IRON_CONDOR">Iron Condor</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="strat-delta" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Target Delta
              </label>
              <input
                id="strat-delta"
                type="number"
                step="0.05"
                min="0.1"
                max="0.9"
                value={targetDelta}
                onChange={(e) => setTargetDelta(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="strat-lots" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Lot Size
              </label>
              <input
                id="strat-lots"
                type="number"
                min="1"
                max="100"
                value={lotSize}
                onChange={(e) => setLotSize(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="strat-sl" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Stop Loss %
              </label>
              <input
                id="strat-sl"
                type="number"
                min="1"
                max="100"
                value={stopLossPct}
                onChange={(e) => setStopLossPct(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="strat-tp" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Take Profit %
              </label>
              <input
                id="strat-tp"
                type="number"
                min="1"
                max="500"
                value={takeProfitPct}
                onChange={(e) => setTakeProfitPct(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="strat-rsi-low" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                RSI Oversold
              </label>
              <input
                id="strat-rsi-low"
                type="number"
                min="5"
                max="50"
                value={rsiOversold}
                onChange={(e) => setRsiOversold(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="strat-rsi-high" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                RSI Overbought
              </label>
              <input
                id="strat-rsi-high"
                type="number"
                min="50"
                max="95"
                value={rsiOverbought}
                onChange={(e) => setRsiOverbought(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {submitting ? 'Deploying Rule...' : 'Deploy Strategy'}
          </button>
        </form>

        {/* Active Strategies List */}
        <div className="lg:col-span-8 space-y-3">
          {strategies.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No algorithmic strategies deployed
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Create an indicator rule on the left to start automated signal evaluation.
              </p>
            </div>
          ) : (
            strategies.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {s.name}
                    </h3>
                    <span
                      className={`text-xs font-mono ${
                        s.status === 'ACTIVE'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      · {s.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {s.asset} · {s.timeframe} · {s.indicatorType} · {s.optionType} ({s.targetDelta}Δ) · SL {s.stopLossPct}% / TP {s.takeProfitPct}%
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                    Signals: {s.signalsCount} · {s.lastSignal}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEvaluateNow(s, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20 transition-colors whitespace-nowrap"
                  >
                    <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                    Evaluate & Execute
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleStatus(s)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    {s.status === 'ACTIVE' ? (
                      <>
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        Resume
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label={`Delete strategy ${s.name}`}
                    onClick={() => onDeleteStrategy(s.id)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
