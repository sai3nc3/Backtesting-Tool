import { useMemo, useState } from 'react';
import {
  ROBINHOOD_MCP_TOOL_SCHEMAS,
  RobinhoodMcpAdapter,
} from '../engine/robinhoodMcpAdapter';
import { DefaultSignalEngine } from '../engine/signalEngine';
import type {
  BacktestConfig,
  RobinhoodDryRunPayload,
  SignalOutput,
  UniverseDataset,
} from '../types/strategy';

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
    <section className="w-full" data-testid="robinhood-mcp-panel">
      {/* Execution Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-[#0d0d10] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h2 className="font-mono text-xs font-semibold tracking-wider uppercase text-zinc-100">
            Robinhood MCP Execution Adapter
          </h2>
          <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
            Offline Fractional-Share Order Staging (No Live Brokerage Connection)
          </span>
        </div>
        <span className="border border-zinc-400 bg-zinc-100 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-950">
          MODE: DRY_RUN
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="border-b border-red-900/60 bg-red-950/20 px-4 py-2.5 font-mono text-xs text-red-300"
        >
          ERROR: {error}
        </div>
      )}

      {payload && signalOutput && (
        <>
          {/* 4-Cell Summary Strip */}
          <div className="grid grid-cols-2 gap-px border-b border-zinc-800 bg-zinc-800 lg:grid-cols-4">
            <div className="bg-[#09090b] px-4 py-3">
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Active Strategy
              </div>
              <div className="mt-1 truncate text-sm font-semibold text-zinc-100">
                {payload.strategyName}
              </div>
              <div className="mt-0.5 font-mono text-[11px] uppercase text-zinc-400">
                {config.mode} · {config.positioning}
              </div>
            </div>

            <div className="bg-[#09090b] px-4 py-3">
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Signal As-Of Date
              </div>
              <div
                data-testid="mcp-as-of-date"
                className="mt-1 font-mono text-lg font-semibold text-zinc-100"
              >
                {payload.asOfDate}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                {payload.orders.length} staged order(s)
              </div>
            </div>

            <div className="bg-[#09090b] px-4 py-3">
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Target Portfolio Equity
              </div>
              <div className="mt-1 font-mono text-lg font-semibold text-zinc-100 tabular-nums">
                {formatUsd(payload.portfolioCapitalUsd)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] uppercase text-zinc-400">
                Cadence: {config.rebalanceFrequency}
              </div>
            </div>

            <div className="bg-[#09090b] px-4 py-3">
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Unallocated Cash Reserve
              </div>
              <div className="mt-1 font-mono text-lg font-semibold text-zinc-100 tabular-nums">
                {formatUsd(payload.cashReserveUsd)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                Weight: {(payload.cashWeight * 100).toFixed(2)}%
              </div>
            </div>
          </div>

          {/* Latest Signal Allocation Strip */}
          <div className="border-b border-zinc-800 bg-[#0b0b0d] px-4 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                Target Portfolio Weights ({payload.asOfDate})
              </h3>
              <span className="font-mono text-[11px] text-zinc-500">
                {signalOutput.evaluatedTickers.length} universe constituents evaluated
              </span>
            </div>

            <p className="border-l-2 border-zinc-600 pl-3 font-mono text-xs text-zinc-400">
              {signalOutput.latestSnapshot.rationale}
            </p>

            <div className="flex flex-wrap gap-1.5 font-mono text-xs">
              {Object.entries(signalOutput.latestSnapshot.weights).map(([sym, wt]) => (
                <span
                  key={sym}
                  className="border border-zinc-800 bg-[#09090b] px-2.5 py-1 text-zinc-200"
                >
                  <strong>{sym}</strong>{' '}
                  <span className={wt >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                    {wt >= 0 ? '+' : ''}
                    {(wt * 100).toFixed(2)}%
                  </span>
                </span>
              ))}
              <span className="border border-zinc-800 bg-[#09090b] px-2.5 py-1 text-zinc-400">
                <strong>CASH</strong> {(payload.cashWeight * 100).toFixed(2)}%
              </span>
            </div>
          </div>

          {/* Staged Fractional-Share Order Blotter */}
          <div className="border-b border-zinc-800 bg-[#09090b] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                Staged Fractional-Share Orders
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="border border-zinc-700 bg-zinc-900 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-zinc-200 hover:border-zinc-300 hover:text-white"
                >
                  {copied ? 'Copied JSON' : 'Copy Order JSON'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="border border-zinc-100 bg-zinc-100 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-950 hover:bg-white"
                >
                  Download Dry-Run JSON
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-zinc-800">
              <table
                data-testid="dry-run-orders-table"
                className="w-full border-collapse text-left font-mono text-xs tabular-nums"
              >
                <thead className="bg-[#0d0d10] text-[10px] uppercase tracking-wider text-zinc-500">
                  <tr className="border-b border-zinc-800">
                    <th className="px-3 py-2 font-medium">Symbol</th>
                    <th className="px-3 py-2 font-medium">Side</th>
                    <th className="px-3 py-2 font-medium">Effect</th>
                    <th className="px-3 py-2 text-right font-medium">Target Wt</th>
                    <th className="px-3 py-2 text-right font-medium">Notional</th>
                    <th className="px-3 py-2 text-right font-medium">Est. Shares</th>
                    <th className="px-3 py-2 text-right font-medium">Ref Close</th>
                    <th className="px-3 py-2 text-center font-medium">Dry Run</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {payload.orders.map((order) => (
                    <tr key={order.symbol} className="hover:bg-[#111115]">
                      <td className="px-3 py-2 font-semibold text-zinc-100">
                        {order.symbol}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`font-semibold uppercase ${
                            order.side === 'buy' ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {order.side}
                        </span>
                      </td>
                      <td className="px-3 py-2 uppercase text-zinc-400">
                        {order.positionEffect}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-200">
                        {(order.targetWeight * 100).toFixed(2)}%
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-100">
                        {formatUsd(order.notionalUsd)}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-200">
                        {order.estimatedShares.toFixed(6)}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-300">
                        ${order.referencePrice.toFixed(4)}
                      </td>
                      <td className="px-3 py-2 text-center text-zinc-400">
                        {String(order.dryRunOnly)}
                      </td>
                    </tr>
                  ))}
                  {payload.orders.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-3 py-6 text-center text-zinc-500">
                        100% Cash Allocation — zero equity orders staged for {payload.asOfDate}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Two-Column Bottom Split: MCP Tool Schemas & Raw Payload */}
          <div className="grid grid-cols-1 border-b border-zinc-800 lg:grid-cols-12">
            <div className="border-b border-zinc-800 bg-[#09090b] p-4 space-y-2.5 lg:col-span-6 lg:border-r lg:border-b-0">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                MCP Server Tool Contracts ({ROBINHOOD_MCP_TOOL_SCHEMAS.length})
              </h3>

              <div className="divide-y divide-zinc-800 border border-zinc-800 bg-[#0d0d10]">
                {ROBINHOOD_MCP_TOOL_SCHEMAS.map((schema) => {
                  const isExpanded = Boolean(expandedTools[schema.toolName]);
                  return (
                    <div key={schema.toolName}>
                      <button
                        type="button"
                        onClick={() => toggleTool(schema.toolName)}
                        aria-expanded={isExpanded}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-zinc-900"
                      >
                        <div>
                          <span className="font-mono text-xs font-semibold text-zinc-100">
                            {schema.toolName}
                          </span>
                          <p className="mt-0.5 text-xs text-zinc-400">
                            {schema.description}
                          </p>
                        </div>
                        <span className="ml-3 font-mono text-xs text-zinc-500">
                          {isExpanded ? '−' : '+'}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="grid grid-cols-1 gap-3 border-t border-zinc-800 bg-[#09090b] p-3 md:grid-cols-2">
                          <div>
                            <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                              Input Schema
                            </div>
                            <pre className="overflow-x-auto border border-zinc-800 bg-[#0d0d10] p-2 font-mono text-[11px] text-zinc-300">
                              {JSON.stringify(schema.inputSchema, null, 2)}
                            </pre>
                          </div>
                          <div>
                            <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                              Output Schema
                            </div>
                            <pre className="overflow-x-auto border border-zinc-800 bg-[#0d0d10] p-2 font-mono text-[11px] text-zinc-300">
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

            <div className="bg-[#09090b] p-4 space-y-2.5 lg:col-span-6">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                Serialized Payload (RobinhoodDryRunPayload)
              </h3>
              <pre
                data-testid="dry-run-json-preview"
                className="max-h-80 overflow-auto border border-zinc-800 bg-[#0d0d10] p-3 font-mono text-[11px] text-zinc-200"
              >
                {jsonPreview}
              </pre>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
