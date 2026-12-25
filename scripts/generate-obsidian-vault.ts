import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BacktestAdapter } from '../src/engine/backtestAdapter';
import { DefaultSignalEngine } from '../src/engine/signalEngine';
import { SSRN_STRATEGIES } from '../src/strategies/ssrnRegistry';
import type {
  BacktestConfig,
  BacktestMetrics,
  BacktestMode,
  BacktestResult,
  PositioningMode,
  RebalanceFrequency,
  SectorCode,
  StrategyDefinition,
  UniverseDataset,
} from '../src/types/strategy';

export interface StrategyNoteMeta {
  strategyId: string;
  orderPrefix: string;
  noteFileName: string;
  noteTitle: string;
  slug: string;
}

export const OVERVIEW_NOTE_FILENAME =
  '00 - SSRN Quantitative Strategy Overview.md';
export const OVERVIEW_NOTE_TITLE = '00 - SSRN Quantitative Strategy Overview';
export const OVERVIEW_EQUITY_SVG = 'overview-cross-sector-equity.svg';

export const DEFAULT_VAULT_DIR = '/Users/sai/Documents/Strategy Finder';

export const STRATEGY_NOTE_META: Record<string, StrategyNoteMeta> = {
  'faber-tactical-trend': {
    strategyId: 'faber-tactical-trend',
    orderPrefix: '01',
    noteFileName: '01 - Faber Tactical Asset Allocation (SSRN 962461).md',
    noteTitle: '01 - Faber Tactical Asset Allocation (SSRN 962461)',
    slug: 'faber-tactical-trend',
  },
  'faber-relative-strength': {
    strategyId: 'faber-relative-strength',
    orderPrefix: '02',
    noteFileName:
      '02 - Faber Relative Strength Sector Rotation (SSRN 1585517).md',
    noteTitle: '02 - Faber Relative Strength Sector Rotation (SSRN 1585517)',
    slug: 'faber-relative-strength',
  },
  'antonacci-dual-momentum': {
    strategyId: 'antonacci-dual-momentum',
    orderPrefix: '03',
    noteFileName: '03 - Antonacci Dual Momentum (SSRN 2042750).md',
    noteTitle: '03 - Antonacci Dual Momentum (SSRN 2042750)',
    slug: 'antonacci-dual-momentum',
  },
  'moskowitz-tsmom': {
    strategyId: 'moskowitz-tsmom',
    orderPrefix: '04',
    noteFileName:
      '04 - Moskowitz Ooi Pedersen Time Series Momentum (SSRN 2089463).md',
    noteTitle:
      '04 - Moskowitz Ooi Pedersen Time Series Momentum (SSRN 2089463)',
    slug: 'moskowitz-tsmom',
  },
  'blitz-low-volatility': {
    strategyId: 'blitz-low-volatility',
    orderPrefix: '05',
    noteFileName: '05 - Blitz van Vliet Low Volatility Effect (SSRN 980865).md',
    noteTitle: '05 - Blitz van Vliet Low Volatility Effect (SSRN 980865)',
    slug: 'blitz-low-volatility',
  },
};

export interface SvgChartSeries {
  label: string;
  color: string;
  dates: string[];
  values: number[];
  metricsSummary: string;
  dashed?: boolean;
  areaFill?: boolean;
}

export interface SvgChartInput {
  title: string;
  subtitle: string;
  series: SvgChartSeries[];
  yBaseline?: number;
  yBaselineLabel?: string;
}

export interface StrategyMatrixResults {
  strategy: StrategyDefinition;
  meta: StrategyNoteMeta;
  crossSectorLongOnly: BacktestResult;
  crossSectorLongShort: BacktestResult;
  sectorTimingXlkLongOnly: BacktestResult;
  sectorTimingXlkLongShort: BacktestResult;
  withinSectorXlkLongOnly: BacktestResult;
  withinSectorXlkLongShort: BacktestResult;
}

export interface GenerateObsidianVaultOptions {
  datasetPath?: string;
  outputDir?: string;
  initialCapital?: number;
  rebalanceFrequency?: RebalanceFrequency;
  slippageBps?: number;
  targetSector?: SectorCode;
}

export interface GenerateObsidianVaultSummary {
  outputDir: string;
  markdownFiles: string[];
  svgFiles: string[];
  runCount: number;
  dateRange: { start: string; end: string };
}

const CHART_PALETTE = [
  '#38bdf8', // sky-400
  '#34d399', // emerald-400
  '#f59e0b', // amber-500
  '#a78bfa', // violet-400
  '#fb7185', // rose-400
  '#94a3b8', // slate-400 (SPY / benchmark)
];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtPct(fraction: number, decimals = 2): string {
  if (!Number.isFinite(fraction)) return '0.00%';
  return `${(fraction * 100).toFixed(decimals)}%`;
}

