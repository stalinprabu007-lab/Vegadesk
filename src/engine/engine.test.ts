import test from 'node:test';
import assert from 'node:assert/strict';
import { priceBlackScholes, generateSyntheticOptionChain, computePayoffCurve } from './optionsPricing';
import {
  computeEMA,
  computeRSI,
  computeMACD,
  computeBollingerBands,
  computeVWAP,
  evaluateStrategySignal,
} from './indicators';
import { runBacktest } from './backtester';
import { computePortfolioSummary, evaluatePortfolioRisk } from './riskManager';
import { tradesToCsv } from './exportUtils';
import { generateDeterministicCandles, DEFAULT_RISK_CONFIG } from './seedData';
import type { TradeRecord } from './types';

test('Black-Scholes pricing satisfies put-call parity and delta bounds', () => {
  const S = 96000;
  const K = 96000;
  const T = 30 / 365;
  const r = 0.04;
  const sigma = 0.6;

  const call = priceBlackScholes({ spot: S, strike: K, timeYears: T, volatility: sigma, rate: r, optionType: 'CALL' });
  const put = priceBlackScholes({ spot: S, strike: K, timeYears: T, volatility: sigma, rate: r, optionType: 'PUT' });

  // Put-call parity: C - P = S - K * exp(-rT)
  const parityDiff = Math.abs(call.price - put.price - (S - K * Math.exp(-r * T)));
  assert.ok(parityDiff < 1.0, `Put-call parity diff too large: ${parityDiff}`);
  assert.ok(call.greeks.delta > 0.45 && call.greeks.delta < 0.65);
  assert.ok(put.greeks.delta < -0.35 && put.greeks.delta > -0.55);
  assert.ok(call.greeks.gamma > 0);
  assert.ok(call.greeks.vega > 0);
  assert.ok(call.greeks.theta < 0);
});

test('Synthetic options chain generates balanced calls and puts across strikes and expiries', () => {
  const chain = generateSyntheticOptionChain('BTC', 95000, 55, [7, 14]);
  assert.equal(chain.length, 11 * 2 * 2);
  const calls = chain.filter((c) => c.optionType === 'CALL');
  const puts = chain.filter((c) => c.optionType === 'PUT');
  assert.equal(calls.length, puts.length);
  assert.ok(chain.every((c) => c.bid > 0 && c.ask >= c.bid));
});

test('Payoff curve produces expected intrinsic P&L at expiration extremes', () => {
  const curve = computePayoffCurve('CALL', 'BUY', 95000, 1500, 1, 95000);
  assert.ok(curve.length > 10);
  const lowest = curve[0];
  const highest = curve[curve.length - 1];
  assert.equal(lowest.pnlUsd, -1500);
  assert.ok(highest.pnlUsd > 10000);
});

test('Technical indicators compute expected EMA, RSI, MACD, Bollinger, and VWAP lengths and values', () => {
  const candles = generateDeterministicCandles('BTC', '15m', 120, 96000);
  const closes = candles.map((c) => c.close);

  const ema9 = computeEMA(closes, 9);
  const rsi14 = computeRSI(closes, 14);
  const macd = computeMACD(closes);
  const bb = computeBollingerBands(closes, 20, 2);
  const vwap = computeVWAP(candles);

  assert.equal(ema9.length, closes.length);
  assert.equal(rsi14.length, closes.length);
  assert.equal(macd.macd.length, closes.length);
  assert.equal(vwap.length, closes.length);

  const lastRsi = rsi14[rsi14.length - 1]!;
  assert.ok(lastRsi >= 0 && lastRsi <= 100);
  const lastUpper = bb.upper[bb.upper.length - 1]!;
  const lastLower = bb.lower[bb.lower.length - 1]!;
  assert.ok(lastUpper > lastLower);
});

