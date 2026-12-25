import { useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  Download,
  FileText,
  FileUp,
  Play,
  Sliders,
  Upload,
} from 'lucide-react';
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

  const [strategyName, setStrategyName] = useState<string>('Custom PDF Quantitative Strategy');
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
    const slug = strategy.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'strategy';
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
    <section className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Client-Side PDF Strategy Decipherer &amp; Rule Editor
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Upload any SSRN or academic quant paper PDF locally in your browser (zero API keys, zero network calls) to extract cited strategy rules, or import/export rule JSON.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500">
              <FileUp className="h-3.5 w-3.5 text-sky-400" />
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500"
            >
              <Upload className="h-3.5 w-3.5 text-violet-400" />
              <span>Import Rule JSON</span>
            </button>
          </div>
        </div>

        {/* Drag & drop PDF upload */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`mt-4 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
            isDragging
              ? 'border-emerald-400 bg-emerald-500/10'
              : 'border-slate-700 bg-slate-950/60 hover:border-slate-600'
          }`}
        >
          <FileText className="h-8 w-8 text-emerald-400" />
          <p className="mt-2 text-sm font-medium text-slate-200">
            {isParsing
              ? 'Extracting text & deciphering strategy rules...'
              : 'Drop a quantitative research PDF here, or browse local file'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Supports selectable-text PDFs offline via pdfjs-dist
          </p>
          <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700">
            <Upload className="h-3.5 w-3.5" />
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

        {showImportModal && (
          <div className="mt-4 rounded-xl border border-violet-500/40 bg-slate-950 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                Paste Strategy Rule JSON
              </h3>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="text-xs text-slate-400 hover:text-slate-200"
              >
                Close
              </button>
            </div>
            <textarea
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              rows={6}
              placeholder='{"name":"My Strategy","rules":{"signalType":"dual_momentum","lookbackDays":252,"entryThreshold":0,"topN":3,"rebalanceFrequency":"monthly","weighting":"equal"}}'
              aria-label="Paste Strategy JSON"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => handleImportJsonSubmit(importJsonText)}
                className="rounded-lg bg-violet-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-violet-400"
              >
                Parse &amp; Load Rule JSON
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>{statusMsg}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Extracted Evidence & Cited Snippets */}
        <div className="space-y-4 lg:col-span-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Extracted Paper Thesis &amp; Citations
            </h3>

            {deciphered || importedBase ? (
              <div className="space-y-3">
                <div>
                  <p className="text-base font-semibold text-slate-100">{activeTitle}</p>
                  {activeAuthors.length > 0 && (
                    <p className="mt-0.5 text-xs text-slate-400">
                      Authors: {activeAuthors.join(', ')}
                      {deciphered ? ` · ${deciphered.pageCount} pages` : ''}
                    </p>
                  )}
                </div>

                {activeThesis && (
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                      Thesis Summary
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-slate-300">
                      {activeThesis}
                    </p>
                  </div>
                )}

                {activeConfidence.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Parser Confidence Notes
                    </div>
                    <ul className="space-y-1 text-xs text-slate-300">
                      {activeConfidence.map((note, idx) => (
                        <li
                          key={`note-${idx}`}
                          className="rounded border border-slate-800 bg-slate-950/50 px-2.5 py-1.5"
                        >
                          {note}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Cited PDF Snippets ({activeSnippets.length})
                  </div>
                  {activeSnippets.length > 0 ? (
                    <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                      {activeSnippets.map((snippet) => (
                        <div
                          key={snippet.id}
                          className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 text-xs"
                        >
                          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                              Page {snippet.page}
                            </span>
                            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                              {snippet.matchedCategory}
                            </span>
                            {snippet.matchedKeywords.map((kw) => (
                              <span
                                key={`${snippet.id}-${kw}`}
                                className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300"
                              >
                                {kw}
                              </span>
                            ))}
                          </div>
                          <p className="leading-relaxed text-slate-300">{snippet.text}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      No cited PDF snippets attached to this rule definition.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-6 text-center text-sm text-slate-400">
                Upload a PDF or import Rule JSON to inspect cited thesis sentences and extracted lookbacks, or customize the executable rule form directly on the right.
              </div>
            )}
          </div>
        </div>

        {/* Right: Editable StrategyRuleConfig Form */}
        <div className="lg:col-span-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Executable Strategy Rule Configuration
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300">
                  Strategy Name
                  <input
                    type="text"
                    value={strategyName}
                    onChange={(e) => setStrategyName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </label>
              </div>

              <label className="block text-xs font-medium text-slate-300">
                Signal Type
                <select
                  value={rules.signalType}
                  onChange={(e) => updateRule('signalType', e.target.value as SignalType)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="sma_trend">sma_trend</option>
                  <option value="relative_strength">relative_strength</option>
                  <option value="dual_momentum">dual_momentum</option>
                  <option value="tsmom_vol_scaled">tsmom_vol_scaled</option>
                  <option value="low_volatility">low_volatility</option>
                </select>
              </label>

              <label className="block text-xs font-medium text-slate-300">
                Lookback (Trading Days)
                <input
                  type="number"
                  min={1}
                  max={1260}
                  value={rules.lookbackDays}
                  onChange={(e) => updateRule('lookbackDays', Number(e.target.value) || 210)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-medium text-slate-300">
                SMA Filter Days
                <input
                  type="number"
                  min={1}
                  max={1260}
                  value={rules.smaFilterDays ?? 210}
                  onChange={(e) => updateRule('smaFilterDays', Number(e.target.value) || 210)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </label>

              <div className="flex items-end pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-300">
                  <input
                    type="checkbox"
                    checked={Boolean(rules.useTrendFilter)}
                    onChange={(e) => updateRule('useTrendFilter', e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-emerald-500 focus:ring-emerald-500"
                  />
                  <span>Use SMA Trend Filter Gate</span>
                </label>
              </div>

              <label className="block text-xs font-medium text-slate-300">
                Entry Threshold
                <input
                  type="number"
                  step="0.01"
                  value={rules.entryThreshold}
                  onChange={(e) => updateRule('entryThreshold', Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-medium text-slate-300">
                Top N Assets
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={rules.topN}
                  onChange={(e) => updateRule('topN', Math.max(1, Number(e.target.value) || 1))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-medium text-slate-300">
                Target Annual Volatility
                <input
                  type="number"
                  step="0.01"
                  min={0.01}
                  max={1.0}
                  value={rules.targetVol ?? 0.15}
                  onChange={(e) => updateRule('targetVol', Number(e.target.value) || 0.15)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-medium text-slate-300">
                Rebalance Frequency
                <select
                  value={rules.rebalanceFrequency}
                  onChange={(e) =>
                    updateRule('rebalanceFrequency', e.target.value as RebalanceFrequency)
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="weekly">weekly</option>
                  <option value="monthly">monthly</option>
                  <option value="quarterly">quarterly</option>
                </select>
              </label>

              <label className="block text-xs font-medium text-slate-300 sm:col-span-2">
                Weighting Scheme
                <select
                  value={rules.weighting}
                  onChange={(e) => updateRule('weighting', e.target.value as WeightingScheme)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="equal">equal</option>
                  <option value="inverse_vol">inverse_vol</option>
                  <option value="rank_weighted">rank_weighted</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-2.5 border-t border-slate-800 pt-4">
              <button
                type="button"
                onClick={handleSaveToLibrary}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                <BookmarkPlus className="h-4 w-4" />
                <span>Save to Local Library</span>
              </button>

              <button
                type="button"
                onClick={handleExportRuleJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500"
              >
                <Download className="h-4 w-4 text-sky-400" />
                <span>Export Rule JSON</span>
              </button>

              <button
                type="button"
                onClick={handleRunInBacktester}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Run in Backtester</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
