import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SECTORS } from '../../data/sectors';
import { parseMarketDataUpload } from '../../parsers/marketDataParser';
import { SSRN_STRATEGIES, getStrategyById } from '../../strategies/ssrnRegistry';
import type { BacktestConfig, UniverseDataset } from '../../types/strategy';
import { BacktestAdapter } from '../backtestAdapter';
import { RobinhoodMcpAdapter } from '../robinhoodMcpAdapter';
import { DefaultSignalEngine } from '../signalEngine';

function loadBundledDataset(): UniverseDataset {
  const datasetPath = path.resolve(
    process.cwd(),
    'public/data/universe-dataset.json'
  );
  return JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as UniverseDataset;
}

describe('Gate 2 Challenger Empirical Edge-Case & Differential Probes', () => {
  const engine = new DefaultSignalEngine();
  const adapter = new BacktestAdapter();

  it('computes exact long-short daily weight drift and net equity against hand calculation', () => {
    // Day 0 (2024-01-02): Enter +0.5 LONG, -0.5 SHORT at 0 bps slippage ($100,000 equity)
    // Day 1 (2024-01-03): LONG +20% (100 -> 120), SHORT +10% (100 -> 110)
    // Portfolio return = 0.5*(+0.20) + (-0.5)*(+0.10) = +0.05 -> Equity = $105,000
    // Drifted weights: LONG = 0.5*1.20/1.05 = 4/7, SHORT = -0.5*1.10/1.05 = -11/21
    const dataset: UniverseDataset = {
      source: 'synthetic',
      generatedAt: '2026-01-01T00:00:00Z',
      benchmarkTicker: 'SPY',
      sectors: [],
      series: {
        LONG: [
          { date: '2023-12-28', close: 80 },
          { date: '2023-12-29', close: 90 },
          { date: '2024-01-02', close: 100 },
          { date: '2024-01-03', close: 120 },
          { date: '2024-01-31', close: 120 },
        ],
        SHORT: [
          { date: '2023-12-28', close: 120 },
          { date: '2023-12-29', close: 110 },
          { date: '2024-01-02', close: 100 },
          { date: '2024-01-03', close: 110 },
          { date: '2024-01-31', close: 110 },
        ],
      },
    };

    const rs = getStrategyById('faber-relative-strength')!;
    const config: BacktestConfig = {
      strategy: {
        ...rs,
        rules: {
          signalType: 'relative_strength',
          lookbackDays: 2,
          secondaryLookbackDays: [2],
          useTrendFilter: false,
          entryThreshold: 0,
          topN: 1,
          rebalanceFrequency: 'monthly',
          weighting: 'equal',
        },
      },
      mode: 'within-sector',
      sector: 'CUSTOM',
      customTickers: ['LONG', 'SHORT'],
      positioning: 'long-short',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 0,
    };

    const signals = engine.generateSignals(dataset, config);
    const result = adapter.execute(dataset, signals, config);

    expect(result.effectiveStartDate).toBe('2024-01-02');
    expect(result.equityCurve[0].strategyEquity).toBeCloseTo(100_000, 6);
    expect(result.equityCurve[1].strategyEquity).toBeCloseTo(105_000, 6);

    const endTrades = result.tradeLog.filter((t) => t.date === '2024-01-31');
    const longTrade = endTrades.find((t) => t.ticker === 'LONG')!;
    const shortTrade = endTrades.find((t) => t.ticker === 'SHORT')!;
    expect(longTrade.prevWeight).toBeCloseTo(4 / 7, 6);
    expect(shortTrade.prevWeight).toBeCloseTo(-11 / 21, 6);
  });

  it('clamps equity to 0 and reports cagrPct = -1 upon 100%+ short-squeeze liquidation', () => {
    const dataset: UniverseDataset = {
      source: 'synthetic',
      generatedAt: '2026-01-01T00:00:00Z',
      benchmarkTicker: 'SPY',
      sectors: [],
      series: {
        SQUEEZE: [
          { date: '2024-01-02', close: 100 },
          { date: '2024-01-03', close: 90 },
          { date: '2024-01-04', close: 80 },
          { date: '2024-01-31', close: 250 },
          { date: '2024-02-29', close: 300 },
        ],
      },
    };

    const sma = getStrategyById('faber-tactical-trend')!;
    const config: BacktestConfig = {
      strategy: {
        ...sma,
        rules: {
          signalType: 'sma_trend',
          lookbackDays: 2,
          entryThreshold: 0,
          topN: 1,
          rebalanceFrequency: 'monthly',
          weighting: 'equal',
        },
      },
      mode: 'sector-etf-timing',
      sector: 'CUSTOM',
      customTickers: ['SQUEEZE'],
      positioning: 'long-short',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 10,
    };

    const signals = engine.generateSignals(dataset, config);
    const result = adapter.execute(dataset, signals, config);

    expect(result.metrics.finalEquity).toBe(0);
    expect(result.metrics.cagrPct).toBe(-1);
    expect(result.metrics.maxDrawdownPct).toBe(-1);
    expect(result.equityCurve.at(-1)?.strategyEquity).toBe(0);
  });

  it('handles 100% defensive cash cleanly in RobinhoodMcpAdapter', () => {
    const dataset: UniverseDataset = {
      source: 'synthetic',
      generatedAt: '2026-01-01T00:00:00Z',
      benchmarkTicker: 'SPY',
      sectors: SECTORS,
      series: {
        BEAR: [
          { date: '2024-01-02', close: 100 },
          { date: '2024-01-03', close: 90 },
          { date: '2024-01-31', close: 70 },
        ],
      },
    };

    const sma = getStrategyById('faber-tactical-trend')!;
    const config: BacktestConfig = {
      strategy: {
        ...sma,
        rules: {
          signalType: 'sma_trend',
          lookbackDays: 2,
          entryThreshold: 0,
          topN: 1,
          rebalanceFrequency: 'monthly',
          weighting: 'equal',
        },
      },
      mode: 'sector-etf-timing',
      sector: 'CUSTOM',
      customTickers: ['BEAR'],
      positioning: 'long-only',
      initialCapital: 50_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 10,
    };

    const signals = engine.generateSignals(dataset, config);
    const payload = new RobinhoodMcpAdapter().execute(dataset, signals, config);
    expect(payload.orders).toEqual([]);
    expect(payload.cashWeight).toBe(1);
    expect(payload.cashReserveUsd).toBe(50_000);
  });

  it('parses UTF-8 BOM CSV/JSON, quoted commas, and descending Polish Stooq CSVs', () => {
    const bomQuotedYahoo =
      '\uFEFF"Date","Open","High","Low","Close","Adj Close","Volume"\r\n' +
      '"2024-01-03","100","105","99","104","104.50","1,000,000"\r\n' +
      '"2024-01-02","99","101","98","100","NaN","500,000"\r\n';
    const yParsed = parseMarketDataUpload(bomQuotedYahoo, 'NVDA.csv');
    expect(yParsed.format).toBe('yahoo_csv');
    expect(yParsed.series.NVDA).toEqual([
      { date: '2024-01-02', close: 100, volume: 500000 },
      { date: '2024-01-03', close: 104.5, volume: 1000000 },
    ]);

    const bomPolishStooq =
      '\uFEFFSymbol,Data,Otwarcie,Najwyższy,Najniższy,Zamknięcie,Wolumen\r\n' +
      'PKN,20240105,62,63,61,63.5,1200\r\n' +
      'PKN,20240102,60,61,59,61.0,900\r\n' +
      'PKN,20240102,60,61,59,61.25,950\r\n' +
      'PKN,20240103,60,61,59,NaN,900\r\n';
    const sParsed = parseMarketDataUpload(bomPolishStooq);
    expect(sParsed.format).toBe('stooq_csv');
    expect(sParsed.series.PKN).toEqual([
      { date: '2024-01-02', close: 61.25, volume: 950 },
      { date: '2024-01-05', close: 63.5, volume: 1200 },
    ]);

    const bomJson =
      '\uFEFF' + JSON.stringify([{ date: '2024-01-02', ticker: 'TEST', close: 42.5 }]);
    const jParsed = parseMarketDataUpload(bomJson);
    expect(jParsed.format).toBe('records_json');
    expect(jParsed.series.TEST).toEqual([{ date: '2024-01-02', close: 42.5 }]);
  });

  it('reflects Day-0 entry slippage in totalReturnPct and cagrPct relative to initialCapital', () => {
    const dataset: UniverseDataset = {
      source: 'synthetic',
      generatedAt: '2026-01-01T00:00:00Z',
      benchmarkTicker: 'SPY',
      sectors: [],
      series: {
        A: [
          { date: '2024-01-02', close: 100 },
          { date: '2024-01-03', close: 100 },
          { date: '2024-01-31', close: 110 },
        ],
      },
    };

    const baseConfig: BacktestConfig = {
      strategy: {
        ...SSRN_STRATEGIES[0],
        rules: {
          signalType: 'sma_trend',
          lookbackDays: 1,
          entryThreshold: -0.5,
          topN: 1,
          rebalanceFrequency: 'monthly',
          weighting: 'equal',
        },
      },
      mode: 'sector-etf-timing',
      sector: 'CUSTOM',
      customTickers: ['A'],
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 0,
    };

    const res0 = adapter.execute(
      dataset,
      engine.generateSignals(dataset, baseConfig),
      baseConfig
    );
    const cfg100: BacktestConfig = { ...baseConfig, slippageBps: 100 };
    const res100 = adapter.execute(
      dataset,
      engine.generateSignals(dataset, cfg100),
      cfg100
    );

    expect(res0.metrics.finalEquity).toBeCloseTo(110_000, 4);
    expect(res100.metrics.finalEquity).toBeCloseTo(108_900, 4);
    expect(res100.monthlyReturns[0].returnPct).toBeCloseTo(0.089, 6);
    expect(res100.metrics.totalReturnPct).toBeCloseTo(0.089, 6);
    expect(res100.metrics.cagrPct).toBeLessThan(res0.metrics.cagrPct);
  });

  it('reports negative totalReturnPct and cagrPct on a single-day backtest with positive entry slippage', () => {
    const dataset = loadBundledDataset();
    const singleDayConfig: BacktestConfig = {
      strategy: SSRN_STRATEGIES[0],
      mode: 'cross-sector-rotation',
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 10,
      startDate: '2026-12-24',
      endDate: '2026-12-24',
    };

    const signals = engine.generateSignals(dataset, singleDayConfig);
    const result = adapter.execute(dataset, signals, singleDayConfig);

    expect(result.tradingDays).toBe(1);
    expect(result.metrics.finalEquity).toBeLessThan(100_000);
    expect(result.metrics.totalReturnPct).toBeCloseTo(
      result.metrics.finalEquity / 100_000 - 1,
      8
    );
    expect(result.metrics.totalReturnPct).toBeLessThan(0);
    expect(result.metrics.cagrPct).toBeLessThan(0);
  });
});
