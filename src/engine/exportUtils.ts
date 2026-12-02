import type { BacktestResult, OptionContract, TradeRecord } from './types';

function escapeCsvCell(val: unknown): string {
  const raw = String(val ?? '');
  // Prevent CSV spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function tradesToCsv(trades: TradeRecord[]): string {
  const headers = [
    'ID',
    'Timestamp',
    'Symbol',
    'Asset',
    'OptionType',
    'Side',
    'Strike',
    'Expiry',
    'Qty',
    'EntryPriceUSD',
    'ExitPriceUSD',
    'PnLUSD',
    'FeeUSD',
    'Delta',
    'IVPct',
    'Source',
    'Strategy',
    'Status',
  ];
  const rows = trades.map((t) => [
    t.id,
    new Date(t.createdAtMs).toISOString(),
    t.symbol,
    t.asset,
    t.optionType,
    t.side,
    t.strike,
    t.expiry,
    t.qty,
    t.entryPrice,
    t.exitPrice,
    t.pnlUsd,
    t.feeUsd,
    t.delta,
    t.iv,
    t.source,
    t.strategyName,
    t.status,
  ]);

  return [headers.join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\n');
}

export function backtestToCsv(result: BacktestResult): string {
  const headers = [
    'TradeID',
    'EntryTime',
    'ExitTime',
    'Symbol',
    'Side',
    'OptionType',
    'Strike',
    'Qty',
    'EntryPriceUSD',
    'ExitPriceUSD',
    'NetPnLUSD',
    'FeeUSD',
    'ReturnPct',
    'ExitReason',
  ];

  const rows = result.trades.map((t) => [
    t.id,
    new Date(t.entryTime * 1000).toISOString(),
    new Date(t.exitTime * 1000).toISOString(),
    t.symbol,
    t.side,
    t.optionType,
    t.strike,
    t.qty,
    t.entryPrice,
    t.exitPrice,
    t.pnlUsd,
    t.feeUsd,
    t.returnPct,
    t.exitReason,
  ]);

  return [headers.join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\n');
}

export function optionsChainToCsv(contracts: OptionContract[]): string {
  const headers = [
    'Symbol',
    'Asset',
    'Type',
    'Strike',
    'Expiry',
    'DTE',
    'Bid',
    'Ask',
    'MarkPrice',
    'IVPct',
    'Delta',
    'Gamma',
    'Theta',
    'Vega',
    'OpenInterest',
    'Volume24h',
  ];
  const rows = contracts.map((c) => [
    c.symbol,
    c.asset,
    c.optionType,
    c.strike,
    c.expiry,
    c.daysToExpiry,
    c.bid,
    c.ask,
    c.markPrice,
    c.iv,
    c.greeks.delta,
    c.greeks.gamma,
    c.greeks.theta,
    c.greeks.vega,
    c.openInterest,
    c.volume24h,
  ]);
  return [headers.join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
