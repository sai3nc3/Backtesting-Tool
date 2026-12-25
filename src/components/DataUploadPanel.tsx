import { useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  mergeUniverseDataset,
  parseMarketDataUpload,
  type DetectedMarketFormat,
  type ParsedMarketUpload,
} from '../parsers/marketDataParser';
import type { UniverseDataset } from '../types/strategy';

export interface DataUploadPanelProps {
  activeDataset: UniverseDataset;
  isCustomDataset: boolean;
  customTickers: string[];
  onApplyDataset: (
    nextDataset: UniverseDataset,
    uploadedTickers: string[],
    mode: 'merge' | 'replace'
  ) => void;
  onResetToBundled: () => void;
}

const FORMAT_LABELS: Record<DetectedMarketFormat, string> = {
  yahoo_csv: 'Yahoo Finance CSV',
  stooq_csv: 'Stooq CSV',
  standard_csv: 'Standard Multi-Ticker CSV',
  universe_json: 'Universe JSON',
  records_json: 'Records JSON',
};

export default function DataUploadPanel({
  activeDataset,
  isCustomDataset,
  customTickers,
  onApplyDataset,
  onResetToBundled,
}: DataUploadPanelProps) {
  const [mergeMode, setMergeMode] = useState<'merge' | 'replace'>('merge');
  const [defaultTicker, setDefaultTicker] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [fileName, setFileName] = useState<string | undefined>(undefined);
  const [lastUpload, setLastUpload] = useState<ParsedMarketUpload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const processMarketContent = (content: string, sourceFileName?: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsed = parseMarketDataUpload(
        content,
        sourceFileName,
        defaultTicker.trim() || undefined
      );
      const nextDataset = mergeUniverseDataset(activeDataset, parsed, mergeMode);
      setLastUpload(parsed);
      onApplyDataset(nextDataset, parsed.tickers, mergeMode);
      setStatusMsg(
        `Applied ${parsed.rowCount} bars across ${parsed.tickers.length} ticker(s) (${FORMAT_LABELS[parsed.format]}) in ${mergeMode} mode.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to parse market data upload.'
      );
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    try {
      const content = await file.text();
      setPastedText(content);
      processMarketContent(content, file.name);
    } catch {
      setErrorMsg('Unable to read uploaded file.');
    }
    e.target.value = '';
  };

  const handlePasteSubmit = () => {
    processMarketContent(pastedText, fileName);
  };

  const handleReset = () => {
    setLastUpload(null);
    setErrorMsg(null);
    setStatusMsg('Restored bundled dataset.');
    onResetToBundled();
  };

  const activeTickers = Object.keys(activeDataset.series);

  return (
    <section className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Market Data Upload &amp; Universe Manager
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Upload Yahoo Finance CSV, Stooq CSV, multi-ticker CSV, or Universe/Records JSON to extend or replace the active backtesting universe.
            </p>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset to Bundled 67-Ticker Dataset</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Mode Toggle */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-2">
            <span className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Dataset Integration Mode
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={mergeMode === 'merge'}
                onClick={() => setMergeMode('merge')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  mergeMode === 'merge'
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                Merge into Active Universe
              </button>
              <button
                type="button"
                aria-pressed={mergeMode === 'replace'}
                onClick={() => setMergeMode('replace')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  mergeMode === 'replace'
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                Replace Universe
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              {mergeMode === 'merge'
                ? 'Preserves existing GICS sectors & SPY benchmark while adding/updating uploaded tickers under CUSTOM.'
                : 'Replaces the active universe entirely with only the uploaded tickers.'}
            </p>
          </div>

          {/* Optional Ticker Override & File Upload */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <label className="block text-xs font-medium text-slate-300">
              Optional Fallback Ticker (for single-ticker CSVs without Symbol column)
              <input
                type="text"
                value={defaultTicker}
                onChange={(e) => setDefaultTicker(e.target.value)}
                placeholder="e.g. QQQ (defaults to filename or CUSTOM)"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700">
              <Upload className="h-3.5 w-3.5 text-emerald-400" />
              <span>Upload CSV / JSON File</span>
              <input
                type="file"
                accept=".csv,.json,text/csv,application/json"
                aria-label="Upload market data CSV or JSON"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {/* Paste Area */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-300">
            Or Paste CSV / JSON Market Data Directly
            <textarea
              rows={6}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder={'date,ticker,close\n2024-01-02,QQQ,405.20\n2024-01-03,QQQ,402.15'}
              aria-label="Paste CSV or JSON market data"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handlePasteSubmit}
              disabled={!pastedText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5" />
              <span>Parse &amp; Apply Market Data</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>{statusMsg}</span>
          </div>
        )}

        {lastUpload && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="detected-format-badge"
                className="rounded-full border border-sky-500/40 bg-sky-500/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-sky-300"
              >
                {FORMAT_LABELS[lastUpload.format]}
              </span>
              <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-xs text-slate-300">
                {lastUpload.rowCount} valid rows
              </span>
              <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-xs text-slate-300">
                {lastUpload.tickers.length} ticker(s): {lastUpload.tickers.join(', ')}
              </span>
            </div>
            {lastUpload.warnings.length > 0 && (
              <ul className="space-y-1 text-xs text-amber-300">
                {lastUpload.warnings.map((w, idx) => (
                  <li key={`warn-${idx}`}>• {w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Active Universe Overview */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            Active Universe Snapshot
          </h3>
          <span className="font-mono text-xs text-slate-400">
            Source: {activeDataset.source} · {activeTickers.length} tickers
            {isCustomDataset ? ' (Modified)' : ''}
          </span>
        </div>

        {customTickers.length > 0 && (
          <div className="text-xs text-emerald-300">
            Custom Uploaded Tickers ({customTickers.length}):{' '}
            <span className="font-mono">{customTickers.join(', ')}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
          {activeTickers.map((t) => (
            <span
              key={t}
              className={`rounded border px-2 py-0.5 ${
                customTickers.includes(t)
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-slate-800 bg-slate-950 text-slate-300'
              }`}
            >
              {t} ({activeDataset.series[t]?.length ?? 0})
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
