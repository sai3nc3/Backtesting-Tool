import { useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react';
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
  tsmom_vol_scaled: 'TSMOM Vol-Scaled',
  low_volatility: 'Low Volatility',
};

function parseMermaidSteps(diagram: string): string[] {
  return diagram
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('flowchart') && !line.startsWith('graph'));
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
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            SSRN Quantitative Strategy Library
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Peer-reviewed tactical trend, relative strength, dual momentum, volatility-scaled TSMOM, and low-volatility strategies ready for deterministic sector backtesting.
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300">
            {ssrnCount} Verified SSRN
          </span>
          {customCount > 0 && (
            <span className="rounded-md border border-violet-500/40 bg-violet-500/10 px-2.5 py-1 text-violet-300">
              {customCount} Custom Saved
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {strategies.map((strategy) => {
          const isExpanded = Boolean(expandedDiagrams[strategy.id]);
          const isActive = strategy.id === activeStrategyId;
          const mermaidLines = parseMermaidSteps(strategy.mermaidDiagram);

          return (
            <article
              key={strategy.id}
              data-testid={`strategy-card-${strategy.id}`}
              className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${
                isActive
                  ? 'border-emerald-500/60 bg-slate-900/90 shadow-lg shadow-emerald-950/20'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
              }`}
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {strategy.source === 'ssrn' && strategy.ssrnId ? (
                      <a
                        href={
                          strategy.ssrnUrl ||
                          `https://papers.ssrn.com/sol3/papers.cfm?abstract_id=${strategy.ssrnId}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/10 px-2.5 py-0.5 font-mono text-xs text-sky-300 hover:bg-sky-500/20"
                      >
                        <BookOpen className="h-3 w-3" />
                        <span>SSRN #{strategy.ssrnId}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/40 bg-violet-500/10 px-2.5 py-0.5 font-mono text-xs text-violet-300">
                        <Sparkles className="h-3 w-3" />
                        <span>Custom PDF Rule</span>
                      </span>
                    )}

                    {strategy.year && (
                      <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-xs text-slate-400">
                        {strategy.year}
                      </span>
                    )}

                    {isActive && (
                      <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-xs text-emerald-300">
                        Active
                      </span>
                    )}
                  </div>

                  {strategy.source === 'pdf-custom' && onDeleteCustomStrategy && (
                    <button
                      type="button"
                      onClick={() => onDeleteCustomStrategy(strategy.id)}
                      aria-label={`Delete custom strategy ${strategy.name}`}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>

                <div>
                  <h3 className="text-base font-semibold text-slate-100">
                    {strategy.name}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    <span className="font-medium text-slate-300">{strategy.paperTitle}</span>
                    {' · '}
                    <span>{strategy.authors.join(', ')}</span>
                  </p>
                </div>

                <p className="text-sm leading-relaxed text-slate-300">
                  {strategy.thesisSummary}
                </p>

                <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                  <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                    signal: {SIGNAL_LABELS[strategy.rules.signalType]} ({strategy.rules.signalType})
                  </span>
                  <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300">
                    lookback: {strategy.rules.lookbackDays}d
                  </span>
                  <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300">
                    topN: {strategy.rules.topN}
                  </span>
                  <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300">
                    rebalance: {strategy.rules.rebalanceFrequency}
                  </span>
                  <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-400">
                    weight: {strategy.rules.weighting}
                  </span>
                  {strategy.rules.smaFilterDays && strategy.rules.useTrendFilter && (
                    <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-400">
                      SMA gate: {strategy.rules.smaFilterDays}d
                    </span>
                  )}
                  {strategy.rules.targetVol && (
                    <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-400">
                      targetVol: {(strategy.rules.targetVol * 100).toFixed(0)}%
                    </span>
                  )}
                </div>

                <div className="rounded-lg border border-slate-800 bg-slate-950/80">
                  <button
                    type="button"
                    onClick={() => toggleDiagram(strategy.id)}
                    aria-expanded={isExpanded}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-slate-300 hover:text-slate-100"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Rule Flowchart Preview (Mermaid)</span>
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    )}
                  </button>

                  {isExpanded && (
                    <div className="border-t border-slate-800 p-3 space-y-2">
                      <div className="space-y-1">
                        {mermaidLines.map((step, idx) => (
                          <div
                            key={`${strategy.id}-step-${idx}`}
                            className="rounded border border-slate-800/80 bg-slate-900/70 px-2.5 py-1 font-mono text-[11px] text-slate-300"
                          >
                            {step}
                          </div>
                        ))}
                      </div>
                      <details className="text-[11px] text-slate-400">
                        <summary className="cursor-pointer hover:text-slate-300">
                          Raw Mermaid Source
                        </summary>
                        <pre className="mt-1.5 overflow-x-auto rounded bg-slate-900 p-2 font-mono text-[11px] text-emerald-300">
                          {strategy.mermaidDiagram}
                        </pre>
                      </details>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-end border-t border-slate-800/80 pt-4">
                <button
                  type="button"
                  onClick={() => onLoadAndBacktest(strategy)}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Load &amp; Backtest</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
