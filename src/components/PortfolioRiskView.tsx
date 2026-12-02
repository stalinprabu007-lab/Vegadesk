import { useMemo, useState } from 'react';
import { Check, Download, KeyRound, ShieldAlert } from 'lucide-react';
import { downloadTextFile, tradesToCsv } from '../engine/exportUtils';
import type {
  PortfolioGreeksSummary,
  RiskAlertRecord,
  RiskConfig,
  TradeRecord,
} from '../engine/types';

interface PortfolioRiskViewProps {
  trades: TradeRecord[];
  alerts: RiskAlertRecord[];
  riskConfig: RiskConfig;
  summary: PortfolioGreeksSummary;
  isSignedIn: boolean;
  deltaConnected: boolean;
  deltaBalances: unknown[];
  onClosePosition: (trade: TradeRecord) => Promise<void>;
  onUpdateRiskConfig: (next: RiskConfig) => Promise<void>;
  onAcknowledgeAlert: (alertId: string) => Promise<void>;
  onRunRiskAudit: () => Promise<void>;
  onConnectDelta: (apiKey: string, apiSecret: string) => Promise<void>;
  onDisconnectDelta: () => Promise<void>;
}

export function PortfolioRiskView({
  trades,
  alerts,
  riskConfig,
  summary,
  isSignedIn,
  deltaConnected,
  deltaBalances,
  onClosePosition,
  onUpdateRiskConfig,
  onAcknowledgeAlert,
  onRunRiskAudit,
  onConnectDelta,
  onDisconnectDelta,
}: PortfolioRiskViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'CLOSED'>('ALL');
  const [localRisk, setLocalRisk] = useState<RiskConfig>(riskConfig);
  const [riskSavedMsg, setRiskSavedMsg] = useState<string | null>(null);

  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [deltaStatus, setDeltaStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [connectingDelta, setConnectingDelta] = useState(false);

  const openPositions = useMemo(() => trades.filter((t) => t.status === 'OPEN'), [trades]);

  const filteredTrades = useMemo(() => {
    return trades.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        return (
          t.symbol.toLowerCase().includes(q) ||
          t.strategyName.toLowerCase().includes(q) ||
          t.source.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [trades, statusFilter, searchTerm]);

  const handleSaveRisk = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateRiskConfig(localRisk);
    setRiskSavedMsg('Risk management thresholds updated.');
  };

  const handleToggleKillSwitch = async () => {
    const next = { ...riskConfig, killSwitchActive: !riskConfig.killSwitchActive };
    setLocalRisk(next);
    await onUpdateRiskConfig(next);
  };

  const handleConnectDeltaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim() || !apiSecret.trim()) return;
    setConnectingDelta(true);
    setDeltaStatus(null);
    try {
      await onConnectDelta(apiKey.trim(), apiSecret.trim());
      setApiKey('');
      setApiSecret('');
      setDeltaStatus({ ok: true, msg: 'Delta Exchange API authenticated in server session memory.' });
    } catch (err) {
      setDeltaStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Unable to authenticate Delta API keys.',
      });
    } finally {
      setConnectingDelta(false);
    }
  };

  const handleExportTradesCsv = () => {
    downloadTextFile('vegadesk-trade-history.csv', tradesToCsv(filteredTrades), 'text/csv;charset=utf-8');
  };

  const handleExportTradesJson = () => {
    downloadTextFile(
      'vegadesk-trade-history.json',
      JSON.stringify(filteredTrades, null, 2),
      'application/json'
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Portfolio, Risk Guardrails & Delta API
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Monitor live Greeks, configure automated loss/exposure limits, export historical logs, and link Delta Exchange.
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleKillSwitch}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            riskConfig.killSwitchActive
              ? 'bg-rose-600 text-white hover:bg-rose-700'
              : 'border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20'
          }`}
        >
          <ShieldAlert className="w-4 h-4" aria-hidden="true" />
          {riskConfig.killSwitchActive ? 'Kill Switch Active (Click to Resume)' : 'Engage Kill Switch'}
        </button>
      </div>

      {/* Open Positions */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Open Option Positions ({openPositions.length})
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Net Δ {summary.netDelta.toFixed(3)} · Margin {summary.marginUtilizationPct}%
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/40">
                <th className="py-2.5 px-3 text-left font-medium">Symbol</th>
                <th className="py-2.5 px-3 text-left font-medium">Side</th>
                <th className="py-2.5 px-3 text-right font-medium">Qty</th>
                <th className="py-2.5 px-3 text-right font-medium">Entry</th>
                <th className="py-2.5 px-3 text-right font-medium">Delta</th>
                <th className="py-2.5 px-3 text-right font-medium">IV%</th>
                <th className="py-2.5 px-3 text-right font-medium">Unrealized P&L</th>
                <th className="py-2.5 px-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {openPositions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500 font-sans">
                    No open positions. Place an order from Terminal to track live Greeks here.
                  </td>
                </tr>
              ) : (
                openPositions.map((pos) => (
                  <tr key={pos.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                      {pos.symbol}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{pos.side}</td>
                    <td className="py-2.5 px-3 text-right">{pos.qty}</td>
                    <td className="py-2.5 px-3 text-right">${pos.entryPrice.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right">{pos.delta.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right">{pos.iv.toFixed(1)}%</td>
                    <td
                      className={`py-2.5 px-3 text-right ${
                        pos.pnlUsd >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {pos.pnlUsd >= 0 ? '+' : ''}${pos.pnlUsd.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onClosePosition(pos)}
                        className="px-2.5 py-1 text-xs font-sans font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        Close
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Risk Rules & Automated Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveRisk}
          className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Automated Risk Rules
            </h2>
            <button
              type="button"
              onClick={onRunRiskAudit}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
            >
              Run Risk Check
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="risk-loss" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Max Daily Loss ($)
              </label>
              <input
                id="risk-loss"
                type="number"
                min="50"
                value={localRisk.maxDailyLossUsd}
                onChange={(e) =>
                  setLocalRisk((p) => ({ ...p, maxDailyLossUsd: Number(e.target.value) || 500 }))
                }
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="risk-delta" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Max Portfolio |Delta|
              </label>
              <input
                id="risk-delta"
                type="number"
                step="0.1"
                min="0.1"
                value={localRisk.maxDeltaExposure}
                onChange={(e) =>
                  setLocalRisk((p) => ({ ...p, maxDeltaExposure: Number(e.target.value) || 1 }))
                }
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="risk-vega" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Max Vega Exposure ($)
              </label>
              <input
                id="risk-vega"
                type="number"
                min="10"
                value={localRisk.maxVegaExposure}
                onChange={(e) =>
                  setLocalRisk((p) => ({ ...p, maxVegaExposure: Number(e.target.value) || 100 }))
                }
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="risk-margin" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Margin Warn (%)
              </label>
              <input
                id="risk-margin"
                type="number"
                min="10"
                max="99"
                value={localRisk.marginWarnPct}
                onChange={(e) =>
                  setLocalRisk((p) => ({ ...p, marginWarnPct: Number(e.target.value) || 75 }))
                }
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2 px-4 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
          >
            Save Risk Thresholds
          </button>

          {riskSavedMsg && (
            <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400">
              {riskSavedMsg}
            </p>
          )}
        </form>

        {/* Risk Alerts Feed */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Risk Alert Stream ({alerts.length})
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
            {alerts.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 dark:text-slate-400">
                All portfolio exposure metrics are within configured limits.
              </p>
            ) : (
              alerts.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-mono font-semibold ${
                          a.severity === 'CRITICAL'
                            ? 'text-rose-600 dark:text-rose-400'
                            : a.severity === 'WARNING'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {a.severity}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">·</span>
                      <span className="font-mono text-slate-500 dark:text-slate-400">{a.ruleType}</span>
                    </div>
                    <p className="text-xs text-slate-800 dark:text-slate-200 mt-0.5">{a.message}</p>
                  </div>

                  {!a.acknowledged ? (
                    <button
                      type="button"
                      onClick={() => onAcknowledgeAlert(a.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                    >
                      <Check className="w-3 h-3" aria-hidden="true" />
                      Ack
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400 shrink-0">Acknowledged</span>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Delta Exchange API Connection */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Delta Exchange API Integration
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {deltaConnected ? 'Authenticated on Server' : 'Not Linked (Paper Engine Active)'}
          </span>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          API credentials are transmitted over HTTPS and held strictly in server session memory for HMAC-SHA256 order signing—never saved in browser storage.
        </p>

        {deltaConnected ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-700 dark:text-slate-300 font-mono">
              Wallet Assets Synced: {deltaBalances.length}
            </div>
            <button
              type="button"
              onClick={onDisconnectDelta}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
            >
              Disconnect Delta Session
            </button>
          </div>
        ) : (
          <form onSubmit={handleConnectDeltaSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label htmlFor="delta-key" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Delta API Key
              </label>
              <input
                id="delta-key"
                type="text"
                autoComplete="off"
                placeholder="Enter Delta API Key"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="delta-secret" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Delta API Secret
              </label>
              <input
                id="delta-secret"
                type="password"
                autoComplete="off"
                placeholder="Enter Delta API Secret"
                value={apiSecret}
                onChange={(e) => setApiSecret(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={connectingDelta || !isSignedIn}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {!isSignedIn
                ? 'Sign In to Link Key'
                : connectingDelta
                  ? 'Verifying...'
                  : 'Verify & Link Delta API'}
            </button>
          </form>
        )}

        {deltaStatus && (
          <p
            role="status"
            className={`text-xs ${
              deltaStatus.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {deltaStatus.msg}
          </p>
        )}
      </section>

      {/* Historical Trade Execution Log + Export */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Trade Execution Ledger ({filteredTrades.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Filter trade history"
              placeholder="Search symbol or strategy..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <select
              aria-label="Filter trade status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'OPEN' | 'CLOSED')}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">All Statuses</option>
              <option value="OPEN">Open</option>
              <option value="CLOSED">Closed</option>
            </select>
            <button
              type="button"
              onClick={handleExportTradesCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportTradesJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              JSON
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/40">
                <th className="py-2.5 px-3 text-left font-medium">Time</th>
                <th className="py-2.5 px-3 text-left font-medium">Contract</th>
                <th className="py-2.5 px-3 text-left font-medium">Side</th>
                <th className="py-2.5 px-3 text-left font-medium">Strategy / Source</th>
                <th className="py-2.5 px-3 text-right font-medium">Entry</th>
                <th className="py-2.5 px-3 text-right font-medium">Exit</th>
                <th className="py-2.5 px-3 text-right font-medium">Net P&L</th>
                <th className="py-2.5 px-3 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredTrades.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">
                    {new Date(t.createdAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                    {t.symbol}
                  </td>
                  <td className="py-2.5 px-3">{t.side} {t.qty}</td>
                  <td className="py-2.5 px-3 font-sans text-slate-600 dark:text-slate-300">
                    {t.strategyName} · {t.source}
                  </td>
                  <td className="py-2.5 px-3 text-right">${t.entryPrice.toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-right">
                    {t.exitPrice > 0 ? `$${t.exitPrice.toFixed(2)}` : '—'}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right ${
                      t.pnlUsd >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {t.pnlUsd >= 0 ? '+' : ''}${t.pnlUsd.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400">
                    {t.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
