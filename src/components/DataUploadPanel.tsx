import { useState, type ChangeEvent } from 'react';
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
    <section className="w-full">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-[#0d0d10] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h2 className="font-mono text-xs font-semibold tracking-wider uppercase text-zinc-100">
            Market Data Ingestion &amp; Universe Inventory
          </h2>
          <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
            Yahoo Finance · Stooq · Multi-Ticker CSV · JSON
          </span>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="border border-zinc-700 bg-zinc-900 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-zinc-200 hover:border-zinc-300 hover:text-white"
        >
          Reset to Bundled 67-Ticker Dataset
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="border-b border-red-900/60 bg-red-950/20 px-4 py-2.5 font-mono text-xs text-red-300"
        >
          ERROR: {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="border-b border-zinc-800 bg-[#111114] px-4 py-2.5 font-mono text-xs text-zinc-200"
        >
          STATUS: {statusMsg}
        </div>
      )}

      {/* Split Pane: Ingestion Controls + Universe Inventory */}
      <div className="grid grid-cols-1 border-b border-zinc-800 lg:grid-cols-12">
        {/* Left: Ingestion Form */}
        <div className="border-b border-zinc-800 bg-[#09090b] p-4 space-y-4 lg:col-span-6 lg:border-r lg:border-b-0">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <span className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Integration Mode
              </span>
              <div className="mt-1 grid h-8 grid-cols-2 border border-zinc-800 bg-[#0d0d10]">
                <button
                  type="button"
                  aria-pressed={mergeMode === 'merge'}
                  onClick={() => setMergeMode('merge')}
                  className={`font-mono text-[11px] uppercase tracking-wider transition-colors ${
                    mergeMode === 'merge'
                      ? 'bg-zinc-100 font-semibold text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Merge
                </button>
                <button
                  type="button"
                  aria-pressed={mergeMode === 'replace'}
                  onClick={() => setMergeMode('replace')}
                  className={`border-l border-zinc-800 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                    mergeMode === 'replace'
                      ? 'bg-zinc-100 font-semibold text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Replace
                </button>
              </div>
            </div>

            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              Fallback Ticker (Single-Symbol CSV)
              <input
                type="text"
                value={defaultTicker}
                onChange={(e) => setDefaultTicker(e.target.value)}
                placeholder="QQQ"
                className="mt-1 h-8 w-full border border-zinc-800 bg-[#0d0d10] px-2.5 font-mono text-xs uppercase text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-300 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex items-center justify-between border border-zinc-800 bg-[#0d0d10] px-3.5 py-3">
            <span className="font-mono text-xs text-zinc-300">
              Load local CSV or JSON price series
            </span>
            <label className="cursor-pointer border border-zinc-300 bg-zinc-100 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-950 hover:bg-white">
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

          <div className="space-y-2">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              Raw Price Series Input (CSV / JSON)
              <textarea
                rows={7}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={'date,ticker,close\n2024-01-02,QQQ,405.20\n2024-01-03,QQQ,402.15'}
                aria-label="Paste CSV or JSON market data"
                className="mt-1 w-full border border-zinc-800 bg-[#0d0d10] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-300 focus:outline-none"
              />
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handlePasteSubmit}
                disabled={!pastedText.trim()}
                className="border border-zinc-100 bg-zinc-100 px-4 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                Parse &amp; Apply Market Data
              </button>
            </div>
          </div>

          {lastUpload && (
            <div className="border border-zinc-800 bg-[#0d0d10] p-3 space-y-2 font-mono text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span
                  data-testid="detected-format-badge"
                  className="border border-zinc-300 bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-950"
                >
                  {FORMAT_LABELS[lastUpload.format]}
                </span>
                <span className="text-zinc-300">{lastUpload.rowCount} bars</span>
                <span className="text-zinc-400">
                  [{lastUpload.tickers.join(', ')}]
                </span>
              </div>
              {lastUpload.warnings.length > 0 && (
                <ul className="space-y-0.5 text-[11px] text-zinc-400">
                  {lastUpload.warnings.map((w, idx) => (
                    <li key={`warn-${idx}`}>- {w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Right: Active Universe Ticker Matrix */}
        <div className="bg-[#0b0b0d] p-4 space-y-3 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Active Universe Inventory
            </h3>
            <span className="font-mono text-[11px] text-zinc-500">
              {activeDataset.source} · {activeTickers.length} symbols
              {isCustomDataset ? ' (Modified)' : ''}
            </span>
          </div>

          {customTickers.length > 0 && (
            <div className="border-l-2 border-zinc-200 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-300">
              CUSTOM SYMBOLS ({customTickers.length}): {customTickers.join(', ')}
            </div>
          )}

          <div className="grid grid-cols-3 gap-px border border-zinc-800 bg-zinc-800 font-mono text-[11px] sm:grid-cols-4 md:grid-cols-5">
            {activeTickers.map((t) => {
              const isCustom = customTickers.includes(t);
              return (
                <div
                  key={t}
                  className={`flex items-center justify-between px-2.5 py-1.5 ${
                    isCustom
                      ? 'bg-zinc-900 font-semibold text-zinc-100'
                      : 'bg-[#09090b] text-zinc-300'
                  }`}
                >
                  <span>{t}</span>
                  <span className="text-[10px] text-zinc-500">
                    {activeDataset.series[t]?.length ?? 0}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