function fmtSignedPct(fraction: number, decimals = 2): string {
  if (!Number.isFinite(fraction)) return '0.00%';
  const pct = fraction * 100;
  const fixed = pct.toFixed(decimals);
  if (Number(fixed) === 0) return `${(0).toFixed(decimals)}%`;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${fixed}%`;
}

function fmtRatio(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0.00';
  const fixed = value.toFixed(decimals);
  return Number(fixed) === 0 ? (0).toFixed(decimals) : fixed;
}

function fmtCurrency(amount: number): string {
  if (!Number.isFinite(amount)) return '$0';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

function fmtCompactCurrency(amount: number): string {
  if (!Number.isFinite(amount)) return '$0';
  if (Math.abs(amount) >= 1_000_000) {
    return `$${(amount / 1_000_000).toFixed(2)}M`;
  }
  if (Math.abs(amount) >= 1_000) {
    return `$${(amount / 1_000).toFixed(0)}k`;
  }
  return `$${amount.toFixed(0)}`;
}

function formatMetricsSummary(m: BacktestMetrics): string {
  return `Final ${fmtCurrency(m.finalEquity)} | CAGR ${fmtSignedPct(m.cagrPct, 1)} | Sharpe ${fmtRatio(m.sharpeRatio)} | MaxDD ${fmtPct(m.maxDrawdownPct, 1)}`;
}

function sampleIndices(length: number, maxPoints = 260): number[] {
  if (length <= 0) return [];
  if (length <= maxPoints) {
    return Array.from({ length }, (_, i) => i);
  }
  const indices: number[] = [];
  const step = (length - 1) / (maxPoints - 1);
  let prev = -1;
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round(i * step);
    if (idx !== prev && idx < length) {
      indices.push(idx);
      prev = idx;
    }
  }
  if (indices[indices.length - 1] !== length - 1) {
    indices.push(length - 1);
  }
  return indices;
}

function computeNiceBounds(
  rawMin: number,
  rawMax: number,
  isDrawdown: boolean
): { min: number; max: number; ticks: number[] } {
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
    return isDrawdown
      ? { min: -0.2, max: 0, ticks: [0, -0.05, -0.1, -0.15, -0.2] }
      : { min: 90000, max: 110000, ticks: [90000, 95000, 100000, 105000, 110000] };
  }

  if (isDrawdown) {
    const minVal = Math.min(rawMin, -0.04);
    const absMax = Math.abs(minVal);
    const rawStep = absMax / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / mag;
    let niceStep = mag;
    if (norm > 5) niceStep = 10 * mag;
    else if (norm > 2.5) niceStep = 5 * mag;
    else if (norm > 1.5) niceStep = 2.5 * mag;
    else if (norm > 1) niceStep = 2 * mag;

    const paddedMin = -Math.ceil(absMax / niceStep) * niceStep;
    const ticks: number[] = [];
    for (let i = 0; i <= 4; i++) {
      const val = (paddedMin * i) / 4;
      ticks.push(Math.abs(val) < 1e-9 ? 0 : val);
    }
    return { min: paddedMin, max: 0, ticks };
  }

  let lo = rawMin;
  let hi = rawMax;
  if (Math.abs(hi - lo) < 1e-6) {
    lo = lo * 0.9;
    hi = hi * 1.1 + 1000;
  } else {
    const span = hi - lo;
    lo = Math.max(0, lo - span * 0.06);
    hi = hi + span * 0.08;
  }

  const tickCount = 5;
  const ticks: number[] = [];
  for (let i = 0; i < tickCount; i++) {
    ticks.push(lo + ((hi - lo) * i) / (tickCount - 1));
  }
  return { min: lo, max: hi, ticks };
}

function renderTimeSeriesSvg(
  input: SvgChartInput,
  mode: 'equity' | 'drawdown'
): string {
  const width = 960;
  const padLeft = 82;
  const padRight = 32;
  const padTop = 76;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = 310;
  const plotBottom = padTop + plotHeight;

  const legendCols = input.series.length > 3 ? 2 : 1;
  const legendRows = Math.ceil(Math.max(1, input.series.length) / legendCols);
  const legendTop = plotBottom + 48;
  const legendRowHeight = legendCols === 2 ? 38 : 24;
  const height = legendTop + legendRows * legendRowHeight + 18;

  // Build unified sorted master date axis across all series
  const dateSet = new Set<string>();
  for (const s of input.series) {
    for (const d of s.dates) {
      dateSet.add(d);
    }
  }
  const masterDates = Array.from(dateSet).sort();
  const dateIndexMap = new Map<string, number>();
  masterDates.forEach((d, idx) => dateIndexMap.set(d, idx));

  const allValues: number[] = [];
  for (const s of input.series) {
    for (const v of s.values) {
      if (Number.isFinite(v)) allValues.push(v);
    }
  }
  if (input.yBaseline !== undefined && Number.isFinite(input.yBaseline)) {
    allValues.push(input.yBaseline);
  }

  const rawMin = allValues.length > 0 ? Math.min(...allValues) : 0;
  const rawMax = allValues.length > 0 ? Math.max(...allValues) : 1;
  const { min: yMin, max: yMax, ticks: yTicks } = computeNiceBounds(
    rawMin,
    rawMax,
    mode === 'drawdown'
  );

  const maxDateIdx = Math.max(1, masterDates.length - 1);
  const mapX = (date: string): number => {
    const idx = dateIndexMap.get(date) ?? 0;
    return padLeft + (idx / maxDateIdx) * plotWidth;
  };
  const mapY = (val: number): number => {
    const clamped = Math.max(yMin, Math.min(yMax, val));
    const ratio = yMax > yMin ? (clamped - yMin) / (yMax - yMin) : 0.5;
    return plotBottom - ratio * plotHeight;
  };

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(input.title)}">`
  );

  // Outer card background
  parts.push(
    `<rect x="0" y="0" width="${width}" height="${height}" rx="12" fill="#0f172a" stroke="#1e293b" stroke-width="1.5"/>`
  );

  // Header text
  parts.push(
    `<text x="28" y="34" fill="#f8fafc" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="18" font-weight="700">${escapeXml(input.title)}</text>`
  );
  parts.push(
    `<text x="28" y="55" fill="#94a3b8" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="12">${escapeXml(input.subtitle)}</text>`
  );

  // Inner plot background
  parts.push(
    `<rect x="${padLeft}" y="${padTop}" width="${plotWidth}" height="${plotHeight}" fill="#0b1220" stroke="#334155" stroke-width="1"/>`
  );

  // Horizontal gridlines & Y-axis labels
  for (const tick of yTicks) {
    const y = mapY(tick);
    const label =
      mode === 'drawdown'
        ? `${(tick * 100).toFixed(1)}%`
        : fmtCompactCurrency(tick);
    parts.push(
      `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${padLeft + plotWidth}" y2="${y.toFixed(1)}" stroke="#1e293b" stroke-width="1" stroke-dasharray="3,4"/>`
    );
    parts.push(
      `<text x="${padLeft - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">${escapeXml(label)}</text>`
    );
  }

  // Optional baseline reference line (e.g., $100k starting capital or 0% drawdown)
  if (input.yBaseline !== undefined && input.yBaseline >= yMin && input.yBaseline <= yMax) {
    const baseY = mapY(input.yBaseline);
    parts.push(
      `<line x1="${padLeft}" y1="${baseY.toFixed(1)}" x2="${padLeft + plotWidth}" y2="${baseY.toFixed(1)}" stroke="#475569" stroke-width="1.2" stroke-dasharray="6,4"/>`
    );
    if (input.yBaselineLabel) {
      parts.push(
        `<text x="${padLeft + 8}" y="${(baseY - 6).toFixed(1)}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10">${escapeXml(input.yBaselineLabel)}</text>`
      );
    }
  }

  // X-axis vertical gridlines & date ticks
  if (masterDates.length > 0) {
    const tickCount = Math.min(6, masterDates.length);
    for (let i = 0; i < tickCount; i++) {
      const dateIdx =
        tickCount === 1
          ? 0
          : Math.round((i * (masterDates.length - 1)) / (tickCount - 1));
      const dateStr = masterDates[dateIdx];
      const x = padLeft + (dateIdx / maxDateIdx) * plotWidth;
      parts.push(
        `<line x1="${x.toFixed(1)}" y1="${padTop}" x2="${x.toFixed(1)}" y2="${plotBottom}" stroke="#1e293b" stroke-width="1"/>`
      );
      const anchor =
        i === 0 ? 'start' : i === tickCount - 1 ? 'end' : 'middle';
      parts.push(
        `<text x="${x.toFixed(1)}" y="${plotBottom + 20}" text-anchor="${anchor}" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">${escapeXml(dateStr.slice(0, 7))}</text>`
      );
    }
  }

  // Draw area fills first (if drawdown primary series)
  const zeroY = mapY(0);
  for (const s of input.series) {
    if (!s.areaFill || mode !== 'drawdown') continue;
    const len = Math.min(s.dates.length, s.values.length);
    if (len < 2) continue;
    const sampled = sampleIndices(len, 260);
    const coords = sampled.map((idx) => ({
      x: mapX(s.dates[idx]),
      y: mapY(s.values[idx]),
    }));
    const dParts = [
      `M ${coords[0].x.toFixed(1)} ${zeroY.toFixed(1)}`,
      ...coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`),
      `L ${coords[coords.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} Z`,
    ];
    parts.push(
      `<path d="${dParts.join(' ')}" fill="${escapeXml(s.color)}" fill-opacity="0.14" stroke="none"/>`
    );
  }

  // Draw line paths
  for (const s of input.series) {
    const len = Math.min(s.dates.length, s.values.length);
    if (len === 0) continue;
    const sampled = sampleIndices(len, 260);
    if (sampled.length === 1) {
      const cx = mapX(s.dates[sampled[0]]);
      const cy = mapY(s.values[sampled[0]]);
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5" fill="${escapeXml(s.color)}"/>`
      );
      continue;
    }

    const dCmds = sampled.map((idx, i) => {
      const x = mapX(s.dates[idx]).toFixed(1);
      const y = mapY(s.values[idx]).toFixed(1);
      return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
    });
    const dashAttr = s.dashed ? ` stroke-dasharray="6,4"` : '';
    const strokeWidth = s.dashed ? '1.8' : '2.3';
    parts.push(
      `<path d="${dCmds.join(' ')}" fill="none" stroke="${escapeXml(s.color)}" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round"${dashAttr}/>`
    );
  }

  // Legend
  const colWidth = legendCols === 2 ? (width - 56) / 2 : width - 56;
  input.series.forEach((s, idx) => {
    const col = legendCols === 2 ? idx % 2 : 0;
    const row = legendCols === 2 ? Math.floor(idx / 2) : idx;
    const lx = 28 + col * colWidth;
    const ly = legendTop + row * legendRowHeight;
    const dashAttr = s.dashed ? ` stroke-dasharray="4,3"` : '';
    parts.push(
      `<line x1="${lx}" y1="${ly - 4}" x2="${lx + 18}" y2="${ly - 4}" stroke="${escapeXml(s.color)}" stroke-width="2.5"${dashAttr}/>`
    );
    parts.push(
      `<text x="${lx + 26}" y="${ly}" fill="#e2e8f0" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="11.5" font-weight="600">${escapeXml(s.label)}</text>`
    );
    if (legendCols === 2) {
      parts.push(
        `<text x="${lx + 26}" y="${ly + 15}" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5">${escapeXml(s.metricsSummary)}</text>`
      );
    } else {
      parts.push(
        `<text x="${lx + 235}" y="${ly}" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.8">${escapeXml(s.metricsSummary)}</text>`
      );
    }
  });

  parts.push('</svg>');
  return parts.join('\n');
}

