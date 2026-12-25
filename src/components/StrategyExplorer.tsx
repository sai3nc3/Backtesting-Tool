import { useState } from 'react';
import type { StrategyDefinition } from '../types/strategy';

export interface StrategyExplorerProps {
  strategies: StrategyDefinition[];
  activeStrategyId: string;
  onLoadAndBacktest: (strategy: StrategyDefinition) => void;
  onDeleteCustomStrategy?: (id: string) => void;
}

const SIGNAL_LABELS: Record<StrategyDefinition['rules']['signalType'], string> = {
  sma_trend: 'SMA Trend',
  relative_strength: 'Relative Strength',
  dual_momentum: 'Dual Momentum',
  tsmom_vol_scaled: 'Vol-Scaled TSMOM',
  low_volatility: 'Low Volatility',
};

const WEIGHTING_LABELS: Record<StrategyDefinition['rules']['weighting'], string> = {
  equal: 'Equal Wt',
  inverse_vol: 'Inverse Vol',
  rank_weighted: 'Rank Wt',
};

const CADENCE_LABELS: Record<StrategyDefinition['rules']['rebalanceFrequency'], string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
};

function parseMermaidSteps(diagram: string): string[] {
  return diagram
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 && !line.startsWith('flowchart') && !line.startsWith('graph')
    );
}

