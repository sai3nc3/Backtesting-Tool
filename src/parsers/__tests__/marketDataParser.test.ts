import { describe, expect, it } from 'vitest';
import type { UniverseDataset } from '../../types/strategy';
import {
  mergeUniverseDataset,
  parseMarketDataUpload,
} from '../marketDataParser';

describe('marketDataParser', () => {
  it('parses Yahoo Finance CSV, prefers positive Adj Close, falls back to Close, and infers ticker from filename', () => {
    const yahooCsv = [
      'Date,Open,High,Low,Close,Adj Close,Volume',
      '2024-01-03,184.0,185.5,183.1,184.25,183.10,50000000',
      '2024-01-02,185.0,186.0,183.5,185.64,null,42000000',
      '2024-01-04,182.0,183.0,180.5,181.91,180.80,45000000',
    ].join('\n');

    const parsed = parseMarketDataUpload(yahooCsv, 'AAPL.csv');
    expect(parsed.format).toBe('yahoo_csv');
    expect(parsed.tickers).toEqual(['AAPL']);
    expect(parsed.rowCount).toBe(3);
    // Sorted ascending chronologically
    expect(parsed.series['AAPL']).toEqual([
      { date: '2024-01-02', close: 185.64, volume: 42000000 },
      { date: '2024-01-03', close: 183.1, volume: 50000000 },
      { date: '2024-01-04', close: 180.8, volume: 45000000 },
    ]);

    const defaultUnnamed = parseMarketDataUpload(yahooCsv);
    expect(defaultUnnamed.tickers).toEqual(['CUSTOM']);

    const explicitTicker = parseMarketDataUpload(yahooCsv, 'data.csv', 'msft');
    expect(explicitTicker.tickers).toEqual(['MSFT']);
  });

  it('parses Stooq CSV with YYYYMMDD dates and descending order, sorting ascending', () => {
    const stooqCsv = [
      'Date,Open,High,Low,Close,Volume',
      '20240105,470.1,472.0,468.5,469.50,80100000',
      '20240103,468.0,471.0,467.0,468.20,75000000',
      '20240102,472.0,473.5,469.8,472.65,72000000',
    ].join('\n');

    const parsed = parseMarketDataUpload(stooqCsv, 'spy.us.csv');
    expect(parsed.format).toBe('stooq_csv');
    expect(parsed.tickers).toEqual(['SPY']);
    expect(parsed.series['SPY'].map((b) => b.date)).toEqual([
      '2024-01-02',
      '2024-01-03',
      '2024-01-05',
    ]);
    expect(parsed.series['SPY'][2].close).toBe(469.5);
  });

  it('parses Polish Stooq CSV headers with optional Symbol column and MM/DD/YYYY dates', () => {
    const polishStooq = [
      'Symbol,Data,Otwarcie,Najwyższy,Najniższy,Zamknięcie,Wolumen',
      'PKN,01/05/2024,62.0,63.5,61.8,63.10,1200000',
      'PKN,01/02/2024,61.0,62.2,60.5,61.80,980000',
    ].join('\r\n');

    const parsed = parseMarketDataUpload(polishStooq);
    expect(parsed.format).toBe('stooq_csv');
    expect(parsed.tickers).toEqual(['PKN']);
    expect(parsed.series['PKN']).toEqual([
      { date: '2024-01-02', close: 61.8, volume: 980000 },
      { date: '2024-01-05', close: 63.1, volume: 1200000 },
    ]);
  });

  it('parses standard multi-ticker CSV with CRLF, RFC-4180 quotes, dedup, and invalid-price filtering', () => {
    const standardCsv =
      'DATE,Ticker,Price,Note\r\n' +
      '"2024-01-03","XLK","190.50","Tech, ""Sector"""\r\n' +
      '"2024-01-02","XLK","188.00","Initial"\r\n' +
      '"2024-01-02","XLK","189.25","Corrected duplicate"\r\n' +
      '"2024-01-02","XLF","-10.00","Invalid negative"\r\n' +
      '"2024-01-03","XLF","NaN","Invalid NaN"\r\n' +
      '"2024-01-04","XLF","38.45","Valid"\r\n';

    const parsed = parseMarketDataUpload(standardCsv, 'sectors.csv');
    expect(parsed.format).toBe('standard_csv');
    expect(parsed.tickers).toEqual(['XLK', 'XLF']);
    expect(parsed.rowCount).toBe(3);
    // Dedup keeps last for (XLK, 2024-01-02)
    expect(parsed.series['XLK']).toEqual([
      { date: '2024-01-02', close: 189.25 },
      { date: '2024-01-03', close: 190.5 },
    ]);
    expect(parsed.series['XLF']).toEqual([{ date: '2024-01-04', close: 38.45 }]);
    expect(parsed.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('parses UniverseDataset JSON, { tickers, series } JSON, and records array JSON', () => {
    const universeJson = JSON.stringify({
      source: 'test',
      generatedAt: '2026-01-01T00:00:00Z',
      benchmarkTicker: 'SPY',
      sectors: [],
      series: {
        NVDA: [
          { date: '2024-01-03', close: 49.5 },
          { date: '2024-01-02', close: 48.1 },
        ],
      },
    });
    const p1 = parseMarketDataUpload(universeJson, 'universe.json');
    expect(p1.format).toBe('universe_json');
    expect(p1.series['NVDA'].map((b) => b.date)).toEqual(['2024-01-02', '2024-01-03']);

    const tickersSeriesJson = JSON.stringify({
      tickers: ['MSFT'],
      series: {
        MSFT: [{ date: '2024-01-02', close: 370.5, volume: 1000 }],
      },
    });
    const p2 = parseMarketDataUpload(tickersSeriesJson);
    expect(p2.format).toBe('universe_json');
    expect(p2.tickers).toEqual(['MSFT']);

    const recordsJson = JSON.stringify([
      { date: '2024-01-03', ticker: 'AMD', close: 138.2 },
      { date: '2024-01-02', ticker: 'AMD', close: 135.4 },
      { date: '2024-01-02', ticker: 'INTC', close: 0 },
    ]);
    const p3 = parseMarketDataUpload(recordsJson);
    expect(p3.format).toBe('records_json');
    expect(p3.tickers).toEqual(['AMD']);
    expect(p3.rowCount).toBe(2);
    expect(p3.warnings.length).toBe(1);
  });

  it('throws descriptive errors on empty or invalid market data inputs', () => {
    expect(() => parseMarketDataUpload('')).toThrow(/empty/i);
    expect(() => parseMarketDataUpload('   \n  ')).toThrow(/empty/i);
    expect(() => parseMarketDataUpload('Date,Close\n')).toThrow(/at least one data row/i);
    expect(() => parseMarketDataUpload('Foo,Bar\n1,2\n')).toThrow(/missing a recognized Date/i);
    expect(() => parseMarketDataUpload('Date,Close\n2024-02-30,-5\n')).toThrow(/No valid price rows/i);
    expect(() => parseMarketDataUpload('{not-valid-json')).toThrow(/Invalid JSON/i);
  });

  it('merges and replaces UniverseDataset cleanly via mergeUniverseDataset', () => {
    const base: UniverseDataset = {
      source: 'Bundled Yahoo Finance',
      generatedAt: '2026-12-24T00:00:00Z',
      benchmarkTicker: 'SPY',
      sectors: [
        {
          code: 'XLK',
          name: 'Technology',
          gicsName: 'Information Technology',
          constituents: ['AAPL', 'MSFT', 'NVDA', 'AVGO', 'ORCL'],
        },
      ],
      series: {
        SPY: [{ date: '2024-01-02', close: 472.0 }],
        XLK: [{ date: '2024-01-02', close: 188.0 }],
      },
    };

    const upload = parseMarketDataUpload(
      'date,ticker,close\n2024-01-02,CUSTOM1,100.5\n2024-01-03,CUSTOM1,101.2\n'
    );

    const merged = mergeUniverseDataset(base, upload, 'merge');
    expect(merged.benchmarkTicker).toBe('SPY');
    expect(merged.sectors).toHaveLength(1);
    expect(Object.keys(merged.series)).toEqual(['SPY', 'XLK', 'CUSTOM1']);
    expect(merged.series['CUSTOM1']).toHaveLength(2);

    const multiUpload = parseMarketDataUpload(
      'date,ticker,close\n2024-01-02,CUSTOM1,100.5\n2024-01-03,CUSTOM1,101.2\n2024-01-02,CUSTOM2,50.0\n2024-01-03,CUSTOM2,51.0\n'
    );
    const replaced = mergeUniverseDataset(base, multiUpload, 'replace');
    expect(replaced.sectors).toEqual([]);
    expect(replaced.benchmarkTicker).toBe('SPY');
    expect(Object.keys(replaced.series)).toEqual(['CUSTOM1', 'CUSTOM2']);
  });
});
