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
  code: string;
}

const NAV_TABS: NavTabItem[] = [
  { id: 'explore', label: 'Explore SSRN', code: '01' },
  { id: 'pdf', label: 'PDF Decipherer', code: '02' },
  { id: 'backtest', label: 'Backtest & Analytics', code: '03' },
  { id: 'compare', label: 'Multi-Strategy Compare', code: '04' },
  { id: 'robinhood', label: 'Robinhood MCP Dry-Run', code: '05' },
  { id: 'data', label: 'Market Data', code: '06' },
];

export default function LayoutHeader({
  activeTab,
  onSelectTab,
  tickerCount,
  isCustomDataset,
  datasetSourceLabel,
}: LayoutHeaderProps) {
  const datasetBadgeText = isCustomDataset
    ? `${tickerCount} tickers · ${datasetSourceLabel || 'Custom'}`
    : `${tickerCount} tickers · 10Y Daily`;

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800 bg-[#0b0b0d]">
      <div className="flex min-h-10 w-full flex-wrap items-stretch justify-between">
        <div className="flex items-stretch">
          <div className="flex items-center gap-2.5 border-r border-zinc-800 px-3.5 py-2">
            <span className="font-mono text-xs font-semibold tracking-[0.14em] uppercase text-zinc-100">
              Strategy Finder
            </span>
            <span className="font-mono text-[10px] tracking-widest uppercase text-zinc-500">
              SSRN / GICS
            </span>
          </div>

          <nav
            aria-label="Primary Navigation"
            role="tablist"
            className="flex items-stretch overflow-x-auto"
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
                  className={`inline-flex shrink-0 items-center gap-1.5 border-r border-zinc-800/80 border-b-2 px-3.5 py-2 font-mono text-[11px] tracking-wider uppercase transition-colors ${
                    isActive
                      ? 'border-b-zinc-100 bg-zinc-900 text-zinc-100 font-medium'
                      : 'border-b-transparent text-zinc-500 hover:bg-zinc-900/40 hover:text-zinc-300'
                  }`}
                >
                  <span className="text-[10px] text-zinc-600">{tab.code}</span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center border-l border-zinc-800 px-3.5 py-1.5">
          <span
            data-testid="dataset-badge"
            className="inline-flex items-center gap-2 font-mono text-[11px] tracking-wider uppercase text-zinc-400"
          >
            <span
              className={`inline-block h-1.5 w-1.5 ${
                isCustomDataset ? 'bg-zinc-100' : 'bg-zinc-500'
              }`}
            />
            <span>{datasetBadgeText}</span>
          </span>
        </div>
      </div>
    </header>
  );
}