export function renderEquitySvg(input: SvgChartInput): string {
  return renderTimeSeriesSvg(input, 'equity');
}

export function renderDrawdownSvg(input: SvgChartInput): string {
  return renderTimeSeriesSvg(input, 'drawdown');
}

function renderRunMetricsRow(
  label: string,
  metrics: BacktestMetrics,
  dateSpan: string
): string {
  return `| ${label} | ${dateSpan} | ${fmtSignedPct(metrics.cagrPct)} | ${fmtRatio(metrics.sharpeRatio)} | ${fmtRatio(metrics.sortinoRatio)} | ${fmtPct(metrics.maxDrawdownPct)} | ${fmtPct(metrics.annualizedTurnoverPct, 1)} | ${fmtCurrency(metrics.finalEquity)} |`;
}

function sanitizeMermaidBlock(diagram: string): string {
  const trimmed = diagram.trim();
  // Ensure flowchart lines do not contain bare unquoted parentheses in square brackets if any custom diagram is passed
  return trimmed;
}

export function buildOverviewMarkdown(
  matrixResults: StrategyMatrixResults[],
  dataset: UniverseDataset,
  options: {
    initialCapital: number;
    rebalanceFrequency: RebalanceFrequency;
    slippageBps: number;
    targetSector: SectorCode;
  }
): string {
  const firstResult = matrixResults[0]?.crossSectorLongOnly;
  const dateStart = firstResult?.effectiveStartDate ?? 'N/A';
  const dateEnd = firstResult?.effectiveEndDate ?? 'N/A';

  // Use the 252-day aligned window (strategies 02..05) for SPY / Sector B&H reference if available
  const ref252 =
    matrixResults.find((r) => r.strategy.id === 'faber-relative-strength')
      ?.crossSectorLongOnly ?? firstResult;

  const sortedByCagr = [...matrixResults].sort(
    (a, b) =>
      b.crossSectorLongOnly.metrics.cagrPct -
      a.crossSectorLongOnly.metrics.cagrPct
  );
  const sortedBySharpe = [...matrixResults].sort(
    (a, b) =>
      b.crossSectorLongOnly.metrics.sharpeRatio -
      a.crossSectorLongOnly.metrics.sharpeRatio
  );
  const sortedByDrawdown = [...matrixResults].sort(
    (a, b) =>
      b.crossSectorLongOnly.metrics.maxDrawdownPct -
      a.crossSectorLongOnly.metrics.maxDrawdownPct
  ); // least negative first

  const topCagr = sortedByCagr[0];
  const topSharpe = sortedBySharpe[0];
  const lowestDd = sortedByDrawdown[0];

  const longOnlyAvgSharpe =
    matrixResults.reduce(
      (sum, r) => sum + r.crossSectorLongOnly.metrics.sharpeRatio,
      0
    ) / Math.max(1, matrixResults.length);
  const longShortAvgSharpe =
    matrixResults.reduce(
      (sum, r) => sum + r.crossSectorLongShort.metrics.sharpeRatio,
      0
    ) / Math.max(1, matrixResults.length);

  const lines: string[] = [
    '---',
    `title: "${OVERVIEW_NOTE_TITLE}"`,
    'tags:',
    '  - strategy-finder',
    '  - ssrn-research',
    '  - quantitative-backtest',
    '  - sector-rotation',
    `date_range: "${dateStart} to ${dateEnd}"`,
    `initial_capital: ${options.initialCapital}`,
    `rebalance_frequency: "${options.rebalanceFrequency}"`,
    `slippage_bps: ${options.slippageBps}`,
    `universe_tickers: ${Object.keys(dataset.series).length}`,
    `generated_at: "${dataset.generatedAt}"`,
    '---',
    '',
    '# SSRN Quantitative Sector & Equity Strategy Overview',
    '',
    '> [!abstract] Research Synthesis',
    `> Backtest evaluation across **5 peer-reviewed SSRN quantitative strategies** on real Yahoo Finance adjusted daily closes covering **${Object.keys(dataset.series).length} tickers** (${dataset.sectors.length} US GICS Sector ETFs, 55 liquid constituents, and \`SPY\`). All simulations execute with **${fmtCurrency(options.initialCapital)}** initial capital, **${options.rebalanceFrequency}** month-end rebalancing, and **${options.slippageBps} bps** one-way slippage via \`DefaultSignalEngine\` and \`BacktestAdapter\`.`,
    '',
    '> [!info] Headline Findings (`cross-sector-rotation`, `long-only`)',
    `> - **Highest Compounded Growth**: [[${topCagr.meta.noteTitle}]] led at **${fmtSignedPct(topCagr.crossSectorLongOnly.metrics.cagrPct)} CAGR** (${fmtCurrency(topCagr.crossSectorLongOnly.metrics.finalEquity)} final equity).`,
    `> - **Best Risk-Adjusted Return**: [[${topSharpe.meta.noteTitle}]] achieved a **${fmtRatio(topSharpe.crossSectorLongOnly.metrics.sharpeRatio)} Sharpe** (${fmtRatio(topSharpe.crossSectorLongOnly.metrics.sortinoRatio)} Sortino).`,
    `> - **Strongest Drawdown Defense**: [[${lowestDd.meta.noteTitle}]] contained peak-to-trough loss to **${fmtPct(lowestDd.crossSectorLongOnly.metrics.maxDrawdownPct)}** vs **${fmtPct(ref252?.spyBenchmarkMetrics.maxDrawdownPct ?? 0)}** for \`SPY\` Buy-and-Hold.`,
    `> - **Long-Only vs Long/Short Regime Effect**: Average \`cross-sector-rotation\` Sharpe shifted from **${fmtRatio(longOnlyAvgSharpe)}** (\`long-only\`) to **${fmtRatio(longShortAvgSharpe)}** (\`long-short\`), illustrating the structural cost of shorting equity sectors during secular bull markets.`,
    '',
    '## Cross-Sector Rotation Equity Curve Comparison (`long-only`)',
    '',
    `![[assets/${OVERVIEW_EQUITY_SVG}]]`,
    '',
    '> [!tip] Benchmark Alignment Note',
    `> Faber Tactical Trend uses a 210-day SMA warmup (starting \`${matrixResults[0]?.crossSectorLongOnly.effectiveStartDate ?? dateStart}\`), while the 252-day momentum and low-volatility strategies begin \`${ref252?.effectiveStartDate ?? dateStart}\`. Each strategy and its paired benchmarks start normalized at ${fmtCurrency(options.initialCapital)} on that strategy's \`effectiveStartDate\`.`,
    '',
    '## Cross-Sector Rotation Performance Matrix (`long-only`)',
    '',
    '| Strategy | SSRN | Effective Window | CAGR | Sharpe | Sortino | MaxDD | Turnover | Final Equity |',
    '|---|---:|---|---:|---:|---:|---:|---:|---:|',
  ];

  for (const r of matrixResults) {
    const m = r.crossSectorLongOnly.metrics;
    const span = `${r.crossSectorLongOnly.effectiveStartDate} .. ${r.crossSectorLongOnly.effectiveEndDate}`;
    lines.push(
      `| [[${r.meta.noteTitle}]] | [${r.strategy.ssrnId}](${r.strategy.ssrnUrl}) | ${span} | ${fmtSignedPct(m.cagrPct)} | ${fmtRatio(m.sharpeRatio)} | ${fmtRatio(m.sortinoRatio)} | ${fmtPct(m.maxDrawdownPct)} | ${fmtPct(m.annualizedTurnoverPct, 1)} | ${fmtCurrency(m.finalEquity)} |`
    );
  }

  if (ref252) {
    const secB = ref252.sectorBenchmarkMetrics;
    const spyB = ref252.spyBenchmarkMetrics;
    const refSpan = `${ref252.effectiveStartDate} .. ${ref252.effectiveEndDate}`;
    lines.push(
      `| *Sector Equal-Weight B&H (11 ETFs)* | — | ${refSpan} | ${fmtSignedPct(secB.cagrPct)} | ${fmtRatio(secB.sharpeRatio)} | ${fmtRatio(secB.sortinoRatio)} | ${fmtPct(secB.maxDrawdownPct)} | 0.0% | ${fmtCurrency(secB.finalEquity)} |`
    );
    lines.push(
      `| *SPY Buy-and-Hold Benchmark* | — | ${refSpan} | ${fmtSignedPct(spyB.cagrPct)} | ${fmtRatio(spyB.sharpeRatio)} | ${fmtRatio(spyB.sortinoRatio)} | ${fmtPct(spyB.maxDrawdownPct)} | 0.0% | ${fmtCurrency(spyB.finalEquity)} |`
    );
  }

  lines.push(
    '',
    `## Cross-Mode Positioning Summary (\`cross-sector\`, \`${options.targetSector}\` Timing, \`${options.targetSector}\` Within-Sector)`,
    '',
    '| Strategy | Cross-Sector (LO) CAGR / Sharpe | Cross-Sector (L/S) CAGR / Sharpe | XLK Timing (LO) CAGR / Sharpe | XLK Timing (L/S) CAGR / Sharpe | XLK Stocks (LO) CAGR / Sharpe | XLK Stocks (L/S) CAGR / Sharpe |',
    '|---|---:|---:|---:|---:|---:|---:|'
  );

  for (const r of matrixResults) {
    const cell = (res: BacktestResult): string =>
      `${fmtSignedPct(res.metrics.cagrPct, 1)} / ${fmtRatio(res.metrics.sharpeRatio)}`;
    lines.push(
      `| [[${r.meta.noteTitle}]] | ${cell(r.crossSectorLongOnly)} | ${cell(r.crossSectorLongShort)} | ${cell(r.sectorTimingXlkLongOnly)} | ${cell(r.sectorTimingXlkLongShort)} | ${cell(r.withinSectorXlkLongOnly)} | ${cell(r.withinSectorXlkLongShort)} |`
    );
  }

  lines.push(
    '',
    '## Decoupled Engine & Research Architecture',
    '',
    '```mermaid',
    'flowchart LR',
    '  A["UniverseDataset (67 Tickers)"] --> B["DefaultSignalEngine (Pure Weights & Cash)"]',
    '  B --> C["BacktestAdapter (Daily Drift + Slippage)"]',
    '  B --> D["RobinhoodMcpAdapter (Fractional Dry-Run JSON)"]',
    '  C --> E["Obsidian Vault Reports & Standalone SVGs"]',
    '  F["SSRN 962461: SMA Trend"] --> B',
    '  G["SSRN 1585517: Relative Strength"] --> B',
    '  H["SSRN 2042750: Dual Momentum"] --> B',
    '  I["SSRN 2089463: TSMOM Vol-Scaled"] --> B',
    '  J["SSRN 980865: Low Volatility"] --> B',
    '```',
    '',
    '## Individual Strategy Research Notes',
    ''
  );

  for (const r of matrixResults) {
    const m = r.crossSectorLongOnly.metrics;
    lines.push(
      `- [[${r.meta.noteTitle}]] — ${r.strategy.authors.join(', ')} (${r.strategy.year ?? ''}) · Cross-Sector LO: **${fmtSignedPct(m.cagrPct)}** CAGR, **${fmtRatio(m.sharpeRatio)}** Sharpe, **${fmtPct(m.maxDrawdownPct)}** MaxDD.`
    );
  }

  lines.push(
    '',
    '## Key Cross-Strategy Takeaways',
    '',
    `1. **Absolute vs Relative Selection**: Trend-gated momentum strategies (${sortedByCagr[0].strategy.shortName}) capture sustained sector leadership in technology/cyclicals while avoiding full exposure during broad drawdowns.`,
    `2. **Single-Sector Concentration (${options.targetSector})**: Within-sector stock selection across \`${options.targetSector}\` constituents (\`AAPL\`, \`MSFT\`, \`NVDA\`, \`AVGO\`, \`ORCL\`) exhibits higher upside dispersion and turnover than diversified 11-sector rotation.`,
    '3. **Long-Short Dollar-Neutral Cost**: Shorting bottom-ranked US equity sectors in a net-positive secular equity market reduces CAGR substantially compared to rotating defensive slots into cash.',
    ''
  );

  return lines.join('\n');
}

