import type {
  RebalanceFrequency,
  SignalType,
  StrategyDefinition,
  StrategyRuleConfig,
  WeightingScheme,
} from '../types/strategy';
import { buildMermaidDiagram } from './pdfThesisDecipherer';

export const CUSTOM_STRATEGIES_STORAGE_KEY = 'strategy_finder_custom_strategies_v1';

const VALID_SIGNAL_TYPES = new Set<SignalType>([
  'sma_trend',
  'relative_strength',
  'dual_momentum',
  'tsmom_vol_scaled',
  'low_volatility',
]);

const VALID_REBALANCE_FREQUENCIES = new Set<RebalanceFrequency>([
  'weekly',
  'monthly',
  'quarterly',
]);

const VALID_WEIGHTING_SCHEMES = new Set<WeightingScheme>([
  'equal',
  'inverse_vol',
  'rank_weighted',
]);

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function validateStrategyRules(rawRules: unknown): StrategyRuleConfig {
  if (!rawRules || typeof rawRules !== 'object' || Array.isArray(rawRules)) {
    throw new Error('Invalid strategy JSON: missing or invalid "rules" object.');
  }

  const r = rawRules as Record<string, unknown>;

  if (typeof r.signalType !== 'string' || !VALID_SIGNAL_TYPES.has(r.signalType as SignalType)) {
    throw new Error(
      `Invalid strategy rules: "signalType" must be one of ${Array.from(VALID_SIGNAL_TYPES).join(', ')}.`
    );
  }

  if (typeof r.lookbackDays !== 'number' || !Number.isFinite(r.lookbackDays) || r.lookbackDays < 1) {
    throw new Error('Invalid strategy rules: "lookbackDays" must be a positive finite number.');
  }

  if (typeof r.entryThreshold !== 'number' || !Number.isFinite(r.entryThreshold)) {
    throw new Error('Invalid strategy rules: "entryThreshold" must be a finite number.');
  }

  if (typeof r.topN !== 'number' || !Number.isInteger(r.topN) || r.topN < 1) {
    throw new Error('Invalid strategy rules: "topN" must be a positive integer.');
  }

  if (
    typeof r.rebalanceFrequency !== 'string' ||
    !VALID_REBALANCE_FREQUENCIES.has(r.rebalanceFrequency as RebalanceFrequency)
  ) {
    throw new Error(
      `Invalid strategy rules: "rebalanceFrequency" must be weekly, monthly, or quarterly.`
    );
  }

  if (
    typeof r.weighting !== 'string' ||
    !VALID_WEIGHTING_SCHEMES.has(r.weighting as WeightingScheme)
  ) {
    throw new Error(
      `Invalid strategy rules: "weighting" must be equal, inverse_vol, or rank_weighted.`
    );
  }

  if (r.secondaryLookbackDays !== undefined) {
    if (
      !Array.isArray(r.secondaryLookbackDays) ||
      r.secondaryLookbackDays.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n < 1)
    ) {
      throw new Error(
        'Invalid strategy rules: "secondaryLookbackDays" must be an array of positive numbers.'
      );
    }
  }

  if (
    r.volLookbackDays !== undefined &&
    (typeof r.volLookbackDays !== 'number' || !Number.isFinite(r.volLookbackDays) || r.volLookbackDays < 2)
  ) {
    throw new Error('Invalid strategy rules: "volLookbackDays" must be a finite number >= 2.');
  }

  if (
    r.smaFilterDays !== undefined &&
    (typeof r.smaFilterDays !== 'number' || !Number.isFinite(r.smaFilterDays) || r.smaFilterDays < 1)
  ) {
    throw new Error('Invalid strategy rules: "smaFilterDays" must be a positive finite number.');
  }

  if (r.useTrendFilter !== undefined && typeof r.useTrendFilter !== 'boolean') {
    throw new Error('Invalid strategy rules: "useTrendFilter" must be a boolean.');
  }

  if (
    r.exitThreshold !== undefined &&
    (typeof r.exitThreshold !== 'number' || !Number.isFinite(r.exitThreshold))
  ) {
    throw new Error('Invalid strategy rules: "exitThreshold" must be a finite number.');
  }

  if (
    r.targetVol !== undefined &&
    (typeof r.targetVol !== 'number' || !Number.isFinite(r.targetVol) || r.targetVol <= 0)
  ) {
    throw new Error('Invalid strategy rules: "targetVol" must be a positive finite number.');
  }

  return {
    signalType: r.signalType as SignalType,
    lookbackDays: Math.round(r.lookbackDays),
    ...(r.secondaryLookbackDays ? { secondaryLookbackDays: r.secondaryLookbackDays as number[] } : {}),
    ...(r.volLookbackDays !== undefined ? { volLookbackDays: Math.round(r.volLookbackDays) } : {}),
    ...(r.smaFilterDays !== undefined ? { smaFilterDays: Math.round(r.smaFilterDays) } : {}),
    ...(r.useTrendFilter !== undefined ? { useTrendFilter: r.useTrendFilter } : {}),
    entryThreshold: r.entryThreshold,
    ...(r.exitThreshold !== undefined ? { exitThreshold: r.exitThreshold } : {}),
    topN: r.topN,
    ...(r.targetVol !== undefined ? { targetVol: r.targetVol } : {}),
    rebalanceFrequency: r.rebalanceFrequency as RebalanceFrequency,
    weighting: r.weighting as WeightingScheme,
  };
}

