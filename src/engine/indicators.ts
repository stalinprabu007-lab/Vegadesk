import type { Candle, StrategyConfig } from './types';

export function computeSMA(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = Number((sum / period).toFixed(4));
  }
  return out;
}

export function computeEMA(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  let ema = seed / period;
  out[period - 1] = Number(ema.toFixed(4));
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = Number(ema.toFixed(4));
  }
  return out;
}

export function computeRSI(closes: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (period <= 0 || closes.length <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const firstRs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  out[period] = Number((avgLoss === 0 ? 100 : 100 - 100 / (1 + firstRs)).toFixed(2));

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    out[i] = Number(rsi.toFixed(2));
  }

  return out;
}

export interface MACDResult {
  macd: (number | null)[];
  signal: (number | null)[];
  histogram: (number | null)[];
}

export function computeMACD(
  closes: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): MACDResult {
  const fast = computeEMA(closes, fastPeriod);
  const slow = computeEMA(closes, slowPeriod);
  const macd: (number | null)[] = closes.map((_, i) =>
    fast[i] !== null && slow[i] !== null ? Number((fast[i]! - slow[i]!).toFixed(4)) : null
  );

  const validMacd: number[] = [];
  const validIndices: number[] = [];
  macd.forEach((v, idx) => {
    if (v !== null) {
      validMacd.push(v);
      validIndices.push(idx);
    }
  });

  const signalRaw = computeEMA(validMacd, signalPeriod);
  const signal: (number | null)[] = new Array(closes.length).fill(null);
  const histogram: (number | null)[] = new Array(closes.length).fill(null);

  validIndices.forEach((origIdx, j) => {
    if (signalRaw[j] !== null) {
      signal[origIdx] = signalRaw[j];
      histogram[origIdx] = Number((macd[origIdx]! - signalRaw[j]!).toFixed(4));
    }
  });

  return { macd, signal, histogram };
}

export interface BollingerResult {
  upper: (number | null)[];
  middle: (number | null)[];
  lower: (number | null)[];
}

export function computeBollingerBands(
  closes: number[],
  period = 20,
  stdDevMult = 2
): BollingerResult {
  const middle = computeSMA(closes, period);
  const upper: (number | null)[] = new Array(closes.length).fill(null);
  const lower: (number | null)[] = new Array(closes.length).fill(null);

  for (let i = period - 1; i < closes.length; i++) {
    const mean = middle[i];
    if (mean === null) continue;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = closes[j] - mean;
      variance += diff * diff;
    }
    const sd = Math.sqrt(variance / period);
    upper[i] = Number((mean + stdDevMult * sd).toFixed(2));
    lower[i] = Number((mean - stdDevMult * sd).toFixed(2));
  }

  return { upper, middle, lower };
}

export function computeVWAP(candles: Candle[]): number[] {
  let cumPV = 0;
  let cumVol = 0;
  return candles.map((c) => {
    const typical = (c.high + c.low + c.close) / 3;
    const vol = Math.max(c.volume, 1e-6);
    cumPV += typical * vol;
    cumVol += vol;
    return Number((cumPV / cumVol).toFixed(2));
  });
}

export function computeRealizedVolatilityPct(candles: Candle[], window = 20): number {
  if (candles.length < window + 1) return 54;
  const slice = candles.slice(-window - 1);
  const returns: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    returns.push(Math.log(slice[i].close / Math.max(slice[i - 1].close, 1e-6)));
  }
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / Math.max(1, returns.length - 1);
  // Annualize from 1h-equivalent scale
  const annVol = Math.sqrt(variance * 24 * 365) * 100;
  return Number(Math.max(20, Math.min(140, annVol)).toFixed(2));
}

export interface StrategySignal {
  action: 'BUY_CALL' | 'BUY_PUT' | 'SELL_STRADDLE' | 'HOLD';
  reason: string;
  rsi: number | null;
  emaFast: number | null;
  emaSlow: number | null;
  macdHistogram: number | null;
  price: number;
}

