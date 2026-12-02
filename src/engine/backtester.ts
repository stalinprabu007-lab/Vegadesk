import { evaluateStrategySignal } from './indicators';
import { priceBlackScholes } from './optionsPricing';
import type {
  BacktestConfig,
  BacktestResult,
  BacktestTrade,
  Candle,
  EquityPoint,
  OptionType,
  OrderSide,
} from './types';

function pickStrikeForDelta(spot: number, asset: 'BTC' | 'ETH', optionType: OptionType, targetDelta: number): number {
  const step = asset === 'BTC' ? 1000 : 50;
  const atm = Math.round(spot / step) * step;
  const offsetSteps = Math.round((0.5 - targetDelta) * 5);
  return optionType === 'CALL'
    ? Math.max(step, atm + offsetSteps * step)
    : Math.max(step, atm - offsetSteps * step);
}

export function runBacktest(candles: Candle[], config: BacktestConfig): BacktestResult {
  const warmup = Math.max(30, config.emaSlow + 2);
  let equity = config.initialCapital;
  let peakEquity = equity;
  let maxDrawdownPct = 0;

  const equityCurve: EquityPoint[] = [];
  const trades: BacktestTrade[] = [];
  const barReturns: number[] = [];

  interface OpenPos {
    id: string;
    entryTime: number;
    symbol: string;
    side: OrderSide;
    optionType: OptionType;
    strike: number;
    entryPrice: number;
    qty: number;
    entryFee: number;
    barsHeld: number;
  }

  let openPos: OpenPos | null = null;
  let totalFeesUsd = 0;
  const feeRate = config.feeBps / 10000;
  const slippageRate = config.slippageBps / 10000;
  const baseVol = config.asset === 'BTC' ? 0.56 : 0.64;

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i];
    const prevEquity = equity;

    if (openPos) {
      openPos.barsHeld += 1;
      const remainingDays = Math.max(1, 14 - openPos.barsHeld * 0.15);
      const bs = priceBlackScholes({
        spot: bar.close,
        strike: openPos.strike,
        timeYears: remainingDays / 365,
        volatility: baseVol,
        optionType: openPos.optionType,
      });

      const markOption = bs.price;
      const rawReturnPct =
        openPos.side === 'BUY'
          ? ((markOption - openPos.entryPrice) / Math.max(openPos.entryPrice, 1e-6)) * 100
          : ((openPos.entryPrice - markOption) / Math.max(openPos.entryPrice, 1e-6)) * 100;

      let exitReason: BacktestTrade['exitReason'] | null = null;
      if (rawReturnPct >= config.takeProfitPct) exitReason = 'TAKE_PROFIT';
      else if (rawReturnPct <= -config.stopLossPct) exitReason = 'STOP_LOSS';
      else if (openPos.barsHeld >= 16 || i === candles.length - 1) {
        exitReason = i === candles.length - 1 ? 'END_OF_TEST' : 'SIGNAL_EXIT';
      }

      if (exitReason) {
        const exitSlippage = openPos.side === 'BUY' ? 1 - slippageRate : 1 + slippageRate;
        const exitPrice = Number((markOption * exitSlippage).toFixed(2));
        const exitFee = Number((exitPrice * openPos.qty * feeRate).toFixed(2));
        const grossPnl =
          openPos.side === 'BUY'
            ? (exitPrice - openPos.entryPrice) * openPos.qty
            : (openPos.entryPrice - exitPrice) * openPos.qty;
        const netPnl = Number((grossPnl - openPos.entryFee - exitFee).toFixed(2));
        const totalTradeFee = Number((openPos.entryFee + exitFee).toFixed(2));

        equity = Math.max(0, Number((equity + netPnl).toFixed(2)));
        totalFeesUsd += totalTradeFee;

        trades.push({
          id: openPos.id,
          entryTime: openPos.entryTime,
          exitTime: bar.time,
          symbol: openPos.symbol,
          side: openPos.side,
          optionType: openPos.optionType,
          strike: openPos.strike,
          entryPrice: openPos.entryPrice,
          exitPrice,
          qty: openPos.qty,
          pnlUsd: netPnl,
          feeUsd: totalTradeFee,
          returnPct: Number(
            ((netPnl / Math.max(openPos.entryPrice * openPos.qty, 1e-6)) * 100).toFixed(2)
          ),
          exitReason,
        });
        openPos = null;
      }
    }

    if (!openPos && i >= warmup && i < candles.length - 2) {
      const windowSlice = candles.slice(Math.max(0, i - 80), i + 1);
      const signal = evaluateStrategySignal(windowSlice, {
        indicatorType: config.indicatorType,
        rsiPeriod: config.rsiPeriod,
        rsiOversold: config.rsiOversold,
        rsiOverbought: config.rsiOverbought,
        emaFast: config.emaFast,
        emaSlow: config.emaSlow,
      });

      if (signal.action !== 'HOLD') {
        const optionType: OptionType =
          signal.action === 'BUY_PUT'
            ? 'PUT'
            : config.optionType === 'PUT'
              ? 'PUT'
              : 'CALL';
        const side: OrderSide = signal.action === 'SELL_STRADDLE' ? 'SELL' : 'BUY';
        const strike = pickStrikeForDelta(bar.close, config.asset, optionType, config.targetDelta);
        const bs = priceBlackScholes({
          spot: bar.close,
          strike,
          timeYears: 14 / 365,
          volatility: baseVol,
          optionType,
        });
        const slipMult = side === 'BUY' ? 1 + slippageRate : 1 - slippageRate;
        const entryPrice = Number((bs.price * slipMult).toFixed(2));
        const contractScale = config.asset === 'BTC' ? 0.05 : 0.5;
        const qty = Number((config.lotSize * contractScale).toFixed(3));
        const entryFee = Number((entryPrice * qty * feeRate).toFixed(2));
        const prefix = optionType === 'CALL' ? 'C' : 'P';

        openPos = {
          id: `bt-${trades.length + 1}`,
          entryTime: bar.time,
          symbol: `${prefix}-${config.asset}-${strike}`,
          side,
          optionType,
          strike,
          entryPrice,
          qty,
          entryFee,
          barsHeld: 0,
        };
      }
    }

    if (equity > peakEquity) peakEquity = equity;
    const ddPct = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    if (i >= warmup) {
      barReturns.push((equity - prevEquity) / Math.max(prevEquity, 1));
      equityCurve.push({
        time: bar.time,
        equity: Number(equity.toFixed(2)),
        drawdownPct: Number(ddPct.toFixed(2)),
      });
    }
  }

  const wins = trades.filter((t) => t.pnlUsd > 0);
  const losses = trades.filter((t) => t.pnlUsd <= 0);
  const grossProfit = wins.reduce((s, t) => s + t.pnlUsd, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnlUsd, 0));

  const meanRet = barReturns.length > 0 ? barReturns.reduce((a, b) => a + b, 0) / barReturns.length : 0;
  const stdRet =
    barReturns.length > 1
      ? Math.sqrt(
          barReturns.reduce((acc, r) => acc + (r - meanRet) ** 2, 0) / (barReturns.length - 1)
        )
      : 0;
  const downsideReturns = barReturns.filter((r) => r < 0);
  const downsideDev =
    downsideReturns.length > 1
      ? Math.sqrt(
          downsideReturns.reduce((acc, r) => acc + r * r, 0) / (downsideReturns.length - 1)
        )
      : 0;

  const annFactor = Math.sqrt(365);
  const sharpeRatio = stdRet > 0 ? Number(((meanRet / stdRet) * annFactor).toFixed(2)) : 0;
  const sortinoRatio = downsideDev > 0 ? Number(((meanRet / downsideDev) * annFactor).toFixed(2)) : sharpeRatio;

  const netReturnPct = Number((((equity - config.initialCapital) / config.initialCapital) * 100).toFixed(2));
  const winRatePct = trades.length > 0 ? Number(((wins.length / trades.length) * 100).toFixed(1)) : 0;
  const profitFactor =
    grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 3.5 : 0;
  const expectancyUsd =
    trades.length > 0
      ? Number((trades.reduce((s, t) => s + t.pnlUsd, 0) / trades.length).toFixed(2))
      : 0;

  return {
    id: `bt-run-${Date.now()}`,
    config,
    finalEquity: Number(equity.toFixed(2)),
    netReturnPct,
    sharpeRatio,
    sortinoRatio,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    winRatePct,
    profitFactor,
    expectancyUsd,
    totalTrades: trades.length,
    totalFeesUsd: Number(totalFeesUsd.toFixed(2)),
    equityCurve,
    trades,
    createdAtMs: Date.now(),
  };
}
