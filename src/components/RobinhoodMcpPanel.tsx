import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  ROBINHOOD_MCP_TOOL_SCHEMAS,
  RobinhoodMcpAdapter,
} from '../engine/robinhoodMcpAdapter';
import { DefaultSignalEngine } from '../engine/signalEngine';
import type { BacktestConfig, RobinhoodDryRunPayload, SignalOutput, UniverseDataset } from '../types/strategy';

export interface RobinhoodMcpPanelProps {
  dataset: UniverseDataset;
  config: BacktestConfig;
}

function downloadJson(filename: string, jsonText: string) {
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function RobinhoodMcpPanel({ dataset, config }: RobinhoodMcpPanelProps) {
  const [copied, setCopied] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});

  const { payload, signalOutput, error } = useMemo<{
    payload: RobinhoodDryRunPayload | null;
    signalOutput: SignalOutput | null;
    error: string | null;
  }>(() => {
    try {
      const engine = new DefaultSignalEngine();
      const adapter = new RobinhoodMcpAdapter();
      const signals = engine.generateSignals(dataset, config);
      const dryRunPayload = adapter.execute(dataset, signals, config);
      return { payload: dryRunPayload, signalOutput: signals, error: null };
    } catch (err) {
      return {
        payload: null,
        signalOutput: null,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to derive Robinhood MCP dry-run payload.',
      };
    }
  }, [dataset, config]);

  const jsonPreview = useMemo(() => {
    return payload ? JSON.stringify(payload, null, 2) : '';
  }, [payload]);

  const handleCopyJson = async () => {
    if (!jsonPreview) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(jsonPreview);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownloadJson = () => {
    if (!jsonPreview || !payload) return;
    downloadJson(`${payload.strategyId}-robinhood-dry-run.json`, jsonPreview);
  };

  const toggleTool = (toolName: string) => {
    setExpandedTools((prev) => ({ ...prev, [toolName]: !prev[toolName] }));
  };

  const formatUsd = (v: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 2,
    }).format(v);

  return (
    <section className="space-y-6" data-testid="robinhood-mcp-panel">
      {/* Safety Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <h2 className="text-sm font-semibold text-amber-200">
              Robinhood MCP Execution Adapter — DRY RUN ONLY
            </h2>
            <p className="mt-0.5 text-xs text-amber-200/80">
              No live brokerage credentials or network calls are executed. Target weights from the latest SignalSnapshot are translated into fractional-share dry-run orders and documented MCP tool invocations.
            </p>
          </div>
        </div>
        <span className="rounded-full border border-amber-400/50 bg-amber-500/20 px-3 py-1 font-mono text-xs font-semibold text-amber-200">
          MODE: DRY_RUN
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {payload && signalOutput && (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">Active Strategy</div>
              <div className="mt-1 text-sm font-semibold text-slate-100">
                {payload.strategyName}
              </div>
              <div className="mt-1 font-mono text-xs text-emerald-300">
                {config.mode} · {config.positioning}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">Signal As-Of Date</div>
              <div
                data-testid="mcp-as-of-date"
                className="mt-1 font-mono text-lg font-bold text-slate-100"
              >
                {payload.asOfDate}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-400">
                {payload.orders.length} active target order(s)
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">Portfolio Capital</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-100 tabular-nums">
                {formatUsd(payload.portfolioCapitalUsd)}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-400">
                Rebalance: {config.rebalanceFrequency}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">Cash Reserve</div>
              <div className="mt-1 font-mono text-lg font-bold text-sky-300 tabular-nums">
                {formatUsd(payload.cashReserveUsd)}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-400">
                Cash Weight: {(payload.cashWeight * 100).toFixed(2)}%
              </div>
            </div>
          </div>

          {/* Target Weights & Signal Rationale */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Latest Signal Snapshot Weights ({payload.asOfDate})
              </h3>
              <span className="font-mono text-xs text-slate-400">
                {signalOutput.evaluatedTickers.length} evaluated tickers
              </span>
            </div>
            <p className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 font-mono text-xs text-slate-300">
              {signalOutput.latestSnapshot.rationale}
            </p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(signalOutput.latestSnapshot.weights).map(([sym, wt]) => (
                <span
                  key={sym}
                  className={`rounded-md border px-2.5 py-1 font-mono text-xs ${
                    wt >= 0
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  }`}
                >
                  {sym}: {(wt * 100).toFixed(2)}%
                </span>
              ))}
              <span className="rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-mono text-xs text-sky-300">
                CASH: {(payload.cashWeight * 100).toFixed(2)}%
              </span>
            </div>
          </div>

          {/* Dry-Run Orders Table */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Fractional-Share Dry-Run Orders
                </h3>
                <p className="text-xs text-slate-400">
                  6-decimal fractional share estimates sized against latest available reference close
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-sky-400" />
                  )}
                  <span>{copied ? 'Copied JSON' : 'Copy Order JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Dry-Run JSON</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table
                data-testid="dry-run-orders-table"
                className="w-full border-collapse text-left font-mono text-xs tabular-nums"
              >
                <thead className="bg-slate-950 text-slate-400">
                  <tr className="border-b border-slate-800">
                    <th className="px-3 py-2">symbol</th>
                    <th className="px-3 py-2">side</th>
                    <th className="px-3 py-2">positionEffect</th>
                    <th className="px-3 py-2 text-right">targetWeight</th>
                    <th className="px-3 py-2 text-right">notionalUsd</th>
                    <th className="px-3 py-2 text-right">estimatedShares</th>
                    <th className="px-3 py-2 text-right">referencePrice</th>
                    <th className="px-3 py-2 text-center">dryRunOnly</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {payload.orders.map((order) => (
                    <tr key={order.symbol} className="hover:bg-slate-800/40">
                      <td className="px-3 py-2 font-semibold text-slate-100">
                        {order.symbol}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            order.side === 'buy'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {order.side}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-300">{order.positionEffect}</td>
                      <td className="px-3 py-2 text-right text-slate-200">
                        {(order.targetWeight * 100).toFixed(2)}%
                      </td>
                      <td className="px-3 py-2 text-right text-slate-100">
                        {formatUsd(order.notionalUsd)}
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-300">
                        {order.estimatedShares.toFixed(6)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        ${order.referencePrice.toFixed(4)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                          {String(order.dryRunOnly)}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {payload.orders.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-3 py-6 text-center text-slate-400">
                        100% Defensive Cash — no orders emitted for {payload.asOfDate}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Documented MCP Tool Schemas */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Documented Robinhood MCP Tool Schemas ({ROBINHOOD_MCP_TOOL_SCHEMAS.length})
              </h3>
            </div>

            <div className="space-y-2">
              {ROBINHOOD_MCP_TOOL_SCHEMAS.map((schema) => {
                const isExpanded = Boolean(expandedTools[schema.toolName]);
                return (
                  <div
                    key={schema.toolName}
                    className="rounded-lg border border-slate-800 bg-slate-950/70"
                  >
                    <button
                      type="button"
                      onClick={() => toggleTool(schema.toolName)}
                      aria-expanded={isExpanded}
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left"
                    >
                      <div>
                        <span className="font-mono text-xs font-semibold text-sky-300">
                          {schema.toolName}
                        </span>
                        <p className="mt-0.5 text-xs text-slate-400">{schema.description}</p>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="grid grid-cols-1 gap-3 border-t border-slate-800 p-4 md:grid-cols-2">
                        <div>
                          <div className="mb-1 font-mono text-[11px] text-slate-400">
                            inputSchema
                          </div>
                          <pre className="overflow-x-auto rounded bg-slate-900 p-2.5 font-mono text-[11px] text-slate-200">
                            {JSON.stringify(schema.inputSchema, null, 2)}
                          </pre>
                        </div>
                        <div>
                          <div className="mb-1 font-mono text-[11px] text-slate-400">
                            outputSchema
                          </div>
                          <pre className="overflow-x-auto rounded bg-slate-900 p-2.5 font-mono text-[11px] text-slate-200">
                            {JSON.stringify(schema.outputSchema, null, 2)}
                          </pre>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Raw Dry-Run Payload Preview */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-2">
            <h3 className="text-sm font-semibold text-slate-100">
              RobinhoodDryRunPayload JSON Preview
            </h3>
            <pre
              data-testid="dry-run-json-preview"
              className="max-h-72 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-emerald-300"
            >
              {jsonPreview}
            </pre>
          </div>
        </>
      )}
    </section>
  );
}
