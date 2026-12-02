import { useMemo, useState } from 'react';
import { computePayoffCurve } from '../engine/optionsPricing';
import type { OptionContract, OrderSide } from '../engine/types';

interface OrderTicketProps {
  contract: OptionContract | null;
  spotPrice: number;
  executionMode: 'paper' | 'delta_live';
  killSwitchActive: boolean;
  deltaConfigured: boolean;
  onPlaceOrder: (params: {
    contract: OptionContract;
    side: OrderSide;
    qty: number;
    orderType: 'market_order' | 'limit_order';
    limitPrice: number;
  }) => Promise<void>;
}

export function OrderTicket({
  contract,
  spotPrice,
  executionMode,
  killSwitchActive,
  deltaConfigured,
  onPlaceOrder,
}: OrderTicketProps) {
  const [side, setSide] = useState<OrderSide>('BUY');
  const [orderType, setOrderType] = useState<'market_order' | 'limit_order'>('market_order');
  const [qtyStr, setQtyStr] = useState('1');
  const [limitPriceStr, setLimitPriceStr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const qty = Math.max(0.01, Number(qtyStr) || 0);
  const refPrice = contract
    ? side === 'BUY'
      ? contract.ask
      : contract.bid
    : 0;
  const effectivePrice =
    orderType === 'limit_order' && Number(limitPriceStr) > 0
      ? Number(limitPriceStr)
      : refPrice;

  const payoffPoints = useMemo(() => {
    if (!contract) return [];
    return computePayoffCurve(
      contract.optionType,
      side,
      contract.strike,
      effectivePrice,
      qty,
      spotPrice
    );
  }, [contract, side, effectivePrice, qty, spotPrice]);

  const payoffSvg = useMemo(() => {
    if (payoffPoints.length === 0) return null;
    const w = 280;
    const h = 88;
    const pnls = payoffPoints.map((p) => p.pnlUsd);
    const minP = Math.min(...pnls, -10);
    const maxP = Math.max(...pnls, 10);
    const span = Math.max(1, maxP - minP);
    const zeroY = h - ((0 - minP) / span) * (h - 16) - 8;

    const coords = payoffPoints
      .map((p, i) => {
        const x = 8 + (i / (payoffPoints.length - 1)) * (w - 16);
        const y = h - ((p.pnlUsd - minP) / span) * (h - 16) - 8;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    return { w, h, zeroY, coords };
  }, [payoffPoints]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contract) return;
    if (killSwitchActive) {
      setFeedback({ ok: false, msg: 'Kill switch is active. Disable it in Portfolio & Risk to trade.' });
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setFeedback({ ok: false, msg: 'Enter a valid contract quantity.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await onPlaceOrder({
        contract,
        side,
        qty,
        orderType,
        limitPrice: effectivePrice,
      });
      setFeedback({
        ok: true,
        msg: `${side} ${qty} ${contract.symbol} filled @ $${effectivePrice.toFixed(2)}`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Order submission failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!contract) {
    return (
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Order Ticket</h2>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Select a Call or Put strike from the Options Chain to inspect Greeks, payoff, and route orders.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono">
            {contract.symbol}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {contract.optionType} · Strike ${contract.strike.toLocaleString()} · Exp {contract.expiry}
          </p>
        </div>
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
          {executionMode === 'delta_live' && deltaConfigured ? 'Delta API Live' : 'Paper Engine'}
        </span>
      </div>

      {/* Buy / Sell Segmented Control */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
        <button
          type="button"
          onClick={() => setSide('BUY')}
          className={`py-2 text-xs font-semibold rounded-md transition-colors ${
            side === 'BUY'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Buy / Long
        </button>
        <button
          type="button"
          onClick={() => setSide('SELL')}
          className={`py-2 text-xs font-semibold rounded-md transition-colors ${
            side === 'SELL'
              ? 'bg-rose-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Sell / Short
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="order-type-select" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Order Type
            </label>
            <select
              id="order-type-select"
              value={orderType}
              onChange={(e) => setOrderType(e.target.value as 'market_order' | 'limit_order')}
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="market_order">Market</option>
              <option value="limit_order">Limit</option>
            </select>
          </div>
          <div>
            <label htmlFor="order-qty-input" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Contracts (Qty)
            </label>
            <input
              id="order-qty-input"
              type="number"
              step="0.1"
              min="0.05"
              max="1000"
              value={qtyStr}
              onChange={(e) => setQtyStr(e.target.value)}
              className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {orderType === 'limit_order' && (
          <div>
            <label htmlFor="order-limit-input" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Limit Price (USD)
            </label>
            <input
              id="order-limit-input"
              type="number"
              step="0.01"
              min="0.01"
              placeholder={refPrice.toFixed(2)}
              value={limitPriceStr}
              onChange={(e) => setLimitPriceStr(e.target.value)}
              className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>
        )}

        {/* Greeks Snapshot */}
        <div className="grid grid-cols-4 gap-2 py-2.5 border-y border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
          <div>
            <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Delta</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {contract.greeks.delta.toFixed(3)}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Theta</div>
            <div className="font-semibold text-rose-600 dark:text-rose-400">
              {contract.greeks.theta.toFixed(1)}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Vega</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {contract.greeks.vega.toFixed(1)}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">IV</div>
            <div className="font-semibold text-blue-600 dark:text-blue-400">
              {contract.iv.toFixed(1)}%
            </div>
          </div>
        </div>

        {/* Expiration Payoff Preview */}
        {payoffSvg && (
          <div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              <span>Payoff at Expiration</span>
              <span className="font-mono tabular-nums">
                Est. Cost ${(effectivePrice * qty).toFixed(2)}
              </span>
            </div>
            <svg
              viewBox={`0 0 ${payoffSvg.w} ${payoffSvg.h}`}
              className="w-full h-20 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800"
            >
              <line
                x1={8}
                x2={payoffSvg.w - 8}
                y1={payoffSvg.zeroY}
                y2={payoffSvg.zeroY}
                stroke="rgba(148,163,184,0.35)"
                strokeDasharray="3 3"
              />
              <polyline
                fill="none"
                stroke={side === 'BUY' ? '#10B981' : '#3B82F6'}
                strokeWidth={2}
                points={payoffSvg.coords}
              />
            </svg>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || killSwitchActive}
          className={`w-full py-2.5 px-4 text-xs font-semibold rounded-lg text-white transition-colors disabled:opacity-50 ${
            side === 'BUY'
              ? 'bg-emerald-600 hover:bg-emerald-700'
              : 'bg-rose-600 hover:bg-rose-700'
          }`}
        >
          {submitting
            ? 'Routing Order...'
            : `${side === 'BUY' ? 'Buy' : 'Sell'} ${contract.optionType} @ $${effectivePrice.toFixed(2)}`}
        </button>

        {feedback && (
          <p
            role="status"
            className={`text-xs px-3 py-2 rounded-lg border ${
              feedback.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
            }`}
          >
            {feedback.msg}
          </p>
        )}
      </form>
    </section>
  );
}