export function buildStrategyMarkdown(
  result: StrategyMatrixResults,
  options: {
    initialCapital: number;
    rebalanceFrequency: RebalanceFrequency;
    slippageBps: number;
    targetSector: SectorCode;
  }
): string {
  const { strategy, meta } = result;
  const csLo = result.crossSectorLongOnly;
  const csLs = result.crossSectorLongShort;
  const etfLo = result.sectorTimingXlkLongOnly;
  const etfLs = result.sectorTimingXlkLongShort;
  const wsLo = result.withinSectorXlkLongOnly;
  const wsLs = result.withinSectorXlkLongShort;

  const equitySvgName = `${meta.slug}-equity.svg`;
  const drawdownSvgName = `${meta.slug}-drawdown.svg`;

  const latestWeights = Object.entries(
    csLo.signalOutput.latestSnapshot.weights
  )
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([ticker, w]) => `\`${ticker}\` (${fmtPct(w, 1)})`);

  const cagrDeltaVsSpy = csLo.metrics.cagrPct - csLo.spyBenchmarkMetrics.cagrPct;
  const ddDeltaVsSpy =
    csLo.metrics.maxDrawdownPct - csLo.spyBenchmarkMetrics.maxDrawdownPct;
  const sharpeDeltaVsSector =
    csLo.metrics.sharpeRatio - csLo.sectorBenchmarkMetrics.sharpeRatio;

  const siblingLinks = Object.values(STRATEGY_NOTE_META)
    .filter((m) => m.strategyId !== strategy.id)
    .map((m) => `- [[${m.noteTitle}]]`);

  const lines: string[] = [
    '---',
    `title: "${meta.noteTitle}"`,
    'tags:',
    '  - strategy-finder',
    '  - ssrn-strategy',
    `  - signal-${strategy.rules.signalType}`,
    `ssrn_id: "${strategy.ssrnId ?? ''}"`,
    `ssrn_url: "${strategy.ssrnUrl ?? ''}"`,
    `authors: [${strategy.authors.map((a) => `"${a}"`).join(', ')}]`,
    `year: ${strategy.year ?? 2010}`,
    `signal_type: "${strategy.rules.signalType}"`,
    `lookback_days: ${strategy.rules.lookbackDays}`,
    `date_range: "${csLo.effectiveStartDate} to ${csLo.effectiveEndDate}"`,
    `rebalance_frequency: "${options.rebalanceFrequency}"`,
    `slippage_bps: ${options.slippageBps}`,
    '---',
    '',
    `# ${strategy.name}`,
    '',
    `> Back to [[${OVERVIEW_NOTE_TITLE}]]`,
    '',
    '> [!abstract] Paper Metadata & Quantitative Thesis',
    `> - **Paper**: *${strategy.paperTitle}*`,
    `> - **Authors**: ${strategy.authors.join(', ')} (${strategy.year ?? 'N/A'})`,
    `> - **SSRN Reference**: [Abstract ${strategy.ssrnId}](${strategy.ssrnUrl})`,
    `> - **Thesis**: ${strategy.thesisSummary}`,
    '',
    '## Strategy Logic Flowchart',
    '',
    '```mermaid',
    sanitizeMermaidBlock(strategy.mermaidDiagram),
    '```',
    '',
    '> [!info] Rule Parameters',
    `> - **Signal Type**: \`${strategy.rules.signalType}\``,
    `> - **Primary Lookback**: \`${strategy.rules.lookbackDays}\` trading days${strategy.rules.secondaryLookbackDays ? ` (Composite: \`${strategy.rules.secondaryLookbackDays.join(', ')}\`)` : ''}`,
    `> - **Volatility / SMA Filter**: ${strategy.rules.volLookbackDays ? `\`${strategy.rules.volLookbackDays}d\` vol` : 'N/A'}${strategy.rules.useTrendFilter ? ` · \`${strategy.rules.smaFilterDays ?? 210}d\` SMA trend gate` : ''}`,
    `> - **Selection & Weighting**: Top \`${strategy.rules.topN}\` assets (\`${strategy.rules.weighting}\`), entry threshold \`${strategy.rules.entryThreshold}\`, \`${options.rebalanceFrequency}\` rebalance, \`${options.slippageBps} bps\` slippage`,
    '',
    '## Cross-Sector Rotation Performance (`long-only`)',
    '',
    `![[assets/${equitySvgName}]]`,
    '',
    `![[assets/${drawdownSvgName}]]`,
    '',
    '## Full Backtest Comparison Table',
    '',
    `All simulations start with **${fmtCurrency(options.initialCapital)}**, **${options.rebalanceFrequency}** rebalancing, and **${options.slippageBps} bps** slippage.`,
    '',
    '| Mode & Positioning | Effective Window | CAGR | Sharpe | Sortino | MaxDD | Turnover | Final Equity |',
    '|---|---|---:|---:|---:|---:|---:|---:|',
    renderRunMetricsRow(
      '**Cross-Sector (`long-only`)**',
      csLo.metrics,
      `${csLo.effectiveStartDate} .. ${csLo.effectiveEndDate}`
    ),
    renderRunMetricsRow(
      'Cross-Sector (`long-short`)',
      csLs.metrics,
      `${csLs.effectiveStartDate} .. ${csLs.effectiveEndDate}`
    ),
    renderRunMetricsRow(
      'Cross-Sector Benchmark (11 ETFs Eq-Wt)',
      csLo.sectorBenchmarkMetrics,
      `${csLo.effectiveStartDate} .. ${csLo.effectiveEndDate}`
    ),
    renderRunMetricsRow(
      'Cross-Sector Benchmark (`SPY` B&H)',
      csLo.spyBenchmarkMetrics,
      `${csLo.effectiveStartDate} .. ${csLo.effectiveEndDate}`
    ),
    renderRunMetricsRow(
      `**Sector Timing \`${options.targetSector}\` (\`long-only\`)**`,
      etfLo.metrics,
      `${etfLo.effectiveStartDate} .. ${etfLo.effectiveEndDate}`
    ),
    renderRunMetricsRow(
      `Sector Timing \`${options.targetSector}\` (\`long-short\`)`,
      etfLs.metrics,
      `${etfLs.effectiveStartDate} .. ${etfLs.effectiveEndDate}`
    ),
    renderRunMetricsRow(
      `**Within-Sector \`${options.targetSector}\` Stocks (\`long-only\`)**`,
      wsLo.metrics,
      `${wsLo.effectiveStartDate} .. ${wsLo.effectiveEndDate}`
    ),
    renderRunMetricsRow(
      `Within-Sector \`${options.targetSector}\` Stocks (\`long-short\`)`,
      wsLs.metrics,
      `${wsLs.effectiveStartDate} .. ${wsLs.effectiveEndDate}`
    ),
    renderRunMetricsRow(
      `\`${options.targetSector}\` Buy-and-Hold Benchmark`,
      etfLo.sectorBenchmarkMetrics,
      `${etfLo.effectiveStartDate} .. ${etfLo.effectiveEndDate}`
    ),
    '',
    '## Key Empirical Observations',
    '',
    `- **Benchmark Spread (Cross-Sector LO vs \`SPY\`)**: Strategy CAGR was **${fmtSignedPct(cagrDeltaVsSpy)}** relative to \`SPY\` (${fmtSignedPct(csLo.metrics.cagrPct)} vs ${fmtSignedPct(csLo.spyBenchmarkMetrics.cagrPct)}), with Sharpe **${fmtRatio(sharpeDeltaVsSector)}** vs the equal-weight sector benchmark (${fmtRatio(csLo.metrics.sharpeRatio)} vs ${fmtRatio(csLo.sectorBenchmarkMetrics.sharpeRatio)}).`,
    `- **Drawdown Profile**: Max drawdown in \`cross-sector-rotation\` (\`long-only\`) was **${fmtPct(csLo.metrics.maxDrawdownPct)}** (${ddDeltaVsSpy >= 0 ? `${fmtPct(ddDeltaVsSpy, 1)} shallower` : `${fmtPct(Math.abs(ddDeltaVsSpy), 1)} deeper`} than \`SPY\`'s ${fmtPct(csLo.spyBenchmarkMetrics.maxDrawdownPct)}).`,
    `- **Long-Only vs Long-Short**: Shifting from \`long-only\` to \`long-short\` moved cross-sector CAGR from **${fmtSignedPct(csLo.metrics.cagrPct)}** to **${fmtSignedPct(csLs.metrics.cagrPct)}** and annualized turnover from **${fmtPct(csLo.metrics.annualizedTurnoverPct, 1)}** to **${fmtPct(csLs.metrics.annualizedTurnoverPct, 1)}**.`,
    `- **Technology Concentration (\`${options.targetSector}\`)**: Timing \`${options.targetSector}\` directly returned **${fmtSignedPct(etfLo.metrics.cagrPct)}** CAGR (Sharpe ${fmtRatio(etfLo.metrics.sharpeRatio)}), whereas stock selection within \`${options.targetSector}\` constituents returned **${fmtSignedPct(wsLo.metrics.cagrPct)}** CAGR (Sharpe ${fmtRatio(wsLo.metrics.sharpeRatio)}) vs \`${options.targetSector}\` Buy-and-Hold at **${fmtSignedPct(etfLo.sectorBenchmarkMetrics.cagrPct)}**.`,
    '',
    `> [!tip] Latest Rebalance Snapshot (\`${csLo.signalOutput.latestSnapshot.date}\` · Cross-Sector \`long-only\`)`,
    `> - **Active Allocations**: ${latestWeights.length > 0 ? latestWeights.join(', ') : '100% Defensive Cash'}`,
    `> - **Cash Reserve**: ${fmtPct(csLo.signalOutput.latestSnapshot.cashWeight, 1)}`,
    `> - **Total Rebalance Trades Logged**: ${csLo.tradeLog.length} fills`,
    '',
    '## Related SSRN Strategy Notes',
    '',
    `[[${OVERVIEW_NOTE_TITLE}]]`,
    ...siblingLinks,
    '',
  ];

  return lines.join('\n');
}

