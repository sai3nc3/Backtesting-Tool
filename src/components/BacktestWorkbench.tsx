import { Play, SlidersHorizontal } from 'lucide-react';
import { SECTORS } from '../data/sectors';
import type {
  BacktestConfig,
  BacktestMode,
  BacktestResult,
  PositioningMode,
  RebalanceFrequency,
  SectorCode,
  StrategyDefinition,
  UniverseDataset,
} from '../types/strategy';
import DeepAnalyticsView from './DeepAnalyticsView';

export interface BacktestWorkbenchProps {
  dataset: UniverseDataset;
  strategies: StrategyDefinition[];
  customTickers: string[];
  config: BacktestConfig;
  result: BacktestResult | null;
  error: string | null;
  onChangeConfig: (next: BacktestConfig) => void;
  onRunBacktest: () => void;
}

export default function BacktestWorkbench({
  dataset,
  strategies,
  customTickers,
  config,
  result,
  error,
  onChangeConfig,
  onRunBacktest,
}: BacktestWorkbenchProps) {
  const hasCustomTickers = customTickers.length > 0 || dataset.sectors.length === 0;

  const availableSectors =
    dataset.sectors.length > 0
      ? dataset.sectors
      : SECTORS.filter((s) => (dataset.series[s.code]?.length ?? 0) > 0);

  const handleStrategyChange = (strategyId: string) => {
    const found = strategies.find((s) => s.id === strategyId);
    if (!found) return;
    onChangeConfig({
      ...config,
      strategy: found,
      rebalanceFrequency: found.rules.rebalanceFrequency,
    });
  };

  const handleModeChange = (mode: BacktestMode) => {
    let nextSector = config.sector;
    if (mode !== 'cross-sector-rotation' && !nextSector) {
      nextSector =
        availableSectors.length > 0
          ? availableSectors[0].code
          : hasCustomTickers
            ? 'CUSTOM'
            : 'XLK';
    }
    onChangeConfig({
      ...config,
      mode,
      sector: nextSector,
    });
  };

  const handleSectorChange = (sectorVal: string) => {
    onChangeConfig({
      ...config,
      sector: sectorVal === '' ? undefined : (sectorVal as SectorCode | 'CUSTOM'),
    });
  };

  const handlePositioningChange = (positioning: PositioningMode) => {
    onChangeConfig({ ...config, positioning });
  };

  return (
    <section className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Backtest Configuration Workbench
            </h2>
          </div>

          <button
            type="button"
            onClick={onRunBacktest}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Run Backtest</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-xs font-medium text-slate-300 lg:col-span-2">
            Strategy
            <select
              aria-label="Strategy"
              value={config.strategy.id}
              onChange={(e) => handleStrategyChange(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {strategies.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.source === 'ssrn' && s.ssrnId
                    ? `[SSRN #${s.ssrnId}] ${s.name}`
                    : `[Custom] ${s.name}`}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Execution Mode
            <select
              aria-label="Execution Mode"
              value={config.mode}
              onChange={(e) => handleModeChange(e.target.value as BacktestMode)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="cross-sector-rotation">cross-sector-rotation</option>
              <option value="within-sector">within-sector</option>
              <option value="sector-etf-timing">sector-etf-timing</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Sector Universe
            <select
              aria-label="Sector"
              value={
                config.mode === 'cross-sector-rotation' && config.sector !== 'CUSTOM'
                  ? ''
                  : (config.sector ?? (availableSectors[0]?.code ?? 'CUSTOM'))
              }
              onChange={(e) => handleSectorChange(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {config.mode === 'cross-sector-rotation' && (
                <option value="">All GICS Sectors ({availableSectors.length})</option>
              )}
              {availableSectors.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.name}
                </option>
              ))}
              {hasCustomTickers && (
                <option value="CUSTOM">
                  CUSTOM ({customTickers.length > 0 ? customTickers.join(', ') : 'Uploaded'})
                </option>
              )}
            </select>
          </label>

          <div>
            <span className="block text-xs font-medium text-slate-300">Positioning</span>
            <div
              role="group"
              aria-label="Positioning"
              className="mt-1 grid grid-cols-2 rounded-lg border border-slate-700 bg-slate-950 p-0.5"
            >
              <button
                type="button"
                aria-pressed={config.positioning === 'long-only'}
                onClick={() => handlePositioningChange('long-only')}
                className={`rounded-md py-1.5 text-xs font-semibold transition ${
                  config.positioning === 'long-only'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                long-only
              </button>
              <button
                type="button"
                aria-pressed={config.positioning === 'long-short'}
                onClick={() => handlePositioningChange('long-short')}
                className={`rounded-md py-1.5 text-xs font-semibold transition ${
                  config.positioning === 'long-short'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                long-short
              </button>
            </div>
          </div>

          <label className="block text-xs font-medium text-slate-300">
            Initial Capital ($)
            <input
              type="number"
              min={100}
              step={1000}
              aria-label="Initial Capital"
              value={config.initialCapital}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  initialCapital: Math.max(100, Number(e.target.value) || 100000),
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Rebalance Cadence
            <select
              aria-label="Rebalance Frequency"
              value={config.rebalanceFrequency}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  rebalanceFrequency: e.target.value as RebalanceFrequency,
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="weekly">weekly</option>
              <option value="monthly">monthly</option>
              <option value="quarterly">quarterly</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Slippage (bps)
            <input
              type="number"
              min={0}
              max={500}
              step={1}
              aria-label="Slippage bps"
              value={config.slippageBps}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  slippageBps: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <label className="block text-xs font-medium text-slate-300">
            Start Date (Optional)
            <input
              type="date"
              aria-label="Start Date"
              value={config.startDate ?? ''}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  startDate: e.target.value || undefined,
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <label className="block text-xs font-medium text-slate-300">
            End Date (Optional)
            <input
              type="date"
              aria-label="End Date"
              value={config.endDate ?? ''}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  endDate: e.target.value || undefined,
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>
        </div>
      </div>

      <DeepAnalyticsView result={result} error={error} />
    </section>
  );
}