export function evaluateStrategySignal(
  candles: Candle[],
  strategy: Pick<
    StrategyConfig,
    'indicatorType' | 'rsiPeriod' | 'rsiOversold' | 'rsiOverbought' | 'emaFast' | 'emaSlow'
  >
): StrategySignal {
  if (candles.length < 30) {
    const lastPrice = candles[candles.length - 1]?.close ?? 0;
    return {
      action: 'HOLD',
      reason: 'Insufficient candle history (< 30 bars)',
      rsi: null,
      emaFast: null,
      emaSlow: null,
      macdHistogram: null,
      price: lastPrice,
    };
  }

  const closes = candles.map((c) => c.close);
  const idx = closes.length - 1;
  const price = closes[idx];
  const rsiArr = computeRSI(closes, strategy.rsiPeriod);
  const emaFastArr = computeEMA(closes, strategy.emaFast);
  const emaSlowArr = computeEMA(closes, strategy.emaSlow);
  const macdRes = computeMACD(closes);
  const bb = computeBollingerBands(closes, 20, 2);

  const rsi = rsiArr[idx];
  const fast = emaFastArr[idx];
  const slow = emaSlowArr[idx];
  const hist = macdRes.histogram[idx];
  const prevHist = macdRes.histogram[idx - 1];
  const upper = bb.upper[idx];
  const lower = bb.lower[idx];

  if (strategy.indicatorType === 'RSI_EMA') {
    if (rsi !== null && fast !== null && slow !== null) {
      if (rsi <= strategy.rsiOversold && fast >= slow * 0.995) {
        return {
          action: 'BUY_CALL',
          reason: `RSI(${rsi}) <= ${strategy.rsiOversold} with EMA${strategy.emaFast} supportive`,
          rsi,
          emaFast: fast,
          emaSlow: slow,
          macdHistogram: hist,
          price,
        };
      }
      if (rsi >= strategy.rsiOverbought && fast <= slow * 1.005) {
        return {
          action: 'BUY_PUT',
          reason: `RSI(${rsi}) >= ${strategy.rsiOverbought} with EMA${strategy.emaFast} weakening`,
          rsi,
          emaFast: fast,
          emaSlow: slow,
          macdHistogram: hist,
          price,
        };
      }
    }
  } else if (strategy.indicatorType === 'BOLLINGER_IV') {
    if (lower !== null && upper !== null) {
      if (price <= lower) {
        return {
          action: 'BUY_CALL',
          reason: `Price ($${price.toFixed(0)}) touched lower Bollinger band ($${lower.toFixed(0)})`,
          rsi,
          emaFast: fast,
          emaSlow: slow,
          macdHistogram: hist,
          price,
        };
      }
      if (price >= upper) {
        return {
          action: 'BUY_PUT',
          reason: `Price ($${price.toFixed(0)}) extended above upper Bollinger band ($${upper.toFixed(0)})`,
          rsi,
          emaFast: fast,
          emaSlow: slow,
          macdHistogram: hist,
          price,
        };
      }
    }
  } else if (strategy.indicatorType === 'MACD_MOMENTUM') {
    if (hist !== null && prevHist !== null) {
      if (prevHist <= 0 && hist > 0 && fast !== null && slow !== null && fast > slow) {
        return {
          action: 'BUY_CALL',
          reason: `MACD histogram flipped bullish (+${hist.toFixed(2)}) above EMA trend`,
          rsi,
          emaFast: fast,
          emaSlow: slow,
          macdHistogram: hist,
          price,
        };
      }
      if (prevHist >= 0 && hist < 0 && fast !== null && slow !== null && fast < slow) {
        return {
          action: 'BUY_PUT',
          reason: `MACD histogram flipped bearish (${hist.toFixed(2)}) below EMA trend`,
          rsi,
          emaFast: fast,
          emaSlow: slow,
          macdHistogram: hist,
          price,
        };
      }
    }
  } else if (strategy.indicatorType === 'DELTA_STRADDLE') {
    const rv = computeRealizedVolatilityPct(candles, 20);
    if (rsi !== null && rsi > 42 && rsi < 58 && rv < 68) {
      return {
        action: 'SELL_STRADDLE',
        reason: `Range-bound RSI(${rsi}) and subdued RV(${rv}%) favor neutral theta capture`,
        rsi,
        emaFast: fast,
        emaSlow: slow,
        macdHistogram: hist,
        price,
      };
    }
  }

  return {
    action: 'HOLD',
    reason: 'No entry threshold triggered on latest closed bar',
    rsi,
    emaFast: fast,
    emaSlow: slow,
    macdHistogram: hist,
    price,
  };
}
