import { priceBlackScholes } from './optionsPricing';
import type {
  PortfolioGreeksSummary,
  RiskAlertRecord,
  RiskConfig,
  TradeRecord,
} from './types';

export function computePortfolioSummary(
  trades: TradeRecord[],
  spotByAsset: Record<'BTC' | 'ETH', number>,
  accountEquityUsd = 25000
): PortfolioGreeksSummary {
  let netDelta = 0;
  let netGamma = 0;
  let netTheta = 0;
  let netVega = 0;
  let notionalExposureUsd = 0;
  let unrealizedPnlUsd = 0;
  let realizedPnlUsd = 0;

  for (const t of trades) {
    if (t.status === 'CLOSED') {
      realizedPnlUsd += t.pnlUsd;
      continue;
    }
    if (t.status !== 'OPEN') continue;

    const spot = spotByAsset[t.asset] ?? t.strike;
    const bs = priceBlackScholes({
      spot,
      strike: t.strike,
      timeYears: 7 / 365,
      volatility: Math.max(0.15, t.iv / 100),
      optionType: t.optionType,
    });

    const sign = t.side === 'BUY' ? 1 : -1;
    const contractUnits = t.qty;
    netDelta += sign * bs.greeks.delta * contractUnits;
    netGamma += sign * bs.greeks.gamma * contractUnits;
    netTheta += sign * bs.greeks.theta * contractUnits;
    netVega += sign * bs.greeks.vega * contractUnits;

    notionalExposureUsd += bs.price * contractUnits;
    const markPnl =
      t.side === 'BUY'
        ? (bs.price - t.entryPrice) * contractUnits
        : (t.entryPrice - bs.price) * contractUnits;
    unrealizedPnlUsd += markPnl;
  }

  const marginUtilizationPct = Math.min(
    100,
    Number(((notionalExposureUsd / Math.max(accountEquityUsd, 1)) * 100).toFixed(1))
  );

  return {
    netDelta: Number(netDelta.toFixed(3)),
    netGamma: Number(netGamma.toFixed(5)),
    netTheta: Number(netTheta.toFixed(2)),
    netVega: Number(netVega.toFixed(2)),
    notionalExposureUsd: Number(notionalExposureUsd.toFixed(2)),
    unrealizedPnlUsd: Number(unrealizedPnlUsd.toFixed(2)),
    realizedPnlUsd: Number(realizedPnlUsd.toFixed(2)),
    marginUtilizationPct,
  };
}

export function evaluatePortfolioRisk(
  summary: PortfolioGreeksSummary,
  riskConfig: RiskConfig,
  ownerId: string,
  maxObservedIv = 58
): Omit<RiskAlertRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>[] {
  const alerts: Omit<RiskAlertRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>[] = [];
  const totalDayPnl = summary.realizedPnlUsd + summary.unrealizedPnlUsd;

  if (totalDayPnl <= -Math.abs(riskConfig.maxDailyLossUsd)) {
    alerts.push({
      ownerId,
      severity: 'CRITICAL',
      ruleType: 'DAILY_LOSS',
      message: `Daily loss limit breached ($${Math.abs(totalDayPnl).toFixed(0)} >= $${riskConfig.maxDailyLossUsd})`,
      metricValue: Number(Math.abs(totalDayPnl).toFixed(2)),
      thresholdValue: riskConfig.maxDailyLossUsd,
      acknowledged: false,
    });
  }

  if (Math.abs(summary.netDelta) > riskConfig.maxDeltaExposure) {
    alerts.push({
      ownerId,
      severity: 'WARNING',
      ruleType: 'DELTA_CAP',
      message: `Net portfolio Delta (${summary.netDelta.toFixed(2)}) exceeds cap (${riskConfig.maxDeltaExposure})`,
      metricValue: Number(Math.abs(summary.netDelta).toFixed(3)),
      thresholdValue: riskConfig.maxDeltaExposure,
      acknowledged: false,
    });
  }

  if (Math.abs(summary.netVega) > riskConfig.maxVegaExposure) {
    alerts.push({
      ownerId,
      severity: 'WARNING',
      ruleType: 'VEGA_CAP',
      message: `Net Vega exposure ($${Math.abs(summary.netVega).toFixed(0)}) exceeds limit ($${riskConfig.maxVegaExposure})`,
      metricValue: Number(Math.abs(summary.netVega).toFixed(2)),
      thresholdValue: riskConfig.maxVegaExposure,
      acknowledged: false,
    });
  }

  if (summary.marginUtilizationPct >= riskConfig.marginWarnPct) {
    alerts.push({
      ownerId,
      severity: summary.marginUtilizationPct >= 90 ? 'CRITICAL' : 'WARNING',
      ruleType: 'MARGIN_WARN',
      message: `Margin utilization at ${summary.marginUtilizationPct}% (threshold ${riskConfig.marginWarnPct}%)`,
      metricValue: summary.marginUtilizationPct,
      thresholdValue: riskConfig.marginWarnPct,
      acknowledged: false,
    });
  }

  if (maxObservedIv >= 85) {
    alerts.push({
      ownerId,
      severity: 'INFO',
      ruleType: 'IV_SPIKE',
      message: `Elevated Implied Volatility regime detected (${maxObservedIv.toFixed(1)}% IV)`,
      metricValue: Number(maxObservedIv.toFixed(2)),
      thresholdValue: 85,
      acknowledged: false,
    });
  }

  return alerts;
}
