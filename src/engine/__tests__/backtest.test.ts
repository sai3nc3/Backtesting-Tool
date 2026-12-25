import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SECTORS } from '../../data/sectors';
import {
  DEFAULT_STRATEGY_ID,
  SSRN_STRATEGIES,
  getStrategyById,
} from '../../strategies/ssrnRegistry';
import type {
  BacktestConfig,
  BarData,
  ExecutionAdapter,
  SignalOutput,
  StrategyDefinition,
  UniverseDataset,
} from '../../types/strategy';
import { BacktestAdapter } from '../backtestAdapter';
import {
  computeMetrics,
  computeMonthlyReturnsFromCurve,
  getRebalanceDates,
} from '../metrics';
import {
  ROBINHOOD_MCP_TOOL_SCHEMAS,
  RobinhoodMcpAdapter,
} from '../robinhoodMcpAdapter';
import { DefaultSignalEngine } from '../signalEngine';

function loadBundledDataset(): UniverseDataset {
  const datasetPath = path.resolve(
    process.cwd(),
    'public/data/universe-dataset.json'
  );
  return JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as UniverseDataset;
}

function makeTradingDates(count: number, startIso = '2020-01-02'): string[] {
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

function makeSyntheticSeries(
  dates: string[],
  priceFn: (idx: number) => number
): BarData[] {
  return dates.map((date, idx) => ({
    date,
    close: Number(priceFn(idx).toFixed(4)),
    volume: 1_000_000,
  }));
}

describe('SSRN Registry (src/strategies/ssrnRegistry.ts)', () => {
  it('exposes all 5 verified SSRN strategies with valid metadata and double-quoted Mermaid labels', () => {
    expect(SSRN_STRATEGIES).toHaveLength(5);
    const ssrnIds = SSRN_STRATEGIES.map((s) => s.ssrnId);
    expect(ssrnIds).toEqual(['962461', '1585517', '2042750', '2089463', '980865']);

    for (const strat of SSRN_STRATEGIES) {
      expect(strat.source).toBe('ssrn');
      expect(strat.ssrnUrl).toContain(strat.ssrnId!);
      expect(strat.paperTitle.length).toBeGreaterThan(5);
      expect(strat.authors.length).toBeGreaterThan(0);
      expect(strat.thesisSummary.length).toBeGreaterThan(30);
      expect(strat.mermaidDiagram).toContain('flowchart');
      expect(strat.mermaidDiagram).toMatch(/\["[^"]+"\]/);
      expect(getStrategyById(strat.id)?.id).toBe(strat.id);
    }

    expect(getStrategyById(DEFAULT_STRATEGY_ID)).toBeDefined();
    expect(getStrategyById('does-not-exist')).toBeUndefined();
  });
});

describe('Metrics & Rebalance Calendar (src/engine/metrics.ts)', () => {
  it('computes weekly, monthly, and quarterly rebalance dates including effectiveStartDate', () => {
    const dates = [
      '2024-01-02', // Tue W1
      '2024-01-05', // Fri W1
      '2024-01-31', // Wed Jan end (W5)
      '2024-02-02', // Fri W5
      '2024-02-29', // Thu Feb end
      '2024-03-29', // Fri Mar end (Q1)
      '2024-06-28', // Fri Jun end (Q2)
    ];

    expect(getRebalanceDates(dates, 'monthly')).toEqual([
      '2024-01-02',
      '2024-01-31',
      '2024-02-29',
      '2024-03-29',
      '2024-06-28',
    ]);

    expect(getRebalanceDates(dates, 'quarterly')).toEqual([
      '2024-01-02',
      '2024-03-29',
      '2024-06-28',
    ]);

    expect(getRebalanceDates(dates, 'weekly')).toEqual([
      '2024-01-02',
      '2024-01-05',
      '2024-02-02',
      '2024-02-29',
      '2024-03-29',
      '2024-06-28',
    ]);
  });

  it('computes monthly returns directly from equityCurve using initialCapital for month 1', () => {
    const dates = ['2024-01-15', '2024-01-31', '2024-02-15', '2024-02-29'];
    const equities = [101_000, 105_000, 102_000, 110_250];
    const cells = computeMonthlyReturnsFromCurve(dates, equities, 100_000);
    expect(cells).toHaveLength(2);
    expect(cells[0].year).toBe(2024);
    expect(cells[0].month).toBe(1);
    expect(cells[0].returnPct).toBeCloseTo(0.05, 8);
    expect(cells[1].year).toBe(2024);
    expect(cells[1].month).toBe(2);
    expect(cells[1].returnPct).toBeCloseTo(110_250 / 105_000 - 1, 8);
  });

  it('returns cagrPct = -1 when finalEquity <= 0 and computes Sortino/MaxDD/turnover properly', () => {
    const wipedOut = computeMetrics([100_000, 50_000, 0], 2.0, [
      { year: 2024, month: 1, returnPct: -1 },
    ]);
    expect(wipedOut.cagrPct).toBe(-1);
    expect(wipedOut.maxDrawdownPct).toBe(-1);
    expect(wipedOut.finalEquity).toBe(0);

    const eq = [100_000, 102_000, 101_000, 104_000];
    const monthly = [{ year: 2024, month: 1, returnPct: 0.04 }];
    const m = computeMetrics(eq, 1.0, monthly);
    expect(m.maxDrawdownPct).toBeCloseTo(101_000 / 102_000 - 1, 8);
    expect(m.winRateMonthsPct).toBe(1);
    expect(m.sharpeRatio).toBeGreaterThan(0);
    expect(m.sortinoRatio).toBeGreaterThan(0);
    expect(m.annualizedTurnoverPct).toBeCloseTo((0.5 * 1.0) / (4 / 252), 6);
  });
});

describe('Bundled 10Y Dataset Execution Across All 5 SSRN Strategies & Modes', () => {
  const dataset = loadBundledDataset();
  const engine = new DefaultSignalEngine();
  const backtester = new BacktestAdapter();

  it('executes all 5 SSRN strategies across within-sector, sector-etf-timing, and cross-sector-rotation without NaNs', () => {
    const modes: BacktestConfig['mode'][] = [
      'within-sector',
      'sector-etf-timing',
      'cross-sector-rotation',
    ];

    for (const strategy of SSRN_STRATEGIES) {
      for (const mode of modes) {
        for (const positioning of ['long-only', 'long-short'] as const) {
          const config: BacktestConfig = {
            strategy,
            mode,
            sector: mode === 'cross-sector-rotation' ? undefined : 'XLK',
            positioning,
            initialCapital: 100_000,
            rebalanceFrequency: 'monthly',
            slippageBps: 10,
          };

          const signals = engine.generateSignals(dataset, config);
          const result = backtester.execute(dataset, signals, config);

          expect(result.tradingDays).toBeGreaterThan(1500);
          expect(result.equityCurve).toHaveLength(result.tradingDays);
          expect(Number.isFinite(result.metrics.cagrPct)).toBe(true);
          expect(Number.isFinite(result.metrics.sharpeRatio)).toBe(true);
          expect(Number.isFinite(result.metrics.sortinoRatio)).toBe(true);
          expect(result.metrics.maxDrawdownPct).toBeLessThanOrEqual(0);
          expect(result.metrics.finalEquity).toBeGreaterThanOrEqual(0);
          expect(result.monthlyReturns.length).toBeGreaterThan(60);

          for (const snap of signals.snapshots) {
            let grossW = 0;
            for (const w of Object.values(snap.weights)) {
              if (positioning === 'long-only') {
                expect(w).toBeGreaterThanOrEqual(0);
              }
              grossW += Math.abs(w);
            }
            expect(grossW).toBeLessThanOrEqual(1 + 1e-9);
            expect(snap.cashWeight).toBeGreaterThanOrEqual(0);
            expect(grossW + snap.cashWeight).toBeCloseTo(1, 6);
          }
        }
      }
    }
  });

  it('handles XLC late inception cleanly in sector-etf-timing, within-sector, and cross-sector-rotation', () => {
    const dualMom = getStrategyById('antonacci-dual-momentum')!;

    // 1. sector-etf-timing on XLC advances effectiveStartDate past 2018-06-19 + 252 bars (~mid-2019)
    const timingConfig: BacktestConfig = {
      strategy: dualMom,
      mode: 'sector-etf-timing',
      sector: 'XLC',
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 10,
    };
    const timingResult = backtester.execute(
      dataset,
      engine.generateSignals(dataset, timingConfig),
      timingConfig
    );
    expect(timingResult.effectiveStartDate > '2019-06-01').toBe(true);
    expect(Number.isFinite(timingResult.sectorBenchmarkMetrics.cagrPct)).toBe(true);

    // 2. within-sector on XLC clamps effectiveStartDate >= XLC inception (2018-06-19)
    const withinConfig: BacktestConfig = {
      strategy: dualMom,
      mode: 'within-sector',
      sector: 'XLC',
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 10,
    };
    const withinResult = backtester.execute(
      dataset,
      engine.generateSignals(dataset, withinConfig),
      withinConfig
    );
    expect(withinResult.effectiveStartDate >= '2018-06-19').toBe(true);
    expect(Number.isFinite(withinResult.sectorBenchmarkMetrics.cagrPct)).toBe(true);

    // 3. cross-sector-rotation excludes XLC before its warmup completes and includes it afterward
    const crossConfig: BacktestConfig = {
      strategy: dualMom,
      mode: 'cross-sector-rotation',
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 10,
    };
    const crossSignals = engine.generateSignals(dataset, crossConfig);
    const earlySnap = crossSignals.snapshots[0];
    const lateSnap = crossSignals.latestSnapshot;
    expect(earlySnap.scores.XLC).toBeUndefined();
    expect(lateSnap.scores.XLC).toBeDefined();
    expect(Number.isFinite(lateSnap.scores.XLC)).toBe(true);
  });
});

describe('Positioning Invariants, Weighting Schemes, Daily Drift & Slippage', () => {
  const engine = new DefaultSignalEngine();
  const backtester = new BacktestAdapter();

  it('enforces long-short invariants, single-asset +1/-1 timing, and K_eff small-basket clamping', () => {
    const dates = makeTradingDates(300);
    // WIN rises monotonically, MID mildly up, LOS falls monotonically
    const dataset: UniverseDataset = {
      source: 'synthetic',
      generatedAt: '2026-01-01T00:00:00Z',
      benchmarkTicker: 'SPY',
      sectors: SECTORS,
      series: {
        WIN: makeSyntheticSeries(dates, (i) => 100 * Math.pow(1.002, i)),
        MID: makeSyntheticSeries(dates, (i) => 100 * Math.pow(1.0005, i)),
        LOS: makeSyntheticSeries(dates, (i) => 100 * Math.pow(0.998, i)),
      },
    };

    const rsStrat = getStrategyById('faber-relative-strength')!;
    const smallBasketStrategy: StrategyDefinition = {
      ...rsStrat,
      rules: {
        ...rsStrat.rules,
        lookbackDays: 60,
        secondaryLookbackDays: [60],
        useTrendFilter: false,
        topN: 3, // N_eligible = 3 -> K_eff = min(3, floor(3/2)) = 1
      },
    };

    const lsConfig: BacktestConfig = {
      strategy: smallBasketStrategy,
      mode: 'within-sector',
      sector: 'CUSTOM',
      customTickers: ['WIN', 'MID', 'LOS'],
      positioning: 'long-short',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 0,
    };

    const lsSignals = engine.generateSignals(dataset, lsConfig);
    const snap = lsSignals.latestSnapshot;
    expect(snap.weights.WIN).toBeCloseTo(0.5, 6);
    expect(snap.weights.LOS).toBeCloseTo(-0.5, 6);
    expect(snap.weights.MID).toBeUndefined();
    const gross = Object.values(snap.weights).reduce((a, b) => a + Math.abs(b), 0);
    expect(gross).toBeCloseTo(1.0, 6);

    // Single-asset sector-etf-timing long-short holds +1 on WIN and -1 on LOS
    const singleLong = engine.generateSignals(dataset, {
      ...lsConfig,
      mode: 'sector-etf-timing',
      customTickers: ['WIN'],
    });
    expect(singleLong.latestSnapshot.weights.WIN).toBe(1.0);

    const singleShort = engine.generateSignals(dataset, {
      ...lsConfig,
      mode: 'sector-etf-timing',
      customTickers: ['LOS'],
    });
    expect(singleShort.latestSnapshot.weights.LOS).toBe(-1.0);

    // sma_trend uses 1 / N_eligible weights
    const smaStrat = getStrategyById('faber-tactical-trend')!;
    const smaSignals = engine.generateSignals(dataset, {
      strategy: {
        ...smaStrat,
        rules: { ...smaStrat.rules, lookbackDays: 50, smaFilterDays: 50 },
      },
      mode: 'within-sector',
      sector: 'CUSTOM',
      customTickers: ['WIN', 'MID', 'LOS'],
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 0,
    });
    expect(smaSignals.latestSnapshot.weights.WIN).toBeCloseTo(1 / 3, 6);
    expect(smaSignals.latestSnapshot.weights.MID).toBeCloseTo(1 / 3, 6);
    expect(smaSignals.latestSnapshot.weights.LOS).toBeUndefined();
    expect(smaSignals.latestSnapshot.cashWeight).toBeCloseTo(1 / 3, 6);
  });

  it('supports inverse_vol and rank_weighted schemes accurately', () => {
    const dates = makeTradingDates(260);
    // Steady winner vs choppy winner
    const dataset: UniverseDataset = {
      source: 'synthetic',
      generatedAt: '2026-01-01T00:00:00Z',
      benchmarkTicker: 'SPY',
      sectors: SECTORS,
      series: {
        STEADY: makeSyntheticSeries(dates, (i) => 100 + i * 0.3),
        CHOPPY: makeSyntheticSeries(
          dates,
          (i) => 100 + i * 0.25 + (i % 2 === 0 ? 4 : -4)
        ),
        WEAK: makeSyntheticSeries(dates, (i) => 100 - i * 0.1),
      },
    };

    const base = getStrategyById('antonacci-dual-momentum')!;
    const invVolStrat: StrategyDefinition = {
      ...base,
      rules: { ...base.rules, lookbackDays: 60, topN: 2, weighting: 'inverse_vol' },
    };
    const invSignals = engine.generateSignals(dataset, {
      strategy: invVolStrat,
      mode: 'within-sector',
      sector: 'CUSTOM',
      customTickers: ['STEADY', 'CHOPPY', 'WEAK'],
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 0,
    });
    expect(invSignals.latestSnapshot.weights.STEADY).toBeGreaterThan(
      invSignals.latestSnapshot.weights.CHOPPY
    );
    expect(
      invSignals.latestSnapshot.weights.STEADY +
        invSignals.latestSnapshot.weights.CHOPPY
    ).toBeCloseTo(1.0, 6);

    const rankStrat: StrategyDefinition = {
      ...base,
      rules: { ...base.rules, lookbackDays: 60, topN: 2, weighting: 'rank_weighted' },
    };
    const rankSignals = engine.generateSignals(dataset, {
      strategy: rankStrat,
      mode: 'within-sector',
      sector: 'CUSTOM',
      customTickers: ['STEADY', 'CHOPPY', 'WEAK'],
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 0,
    });
    // Top 2 rank weighted -> 2/3 and 1/3
    const weightsSorted = Object.values(rankSignals.latestSnapshot.weights).sort(
      (a, b) => b - a
    );
    expect(weightsSorted[0]).toBeCloseTo(2 / 3, 6);
    expect(weightsSorted[1]).toBeCloseTo(1 / 3, 6);
  });

  it('tracks true daily weight drift between rebalances and deducts exact slippage', () => {
    // Month 1 (Jan 2024): initial entry at 50/50. Month 2 (Feb 2024): A doubles, B flat.
    const dates = [
      '2024-01-02',
      '2024-01-03',
      '2024-01-04',
      '2024-01-31',
      '2024-02-15',
      '2024-02-29',
    ];
    // Asset A stays at 100 through 2024-01-31, then doubles to 200 on 2024-02-15 and stays 200.
    // Asset B stays flat at 100 throughout.
    const dataset: UniverseDataset = {
      source: 'synthetic',
      generatedAt: '2026-01-01T00:00:00Z',
      benchmarkTicker: 'CUSTOM_MISSING_SPY',
      sectors: [],
      series: {
        A: [
          { date: '2024-01-02', close: 100 },
          { date: '2024-01-03', close: 100 },
          { date: '2024-01-04', close: 100 },
          { date: '2024-01-31', close: 100 },
          { date: '2024-02-15', close: 200 },
          { date: '2024-02-29', close: 200 },
        ],
        B: dates.map((date) => ({ date, close: 100 })),
      },
    };

    const config: BacktestConfig = {
      strategy: {
        ...getStrategyById('faber-tactical-trend')!,
        rules: {
          signalType: 'sma_trend',
          lookbackDays: 1,
          entryThreshold: -0.5, // Both A and B always pass -> 50/50 target each rebalance
          topN: 2,
          rebalanceFrequency: 'monthly',
          weighting: 'equal',
        },
      },
      mode: 'within-sector',
      sector: 'CUSTOM',
      customTickers: ['A', 'B'],
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 100, // 1% slippage for crisp exact check
    };

    const signals = engine.generateSignals(dataset, config);
    // Rebalance dates: 2024-01-02 (entry), 2024-01-31 (month end), 2024-02-29 (month end)
    expect(signals.rebalanceDates).toEqual([
      '2024-01-02',
      '2024-01-31',
      '2024-02-29',
    ]);

    const result = backtester.execute(dataset, signals, config);

    // Day 0 (2024-01-02): turnover = 1.0, slippage = 1% -> equity = 99,000
    expect(result.equityCurve[0].strategyEquity).toBeCloseTo(99_000, 4);

    // On 2024-02-15: A doubles (+100%), B flat -> port return = +50% -> equity = 99,000 * 1.5 = 148,500
    expect(result.equityCurve[4].strategyEquity).toBeCloseTo(148_500, 4);

    // On 2024-02-29 rebalance: drifted weights before rebalance must be A = 2/3, B = 1/3
    const febTrades = result.tradeLog.filter((t) => t.date === '2024-02-29');
    expect(febTrades).toHaveLength(2);
    const tradeA = febTrades.find((t) => t.ticker === 'A')!;
    const tradeB = febTrades.find((t) => t.ticker === 'B')!;
    expect(tradeA.prevWeight).toBeCloseTo(2 / 3, 6);
    expect(tradeB.prevWeight).toBeCloseTo(1 / 3, 6);
    expect(tradeA.targetWeight).toBeCloseTo(0.5, 6);
    expect(tradeB.targetWeight).toBeCloseTo(0.5, 6);

    // Turnover on 2024-02-29 = |0.5 - 2/3| + |0.5 - 1/3| = 1/3
    // Slippage = 148,500 * (1/3) * 0.01 = 495 -> finalEquity = 148,005
    expect(result.metrics.finalEquity).toBeCloseTo(148_005, 4);

    // Benchmark fallback when SPY is absent: equal-weight B&H of A and B -> (200/100 + 100/100)/2 * 100k = 150,000
    expect(result.spyBenchmarkMetrics.finalEquity).toBeCloseTo(150_000, 4);
    expect(result.sectorBenchmarkMetrics.finalEquity).toBeCloseTo(150_000, 4);
  });
});

describe('Decoupling & RobinhoodMcpAdapter (src/engine/robinhoodMcpAdapter.ts)', () => {
  const dataset = loadBundledDataset();
  const engine = new DefaultSignalEngine();

  it('allows a custom ExecutionAdapter to consume SignalOutput directly without modifying core code', () => {
    const mockAdapter: ExecutionAdapter<{ orderCount: number; asOf: string }> = {
      name: 'CustomMockAdapter',
      execute(_ds, signals: SignalOutput) {
        return {
          orderCount: Object.keys(signals.latestSnapshot.weights).length,
          asOf: signals.latestSnapshot.date,
        };
      },
    };

    const config: BacktestConfig = {
      strategy: getStrategyById('moskowitz-tsmom')!,
      mode: 'cross-sector-rotation',
      positioning: 'long-only',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 10,
    };

    const signals = engine.generateSignals(dataset, config);
    const mockOut = mockAdapter.execute(dataset, signals, config);
    expect(mockOut.orderCount).toBeGreaterThan(0);
    expect(mockOut.asOf).toBe(signals.latestSnapshot.date);
  });

  it('documents MCP tool schemas and builds positive fractional-share payloads including short_simulated sells', () => {
    expect(ROBINHOOD_MCP_TOOL_SCHEMAS.map((s) => s.toolName)).toEqual([
      'get_portfolio_positions',
      'get_quote',
      'place_fractional_order',
    ]);

    const dates = makeTradingDates(270);
    const customDataset: UniverseDataset = {
      source: 'synthetic',
      generatedAt: '2026-01-01T00:00:00Z',
      benchmarkTicker: 'SPY',
      sectors: SECTORS,
      series: {
        UP: makeSyntheticSeries(dates, (i) => 100 + i * 0.5),
        FLAT: makeSyntheticSeries(dates, () => 50),
        DOWN: makeSyntheticSeries(dates, (i) => 200 - i * 0.4),
      },
    };

    const config: BacktestConfig = {
      strategy: {
        ...getStrategyById('faber-relative-strength')!,
        rules: {
          signalType: 'relative_strength',
          lookbackDays: 60,
          secondaryLookbackDays: [60],
          useTrendFilter: false,
          entryThreshold: 0,
          topN: 1,
          rebalanceFrequency: 'monthly',
          weighting: 'equal',
        },
      },
      mode: 'within-sector',
      sector: 'CUSTOM',
      customTickers: ['UP', 'FLAT', 'DOWN'],
      positioning: 'long-short',
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 10,
    };

    const signals = engine.generateSignals(customDataset, config);
    // Inject a near-zero weight to verify omission of |w| <= 1e-6 no-ops
    signals.latestSnapshot.weights.FLAT = 1e-8;

    const adapter = new RobinhoodMcpAdapter();
    const payload = adapter.execute(customDataset, signals, config);

    expect(payload.adapter).toBe('RobinhoodMcpAdapter');
    expect(payload.mode).toBe('DRY_RUN');
    expect(payload.orders.find((o) => o.symbol === 'FLAT')).toBeUndefined();
    expect(payload.orders).toHaveLength(2);

    const buyOrder = payload.orders.find((o) => o.symbol === 'UP')!;
    const shortOrder = payload.orders.find((o) => o.symbol === 'DOWN')!;

    expect(buyOrder.side).toBe('buy');
    expect(buyOrder.positionEffect).toBe('long');
    expect(buyOrder.notionalUsd).toBe(50_000);
    expect(buyOrder.estimatedShares).toBeGreaterThan(0);

    expect(shortOrder.side).toBe('sell');
    expect(shortOrder.positionEffect).toBe('short_simulated');
    expect(shortOrder.targetWeight).toBe(-0.5);
    expect(shortOrder.notionalUsd).toBe(50_000);
    expect(shortOrder.estimatedShares).toBeGreaterThan(0);
    expect(shortOrder.estimatedShares).toBeCloseTo(
      50_000 / shortOrder.referencePrice,
      4
    );

    expect(payload.cashWeight).toBeCloseTo(0, 6);
    expect(payload.cashReserveUsd).toBeCloseTo(0, 2);
    expect(payload.mcpToolCalls.some((c) => c.toolName === 'get_portfolio_positions')).toBe(
      true
    );
    expect(payload.mcpToolCalls.filter((c) => c.toolName === 'get_quote')).toHaveLength(2);
    expect(
      payload.mcpToolCalls.filter((c) => c.toolName === 'place_fractional_order')
    ).toHaveLength(2);
  });
});
