import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import BacktestWorkbench from './components/BacktestWorkbench';
import DataUploadPanel from './components/DataUploadPanel';
import LayoutHeader, { type AppTab } from './components/LayoutHeader';
import MultiStrategyCompareView from './components/MultiStrategyCompareView';
import PdfInspectorView from './components/PdfInspectorView';
import RobinhoodMcpPanel from './components/RobinhoodMcpPanel';
import StrategyExplorer from './components/StrategyExplorer';
import { BacktestAdapter } from './engine/backtestAdapter';
import { DefaultSignalEngine } from './engine/signalEngine';
import { deleteCustomStrategy, loadCustomStrategies } from './parsers/ruleStorage';
import { SSRN_STRATEGIES } from './strategies/ssrnRegistry';
import type {
  BacktestConfig,
  BacktestResult,
  SignalOutput,
  StrategyDefinition,
  UniverseDataset,
} from './types/strategy';

export interface AppProps {
  initialDataset?: UniverseDataset;
  initialTab?: AppTab;
}

function makeDefaultConfig(strategy: StrategyDefinition = SSRN_STRATEGIES[0]): BacktestConfig {
  return {
    strategy,
    mode: 'cross-sector-rotation',
    positioning: 'long-only',
    initialCapital: 100_000,
    rebalanceFrequency: strategy.rules.rebalanceFrequency ?? 'monthly',
    slippageBps: 10,
  };
}