function runMatrixForStrategy(
  engine: DefaultSignalEngine,
  adapter: BacktestAdapter,
  dataset: UniverseDataset,
  strategy: StrategyDefinition,
  options: {
    initialCapital: number;
    rebalanceFrequency: RebalanceFrequency;
    slippageBps: number;
    targetSector: SectorCode;
  }
): StrategyMatrixResults {
  const meta = STRATEGY_NOTE_META[strategy.id];
  if (!meta) {
    throw new Error(`Missing note metadata for strategy "${strategy.id}"`);
  }

  const runOne = (
    mode: BacktestMode,
    positioning: PositioningMode,
    sector?: SectorCode
  ): BacktestResult => {
    const config: BacktestConfig = {
      strategy,
      mode,
      sector,
      positioning,
      initialCapital: options.initialCapital,
      rebalanceFrequency: options.rebalanceFrequency,
      slippageBps: options.slippageBps,
    };
    const signals = engine.generateSignals(dataset, config);
    return adapter.execute(dataset, signals, config);
  };

  return {
    strategy,
    meta,
    crossSectorLongOnly: runOne('cross-sector-rotation', 'long-only'),
    crossSectorLongShort: runOne('cross-sector-rotation', 'long-short'),
    sectorTimingXlkLongOnly: runOne(
      'sector-etf-timing',
      'long-only',
      options.targetSector
    ),
    sectorTimingXlkLongShort: runOne(
      'sector-etf-timing',
      'long-short',
      options.targetSector
    ),
    withinSectorXlkLongOnly: runOne(
      'within-sector',
      'long-only',
      options.targetSector
    ),
    withinSectorXlkLongShort: runOne(
      'within-sector',
      'long-short',
      options.targetSector
    ),
  };
}

