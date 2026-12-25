import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, GitCompare } from 'lucide-react';
import { SECTORS } from '../data/sectors';
import { BacktestAdapter } from '../engine/backtestAdapter';
import { DefaultSignalEngine } from '../engine/signalEngine';
import type {
  BacktestConfig,
  BacktestMode,
  BacktestResult,
  PositioningMode,
  RebalanceFrequency,
  SectorCode,
  StrategyDefinition,
  UniverseDataset,
} from '../types/strategy';

export interface MultiStrategyCompareViewProps {
  dataset: UniverseDataset;
  strategies: StrategyDefinition[];
  customTickers: string[];
  defaultConfig: BacktestConfig;
}

const LINE_COLORS = ['#34d399', '#38bdf8', '#a78bfa', '#fb7185', '#2dd4bf'];

function formatPct(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${(val * 100).toFixed(decimals)}%`;
}

function formatCurrency(val: number): string {
  if (!Number.isFinite(val)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(val);
}

export default function MultiStrategyCompareView({
  dataset,
  strategies,
  customTickers,
  defaultConfig,
}: MultiStrategyCompareViewProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    strategies.slice(0, Math.min(3, strategies.length)).map((s) => s.id)
  );
  const [mode, setMode] = useState<BacktestMode>(defaultConfig.mode);
  const [sector, setSector] = useState<SectorCode | 'CUSTOM' | undefined>(defaultConfig.sector);
  const [positioning, setPositioning] = useState<PositioningMode>(defaultConfig.positioning);
  const [initialCapital, setInitialCapital] = useState<number>(defaultConfig.initialCapital);
  const [rebalanceFrequency, setRebalanceFrequency] = useState<RebalanceFrequency>(
    defaultConfig.rebalanceFrequency
  );
  const [slippageBps, setSlippageBps] = useState<number>(defaultConfig.slippageBps);

  const hasCustomTickers = customTickers.length > 0 || dataset.sectors.length === 0;
  const availableSectors =
    dataset.sectors.length > 0
      ? dataset.sectors
      : SECTORS.filter((s) => (dataset.series[s.code]?.length ?? 0) > 0);

  const toggleStrategy = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 5) {
        return prev;
      }
      return [...prev, id];
    });
  };

  const { runs, errors } = useMemo(() => {
    const engine = new DefaultSignalEngine();
    const adapter = new BacktestAdapter();
    const completedRuns: Array<{ strategy: StrategyDefinition; result: BacktestResult }> = [];
    const runErrors: string[] = [];

    const activeStrategies = strategies.filter((s) => selectedIds.includes(s.id));

    for (const strategy of activeStrategies) {
      const cfg: BacktestConfig = {
        strategy,
        mode,
        sector:
          mode === 'cross-sector-rotation'
            ? sector === 'CUSTOM'
              ? 'CUSTOM'
              : undefined
            : (sector ?? availableSectors[0]?.code ?? 'CUSTOM'),
        customTickers,
        positioning,
        initialCapital,
        rebalanceFrequency,
        slippageBps,
      };
      try {
        const signals = engine.generateSignals(dataset, cfg);
        const result = adapter.execute(dataset, signals, cfg);
        completedRuns.push({ strategy, result });
      } catch (err) {
        runErrors.push(
          `${strategy.shortName}: ${err instanceof Error ? err.message : 'Backtest failed'}`
        );
      }
    }

    return { runs: completedRuns, errors: runErrors };
  }, [
    dataset,
    strategies,
    selectedIds,
    mode,
    sector,
    customTickers,
    availableSectors,
    positioning,
    initialCapital,
    rebalanceFrequency,
    slippageBps,
  ]);

  const chartData = useMemo(() => {
    if (runs.length === 0) return [];

    const dateSet = new Set<string>();
    const seriesMaps = runs.map(({ result }) => {
      const map = new Map<string, number>();
      for (const pt of result.equityCurve) {
        dateSet.add(pt.date);
        map.set(pt.date, pt.strategyEquity);
      }
      return map;
    });

    const spyMap = new Map<string, number>();
    for (const pt of runs[0].result.equityCurve) {
      spyMap.set(pt.date, pt.spyBenchmarkEquity);
    }

    const sortedDates = Array.from(dateSet).sort();
    const step = sortedDates.length > 600 ? Math.ceil(sortedDates.length / 500) : 1;

    return sortedDates
      .filter((_, idx) => idx === 0 || idx === sortedDates.length - 1 || idx % step === 0)
      .map((date) => {
        const row: Record<string, string | number> = { date };
        runs.forEach(({ strategy }, i) => {
          const val = seriesMaps[i].get(date);
          if (val !== undefined) {
            row[strategy.id] = Number(val.toFixed(2));
          }
        });
        const spyVal = spyMap.get(date);
        if (spyVal !== undefined) {
          row.spyBenchmark = Number(spyVal.toFixed(2));
        }
        return row;
      });
  }, [runs]);

  const spyRef = runs[0]?.result.spyBenchmarkMetrics;

  return (
    <section className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Multi-Strategy Side-by-Side Comparison
            </h2>
          </div>
          <span className="font-mono text-xs text-slate-400">
            Select 2–5 strategies ({selectedIds.length}/5 selected)
          </span>
        </div>

        {/* Strategy Selection Checkboxes */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {strategies.map((s) => {
            const checked = selectedIds.includes(s.id);
            const disabled = !checked && selectedIds.length >= 5;
            return (
              <label
                key={s.id}
                className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition ${
                  checked
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-slate-100'
                    : disabled
                      ? 'cursor-not-allowed border-slate-800 bg-slate-950/40 text-slate-500'
                      : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleStrategy(s.id)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-emerald-500 focus:ring-emerald-500"
                />
                <span className="truncate font-medium">{s.name}</span>
              </label>
            );
          })}
        </div>

        {/* Shared Controls */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-800 pt-4 sm:grid-cols-3 lg:grid-cols-6">
          <label className="block text-xs font-medium text-slate-300">
            Mode
            <select
              aria-label="Compare Mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as BacktestMode)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="cross-sector-rotation">cross-sector-rotation</option>
              <option value="within-sector">within-sector</option>
              <option value="sector-etf-timing">sector-etf-timing</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Sector
            <select
              aria-label="Compare Sector"
              value={
                mode === 'cross-sector-rotation' && sector !== 'CUSTOM'
                  ? ''
                  : (sector ?? availableSectors[0]?.code ?? 'CUSTOM')
              }
              onChange={(e) =>
                setSector(
                  e.target.value === ''
                    ? undefined
                    : (e.target.value as SectorCode | 'CUSTOM')
                )
              }
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            >
              {mode === 'cross-sector-rotation' && (
                <option value="">All GICS Sectors</option>
              )}
              {availableSectors.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code}
                </option>
              ))}
              {hasCustomTickers && <option value="CUSTOM">CUSTOM</option>}
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Positioning
            <select
              aria-label="Compare Positioning"
              value={positioning}
              onChange={(e) => setPositioning(e.target.value as PositioningMode)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="long-only">long-only</option>
              <option value="long-short">long-short</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Capital ($)
            <input
              type="number"
              min={100}
              step={1000}
              value={initialCapital}
              onChange={(e) => setInitialCapital(Math.max(100, Number(e.target.value) || 100000))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Rebalance
            <select
              aria-label="Compare Rebalance"
              value={rebalanceFrequency}
              onChange={(e) => setRebalanceFrequency(e.target.value as RebalanceFrequency)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="weekly">weekly</option>
              <option value="monthly">monthly</option>
              <option value="quarterly">quarterly</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Slippage (bps)
            <input
              type="number"
              min={0}
              max={500}
              value={slippageBps}
              onChange={(e) => setSlippageBps(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
          </label>
        </div>
      </div>

      {selectedIds.length < 2 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          Select at least 2 strategies above for a side-by-side comparison.
        </div>
      )}

      {errors.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div className="space-y-0.5">
            {errors.map((err, i) => (
              <div key={`cmp-err-${i}`}>{err}</div>
            ))}
          </div>
        </div>
      )}

      {runs.length > 0 && (
        <>
          {/* Overlaid Equity Curve */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-slate-100">
                Overlaid Multi-Strategy Equity Curves
              </h3>
              <p className="text-xs text-slate-400">
                Daily portfolio equity trajectories compared against SPY baseline
              </p>
            </div>
            <div className="h-[340px] min-h-[280px] w-full">
              <ResponsiveContainer width="100%" height={340}>
                <LineChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis
                    dataKey="date"
                    stroke="#64748b"
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    minTickGap={40}
                  />
                  <YAxis
                    stroke="#64748b"
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    tickFormatter={(v) => `$${Math.round(Number(v) / 1000)}k`}
                    width={65}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                    }}
                    formatter={(value) => formatCurrency(Number(value))}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {runs.map(({ strategy }, idx) => (
                    <Line
                      key={strategy.id}
                      type="monotone"
                      dataKey={strategy.id}
                      name={strategy.shortName}
                      stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ))}
                  <Line
                    type="monotone"
                    dataKey="spyBenchmark"
                    name="SPY Benchmark"
                    stroke="#fbbf24"
                    strokeWidth={1.6}
                    strokeDasharray="4 4"
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Side-by-Side KPI Matrix */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <h3 className="mb-3 text-sm font-semibold text-slate-100">
              Side-by-Side KPI Comparison Matrix
            </h3>
            <div className="overflow-x-auto">
              <table
                data-testid="compare-kpi-table"
                className="w-full border-collapse text-left font-mono text-xs tabular-nums"
              >
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="px-3 py-2 font-sans">Strategy</th>
                    <th className="px-3 py-2 text-right">CAGR</th>
                    <th className="px-3 py-2 text-right">Sharpe</th>
                    <th className="px-3 py-2 text-right">Sortino</th>
                    <th className="px-3 py-2 text-right">Max DD</th>
                    <th className="px-3 py-2 text-right">Ann. Vol</th>
                    <th className="px-3 py-2 text-right">Turnover</th>
                    <th className="px-3 py-2 text-right">Win Mo.</th>
                    <th className="px-3 py-2 text-right">Final Equity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {runs.map(({ strategy, result }, idx) => {
                    const m = result.metrics;
                    return (
                      <tr key={strategy.id} className="hover:bg-slate-800/40">
                        <td className="px-3 py-2 font-sans font-semibold text-slate-100">
                          <span
                            className="mr-2 inline-block h-2.5 w-2.5 rounded-full"
                            style={{
                              backgroundColor: LINE_COLORS[idx % LINE_COLORS.length],
                            }}
                          />
                          {strategy.shortName}
                        </td>
                        <td
                          className={`px-3 py-2 text-right ${
                            m.cagrPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {formatPct(m.cagrPct)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-200">
                          {m.sharpeRatio.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-200">
                          {m.sortinoRatio.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right text-rose-400">
                          {formatPct(m.maxDrawdownPct)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-300">
                          {formatPct(m.annualizedVolPct)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-300">
                          {formatPct(m.annualizedTurnoverPct, 1)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-300">
                          {formatPct(m.winRateMonthsPct, 1)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-slate-100">
                          {formatCurrency(m.finalEquity)}
                        </td>
                      </tr>
                    );
                  })}

                  {spyRef && (
                    <tr className="bg-amber-500/5 text-amber-200">
                      <td className="px-3 py-2 font-sans font-semibold">
                        <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-amber-400" />
                        SPY Benchmark (Buy &amp; Hold)
                      </td>
                      <td className="px-3 py-2 text-right">{formatPct(spyRef.cagrPct)}</td>
                      <td className="px-3 py-2 text-right">{spyRef.sharpeRatio.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right">{spyRef.sortinoRatio.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right">
                        {formatPct(spyRef.maxDrawdownPct)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatPct(spyRef.annualizedVolPct)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatPct(spyRef.annualizedTurnoverPct, 1)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatPct(spyRef.winRateMonthsPct, 1)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {formatCurrency(spyRef.finalEquity)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
