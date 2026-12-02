import type {
  AssetSymbol,
  Candle,
  DashboardWidgetId,
  RiskAlertRecord,
  RiskConfig,
  StrategyConfig,
  Timeframe,
  TradeRecord,
} from './types';

export const DEFAULT_DASHBOARD_LAYOUT: DashboardWidgetId[] = [
  'equity_curve',
  'portfolio_greeks',
  'active_strategies',
  'risk_guardrails',
  'open_positions',
  'recent_trades',
];

export const DEFAULT_RISK_CONFIG: RiskConfig = {
  maxDailyLossUsd: 1500,
  maxDeltaExposure: 1.5,
  maxVegaExposure: 450,
  marginWarnPct: 75,
  killSwitchActive: false,
};

export function timeframeToSeconds(tf: Timeframe): number {
  switch (tf) {
    case '1m':
      return 60;
    case '5m':
      return 300;
    case '15m':
      return 900;
    case '1h':
      return 3600;
    case '4h':
      return 14400;
    case '1d':
      return 86400;
  }
}

export function generateDeterministicCandles(
  asset: AssetSymbol,
  timeframe: Timeframe,
  count = 160,
  anchorSpot?: number
): Candle[] {
  const stepSec = timeframeToSeconds(timeframe);
  const nowSec = Math.floor(Date.now() / 1000);
  const alignedEnd = nowSec - (nowSec % stepSec);
  const basePrice = anchorSpot ?? (asset === 'BTC' ? 96400 : 3420);
  let price = basePrice * 0.96;

  // Deterministic pseudo-random wave + regime shifts for realistic indicators
  const candles: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const t = alignedEnd - (count - 1 - i) * stepSec;
    const wave =
      Math.sin(i * 0.24) * 0.0055 +
      Math.cos(i * 0.09) * 0.0042 +
      Math.sin(i * 0.61) * 0.0021;
    const drift = (basePrice - price) * 0.025;
    const open = price;
    const close = Math.max(10, open * (1 + wave) + drift);
    const wickScale = Math.abs(Math.sin(i * 1.13)) * 0.0045 + 0.0018;
    const high = Math.max(open, close) * (1 + wickScale);
    const low = Math.min(open, close) * (1 - wickScale * 0.9);
    const volume = Number(
      ((asset === 'BTC' ? 180 : 1400) * (0.7 + Math.abs(Math.sin(i * 0.43)) * 1.8)).toFixed(2)
    );

    candles.push({
      time: t,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume,
    });
    price = close;
  }

  return candles;
}

export function createSeedStrategies(ownerId = 'guest'): StrategyConfig[] {
  const now = Date.now();
  return [
    {
      id: 'strat-btc-rsi-ema',
      ownerId,
      name: 'BTC RSI Mean-Reversion Call',
      asset: 'BTC',
      timeframe: '15m',
      indicatorType: 'RSI_EMA',
      optionType: 'CALL',
      targetDelta: 0.35,
      lotSize: 2,
      stopLossPct: 28,
      takeProfitPct: 65,
      rsiPeriod: 14,
      rsiOversold: 34,
      rsiOverbought: 68,
      emaFast: 9,
      emaSlow: 21,
      status: 'ACTIVE',
      signalsCount: 14,
      lastSignal: 'HOLD · RSI 51.4 neutral',
      createdAtMs: now - 86400 * 3 * 1000,
      updatedAtMs: now - 1800 * 1000,
    },
    {
      id: 'strat-eth-bb-iv',
      ownerId,
      name: 'ETH Bollinger Breakout Put/Call',
      asset: 'ETH',
      timeframe: '1h',
      indicatorType: 'BOLLINGER_IV',
      optionType: 'PUT',
      targetDelta: 0.3,
      lotSize: 5,
      stopLossPct: 25,
      takeProfitPct: 55,
      rsiPeriod: 14,
      rsiOversold: 30,
      rsiOverbought: 70,
      emaFast: 9,
      emaSlow: 21,
      status: 'ACTIVE',
      signalsCount: 9,
      lastSignal: 'BUY_PUT · Upper band touch',
      createdAtMs: now - 86400 * 2 * 1000,
      updatedAtMs: now - 3600 * 1000,
    },
    {
      id: 'strat-btc-straddle',
      ownerId,
      name: 'BTC Range Theta Harvester',
      asset: 'BTC',
      timeframe: '4h',
      indicatorType: 'DELTA_STRADDLE',
      optionType: 'STRADDLE',
      targetDelta: 0.5,
      lotSize: 1,
      stopLossPct: 35,
      takeProfitPct: 45,
      rsiPeriod: 14,
      rsiOversold: 35,
      rsiOverbought: 65,
      emaFast: 12,
      emaSlow: 26,
      status: 'PAUSED',
      signalsCount: 5,
      lastSignal: 'PAUSED by operator',
      createdAtMs: now - 86400 * 5 * 1000,
      updatedAtMs: now - 7200 * 1000,
    },
  ];
}

