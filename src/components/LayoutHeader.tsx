import { Activity, Database, FileText, GitCompare, Compass, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';

export type AppTab =
  | 'explore'
  | 'pdf'
  | 'backtest'
  | 'compare'
  | 'robinhood'
  | 'data';

export interface LayoutHeaderProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  tickerCount: number;
  isCustomDataset: boolean;
  datasetSourceLabel?: string;
}

interface NavTabItem {
  id: AppTab;
  label: string;
  icon: ReactNode;
}

const NAV_TABS: NavTabItem[] = [
  { id: 'explore', label: 'Explore SSRN', icon: <Compass className="h-4 w-4" /> },
  { id: 'pdf', label: 'PDF Decipherer', icon: <FileText className="h-4 w-4" /> },
  { id: 'backtest', label: 'Backtest & Analytics', icon: <Activity className="h-4 w-4" /> },
  { id: 'compare', label: 'Multi-Strategy Compare', icon: <GitCompare className="h-4 w-4" /> },
  { id: 'robinhood', label: 'Robinhood MCP Dry-Run', icon: <ShieldCheck className="h-4 w-4" /> },
  { id: 'data', label: 'Market Data', icon: <Database className="h-4 w-4" /> },
];

export default function LayoutHeader({
  activeTab,
  onSelectTab,
  tickerCount,
  isCustomDataset,
  datasetSourceLabel,
}: LayoutHeaderProps) {
  const datasetBadgeText = isCustomDataset
    ? `${tickerCount} tickers · ${datasetSourceLabel || 'Custom Dataset'}`
    : `${tickerCount} tickers · Bundled 10Y`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-slate-100">
                  Strategy Finder
                </h1>
                <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  Quant Lab
                </span>
              </div>
              <p className="text-xs text-slate-400">
                SSRN Sector Research &amp; Deterministic Backtesting Workbench
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="dataset-badge"
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs ${
                isCustomDataset
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              <span>{datasetBadgeText}</span>
            </span>
          </div>
        </div>

        <nav
          aria-label="Primary Navigation"
          role="tablist"
          className="-mb-px flex gap-1 overflow-x-auto pb-px"
        >
          {NAV_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'border-emerald-400 text-emerald-300'
                    : 'border-transparent text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
