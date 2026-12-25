import { useState, type ChangeEvent, type DragEvent } from 'react';
import {
  buildMermaidDiagram,
  decipheredToStrategyDefinition,
  extractPdfFromArrayBuffer,
} from '../parsers/pdfThesisDecipherer';
import {
  exportStrategyJson,
  importStrategyJson,
  saveCustomStrategy,
} from '../parsers/ruleStorage';
import type {
  DecipheredPdfResult,
  RebalanceFrequency,
  SignalType,
  StrategyDefinition,
  StrategyRuleConfig,
  WeightingScheme,
} from '../types/strategy';

export interface PdfInspectorViewProps {
  onStrategiesUpdated: (updated: StrategyDefinition[]) => void;
  onRunInBacktester: (strategy: StrategyDefinition) => void;
}

const DEFAULT_RULES: StrategyRuleConfig = {
  signalType: 'sma_trend',
  lookbackDays: 210,
  smaFilterDays: 210,
  useTrendFilter: false,
  entryThreshold: 0.0,
  topN: 3,
  targetVol: 0.15,
  rebalanceFrequency: 'monthly',
  weighting: 'equal',
};

function normalizeLoadedRules(incoming: StrategyRuleConfig): StrategyRuleConfig {
  return {
    signalType: incoming.signalType,
    lookbackDays: incoming.lookbackDays,
    ...(incoming.signalType === 'relative_strength' && incoming.secondaryLookbackDays?.length
      ? { secondaryLookbackDays: incoming.secondaryLookbackDays }
      : {}),
    ...((incoming.signalType === 'tsmom_vol_scaled' ||
      incoming.signalType === 'low_volatility') &&
    incoming.volLookbackDays !== undefined
      ? { volLookbackDays: incoming.volLookbackDays }
      : {}),
    smaFilterDays: incoming.smaFilterDays ?? 210,
    useTrendFilter: Boolean(incoming.useTrendFilter),
    entryThreshold: incoming.entryThreshold,
    ...(incoming.exitThreshold !== undefined ? { exitThreshold: incoming.exitThreshold } : {}),
    topN: incoming.topN,
    targetVol: incoming.targetVol ?? 0.15,
    rebalanceFrequency: incoming.rebalanceFrequency,
    weighting: incoming.weighting,
  };
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function PdfInspectorView({
  onStrategiesUpdated,
  onRunInBacktester,
}: PdfInspectorViewProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [deciphered, setDeciphered] = useState<DecipheredPdfResult | null>(null);
  const [importedBase, setImportedBase] = useState<StrategyDefinition | null>(null);

  const [strategyName, setStrategyName] = useState<string>('Custom Quantitative Strategy');
  const [rules, setRules] = useState<StrategyRuleConfig>(DEFAULT_RULES);

  const [showImportModal, setShowImportModal] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');

  const handlePdfFile = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);

    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setErrorMsg('Please select a valid .pdf research paper file.');
      return;
    }

    setIsParsing(true);
    try {
      const buffer = await file.arrayBuffer();
      const result = await extractPdfFromArrayBuffer(buffer, file.name);
      setDeciphered(result);
      setImportedBase(null);
      setStrategyName(result.extractedTitle);
      setRules(normalizeLoadedRules(result.suggestedRules));
      setStatusMsg(
        `Extracted ${result.citedSnippets.length} cited snippets across ${result.pageCount} page(s).`
      );
    } catch (err) {
      setDeciphered(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to parse PDF. Scanned/image-only PDFs are not supported offline.'
      );
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handlePdfFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handlePdfFile(file);
    }
  };

  const buildCurrentStrategy = (): StrategyDefinition => {
    const keepSecondaryLookbacks =
      rules.signalType === 'relative_strength' && Boolean(rules.secondaryLookbackDays?.length);
    const keepVolLookback =
      (rules.signalType === 'tsmom_vol_scaled' || rules.signalType === 'low_volatility') &&
      rules.volLookbackDays !== undefined;
    const useTrend = Boolean(rules.useTrendFilter);

    const cleanRules: StrategyRuleConfig = {
      signalType: rules.signalType,
      lookbackDays: Math.max(1, Math.round(rules.lookbackDays || 210)),
      ...(keepSecondaryLookbacks
        ? { secondaryLookbackDays: rules.secondaryLookbackDays }
        : {}),
      ...(keepVolLookback
        ? { volLookbackDays: Math.max(2, Math.round(rules.volLookbackDays!)) }
        : {}),
      ...(useTrend && rules.smaFilterDays !== undefined
        ? { smaFilterDays: Math.max(1, Math.round(rules.smaFilterDays)) }
        : {}),
      useTrendFilter: useTrend,
      entryThreshold: Number.isFinite(rules.entryThreshold) ? rules.entryThreshold : 0,
      topN: Math.max(1, Math.round(rules.topN || 1)),
      ...(rules.signalType === 'tsmom_vol_scaled' &&
      rules.targetVol !== undefined &&
      rules.targetVol > 0
        ? { targetVol: rules.targetVol }
        : {}),
      rebalanceFrequency: rules.rebalanceFrequency,
      weighting: rules.weighting,
    };

    const trimmedName = strategyName.trim() || 'Custom PDF Strategy';

    if (deciphered) {
      return decipheredToStrategyDefinition(deciphered, {
        ...cleanRules,
        secondaryLookbackDays: cleanRules.secondaryLookbackDays,
        volLookbackDays: cleanRules.volLookbackDays,
        smaFilterDays: cleanRules.smaFilterDays,
        targetVol: cleanRules.targetVol,
        name: trimmedName,
      });
    }

    if (importedBase) {
      const shortName =
        trimmedName.length > 34 ? `${trimmedName.slice(0, 31).trim()}...` : trimmedName;
      return {
        ...importedBase,
        name: trimmedName,
        shortName,
        source: 'pdf-custom',
        rules: cleanRules,
        mermaidDiagram: buildMermaidDiagram(cleanRules, trimmedName),
      };
    }

    const shortName =
      trimmedName.length > 34 ? `${trimmedName.slice(0, 31).trim()}...` : trimmedName;
    return {
      id: `pdf-${trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom'}-${Date.now().toString(36)}`,
      name: trimmedName,
      shortName,
      source: 'pdf-custom',
      authors: ['Custom Research'],
      paperTitle: trimmedName,
      thesisSummary: `Custom quantitative strategy configured with ${cleanRules.signalType} (${cleanRules.lookbackDays}d lookback, ${cleanRules.rebalanceFrequency} rebalance).`,
      mermaidDiagram: buildMermaidDiagram(cleanRules, trimmedName),
      rules: cleanRules,
      createdAt: new Date().toISOString(),
    };
  };

  const handleSaveToLibrary = () => {
    setErrorMsg(null);
    const strategy = buildCurrentStrategy();
    const updated = saveCustomStrategy(strategy);
    onStrategiesUpdated(updated);
    setImportedBase(strategy);
    setStatusMsg(`Saved "${strategy.name}" to Local Library (${updated.length} custom total).`);
  };

  const handleExportRuleJson = () => {
    setErrorMsg(null);
    const strategy = buildCurrentStrategy();
    const json = exportStrategyJson(strategy);
    const slug =
      strategy.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'strategy';
    triggerDownload(`${slug}-rules.json`, json, 'application/json');
    setStatusMsg(`Exported rule JSON for "${strategy.name}".`);
  };

  const handleImportJsonSubmit = (rawText: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const imported = importStrategyJson(rawText);
      setDeciphered(null);
      setImportedBase(imported);
      setStrategyName(imported.name);
      setRules(normalizeLoadedRules(imported.rules));
      setShowImportModal(false);
      setImportJsonText('');
      setStatusMsg(`Imported rule JSON "${imported.name}" successfully.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid strategy JSON.');
    }
  };

  const handleImportJsonFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      handleImportJsonSubmit(text);
    } catch {
      setErrorMsg('Unable to read selected JSON file.');
    }
    e.target.value = '';
  };

  const handleRunInBacktester = () => {
    setErrorMsg(null);
    const strategy = buildCurrentStrategy();
    onRunInBacktester(strategy);
  };

  const updateRule = <K extends keyof StrategyRuleConfig>(
    key: K,
    value: StrategyRuleConfig[K]
  ) => {
    setRules((prev) => {
      const next: StrategyRuleConfig = { ...prev, [key]: value };
      if (key === 'lookbackDays') {
        delete next.secondaryLookbackDays;
      }
      if (key === 'signalType') {
        const nextSignal = value as SignalType;
        if (nextSignal !== 'relative_strength') {
          delete next.secondaryLookbackDays;
        }
        if (nextSignal !== 'tsmom_vol_scaled' && nextSignal !== 'low_volatility') {
          delete next.volLookbackDays;
        }
      }
      return next;
    });
  };

  const activeTitle = deciphered?.extractedTitle ?? importedBase?.paperTitle ?? strategyName;
  const activeAuthors = deciphered?.extractedAuthors ?? importedBase?.authors ?? [];
  const activeThesis = deciphered?.thesisSummary ?? importedBase?.thesisSummary ?? '';
  const activeConfidence = deciphered?.confidenceNotes ?? [];
  const activeSnippets = deciphered?.citedSnippets ?? importedBase?.citedSnippets ?? [];

  return (
    <section className="w-full">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-[#0d0d10] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h2 className="font-mono text-xs font-semibold tracking-wider uppercase text-zinc-100">
            PDF Thesis Parser &amp; Rule Specification
          </h2>
          <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
            Local Client-Side Extraction (PDF.js)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer border border-zinc-700 bg-zinc-900 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-zinc-200 hover:border-zinc-400 hover:text-white">
            <span>Import Rule JSON File</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportJsonFile}
              className="sr-only"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowImportModal((v) => !v)}
            className="border border-zinc-700 bg-zinc-900 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-zinc-200 hover:border-zinc-400 hover:text-white"
          >
            Import Rule JSON
          </button>
        </div>
      </div>

      {/* Paste JSON Drawer */}
      {showImportModal && (
        <div className="border-b border-zinc-800 bg-[#0b0b0d] px-4 py-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-mono text-xs uppercase tracking-wider text-zinc-200">
              Paste Strategy Rule JSON
            </h3>
            <button
              type="button"
              onClick={() => setShowImportModal(false)}
              className="font-mono text-[11px] uppercase tracking-wider text-zinc-500 hover:text-zinc-200"
            >
              Close
            </button>
          </div>
          <textarea
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            rows={5}
            placeholder='{"name":"My Strategy","rules":{"signalType":"dual_momentum","lookbackDays":252,"entryThreshold":0,"topN":3,"rebalanceFrequency":"monthly","weighting":"equal"}}'
            aria-label="Paste Strategy JSON"
            className="w-full border border-zinc-800 bg-[#09090b] p-3 font-mono text-xs text-zinc-100 focus:border-zinc-400 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => handleImportJsonSubmit(importJsonText)}
              className="border border-zinc-200 bg-zinc-100 px-3.5 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-950 hover:bg-white"
            >
              Parse &amp; Load Rule JSON
            </button>
          </div>
        </div>
      )}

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

      {/* Split Workstation Grid */}
      <div className="grid grid-cols-1 border-b border-zinc-800 lg:grid-cols-12">
        {/* Left Pane: PDF Intake + Extracted Citations */}
        <div className="border-b border-zinc-800 lg:col-span-6 lg:border-r lg:border-b-0">
          {/* Compact Drop Zone */}
          <div className="border-b border-zinc-800 bg-[#0b0b0d] p-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`flex flex-wrap items-center justify-between gap-3 border border-dashed px-4 py-4 transition-colors ${
                isDragging
                  ? 'border-zinc-200 bg-zinc-900'
                  : 'border-zinc-700 bg-[#09090b] hover:border-zinc-500'
              }`}
            >
              <div>
                <p className="font-mono text-xs font-medium text-zinc-200">
                  {isParsing
                    ? 'PARSING PDF DOCUMENT...'
                    : 'Drop SSRN / academic PDF paper or select local file'}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                  Selectable-text PDF · Processed locally in browser memory
                </p>
              </div>
              <label className="cursor-pointer border border-zinc-300 bg-zinc-100 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-950 hover:bg-white">
                <span>Select PDF File</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  aria-label="Upload PDF paper"
                  onChange={handleFileInputChange}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {/* Evidence & Snippets */}
          <div className="p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Extracted Paper Thesis &amp; Citations
              </h3>
              {deciphered && (
                <span className="font-mono text-[11px] text-zinc-500">
                  {deciphered.pageCount} Pages
                </span>
              )}
            </div>

            {deciphered || importedBase ? (
              <div className="space-y-4">
                <div>
                  <p className="text-sm font-semibold text-zinc-100">{activeTitle}</p>
                  {activeAuthors.length > 0 && (
                    <p className="mt-0.5 font-mono text-xs text-zinc-400">
                      {activeAuthors.join(', ')}
                    </p>
                  )}
                </div>

                {activeThesis && (
                  <div className="border-l-2 border-zinc-300 bg-[#0d0d10] px-3 py-2.5">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                      Thesis Abstract
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                      {activeThesis}
                    </p>
                  </div>
                )}

                {activeConfidence.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                      Detection Log
                    </div>
                    <ul className="divide-y divide-zinc-800/80 border border-zinc-800 bg-[#0d0d10] font-mono text-[11px] text-zinc-300">
                      {activeConfidence.map((note, idx) => (
                        <li key={`note-${idx}`} className="px-2.5 py-1.5">
                          {note}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    Cited Passages ({activeSnippets.length})
                  </div>
                  {activeSnippets.length > 0 ? (
                    <div className="max-h-96 divide-y divide-zinc-800 overflow-y-auto border border-zinc-800 bg-[#0d0d10]">
                      {activeSnippets.map((snippet) => (
                        <div key={snippet.id} className="p-3 text-xs">
                          <div className="mb-1.5 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
                            <span className="border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-zinc-200">
                              P.{String(snippet.page).padStart(2, '0')}
                            </span>
                            <span className="text-zinc-400">
                              {snippet.matchedCategory}
                            </span>
                            {snippet.matchedKeywords.map((kw) => (
                              <span
                                key={`${snippet.id}-${kw}`}
                                className="border border-zinc-800 bg-[#09090b] px-1.5 py-0.5 text-zinc-400"
                              >
                                {kw}
                              </span>
                            ))}
                          </div>
                          <p className="leading-relaxed text-zinc-300">{snippet.text}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="font-mono text-xs text-zinc-500">
                      No cited PDF passages attached to this rule specification.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="border border-zinc-800 bg-[#0d0d10] p-6 font-mono text-xs text-zinc-500">
                NO DOCUMENT LOADED. Drop a research PDF above to inspect extracted rules and page citations, or configure parameters directly in the specification pane.
              </div>
            )}
          </div>
        </div>

        {/* Right Pane: Rule Configuration Form */}
        <div className="bg-[#0b0b0d] p-4 lg:col-span-6">
          <div className="border-b border-zinc-800 pb-2">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Executable Rule Parameters
            </h3>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                Strategy Identifier / Title
                <input
                  type="text"
                  value={strategyName}
                  onChange={(e) => setStrategyName(e.target.value)}
                  className="mt-1 w-full border border-zinc-800 bg-[#09090b] px-3 py-2 font-sans text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
                />
              </label>
            </div>

            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Signal Family
              <select
                value={rules.signalType}
                onChange={(e) => updateRule('signalType', e.target.value as SignalType)}
                className="mt-1 w-full border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
              >
                <option value="sma_trend">SMA Trend</option>
                <option value="relative_strength">Relative Strength</option>
                <option value="dual_momentum">Dual Momentum</option>
                <option value="tsmom_vol_scaled">Vol-Scaled TSMOM</option>
                <option value="low_volatility">Low Volatility</option>
              </select>
            </label>

            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Lookback (Trading Days)
              <input
                type="number"
                min={1}
                max={1260}
                value={rules.lookbackDays}
                onChange={(e) => updateRule('lookbackDays', Number(e.target.value) || 210)}
                className="mt-1 w-full border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
              />
            </label>

            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              SMA Filter Window (Days)
              <input
                type="number"
                min={1}
                max={1260}
                value={rules.smaFilterDays ?? 210}
                onChange={(e) => updateRule('smaFilterDays', Number(e.target.value) || 210)}
                className="mt-1 w-full border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
              />
            </label>

            <div className="flex items-end pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 font-mono text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={Boolean(rules.useTrendFilter)}
                  onChange={(e) => updateRule('useTrendFilter', e.target.checked)}
                  className="h-3.5 w-3.5 accent-zinc-100"
                />
                <span>Use SMA Trend Filter Gate</span>
              </label>
            </div>

            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Entry Return Threshold
              <input
                type="number"
                step="0.01"
                value={rules.entryThreshold}
                onChange={(e) => updateRule('entryThreshold', Number(e.target.value))}
                className="mt-1 w-full border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
              />
            </label>

            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Top N Holdings
              <input
                type="number"
                min={1}
                max={20}
                value={rules.topN}
                onChange={(e) => updateRule('topN', Math.max(1, Number(e.target.value) || 1))}
                className="mt-1 w-full border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
              />
            </label>

            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Target Annual Volatility
              <input
                type="number"
                step="0.01"
                min={0.01}
                max={1.0}
                value={rules.targetVol ?? 0.15}
                onChange={(e) => updateRule('targetVol', Number(e.target.value) || 0.15)}
                className="mt-1 w-full border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
              />
            </label>

            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Rebalance Cadence
              <select
                value={rules.rebalanceFrequency}
                onChange={(e) =>
                  updateRule('rebalanceFrequency', e.target.value as RebalanceFrequency)
                }
                className="mt-1 w-full border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
              </select>
            </label>

            <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400 sm:col-span-2">
              Portfolio Weighting
              <select
                value={rules.weighting}
                onChange={(e) => updateRule('weighting', e.target.value as WeightingScheme)}
                className="mt-1 w-full border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
              >
                <option value="equal">Equal Weight</option>
                <option value="inverse_vol">Inverse Volatility</option>
                <option value="rank_weighted">Rank-Weighted</option>
              </select>
            </label>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-4">
            <button
              type="button"
              onClick={handleSaveToLibrary}
              className="border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-zinc-200 hover:border-zinc-300 hover:text-white"
            >
              Save to Local Library
            </button>

            <button
              type="button"
              onClick={handleExportRuleJson}
              className="border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-zinc-200 hover:border-zinc-300 hover:text-white"
            >
              Export Rule JSON
            </button>

            <button
              type="button"
              onClick={handleRunInBacktester}
              className="ml-auto border border-zinc-100 bg-zinc-100 px-4 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-950 hover:bg-white"
            >
              Run in Backtester
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