export function createSeedTrades(ownerId = 'guest', btcSpot = 96400, ethSpot = 3420): TradeRecord[] {
  const now = Date.now();
  const nextWeek = new Date(now + 7 * 86400 * 1000).toISOString().slice(0, 10);
  const expCode = nextWeek.replace(/-/g, '').slice(2);
  const btcStrike = Math.round((btcSpot + 1000) / 1000) * 1000;
  const ethStrike = Math.round((ethSpot - 50) / 50) * 50;

  return [
    {
      id: 'trd-open-btc-call',
      ownerId,
      symbol: `C-BTC-${btcStrike}-${expCode}`,
      asset: 'BTC',
      optionType: 'CALL',
      side: 'BUY',
      strike: btcStrike,
      expiry: nextWeek,
      qty: 0.25,
      entryPrice: 2140,
      exitPrice: 0,
      pnlUsd: 162.5,
      feeUsd: 4.85,
      delta: 0.44,
      iv: 56.2,
      source: 'ALGO',
      strategyName: 'BTC RSI Mean-Reversion Call',
      status: 'OPEN',
      createdAtMs: now - 5400 * 1000,
      updatedAtMs: now - 5400 * 1000,
    },
    {
      id: 'trd-open-eth-put',
      ownerId,
      symbol: `P-ETH-${ethStrike}-${expCode}`,
      asset: 'ETH',
      optionType: 'PUT',
      side: 'BUY',
      strike: ethStrike,
      expiry: nextWeek,
      qty: 2.0,
      entryPrice: 118.4,
      exitPrice: 0,
      pnlUsd: -28.6,
      feeUsd: 2.35,
      delta: -0.37,
      iv: 62.8,
      source: 'DELTA_API',
      strategyName: 'ETH Bollinger Breakout Put/Call',
      status: 'OPEN',
      createdAtMs: now - 9200 * 1000,
      updatedAtMs: now - 9200 * 1000,
    },
    {
      id: 'trd-closed-btc-1',
      ownerId,
      symbol: `C-BTC-${btcStrike - 1000}-${expCode}`,
      asset: 'BTC',
      optionType: 'CALL',
      side: 'BUY',
      strike: btcStrike - 1000,
      expiry: nextWeek,
      qty: 0.3,
      entryPrice: 1850,
      exitPrice: 2490,
      pnlUsd: 186.4,
      feeUsd: 5.6,
      delta: 0.51,
      iv: 54.9,
      source: 'ALGO',
      strategyName: 'BTC RSI Mean-Reversion Call',
      status: 'CLOSED',
      createdAtMs: now - 3600 * 14 * 1000,
      updatedAtMs: now - 3600 * 10 * 1000,
    },
    {
      id: 'trd-closed-eth-2',
      ownerId,
      symbol: `P-ETH-${ethStrike + 50}-${expCode}`,
      asset: 'ETH',
      optionType: 'PUT',
      side: 'SELL',
      strike: ethStrike + 50,
      expiry: nextWeek,
      qty: 3.0,
      entryPrice: 144.0,
      exitPrice: 98.5,
      pnlUsd: 132.1,
      feeUsd: 4.4,
      delta: -0.41,
      iv: 64.1,
      source: 'MANUAL',
      strategyName: 'Manual Execution',
      status: 'CLOSED',
      createdAtMs: now - 3600 * 28 * 1000,
      updatedAtMs: now - 3600 * 22 * 1000,
    },
  ];
}

export function createSeedAlerts(ownerId = 'guest'): RiskAlertRecord[] {
  const now = Date.now();
  return [
    {
      id: 'alert-seed-1',
      ownerId,
      severity: 'INFO',
      ruleType: 'IV_SPIKE',
      message: 'ETH 7D implied volatility moved above 62% percentile baseline',
      metricValue: 62.8,
      thresholdValue: 60,
      acknowledged: false,
      createdAtMs: now - 1800 * 1000,
      updatedAtMs: now - 1800 * 1000,
    },
  ];
}
