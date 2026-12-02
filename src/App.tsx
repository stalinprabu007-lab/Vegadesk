import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { BacktestLab } from './components/BacktestLab';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OptionsChainPanel } from './components/OptionsChainPanel';
import { OrderTicket } from './components/OrderTicket';
import { OverviewDashboard } from './components/OverviewDashboard';
import { PortfolioRiskView } from './components/PortfolioRiskView';
import { StrategyBuilder } from './components/StrategyBuilder';
import { TechnicalChart } from './components/TechnicalChart';
import { TopNav } from './components/TopNav';
import type { NavTab } from './components/TopNav';
import { generateSyntheticOptionChain, priceBlackScholes } from './engine/optionsPricing';
import { computePortfolioSummary, evaluatePortfolioRisk } from './engine/riskManager';
import {
  createSeedAlerts,
  createSeedStrategies,
  createSeedTrades,
  DEFAULT_DASHBOARD_LAYOUT,
  DEFAULT_RISK_CONFIG,
  generateDeterministicCandles,
} from './engine/seedData';
import type {
  AssetSymbol,
  BacktestResult,
  Candle,
  DashboardWidgetId,
  OptionContract,
  OrderSide,
  RiskAlertRecord,
  RiskConfig,
  StrategyConfig,
  Timeframe,
  TradeRecord,
} from './engine/types';
import {
  acknowledgeCloudAlert,
  closeCloudTrade,
  deleteCloudStrategy,
  ensureCloudUserProfile,
  saveCloudAlert,
  saveCloudBacktest,
  saveCloudStrategy,
  saveCloudTrade,
  subscribeUserAlerts,
  subscribeUserBacktests,
  subscribeUserStrategies,
  subscribeUserTrades,
  updateCloudStrategyStatus,
  updateCloudUserPrefs,
} from './firebase/cloudSync';
import type { SavedBacktestSummary } from './firebase/cloudSync';
import { auth, googleProvider } from './firebase/config';

const ACCOUNT_BASE_EQUITY = 25000;

