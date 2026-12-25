import { BENCHMARK_TICKER, SECTOR_CODES } from '../data/sectors';
import type {
  BacktestConfig,
  BacktestResult,
  EquityPoint,
  ExecutionAdapter,
  SignalOutput,
  TradeRecord,
  UniverseDataset,
} from '../types/strategy';
import {
  computeMetrics,
  computeMonthlyReturnsFromCurve,
} from './metrics';

interface SeriesIndex {
  dates: string[];
  closes: number[];
}

function upperBoundDateIndex(dates: string[], targetDate: string): number {
  let lo = 0;
  let hi = dates.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (dates[mid] <= targetDate) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export class BacktestAdapter implements ExecutionAdapter<BacktestResult> {
  readonly name = 'BacktestAdapter';

  execute(
    dataset: UniverseDataset,
    signals: SignalOutput,
    config: BacktestConfig
  ): BacktestResult {
    if (signals.rebalanceDates.length === 0 || signals.snapshots.length === 0) {
      throw new Error('SignalOutput contains no rebalance snapshots to execute.');
    }

    const seriesIndex = new Map<string, SeriesIndex>();
    for (const [ticker, bars] of Object.entries(dataset.series)) {
      const dates: string[] = [];
      const closes: number[] = [];
      for (const bar of bars) {
        if (Number.isFinite(bar.close) && bar.close > 0) {
          dates.push(bar.date);
          closes.push(bar.close);
        }
      }
      if (dates.length > 0) {
        seriesIndex.set(ticker, { dates, closes });
      }
    }

    const getPriceOnOrBefore = (
      ticker: string,
      date: string
    ): number | undefined => {
      const entry = seriesIndex.get(ticker);
      if (!entry) return undefined;
      const idx = upperBoundDateIndex(entry.dates, date);
      return idx >= 0 ? entry.closes[idx] : undefined;
    };

    const effectiveStartDate = signals.rebalanceDates[0];
    const lastRebalanceDate =
      signals.rebalanceDates[signals.rebalanceDates.length - 1];

    const dateSet = new Set<string>();
    for (const ticker of signals.evaluatedTickers) {
      const entry = seriesIndex.get(ticker);
      if (!entry) continue;
      for (const d of entry.dates) {
        if (
          d >= effectiveStartDate &&
          (!config.endDate || d <= config.endDate)
        ) {
          dateSet.add(d);
        }
      }
    }
    for (const d of signals.rebalanceDates) {
      if (d >= effectiveStartDate && (!config.endDate || d <= config.endDate)) {
        dateSet.add(d);
      }
    }

    const tradingDates = Array.from(dateSet).sort();
    if (tradingDates.length === 0) {
      throw new Error(
        `No trading dates found starting at ${effectiveStartDate}.`
      );
    }
    const effectiveEndDate =
      tradingDates[tradingDates.length - 1] >= lastRebalanceDate
        ? tradingDates[tradingDates.length - 1]
        : lastRebalanceDate;

    const initialCapital =
      config.initialCapital > 0 ? config.initialCapital : 100000;
    const slippageRate = Math.max(0, config.slippageBps) / 10000;

    const snapshotByDate = new Map(
      signals.snapshots.map((snapshot) => [snapshot.date, snapshot])
    );

    let equity = initialCapital;
    let currentWeights: Record<string, number> = {};
    let tradeTurnoverSum = 0;
    const tradeLog: TradeRecord[] = [];
    const strategyEquities: number[] = [];
    const grossExposures: number[] = [];
    const netExposures: number[] = [];

    for (let dayIdx = 0; dayIdx < tradingDates.length; dayIdx++) {
      const date = tradingDates[dayIdx];

      // 1. Apply daily market return and daily weight drift
      if (dayIdx > 0 && equity > 0) {
        const prevDate = tradingDates[dayIdx - 1];
        const activeTickers = Object.keys(currentWeights);
        let portReturn = 0;
        const assetReturns: Record<string, number> = {};

        for (const ticker of activeTickers) {
          const w = currentWeights[ticker];
          if (Math.abs(w) <= 1e-12) continue;
          const prevPrice = getPriceOnOrBefore(ticker, prevDate);
          const currPrice = getPriceOnOrBefore(ticker, date);
          const r =
            prevPrice !== undefined &&
            currPrice !== undefined &&
            prevPrice > 0
              ? currPrice / prevPrice - 1
              : 0;
          assetReturns[ticker] = r;
          portReturn += w * r;
        }

        const nextEquity = Math.max(0, equity * (1 + portReturn));
        const grossReturnFactor = 1 + portReturn;

        if (nextEquity > 0 && grossReturnFactor > 0) {
          const driftedWeights: Record<string, number> = {};
          for (const ticker of activeTickers) {
            const w = currentWeights[ticker];
            if (Math.abs(w) <= 1e-12) continue;
            const r = assetReturns[ticker] ?? 0;
            const nextW = (w * (1 + r)) / grossReturnFactor;
            if (Math.abs(nextW) > 1e-12) {
              driftedWeights[ticker] = nextW;
            }
          }
          currentWeights = driftedWeights;
        } else {
          currentWeights = {};
        }

        equity = nextEquity;
      }

      // 2. Execute rebalance if date is in SignalOutput.rebalanceDates
      const snapshot = snapshotByDate.get(date);
      if (snapshot && equity > 0) {
        const universeTickers = Array.from(
          new Set([
            ...Object.keys(currentWeights),
            ...Object.keys(snapshot.weights),
          ])
        ).sort();

        let rebalanceTurnover = 0;
        const equityBeforeSlippage = equity;

        for (const ticker of universeTickers) {
          const prevWeight = currentWeights[ticker] ?? 0;
          const targetWeight = snapshot.weights[ticker] ?? 0;
          const deltaWeight = targetWeight - prevWeight;

          if (Math.abs(deltaWeight) <= 1e-9) {
            continue;
          }

          const absDelta = Math.abs(deltaWeight);
          rebalanceTurnover += absDelta;

          const price = getPriceOnOrBefore(ticker, date) ?? 0;
          const notionalDelta = absDelta * equityBeforeSlippage;
          const slippageCost = notionalDelta * slippageRate;

          let side: TradeRecord['side'];
          if (deltaWeight > 0) {
            side = prevWeight < 0 && targetWeight <= 0 ? 'COVER' : 'BUY';
          } else {
            side = targetWeight < 0 ? 'SHORT' : 'SELL';
          }

          tradeLog.push({
            date,
            ticker,
            side,
            prevWeight,
            targetWeight,
            deltaWeight,
            price,
            notionalDelta,
            slippageCost,
          });
        }

        const totalSlippage = equityBeforeSlippage * rebalanceTurnover * slippageRate;
        equity = Math.max(0, equityBeforeSlippage - totalSlippage);
        tradeTurnoverSum += rebalanceTurnover;

        if (equity > 0) {
          const nextWeights: Record<string, number> = {};
          for (const [ticker, w] of Object.entries(snapshot.weights)) {
            if (Math.abs(w) > 1e-9) {
              nextWeights[ticker] = w;
            }
          }
          currentWeights = nextWeights;
        } else {
          currentWeights = {};
        }
      }

      let gross = 0;
      let net = 0;
      for (const w of Object.values(currentWeights)) {
        gross += Math.abs(w);
        net += w;
      }

      strategyEquities.push(equity);
      grossExposures.push(gross);
      netExposures.push(net);
    }

    // 3. Build aligned SPY & Sector Buy-and-Hold benchmarks
    const buildBuyAndHoldSeries = (candidates: string[]): number[] => {
      const active = candidates.filter((ticker) => {
        const p = getPriceOnOrBefore(ticker, effectiveStartDate);
        return p !== undefined && p > 0;
      });

      if (active.length === 0) {
        return tradingDates.map(() => initialCapital);
      }

      const perAssetCapital = initialCapital / active.length;
      const shares = active.map((ticker) => {
        const startPrice = getPriceOnOrBefore(ticker, effectiveStartDate)!;
        return { ticker, shares: perAssetCapital / startPrice, fallback: startPrice };
      });

      return tradingDates.map((date) => {
        let total = 0;
        for (const leg of shares) {
          const price = getPriceOnOrBefore(leg.ticker, date) ?? leg.fallback;
          total += leg.shares * price;
        }
        return total;
      });
    };

    const primaryBenchTicker = dataset.benchmarkTicker || BENCHMARK_TICKER;
    const hasPrimaryBench =
      getPriceOnOrBefore(primaryBenchTicker, effectiveStartDate) !== undefined;
    const spyBenchmarkEquities = hasPrimaryBench
      ? buildBuyAndHoldSeries([primaryBenchTicker])
      : buildBuyAndHoldSeries(Object.keys(dataset.series));

    let sectorBenchmarkEquities: number[];
    if (
      config.mode === 'within-sector' ||
      config.mode === 'sector-etf-timing'
    ) {
      if (
        config.sector &&
        config.sector !== 'CUSTOM' &&
        getPriceOnOrBefore(config.sector, effectiveStartDate) !== undefined
      ) {
        sectorBenchmarkEquities = buildBuyAndHoldSeries([config.sector]);
      } else {
        const customCandidates =
          config.customTickers && config.customTickers.length > 0
            ? config.customTickers
            : signals.evaluatedTickers;
        sectorBenchmarkEquities = buildBuyAndHoldSeries(customCandidates);
      }
    } else {
      const sectorEtfs =
        dataset.sectors.length > 0
          ? dataset.sectors.map((s) => s.code)
          : SECTOR_CODES;
      const activeSectorEtfs = sectorEtfs.filter(
        (code) => getPriceOnOrBefore(code, effectiveStartDate) !== undefined
      );
      if (activeSectorEtfs.length > 0) {
        sectorBenchmarkEquities = buildBuyAndHoldSeries(activeSectorEtfs);
      } else {
        const fallbackTickers =
          signals.evaluatedTickers.length > 0
            ? signals.evaluatedTickers
            : Object.keys(dataset.series);
        sectorBenchmarkEquities = buildBuyAndHoldSeries(fallbackTickers);
      }
    }

    // 4. Construct EquityPoint[] with aligned running drawdowns
    let stratPeak = initialCapital;
    let sectorPeak = sectorBenchmarkEquities[0];
    let spyPeak = spyBenchmarkEquities[0];

    const equityCurve: EquityPoint[] = tradingDates.map((date, idx) => {
      const stratEq = strategyEquities[idx];
      const sectorEq = sectorBenchmarkEquities[idx];
      const spyEq = spyBenchmarkEquities[idx];

      if (stratEq > stratPeak) stratPeak = stratEq;
      if (sectorEq > sectorPeak) sectorPeak = sectorEq;
      if (spyEq > spyPeak) spyPeak = spyEq;

      return {
        date,
        strategyEquity: stratEq,
        sectorBenchmarkEquity: sectorEq,
        spyBenchmarkEquity: spyEq,
        drawdownPct: stratPeak > 0 ? Math.min(0, stratEq / stratPeak - 1) : 0,
        sectorDrawdownPct:
          sectorPeak > 0 ? Math.min(0, sectorEq / sectorPeak - 1) : 0,
        spyDrawdownPct: spyPeak > 0 ? Math.min(0, spyEq / spyPeak - 1) : 0,
        grossExposure: grossExposures[idx],
        netExposure: netExposures[idx],
      };
    });

    // 5. Monthly returns & summary metrics
    const monthlyReturns = computeMonthlyReturnsFromCurve(
      tradingDates,
      strategyEquities,
      initialCapital
    );
    const sectorMonthlyReturns = computeMonthlyReturnsFromCurve(
      tradingDates,
      sectorBenchmarkEquities,
      initialCapital
    );
    const spyMonthlyReturns = computeMonthlyReturnsFromCurve(
      tradingDates,
      spyBenchmarkEquities,
      initialCapital
    );

    const metrics = computeMetrics(
      strategyEquities,
      tradeTurnoverSum,
      monthlyReturns,
      initialCapital
    );
    const sectorBenchmarkMetrics = computeMetrics(
      sectorBenchmarkEquities,
      0,
      sectorMonthlyReturns,
      initialCapital
    );
    const spyBenchmarkMetrics = computeMetrics(
      spyBenchmarkEquities,
      0,
      spyMonthlyReturns,
      initialCapital
    );

    return {
      config,
      effectiveStartDate,
      effectiveEndDate,
      tradingDays: tradingDates.length,
      signalOutput: signals,
      metrics,
      sectorBenchmarkMetrics,
      spyBenchmarkMetrics,
      equityCurve,
      monthlyReturns,
      tradeLog,
    };
  }
}
