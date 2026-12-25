import type { StrategyDefinition } from '../types/strategy';

export const SSRN_STRATEGIES: StrategyDefinition[] = [
  {
    id: 'faber-tactical-trend',
    name: 'Faber Tactical Trend Timing (10-Month SMA)',
    shortName: 'Tactical Trend (SMA 210)',
    source: 'ssrn',
    ssrnId: '962461',
    ssrnUrl: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=962461',
    authors: ['Mebane T. Faber'],
    year: 2007,
    paperTitle: 'A Quantitative Approach to Tactical Asset Allocation',
    thesisSummary:
      'A simple long-term trend-following rule comparing price against its 10-month (~210 trading day) simple moving average captures major upside equity trends while sidestepping prolonged bear markets and deep left-tail drawdowns by rotating defensively to cash.',
    mermaidDiagram: `flowchart TD
  A["Monthly Close & Universe"] --> B["Compute 210-Day SMA per Asset"]
  B --> C{"Price > SMA(210)?"}
  C -->|"Yes"| D["Allocate +1/N Equal Weight"]
  C -->|"No (Long-Only)"| E["Move Slot to Cash (0% Return)"]
  C -->|"No (Long/Short)"| F["Allocate -1/N Short Weight"]`,
    rules: {
      signalType: 'sma_trend',
      lookbackDays: 210,
      smaFilterDays: 210,
      useTrendFilter: true,
      entryThreshold: 0.0,
      topN: 3,
      rebalanceFrequency: 'monthly',
      weighting: 'equal',
    },
  },
  {
    id: 'faber-relative-strength',
    name: 'Faber Relative Strength Sector Rotation',
    shortName: 'Relative Strength',
    source: 'ssrn',
    ssrnId: '1585517',
    ssrnUrl: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=1585517',
    authors: ['Mebane T. Faber'],
    year: 2010,
    paperTitle: 'Relative Strength Strategies for Investing',
    thesisSummary:
      'Cross-sectional relative strength persists across US equity sectors and stocks over intermediate 3-to-12 month horizons. Ranking assets by composite trailing return and gating entries with a 210-day SMA trend filter harvests momentum premia while avoiding cyclical crashes.',
    mermaidDiagram: `flowchart TD
  A["Universe & Monthly Close"] --> B["Average 63/126/252-Day Returns"]
  B --> C["Rank Top K Leaders"]
  C --> D{"Price > SMA(210) Gate?"}
  D -->|"Yes"| E["Hold Top K Selected Weights"]
  D -->|"No (Long-Only)"| F["Hold Slot in Cash"]
  C -->|"Long/Short Mode"| G["Long Top K_eff (+0.5) / Short Bottom K_eff (-0.5)"]`,
    rules: {
      signalType: 'relative_strength',
      lookbackDays: 126,
      secondaryLookbackDays: [63, 126, 252],
      smaFilterDays: 210,
      useTrendFilter: true,
      entryThreshold: 0.0,
      topN: 3,
      rebalanceFrequency: 'monthly',
      weighting: 'equal',
    },
  },
  {
    id: 'antonacci-dual-momentum',
    name: 'Antonacci Dual Momentum (Relative + Absolute)',
    shortName: 'Dual Momentum',
    source: 'ssrn',
    ssrnId: '2042750',
    ssrnUrl: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2042750',
    authors: ['Gary Antonacci'],
    year: 2012,
    paperTitle: 'Risk Premia Harvesting Through Dual Momentum',
    thesisSummary:
      'Combining cross-sectional Relative Momentum (selecting the strongest trailing 12-month performers) with time-series Absolute Momentum (requiring trailing 252-day return above 0%) harvests equity risk premia while shifting defensively to cash during sustained downtrends.',
    mermaidDiagram: `flowchart TD
  A["Universe & Monthly Close"] --> B["Compute 252-Day Trailing Return"]
  B --> C["Rank Assets by 12M Return"]
  C --> D{"Absolute Momentum R(252) > 0%?"}
  D -->|"Yes (Top K)"| E["Allocate Long Weight"]
  D -->|"No (Long-Only)"| F["Shift Slot to Defensive Cash"]
  D -->|"No (Long/Short Bottom K_eff)"| G["Short Laggards (-0.5 Leg)"]`,
    rules: {
      signalType: 'dual_momentum',
      lookbackDays: 252,
      entryThreshold: 0.0,
      topN: 3,
      rebalanceFrequency: 'monthly',
      weighting: 'equal',
    },
  },
  {
    id: 'moskowitz-tsmom',
    name: 'Moskowitz-Ooi-Pedersen Time Series Momentum (TSMOM)',
    shortName: 'TSMOM (Vol-Scaled)',
    source: 'ssrn',
    ssrnId: '2089463',
    ssrnUrl: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2089463',
    authors: ['Tobias J. Moskowitz', 'Yao Hua Ooi', 'Lasse Heje Pedersen'],
    year: 2012,
    paperTitle: 'Time Series Momentum',
    thesisSummary:
      'An asset’s own past 12-month return predicts positive continuation over the subsequent month. Scaling position sizes inversely by lagged 60-day realized volatility toward a 15% annualized risk target equalizes risk contribution across volatile and stable assets.',
    mermaidDiagram: `flowchart TD
  A["Universe & Monthly Close"] --> B["252-Day Return Sign & 60-Day Lagged Vol"]
  B --> C["Scale Weight by min(1, 0.15 / max(vol, 0.05)) / N"]
  C --> D{"Return Sign > 0?"}
  D -->|"Yes"| E["Hold Vol-Scaled Long Position"]
  D -->|"No (Long-Only)"| F["Zero Weight to Cash"]
  D -->|"No (Long/Short)"| G["Hold Vol-Scaled Short Position"]`,
    rules: {
      signalType: 'tsmom_vol_scaled',
      lookbackDays: 252,
      volLookbackDays: 60,
      targetVol: 0.15,
      entryThreshold: 0.0,
      topN: 5,
      rebalanceFrequency: 'monthly',
      weighting: 'inverse_vol',
    },
  },
  {
    id: 'blitz-low-volatility',
    name: 'Blitz-van Vliet Low-Volatility Effect',
    shortName: 'Low Volatility',
    source: 'ssrn',
    ssrnId: '980865',
    ssrnUrl: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=980865',
    authors: ['David C. Blitz', 'Pim van Vliet'],
    year: 2007,
    paperTitle: 'The Volatility Effect: Lower Risk Without Lower Return',
    thesisSummary:
      'Empirical equity returns contradict CAPM: portfolios of the lowest-volatility stocks and sectors deliver superior Sharpe ratios and comparable or higher compounded returns than high-volatility peers due to leverage constraints and lottery-stock overpricing.',
    mermaidDiagram: `flowchart TD
  A["Universe & Monthly Close"] --> B["Compute 252-Day Annualized Volatility"]
  B --> C["Sort Ascending (Lowest Vol Ranked #1)"]
  C --> D["Select Top K Lowest-Vol Assets"]
  D --> E["Long-Only: Hold Low-Vol Bucket"]
  C -->|"Long/Short Mode"| F["Long Lowest K_eff (+0.5) / Short Highest K_eff (-0.5)"]`,
    rules: {
      signalType: 'low_volatility',
      lookbackDays: 252,
      volLookbackDays: 252,
      entryThreshold: 0.30,
      topN: 3,
      rebalanceFrequency: 'monthly',
      weighting: 'equal',
    },
  },
];

export const DEFAULT_STRATEGY_ID = SSRN_STRATEGIES[0].id;

export function getStrategyById(id: string): StrategyDefinition | undefined {
  return SSRN_STRATEGIES.find((strategy) => strategy.id === id);
}
