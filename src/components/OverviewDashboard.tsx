import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Moon, SlidersHorizontal, Sun } from 'lucide-react';
import type {
  DashboardWidgetId,
  PortfolioGreeksSummary,
  RiskAlertRecord,
  RiskConfig,
  StrategyConfig,
  TradeRecord,
} from '../engine/types';
import type { NavTab } from './TopNav';

interface OverviewDashboardProps {
  accountEquityUsd: number;
  summary: PortfolioGreeksSummary;
  strategies: StrategyConfig[];
  trades: TradeRecord[];
  alerts: RiskAlertRecord[];
  riskConfig: RiskConfig;
  layout: DashboardWidgetId[];
  onUpdateLayout: (next: DashboardWidgetId[]) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  executionMode: 'paper' | 'delta_live';
  onChangeExecutionMode: (mode: 'paper' | 'delta_live') => void;
  onNavigate: (tab: NavTab) => void;
  isSynced: boolean;
  deltaConnected: boolean;
}

const WIDGET_LABELS: Record<DashboardWidgetId, string> = {
  equity_curve: 'Portfolio Equity Curve',
  portfolio_greeks: 'Portfolio Greeks & Margin',
  active_strategies: 'Active Algo Strategies',
  risk_guardrails: 'Automated Risk Guardrails',
  open_positions: 'Open Option Positions',
  recent_trades: 'Recent Trade Executions',
};

const ALL_WIDGETS: DashboardWidgetId[] = [
  'equity_curve',
  'portfolio_greeks',
  'active_strategies',
  'risk_guardrails',
  'open_positions',
  'recent_trades',
];

function formatSignedUsd(value: number, decimals = 2): string {
  const abs = Math.abs(value).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return value < 0 ? `-$${abs}` : `+$${abs}`;
}

