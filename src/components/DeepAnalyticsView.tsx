import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BacktestMode, BacktestResult, MonthlyReturnCell, TradeRecord } from '../types/strategy';

export interface DeepAnalyticsViewProps {
  result: BacktestResult | null;
  error?: string | null;
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MODE_LABELS: Record<BacktestMode, string> = {
  'cross-sector-rotation': 'Cross-Sector Rotation',
  'within-sector': 'Within-Sector Equities',
  'sector-etf-timing': 'Sector ETF Timing',
};

function formatPct(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${(val * 100).toFixed(decimals)}%`;
}

function formatRatio(val: number): string {
  if (!Number.isFinite(val)) return '—';
  return val.toFixed(2);
}

function formatCurrency(val: number): string {
  if (!Number.isFinite(val)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(val);
}

function getHeatmapCellClass(r: number | undefined): string {
  if (r === undefined || !Number.isFinite(r)) {
    return 'bg-[#0b0b0d] text-zinc-700';
  }
  if (r >= 0.06) return 'bg-emerald-950/80 text-emerald-300';
  if (r >= 0.03) return 'bg-emerald-950/50 text-emerald-300/90';
  if (r > 0) return 'bg-emerald-950/25 text-emerald-400/80';
  if (r === 0) return 'bg-zinc-900 text-zinc-400';
  if (r > -0.03) return 'bg-red-950/25 text-red-400/80';
  if (r > -0.06) return 'bg-red-950/50 text-red-300/90';
  return 'bg-red-950/80 text-red-300';
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildTradesCsv(trades: TradeRecord[]): string {
  const header = [
    'date',
    'ticker',
    'side',
    'prevWeight',
    'targetWeight',
    'deltaWeight',
    'price',
    'notionalDelta',
    'slippageCost',
  ].join(',');
  const rows = trades.map((t) =>
    [
      t.date,
      t.ticker,
      t.side,
      t.prevWeight.toFixed(6),
      t.targetWeight.toFixed(6),
      t.deltaWeight.toFixed(6),
      t.price.toFixed(4),
      t.notionalDelta.toFixed(2),
      t.slippageCost.toFixed(2),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}

export default function DeepAnalyticsView({ result, error }: DeepAnalyticsViewProps) {
  const [tickerFilter, setTickerFilter] = useState('');
  const [sideFilter, setSideFilter] = useState<'ALL' | TradeRecord['side']>('ALL');

  const chartData = useMemo(() => {
    if (!result) return [];
    const curve = result.equityCurve;
    const step = curve.length > 600 ? Math.ceil(curve.length / 500) : 1;
    return curve
      .filter((_, idx) => idx === 0 || idx === curve.length - 1 || idx % step === 0)
      .map((pt) => ({
        date: pt.date,
        strategyEquity: Number(pt.strategyEquity.toFixed(2)),
        sectorBenchmarkEquity: Number(pt.sectorBenchmarkEquity.toFixed(2)),
        spyBenchmarkEquity: Number(pt.spyBenchmarkEquity.toFixed(2)),
        drawdownPct: Number((pt.drawdownPct * 100).toFixed(2)),
        sectorDrawdownPct: Number((pt.sectorDrawdownPct * 100).toFixed(2)),
        spyDrawdownPct: Number((pt.spyDrawdownPct * 100).toFixed(2)),
      }));
  }, [result]);

  const heatmapRows = useMemo(() => {
    if (!result) return [];
    const byYear = new Map<number, Record<number, MonthlyReturnCell>>();
    for (const cell of result.monthlyReturns) {
      if (!byYear.has(cell.year)) {
        byYear.set(cell.year, {});
      }
      byYear.get(cell.year)![cell.month] = cell;
    }

    return Array.from(byYear.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([year, months]) => {
        let compounded = 1;
        let hasMonth = false;
        for (let m = 1; m <= 12; m++) {
          const cell = months[m];
          if (cell) {
            compounded *= 1 + cell.returnPct;
            hasMonth = true;
          }
        }
        return {
          year,
          months,
          annualReturn: hasMonth ? compounded - 1 : 0,
        };
      });
  }, [result]);

  const filteredTrades = useMemo(() => {
    if (!result) return [];
    const query = tickerFilter.trim().toUpperCase();
    return result.tradeLog.filter((t) => {
      if (sideFilter !== 'ALL' && t.side !== sideFilter) return false;
      if (query && !t.ticker.toUpperCase().includes(query)) return false;
      return true;
    });
  }, [result, tickerFilter, sideFilter]);

  if (error) {
    return (
      <div
        role="alert"
        className="border-b border-red-900/60 bg-red-950/20 px-4 py-3 font-mono text-xs text-red-300"
      >
        EXECUTION ERROR: {error}
      </div>
    );
  }

  if (!result) {
    return (
      <div className="border-b border-zinc-800 bg-[#0b0b0d] px-4 py-8 font-mono text-xs text-zinc-500">
        NO TEARSHEET ACTIVE. Select parameters above and execute backtest.
      </div>
    );
  }

  const { metrics, sectorBenchmarkMetrics, spyBenchmarkMetrics, config } = result;
  const sectorBenchLabel =
    config.mode === 'cross-sector-rotation'
      ? config.sector === 'CUSTOM'
        ? 'Custom Basket B&H'
        : 'All Sectors B&H'
      : config.sector === 'CUSTOM'
        ? 'Custom B&H'
        : `${config.sector ?? 'XLK'} B&H`;

  const kpiCards = [
    {
      label: 'CAGR',
      strategy: formatPct(metrics.cagrPct),
      sector: formatPct(sectorBenchmarkMetrics.cagrPct),
      spy: formatPct(spyBenchmarkMetrics.cagrPct),
      tone: metrics.cagrPct >= 0 ? 'positive' : 'negative',
    },
    {
      label: 'Sharpe Ratio',
      strategy: formatRatio(metrics.sharpeRatio),
      sector: formatRatio(sectorBenchmarkMetrics.sharpeRatio),
      spy: formatRatio(spyBenchmarkMetrics.sharpeRatio),
      tone: 'neutral',
    },
    {
      label: 'Sortino Ratio',
      strategy: formatRatio(metrics.sortinoRatio),
      sector: formatRatio(sectorBenchmarkMetrics.sortinoRatio),
      spy: formatRatio(spyBenchmarkMetrics.sortinoRatio),
      tone: 'neutral',
    },
    {
      label: 'Max Drawdown',
      strategy: formatPct(metrics.maxDrawdownPct),
      sector: formatPct(sectorBenchmarkMetrics.maxDrawdownPct),
      spy: formatPct(spyBenchmarkMetrics.maxDrawdownPct),
      tone: 'negative',
    },
    {
      label: 'Annualized Turnover',
      strategy: formatPct(metrics.annualizedTurnoverPct, 1),
      sector: formatPct(sectorBenchmarkMetrics.annualizedTurnoverPct, 1),
      spy: formatPct(spyBenchmarkMetrics.annualizedTurnoverPct, 1),
      tone: 'neutral',
    },
    {
      label: 'Final Equity',
      strategy: formatCurrency(metrics.finalEquity),
      sector: formatCurrency(sectorBenchmarkMetrics.finalEquity),
      spy: formatCurrency(spyBenchmarkMetrics.finalEquity),
      tone:
        metrics.finalEquity >= config.initialCapital ? 'positive-subtle' : 'negative',
    },
  ] as const;

  const handleExportCsv = () => {
    const csv = buildTradesCsv(filteredTrades);
    downloadFile(`${config.strategy.id}-trades.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportJson = () => {
    const json = JSON.stringify(filteredTrades, null, 2);
    downloadFile(`${config.strategy.id}-trades.json`, json, 'application/json');
  };

  return (
    <div className="w-full" data-testid="deep-analytics-view">
      {/* Tearsheet Metadata Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-[#0b0b0d] px-4 py-2 font-mono text-[11px]">
        <div className="flex flex-wrap items-center gap-2 text-zinc-300">
          <span className="font-semibold text-zinc-100">{config.strategy.name}</span>
          <span className="text-zinc-700">|</span>
          <span className="uppercase text-zinc-400">{MODE_LABELS[config.mode]}</span>
          <span className="text-zinc-700">|</span>
          <span className="uppercase text-zinc-400">
            {config.positioning === 'long-only' ? 'Long Only' : 'Long / Short'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-zinc-400">
          <span>
            {result.effectiveStartDate} → {result.effectiveEndDate} ({result.tradingDays}D)
          </span>
          <span>
            CUM:{' '}
            <strong
              className={
                metrics.totalReturnPct >= 0 ? 'text-emerald-400' : 'text-red-400'
              }
            >
              {formatPct(metrics.totalReturnPct)}
            </strong>
          </span>
          <span>VOL: {formatPct(metrics.annualizedVolPct)}</span>
          <span>WIN MO: {formatPct(metrics.winRateMonthsPct, 1)}</span>
        </div>
      </div>

      {/* 6-Cell Dense Tearsheet KPI Strip */}
      <div className="grid grid-cols-2 gap-px border-b border-zinc-800 bg-zinc-800 sm:grid-cols-3 lg:grid-cols-6">
        {kpiCards.map((card) => {
          const valueColor =
            card.tone === 'positive'
              ? 'text-emerald-400'
              : card.tone === 'negative'
                ? 'text-red-400'
                : 'text-zinc-100';

          return (
            <div
              key={card.label}
              data-testid={`kpi-card-${card.label.toLowerCase().replace(/\s+/g, '-')}`}
              className="bg-[#09090b] px-3.5 py-3"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                {card.label}
              </div>
              <div
                className={`mt-1 font-mono text-xl font-semibold tabular-nums ${valueColor}`}
              >
                {card.strategy}
              </div>
              <div className="mt-2 space-y-0.5 border-t border-zinc-800/80 pt-1.5 font-mono text-[11px] tabular-nums">
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="truncate pr-1 text-[10px] uppercase text-zinc-500">
                    {sectorBenchLabel}
                  </span>
                  <span>{card.sector}</span>
                </div>
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="text-[10px] uppercase text-zinc-500">SPY</span>
                  <span>{card.spy}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Paired Terminal Charts: Cumulative Equity + Underwater Drawdown */}
      <div className="grid grid-cols-1 border-b border-zinc-800 xl:grid-cols-12">
        {/* Equity Curve */}
        <div className="border-b border-zinc-800 bg-[#09090b] p-4 xl:col-span-7 xl:border-r xl:border-b-0">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
              Cumulative Equity (Net of {config.slippageBps} bps)
            </h3>
            <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              USD Scale
            </span>
          </div>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={chartData} margin={{ top: 6, right: 12, left: 4, bottom: 4 }}>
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
                <Line
                  type="monotone"
                  dataKey="strategyEquity"
                  name="Strategy"
                  stroke="#f4f4f5"
                  strokeWidth={1.8}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="sectorBenchmarkEquity"
                  name={sectorBenchLabel}
                  stroke="#60a5fa"
                  strokeWidth={1.3}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="spyBenchmarkEquity"
                  name="SPY Benchmark"
                  stroke="#71717a"
                  strokeWidth={1.3}
                  strokeDasharray="3 3"
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Underwater Drawdown */}
        <div className="bg-[#09090b] p-4 xl:col-span-5">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
              Underwater Drawdown
            </h3>
            <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              Peak-to-Trough %
            </span>
          </div>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={chartData} margin={{ top: 6, right: 12, left: 0, bottom: 4 }}>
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
                  tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                  width={46}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0c0c0e',
                    borderColor: '#27272a',
                    borderRadius: '0px',
                    fontFamily: 'IBM Plex Mono',
                    fontSize: '11px',
                  }}
                  formatter={(value) => `${Number(value).toFixed(2)}%`}
                />
                <Legend
                  wrapperStyle={{
                    fontFamily: 'IBM Plex Mono',
                    fontSize: '11px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="drawdownPct"
                  name="Strategy DD"
                  stroke="#f87171"
                  fill="#f87171"
                  fillOpacity={0.14}
                  strokeWidth={1.5}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="sectorDrawdownPct"
                  name={`${sectorBenchLabel} DD`}
                  stroke="#60a5fa"
                  fill="#60a5fa"
                  fillOpacity={0.04}
                  strokeWidth={1.1}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="spyDrawdownPct"
                  name="SPY DD"
                  stroke="#71717a"
                  fill="none"
                  strokeDasharray="3 3"
                  strokeWidth={1.1}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Monthly Returns Matrix */}
      <div className="border-b border-zinc-800 bg-[#09090b] p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
            Monthly Return Matrix
          </h3>
          <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Compounded Net %
          </span>
        </div>

        <div className="overflow-x-auto border border-zinc-800">
          <table
            data-testid="monthly-heatmap-table"
            className="w-full border-collapse font-mono text-xs tabular-nums"
          >
            <thead>
              <tr className="border-b border-zinc-800 bg-[#0d0d10] text-[10px] uppercase tracking-wider text-zinc-500">
                <th className="border-r border-zinc-800 px-2.5 py-1.5 text-left font-medium">
                  Year
                </th>
                {MONTH_NAMES.map((m) => (
                  <th key={m} className="px-1.5 py-1.5 text-right font-medium">
                    {m}
                  </th>
                ))}
                <th className="border-l border-zinc-800 px-2.5 py-1.5 text-right font-semibold text-zinc-300">
                  YTD / Ann
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {heatmapRows.map((row) => (
                <tr key={row.year}>
                  <td className="border-r border-zinc-800 bg-[#0b0b0d] px-2.5 py-1.5 font-medium text-zinc-300">
                    {row.year}
                  </td>
                  {MONTH_NAMES.map((_, idx) => {
                    const cell = row.months[idx + 1];
                    return (
                      <td
                        key={`${row.year}-${idx + 1}`}
                        className={`px-1.5 py-1.5 text-right text-[11px] ${getHeatmapCellClass(
                          cell?.returnPct
                        )}`}
                      >
                        {cell ? formatPct(cell.returnPct, 1) : '—'}
                      </td>
                    );
                  })}
                  <td className="border-l border-zinc-800 bg-[#0b0b0d] px-2.5 py-1.5 text-right font-semibold">
                    <span
                      className={
                        row.annualReturn >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }
                    >
                      {formatPct(row.annualReturn, 1)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rebalance Execution Blotter */}
      <div className="border-b border-zinc-800 bg-[#09090b] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
              Rebalance Trade Blotter
            </h3>
            <span className="font-mono text-[11px] text-zinc-500">
              {filteredTrades.length} fills
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={tickerFilter}
              onChange={(e) => setTickerFilter(e.target.value)}
              placeholder="TICKER..."
              aria-label="Filter trade log by ticker"
              className="h-7 w-28 border border-zinc-800 bg-[#0d0d10] px-2.5 font-mono text-xs uppercase text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-300 focus:outline-none"
            />

            <select
              value={sideFilter}
              onChange={(e) => setSideFilter(e.target.value as 'ALL' | TradeRecord['side'])}
              aria-label="Filter trade log by side"
              className="h-7 border border-zinc-800 bg-[#0d0d10] px-2.5 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            >
              <option value="ALL">All Sides</option>
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
              <option value="SHORT">SHORT</option>
              <option value="COVER">COVER</option>
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="h-7 border border-zinc-700 bg-zinc-900 px-2.5 font-mono text-[11px] uppercase tracking-wider text-zinc-200 hover:border-zinc-300 hover:text-white"
            >
              Export Trade Log CSV
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="h-7 border border-zinc-700 bg-zinc-900 px-2.5 font-mono text-[11px] uppercase tracking-wider text-zinc-200 hover:border-zinc-300 hover:text-white"
            >
              Export Trade Log JSON
            </button>
          </div>
        </div>

        <div className="max-h-96 overflow-auto border border-zinc-800">
          <table
            data-testid="trade-log-table"
            className="w-full border-collapse text-left font-mono text-xs tabular-nums"
          >
            <thead className="sticky top-0 bg-[#0d0d10] text-[10px] uppercase tracking-wider text-zinc-500">
              <tr className="border-b border-zinc-800">
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Ticker</th>
                <th className="px-3 py-2 font-medium">Side</th>
                <th className="px-3 py-2 text-right font-medium">Prev Wt</th>
                <th className="px-3 py-2 text-right font-medium">Target Wt</th>
                <th className="px-3 py-2 text-right font-medium">Delta Wt</th>
                <th className="px-3 py-2 text-right font-medium">Ref Price</th>
                <th className="px-3 py-2 text-right font-medium">Notional</th>
                <th className="px-3 py-2 text-right font-medium">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {filteredTrades.slice(0, 250).map((t, idx) => (
                <tr key={`${t.date}-${t.ticker}-${idx}`} className="hover:bg-[#111115]">
                  <td className="px-3 py-1.5 text-zinc-400">{t.date}</td>
                  <td className="px-3 py-1.5 font-semibold text-zinc-100">{t.ticker}</td>
                  <td className="px-3 py-1.5">
                    <span
                      className={`font-semibold ${
                        t.side === 'BUY' || t.side === 'COVER'
                          ? 'text-emerald-400'
                          : 'text-red-400'
                      }`}
                    >
                      {t.side}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-right text-zinc-500">
                    {(t.prevWeight * 100).toFixed(1)}%
                  </td>
                  <td className="px-3 py-1.5 text-right text-zinc-200">
                    {(t.targetWeight * 100).toFixed(1)}%
                  </td>
                  <td className="px-3 py-1.5 text-right text-zinc-300">
                    {t.deltaWeight >= 0 ? '+' : ''}
                    {(t.deltaWeight * 100).toFixed(1)}%
                  </td>
                  <td className="px-3 py-1.5 text-right text-zinc-300">
                    ${t.price.toFixed(2)}
                  </td>
                  <td className="px-3 py-1.5 text-right text-zinc-200">
                    {formatCurrency(t.notionalDelta)}
                  </td>
                  <td className="px-3 py-1.5 text-right text-zinc-500">
                    ${t.slippageCost.toFixed(2)}
                  </td>
                </tr>
              ))}
              {filteredTrades.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-6 text-center text-zinc-500">
                    No trades match active blotter filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {filteredTrades.length > 250 && (
            <div className="border-t border-zinc-800 bg-[#0d0d10] px-3 py-1.5 text-center font-mono text-[11px] text-zinc-500">
              Displaying first 250 of {filteredTrades.length} fills. Export CSV/JSON for full blotter.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
