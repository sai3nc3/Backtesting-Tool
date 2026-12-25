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

const LINE_COLORS = ['#f4f4f5', '#60a5fa', '#d4d4d8', '#fb923c', '#93c5fd'];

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
    <section className="w-full">
      {/* Control Header & Strategy Selector */}
      <div className="border-b border-zinc-800 bg-[#0d0d10] px-4 py-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-mono text-xs font-semibold tracking-wider uppercase text-zinc-100">
            Cross-Strategy Comparative Matrix
          </h2>
          <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
            {selectedIds.length} / 5 Active Series
          </span>
        </div>

        {/* Strategy Selection Strip */}
        <div className="grid grid-cols-1 gap-px border border-zinc-800 bg-zinc-800 sm:grid-cols-2 lg:grid-cols-5">
          {strategies.map((s) => {
            const checked = selectedIds.includes(s.id);
            const disabled = !checked && selectedIds.length >= 5;
            return (
              <label
                key={s.id}
                className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-xs transition-colors ${
                  checked
                    ? 'bg-zinc-900 text-zinc-100'
                    : disabled
                      ? 'cursor-not-allowed bg-[#09090b] text-zinc-600'
                      : 'bg-[#09090b] text-zinc-400 hover:bg-[#0e0e12] hover:text-zinc-200'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleStrategy(s.id)}
                  className="h-3.5 w-3.5 accent-zinc-100"
                />
                <span className="truncate font-mono text-[11px]">{s.shortName}</span>
              </label>
            );
          })}
        </div>

        {/* Shared Parameter Strip */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Mode
            <select
              aria-label="Compare Mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as BacktestMode)}
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            >
              <option value="cross-sector-rotation">Cross-Sector Rotation</option>
              <option value="within-sector">Within-Sector Equities</option>
              <option value="sector-etf-timing">Sector ETF Timing</option>
            </select>
          </label>

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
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
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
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

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Positioning
            <select
              aria-label="Compare Positioning"
              value={positioning}
              onChange={(e) => setPositioning(e.target.value as PositioningMode)}
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            >
              <option value="long-only">Long Only</option>
              <option value="long-short">Long / Short</option>
            </select>
          </label>

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Capital ($)
            <input
              type="number"
              min={100}
              step={1000}
              value={initialCapital}
              onChange={(e) =>
                setInitialCapital(Math.max(100, Number(e.target.value) || 100000))
              }
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            />
          </label>

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Cadence
            <select
              aria-label="Compare Rebalance"
              value={rebalanceFrequency}
              onChange={(e) =>
                setRebalanceFrequency(e.target.value as RebalanceFrequency)
              }
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
            </select>
          </label>

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Cost (bps)
            <input
              type="number"
              min={0}
              max={500}
              value={slippageBps}
              onChange={(e) => setSlippageBps(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            />
          </label>
        </div>
      </div>

      {selectedIds.length < 2 && (
        <div className="border-b border-zinc-800 bg-[#0b0b0d] px-4 py-2.5 font-mono text-xs text-zinc-400">
          SELECT AT LEAST 2 STRATEGIES TO COMPARE SERIES.
        </div>
      )}

      {errors.length > 0 && (
        <div
          role="alert"
          className="border-b border-red-900/60 bg-red-950/20 px-4 py-2.5 font-mono text-xs text-red-300 space-y-0.5"
        >
          {errors.map((err, i) => (
            <div key={`cmp-err-${i}`}>ERROR: {err}</div>
          ))}
        </div>
      )}

      {runs.length > 0 && (
        <>
          {/* Comparative Equity Chart */}
          <div className="border-b border-zinc-800 bg-[#09090b] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                Overlaid Equity Trajectories vs. SPY
              </h3>
              <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Net of {slippageBps} bps
              </span>
            </div>
            <div className="h-[340px] w-full">
              <ResponsiveContainer width="100%" height={340}>
                <LineChart data={chartData} margin={{ top: 6, right: 16, left: 4, bottom: 4 }}>
                  <CartesianGrid stroke="#18181b" vertical={false} />
                  <XAxis
                    dataKey="date"
                    stroke="#3f3f46"
                    tick={{ fontSize: 10, fill: '#71717a', fontFamily: 'IBM Plex Mono' }}
                    minTickGap={45}
                  />
                  <YAxis
                    stroke="#3f3f46"
                    tick={{ fontSize: 10, fill: '#71717a', fontFamily: 'IBM Plex Mono' }}
                    tickFormatter={(v) => `$${Math.round(Number(v) / 1000)}k`}
                    width={56}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0c0c0e',
                      borderColor: '#27272a',
                      borderRadius: '0px',
                      fontFamily: 'IBM Plex Mono',
                      fontSize: '11px',
                    }}
                    formatter={(value) => formatCurrency(Number(value))}
                  />
                  <Legend
                    wrapperStyle={{
                      fontFamily: 'IBM Plex Mono',
                      fontSize: '11px',
                    }}
                  />
                  {runs.map(({ strategy }, idx) => (
                    <Line
                      key={strategy.id}
                      type="monotone"
                      dataKey={strategy.id}
                      name={strategy.shortName}
                      stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                      strokeWidth={1.7}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ))}
                  <Line
                    type="monotone"
                    dataKey="spyBenchmark"
                    name="SPY Benchmark"
                    stroke="#52525b"
                    strokeWidth={1.3}
                    strokeDasharray="3 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Side-by-Side Tearsheet Ledger */}
          <div className="border-b border-zinc-800 bg-[#09090b] p-4">
            <h3 className="mb-2.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
              Comparative Performance Summary
            </h3>
            <div className="overflow-x-auto border border-zinc-800">
              <table
                data-testid="compare-kpi-table"
                className="w-full border-collapse text-left font-mono text-xs tabular-nums"
              >
                <thead>
                  <tr className="border-b border-zinc-800 bg-[#0d0d10] text-[10px] uppercase tracking-wider text-zinc-500">
                    <th className="px-3 py-2 font-medium">Strategy</th>
                    <th className="px-3 py-2 text-right font-medium">CAGR</th>
                    <th className="px-3 py-2 text-right font-medium">Sharpe</th>
                    <th className="px-3 py-2 text-right font-medium">Sortino</th>
                    <th className="px-3 py-2 text-right font-medium">Max DD</th>
                    <th className="px-3 py-2 text-right font-medium">Ann. Vol</th>
                    <th className="px-3 py-2 text-right font-medium">Turnover</th>
                    <th className="px-3 py-2 text-right font-medium">Win Mo.</th>
                    <th className="px-3 py-2 text-right font-medium">Final Equity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {runs.map(({ strategy, result }, idx) => {
                    const m = result.metrics;
                    return (
                      <tr key={strategy.id} className="hover:bg-[#111115]">
                        <td className="px-3 py-2 font-medium text-zinc-100">
                          <span
                            className="mr-2.5 inline-block h-2 w-2"
                            style={{
                              backgroundColor: LINE_COLORS[idx % LINE_COLORS.length],
                            }}
                          />
                          {strategy.shortName}
                        </td>
                        <td
                          className={`px-3 py-2 text-right ${
                            m.cagrPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {formatPct(m.cagrPct)}
                        </td>
                        <td className="px-3 py-2 text-right text-zinc-200">
                          {m.sharpeRatio.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right text-zinc-200">
                          {m.sortinoRatio.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right text-red-400">
                          {formatPct(m.maxDrawdownPct)}
                        </td>
                        <td className="px-3 py-2 text-right text-zinc-300">
                          {formatPct(m.annualizedVolPct)}
                        </td>
                        <td className="px-3 py-2 text-right text-zinc-300">
                          {formatPct(m.annualizedTurnoverPct, 1)}
                        </td>
                        <td className="px-3 py-2 text-right text-zinc-300">
                          {formatPct(m.winRateMonthsPct, 1)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-zinc-100">
                          {formatCurrency(m.finalEquity)}
                        </td>
                      </tr>
                    );
                  })}

                  {spyRef && (
                    <tr className="bg-[#0d0d10] text-zinc-400">
                      <td className="px-3 py-2 font-medium text-zinc-300">
                        <span className="mr-2.5 inline-block h-2 w-2 bg-zinc-600" />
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
                      <td className="px-3 py-2 text-right font-semibold text-zinc-200">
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