export function OverviewDashboard({
  accountEquityUsd,
  summary,
  strategies,
  trades,
  alerts,
  riskConfig,
  layout,
  onUpdateLayout,
  isDark,
  onToggleTheme,
  executionMode,
  onChangeExecutionMode,
  onNavigate,
  isSynced,
  deltaConnected,
}: OverviewDashboardProps) {
  const [customizing, setCustomizing] = useState(false);

  const closedTrades = useMemo(() => trades.filter((t) => t.status === 'CLOSED'), [trades]);
  const openTrades = useMemo(() => trades.filter((t) => t.status === 'OPEN'), [trades]);
  const winRatePct = useMemo(() => {
    if (closedTrades.length === 0) return 0;
    const wins = closedTrades.filter((t) => t.pnlUsd > 0).length;
    return Number(((wins / closedTrades.length) * 100).toFixed(1));
  }, [closedTrades]);

  const totalEquity = accountEquityUsd + summary.realizedPnlUsd + summary.unrealizedPnlUsd;
  const totalPnl = summary.realizedPnlUsd + summary.unrealizedPnlUsd;

  // Build cumulative equity curve from trade history
  const equitySeries = useMemo(() => {
    const sorted = [...closedTrades].sort((a, b) => a.createdAtMs - b.createdAtMs);
    let running = accountEquityUsd;
    const pts = [{ label: 'Start', value: running }];
    sorted.forEach((t, idx) => {
      running += t.pnlUsd;
      pts.push({ label: `#${idx + 1}`, value: Number(running.toFixed(2)) });
    });
    pts.push({ label: 'Now', value: Number((running + summary.unrealizedPnlUsd).toFixed(2)) });
    return pts;
  }, [closedTrades, accountEquityUsd, summary.unrealizedPnlUsd]);

  const chartGeometry = useMemo(() => {
    const w = 560;
    const h = 170;
    const vals = equitySeries.map((p) => p.value);
    const minV = Math.min(...vals) * 0.996;
    const maxV = Math.max(...vals) * 1.004;
    const span = Math.max(1, maxV - minV);
    const coords = equitySeries
      .map((p, i) => {
        const x = 16 + (i / Math.max(1, equitySeries.length - 1)) * (w - 32);
        const y = h - 18 - ((p.value - minV) / span) * (h - 36);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return { w, h, coords, minV, maxV };
  }, [equitySeries]);

  const toggleWidget = (id: DashboardWidgetId) => {
    if (layout.includes(id)) {
      if (layout.length <= 1) return; // keep at least 1 widget
      onUpdateLayout(layout.filter((w) => w !== id));
    } else {
      onUpdateLayout([...layout, id]);
    }
  };

  const moveWidget = (id: DashboardWidgetId, dir: -1 | 1) => {
    const idx = layout.indexOf(id);
    if (idx < 0) return;
    const target = idx + dir;
    if (target < 0 || target >= layout.length) return;
    const next = [...layout];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateLayout(next);
  };

  const renderWidget = (id: DashboardWidgetId) => {
    switch (id) {
      case 'equity_curve':
        return (
          <div
            key={id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Portfolio Equity Curve
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Realized + mark-to-market trajectory
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                ${totalEquity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <svg
              viewBox={`0 0 ${chartGeometry.w} ${chartGeometry.h}`}
              preserveAspectRatio="none"
              className="w-full h-40 rounded-lg bg-slate-50/70 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800/70"
            >
              <defs>
                <linearGradient id="overviewEqFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              {[0.25, 0.5, 0.75].map((frac) => (
                <line
                  key={frac}
                  x1={0}
                  x2={chartGeometry.w}
                  y1={chartGeometry.h * frac}
                  y2={chartGeometry.h * frac}
                  stroke={isDark ? 'rgba(148,163,184,0.1)' : 'rgba(15,23,42,0.08)'}
                  strokeWidth={1}
                />
              ))}
              <polygon
                fill="url(#overviewEqFill)"
                points={`16,${chartGeometry.h} ${chartGeometry.coords} ${chartGeometry.w - 16},${chartGeometry.h}`}
              />
              <polyline
                fill="none"
                stroke="#3B82F6"
                strokeWidth={2.4}
                vectorEffect="non-scaling-stroke"
                points={chartGeometry.coords}
              />
            </svg>
          </div>
        );

      case 'portfolio_greeks':
        return (
          <div
            key={id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Portfolio Greeks & Margin
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('portfolio')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                Inspect Risk
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono tabular-nums">
              <div>
                <div className="text-xs font-sans text-slate-500 dark:text-slate-400">Net Delta</div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {summary.netDelta.toFixed(3)}
                </div>
              </div>
              <div>
                <div className="text-xs font-sans text-slate-500 dark:text-slate-400">Net Gamma</div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {summary.netGamma.toFixed(5)}
                </div>
              </div>
              <div>
                <div className="text-xs font-sans text-slate-500 dark:text-slate-400">Daily Theta</div>
                <div className="text-base font-semibold text-rose-600 dark:text-rose-400 mt-1">
                  {formatSignedUsd(summary.netTheta)}
                </div>
              </div>
              <div>
                <div className="text-xs font-sans text-slate-500 dark:text-slate-400">Net Vega</div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  ${summary.netVega.toFixed(2)}
                </div>
              </div>
            </div>
            <div>
              <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                <span>Margin Utilization</span>
                <span className="font-mono tabular-nums">
                  {summary.marginUtilizationPct}% / {riskConfig.marginWarnPct}% cap
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    summary.marginUtilizationPct >= riskConfig.marginWarnPct
                      ? 'bg-rose-500'
                      : 'bg-blue-600'
                  }`}
                  style={{ width: `${Math.min(100, summary.marginUtilizationPct)}%` }}
                />
              </div>
            </div>
          </div>
        );

      case 'active_strategies':
        return (
          <div
            key={id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Algo Strategies
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('strategies')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                Manage Algos
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {strategies.slice(0, 4).map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {s.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {s.asset} · {s.timeframe} · {s.indicatorType} · {s.lastSignal || 'Ready'}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-mono shrink-0 ${
                      s.status === 'ACTIVE'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );

      case 'risk_guardrails':
        return (
          <div
            key={id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Automated Risk Guardrails
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('portfolio')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                Configure Rules
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60">
                <div className="text-slate-500 dark:text-slate-400">Daily Loss Limit</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  ${riskConfig.maxDailyLossUsd.toLocaleString()}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60">
                <div className="text-slate-500 dark:text-slate-400">Delta Cap</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  ±{riskConfig.maxDeltaExposure} Δ
                </div>
              </div>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {alerts.slice(0, 3).map((a) => (
                <div key={a.id} className="py-2 text-xs flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300 truncate">{a.message}</span>
                  <span
                    className={`font-mono shrink-0 ${
                      a.severity === 'CRITICAL'
                        ? 'text-rose-600 dark:text-rose-400'
                        : a.severity === 'WARNING'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-blue-600 dark:text-blue-400'
                    }`}
                  >
                    {a.severity}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );

      case 'open_positions':
        return (
          <div
            key={id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Open Option Positions ({openTrades.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('terminal')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                Open Terminal
              </button>
            </div>
            {openTrades.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                No open options positions. Route a trade from Terminal or activate an Algo Strategy.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {openTrades.slice(0, 4).map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between text-xs font-mono tabular-nums">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{t.symbol}</div>
                      <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                        {t.side} {t.qty} · Entry ${t.entryPrice.toFixed(2)} · Δ {t.delta.toFixed(2)}
                      </div>
                    </div>
                    <span className={t.pnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                      {formatSignedUsd(t.pnlUsd)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'recent_trades':
        return (
          <div
            key={id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent Trade Executions
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('portfolio')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                Full Ledger
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {trades.slice(0, 4).map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between text-xs font-mono tabular-nums">
                  <div className="min-w-0 pr-2">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{t.symbol}</div>
                    <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400 truncate">
                      {t.side} · {t.source} · {t.status}
                    </div>
                  </div>
                  <span className={t.pnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {formatSignedUsd(t.pnlUsd)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Workspace Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Trading Performance Desk
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isSynced ? 'Cloud Sync Active' : 'Local Preview Mode'} ·{' '}
            {deltaConnected ? 'Delta API Connected' : 'Paper Execution Ready'} ·{' '}
            {riskConfig.killSwitchActive ? 'Kill Switch Engaged' : 'Risk Guards Armed'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => onChangeExecutionMode('paper')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                executionMode === 'paper'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Paper Mode
            </button>
            <button
              type="button"
              onClick={() => onChangeExecutionMode('delta_live')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                executionMode === 'delta_live'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Delta API
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCustomizing((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            Customize Layout
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{isDark ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </div>

      {/* Customize Layout Panel */}
      {customizing && (
        <section className="rounded-xl border border-blue-500/30 bg-white dark:bg-[#111827] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Customize Dashboard Widgets
            </h2>
            <button
              type="button"
              onClick={() => setCustomizing(false)}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
            >
              Done
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {ALL_WIDGETS.map((wid) => {
              const visible = layout.includes(wid);
              const idx = layout.indexOf(wid);
              return (
                <div
                  key={wid}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50"
                >
                  <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={visible}
                      onChange={() => toggleWidget(wid)}
                      className="rounded border-slate-300 dark:border-slate-700"
                    />
                    <span>{WIDGET_LABELS[wid]}</span>
                  </label>
                  {visible && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Move ${WIDGET_LABELS[wid]} up`}
                        disabled={idx === 0}
                        onClick={() => moveWidget(wid, -1)}
                        className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${WIDGET_LABELS[wid]} down`}
                        disabled={idx === layout.length - 1}
                        onClick={() => moveWidget(wid, 1)}
                        className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Net Account Equity</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            ${totalEquity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            Base ${accountEquityUsd.toLocaleString()}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Net P&L (Realized + Open)</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              totalPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatSignedUsd(totalPnl)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            Unrealized {formatSignedUsd(summary.unrealizedPnlUsd)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate & Closed Trades</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {winRatePct}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {closedTrades.length} closed · {openTrades.length} open
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Net Portfolio Delta / Vega</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {summary.netDelta.toFixed(2)} Δ
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            Vega ${summary.netVega.toFixed(1)} · Theta {formatSignedUsd(summary.netTheta, 1)}/d
          </div>
        </div>
      </div>

      {/* Customizable 2-column Widget Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {layout.map((widgetId) => renderWidget(widgetId))}
      </div>
    </div>
  );
}