export default function StrategyExplorer({
  strategies,
  activeStrategyId,
  onLoadAndBacktest,
  onDeleteCustomStrategy,
}: StrategyExplorerProps) {
  const [expandedDiagrams, setExpandedDiagrams] = useState<Record<string, boolean>>({});

  const toggleDiagram = (id: string) => {
    setExpandedDiagrams((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const ssrnCount = strategies.filter((s) => s.source === 'ssrn').length;
  const customCount = strategies.filter((s) => s.source === 'pdf-custom').length;

  return (
    <section className="w-full">
      {/* Section Masthead Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-[#0d0d10] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h2 className="font-mono text-xs font-semibold tracking-wider uppercase text-zinc-100">
            SSRN Quantitative Strategy Index
          </h2>
          <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
            Executable Empirical Rulesets
          </span>
        </div>
        <div className="flex items-center gap-4 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
          <span>{ssrnCount} SSRN Papers</span>
          {customCount > 0 && (
            <>
              <span className="text-zinc-700">|</span>
              <span className="text-zinc-200">{customCount} Custom Rules</span>
            </>
          )}
        </div>
      </div>

      {/* Desktop Column Headers */}
      <div className="hidden border-b border-zinc-800 bg-[#0b0b0d] px-4 py-2 font-mono text-[10px] tracking-wider uppercase text-zinc-500 lg:grid lg:grid-cols-12 lg:gap-4">
        <div className="lg:col-span-2">Reference</div>
        <div className="lg:col-span-5">Strategy / Academic Citation &amp; Thesis</div>
        <div className="lg:col-span-3">Signal Specification</div>
        <div className="text-right lg:col-span-2">Execution</div>
      </div>

      {/* Ledger Rows */}
      <div className="divide-y divide-zinc-800 border-b border-zinc-800">
        {strategies.map((strategy, index) => {
          const isExpanded = Boolean(expandedDiagrams[strategy.id]);
          const isActive = strategy.id === activeStrategyId;
          const mermaidLines = parseMermaidSteps(strategy.mermaidDiagram);

          return (
            <article
              key={strategy.id}
              data-testid={`strategy-card-${strategy.id}`}
              className={`px-4 py-4 transition-colors lg:grid lg:grid-cols-12 lg:items-start lg:gap-4 ${
                isActive ? 'bg-[#121216]' : 'bg-[#09090b] hover:bg-[#0e0e11]'
              }`}
            >
              {/* Column 1: Reference / SSRN ID */}
              <div className="mb-2 flex flex-wrap items-center gap-2 lg:col-span-2 lg:mb-0 lg:flex-col lg:items-start lg:gap-1">
                <div className="flex items-center gap-2 font-mono text-xs">
                  <span className="text-zinc-600">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  {strategy.source === 'ssrn' && strategy.ssrnId ? (
                    <a
                      href={
                        strategy.ssrnUrl ||
                        `https://papers.ssrn.com/sol3/papers.cfm?abstract_id=${strategy.ssrnId}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="border-b border-zinc-600 font-medium text-zinc-200 hover:border-zinc-100 hover:text-white"
                    >
                      <span>SSRN #{strategy.ssrnId}</span>
                      <span className="ml-1 text-[10px] text-zinc-500">↗</span>
                    </a>
                  ) : (
                    <span className="border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-zinc-300">
                      Custom Rule
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-500 lg:pl-5">
                  {strategy.year && <span>Published {strategy.year}</span>}
                  {isActive && (
                    <span className="border border-zinc-300 bg-zinc-100 px-1.5 py-0.2 text-[10px] font-semibold uppercase tracking-wider text-zinc-950">
                      Loaded
                    </span>
                  )}
                </div>
              </div>

              {/* Column 2: Title, Citation, Thesis, Rule Flow */}
              <div className="space-y-2 lg:col-span-5">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight text-zinc-100">
                    {strategy.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    <span className="italic text-zinc-300">{strategy.paperTitle}</span>
                    {' — '}
                    <span>{strategy.authors.join(', ')}</span>
                  </p>
                </div>

                <p className="text-xs leading-relaxed text-zinc-400">
                  {strategy.thesisSummary}
                </p>

                <div className="pt-0.5">
                  <button
                    type="button"
                    onClick={() => toggleDiagram(strategy.id)}
                    aria-expanded={isExpanded}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400 hover:text-zinc-100"
                  >
                    <span>{isExpanded ? '−' : '+'}</span>
                    <span>Rule Logic Graph</span>
                  </button>

                  {isExpanded && (
                    <div className="mt-2 border border-zinc-800 bg-[#0d0d10] p-3 space-y-2">
                      <div className="space-y-1">
                        {mermaidLines.map((step, idx) => (
                          <div
                            key={`${strategy.id}-step-${idx}`}
                            className="border-l-2 border-zinc-700 pl-2.5 font-mono text-[11px] text-zinc-300"
                          >
                            {step}
                          </div>
                        ))}
                      </div>
                      <details className="font-mono text-[10px] text-zinc-500">
                        <summary className="cursor-pointer uppercase tracking-wider hover:text-zinc-300">
                          Mermaid Definition
                        </summary>
                        <pre className="mt-1.5 overflow-x-auto border border-zinc-800 bg-[#09090b] p-2 font-mono text-[11px] text-zinc-300">
                          {strategy.mermaidDiagram}
                        </pre>
                      </details>
                    </div>
                  )}
                </div>
              </div>

              {/* Column 3: Structured Spec Grid */}
              <div className="mt-3 grid grid-cols-2 gap-px border border-zinc-800 bg-zinc-800 font-mono text-[11px] sm:grid-cols-4 lg:col-span-3 lg:mt-0 lg:grid-cols-2">
                <div className="bg-[#0d0d10] px-2.5 py-1.5">
                  <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                    Signal
                  </div>
                  <div className="mt-0.5 truncate text-zinc-200">
                    {SIGNAL_LABELS[strategy.rules.signalType]}
                  </div>
                </div>

                <div className="bg-[#0d0d10] px-2.5 py-1.5">
                  <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                    Lookback
                  </div>
                  <div className="mt-0.5 text-zinc-200">
                    {strategy.rules.lookbackDays}D
                    {strategy.rules.smaFilterDays && strategy.rules.useTrendFilter
                      ? ` / SMA ${strategy.rules.smaFilterDays}`
                      : strategy.rules.targetVol
                        ? ` / ${(strategy.rules.targetVol * 100).toFixed(0)}% Vol`
                        : ''}
                  </div>
                </div>

                <div className="bg-[#0d0d10] px-2.5 py-1.5">
                  <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                    Allocation
                  </div>
                  <div className="mt-0.5 text-zinc-200">
                    Top {strategy.rules.topN} · {WEIGHTING_LABELS[strategy.rules.weighting]}
                  </div>
                </div>

                <div className="bg-[#0d0d10] px-2.5 py-1.5">
                  <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                    Cadence
                  </div>
                  <div className="mt-0.5 text-zinc-200">
                    {CADENCE_LABELS[strategy.rules.rebalanceFrequency]}
                  </div>
                </div>
              </div>

              {/* Column 4: Actions */}
              <div className="mt-3 flex items-center justify-end gap-2 lg:col-span-2 lg:mt-0">
                {strategy.source === 'pdf-custom' && onDeleteCustomStrategy && (
                  <button
                    type="button"
                    onClick={() => onDeleteCustomStrategy(strategy.id)}
                    aria-label={`Delete custom strategy ${strategy.name}`}
                    className="border border-zinc-800 bg-[#0d0d10] px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400 hover:border-red-500/60 hover:text-red-400"
                  >
                    Delete
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onLoadAndBacktest(strategy)}
                  className={`border px-3 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider transition-colors ${
                    isActive
                      ? 'border-zinc-100 bg-zinc-100 text-zinc-950 hover:bg-white'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-zinc-200 hover:bg-zinc-100 hover:text-zinc-950'
                  }`}
                >
                  Load &amp; Backtest
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
