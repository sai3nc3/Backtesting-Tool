import type { BarData, UniverseDataset } from '../types/strategy';

export type DetectedMarketFormat =
  | 'yahoo_csv'
  | 'stooq_csv'
  | 'standard_csv'
  | 'universe_json'
  | 'records_json';

export interface ParsedMarketUpload {
  format: DetectedMarketFormat;
  tickers: string[];
  series: Record<string, BarData[]>;
  rowCount: number;
  warnings: string[];
}

const GENERIC_FILENAMES = new Set([
  'data',
  'market',
  'marketdata',
  'market_data',
  'market-data',
  'prices',
  'price',
  'upload',
  'custom',
  'yahoo',
  'stooq',
  'export',
  'download',
  'table',
  'history',
]);

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function normalizeHeaderName(raw: string): string {
  return raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\*+$/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function inferTickerFromFileName(fileName?: string, defaultTicker?: string): string {
  const explicit = defaultTicker?.trim();
  if (explicit) {
    return explicit.toUpperCase();
  }

  if (!fileName) {
    return 'CUSTOM';
  }

  const base = fileName.split(/[\\/]/).pop() ?? '';
  let stem = base.replace(/\.(csv|json|txt)$/i, '').trim();
  // Strip Stooq regional suffixes like .us or _us_d
  stem = stem.replace(/\.(us|uk|de|pl|jp)$/i, '').replace(/_(us|uk|de|pl)_[dwm]$/i, '');

  if (!stem || GENERIC_FILENAMES.has(stem.toLowerCase())) {
    return 'CUSTOM';
  }

  const cleaned = stem.toUpperCase().replace(/[^A-Z0-9.-]/g, '');
  if (!cleaned || cleaned.length > 15) {
    return 'CUSTOM';
  }

  return cleaned;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function normalizeMarketDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  // ISO YYYY-MM-DD (optionally with T... timestamp suffix)
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    return isValidCalendarDate(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  // Stooq compact YYYYMMDD
  const compactMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(trimmed);
  if (compactMatch) {
    const y = Number(compactMatch[1]);
    const m = Number(compactMatch[2]);
    const d = Number(compactMatch[3]);
    return isValidCalendarDate(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  // US slash format MM/DD/YYYY or M/D/YYYY
  const usSlashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (usSlashMatch) {
    const m = Number(usSlashMatch[1]);
    const d = Number(usSlashMatch[2]);
    const y = Number(usSlashMatch[3]);
    return isValidCalendarDate(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  // ISO slash format YYYY/MM/DD
  const isoSlashMatch = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(trimmed);
  if (isoSlashMatch) {
    const y = Number(isoSlashMatch[1]);
    const m = Number(isoSlashMatch[2]);
    const d = Number(isoSlashMatch[3]);
    return isValidCalendarDate(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  return null;
}

/**
 * RFC-4180 compliant CSV parser handling CRLF (\r\n), LF (\n), and quoted fields.
 */
function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unterminated quoted field.');
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

function parsePositiveNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned || /^(null|nan|na|n\/a|-)$/i.test(cleaned)) {
    return null;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function parseOptionalVolume(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : undefined;
  }
  if (typeof raw !== 'string') {
    return undefined;
  }
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned || /^(null|nan|na|n\/a|-)$/i.test(cleaned)) {
    return undefined;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : undefined;
}

function finalizeSeries(
  rawSeries: Map<string, Map<string, BarData>>
): { tickers: string[]; series: Record<string, BarData[]>; rowCount: number } {
  const series: Record<string, BarData[]> = {};
  const tickers: string[] = [];
  let rowCount = 0;

  for (const [ticker, dateMap] of rawSeries.entries()) {
    const bars = Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    if (bars.length > 0) {
      tickers.push(ticker);
      series[ticker] = bars;
      rowCount += bars.length;
    }
  }

  return { tickers, series, rowCount };
}

function parseJsonMarketData(
  trimmed: string,
  defaultTicker?: string,
  fileName?: string
): ParsedMarketUpload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new Error(
      `Invalid JSON market data: ${err instanceof Error ? err.message : 'parse error'}.`
    );
  }

  const rawSeries = new Map<string, Map<string, BarData>>();
  const warnings: string[] = [];
  let skippedInvalid = 0;
  let duplicateCount = 0;

  const upsertBar = (tickerRaw: string, barRaw: Record<string, unknown>) => {
    const ticker = tickerRaw.trim().toUpperCase();
    if (!ticker) {
      skippedInvalid += 1;
      return;
    }
    const rawDate =
      typeof barRaw.date === 'string'
        ? barRaw.date
        : typeof barRaw.Date === 'string'
          ? barRaw.Date
          : '';
    const date = normalizeMarketDate(rawDate);
    const close =
      parsePositiveNumber(barRaw.adj_close) ??
      parsePositiveNumber(barRaw.adjClose) ??
      parsePositiveNumber(barRaw['adj close']) ??
      parsePositiveNumber(barRaw.close) ??
      parsePositiveNumber(barRaw.Close) ??
      parsePositiveNumber(barRaw.price);

    if (!date || close === null) {
      skippedInvalid += 1;
      return;
    }

    const volume = parseOptionalVolume(barRaw.volume ?? barRaw.Volume);
    let dateMap = rawSeries.get(ticker);
    if (!dateMap) {
      dateMap = new Map<string, BarData>();
      rawSeries.set(ticker, dateMap);
    }
    if (dateMap.has(date)) {
      duplicateCount += 1;
    }
    const bar: BarData = volume !== undefined ? { date, close, volume } : { date, close };
    dateMap.set(date, bar);
  };

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      throw new Error('JSON array is empty; expected records with { date, ticker, close }.');
    }

    const fallbackTicker = inferTickerFromFileName(fileName, defaultTicker);
    for (const item of parsed) {
      if (!item || typeof item !== 'object') {
        skippedInvalid += 1;
        continue;
      }
      const record = item as Record<string, unknown>;
      const tickerVal =
        typeof record.ticker === 'string'
          ? record.ticker
          : typeof record.symbol === 'string'
            ? record.symbol
            : typeof record.Ticker === 'string'
              ? record.Ticker
              : typeof record.Symbol === 'string'
                ? record.Symbol
                : fallbackTicker;
      upsertBar(tickerVal, record);
    }

    const finalized = finalizeSeries(rawSeries);
    if (finalized.rowCount === 0) {
      throw new Error(
        'No valid price records found in JSON array. Expected objects with date, ticker, and positive close.'
      );
    }

    if (skippedInvalid > 0) {
      warnings.push(`Skipped ${skippedInvalid} invalid or non-positive price record(s).`);
    }
    if (duplicateCount > 0) {
      warnings.push(`Deduplicated ${duplicateCount} duplicate (ticker, date) record(s), keeping latest.`);
    }

    return {
      format: 'records_json',
      ...finalized,
      warnings,
    };
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidateSeries =
      obj.series && typeof obj.series === 'object' && !Array.isArray(obj.series)
        ? (obj.series as Record<string, unknown>)
        : obj.tickers && typeof obj.tickers === 'object' && !Array.isArray(obj.tickers)
          ? (obj.tickers as Record<string, unknown>)
          : null;

    if (!candidateSeries) {
      throw new Error(
        'Unrecognized JSON schema. Expected a UniverseDataset ({ series }), { tickers, series }, or an array of { date, ticker, close }.'
      );
    }

    for (const [ticker, barsRaw] of Object.entries(candidateSeries)) {
      if (!Array.isArray(barsRaw)) {
        skippedInvalid += 1;
        continue;
      }
      for (const item of barsRaw) {
        if (!item || typeof item !== 'object') {
          skippedInvalid += 1;
          continue;
        }
        upsertBar(ticker, item as Record<string, unknown>);
      }
    }

    const finalized = finalizeSeries(rawSeries);
    if (finalized.rowCount === 0) {
      throw new Error('JSON dataset contains no valid price bars.');
    }

    if (skippedInvalid > 0) {
      warnings.push(`Skipped ${skippedInvalid} invalid or non-positive price bar(s).`);
    }
    if (duplicateCount > 0) {
      warnings.push(`Deduplicated ${duplicateCount} duplicate (ticker, date) bar(s), keeping latest.`);
    }

    return {
      format: 'universe_json',
      ...finalized,
      warnings,
    };
  }

  throw new Error('Invalid JSON market data: expected a JSON object or array.');
}

function findHeaderIndex(headers: string[], candidates: string[]): number {
  for (const candidate of candidates) {
    const idx = headers.indexOf(candidate);
    if (idx !== -1) {
      return idx;
    }
  }
  return -1;
}

function detectCsvFormat(
  headers: string[]
): {
  format: 'yahoo_csv' | 'stooq_csv' | 'standard_csv';
  dateIdx: number;
  tickerIdx: number;
  closeIdx: number;
  adjCloseIdx: number;
  volumeIdx: number;
} {
  const dateIdx = findHeaderIndex(headers, ['date', 'data', 'timestamp']);
  const tickerIdx = findHeaderIndex(headers, ['ticker', 'symbol']);
  const openIdx = findHeaderIndex(headers, ['open', 'otwarcie']);
  const highIdx = findHeaderIndex(headers, ['high', 'najwyzszy']);
  const lowIdx = findHeaderIndex(headers, ['low', 'najnizszy']);
  const closeIdx = findHeaderIndex(headers, ['close', 'zamkniecie', 'price', 'last']);
  const adjCloseIdx = findHeaderIndex(headers, ['adj close', 'adj_close', 'adjclose', 'adjusted close']);
  const volumeIdx = findHeaderIndex(headers, ['volume', 'wolumen', 'vol']);

  const isPolishStooq = headers.includes('data') && headers.includes('zamkniecie');
  const hasOhlc = openIdx !== -1 && highIdx !== -1 && lowIdx !== -1 && closeIdx !== -1;

  if (dateIdx === -1) {
    throw new Error(
      'CSV header is missing a recognized Date column (expected Date or Data).'
    );
  }

  if (isPolishStooq) {
    return {
      format: 'stooq_csv',
      dateIdx,
      tickerIdx,
      closeIdx,
      adjCloseIdx: -1,
      volumeIdx,
    };
  }

  if (adjCloseIdx !== -1 && closeIdx !== -1 && tickerIdx === -1) {
    return {
      format: 'yahoo_csv',
      dateIdx,
      tickerIdx,
      closeIdx,
      adjCloseIdx,
      volumeIdx,
    };
  }

  if (tickerIdx !== -1 && (closeIdx !== -1 || adjCloseIdx !== -1)) {
    return {
      format: 'standard_csv',
      dateIdx,
      tickerIdx,
      closeIdx: closeIdx !== -1 ? closeIdx : adjCloseIdx,
      adjCloseIdx,
      volumeIdx,
    };
  }

  if (hasOhlc && adjCloseIdx === -1) {
    return {
      format: 'stooq_csv',
      dateIdx,
      tickerIdx,
      closeIdx,
      adjCloseIdx: -1,
      volumeIdx,
    };
  }

  if (adjCloseIdx !== -1) {
    return {
      format: 'yahoo_csv',
      dateIdx,
      tickerIdx,
      closeIdx: closeIdx !== -1 ? closeIdx : adjCloseIdx,
      adjCloseIdx,
      volumeIdx,
    };
  }

  if (closeIdx !== -1) {
    return {
      format: 'standard_csv',
      dateIdx,
      tickerIdx,
      closeIdx,
      adjCloseIdx,
      volumeIdx,
    };
  }

  throw new Error(
    `Unrecognized CSV schema. Found headers [${headers.join(', ')}], expected Yahoo Finance CSV, Stooq CSV, or date/ticker/close CSV.`
  );
}

export function parseMarketDataUpload(
  content: string,
  fileName?: string,
  defaultTicker?: string
): ParsedMarketUpload {
  if (typeof content !== 'string') {
    throw new Error('Market data upload content must be a string.');
  }

  const cleanContent = stripBom(content).trim();
  if (!cleanContent) {
    throw new Error('Uploaded market data file is empty.');
  }

  if (
    cleanContent.startsWith('{') ||
    cleanContent.startsWith('[') ||
    (fileName && /\.json$/i.test(fileName.trim()))
  ) {
    return parseJsonMarketData(cleanContent, defaultTicker, fileName);
  }

  const rows = parseCsvRows(cleanContent);
  if (rows.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }

  const normalizedHeaders = rows[0].map(normalizeHeaderName);
  const schema = detectCsvFormat(normalizedHeaders);
  const fallbackTicker = inferTickerFromFileName(fileName, defaultTicker);

  const rawSeries = new Map<string, Map<string, BarData>>();
  const warnings: string[] = [];
  let skippedInvalid = 0;
  let duplicateCount = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    const dateRaw = row[schema.dateIdx] ?? '';
    const date = normalizeMarketDate(dateRaw);

    let price: number | null = null;
    if (schema.format === 'yahoo_csv') {
      const adjVal = schema.adjCloseIdx !== -1 ? parsePositiveNumber(row[schema.adjCloseIdx]) : null;
      const closeVal = schema.closeIdx !== -1 ? parsePositiveNumber(row[schema.closeIdx]) : null;
      price = adjVal ?? closeVal;
    } else if (schema.format === 'standard_csv') {
      const adjVal = schema.adjCloseIdx !== -1 ? parsePositiveNumber(row[schema.adjCloseIdx]) : null;
      const closeVal = schema.closeIdx !== -1 ? parsePositiveNumber(row[schema.closeIdx]) : null;
      price = adjVal ?? closeVal;
    } else {
      price = schema.closeIdx !== -1 ? parsePositiveNumber(row[schema.closeIdx]) : null;
    }

    if (!date || price === null) {
      skippedInvalid += 1;
      continue;
    }

    const rowTickerRaw = schema.tickerIdx !== -1 ? row[schema.tickerIdx]?.trim() : '';
    const ticker = rowTickerRaw ? rowTickerRaw.toUpperCase() : fallbackTicker;
    if (!ticker) {
      skippedInvalid += 1;
      continue;
    }

    const volume =
      schema.volumeIdx !== -1 ? parseOptionalVolume(row[schema.volumeIdx]) : undefined;

    let dateMap = rawSeries.get(ticker);
    if (!dateMap) {
      dateMap = new Map<string, BarData>();
      rawSeries.set(ticker, dateMap);
    }
    if (dateMap.has(date)) {
      duplicateCount += 1;
    }

    const bar: BarData = volume !== undefined ? { date, close: price, volume } : { date, close: price };
    dateMap.set(date, bar);
  }

  const finalized = finalizeSeries(rawSeries);
  if (finalized.rowCount === 0) {
    throw new Error(
      'No valid price rows remained after filtering invalid dates or non-positive prices.'
    );
  }

  if (skippedInvalid > 0) {
    warnings.push(`Skipped ${skippedInvalid} row(s) with invalid dates or non-positive prices.`);
  }
  if (duplicateCount > 0) {
    warnings.push(`Deduplicated ${duplicateCount} duplicate (ticker, date) row(s), keeping latest.`);
  }

  return {
    format: schema.format,
    ...finalized,
    warnings,
  };
}

export function mergeUniverseDataset(
  base: UniverseDataset,
  upload: ParsedMarketUpload,
  mode: 'merge' | 'replace'
): UniverseDataset {
  if (upload.tickers.length === 0 || Object.keys(upload.series).length === 0) {
    throw new Error('Cannot merge an empty ParsedMarketUpload into the universe dataset.');
  }

  if (mode === 'replace') {
    const copiedSeries: Record<string, BarData[]> = {};
    for (const [ticker, bars] of Object.entries(upload.series)) {
      copiedSeries[ticker] = bars.map((b) => ({ ...b }));
    }

    return {
      source: `Custom Upload (${upload.format})`,
      generatedAt: new Date().toISOString(),
      benchmarkTicker: 'SPY',
      sectors: [],
      series: copiedSeries,
    };
  }

  const mergedSeries: Record<string, BarData[]> = {};
  for (const [ticker, bars] of Object.entries(base.series)) {
    mergedSeries[ticker] = bars.map((b) => ({ ...b }));
  }
  for (const [ticker, bars] of Object.entries(upload.series)) {
    mergedSeries[ticker] = bars.map((b) => ({ ...b }));
  }

  return {
    source: `${base.source} + Custom Upload (${upload.format})`,
    generatedAt: new Date().toISOString(),
    benchmarkTicker: base.benchmarkTicker,
    sectors: base.sectors.map((s) => ({
      ...s,
      constituents: [...s.constituents],
    })),
    series: mergedSeries,
  };
}