function VegaDeskWorkspace() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [isDark, setIsDark] = useState<boolean>(true);
  const [executionMode, setExecutionMode] = useState<'paper' | 'delta_live'>('paper');
  const [dashboardLayout, setDashboardLayout] = useState<DashboardWidgetId[]>(DEFAULT_DASHBOARD_LAYOUT);
  const [riskConfig, setRiskConfig] = useState<RiskConfig>(DEFAULT_RISK_CONFIG);

  // Firebase Auth & Cloud Sync state
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authBanner, setAuthBanner] = useState<string | null>(null);

  // Market data state
  const [activeAsset, setActiveAsset] = useState<AssetSymbol>('BTC');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [feedSource, setFeedSource] = useState<'delta_live' | 'synthetic_fallback'>('synthetic_fallback');
  const [candlesByAsset, setCandlesByAsset] = useState<Record<AssetSymbol, Candle[]>>(() => ({
    BTC: generateDeterministicCandles('BTC', '15m', 140, 96400),
    ETH: generateDeterministicCandles('ETH', '15m', 140, 3420),
  }));
  const [spotByAsset, setSpotByAsset] = useState<Record<AssetSymbol, number>>({
    BTC: 96400,
    ETH: 3420,
  });
  const [contractsByAsset, setContractsByAsset] = useState<Record<AssetSymbol, OptionContract[]>>(() => ({
    BTC: generateSyntheticOptionChain('BTC', 96400),
    ETH: generateSyntheticOptionChain('ETH', 3420, 62),
  }));
  const [selectedContract, setSelectedContract] = useState<OptionContract | null>(null);

  // Trading state (seeded in guest mode, live-synced when signed in)
  const [strategies, setStrategies] = useState<StrategyConfig[]>(() => createSeedStrategies('guest'));
  const [trades, setTrades] = useState<TradeRecord[]>(() => createSeedTrades('guest', 96400, 3420));
  const [alerts, setAlerts] = useState<RiskAlertRecord[]>(() => createSeedAlerts('guest'));
  const [savedBacktests, setSavedBacktests] = useState<SavedBacktestSummary[]>([]);

  // Delta API session state
  const [deltaConnected, setDeltaConnected] = useState(false);
  const [deltaBalances, setDeltaBalances] = useState<unknown[]>([]);

  // Apply dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  // Auth listener + Firestore subscriptions
  useEffect(() => {
    let unsubStrats: (() => void) | undefined;
    let unsubTrades: (() => void) | undefined;
    let unsubAlerts: (() => void) | undefined;
    let unsubBacktests: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      unsubStrats?.();
      unsubTrades?.();
      unsubAlerts?.();
      unsubBacktests?.();

      setUser(nextUser);
      if (!nextUser) {
        setStrategies(createSeedStrategies('guest'));
        setTrades(createSeedTrades('guest', spotByAsset.BTC, spotByAsset.ETH));
        setAlerts(createSeedAlerts('guest'));
        setSavedBacktests([]);
        return;
      }

      try {
        const profile = await ensureCloudUserProfile(
          nextUser.uid,
          nextUser.displayName || 'Trader',
          nextUser.email
        );
        setIsDark(profile.theme === 'dark');
        setExecutionMode(profile.executionMode);
        setDashboardLayout(profile.dashboardLayout);
        setRiskConfig(profile.riskConfig);

        unsubStrats = subscribeUserStrategies(nextUser.uid, setStrategies);
        unsubTrades = subscribeUserTrades(nextUser.uid, setTrades);
        unsubAlerts = subscribeUserAlerts(nextUser.uid, setAlerts);
        unsubBacktests = subscribeUserBacktests(nextUser.uid, setSavedBacktests);
      } catch (err) {
        setAuthBanner(err instanceof Error ? err.message : 'Unable to sync profile.');
      }
    });

    return () => {
      unsubAuth();
      unsubStrats?.();
      unsubTrades?.();
      unsubAlerts?.();
      unsubBacktests?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch Delta market candles & options chain
  const fetchMarketData = useCallback(
    async (asset: AssetSymbol, tf: Timeframe) => {
      try {
        const [candleRes, chainRes] = await Promise.all([
          fetch(`/api/delta/candles?asset=${asset}&resolution=${tf}&limit=140`),
          fetch(`/api/delta/options-chain?asset=${asset}`),
        ]);

        if (candleRes.ok) {
          const cData = (await candleRes.json()) as {
            source: 'delta_live' | 'synthetic_fallback';
            candles: Candle[];
          };
          if (Array.isArray(cData.candles) && cData.candles.length > 0) {
            setFeedSource(cData.source);
            setCandlesByAsset((prev) => ({ ...prev, [asset]: cData.candles }));
          }
        }

        if (chainRes.ok) {
          const oData = (await chainRes.json()) as {
            source: 'delta_live' | 'synthetic_fallback';
            spotPrice: number;
            contracts: OptionContract[];
          };
          const spot = oData.spotPrice || (asset === 'BTC' ? 96400 : 3420);
          setSpotByAsset((prev) => {
            const nextSpot = { ...prev, [asset]: spot };
            if (!user && asset === 'BTC') {
              setTrades((curTrades) => {
                const isUntouchedSeed =
                  curTrades.length === 4 &&
                  curTrades[0]?.id === 'trd-open-btc-call' &&
                  curTrades[0]?.strike === 97000;
                return isUntouchedSeed ? createSeedTrades('guest', spot, nextSpot.ETH) : curTrades;
              });
            }
            return nextSpot;
          });
          const nextContracts =
            Array.isArray(oData.contracts) && oData.contracts.length > 0
              ? oData.contracts
              : generateSyntheticOptionChain(asset, spot, asset === 'BTC' ? 56 : 62);
          setContractsByAsset((prev) => ({ ...prev, [asset]: nextContracts }));
          setSelectedContract((cur) => {
            if (!cur || cur.asset !== asset) return nextContracts[Math.floor(nextContracts.length / 4)] ?? null;
            return nextContracts.find((c) => c.symbol === cur.symbol) ?? cur;
          });
        }
      } catch {
        // Resilient local fallback already populated
      }
    },
    []
  );

  useEffect(() => {
    void fetchMarketData(activeAsset, timeframe);
    const timer = setInterval(() => {
      void fetchMarketData(activeAsset, timeframe);
    }, 15000);
    return () => clearInterval(timer);
  }, [activeAsset, timeframe, fetchMarketData]);

  // Poll Delta health & portfolio if user signed in
  const refreshDeltaPortfolio = useCallback(async (currentUser: User | null) => {
    try {
      const headers: Record<string, string> = {};
      if (currentUser) {
        const token = await currentUser.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch('/api/delta/portfolio', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as { configured: boolean; balances: unknown[] };
      setDeltaConnected(Boolean(data.configured));
      setDeltaBalances(Array.isArray(data.balances) ? data.balances : []);
    } catch {
      // ignore offline probe
    }
  }, []);

  useEffect(() => {
    void refreshDeltaPortfolio(user);
  }, [user, refreshDeltaPortfolio]);

  const portfolioSummary = useMemo(
    () => computePortfolioSummary(trades, spotByAsset, ACCOUNT_BASE_EQUITY),
    [trades, spotByAsset]
  );

  const lastAlertSignatureRef = useRef<string>('');

  // Automated Risk Audit
  const runRiskAudit = useCallback(
    async (forceEmit = false) => {
      const maxIv = Math.max(
        ...(contractsByAsset[activeAsset] || []).map((c) => c.iv),
        58
      );
      const ownerId = user?.uid || 'guest';
      const triggered = evaluatePortfolioRisk(portfolioSummary, riskConfig, ownerId, maxIv);
      const sig = triggered.map((t) => t.ruleType).sort().join('|');
      if (!forceEmit && (!sig || sig === lastAlertSignatureRef.current)) return;
      lastAlertSignatureRef.current = sig;

      for (const item of triggered) {
        const record: RiskAlertRecord = {
          ...item,
          id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        };
        if (user) {
          await saveCloudAlert(user.uid, record);
        } else {
          setAlerts((prev) => [record, ...prev.slice(0, 24)]);
        }
      }
    },
    [contractsByAsset, activeAsset, user, portfolioSummary, riskConfig]
  );

  useEffect(() => {
    void runRiskAudit(false);
  }, [runRiskAudit]);

  // Handlers
  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthBanner(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthBanner(err instanceof Error ? err.message : 'Google sign-in cancelled or failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleToggleTheme = async () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    if (user) {
      await updateCloudUserPrefs(user.uid, { theme: nextDark ? 'dark' : 'light' });
    }
  };

  const handleChangeExecutionMode = async (mode: 'paper' | 'delta_live') => {
    setExecutionMode(mode);
    if (user) {
      await updateCloudUserPrefs(user.uid, { executionMode: mode });
    }
  };

  const handleUpdateLayout = async (next: DashboardWidgetId[]) => {
    setDashboardLayout(next);
    if (user) {
      await updateCloudUserPrefs(user.uid, { dashboardLayout: next });
    }
  };

  const handleUpdateRiskConfig = async (next: RiskConfig) => {
    setRiskConfig(next);
    if (user) {
      await updateCloudUserPrefs(user.uid, { riskConfig: next });
    }
    if (next.killSwitchActive && !riskConfig.killSwitchActive) {
      const alert: RiskAlertRecord = {
        id: `alert-ks-${Date.now()}`,
        ownerId: user?.uid || 'guest',
        severity: 'CRITICAL',
        ruleType: 'KILL_SWITCH',
        message: 'Operator engaged global kill switch — all automated executions halted',
        metricValue: 1,
        thresholdValue: 1,
        acknowledged: false,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
      if (user) await saveCloudAlert(user.uid, alert);
      else setAlerts((prev) => [alert, ...prev]);
    }
  };

  const handlePlaceOrder = async (params: {
    contract: OptionContract;
    side: OrderSide;
    qty: number;
    orderType: 'market_order' | 'limit_order';
    limitPrice: number;
  }) => {
    const { contract, side, qty, orderType, limitPrice } = params;
    let source: TradeRecord['source'] = 'MANUAL';

    if (executionMode === 'delta_live' && deltaConnected) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        headers.Authorization = `Bearer ${await user.getIdToken()}`;
      }
      const res = await fetch('/api/delta/order', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          productId: contract.productId,
          symbol: contract.symbol,
          side: side.toLowerCase(),
          size: qty,
          orderType,
          limitPrice,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json()) as { error?: string };
        throw new Error(errBody.error || 'Delta live order rejected.');
      }
      source = 'DELTA_API';
    }

    const fillPrice = limitPrice > 0 ? limitPrice : side === 'BUY' ? contract.ask : contract.bid;
    const feeUsd = Number((fillPrice * qty * 0.0005).toFixed(2));
    const trade: TradeRecord = {
      id: `trd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerId: user?.uid || 'guest',
      symbol: contract.symbol,
      asset: contract.asset,
      optionType: contract.optionType,
      side,
      strike: contract.strike,
      expiry: contract.expiry,
      qty,
      entryPrice: fillPrice,
      exitPrice: 0,
      pnlUsd: Number((-feeUsd).toFixed(2)),
      feeUsd,
      delta: contract.greeks.delta,
      iv: contract.iv,
      source,
      strategyName: 'Manual Terminal Ticket',
      status: 'OPEN',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };

    if (user) {
      await saveCloudTrade(user.uid, trade);
    } else {
      setTrades((prev) => [trade, ...prev]);
    }
  };

  const handleClosePosition = async (trade: TradeRecord) => {
    const spot = spotByAsset[trade.asset] ?? trade.strike;
    const bs = priceBlackScholes({
      spot,
      strike: trade.strike,
      timeYears: 7 / 365,
      volatility: Math.max(0.2, trade.iv / 100),
      optionType: trade.optionType,
    });
    const exitPrice = Number(bs.price.toFixed(2));
    const exitFee = Number((exitPrice * trade.qty * 0.0005).toFixed(2));
    const totalFee = Number((trade.feeUsd + exitFee).toFixed(2));
    const gross =
      trade.side === 'BUY'
        ? (exitPrice - trade.entryPrice) * trade.qty
        : (trade.entryPrice - exitPrice) * trade.qty;
    const pnlUsd = Number((gross - totalFee).toFixed(2));

    if (user) {
      await closeCloudTrade(trade.id, exitPrice, pnlUsd, totalFee);
    } else {
      setTrades((prev) =>
        prev.map((t) =>
          t.id === trade.id
            ? { ...t, exitPrice, pnlUsd, feeUsd: totalFee, status: 'CLOSED', updatedAtMs: Date.now() }
            : t
        )
      );
    }
  };

  const handleCreateStrategy = async (
    draft: Omit<StrategyConfig, 'id' | 'ownerId' | 'createdAtMs' | 'updatedAtMs'>
  ) => {
    const record: StrategyConfig = {
      ...draft,
      id: `strat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerId: user?.uid || 'guest',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
    if (user) {
      await saveCloudStrategy(user.uid, record);
    } else {
      setStrategies((prev) => [record, ...prev]);
    }
  };

  const handleToggleStrategyStatus = async (strategy: StrategyConfig) => {
    const nextStatus: StrategyConfig['status'] =
      strategy.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    if (user) {
      await updateCloudStrategyStatus(strategy.id, nextStatus);
    } else {
      setStrategies((prev) =>
        prev.map((s) =>
          s.id === strategy.id ? { ...s, status: nextStatus, updatedAtMs: Date.now() } : s
        )
      );
    }
  };

  const handleDeleteStrategy = async (strategyId: string) => {
    if (user) {
      await deleteCloudStrategy(strategyId);
    } else {
      setStrategies((prev) => prev.filter((s) => s.id !== strategyId));
    }
  };

  const handleExecuteSignalTrade = async (
    strategy: StrategyConfig,
    contract: OptionContract,
    side: OrderSide,
    reason: string
  ) => {
    const fillPrice = side === 'BUY' ? contract.ask : contract.bid;
    const qty = Number((strategy.lotSize * (strategy.asset === 'BTC' ? 0.1 : 1)).toFixed(2));
    const feeUsd = Number((fillPrice * qty * 0.0005).toFixed(2));
    const trade: TradeRecord = {
      id: `trd-algo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerId: user?.uid || 'guest',
      symbol: contract.symbol,
      asset: contract.asset,
      optionType: contract.optionType,
      side,
      strike: contract.strike,
      expiry: contract.expiry,
      qty,
      entryPrice: fillPrice,
      exitPrice: 0,
      pnlUsd: Number((-feeUsd).toFixed(2)),
      feeUsd,
      delta: contract.greeks.delta,
      iv: contract.iv,
      source: 'ALGO',
      strategyName: strategy.name,
      status: 'OPEN',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };

    if (user) {
      await saveCloudTrade(user.uid, trade);
    } else {
      setTrades((prev) => [trade, ...prev]);
      setStrategies((prev) =>
        prev.map((s) =>
          s.id === strategy.id
            ? {
                ...s,
                signalsCount: s.signalsCount + 1,
                lastSignal: reason.slice(0, 110),
                updatedAtMs: Date.now(),
              }
            : s
        )
      );
    }
  };

  const handleSaveBacktest = async (result: BacktestResult) => {
    if (user) {
      await saveCloudBacktest(user.uid, result);
    } else {
      setSavedBacktests((prev) => [
        {
          id: result.id,
          strategyName: result.config.strategyName,
          asset: result.config.asset,
          timeframe: result.config.timeframe,
          initialCapital: result.config.initialCapital,
          finalEquity: result.finalEquity,
          netReturnPct: result.netReturnPct,
          sharpeRatio: result.sharpeRatio,
          maxDrawdownPct: result.maxDrawdownPct,
          winRatePct: result.winRatePct,
          profitFactor: result.profitFactor,
          totalTrades: result.totalTrades,
          createdAtMs: result.createdAtMs,
        },
        ...prev,
      ]);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    if (user) {
      await acknowledgeCloudAlert(alertId);
    } else {
      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a))
      );
    }
  };

  const handleConnectDelta = async (apiKey: string, apiSecret: string) => {
    if (!user) {
      throw new Error('Please sign in with Google before linking Delta API keys.');
    }
    const token = await user.getIdToken();
    const res = await fetch('/api/delta/credentials', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ apiKey, apiSecret }),
    });
    const data = (await res.json()) as { error?: string; connected?: boolean };
    if (!res.ok) {
      throw new Error(data.error || 'Delta API key verification failed.');
    }
    await refreshDeltaPortfolio(user);
  };

  const handleDisconnectDelta = async () => {
    if (!user) return;
    const token = await user.getIdToken();
    await fetch('/api/delta/credentials', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    setDeltaConnected(false);
    setDeltaBalances([]);
  };

  const unreadAlertsCount = useMemo(
    () => alerts.filter((a) => !a.acknowledged).length,
    [alerts]
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 pb-20 md:pb-10">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        authLoading={authLoading}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        unreadAlertsCount={unreadAlertsCount}
      />

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {authBanner && (
          <div
            role="alert"
            className="px-4 py-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2"
          >
            <span>{authBanner}</span>
            <button
              type="button"
              onClick={() => setAuthBanner(null)}
              className="underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'overview' && (
          <OverviewDashboard
            accountEquityUsd={ACCOUNT_BASE_EQUITY}
            summary={portfolioSummary}
            strategies={strategies}
            trades={trades}
            alerts={alerts}
            riskConfig={riskConfig}
            layout={dashboardLayout}
            onUpdateLayout={handleUpdateLayout}
            isDark={isDark}
            onToggleTheme={handleToggleTheme}
            executionMode={executionMode}
            onChangeExecutionMode={handleChangeExecutionMode}
            onNavigate={setActiveTab}
            isSynced={Boolean(user)}
            deltaConnected={deltaConnected}
          />
        )}

        {activeTab === 'terminal' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <div className="xl:col-span-8">
                <TechnicalChart
                  asset={activeAsset}
                  timeframe={timeframe}
                  candles={candlesByAsset[activeAsset] || []}
                  isDark={isDark}
                  onAssetChange={setActiveAsset}
                  onTimeframeChange={setTimeframe}
                  feedSource={feedSource}
                />
              </div>
              <div className="xl:col-span-4">
                <OrderTicket
                  contract={selectedContract}
                  spotPrice={spotByAsset[activeAsset]}
                  executionMode={executionMode}
                  killSwitchActive={riskConfig.killSwitchActive}
                  deltaConfigured={deltaConnected}
                  onPlaceOrder={handlePlaceOrder}
                />
              </div>
            </div>

            <OptionsChainPanel
              asset={activeAsset}
              spotPrice={spotByAsset[activeAsset]}
              contracts={contractsByAsset[activeAsset] || []}
              selectedSymbol={selectedContract?.symbol ?? null}
              onSelectContract={setSelectedContract}
            />
          </div>
        )}

        {activeTab === 'strategies' && (
          <StrategyBuilder
            strategies={strategies}
            candlesByAsset={candlesByAsset}
            contractsByAsset={contractsByAsset}
            killSwitchActive={riskConfig.killSwitchActive}
            onCreateStrategy={handleCreateStrategy}
            onToggleStatus={handleToggleStrategyStatus}
            onDeleteStrategy={handleDeleteStrategy}
            onExecuteSignalTrade={handleExecuteSignalTrade}
          />
        )}

        {activeTab === 'backtest' && (
          <BacktestLab
            candlesByAsset={candlesByAsset}
            savedBacktests={savedBacktests}
            isSignedIn={Boolean(user)}
            onSaveBacktest={handleSaveBacktest}
          />
        )}

        {activeTab === 'portfolio' && (
          <PortfolioRiskView
            trades={trades}
            alerts={alerts}
            riskConfig={riskConfig}
            summary={portfolioSummary}
            isSignedIn={Boolean(user)}
            deltaConnected={deltaConnected}
            deltaBalances={deltaBalances}
            onClosePosition={handleClosePosition}
            onUpdateRiskConfig={handleUpdateRiskConfig}
            onAcknowledgeAlert={handleAcknowledgeAlert}
            onRunRiskAudit={() => runRiskAudit(true)}
            onConnectDelta={handleConnectDelta}
            onDisconnectDelta={handleDisconnectDelta}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <VegaDeskWorkspace />
    </ErrorBoundary>
  );
}