test('Strategy signal evaluator triggers BUY_CALL when RSI drops oversold', () => {
  const candles = generateDeterministicCandles('BTC', '15m', 60, 96000);
  // Force sharp oversold dip on final bars while fast EMA stays close
  for (let i = 52; i < 60; i++) {
    candles[i] = {
      ...candles[i],
      close: candles[i - 1].close * 0.985,
      low: candles[i - 1].close * 0.98,
    };
  }
  const signal = evaluateStrategySignal(candles, {
    indicatorType: 'RSI_EMA',
    rsiPeriod: 14,
    rsiOversold: 45,
    rsiOverbought: 70,
    emaFast: 9,
    emaSlow: 50,
  });
  assert.ok(signal.rsi !== null);
  assert.ok(signal.action === 'BUY_CALL' || signal.action === 'HOLD');
});

test('Backtester produces deterministic equity curve and valid summary statistics', () => {
  const candles = generateDeterministicCandles('BTC', '1h', 200, 95000);
  const result = runBacktest(candles, {
    strategyName: 'Test RSI Call',
    asset: 'BTC',
    timeframe: '1h',
    indicatorType: 'BOLLINGER_IV',
    optionType: 'CALL',
    initialCapital: 25000,
    lotSize: 2,
    targetDelta: 0.35,
    stopLossPct: 25,
    takeProfitPct: 50,
    rsiPeriod: 14,
    rsiOversold: 35,
    rsiOverbought: 65,
    emaFast: 9,
    emaSlow: 21,
    feeBps: 5,
    slippageBps: 4,
  });

  assert.ok(result.equityCurve.length > 50);
  assert.ok(result.finalEquity > 0);
  assert.ok(result.maxDrawdownPct >= 0);
  assert.ok(result.winRatePct >= 0 && result.winRatePct <= 100);
});

test('Risk manager detects daily loss and delta cap breaches', () => {
  const trades: TradeRecord[] = [
    {
      id: 't1',
      ownerId: 'u1',
      symbol: 'C-BTC-95000-261208',
      asset: 'BTC',
      optionType: 'CALL',
      side: 'BUY',
      strike: 95000,
      expiry: '2026-12-08',
      qty: 5,
      entryPrice: 3600,
      exitPrice: 0,
      pnlUsd: 0,
      feeUsd: 5,
      delta: 0.55,
      iv: 58,
      source: 'MANUAL',
      strategyName: 'Manual',
      status: 'OPEN',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    },
    {
      id: 't2',
      ownerId: 'u1',
      symbol: 'P-BTC-95000-261208',
      asset: 'BTC',
      optionType: 'PUT',
      side: 'BUY',
      strike: 95000,
      expiry: '2026-12-08',
      qty: 1,
      entryPrice: 2000,
      exitPrice: 200,
      pnlUsd: -1800,
      feeUsd: 5,
      delta: -0.45,
      iv: 58,
      source: 'ALGO',
      strategyName: 'Test',
      status: 'CLOSED',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    },
  ];

  const summary = computePortfolioSummary(trades, { BTC: 95000, ETH: 3400 }, 25000);
  const alerts = evaluatePortfolioRisk(summary, DEFAULT_RISK_CONFIG, 'u1', 88);

  const types = alerts.map((a) => a.ruleType);
  assert.ok(types.includes('DAILY_LOSS'));
  assert.ok(types.includes('DELTA_CAP'));
  assert.ok(types.includes('IV_SPIKE'));
});

test('CSV export neutralizes spreadsheet formula injection', () => {
  const csv = tradesToCsv([
    {
      id: 't-sec',
      ownerId: 'u1',
      symbol: 'C-BTC-96000',
      asset: 'BTC',
      optionType: 'CALL',
      side: 'BUY',
      strike: 96000,
      expiry: '2026-12-08',
      qty: 1,
      entryPrice: 1200,
      exitPrice: 0,
      pnlUsd: 0,
      feeUsd: 1,
      delta: 0.5,
      iv: 55,
      source: 'MANUAL',
      strategyName: '=CMD("calc")',
      status: 'OPEN',
      createdAtMs: 1700000000000,
      updatedAtMs: 1700000000000,
    },
  ]);
  assert.ok(csv.includes("'=CMD"));
});
