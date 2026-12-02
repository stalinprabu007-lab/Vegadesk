import type { AssetSymbol, OptionContract, OptionGreeks, OptionType, OrderSide, PayoffPoint } from './types';

const SQRT_2PI = Math.sqrt(2 * Math.PI);

export function normalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

export function normalCdf(x: number): number {
  // Abramowitz & Stegun 7.1.26 rational approximation
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * absX);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

export interface BlackScholesInput {
  spot: number;
  strike: number;
  timeYears: number;
  volatility: number; // decimal, e.g., 0.60 for 60% IV
  rate?: number;
  optionType: OptionType;
}

export interface BlackScholesOutput {
  price: number;
  greeks: OptionGreeks;
}

export function priceBlackScholes({
  spot,
  strike,
  timeYears,
  volatility,
  rate = 0.04,
  optionType,
}: BlackScholesInput): BlackScholesOutput {
  const S = Math.max(spot, 1e-6);
  const K = Math.max(strike, 1e-6);
  const T = Math.max(timeYears, 1 / (365 * 24));
  const sigma = Math.max(volatility, 0.01);
  const sqrtT = Math.sqrt(T);

  const d1 = (Math.log(S / K) + (rate + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const disc = Math.exp(-rate * T);

  const nd1 = normalCdf(d1);
  const nd2 = normalCdf(d2);
  const pdfD1 = normalPdf(d1);

  let price: number;
  let delta: number;
  let thetaAnnual: number;
  let rhoAnnual: number;

  if (optionType === 'CALL') {
    price = S * nd1 - K * disc * nd2;
    delta = nd1;
    thetaAnnual = -(S * pdfD1 * sigma) / (2 * sqrtT) - rate * K * disc * nd2;
    rhoAnnual = K * T * disc * nd2;
  } else {
    price = K * disc * normalCdf(-d2) - S * normalCdf(-d1);
    delta = nd1 - 1;
    thetaAnnual = -(S * pdfD1 * sigma) / (2 * sqrtT) + rate * K * disc * normalCdf(-d2);
    rhoAnnual = -K * T * disc * normalCdf(-d2);
  }

  const gamma = pdfD1 / (S * sigma * sqrtT);
  const vegaPerPct = (S * pdfD1 * sqrtT) / 100;

  return {
    price: Math.max(price, 0.01),
    greeks: {
      delta: Number(delta.toFixed(4)),
      gamma: Number(gamma.toFixed(6)),
      theta: Number((thetaAnnual / 365).toFixed(2)),
      vega: Number(vegaPerPct.toFixed(2)),
      rho: Number((rhoAnnual / 100).toFixed(2)),
    },
  };
}

export function generateSyntheticOptionChain(
  asset: AssetSymbol,
  spot: number,
  baseIvPct = 56,
  daysList: number[] = [3, 7, 14, 30]
): OptionContract[] {
  const step = asset === 'BTC' ? 1000 : 50;
  const atmStrike = Math.round(spot / step) * step;
  const strikes: number[] = [];
  for (let i = -5; i <= 5; i++) {
    const k = atmStrike + i * step;
    if (k > 0) strikes.push(k);
  }

  const now = new Date();
  const contracts: OptionContract[] = [];

  for (const dte of daysList) {
    const expDate = new Date(now.getTime() + dte * 86400 * 1000);
    const expiry = expDate.toISOString().slice(0, 10);
    const expiryCode = expiry.replace(/-/g, '').slice(2);
    const T = dte / 365;

    for (const strike of strikes) {
      const moneyness = (strike - spot) / spot;
      // Volatility smile: OTM puts slightly richer, wings higher IV
      const skew = -moneyness * 14 + moneyness * moneyness * 90;
      const ivPct = Math.max(25, Math.min(135, baseIvPct + skew));
      const sigma = ivPct / 100;

      for (const optionType of ['CALL', 'PUT'] as OptionType[]) {
        const bs = priceBlackScholes({
          spot,
          strike,
          timeYears: T,
          volatility: sigma,
          optionType,
        });
        const spreadPct = Math.max(0.008, Math.min(0.04, 0.012 + Math.abs(moneyness) * 0.08));
        const markPrice = Number(bs.price.toFixed(2));
        const bid = Number(Math.max(0.01, markPrice * (1 - spreadPct)).toFixed(2));
        const ask = Number((markPrice * (1 + spreadPct)).toFixed(2));
        const prefix = optionType === 'CALL' ? 'C' : 'P';
        const oiBase = Math.round(1200 * Math.exp(-Math.abs(moneyness) * 8) + 85);

        contracts.push({
          symbol: `${prefix}-${asset}-${strike}-${expiryCode}`,
          asset,
          optionType,
          strike,
          expiry,
          daysToExpiry: dte,
          bid,
          ask,
          markPrice,
          iv: Number(ivPct.toFixed(2)),
          openInterest: oiBase,
          volume24h: Math.round(oiBase * 0.34),
          greeks: bs.greeks,
        });
      }
    }
  }

  return contracts;
}

export function computePayoffCurve(
  optionType: OptionType,
  side: OrderSide,
  strike: number,
  premium: number,
  qty: number,
  spot: number
): PayoffPoint[] {
  const points: PayoffPoint[] = [];
  const minSpot = spot * 0.72;
  const maxSpot = spot * 1.28;
  const steps = 40;
  const contractMultiplier = 0.001 * qty; // standard 0.001 BTC/ETH per option contract or unit scaling
  const effectiveQty = qty <= 10 ? qty : qty * contractMultiplier;

  for (let i = 0; i <= steps; i++) {
    const s = minSpot + ((maxSpot - minSpot) * i) / steps;
    const intrinsic = optionType === 'CALL' ? Math.max(0, s - strike) : Math.max(0, strike - s);
    const rawPnl = side === 'BUY' ? intrinsic - premium : premium - intrinsic;
    points.push({
      spot: Number(s.toFixed(0)),
      pnlUsd: Number((rawPnl * effectiveQty).toFixed(2)),
    });
  }
  return points;
}
