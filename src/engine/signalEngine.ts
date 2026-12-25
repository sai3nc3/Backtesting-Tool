import { BENCHMARK_TICKER, SECTOR_CODES, SECTOR_MAP } from '../data/sectors';
import type {
  BacktestConfig,
  BarData,
  SectorCode,
  SignalEngine,
  SignalOutput,
  SignalSnapshot,
  StrategyRuleConfig,
  UniverseDataset,
} from '../types/strategy';
import {
  computeAnnualizedVolatilityFromPrices,
  computeSma,
  computeTrailingReturn,
  getRebalanceDates,
} from './metrics';

interface TickerSeriesCache {
  ticker: string;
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

function dedupePreserveOrder(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function getNonBenchmarkTickers(dataset: UniverseDataset): string[] {
  const benchmark = dataset.benchmarkTicker || BENCHMARK_TICKER;
  const allKeys = Object.keys(dataset.series).filter(
    (t) => (dataset.series[t]?.length ?? 0) > 0
  );
  const nonBench = allKeys.filter((t) => t !== benchmark);
  return nonBench.length > 0 ? nonBench : allKeys;
}

export function resolveEvaluatedTickers(
  dataset: UniverseDataset,
  config: BacktestConfig
): string[] {
  const hasBars = (t: string): boolean => (dataset.series[t]?.length ?? 0) > 0;
  const customFiltered = (config.customTickers ?? []).filter(hasBars);
  const nonBench = getNonBenchmarkTickers(dataset);

  if (config.mode === 'sector-etf-timing') {
    if (config.sector === 'CUSTOM') {
      const candidate = customFiltered[0] ?? nonBench[0];
      return candidate ? [candidate] : [];
    }
    const targetSector = (config.sector ?? 'XLK') as SectorCode;
    if (hasBars(targetSector)) {
      return [targetSector];
    }
    const fallback = customFiltered[0] ?? nonBench[0];
    return fallback ? [fallback] : [];
  }

  if (config.mode === 'within-sector') {
    if (config.sector === 'CUSTOM') {
      return dedupePreserveOrder(
        customFiltered.length > 0 ? customFiltered : nonBench
      );
    }
    const targetSector = (config.sector ?? 'XLK') as SectorCode;
    const fromDataset = dataset.sectors.find((s) => s.code === targetSector);
    const fromMap = SECTOR_MAP[targetSector];
    const constituents = (
      fromDataset?.constituents ??
      fromMap?.constituents ??
      []
    ).filter(hasBars);

    if (constituents.length > 0) {
      return dedupePreserveOrder(constituents);
    }
    return dedupePreserveOrder(
      customFiltered.length > 0 ? customFiltered : nonBench
    );
  }

  // cross-sector-rotation
  if (config.sector === 'CUSTOM' && customFiltered.length > 0) {
    return dedupePreserveOrder(customFiltered);
  }

  const sectorCandidates =
    dataset.sectors.length > 0
      ? dataset.sectors.map((s) => s.code)
      : SECTOR_CODES;
  const activeSectors = sectorCandidates.filter(hasBars);
  if (activeSectors.length > 0) {
    return dedupePreserveOrder(activeSectors);
  }

  return dedupePreserveOrder(
    customFiltered.length > 0 ? customFiltered : nonBench
  );
}

function getRequiredWarmupIndex(rules: StrategyRuleConfig): number {
  const volLookback = Math.max(2, rules.volLookbackDays ?? 60);
  const volWeightReq = rules.weighting === 'inverse_vol' ? volLookback : 0;
  const smaReq = rules.useTrendFilter
    ? Math.max(1, rules.smaFilterDays ?? 210) - 1
    : 0;

  switch (rules.signalType) {
    case 'sma_trend': {
      const smaDays = Math.max(1, rules.lookbackDays);
      return Math.max(smaDays - 1, volWeightReq);
    }
    case 'relative_strength': {
      const lookbacks =
        rules.secondaryLookbackDays && rules.secondaryLookbackDays.length > 0
          ? rules.secondaryLookbackDays
          : [rules.lookbackDays];
      const maxReturnDays = Math.max(1, ...lookbacks);
      return Math.max(maxReturnDays, smaReq, volWeightReq);
    }
    case 'dual_momentum': {
      const lookback = Math.max(1, rules.lookbackDays);
      return Math.max(lookback, smaReq, volWeightReq);
    }
    case 'tsmom_vol_scaled': {
      const lookback = Math.max(1, rules.lookbackDays);
      // Lagged t-1 volatility over volLookback days requires V + 1 prior index
      const laggedVolReq = volLookback + 1;
      return Math.max(lookback, laggedVolReq);
    }
    case 'low_volatility': {
      const lowVolLookback = Math.max(
        2,
        rules.volLookbackDays ?? rules.lookbackDays ?? 252
      );
      return Math.max(lowVolLookback, smaReq, volWeightReq);
    }
    default:
      return Math.max(1, rules.lookbackDays);
  }
}

function computeLegWeights(
  orderedItems: Array<{ ticker: string; closes: number[]; idx: number }>,
  legBudget: number,
  rules: StrategyRuleConfig
): Record<string, number> {
  const out: Record<string, number> = {};
  const m = orderedItems.length;
  if (m === 0 || legBudget <= 0) {
    return out;
  }

  if (rules.weighting === 'equal') {
    const w = legBudget / m;
    for (const item of orderedItems) {
      out[item.ticker] = w;
    }
    return out;
  }

  if (rules.weighting === 'rank_weighted') {
    const denom = (m * (m + 1)) / 2;
    for (let r = 0; r < m; r++) {
      const rankWeight = (m - r) / denom;
      out[orderedItems[r].ticker] = legBudget * rankWeight;
    }
    return out;
  }

  // inverse_vol
  const volLookback = Math.max(2, rules.volLookbackDays ?? 60);
  const rawInvVols = orderedItems.map((item) => {
    const vol = computeAnnualizedVolatilityFromPrices(
      item.closes,
      item.idx,
      Math.min(volLookback, Math.max(2, item.idx)),
      false
    );
    const floored = Math.max(vol > 0 ? vol : 0.15, 0.05);
    return 1 / floored;
  });

  const sumInv = rawInvVols.reduce((acc, v) => acc + v, 0);
  for (let i = 0; i < m; i++) {
    out[orderedItems[i].ticker] =
      sumInv > 0 ? legBudget * (rawInvVols[i] / sumInv) : legBudget / m;
  }
  return out;
}

export class DefaultSignalEngine implements SignalEngine {
  generateSignals(
    dataset: UniverseDataset,
    config: BacktestConfig
  ): SignalOutput {
    const evaluatedTickers = resolveEvaluatedTickers(dataset, config);
    if (evaluatedTickers.length === 0) {
      throw new Error(
        `No eligible tickers found in dataset for mode "${config.mode}" and sector "${config.sector ?? 'default'}".`
      );
    }

    const rules = config.strategy.rules;
    const requiredIdx = getRequiredWarmupIndex(rules);

    const seriesCaches = new Map<string, TickerSeriesCache>();
    const allDatesSet = new Set<string>();

    for (const ticker of evaluatedTickers) {
      const rawBars: BarData[] = dataset.series[ticker] ?? [];
      const dates: string[] = [];
      const closes: number[] = [];
      for (const bar of rawBars) {
        if (Number.isFinite(bar.close) && bar.close > 0) {
          dates.push(bar.date);
          closes.push(bar.close);
          allDatesSet.add(bar.date);
        }
      }
      seriesCaches.set(ticker, { ticker, dates, closes });
    }

    const masterDates = Array.from(allDatesSet).sort();
    if (masterDates.length === 0) {
      throw new Error('Dataset contains no valid price bars for evaluated tickers.');
    }

    // For single-sector modes with a real GICS SectorCode (e.g., XLC), ensure effectiveStartDate
    // does not precede the Sector ETF's inception date so the sector benchmark is defined.
    let sectorInceptionDate: string | undefined;
    if (
      (config.mode === 'within-sector' || config.mode === 'sector-etf-timing') &&
      config.sector &&
      config.sector !== 'CUSTOM'
    ) {
      const sectorBars = dataset.series[config.sector];
      if (sectorBars && sectorBars.length > 0) {
        sectorInceptionDate = sectorBars[0].date;
      }
    }

    const minEligibleToStart =
      evaluatedTickers.length === 1 ? 1 : Math.min(2, evaluatedTickers.length);

    let firstEligibleSignalDate: string | null = null;
    for (const date of masterDates) {
      if (sectorInceptionDate && date < sectorInceptionDate) {
        continue;
      }
      let eligibleCount = 0;
      for (const ticker of evaluatedTickers) {
        const cache = seriesCaches.get(ticker)!;
        const idx = upperBoundDateIndex(cache.dates, date);
        if (idx >= requiredIdx) {
          eligibleCount++;
        }
      }
      if (eligibleCount >= minEligibleToStart) {
        firstEligibleSignalDate = date;
        break;
      }
    }

    if (!firstEligibleSignalDate) {
      throw new Error(
        `Insufficient historical warmup bars (need ${requiredIdx + 1} trading days) for strategy "${config.strategy.shortName}".`
      );
    }

    const startBound =
      config.startDate && config.startDate > firstEligibleSignalDate
        ? config.startDate
        : firstEligibleSignalDate;
    const endBound = config.endDate ?? masterDates[masterDates.length - 1];

    const liveDates = masterDates.filter(
      (d) => d >= startBound && d <= endBound
    );
    if (liveDates.length === 0) {
      throw new Error(
        `No trading dates available in range [${startBound}, ${endBound}] after warmup.`
      );
    }

    const rebalanceDates = getRebalanceDates(
      liveDates,
      config.rebalanceFrequency
    );
    const snapshots: SignalSnapshot[] = rebalanceDates.map((date) =>
      this.evaluateSnapshotAtDate(
        date,
        evaluatedTickers,
        seriesCaches,
        requiredIdx,
        config
      )
    );

    return {
      strategyId: config.strategy.id,
      mode: config.mode,
      positioning: config.positioning,
      evaluatedTickers,
      rebalanceDates,
      snapshots,
      latestSnapshot: snapshots[snapshots.length - 1],
    };
  }

  private evaluateSnapshotAtDate(
    date: string,
    evaluatedTickers: string[],
    seriesCaches: Map<string, TickerSeriesCache>,
    requiredIdx: number,
    config: BacktestConfig
  ): SignalSnapshot {
    const rules = config.strategy.rules;
    const isLongShort = config.positioning === 'long-short';

    interface EligibleEntry {
      ticker: string;
      closes: number[];
      idx: number;
      score: number;
      passesTrend: boolean;
      vol: number;
    }

    const eligible: EligibleEntry[] = [];
    const scores: Record<string, number> = {};

    for (const ticker of evaluatedTickers) {
      const cache = seriesCaches.get(ticker)!;
      const idx = upperBoundDateIndex(cache.dates, date);
      if (idx < requiredIdx || idx < 0) {
        continue;
      }

      const closes = cache.closes;
      const price = closes[idx];
      let score = 0;
      let passesTrend = true;
      let vol = 0;

      if (rules.useTrendFilter || rules.signalType === 'sma_trend') {
        const smaDays =
          rules.signalType === 'sma_trend'
            ? Math.max(1, rules.lookbackDays)
            : Math.max(1, rules.smaFilterDays ?? 210);
        const smaVal = computeSma(closes, idx, smaDays);
        if (!Number.isFinite(smaVal) || smaVal <= 0) {
          continue;
        }
        passesTrend = price > smaVal;
        if (rules.signalType === 'sma_trend') {
          score = price / smaVal - 1;
        }
      }

      if (rules.signalType === 'relative_strength') {
        const lookbacks =
          rules.secondaryLookbackDays && rules.secondaryLookbackDays.length > 0
            ? rules.secondaryLookbackDays
            : [rules.lookbackDays];
        let retSum = 0;
        let valid = true;
        for (const lb of lookbacks) {
          const r = computeTrailingReturn(closes, idx, Math.max(1, lb));
          if (!Number.isFinite(r)) {
            valid = false;
            break;
          }
          retSum += r;
        }
        if (!valid) continue;
        score = retSum / lookbacks.length;
      } else if (rules.signalType === 'dual_momentum') {
        const r = computeTrailingReturn(
          closes,
          idx,
          Math.max(1, rules.lookbackDays)
        );
        if (!Number.isFinite(r)) continue;
        score = r;
      } else if (rules.signalType === 'tsmom_vol_scaled') {
        const r = computeTrailingReturn(
          closes,
          idx,
          Math.max(1, rules.lookbackDays)
        );
        if (!Number.isFinite(r)) continue;
        const volDays = Math.max(2, rules.volLookbackDays ?? 60);
        vol = computeAnnualizedVolatilityFromPrices(closes, idx, volDays, true);
        score = r;
      } else if (rules.signalType === 'low_volatility') {
        const volDays = Math.max(
          2,
          rules.volLookbackDays ?? rules.lookbackDays ?? 252
        );
        vol = computeAnnualizedVolatilityFromPrices(
          closes,
          idx,
          volDays,
          false
        );
        if (!Number.isFinite(vol)) continue;
        score = vol;
      }

      if (!Number.isFinite(score)) {
        continue;
      }

      scores[ticker] = Number(score.toFixed(6));
      eligible.push({ ticker, closes, idx, score, passesTrend, vol });
    }

    const weights: Record<string, number> = {};
    const n = eligible.length;

    if (n === 0) {
      return {
        date,
        weights: {},
        cashWeight: 1.0,
        scores,
        rationale: `${date}: No eligible assets with complete warmup; 100% cash.`,
      };
    }

    const thresh = rules.entryThreshold ?? 0;

    if (rules.signalType === 'sma_trend') {
      if (n === 1) {
        const item = eligible[0];
        if (item.score > thresh) {
          weights[item.ticker] = 1.0;
        } else if (isLongShort && item.score < thresh) {
          weights[item.ticker] = -1.0;
        }
      } else {
        const sorted = [...eligible].sort(
          (a, b) => b.score - a.score || a.ticker.localeCompare(b.ticker)
        );
        const slotWeights = computeLegWeights(sorted, 1.0, rules);
        for (const item of eligible) {
          const slotW = slotWeights[item.ticker] ?? 0;
          if (item.score > thresh) {
            weights[item.ticker] = slotW;
          } else if (isLongShort && item.score < thresh) {
            weights[item.ticker] = -slotW;
          }
        }
      }
    } else if (rules.signalType === 'relative_strength') {
      if (n === 1) {
        const item = eligible[0];
        const passes = item.score > thresh && item.passesTrend;
        if (passes) {
          weights[item.ticker] = 1.0;
        } else if (isLongShort) {
          weights[item.ticker] = -1.0;
        }
      } else {
        const sortedDesc = [...eligible].sort(
          (a, b) => b.score - a.score || a.ticker.localeCompare(b.ticker)
        );
        if (!isLongShort) {
          const k = Math.min(Math.max(1, rules.topN), n);
          const topAssets = sortedDesc.slice(0, k);
          const slotWeights = computeLegWeights(topAssets, 1.0, rules);
          for (const item of topAssets) {
            if (item.passesTrend) {
              weights[item.ticker] = slotWeights[item.ticker] ?? 0;
            }
          }
        } else {
          const kEff = Math.min(Math.max(1, rules.topN), Math.floor(n / 2));
          if (kEff > 0) {
            const longAssets = sortedDesc.slice(0, kEff);
            const shortAssets = [...sortedDesc.slice(n - kEff)].reverse(); // worst first
            const longWeights = computeLegWeights(longAssets, 0.5, rules);
            const shortWeights = computeLegWeights(shortAssets, 0.5, rules);
            for (const item of longAssets) {
              weights[item.ticker] = longWeights[item.ticker] ?? 0;
            }
            for (const item of shortAssets) {
              weights[item.ticker] = -(shortWeights[item.ticker] ?? 0);
            }
          }
        }
      }
    } else if (rules.signalType === 'dual_momentum') {
      if (n === 1) {
        const item = eligible[0];
        const passes = item.score > thresh && item.passesTrend;
        if (passes) {
          weights[item.ticker] = 1.0;
        } else if (isLongShort) {
          weights[item.ticker] = -1.0;
        }
      } else {
        const sortedDesc = [...eligible].sort(
          (a, b) => b.score - a.score || a.ticker.localeCompare(b.ticker)
        );
        if (!isLongShort) {
          const k = Math.min(Math.max(1, rules.topN), n);
          const topAssets = sortedDesc.slice(0, k);
          const slotWeights = computeLegWeights(topAssets, 1.0, rules);
          for (const item of topAssets) {
            if (item.score > thresh && item.passesTrend) {
              weights[item.ticker] = slotWeights[item.ticker] ?? 0;
            }
          }
        } else {
          const kEff = Math.min(Math.max(1, rules.topN), Math.floor(n / 2));
          if (kEff > 0) {
            const longAssets = sortedDesc.slice(0, kEff);
            const shortAssets = [...sortedDesc.slice(n - kEff)].reverse(); // worst first
            const longWeights = computeLegWeights(longAssets, 0.5, rules);
            const shortWeights = computeLegWeights(shortAssets, 0.5, rules);
            for (const item of longAssets) {
              if (item.score > thresh && item.passesTrend) {
                weights[item.ticker] = longWeights[item.ticker] ?? 0;
              }
            }
            for (const item of shortAssets) {
              if (item.score < thresh) {
                weights[item.ticker] = -(shortWeights[item.ticker] ?? 0);
              }
            }
          }
        }
      }
    } else if (rules.signalType === 'tsmom_vol_scaled') {
      const targetVol = rules.targetVol ?? 0.15;
      const rawWeights: Record<string, number> = {};
      let grossSum = 0;

      for (const item of eligible) {
        const sigma = Math.max(item.vol, 0.05);
        const volScale = Math.min(1.0, targetVol / sigma) / n;
        let signedW = 0;
        if (item.score > thresh) {
          signedW = volScale;
        } else if (isLongShort && item.score < thresh) {
          signedW = -volScale;
        }
        if (Math.abs(signedW) > 1e-12) {
          rawWeights[item.ticker] = signedW;
          grossSum += Math.abs(signedW);
        }
      }

      const normFactor = grossSum > 1.0 ? 1.0 / grossSum : 1.0;
      for (const [ticker, w] of Object.entries(rawWeights)) {
        weights[ticker] = w * normFactor;
      }
    } else if (rules.signalType === 'low_volatility') {
      if (n === 1) {
        const item = eligible[0];
        if (item.vol <= thresh) {
          weights[item.ticker] = 1.0;
        } else if (isLongShort) {
          weights[item.ticker] = -1.0;
        }
      } else {
        const sortedAsc = [...eligible].sort(
          (a, b) => a.vol - b.vol || a.ticker.localeCompare(b.ticker)
        );
        if (!isLongShort) {
          const k = Math.min(Math.max(1, rules.topN), n);
          const lowVolBucket = sortedAsc.slice(0, k);
          const slotWeights = computeLegWeights(lowVolBucket, 1.0, rules);
          for (const item of lowVolBucket) {
            weights[item.ticker] = slotWeights[item.ticker] ?? 0;
          }
        } else {
          const kEff = Math.min(Math.max(1, rules.topN), Math.floor(n / 2));
          if (kEff > 0) {
            const longAssets = sortedAsc.slice(0, kEff);
            const shortAssets = [...sortedAsc.slice(n - kEff)].reverse(); // highest vol first
            const longWeights = computeLegWeights(longAssets, 0.5, rules);
            const shortWeights = computeLegWeights(shortAssets, 0.5, rules);
            for (const item of longAssets) {
              weights[item.ticker] = longWeights[item.ticker] ?? 0;
            }
            for (const item of shortAssets) {
              weights[item.ticker] = -(shortWeights[item.ticker] ?? 0);
            }
          }
        }
      }
    }

    // Clean tiny numerical dust & enforce invariant sum(|w|) <= 1.0
    let grossExposure = 0;
    for (const ticker of Object.keys(weights)) {
      if (!Number.isFinite(weights[ticker]) || Math.abs(weights[ticker]) <= 1e-12) {
        delete weights[ticker];
      } else {
        grossExposure += Math.abs(weights[ticker]);
      }
    }
    if (grossExposure > 1.0 + 1e-9) {
      for (const ticker of Object.keys(weights)) {
        weights[ticker] = weights[ticker] / grossExposure;
      }
      grossExposure = 1.0;
    }

    const cashWeight = Math.max(0, 1 - grossExposure);
    const activeEntries = Object.entries(weights)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
      .map(([t, w]) => `${t}:${(w * 100).toFixed(1)}%`);

    const rationale =
      activeEntries.length > 0
        ? `${date}: ${activeEntries.join(', ')} (Cash ${(cashWeight * 100).toFixed(1)}%)`
        : `${date}: Defensive 100% Cash`;

    return {
      date,
      weights,
      cashWeight,
      scores,
      rationale,
    };
  }
}
