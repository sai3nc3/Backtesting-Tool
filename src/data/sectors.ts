import type { SectorCode, SectorMetadata } from '../types/strategy';

export const BENCHMARK_TICKER = 'SPY';

export const SECTORS: SectorMetadata[] = [
  {
    code: 'XLK',
    name: 'Technology',
    gicsName: 'Information Technology',
    constituents: ['AAPL', 'MSFT', 'NVDA', 'AVGO', 'ORCL'],
  },
  {
    code: 'XLF',
    name: 'Financials',
    gicsName: 'Financials',
    constituents: ['JPM', 'BRK-B', 'V', 'MA', 'BAC'],
  },
  {
    code: 'XLE',
    name: 'Energy',
    gicsName: 'Energy',
    constituents: ['XOM', 'CVX', 'COP', 'SLB', 'EOG'],
  },
  {
    code: 'XLV',
    name: 'Health Care',
    gicsName: 'Health Care',
    constituents: ['LLY', 'UNH', 'JNJ', 'ABBV', 'MRK'],
  },
  {
    code: 'XLI',
    name: 'Industrials',
    gicsName: 'Industrials',
    constituents: ['CAT', 'GE', 'RTX', 'HON', 'UNP'],
  },
  {
    code: 'XLP',
    name: 'Consumer Staples',
    gicsName: 'Consumer Staples',
    constituents: ['WMT', 'PG', 'COST', 'KO', 'PEP'],
  },
  {
    code: 'XLY',
    name: 'Consumer Discretionary',
    gicsName: 'Consumer Discretionary',
    constituents: ['AMZN', 'TSLA', 'HD', 'MCD', 'LOW'],
  },
  {
    code: 'XLU',
    name: 'Utilities',
    gicsName: 'Utilities',
    constituents: ['NEE', 'SO', 'DUK', 'AEP', 'SRE'],
  },
  {
    code: 'XLB',
    name: 'Materials',
    gicsName: 'Materials',
    constituents: ['LIN', 'SHW', 'APD', 'FCX', 'NEM'],
  },
  {
    code: 'XLRE',
    name: 'Real Estate',
    gicsName: 'Real Estate',
    constituents: ['PLD', 'AMT', 'EQIX', 'SPG', 'O'],
  },
  {
    code: 'XLC',
    name: 'Communication Services',
    gicsName: 'Communication Services',
    constituents: ['META', 'GOOGL', 'NFLX', 'DIS', 'TMUS'],
  },
];

export const SECTOR_CODES: SectorCode[] = SECTORS.map((s) => s.code);

export const SECTOR_MAP: Record<SectorCode, SectorMetadata> = SECTORS.reduce(
  (acc, sector) => {
    acc[sector.code] = sector;
    return acc;
  },
  {} as Record<SectorCode, SectorMetadata>
);

export const ALL_UNIVERSE_TICKERS: string[] = Array.from(
  new Set([
    BENCHMARK_TICKER,
    ...SECTORS.map((s) => s.code),
    ...SECTORS.flatMap((s) => s.constituents),
  ])
);
