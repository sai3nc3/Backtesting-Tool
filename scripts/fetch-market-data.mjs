import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'public', 'data', 'universe-dataset.json');

const BENCHMARK_TICKER = 'SPY';

const SECTORS = [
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

const ALL_TICKERS = Array.from(
  new Set([
    BENCHMARK_TICKER,
    ...SECTORS.map((s) => s.code),
    ...SECTORS.flatMap((s) => s.constituents),
  ])
);

const CONCURRENCY = 5;
const MAX_RETRIES = 4;
const BASE_DELAY_MS = 600;
const BATCH_PAUSE_MS = 250;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

async function fetchTickerHistory(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=10y&interval=1d`;

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'application/json',
        },
      });

      if (response.status === 429 || response.status >= 500) {
        const waitMs = BASE_DELAY_MS * Math.pow(2, attempt - 1);
        lastError = new Error(`HTTP ${response.status} for ${symbol}`);
        if (attempt < MAX_RETRIES) {
          await sleep(waitMs);
          continue;
        }
        throw lastError;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText} for ${symbol}`);
      }

      const payload = await response.json();
      const result = payload?.chart?.result?.[0];
      if (!result) {
        const apiErr = payload?.chart?.error?.description || 'Missing chart.result[0]';
        throw new Error(`Yahoo Finance error for ${symbol}: ${apiErr}`);
      }

      const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
      const adjCloses = result.indicators?.adjclose?.[0]?.adjclose ?? [];
      const rawCloses = result.indicators?.quote?.[0]?.close ?? [];
      const volumes = result.indicators?.quote?.[0]?.volume ?? [];

      const byDate = new Map();
      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        if (typeof ts !== 'number' || !Number.isFinite(ts)) continue;

        const adj = adjCloses[i];
        const raw = rawCloses[i];
        const chosenClose =
          typeof adj === 'number' && Number.isFinite(adj) && adj > 0
            ? adj
            : typeof raw === 'number' && Number.isFinite(raw) && raw > 0
              ? raw
              : null;

        if (chosenClose === null) continue;

        const date = new Date(ts * 1000).toISOString().slice(0, 10);
        const vol = volumes[i];
        const bar = {
          date,
          close: round4(chosenClose),
        };
        if (typeof vol === 'number' && Number.isFinite(vol) && vol >= 0) {
          bar.volume = Math.round(vol);
        }
        byDate.set(date, bar);
      }

      const bars = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
      if (bars.length === 0) {
        throw new Error(`Zero valid daily bars returned for ${symbol}`);
      }

      return bars;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < MAX_RETRIES) {
        const waitMs = BASE_DELAY_MS * Math.pow(2, attempt - 1);
        await sleep(waitMs);
      }
    }
  }

  throw lastError ?? new Error(`Failed to fetch ${symbol}`);
}

async function main() {
  console.log(`Fetching ~10y daily market data for ${ALL_TICKERS.length} tickers from Yahoo Finance v8...`);

  const series = {};
  const failures = [];

  for (let i = 0; i < ALL_TICKERS.length; i += CONCURRENCY) {
    const batch = ALL_TICKERS.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(async (ticker) => {
        const bars = await fetchTickerHistory(ticker);
        return { ticker, bars };
      })
    );

    for (let j = 0; j < results.length; j++) {
      const ticker = batch[j];
      const res = results[j];
      if (res.status === 'fulfilled') {
        series[ticker] = res.value.bars;
        const first = res.value.bars[0].date;
        const last = res.value.bars[res.value.bars.length - 1].date;
        console.log(
          `  [OK] ${ticker.padEnd(6)} ${String(res.value.bars.length).padStart(4)} bars (${first} -> ${last})`
        );
      } else {
        failures.push({ ticker, error: res.reason?.message || String(res.reason) });
        console.error(`  [FAIL] ${ticker}: ${res.reason?.message || res.reason}`);
      }
    }

    if (i + CONCURRENCY < ALL_TICKERS.length) {
      await sleep(BATCH_PAUSE_MS);
    }
  }

  if (failures.length > 0) {
    console.error(
      `\nAborting without overwriting ${OUTPUT_PATH}: ${failures.length} ticker(s) failed.`
    );
    for (const f of failures) {
      console.error(`  - ${f.ticker}: ${f.error}`);
    }
    process.exit(1);
  }

  const orderedSeries = {};
  for (const ticker of ALL_TICKERS) {
    orderedSeries[ticker] = series[ticker];
  }

  const dataset = {
    source: 'Yahoo Finance v8 (adjusted close, range=10y, interval=1d)',
    generatedAt: new Date().toISOString(),
    benchmarkTicker: BENCHMARK_TICKER,
    sectors: SECTORS,
    series: orderedSeries,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  const tempPath = `${OUTPUT_PATH}.tmp`;
  await fs.writeFile(tempPath, `${JSON.stringify(dataset)}\n`, 'utf8');
  await fs.rename(tempPath, OUTPUT_PATH);

  const stat = await fs.stat(OUTPUT_PATH);
  console.log(
    `\nSaved ${ALL_TICKERS.length} tickers to ${OUTPUT_PATH} (${(stat.size / (1024 * 1024)).toFixed(2)} MB).`
  );
}

main().catch((err) => {
  console.error('Fatal error during market data refresh:', err);
  process.exit(1);
});
