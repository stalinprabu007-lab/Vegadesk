import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { downloadTextFile, optionsChainToCsv } from '../engine/exportUtils';
import type { AssetSymbol, OptionContract } from '../engine/types';

interface OptionsChainPanelProps {
  asset: AssetSymbol;
  spotPrice: number;
  contracts: OptionContract[];
  selectedSymbol: string | null;
  onSelectContract: (contract: OptionContract) => void;
}

export function OptionsChainPanel({
  asset,
  spotPrice,
  contracts,
  selectedSymbol,
  onSelectContract,
}: OptionsChainPanelProps) {
  const expiries = useMemo(() => {
    const set = new Set<string>();
    contracts.forEach((c) => set.add(c.expiry));
    return Array.from(set).sort();
  }, [contracts]);

  const [selectedExpiry, setSelectedExpiry] = useState<string>('');
  const activeExpiry = expiries.includes(selectedExpiry) ? selectedExpiry : expiries[0] || '';

  const rows = useMemo(() => {
    const filtered = contracts.filter((c) => c.expiry === activeExpiry);
    const byStrike = new Map<number, { strike: number; call?: OptionContract; put?: OptionContract }>();
    filtered.forEach((c) => {
      const entry = byStrike.get(c.strike) || { strike: c.strike };
      if (c.optionType === 'CALL') entry.call = c;
      else entry.put = c;
      byStrike.set(c.strike, entry);
    });
    return Array.from(byStrike.values()).sort((a, b) => a.strike - b.strike);
  }, [contracts, activeExpiry]);

  const handleExportChain = () => {
    const csv = optionsChainToCsv(contracts.filter((c) => !activeExpiry || c.expiry === activeExpiry));
    downloadTextFile(`vegadesk-${asset.toLowerCase()}-chain-${activeExpiry || 'all'}.csv`, csv, 'text/csv;charset=utf-8');
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {asset} Options Chain
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Spot ${spotPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800/80 p-0.5 overflow-x-auto max-w-full">
            {expiries.slice(0, 5).map((exp) => (
              <button
                key={exp}
                type="button"
                onClick={() => setSelectedExpiry(exp)}
                className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap ${
                  activeExpiry === exp
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 font-semibold shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {exp.slice(5)}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportChain}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs font-mono tabular-nums border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
              <th className="py-2 px-2.5 text-right font-medium">Delta</th>
              <th className="py-2 px-2.5 text-right font-medium">IV%</th>
              <th className="py-2 px-2.5 text-right font-medium">Call Bid</th>
              <th className="py-2 px-2.5 text-right font-medium">Call Ask</th>
              <th className="py-2 px-3 text-center font-semibold text-slate-900 dark:text-slate-200 bg-slate-100/80 dark:bg-slate-800/70">
                Strike
              </th>
              <th className="py-2 px-2.5 text-right font-medium">Put Bid</th>
              <th className="py-2 px-2.5 text-right font-medium">Put Ask</th>
              <th className="py-2 px-2.5 text-right font-medium">IV%</th>
              <th className="py-2 px-2.5 text-right font-medium">Delta</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500 font-sans">
                  No option contracts loaded for this expiry.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const isCallSelected = row.call && row.call.symbol === selectedSymbol;
                const isPutSelected = row.put && row.put.symbol === selectedSymbol;
                const isAtm =
                  Math.abs(row.strike - spotPrice) <= (asset === 'BTC' ? 600 : 30);

                return (
                  <tr
                    key={row.strike}
                    className={`transition-colors ${
                      isAtm ? 'bg-blue-500/5' : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <td className="py-2 px-2.5 text-right text-slate-500 dark:text-slate-400">
                      {row.call ? row.call.greeks.delta.toFixed(2) : '—'}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-500 dark:text-slate-400">
                      {row.call ? `${row.call.iv.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2 px-2.5 text-right">
                      {row.call ? (
                        <button
                          type="button"
                          onClick={() => onSelectContract(row.call!)}
                          aria-label={`Select Call ${row.strike} Bid`}
                          className={`px-1.5 py-0.5 rounded transition-colors ${
                            isCallSelected
                              ? 'bg-blue-600 text-white'
                              : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                          }`}
                        >
                          {row.call.bid.toFixed(2)}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right">
                      {row.call ? (
                        <button
                          type="button"
                          onClick={() => onSelectContract(row.call!)}
                          aria-label={`Select Call ${row.strike} Ask`}
                          className={`px-1.5 py-0.5 rounded transition-colors ${
                            isCallSelected
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {row.call.ask.toFixed(2)}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td className="py-2 px-3 text-center font-semibold text-slate-900 dark:text-slate-100 bg-slate-100/60 dark:bg-slate-800/50">
                      ${row.strike.toLocaleString()}
                    </td>

                    <td className="py-2 px-2.5 text-right">
                      {row.put ? (
                        <button
                          type="button"
                          onClick={() => onSelectContract(row.put!)}
                          aria-label={`Select Put ${row.strike} Bid`}
                          className={`px-1.5 py-0.5 rounded transition-colors ${
                            isPutSelected
                              ? 'bg-blue-600 text-white'
                              : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                          }`}
                        >
                          {row.put.bid.toFixed(2)}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right">
                      {row.put ? (
                        <button
                          type="button"
                          onClick={() => onSelectContract(row.put!)}
                          aria-label={`Select Put ${row.strike} Ask`}
                          className={`px-1.5 py-0.5 rounded transition-colors ${
                            isPutSelected
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {row.put.ask.toFixed(2)}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-500 dark:text-slate-400">
                      {row.put ? `${row.put.iv.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-500 dark:text-slate-400">
                      {row.put ? row.put.greeks.delta.toFixed(2) : '—'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
