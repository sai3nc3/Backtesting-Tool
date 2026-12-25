import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { SECTORS } from '../../data/sectors';
import { CUSTOM_STRATEGIES_STORAGE_KEY } from '../../parsers/ruleStorage';
import { SSRN_STRATEGIES } from '../../strategies/ssrnRegistry';
import type { BarData, UniverseDataset } from '../../types/strategy';

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactNode }) => (
      <div data-testid="mock-responsive-container" style={{ width: 800, height: 340 }}>
        {children}
      </div>
    ),
  };
});

function makeTradingDates(count: number, startIso = '2023-01-02'): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${startIso}T00:00:00Z`);
  while (dates.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function makeSeries(dates: string[], fn: (idx: number) => number): BarData[] {
  return dates.map((date, idx) => ({
    date,
    close: Number(fn(idx).toFixed(4)),
    volume: 1_000_000,
  }));
}

function buildSyntheticUniverse(): UniverseDataset {
  const dates = makeTradingDates(340, '2023-01-02');
  const sectors = SECTORS.slice(0, 3); // XLK, XLF, XLE

  return {
    source: 'Synthetic Test Fixture',
    generatedAt: '2026-01-01T00:00:00Z',
    benchmarkTicker: 'SPY',
    sectors,
    series: {
      SPY: makeSeries(dates, (i) => 400 + i * 0.25 + Math.sin(i / 8) * 3),
      XLK: makeSeries(dates, (i) => 150 + i * 0.35 + Math.sin(i / 6) * 4),
      XLF: makeSeries(dates, (i) => 35 + i * 0.05 + Math.cos(i / 7) * 2),
      XLE: makeSeries(dates, (i) => 85 - i * 0.08 + Math.sin(i / 5) * 3),
      AAPL: makeSeries(dates, (i) => 140 + i * 0.3 + Math.sin(i / 5) * 3),
      MSFT: makeSeries(dates, (i) => 280 + i * 0.45 + Math.cos(i / 6) * 4),
      NVDA: makeSeries(dates, (i) => 40 + i * 0.25 + Math.sin(i / 4) * 2),
      AVGO: makeSeries(dates, (i) => 80 + i * 0.18 + Math.cos(i / 5) * 2),
      ORCL: makeSeries(dates, (i) => 100 - i * 0.05 + Math.sin(i / 7) * 2),
      JPM: makeSeries(dates, (i) => 130 + i * 0.12),
      'BRK-B': makeSeries(dates, (i) => 320 + i * 0.1),
      V: makeSeries(dates, (i) => 220 + i * 0.08),
      MA: makeSeries(dates, (i) => 360 + i * 0.09),
      BAC: makeSeries(dates, (i) => 30 - i * 0.02),
      XOM: makeSeries(dates, (i) => 105 - i * 0.06),
      CVX: makeSeries(dates, (i) => 155 - i * 0.07),
      COP: makeSeries(dates, (i) => 110 - i * 0.04),
      SLB: makeSeries(dates, (i) => 50 - i * 0.03),
      EOG: makeSeries(dates, (i) => 120 - i * 0.05),
    },
  };
}

function createMemoryStorage(): Storage {
  let store: Record<string, string> = {};
  return {
    get length() {
      return Object.keys(store).length;
    },
    clear() {
      store = {};
    },
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    key(index: number) {
      return Object.keys(store)[index] ?? null;
    },
    removeItem(key: string) {
      delete store[key];
    },
    setItem(key: string, value: string) {
      store[key] = String(value);
    },
  };
}

describe('Strategy Finder End-to-End AppFlow', () => {
  const fixture = buildSyntheticUniverse();

  beforeEach(() => {
    const memStorage = createMemoryStorage();
    Object.defineProperty(window, 'localStorage', {
      value: memStorage,
      configurable: true,
      writable: true,
    });
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        value: vi.fn(() => 'blob:mock-url'),
      });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        value: vi.fn(),
      });
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders all 5 SSRN strategies in Explorer and loads into Backtest Workbench', () => {
    render(<App initialDataset={fixture} />);

    for (const strat of SSRN_STRATEGIES) {
      expect(screen.getByTestId(`strategy-card-${strat.id}`)).toBeInTheDocument();
      expect(screen.getByText(`SSRN #${strat.ssrnId}`)).toBeInTheDocument();
    }

    // Load Antonacci Dual Momentum into Backtester
    const dualCard = screen.getByTestId('strategy-card-antonacci-dual-momentum');
    fireEvent.click(within(dualCard).getByRole('button', { name: /Load & Backtest/i }));

    expect(screen.getByTestId('deep-analytics-view')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-card-cagr')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-card-sharpe-ratio')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-card-sortino-ratio')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-card-max-drawdown')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-card-annualized-turnover')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-card-final-equity')).toBeInTheDocument();
  });

  it('runs backtests across all 3 modes and toggles long-only vs long-short updating KPIs, heatmap, and trade log', () => {
    render(<App initialDataset={fixture} initialTab="backtest" />);

    const modeSelect = screen.getByLabelText('Execution Mode');
    const cagrCard = () => screen.getByTestId('kpi-card-cagr').textContent;

    // 1. cross-sector-rotation (default)
    expect(screen.getByTestId('monthly-heatmap-table')).toBeInTheDocument();
    expect(screen.getByTestId('trade-log-table')).toBeInTheDocument();
    const crossLongOnlyFinal = screen.getByTestId('kpi-card-final-equity').textContent;

    // 2. within-sector
    fireEvent.change(modeSelect, { target: { value: 'within-sector' } });
    expect(screen.getByTestId('deep-analytics-view')).toBeInTheDocument();

    // 3. sector-etf-timing
    fireEvent.change(modeSelect, { target: { value: 'sector-etf-timing' } });
    expect(screen.getByTestId('deep-analytics-view')).toBeInTheDocument();

    // Switch back to cross-sector-rotation and toggle long-short
    fireEvent.change(modeSelect, { target: { value: 'cross-sector-rotation' } });
    fireEvent.click(screen.getByRole('button', { name: 'long-short' }));

    expect(cagrCard()).toBeTruthy();
    const crossLongShortFinal = screen.getByTestId('kpi-card-final-equity').textContent;
    expect(crossLongShortFinal).not.toBe(crossLongOnlyFinal);

    // Filter trade log for SHORT or BUY trades
    const sideFilter = screen.getByLabelText('Filter trade log by side');
    fireEvent.change(sideFilter, { target: { value: 'SHORT' } });
    expect(screen.getByTestId('trade-log-table')).toHaveTextContent('SHORT');
  });

  it('renders Multi-Strategy Compare overlaid comparison table and SPY baseline', () => {
    render(<App initialDataset={fixture} initialTab="compare" />);

    const table = screen.getByTestId('compare-kpi-table');
    expect(table).toBeInTheDocument();
    expect(within(table).getByText(/SPY Benchmark/i)).toBeInTheDocument();
    expect(within(table).getByText(/Tactical Trend \(SMA 210\)/i)).toBeInTheDocument();
    expect(within(table).getByText(/Relative Strength/i)).toBeInTheDocument();
    expect(within(table).getByText(/Dual Momentum/i)).toBeInTheDocument();
  });

  it('auto-detects uploaded CSV in Market Data, updates dataset badge, and exposes CUSTOM sector', () => {
    render(<App initialDataset={fixture} initialTab="data" />);

    const badgeBefore = screen.getByTestId('dataset-badge').textContent;
    expect(badgeBefore).toContain('19 tickers');

    const dates = makeTradingDates(270, '2023-06-01');
    const csvRows = [
      'date,ticker,close',
      ...dates.map((d, i) => `${d},QQQ_CUSTOM,${(350 + i * 0.4).toFixed(2)}`),
    ].join('\n');

    const textarea = screen.getByLabelText('Paste CSV or JSON market data');
    fireEvent.change(textarea, { target: { value: csvRows } });
    fireEvent.click(screen.getByRole('button', { name: /Parse & Apply Market Data/i }));

    expect(screen.getByTestId('detected-format-badge')).toHaveTextContent(
      'Standard Multi-Ticker CSV'
    );
    expect(screen.getByTestId('dataset-badge')).toHaveTextContent('20 tickers');

    // Switch to Backtest & Analytics and verify CUSTOM sector is selectable
    fireEvent.click(screen.getByRole('tab', { name: /Backtest & Analytics/i }));
    const sectorSelect = screen.getByLabelText('Sector');
    expect(within(sectorSelect).getByRole('option', { name: /CUSTOM/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Execution Mode'), {
      target: { value: 'within-sector' },
    });
    fireEvent.change(sectorSelect, { target: { value: 'CUSTOM' } });
    expect(screen.getByTestId('deep-analytics-view')).toBeInTheDocument();
  });

  it('imports/exports rule JSON in PDF Inspector, persists to localStorage, and runs in backtester', () => {
    render(<App initialDataset={fixture} initialTab="pdf" />);

    fireEvent.click(screen.getByRole('button', { name: /^Import Rule JSON$/i }));
    const customRuleJson = JSON.stringify({
      name: 'Imported Momentum Alpha',
      rules: {
        signalType: 'dual_momentum',
        lookbackDays: 126,
        entryThreshold: 0.0,
        topN: 2,
        rebalanceFrequency: 'monthly',
        weighting: 'equal',
      },
    });

    fireEvent.change(screen.getByLabelText('Paste Strategy JSON'), {
      target: { value: customRuleJson },
    });
    fireEvent.click(screen.getByRole('button', { name: /Parse & Load Rule JSON/i }));

    expect(screen.getByRole('status')).toHaveTextContent(/Imported Momentum Alpha/i);

    // Save to localStorage
    fireEvent.click(screen.getByRole('button', { name: /Save to Local Library/i }));
    const savedRaw = window.localStorage.getItem(CUSTOM_STRATEGIES_STORAGE_KEY);
    expect(savedRaw).toBeTruthy();
    const savedList = JSON.parse(savedRaw!);
    expect(savedList[0].name).toBe('Imported Momentum Alpha');

    // Export rule JSON (triggers Blob download without errors)
    const anchorSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /Export Rule JSON/i }));
    expect(anchorSpy).toHaveBeenCalled();

    // Run in Backtester
    fireEvent.click(screen.getByRole('button', { name: /Run in Backtester/i }));
    expect(screen.getByTestId('deep-analytics-view')).toHaveTextContent(
      'Imported Momentum Alpha'
    );
  });

  it('renders Robinhood MCP Dry-Run target weights and fractional-share order JSON immediately on mount/tab switch', () => {
    render(<App initialDataset={fixture} />);

    // Immediately switch to Robinhood MCP Dry-Run without prior manual backtest click
    fireEvent.click(screen.getByRole('tab', { name: /Robinhood MCP Dry-Run/i }));

    expect(screen.getByTestId('robinhood-mcp-panel')).toBeInTheDocument();
    expect(screen.getByTestId('mcp-as-of-date').textContent).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.getByTestId('dry-run-orders-table')).toBeInTheDocument();

    const jsonText = screen.getByTestId('dry-run-json-preview').textContent ?? '';
    const parsed = JSON.parse(jsonText);
    expect(parsed.adapter).toBe('RobinhoodMcpAdapter');
    expect(parsed.mode).toBe('DRY_RUN');
    expect(Array.isArray(parsed.orders)).toBe(true);
    expect(parsed.orders.length).toBeGreaterThan(0);
    for (const order of parsed.orders) {
      expect(order.dryRunOnly).toBe(true);
      expect(order.estimatedShares).toBeGreaterThan(0);
    }
  });

  it('keeps useTrendFilter false when importing dual_momentum without useTrendFilter and clears stale lookback/vol fields on edits', () => {
    render(<App initialDataset={fixture} initialTab="pdf" />);

    // 1. Import dual_momentum without useTrendFilter -> checkbox & saved rules must stay false
    fireEvent.click(screen.getByRole('button', { name: /^Import Rule JSON$/i }));
    const dualMomJson = JSON.stringify({
      name: 'Pure Dual Momentum',
      rules: {
        signalType: 'dual_momentum',
        lookbackDays: 252,
        entryThreshold: 0.0,
        topN: 3,
        rebalanceFrequency: 'monthly',
        weighting: 'equal',
      },
    });
    fireEvent.change(screen.getByLabelText('Paste Strategy JSON'), {
      target: { value: dualMomJson },
    });
    fireEvent.click(screen.getByRole('button', { name: /Parse & Load Rule JSON/i }));

    const trendGateCheckbox = screen.getByLabelText(/Use SMA Trend Filter Gate/i);
    expect(trendGateCheckbox).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /Save to Local Library/i }));
    const saved1 = JSON.parse(
      window.localStorage.getItem(CUSTOM_STRATEGIES_STORAGE_KEY) || '[]'
    );
    expect(saved1[0].rules.useTrendFilter).toBe(false);
    expect(saved1[0].rules.smaFilterDays).toBeUndefined();

    // 2. Import relative_strength with secondaryLookbackDays, then edit lookbackDays -> clears stale secondaryLookbackDays
    fireEvent.click(screen.getByRole('button', { name: /^Import Rule JSON$/i }));
    const rsJson = JSON.stringify({
      name: 'Composite RS',
      rules: {
        signalType: 'relative_strength',
        lookbackDays: 126,
        secondaryLookbackDays: [63, 126, 252],
        entryThreshold: 0.0,
        topN: 2,
        rebalanceFrequency: 'monthly',
        weighting: 'equal',
      },
    });
    fireEvent.change(screen.getByLabelText('Paste Strategy JSON'), {
      target: { value: rsJson },
    });
    fireEvent.click(screen.getByRole('button', { name: /Parse & Load Rule JSON/i }));

    fireEvent.change(screen.getByLabelText(/Lookback \(Trading Days\)/i), {
      target: { value: '90' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save to Local Library/i }));
    const saved2 = JSON.parse(
      window.localStorage.getItem(CUSTOM_STRATEGIES_STORAGE_KEY) || '[]'
    );
    expect(saved2[0].rules.lookbackDays).toBe(90);
    expect(saved2[0].rules.secondaryLookbackDays).toBeUndefined();
  });
});