export default function App({ initialDataset, initialTab = 'explore' }: AppProps) {
  const [bundledDataset, setBundledDataset] = useState<UniverseDataset | null>(
    initialDataset ?? null
  );
  const [activeDataset, setActiveDataset] = useState<UniverseDataset | null>(
    initialDataset ?? null
  );
  const [isLoading, setIsLoading] = useState<boolean>(!initialDataset);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isCustomDataset, setIsCustomDataset] = useState(false);
  const [customTickers, setCustomTickers] = useState<string[]>([]);
  const [customStrategies, setCustomStrategies] = useState<StrategyDefinition[]>(() =>
    loadCustomStrategies()
  );

  const [activeTab, setActiveTab] = useState<AppTab>(initialTab);
  const [backtestConfig, setBacktestConfig] = useState<BacktestConfig>(() =>
    makeDefaultConfig(SSRN_STRATEGIES[0])
  );
  const [runNonce, setRunNonce] = useState(0);

  const fetchBundledDataset = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const baseUrl = import.meta.env.BASE_URL || './';
      const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
      const res = await fetch(`${normalizedBase}data/universe-dataset.json`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading universe-dataset.json`);
      }
      const data = (await res.json()) as UniverseDataset;
      setBundledDataset(data);
      setActiveDataset(data);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Failed to load bundled market universe dataset.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialDataset) {
      void fetchBundledDataset();
    }
  }, [initialDataset, fetchBundledDataset]);

  const allStrategies = useMemo(
    () => [...SSRN_STRATEGIES, ...customStrategies],
    [customStrategies]
  );

  const { backtestResult, signalOutput, backtestError } = useMemo<{
    backtestResult: BacktestResult | null;
    signalOutput: SignalOutput | null;
    backtestError: string | null;
  }>(() => {
    if (!activeDataset) {
      return { backtestResult: null, signalOutput: null, backtestError: null };
    }
    try {
      const engine = new DefaultSignalEngine();
      const adapter = new BacktestAdapter();
      const signals = engine.generateSignals(activeDataset, backtestConfig);
      const result = adapter.execute(activeDataset, signals, backtestConfig);
      return {
        backtestResult: result,
        signalOutput: signals,
        backtestError: null,
      };
    } catch (err) {
      return {
        backtestResult: null,
        signalOutput: null,
        backtestError:
          err instanceof Error ? err.message : 'Backtest execution failed.',
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDataset, backtestConfig, runNonce]);

  const handleLoadAndBacktest = (strategy: StrategyDefinition) => {
    setBacktestConfig((prev) => ({
      ...prev,
      strategy,
      rebalanceFrequency: strategy.rules.rebalanceFrequency,
    }));
    setRunNonce((n) => n + 1);
    setActiveTab('backtest');
  };

  const handleDeleteCustomStrategy = (id: string) => {
    const updated = deleteCustomStrategy(id);
    setCustomStrategies(updated);
    if (backtestConfig.strategy.id === id) {
      setBacktestConfig((prev) => ({
        ...prev,
        strategy: SSRN_STRATEGIES[0],
        rebalanceFrequency: SSRN_STRATEGIES[0].rules.rebalanceFrequency,
      }));
    }
  };

  const handleApplyDataset = (
    nextDataset: UniverseDataset,
    uploadedTickers: string[],
    mode: 'merge' | 'replace'
  ) => {
    const nextCustomTickers =
      mode === 'replace'
        ? uploadedTickers
        : Array.from(new Set([...customTickers, ...uploadedTickers]));

    setActiveDataset(nextDataset);
    setIsCustomDataset(true);
    setCustomTickers(nextCustomTickers);
    setBacktestConfig((prev) => ({
      ...prev,
      customTickers: nextCustomTickers,
      sector:
        mode === 'replace' && nextDataset.sectors.length === 0
          ? 'CUSTOM'
          : prev.sector,
    }));
  };

  const handleResetToBundled = () => {
    if (!bundledDataset) return;
    setActiveDataset(bundledDataset);
    setIsCustomDataset(false);
    setCustomTickers([]);
    setBacktestConfig((prev) => ({
      ...prev,
      customTickers: undefined,
      sector:
        prev.sector === 'CUSTOM'
          ? prev.mode === 'cross-sector-rotation'
            ? undefined
            : 'XLK'
          : prev.sector,
    }));
  };

  const tickerCount = activeDataset ? Object.keys(activeDataset.series).length : 0;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <LayoutHeader
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        tickerCount={tickerCount}
        isCustomDataset={isCustomDataset}
        datasetSourceLabel={activeDataset?.source}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {isLoading && (
          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
            <p className="mt-3 text-sm font-medium text-slate-200">
              Loading 10-year quantitative sector dataset...
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Initializing 67 tickers across 11 GICS sectors and SPY benchmark
            </p>
          </div>
        )}

        {!isLoading && loadError && (
          <div
            role="alert"
            className="mx-auto max-w-xl rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-center space-y-3"
          >
            <AlertCircle className="mx-auto h-8 w-8 text-rose-400" />
            <h2 className="text-base font-semibold text-rose-200">
              Dataset Load Error
            </h2>
            <p className="text-sm text-rose-300">{loadError}</p>
            <button
              type="button"
              onClick={() => void fetchBundledDataset()}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-rose-400"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry Loading Dataset</span>
            </button>
          </div>
        )}

        {!isLoading && !loadError && activeDataset && (
          <>
            {activeTab === 'explore' && (
              <StrategyExplorer
                strategies={allStrategies}
                activeStrategyId={backtestConfig.strategy.id}
                onLoadAndBacktest={handleLoadAndBacktest}
                onDeleteCustomStrategy={handleDeleteCustomStrategy}
              />
            )}

            {activeTab === 'pdf' && (
              <PdfInspectorView
                onStrategiesUpdated={setCustomStrategies}
                onRunInBacktester={handleLoadAndBacktest}
              />
            )}

            {activeTab === 'backtest' && (
              <BacktestWorkbench
                dataset={activeDataset}
                strategies={allStrategies}
                customTickers={customTickers}
                config={backtestConfig}
                result={backtestResult}
                error={backtestError}
                onChangeConfig={setBacktestConfig}
                onRunBacktest={() => setRunNonce((n) => n + 1)}
              />
            )}

            {activeTab === 'compare' && (
              <MultiStrategyCompareView
                dataset={activeDataset}
                strategies={allStrategies}
                customTickers={customTickers}
                defaultConfig={backtestConfig}
              />
            )}

            {activeTab === 'robinhood' && (
              <RobinhoodMcpPanel
                dataset={activeDataset}
                config={backtestConfig}
              />
            )}

            {activeTab === 'data' && (
              <DataUploadPanel
                activeDataset={activeDataset}
                isCustomDataset={isCustomDataset}
                customTickers={customTickers}
                onApplyDataset={handleApplyDataset}
                onResetToBundled={handleResetToBundled}
              />
            )}

            {/* Keep signalOutput referenced for downstream inspection if needed */}
            <div className="sr-only" data-signal-id={signalOutput?.strategyId ?? ''} />
          </>
        )}
      </main>
    </div>
  );
}