function isValidStoredStrategy(item: unknown): item is StrategyDefinition {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return false;
  }
  const obj = item as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim() || typeof obj.name !== 'string' || !obj.name.trim()) {
    return false;
  }
  try {
    validateStrategyRules(obj.rules);
    return true;
  } catch {
    return false;
  }
}

function persistStrategies(strategies: StrategyDefinition[]): void {
  const storage = getStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(CUSTOM_STRATEGIES_STORAGE_KEY, JSON.stringify(strategies));
  } catch {
    // Gracefully handle QuotaExceededError or restricted storage environments
  }
}

export function loadCustomStrategies(): StrategyDefinition[] {
  const storage = getStorage();
  if (!storage) {
    return [];
  }

  try {
    const raw = storage.getItem(CUSTOM_STRATEGIES_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isValidStoredStrategy);
  } catch {
    return [];
  }
}

export function saveCustomStrategy(strategy: StrategyDefinition): StrategyDefinition[] {
  const existing = loadCustomStrategies();
  const idx = existing.findIndex((item) => item.id === strategy.id);
  const updated =
    idx >= 0
      ? existing.map((item, i) => (i === idx ? strategy : item))
      : [strategy, ...existing];

  persistStrategies(updated);
  return updated;
}

export function deleteCustomStrategy(id: string): StrategyDefinition[] {
  const existing = loadCustomStrategies();
  const updated = existing.filter((item) => item.id !== id);
  persistStrategies(updated);
  return updated;
}

export function exportStrategyJson(strategy: StrategyDefinition): string {
  return JSON.stringify(strategy, null, 2);
}

export function importStrategyJson(jsonText: string): StrategyDefinition {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    throw new Error('Strategy JSON input is empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(
      `Invalid strategy JSON syntax: ${err instanceof Error ? err.message : 'parse error'}.`
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid strategy JSON: expected a JSON object.');
  }

  const obj = parsed as Record<string, unknown>;
  const rules = validateStrategyRules(obj.rules);

  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim()
      : typeof obj.paperTitle === 'string' && obj.paperTitle.trim()
        ? obj.paperTitle.trim()
        : 'Imported Custom Strategy';

  const shortName =
    typeof obj.shortName === 'string' && obj.shortName.trim()
      ? obj.shortName.trim()
      : name.length > 34
        ? `${name.slice(0, 31).trim()}...`
        : name;

  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim()
      : `imported-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'strategy'}-${Date.now().toString(36)}`;

  const authors =
    Array.isArray(obj.authors) && obj.authors.every((a) => typeof a === 'string') && obj.authors.length > 0
      ? (obj.authors as string[])
      : ['Imported Author'];

  const paperTitle =
    typeof obj.paperTitle === 'string' && obj.paperTitle.trim() ? obj.paperTitle.trim() : name;

  const thesisSummary =
    typeof obj.thesisSummary === 'string' && obj.thesisSummary.trim()
      ? obj.thesisSummary.trim()
      : `Imported quantitative strategy using ${rules.signalType} (${rules.lookbackDays}-day lookback, ${rules.rebalanceFrequency} rebalance).`;

  const mermaidDiagram =
    typeof obj.mermaidDiagram === 'string' && obj.mermaidDiagram.trim()
      ? obj.mermaidDiagram
      : buildMermaidDiagram(rules, name);

  return {
    id,
    name,
    shortName,
    source: obj.source === 'ssrn' ? 'ssrn' : 'pdf-custom',
    ...(typeof obj.ssrnId === 'string' ? { ssrnId: obj.ssrnId } : {}),
    ...(typeof obj.ssrnUrl === 'string' ? { ssrnUrl: obj.ssrnUrl } : {}),
    authors,
    ...(typeof obj.year === 'number' ? { year: obj.year } : {}),
    paperTitle,
    thesisSummary,
    mermaidDiagram,
    rules,
    ...(Array.isArray(obj.citedSnippets) ? { citedSnippets: obj.citedSnippets } : {}),
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
  };
}
