export type SectorCode =
  | 'XLK'
  | 'XLF'
  | 'XLE'
  | 'XLV'
  | 'XLI'
  | 'XLP'
  | 'XLY'
  | 'XLU'
  | 'XLB'
  | 'XLRE'
  | 'XLC';

export interface SectorMetadata {
  code: SectorCode;
  name: string;
  gicsName: string;
  constituents: string[];
}

export interface BarData {
  date: string; // ISO YYYY-MM-DD
  close: number; // Adjusted close > 0
  volume?: number;
}

export interface UniverseDataset {
  source: string;
  generatedAt: string;
  benchmarkTicker: 'SPY' | string;
  sectors: SectorMetadata[];
  series: Record<string, BarData[]>; // ticker -> chronologically sorted BarData[]
}

export type SignalType =
  | 'sma_trend'
  | 'relative_strength'
  | 'dual_momentum'
  | 'tsmom_vol_scaled'
  | 'low_volatility';

export type BacktestMode =
  | 'within-sector'
  | 'sector-etf-timing'
  | 'cross-sector-rotation';

export type PositioningMode = 'long-only' | 'long-short';
export type RebalanceFrequency = 'weekly' | 'monthly' | 'quarterly';
export type WeightingScheme = 'equal' | 'inverse_vol' | 'rank_weighted';

export interface StrategyRuleConfig {
  signalType: SignalType;
  lookbackDays: number; // Primary lookback in trading days (e.g., 210, 126, 252)
  secondaryLookbackDays?: number[]; // e.g., [63, 126, 252] for composite RS
  volLookbackDays?: number; // e.g., 60 for TSMOM or 252 for Low-Vol
  smaFilterDays?: number; // Optional trend gate (e.g., 210)
  useTrendFilter?: boolean;
  entryThreshold: number; // e.g., 0.0 for SMA/DualMom, 0.30 vol cap for Low-Vol timing
  exitThreshold?: number;
  topN: number; // Number of top assets to hold (e.g., 3 in cross-sector, 2 within-sector)
  targetVol?: number; // e.g., 0.15 annualized for TSMOM
  rebalanceFrequency: RebalanceFrequency;
  weighting: WeightingScheme;
}

export interface StrategyDefinition {
  id: string;
  name: string;
  shortName: string;
  source: 'ssrn' | 'pdf-custom';
  ssrnId?: string;
  ssrnUrl?: string;
  authors: string[];
  year?: number;
  paperTitle: string;
  thesisSummary: string;
  mermaidDiagram: string;
  rules: StrategyRuleConfig;
  citedSnippets?: CitedPdfSnippet[];
  createdAt?: string;
}

export interface CitedPdfSnippet {
  id: string;
  page: number;
  text: string;
  matchedCategory: 'thesis' | 'signal' | 'lookback' | 'rebalance' | 'risk' | 'universe';
  matchedKeywords: string[];
}

export interface DecipheredPdfResult {
  fileName: string;
  pageCount: number;
  extractedTitle: string;
  extractedAuthors: string[];
  thesisSummary: string;
  citedSnippets: CitedPdfSnippet[];
  suggestedRules: StrategyRuleConfig;
  confidenceNotes: string[];
  rawTextPreview: string;
}

export interface BacktestConfig {
  strategy: StrategyDefinition;
  mode: BacktestMode;
  sector?: SectorCode | 'CUSTOM'; // Required for within-sector and sector-etf-timing
  customTickers?: string[]; // Active tickers when sector === 'CUSTOM'
  positioning: PositioningMode; // Defaults to 'long-only'
  initialCapital: number; // e.g., 100000
  rebalanceFrequency: RebalanceFrequency;
  slippageBps: number; // One-way cost in basis points applied to |deltaWeight|, e.g., 10
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
}

export interface SignalSnapshot {
  date: string;
  weights: Record<string, number>; // ticker -> signed target weight; sum(|w|) <= 1.0
  cashWeight: number; // 1 - sum(longWeights) in long-only, or unallocated reserve
  scores: Record<string, number>; // raw signal score per evaluated ticker
  rationale: string;
}

export interface SignalOutput {
  strategyId: string;
  mode: BacktestMode;
  positioning: PositioningMode;
  evaluatedTickers: string[];
  rebalanceDates: string[];
  snapshots: SignalSnapshot[]; // aligned to rebalanceDates
  latestSnapshot: SignalSnapshot;
}

export interface SignalEngine {
  generateSignals(dataset: UniverseDataset, config: BacktestConfig): SignalOutput;
}

export interface EquityPoint {
  date: string;
  strategyEquity: number;
  sectorBenchmarkEquity: number;
  spyBenchmarkEquity: number;
  drawdownPct: number; // <= 0, e.g., -0.142 for -14.2%
  sectorDrawdownPct: number;
  spyDrawdownPct: number;
  grossExposure: number;
  netExposure: number;
}

export interface MonthlyReturnCell {
  year: number;
  month: number; // 1..12
  returnPct: number; // e.g., 0.0325 for +3.25%
}

export interface TradeRecord {
  date: string;
  ticker: string;
  side: 'BUY' | 'SELL' | 'SHORT' | 'COVER';
  prevWeight: number;
  targetWeight: number;
  deltaWeight: number;
  price: number;
  notionalDelta: number;
  slippageCost: number;
}

export interface BacktestMetrics {
  totalReturnPct: number;
  cagrPct: number;
  annualizedVolPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdownPct: number; // Negative fraction e.g., -0.185
  annualizedTurnoverPct: number;
  winRateMonthsPct: number;
  finalEquity: number;
}

export interface BacktestResult {
  config: BacktestConfig;
  effectiveStartDate: string;
  effectiveEndDate: string;
  tradingDays: number;
  signalOutput: SignalOutput;
  metrics: BacktestMetrics;
  sectorBenchmarkMetrics: BacktestMetrics;
  spyBenchmarkMetrics: BacktestMetrics;
  equityCurve: EquityPoint[];
  monthlyReturns: MonthlyReturnCell[];
  tradeLog: TradeRecord[];
}

export interface ExecutionAdapter<TOutput = BacktestResult> {
  readonly name: string;
  execute(
    dataset: UniverseDataset,
    signals: SignalOutput,
    config: BacktestConfig
  ): TOutput;
}

// --- Robinhood MCP Extensibility Contracts (R6) ---

export interface RobinhoodMcpToolSchema {
  toolName: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
}

export interface RobinhoodDryRunOrder {
  symbol: string;
  side: 'buy' | 'sell';
  positionEffect: 'long' | 'short_simulated';
  orderType: 'market';
  timeInForce: 'gfd';
  targetWeight: number;
  notionalUsd: number;
  estimatedShares: number; // Fractional precision (6 decimals)
  referencePrice: number;
  dryRunOnly: true;
}

export interface RobinhoodDryRunPayload {
  adapter: 'RobinhoodMcpAdapter';
  mode: 'DRY_RUN';
  generatedAt: string;
  strategyId: string;
  strategyName: string;
  asOfDate: string;
  portfolioCapitalUsd: number;
  cashReserveUsd: number;
  cashWeight: number;
  orders: RobinhoodDryRunOrder[];
  mcpToolCalls: Array<{
    toolName: string;
    arguments: Record<string, unknown>;
  }>;
}
