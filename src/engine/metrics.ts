import type {
  BacktestMetrics,
  MonthlyReturnCell,
  RebalanceFrequency,
} from '../types/strategy';

const TRADING_DAYS_PER_YEAR = 252;

function getIsoWeekKey(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = date.getUTCDay() || 7; // 1 (Mon) .. 7 (Sun)
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const isoYear = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil(
    ((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7
  );
  return `${isoYear}-W${String(weekNo).padStart(2, '0')}`;
}

function getPeriodKey(isoDate: string, frequency: RebalanceFrequency): string {
  if (frequency === 'weekly') {
    return getIsoWeekKey(isoDate);
  }
  const [yearStr, monthStr] = isoDate.split('-');
  if (frequency === 'monthly') {
    return `${yearStr}-${monthStr}`;
  }
  const month = Number(monthStr);
  const quarter = Math.floor((month - 1) / 3) + 1;
  return `${yearStr}-Q${quarter}`;
}

/**
 * Returns chronological rebalance dates in [dates[0], dates[last]]:
 * always includes dates[0] (effectiveStartDate) as the initial entry date,
 * plus the last trading day of each ISO week / calendar month / calendar quarter.
 */
export function getRebalanceDates(
  dates: string[],
  frequency: RebalanceFrequency
): string[] {
  if (dates.length === 0) {
    return [];
  }

  const periodLastDate = new Map<string, string>();
  for (const date of dates) {
    const key = getPeriodKey(date, frequency);
    periodLastDate.set(key, date);
  }

  const selected = new Set<string>();
  selected.add(dates[0]);
  for (const lastDate of periodLastDate.values()) {
    selected.add(lastDate);
  }

  return dates.filter((d) => selected.has(d));
}

/**
 * Computes monthly return cells directly from the equity curve as:
 * E_{month_end} / E_{prev_month_end} - 1, using initialCapital prior to the first month.
 */
export function computeMonthlyReturnsFromCurve(
  dates: string[],
  equities: number[],
  initialCapital: number
): MonthlyReturnCell[] {
  const len = Math.min(dates.length, equities.length);
  if (len === 0) {
    return [];
  }

  const monthEndIndices: Array<{ year: number; month: number; idx: number }> = [];
  for (let i = 0; i < len; i++) {
    const date = dates[i];
    const nextDate = i + 1 < len ? dates[i + 1] : null;
    const ym = date.slice(0, 7);
    const nextYm = nextDate ? nextDate.slice(0, 7) : null;
    if (ym !== nextYm) {
      const [yearStr, monthStr] = ym.split('-');
      monthEndIndices.push({
        year: Number(yearStr),
        month: Number(monthStr),
        idx: i,
      });
    }
  }

  const cells: MonthlyReturnCell[] = [];
  let prevEquity = initialCapital;

  for (const { year, month, idx } of monthEndIndices) {
    const monthEndEquity = equities[idx];
    const returnPct =
      prevEquity > 0 && Number.isFinite(monthEndEquity)
        ? (monthEndEquity - prevEquity) / prevEquity
        : 0;
    cells.push({
      year,
      month,
      returnPct: Number.isFinite(returnPct) ? returnPct : 0,
    });
    prevEquity = monthEndEquity;
  }

  return cells;
}

/**
 * Computes standard financial metrics from an equity series, cumulative
 * two-way trade turnover sum (sum of |w_new - w_pre| across rebalances),
 * and monthly return cells.
 */
export function computeMetrics(
  equitySeries: number[],
  tradeTurnoverSum: number,
  monthlyReturns: MonthlyReturnCell[],
  initialCapital?: number
): BacktestMetrics {
  const n = equitySeries.length;
  if (n === 0) {
    return {
      totalReturnPct: 0,
      cagrPct: 0,
      annualizedVolPct: 0,
      sharpeRatio: 0,
      sortinoRatio: 0,
      maxDrawdownPct: 0,
      annualizedTurnoverPct: 0,
      winRateMonthsPct: 0,
      finalEquity: 0,
    };
  }

  const startEquity =
    initialCapital !== undefined && initialCapital > 0
      ? initialCapital
      : equitySeries[0];
  const finalEquity = equitySeries[n - 1];
  const years = n / TRADING_DAYS_PER_YEAR;

  const totalReturnPct =
    finalEquity <= 0 && startEquity > 0
      ? -1
      : startEquity > 0
        ? finalEquity / startEquity - 1
        : 0;

  let cagrPct = 0;
  if (finalEquity <= 0) {
    cagrPct = -1;
  } else if (years > 0 && startEquity > 0) {
    cagrPct = Math.pow(finalEquity / startEquity, 1 / years) - 1;
  }

  const dailyReturns: number[] = [];
  for (let i = 1; i < n; i++) {
    const prev = equitySeries[i - 1];
    const curr = equitySeries[i];
    const r = prev > 0 ? curr / prev - 1 : 0;
    dailyReturns.push(Number.isFinite(r) ? r : 0);
  }

  const numReturns = dailyReturns.length;
  let meanDaily = 0;
  if (numReturns > 0) {
    let sum = 0;
    for (const r of dailyReturns) sum += r;
    meanDaily = sum / numReturns;
  }

  let dailyStdDev = 0;
  if (numReturns > 1) {
    let sqSum = 0;
    for (const r of dailyReturns) {
      const diff = r - meanDaily;
      sqSum += diff * diff;
    }
    dailyStdDev = Math.sqrt(sqSum / (numReturns - 1));
  }

  let downsideRms = 0;
  if (numReturns > 0) {
    let downSqSum = 0;
    for (const r of dailyReturns) {
      if (r < 0) {
        downSqSum += r * r;
      }
    }
    downsideRms = Math.sqrt(downSqSum / numReturns);
  }

  const sqrt252 = Math.sqrt(TRADING_DAYS_PER_YEAR);
  const annualizedVolPct = dailyStdDev * sqrt252;
  const sharpeRatio = dailyStdDev > 0 ? (meanDaily / dailyStdDev) * sqrt252 : 0;
  const sortinoRatio =
    downsideRms > 0 ? (meanDaily / downsideRms) * sqrt252 : 0;

  let peak = startEquity;
  let maxDrawdownPct = 0;
  for (const eq of equitySeries) {
    if (eq > peak) {
      peak = eq;
    }
    const dd = peak > 0 ? eq / peak - 1 : 0;
    if (dd < maxDrawdownPct) {
      maxDrawdownPct = dd;
    }
  }
  if (maxDrawdownPct > 0) {
    maxDrawdownPct = 0;
  }

  // Annualized one-way turnover = (0.5 * sum(|w_new - w_pre|)) / years
  const annualizedTurnoverPct =
    years > 0 && Number.isFinite(tradeTurnoverSum)
      ? (0.5 * tradeTurnoverSum) / years
      : 0;

  const winCount = monthlyReturns.filter((cell) => cell.returnPct > 0).length;
  const winRateMonthsPct =
    monthlyReturns.length > 0 ? winCount / monthlyReturns.length : 0;

  const sanitize = (v: number): number => (Number.isFinite(v) ? v : 0);

  return {
    totalReturnPct: sanitize(totalReturnPct),
    cagrPct: finalEquity <= 0 ? -1 : sanitize(cagrPct),
    annualizedVolPct: sanitize(annualizedVolPct),
    sharpeRatio: sanitize(sharpeRatio),
    sortinoRatio: sanitize(sortinoRatio),
    maxDrawdownPct: sanitize(maxDrawdownPct),
    annualizedTurnoverPct: sanitize(annualizedTurnoverPct),
    winRateMonthsPct: sanitize(winRateMonthsPct),
    finalEquity: sanitize(finalEquity),
  };
}

/**
 * Computes sample standard deviation of a numeric array, annualized by sqrt(252).
 */
export function computeAnnualizedVolatilityFromPrices(
  closes: number[],
  endIdx: number,
  volLookbackDays: number,
  lagByOneDay = false
): number {
  const lastPriceIdx = lagByOneDay ? endIdx - 1 : endIdx;
  const startPriceIdx = lastPriceIdx - volLookbackDays;
  if (startPriceIdx < 0 || lastPriceIdx <= startPriceIdx) {
    return 0;
  }

  const returns: number[] = [];
  for (let i = startPriceIdx + 1; i <= lastPriceIdx; i++) {
    const prev = closes[i - 1];
    const curr = closes[i];
    if (prev > 0 && Number.isFinite(prev) && Number.isFinite(curr)) {
      returns.push(curr / prev - 1);
    }
  }

  if (returns.length < 2) {
    return 0;
  }

  let mean = 0;
  for (const r of returns) mean += r;
  mean /= returns.length;

  let sqSum = 0;
  for (const r of returns) {
    const d = r - mean;
    sqSum += d * d;
  }

  const std = Math.sqrt(sqSum / (returns.length - 1));
  return std * Math.sqrt(TRADING_DAYS_PER_YEAR);
}

export function computeSma(
  closes: number[],
  endIdx: number,
  lookbackDays: number
): number {
  const startIdx = endIdx - lookbackDays + 1;
  if (startIdx < 0 || lookbackDays <= 0) {
    return NaN;
  }
  let sum = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    sum += closes[i];
  }
  return sum / lookbackDays;
}

export function computeTrailingReturn(
  closes: number[],
  endIdx: number,
  lookbackDays: number
): number {
  const startIdx = endIdx - lookbackDays;
  if (startIdx < 0 || closes[startIdx] <= 0) {
    return NaN;
  }
  return closes[endIdx] / closes[startIdx] - 1;
}