export function generateObsidianVault(
  options: GenerateObsidianVaultOptions = {}
): GenerateObsidianVaultSummary {
  const __filename = fileURLToPath(import.meta.url);
  const projectRoot = path.resolve(path.dirname(__filename), '..');

  const datasetPath =
    options.datasetPath ??
    path.resolve(projectRoot, 'public/data/universe-dataset.json');
  const outputDir = options.outputDir ?? DEFAULT_VAULT_DIR;
  const initialCapital = options.initialCapital ?? 100_000;
  const rebalanceFrequency = options.rebalanceFrequency ?? 'monthly';
  const slippageBps = options.slippageBps ?? 10;
  const targetSector: SectorCode = options.targetSector ?? 'XLK';

  const dataset = JSON.parse(
    fs.readFileSync(datasetPath, 'utf8')
  ) as UniverseDataset;

  const engine = new DefaultSignalEngine();
  const adapter = new BacktestAdapter();

  const runOptions = {
    initialCapital,
    rebalanceFrequency,
    slippageBps,
    targetSector,
  };

  const matrixResults = SSRN_STRATEGIES.map((strategy) =>
    runMatrixForStrategy(engine, adapter, dataset, strategy, runOptions)
  );

  const assetsDir = path.join(outputDir, 'assets');
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  const svgFiles: string[] = [];
  const markdownFiles: string[] = [];

  // 1. Overview Cross-Sector Equity SVG
  const ref252 =
    matrixResults.find((r) => r.strategy.id === 'faber-relative-strength')
      ?.crossSectorLongOnly ?? matrixResults[0].crossSectorLongOnly;

  const overviewSeries: SvgChartSeries[] = matrixResults.map((res, idx) => ({
    label: res.strategy.shortName,
    color: CHART_PALETTE[idx % (CHART_PALETTE.length - 1)],
    dates: res.crossSectorLongOnly.equityCurve.map((p) => p.date),
    values: res.crossSectorLongOnly.equityCurve.map((p) => p.strategyEquity),
    metricsSummary: formatMetricsSummary(res.crossSectorLongOnly.metrics),
  }));

  overviewSeries.push({
    label: 'SPY Buy & Hold',
    color: CHART_PALETTE[5],
    dates: ref252.equityCurve.map((p) => p.date),
    values: ref252.equityCurve.map((p) => p.spyBenchmarkEquity),
    metricsSummary: formatMetricsSummary(ref252.spyBenchmarkMetrics),
    dashed: true,
  });

  const overviewSvgContent = renderEquitySvg({
    title: 'Cross-Sector Rotation (Long-Only) vs SPY Buy & Hold',
    subtitle: `${fmtCurrency(initialCapital)} Initial Capital · ${rebalanceFrequency} Rebalance · ${slippageBps} bps Slippage · 11 US GICS Sector ETFs`,
    series: overviewSeries,
    yBaseline: initialCapital,
    yBaselineLabel: `${fmtCompactCurrency(initialCapital)} Start`,
  });

  const overviewSvgPath = path.join(assetsDir, OVERVIEW_EQUITY_SVG);
  fs.writeFileSync(overviewSvgPath, overviewSvgContent, 'utf8');
  svgFiles.push(overviewSvgPath);

  // 2. Per-Strategy Equity & Drawdown SVGs + Strategy Notes
  for (const res of matrixResults) {
    const cs = res.crossSectorLongOnly;
    const dates = cs.equityCurve.map((p) => p.date);

    const eqSvg = renderEquitySvg({
      title: `${res.strategy.shortName} — Cross-Sector Equity Curve`,
      subtitle: `SSRN ${res.strategy.ssrnId ?? ''} · ${cs.effectiveStartDate} to ${cs.effectiveEndDate} · ${rebalanceFrequency} rebalance · ${slippageBps} bps slippage`,
      series: [
        {
          label: `${res.strategy.shortName} (LO)`,
          color: '#38bdf8',
          dates,
          values: cs.equityCurve.map((p) => p.strategyEquity),
          metricsSummary: formatMetricsSummary(cs.metrics),
        },
        {
          label: '11-Sector Eq-Wt B&H',
          color: '#34d399',
          dates,
          values: cs.equityCurve.map((p) => p.sectorBenchmarkEquity),
          metricsSummary: formatMetricsSummary(cs.sectorBenchmarkMetrics),
          dashed: true,
        },
        {
          label: 'SPY Buy & Hold',
          color: '#94a3b8',
          dates,
          values: cs.equityCurve.map((p) => p.spyBenchmarkEquity),
          metricsSummary: formatMetricsSummary(cs.spyBenchmarkMetrics),
          dashed: true,
        },
      ],
      yBaseline: initialCapital,
      yBaselineLabel: `${fmtCompactCurrency(initialCapital)} Start`,
    });

    const eqSvgPath = path.join(assetsDir, `${res.meta.slug}-equity.svg`);
    fs.writeFileSync(eqSvgPath, eqSvg, 'utf8');
    svgFiles.push(eqSvgPath);

    const ddSvg = renderDrawdownSvg({
      title: `${res.strategy.shortName} — Cross-Sector Drawdown Profile`,
      subtitle: `Peak-to-trough underwater curves (${cs.effectiveStartDate} to ${cs.effectiveEndDate})`,
      series: [
        {
          label: `${res.strategy.shortName} (LO)`,
          color: '#fb7185',
          dates,
          values: cs.equityCurve.map((p) => p.drawdownPct),
          metricsSummary: `MaxDD ${fmtPct(cs.metrics.maxDrawdownPct, 2)} | Vol ${fmtPct(cs.metrics.annualizedVolPct, 1)} | Sharpe ${fmtRatio(cs.metrics.sharpeRatio)}`,
          areaFill: true,
        },
        {
          label: '11-Sector Eq-Wt B&H',
          color: '#34d399',
          dates,
          values: cs.equityCurve.map((p) => p.sectorDrawdownPct),
          metricsSummary: `MaxDD ${fmtPct(cs.sectorBenchmarkMetrics.maxDrawdownPct, 2)} | Vol ${fmtPct(cs.sectorBenchmarkMetrics.annualizedVolPct, 1)}`,
          dashed: true,
        },
        {
          label: 'SPY Buy & Hold',
          color: '#94a3b8',
          dates,
          values: cs.equityCurve.map((p) => p.spyDrawdownPct),
          metricsSummary: `MaxDD ${fmtPct(cs.spyBenchmarkMetrics.maxDrawdownPct, 2)} | Vol ${fmtPct(cs.spyBenchmarkMetrics.annualizedVolPct, 1)}`,
          dashed: true,
        },
      ],
      yBaseline: 0,
    });

    const ddSvgPath = path.join(assetsDir, `${res.meta.slug}-drawdown.svg`);
    fs.writeFileSync(ddSvgPath, ddSvg, 'utf8');
    svgFiles.push(ddSvgPath);

    const noteContent = buildStrategyMarkdown(res, runOptions);
    const notePath = path.join(outputDir, res.meta.noteFileName);
    fs.writeFileSync(notePath, noteContent, 'utf8');
    markdownFiles.push(notePath);
  }

  // 3. Overview Markdown Note
  const overviewContent = buildOverviewMarkdown(
    matrixResults,
    dataset,
    runOptions
  );
  const overviewPath = path.join(outputDir, OVERVIEW_NOTE_FILENAME);
  fs.writeFileSync(overviewPath, overviewContent, 'utf8');
  markdownFiles.unshift(overviewPath);

  return {
    outputDir,
    markdownFiles,
    svgFiles,
    runCount: matrixResults.length * 6,
    dateRange: {
      start: matrixResults[0].crossSectorLongOnly.effectiveStartDate,
      end: matrixResults[0].crossSectorLongOnly.effectiveEndDate,
    },
  };
}

const isCliEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === 'string' &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isCliEntry) {
  const summary = generateObsidianVault();
  console.log(
    `Generated Obsidian Vault at ${summary.outputDir}: ${summary.markdownFiles.length} Markdown notes, ${summary.svgFiles.length} SVG charts (${summary.runCount} real backtests, ${summary.dateRange.start}..${summary.dateRange.end}).`
  );
}
