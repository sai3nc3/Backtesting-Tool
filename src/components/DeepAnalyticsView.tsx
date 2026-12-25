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
import { AlertCircle, Download, Filter, TrendingUp } from 'lucide-react';
import type { BacktestResult, MonthlyReturnCell, TradeRecord } from '../types/strategy';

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
    return 'bg-slate-900/40 text-slate-600';
  }
  if (r >= 0.06) return 'bg-emerald-500/45 text-emerald-100';
  if (r >= 0.03) return 'bg-emerald-500/30 text-emerald-200';
  if (r > 0) return 'bg-emerald-500/15 text-emerald-300';
  if (r === 0) return 'bg-slate-800/60 text-slate-300';
  if (r > -0.03) return 'bg-rose-500/15 text-rose-300';
  if (r > -0.06) return 'bg-rose-500/30 text-rose-200';
  return 'bg-rose-500/45 text-rose-100';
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
    // Downsample gently if > 600 points for responsive SVG rendering, always keeping first & last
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
        className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
      >
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
        <div>
          <p className="font-semibold">Backtest Execution Error</p>
          <p className="mt-0.5 text-rose-300/90">{error}</p>
        </div>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
        Configure parameters above and run a backtest to view equity curves, drawdowns, monthly heatmap, and trade logs.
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
      highlightPositive: metrics.cagrPct >= 0,
    },
    {
      label: 'Sharpe Ratio',
      strategy: formatRatio(metrics.sharpeRatio),
      sector: formatRatio(sectorBenchmarkMetrics.sharpeRatio),
      spy: formatRatio(spyBenchmarkMetrics.sharpeRatio),
      highlightPositive: metrics.sharpeRatio >= spyBenchmarkMetrics.sharpeRatio,
    },
    {
      label: 'Sortino Ratio',
      strategy: formatRatio(metrics.sortinoRatio),
      sector: formatRatio(sectorBenchmarkMetrics.sortinoRatio),
      spy: formatRatio(spyBenchmarkMetrics.sortinoRatio),
      highlightPositive: metrics.sortinoRatio >= spyBenchmarkMetrics.sortinoRatio,
    },
    {
      label: 'Max Drawdown',
      strategy: formatPct(metrics.maxDrawdownPct),
      sector: formatPct(sectorBenchmarkMetrics.maxDrawdownPct),
      spy: formatPct(spyBenchmarkMetrics.maxDrawdownPct),
      highlightPositive: metrics.maxDrawdownPct >= spyBenchmarkMetrics.maxDrawdownPct,
    },
    {
      label: 'Annualized Turnover',
      strategy: formatPct(metrics.annualizedTurnoverPct, 1),
      sector: formatPct(sectorBenchmarkMetrics.annualizedTurnoverPct, 1),
      spy: formatPct(spyBenchmarkMetrics.annualizedTurnoverPct, 1),
      highlightPositive: true,
    },
    {
      label: 'Final Equity',
      strategy: formatCurrency(metrics.finalEquity),
      sector: formatCurrency(sectorBenchmarkMetrics.finalEquity),
      spy: formatCurrency(spyBenchmarkMetrics.finalEquity),
      highlightPositive: metrics.finalEquity >= config.initialCapital,
    },
  ];

  const handleExportCsv = () => {
    const csv = buildTradesCsv(filteredTrades);
    downloadFile(`${config.strategy.id}-trades.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportJson = () => {
    const json = JSON.stringify(filteredTrades, null, 2);
    downloadFile(`${config.strategy.id}-trades.json`, json, 'application/json');
  };

  return (
    <div className="space-y-6" data-testid="deep-analytics-view">
      {/* Run Metadata Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-xs text-slate-300">
        <div className="flex flex-wrap items-center gap-2">
          <TrendingUp className="h-4 w-4 text-emerald-400" />
          <span className="font-semibold text-slate-100">{config.strategy.name}</span>
          <span className="text-slate-500">·</span>
          <span className="font-mono text-emerald-300">{config.mode}</span>
          <span className="text-slate-500">·</span>
          <span className="font-mono text-sky-300">{config.positioning}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400">
          <span>
            Range: {result.effectiveStartDate} → {result.effectiveEndDate}
          </span>
          <span>{result.tradingDays} trading days</span>
          <span>Total Return: {formatPct(metrics.totalReturnPct)}</span>
          <span>Ann. Vol: {formatPct(metrics.annualizedVolPct)}</span>
          <span>Win Months: {formatPct(metrics.winRateMonthsPct, 1)}</span>
        </div>
      </div>

      {/* 6 KPI Comparison Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            data-testid={`kpi-card-${card.label.toLowerCase().replace(/\s+/g, '-')}`}
            className="rounded-xl border border-slate-800 bg-slate-900/60 p-4"
          >
            <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
              {card.label}
            </div>
            <div
              className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                card.highlightPositive ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {card.strategy}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-800/80 pt-2.5 font-mono text-xs">
              <div>
                <div className="text-[10px] uppercase text-slate-500">{sectorBenchLabel}</div>
                <div className="text-sky-300 tabular-nums">{card.sector}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500">SPY Benchmark</div>
                <div className="text-amber-300 tabular-nums">{card.spy}</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Equity Curve Chart */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Cumulative Portfolio Equity Curve
            </h3>
            <p className="text-xs text-slate-400">
              Strategy net-of-slippage equity vs {sectorBenchLabel} and SPY Buy-and-Hold
            </p>
          </div>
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
              <Line
                type="monotone"
                dataKey="strategyEquity"
                name="Strategy"
                stroke="#34d399"
                strokeWidth={2.2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="sectorBenchmarkEquity"
                name={sectorBenchLabel}
                stroke="#38bdf8"
                strokeWidth={1.6}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="spyBenchmarkEquity"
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

      {/* Drawdown Chart */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Underwater Drawdown Profile (%)
          </h3>
          <p className="text-xs text-slate-400">
            Peak-to-trough percentage drawdown across Strategy, {sectorBenchLabel}, and SPY
          </p>
        </div>
        <div className="h-[240px] min-h-[220px] w-full">
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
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
                tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                width={52}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '0.5rem',
                  fontSize: '12px',
                }}
                formatter={(value) => `${Number(value).toFixed(2)}%`}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Area
                type="monotone"
                dataKey="drawdownPct"
                name="Strategy DD %"
                stroke="#f43f5e"
                fill="#f43f5e"
                fillOpacity={0.2}
                strokeWidth={1.8}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="sectorDrawdownPct"
                name={`${sectorBenchLabel} DD %`}
                stroke="#38bdf8"
                fill="#38bdf8"
                fillOpacity={0.08}
                strokeWidth={1.3}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="spyDrawdownPct"
                name="SPY DD %"
                stroke="#fbbf24"
                fill="#fbbf24"
                fillOpacity={0.05}
                strokeWidth={1.3}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Monthly Returns Heatmap */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Monthly Returns Heatmap
          </h3>
          <p className="text-xs text-slate-400">
            Calendar month returns derived from daily net-of-slippage equity curve
          </p>
        </div>

        <div className="overflow-x-auto">
          <table
            data-testid="monthly-heatmap-table"
            className="w-full border-collapse font-mono text-xs tabular-nums"
          >
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-2 py-2 text-left font-semibold">Year</th>
                {MONTH_NAMES.map((m) => (
                  <th key={m} className="px-1.5 py-2 text-center font-medium">
                    {m}
                  </th>
                ))}
                <th className="px-2 py-2 text-right font-semibold text-slate-200">
                  Annual
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {heatmapRows.map((row) => (
                <tr key={row.year}>
                  <td className="px-2 py-1.5 font-semibold text-slate-200">{row.year}</td>
                  {MONTH_NAMES.map((_, idx) => {
                    const cell = row.months[idx + 1];
                    return (
                      <td key={`${row.year}-${idx + 1}`} className="p-0.5 text-center">
                        <div
                          className={`rounded px-1.5 py-1 text-[11px] ${getHeatmapCellClass(
                            cell?.returnPct
                          )}`}
                        >
                          {cell ? formatPct(cell.returnPct, 1) : '—'}
                        </div>
                      </td>
                    );
                  })}
                  <td className="px-2 py-1.5 text-right font-semibold">
                    <span
                      className={
                        row.annualReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'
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

      {/* Filterable Trade Log */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Rebalance Trade Log ({filteredTrades.length} entries)
            </h3>
            <p className="text-xs text-slate-400">
              Executed target weight transitions with one-way slippage deduction ({config.slippageBps} bps)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Filter className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={tickerFilter}
                onChange={(e) => setTickerFilter(e.target.value)}
                placeholder="Filter ticker..."
                aria-label="Filter trade log by ticker"
                className="w-36 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <select
              value={sideFilter}
              onChange={(e) => setSideFilter(e.target.value as 'ALL' | TradeRecord['side'])}
              aria-label="Filter trade log by side"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              <span>Export Trade Log CSV</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500"
            >
              <Download className="h-3.5 w-3.5 text-sky-400" />
              <span>Export Trade Log JSON</span>
            </button>
          </div>
        </div>

        <div className="max-h-96 overflow-auto rounded-lg border border-slate-800">
          <table
            data-testid="trade-log-table"
            className="w-full border-collapse text-left font-mono text-xs tabular-nums"
          >
            <thead className="sticky top-0 bg-slate-950 text-slate-400">
              <tr className="border-b border-slate-800">
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Ticker</th>
                <th className="px-3 py-2">Side</th>
                <th className="px-3 py-2 text-right">Prev Wt</th>
                <th className="px-3 py-2 text-right">Target Wt</th>
                <th className="px-3 py-2 text-right">Delta Wt</th>
                <th className="px-3 py-2 text-right">Price</th>
                <th className="px-3 py-2 text-right">Notional</th>
                <th className="px-3 py-2 text-right">Slippage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredTrades.slice(0, 250).map((t, idx) => (
                <tr key={`${t.date}-${t.ticker}-${idx}`} className="hover:bg-slate-800/40">
                  <td className="px-3 py-1.5 text-slate-300">{t.date}</td>
                  <td className="px-3 py-1.5 font-semibold text-slate-100">{t.ticker}</td>
                  <td className="px-3 py-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        t.side === 'BUY' || t.side === 'COVER'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {t.side}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-right text-slate-400">
                    {(t.prevWeight * 100).toFixed(1)}%
                  </td>
                  <td className="px-3 py-1.5 text-right text-slate-200">
                    {(t.targetWeight * 100).toFixed(1)}%
                  </td>
                  <td className="px-3 py-1.5 text-right text-slate-300">
                    {t.deltaWeight >= 0 ? '+' : ''}
                    {(t.deltaWeight * 100).toFixed(1)}%
                  </td>
                  <td className="px-3 py-1.5 text-right text-slate-300">
                    ${t.price.toFixed(2)}
                  </td>
                  <td className="px-3 py-1.5 text-right text-slate-200">
                    {formatCurrency(t.notionalDelta)}
                  </td>
                  <td className="px-3 py-1.5 text-right text-amber-300">
                    ${t.slippageCost.toFixed(2)}
                  </td>
                </tr>
              ))}
              {filteredTrades.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-6 text-center text-slate-500">
                    No trades match the active filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {filteredTrades.length > 250 && (
            <div className="border-t border-slate-800 bg-slate-950/90 px-3 py-2 text-center font-mono text-[11px] text-slate-400">
              Showing first 250 of {filteredTrades.length} trades. Export CSV/JSON for complete log.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
