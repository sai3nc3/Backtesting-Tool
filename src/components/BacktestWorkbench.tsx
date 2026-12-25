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
    <section className="w-full">
      {/* Docked Horizontal Parameter Toolbar */}
      <div className="border-b border-zinc-800 bg-[#0d0d10] px-4 py-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-12 xl:items-end">
          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500 sm:col-span-2 xl:col-span-3">
            Strategy
            <select
              aria-label="Strategy"
              value={config.strategy.id}
              onChange={(e) => handleStrategyChange(e.target.value)}
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2.5 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            >
              {strategies.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.source === 'ssrn' && s.ssrnId
                    ? `[SSRN ${s.ssrnId}] ${s.name}`
                    : `[CUSTOM] ${s.name}`}
                </option>
              ))}
            </select>
          </label>

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500 xl:col-span-2">
            Execution Mode
            <select
              aria-label="Execution Mode"
              value={config.mode}
              onChange={(e) => handleModeChange(e.target.value as BacktestMode)}
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2.5 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            >
              <option value="cross-sector-rotation">Cross-Sector Rotation</option>
              <option value="within-sector">Within-Sector Equities</option>
              <option value="sector-etf-timing">Sector ETF Timing</option>
            </select>
          </label>

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500 xl:col-span-2">
            Sector Universe
            <select
              aria-label="Sector"
              value={
                config.mode === 'cross-sector-rotation' && config.sector !== 'CUSTOM'
                  ? ''
                  : (config.sector ?? (availableSectors[0]?.code ?? 'CUSTOM'))
              }
              onChange={(e) => handleSectorChange(e.target.value)}
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2.5 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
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

          <div className="xl:col-span-2">
            <span className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              Positioning
            </span>
            <div
              role="group"
              aria-label="Positioning"
              className="mt-1 grid h-8 grid-cols-2 border border-zinc-800 bg-[#09090b]"
            >
              <button
                type="button"
                aria-label="long-only"
                aria-pressed={config.positioning === 'long-only'}
                onClick={() => handlePositioningChange('long-only')}
                className={`font-mono text-[11px] uppercase tracking-wider transition-colors ${
                  config.positioning === 'long-only'
                    ? 'bg-zinc-100 font-semibold text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Long Only
              </button>
              <button
                type="button"
                aria-label="long-short"
                aria-pressed={config.positioning === 'long-short'}
                onClick={() => handlePositioningChange('long-short')}
                className={`border-l border-zinc-800 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                  config.positioning === 'long-short'
                    ? 'bg-zinc-100 font-semibold text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Long / Short
              </button>
            </div>
          </div>

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500 xl:col-span-1">
            Capital ($)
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
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            />
          </label>

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500 xl:col-span-1">
            Cadence
            <select
              aria-label="Rebalance Frequency"
              value={config.rebalanceFrequency}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  rebalanceFrequency: e.target.value as RebalanceFrequency,
                })
              }
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
            </select>
          </label>

          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500 xl:col-span-1">
            Cost (bps)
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
              className="mt-1 h-8 w-full border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 focus:border-zinc-300 focus:outline-none"
            />
          </label>
        </div>

        {/* Secondary Date Window & Execute Strip */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              <span>Start</span>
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
                className="h-7 border border-zinc-800 bg-[#09090b] px-2 font-mono text-[11px] text-zinc-200 focus:border-zinc-300 focus:outline-none"
              />
            </label>

            <label className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              <span>End</span>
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
                className="h-7 border border-zinc-800 bg-[#09090b] px-2 font-mono text-[11px] text-zinc-200 focus:border-zinc-300 focus:outline-none"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={onRunBacktest}
            className="h-7 border border-zinc-100 bg-zinc-100 px-3.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-950 transition-colors hover:bg-white"
          >
            Run Backtest
          </button>
        </div>
      </div>

      <DeepAnalyticsView result={result} error={error} />
    </section>
  );
}
