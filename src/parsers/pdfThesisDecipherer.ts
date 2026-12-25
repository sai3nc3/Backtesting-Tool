import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  CitedPdfSnippet,
  DecipheredPdfResult,
  RebalanceFrequency,
  SignalType,
  StrategyDefinition,
  StrategyRuleConfig,
  WeightingScheme,
} from '../types/strategy';

export interface PdfPageText {
  page: number;
  text: string;
}

interface TextItemLike {
  str: string;
  transform?: number[];
  hasEOL?: boolean;
}

interface PdfPageLike {
  getTextContent: () => Promise<{ items: unknown[] }>;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageLike>;
}

const EMPTY_PDF_ERROR =
  'No selectable text found in PDF (scanned/image-only PDFs are not supported offline).';

export function reconstructPageText(items: unknown[]): string {
  const lines: string[] = [];
  let currentLine = '';
  let lastY: number | null = null;
  let lastEndX: number | null = null;

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object' || !('str' in rawItem)) {
      continue;
    }
    const item = rawItem as TextItemLike;
    const text = typeof item.str === 'string' ? item.str : '';
    if (!text && !item.hasEOL) {
      continue;
    }

    const transform = Array.isArray(item.transform) ? item.transform : null;
    const x = transform && typeof transform[4] === 'number' ? transform[4] : null;
    const y = transform && typeof transform[5] === 'number' ? transform[5] : null;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 2.5) {
      if (currentLine.trim().length > 0) {
        lines.push(currentLine.trim());
      }
      currentLine = text;
      lastEndX = x !== null ? x + text.length * 4 : null;
    } else {
      if (currentLine.length > 0 && text.length > 0) {
        const needsSpace =
          !currentLine.endsWith(' ') &&
          !text.startsWith(' ') &&
          !/^[,.;:!?)]/.test(text) &&
          !currentLine.endsWith('(') &&
          (lastEndX === null || x === null || x - lastEndX > 1.5);
        currentLine += needsSpace ? ` ${text}` : text;
      } else {
        currentLine += text;
      }
      if (x !== null) {
        lastEndX = x + text.length * 4;
      }
    }

    if (y !== null) {
      lastY = y;
    }

    if (item.hasEOL) {
      if (currentLine.trim().length > 0) {
        lines.push(currentLine.trim());
      }
      currentLine = '';
      lastEndX = null;
    }
  }

  if (currentLine.trim().length > 0) {
    lines.push(currentLine.trim());
  }

  return lines.join('\n').replace(/[ \t]{2,}/g, ' ').trim();
}

export async function extractPagesFromPdfDocument(
  pdfDoc: PdfDocumentLike
): Promise<PdfPageText[]> {
  const pages: PdfPageText[] = [];
  for (let p = 1; p <= pdfDoc.numPages; p += 1) {
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();
    const text = reconstructPageText(content.items);
    pages.push({ page: p, text });
  }
  return pages;
}

export async function extractPdfFromArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<DecipheredPdfResult> {
  if (typeof window !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
  });
  const pdfDoc = await loadingTask.promise;
  try {
    const pages = await extractPagesFromPdfDocument(pdfDoc);
    return decipherStrategyText(pages, fileName);
  } finally {
    if (typeof pdfDoc.destroy === 'function') {
      await pdfDoc.destroy();
    }
  }
}

function cleanFileNameTitle(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const stem = base.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
  if (!stem) {
    return 'Custom Quantitative Strategy';
  }
  return stem.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

const TITLE_BOILERPLATE_RE =
  /^(electronic copy|ssrn|working paper|preliminary|draft|abstract|keywords?:|jel\b|page\s+\d+|http|www\.|\d{4}[-/]\d{1,2}|table of contents|contents$)/i;

const AUTHOR_AFFILIATION_RE =
  /\b(university|institute|school|college|department|faculty|management|capital|partners|llc|inc\.|corp\.|research|ssrn|email|@|\.edu|\.com|address|correspondence)\b/i;

const AUTHOR_NAME_RE =
  /^[A-Z][a-zA-Z'’-]+(?:\s+[A-Z]\.?)?(?:\s+(?:van|von|de|del|della|der|den|la|le|du|di))?(?:\s+[A-Z][a-zA-Z'’-]+){1,2}$/;

function looksLikeAuthorLine(line: string): boolean {
  const cleaned = line.replace(/[*†‡§\d]+/g, '').trim();
  if (!cleaned || cleaned.length > 110) {
    return false;
  }
  if (/^(authors?:|by\s+)/i.test(cleaned)) {
    return true;
  }
  if (AUTHOR_AFFILIATION_RE.test(cleaned)) {
    return false;
  }
  const parts = cleaned
    .split(/,|\band\b|&|;/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 6) {
    return false;
  }
  const nameMatches = parts.filter((part) => AUTHOR_NAME_RE.test(part));
  return nameMatches.length >= 1 && nameMatches.length === parts.length;
}

const BODY_SENTENCE_START_RE =
  /^(abstract|introduction|1\.\s|this paper|we find|we show|our results|results show|in this|the portfolio|portfolios are|positions target|applying a|cross-sectional relative)\b/i;

function extractTitleAndAuthors(
  firstPageText: string,
  fileName: string
): { title: string; authors: string[] } {
  const rawLines = firstPageText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  let title = '';
  let titleLineIdx = -1;

  const candidateLimit = Math.min(rawLines.length, 12);
  let bestScore = -Infinity;

  for (let i = 0; i < candidateLimit; i += 1) {
    const line = rawLines[i];
    if (TITLE_BOILERPLATE_RE.test(line)) {
      continue;
    }
    if (/^title:\s*/i.test(line)) {
      title = line.replace(/^title:\s*/i, '').trim();
      titleLineIdx = i;
      break;
    }
    if (AUTHOR_AFFILIATION_RE.test(line) && !/research|capital|strategy/i.test(line)) {
      continue;
    }
    if (looksLikeAuthorLine(line)) {
      continue;
    }
    if (line.length < 12 || line.length > 180) {
      continue;
    }

    const words = line.split(/\s+/);
    let score = Math.min(line.length, 90) * 0.5;
    if (!/[.!?]$/.test(line)) {
      score += 50;
    } else {
      score -= 80;
    }
    if (i === 0) {
      score += 50;
    } else if (i === 1) {
      score += 35;
    } else if (i <= 4) {
      score += 15;
    }
    if (words.length <= 14) {
      score += 20;
    }
    const capitalizedWords = words.filter((w) => /^[A-Z]/.test(w)).length;
    if (words.length > 0 && capitalizedWords / words.length >= 0.5) {
      score += 25;
    }
    if (BODY_SENTENCE_START_RE.test(line)) {
      score -= 120;
    }

    if (score > bestScore) {
      bestScore = score;
      title = line;
      titleLineIdx = i;
    }
  }

  // Handle wrapped 2-line titles
  if (titleLineIdx !== -1 && titleLineIdx + 1 < candidateLimit) {
    const nextLine = rawLines[titleLineIdx + 1];
    if (
      nextLine.length >= 8 &&
      nextLine.length <= 100 &&
      !TITLE_BOILERPLATE_RE.test(nextLine) &&
      !looksLikeAuthorLine(nextLine) &&
      !AUTHOR_AFFILIATION_RE.test(nextLine) &&
      !BODY_SENTENCE_START_RE.test(nextLine) &&
      !/^(authors?:|by\s+)/i.test(nextLine) &&
      !title.endsWith('.') &&
      !nextLine.endsWith('.') &&
      title.length + nextLine.length < 170
    ) {
      title = `${title} ${nextLine}`;
    }
  }

  if (!title) {
    title = cleanFileNameTitle(fileName);
  }

  const authors: string[] = [];
  const authorScanStart = titleLineIdx !== -1 ? titleLineIdx + 1 : 0;
  const authorScanEnd = Math.min(rawLines.length, Math.max(15, authorScanStart + 10));

  for (let i = authorScanStart; i < authorScanEnd; i += 1) {
    const line = rawLines[i];
    if (/^(abstract|introduction|1\.\s)/i.test(line)) {
      break;
    }
    if (TITLE_BOILERPLATE_RE.test(line)) {
      continue;
    }

    let candidateLine = line;
    const hasPrefix = /^(authors?:|by\s+)/i.test(candidateLine);
    if (hasPrefix) {
      candidateLine = candidateLine.replace(/^(authors?:|by\s+)/i, '').trim();
    } else if (!looksLikeAuthorLine(candidateLine)) {
      continue;
    }

    const cleaned = candidateLine
      .replace(/\([^)]*\)/g, '')
      .replace(/[*†‡§\d]+/g, '')
      .trim();

    const parts = cleaned
      .split(/,|\band\b|&|;/i)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3 && !AUTHOR_AFFILIATION_RE.test(p));

    for (const p of parts) {
      if (AUTHOR_NAME_RE.test(p) && !authors.includes(p)) {
        authors.push(p);
      }
    }

    if (authors.length > 0 && hasPrefix) {
      break;
    }
  }

  return {
    title,
    authors: authors.length > 0 ? authors : ['Unknown Author'],
  };
}

type SnippetCategory = CitedPdfSnippet['matchedCategory'];

interface LexiconRule {
  category: SnippetCategory;
  pattern: RegExp;
  label: string;
  weight: number;
}

const LEXICON_RULES: LexiconRule[] = [
  // Signal
  { category: 'signal', pattern: /\bsimple moving average\b/i, label: 'simple moving average', weight: 4 },
  { category: 'signal', pattern: /\bmoving average\b/i, label: 'moving average', weight: 3 },
  { category: 'signal', pattern: /\bsma\b/i, label: 'SMA', weight: 3 },
  { category: 'signal', pattern: /\btrend[- ]following\b/i, label: 'trend-following', weight: 3 },
  { category: 'signal', pattern: /\btrend filter\b/i, label: 'trend filter', weight: 3 },
  { category: 'signal', pattern: /\brelative strength\b/i, label: 'relative strength', weight: 4 },
  { category: 'signal', pattern: /\bcross[- ]sectional\b/i, label: 'cross-sectional', weight: 3 },
  { category: 'signal', pattern: /\bdual momentum\b/i, label: 'dual momentum', weight: 4 },
  { category: 'signal', pattern: /\babsolute momentum\b/i, label: 'absolute momentum', weight: 4 },
  { category: 'signal', pattern: /\btime[- ]series momentum\b/i, label: 'time series momentum', weight: 4 },
  { category: 'signal', pattern: /\btsmom\b/i, label: 'TSMOM', weight: 4 },
  { category: 'signal', pattern: /\blow[- ]volatility\b/i, label: 'low volatility', weight: 4 },
  { category: 'signal', pattern: /\bvolatility effect\b/i, label: 'volatility effect', weight: 4 },
  { category: 'signal', pattern: /\bidiosyncratic volatility\b/i, label: 'idiosyncratic volatility', weight: 3 },
  { category: 'signal', pattern: /\bmomentum\b/i, label: 'momentum', weight: 2 },

  // Lookback
  {
    category: 'lookback',
    pattern: /\b(\d+)\s*[-–]?\s*(trading\s+days?|days?|months?|weeks?|years?)\b/i,
    label: 'lookback window',
    weight: 3,
  },
  { category: 'lookback', pattern: /\blookback\b/i, label: 'lookback', weight: 2 },
  { category: 'lookback', pattern: /\btrailing\b/i, label: 'trailing', weight: 2 },
  { category: 'lookback', pattern: /\bformation period\b/i, label: 'formation period', weight: 2 },

  // Rebalance
  { category: 'rebalance', pattern: /\bmonth[- ]end\b/i, label: 'month-end', weight: 3 },
  { category: 'rebalance', pattern: /\bend of (?:each |the )?month\b/i, label: 'end of month', weight: 3 },
  { category: 'rebalance', pattern: /\bmonthly\b/i, label: 'monthly', weight: 3 },
  { category: 'rebalance', pattern: /\bweekly\b/i, label: 'weekly', weight: 3 },
  { category: 'rebalance', pattern: /\bquarterly\b/i, label: 'quarterly', weight: 3 },
  { category: 'rebalance', pattern: /\brebalanc(?:e|ed|ing)\b/i, label: 'rebalance', weight: 2 },

  // Risk / Execution
  { category: 'risk', pattern: /\bvolatility[- ]scal(?:e|ed|ing)\b/i, label: 'volatility scaling', weight: 3 },
  { category: 'risk', pattern: /\btarget volatility\b/i, label: 'target volatility', weight: 3 },
  { category: 'risk', pattern: /\binverse[- ]volatility\b/i, label: 'inverse volatility', weight: 3 },
  { category: 'risk', pattern: /\bt-?bills?\b|\btreasur(?:y|ies)\b|\bcash\b/i, label: 'cash/defensive', weight: 2 },
  { category: 'risk', pattern: /\bdefensive\b/i, label: 'defensive', weight: 2 },
  { category: 'risk', pattern: /\btop\s+\d+\b|\bquintile\b|\bdecile\b/i, label: 'top selection', weight: 2 },
  { category: 'risk', pattern: /\blong[- ]only\b|\blong\/short\b|\blong[- ]short\b/i, label: 'positioning', weight: 2 },
  { category: 'risk', pattern: /\bequal[- ]weight(?:ed)?\b/i, label: 'equal weight', weight: 2 },
  { category: 'risk', pattern: /\bdrawdowns?\b/i, label: 'drawdown', weight: 2 },

  // Universe
  { category: 'universe', pattern: /\bsectors?\b|\bgics\b/i, label: 'sector', weight: 2 },
  { category: 'universe', pattern: /\betfs?\b/i, label: 'ETF', weight: 2 },
  { category: 'universe', pattern: /\bequities\b|\bstocks\b|\basset classes\b/i, label: 'equities/assets', weight: 2 },

  // Thesis
  { category: 'thesis', pattern: /\bwe find\b|\bthis paper\b|\bour results\b|\bresults show\b|\bwe show\b/i, label: 'key finding', weight: 3 },
  { category: 'thesis', pattern: /\brisk[- ]adjusted\b|\bsharpe\b/i, label: 'risk-adjusted', weight: 3 },
  { category: 'thesis', pattern: /\boutperform\b|\balpha\b|\banomal(?:y|ies)\b|\bpremi(?:um|a)\b/i, label: 'return premium', weight: 3 },
  { category: 'thesis', pattern: /\bsidestep\b|\bharvest(?:ing)?\b|\bdeliver\b/i, label: 'thesis claim', weight: 2 },
];

interface ScoredSentence {
  page: number;
  order: number;
  text: string;
  totalScore: number;
  matchedCategory: SnippetCategory;
  categoryScores: Record<SnippetCategory, number>;
  matchedKeywords: string[];
}

function splitPageIntoSentences(rawText: string): string[] {
  const normalized = rawText
    .replace(/([a-z])-\r?\n([a-z])/gi, '$1$2')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return [];
  }

  const rawSentences = normalized.split(/(?<=[.!?])\s+(?=[A-Z0-9("'])/);
  return rawSentences
    .map((s) => s.trim())
    .filter((s) => s.length >= 18)
    .map((s) => (s.length > 400 ? `${s.slice(0, 397).trim()}...` : s));
}

function scoreSentences(pages: PdfPageText[]): ScoredSentence[] {
  const scored: ScoredSentence[] = [];
  let order = 0;

  for (const pageObj of pages) {
    const sentences = splitPageIntoSentences(pageObj.text);
    for (const sentence of sentences) {
      order += 1;
      const categoryScores: Record<SnippetCategory, number> = {
        thesis: 0,
        signal: 0,
        lookback: 0,
        rebalance: 0,
        risk: 0,
        universe: 0,
      };
      const matchedKeywords: string[] = [];

      for (const rule of LEXICON_RULES) {
        const match = rule.pattern.exec(sentence);
        if (match) {
          categoryScores[rule.category] += rule.weight;
          const kw = rule.category === 'lookback' && match[0] ? match[0].trim() : rule.label;
          if (!matchedKeywords.includes(kw)) {
            matchedKeywords.push(kw);
          }
        }
      }

      const totalScore = Object.values(categoryScores).reduce((sum, v) => sum + v, 0);
      if (totalScore > 0) {
        let bestCat: SnippetCategory = 'thesis';
        let bestCatScore = -1;
        (Object.keys(categoryScores) as SnippetCategory[]).forEach((cat) => {
          if (categoryScores[cat] > bestCatScore) {
            bestCatScore = categoryScores[cat];
            bestCat = cat;
          }
        });

        scored.push({
          page: pageObj.page,
          order,
          text: sentence,
          totalScore,
          matchedCategory: bestCat,
          categoryScores,
          matchedKeywords,
        });
      }
    }
  }

  return scored;
}

interface ExtractedLookback {
  days: number;
  unit: 'day' | 'week' | 'month' | 'year';
  rawCount: number;
  context: string;
}

function extractLookbacks(fullText: string): ExtractedLookback[] {
  const results: ExtractedLookback[] = [];
  const regex = /(\d+)\s*[-–]?\s*(trading\s+days?|days?|months?|weeks?|years?)\b/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(fullText)) !== null) {
    const rawCount = Number(match[1]);
    const unitText = match[2].toLowerCase();
    if (!Number.isFinite(rawCount) || rawCount <= 0) {
      continue;
    }

    let unit: ExtractedLookback['unit'] = 'day';
    let days = rawCount;
    if (unitText.startsWith('month')) {
      unit = 'month';
      days = rawCount * 21;
    } else if (unitText.startsWith('year')) {
      unit = 'year';
      days = rawCount * 252;
    } else if (unitText.startsWith('week')) {
      unit = 'week';
      days = rawCount * 5;
    }

    if (days >= 5 && days <= 1260) {
      const start = Math.max(0, match.index - 40);
      const end = Math.min(fullText.length, match.index + match[0].length + 40);
      results.push({
        days,
        unit,
        rawCount,
        context: fullText.slice(start, end).toLowerCase(),
      });
    }
  }

  return results;
}

function countPattern(text: string, pattern: RegExp): number {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

function inferRulesFromText(
  fullText: string
): { rules: StrategyRuleConfig; confidenceNotes: string[] } {
  const confidenceNotes: string[] = [];

  // 1. Signal family classification
  const scores: Record<SignalType, number> = {
    sma_trend:
      countPattern(fullText, /\bsimple moving average\b/gi) * 5 +
      countPattern(fullText, /\bmoving average\b/gi) * 4 +
      countPattern(fullText, /\bsma\b/gi) * 4 +
      countPattern(fullText, /\btrend[- ]following\b|\btrend filter\b/gi) * 3 +
      countPattern(fullText, /\btactical asset allocation\b/gi) * 4 +
      countPattern(fullText, /\bprice (?:is )?(?:above|below)\b/gi) * 2,
    relative_strength:
      countPattern(fullText, /\brelative strength\b/gi) * 6 +
      countPattern(fullText, /\bcross[- ]sectional momentum\b/gi) * 5 +
      countPattern(fullText, /\bsector rotation\b/gi) * 4 +
      countPattern(fullText, /\bcross[- ]sectional\b/gi) * 2 +
      countPattern(fullText, /\btop\s+(?:quintile|decile|quantile)\b/gi) * 2,
    dual_momentum:
      countPattern(fullText, /\bdual momentum\b/gi) * 7 +
      countPattern(fullText, /\babsolute momentum\b/gi) * 4 +
      countPattern(fullText, /\brelative momentum\b/gi) * 4,
    tsmom_vol_scaled:
      countPattern(fullText, /\btime[- ]series momentum\b/gi) * 6 +
      countPattern(fullText, /\btsmom\b/gi) * 6 +
      countPattern(fullText, /\bvolatility[- ]scal(?:e|ed|ing)\b/gi) * 4 +
      countPattern(fullText, /\bex[- ]ante volatility\b|\btarget volatility\b/gi) * 3,
    low_volatility:
      countPattern(fullText, /\bvolatility effect\b/gi) * 6 +
      countPattern(fullText, /\blow[- ]volatility\b/gi) * 5 +
      countPattern(fullText, /\blowest[- ]volatility\b|\bminimum[- ]volatility\b|\bminimum variance\b/gi) * 4 +
      countPattern(fullText, /\bidiosyncratic volatility\b/gi) * 3 +
      countPattern(fullText, /\bleverage aversion\b|\blottery\b/gi) * 2,
  };

  const priorityOrder: SignalType[] = [
    'dual_momentum',
    'tsmom_vol_scaled',
    'low_volatility',
    'relative_strength',
    'sma_trend',
  ];

  let signalType: SignalType = 'sma_trend';
  let topScore = 0;
  for (const candidate of priorityOrder) {
    if (scores[candidate] > topScore) {
      topScore = scores[candidate];
      signalType = candidate;
    }
  }

  if (topScore === 0) {
    confidenceNotes.push(
      'Signal type could not be strongly matched from PDF keywords; defaulted to sma_trend.'
    );
  } else {
    confidenceNotes.push(`Detected signal archetype "${signalType}" from strategy terminology.`);
  }

  // 2. Lookback periods
  const lookbacks = extractLookbacks(fullText);
  const uniqueDays = Array.from(new Set(lookbacks.map((l) => l.days)));

  let lookbackDays: number;
  let secondaryLookbackDays: number[] | undefined;
  let volLookbackDays: number | undefined;
  let smaFilterDays: number | undefined;
  let useTrendFilter: boolean | undefined;
  let targetVol: number | undefined;

  if (signalType === 'sma_trend') {
    const smaHit = lookbacks.find((l) =>
      /(moving average|sma|trend)/i.test(l.context)
    );
    if (smaHit) {
      lookbackDays = smaHit.days;
      confidenceNotes.push(`Extracted ${smaHit.rawCount}-${smaHit.unit} SMA lookback (${lookbackDays} trading days).`);
    } else if (uniqueDays.length > 0) {
      lookbackDays = uniqueDays[0];
      confidenceNotes.push(`Inferred primary lookback (${lookbackDays} trading days) from PDF.`);
    } else {
      lookbackDays = 210;
      confidenceNotes.push('No explicit lookback detected; defaulted to 210 trading days (10-month SMA).');
    }
  } else if (signalType === 'tsmom_vol_scaled') {
    const volHit = lookbacks.find(
      (l) => /(vol|volatility|std|standard deviation)/i.test(l.context) && l.days <= 126
    );
    const momHit = lookbacks.find(
      (l) => l.days >= 126 && !/(vol|volatility)/i.test(l.context)
    );
    lookbackDays = momHit?.days ?? uniqueDays.find((d) => d >= 126) ?? 252;
    volLookbackDays = volHit?.days ?? uniqueDays.find((d) => d <= 90 && d !== lookbackDays) ?? 60;

    const targetVolMatch = /(\d{1,2})\s*%\s*(?:annualized\s+)?(?:target\s+)?vol(?:atility)?/i.exec(
      fullText
    );
    targetVol = targetVolMatch ? Math.min(0.5, Math.max(0.05, Number(targetVolMatch[1]) / 100)) : 0.15;
    confidenceNotes.push(
      `Configured TSMOM with ${lookbackDays}d return lookback, ${volLookbackDays}d volatility window, and ${(targetVol * 100).toFixed(0)}% target vol.`
    );
  } else if (signalType === 'low_volatility') {
    const volHit = lookbacks.find((l) => /(vol|volatility|trailing|rolling)/i.test(l.context));
    lookbackDays = volHit?.days ?? uniqueDays[0] ?? 252;
    volLookbackDays = lookbackDays;
    if (lookbacks.length === 0) {
      confidenceNotes.push('Defaulted low-volatility estimation window to 252 trading days.');
    } else {
      confidenceNotes.push(`Extracted ${lookbackDays}-day volatility lookback window.`);
    }
  } else if (signalType === 'dual_momentum') {
    const momHit = lookbacks.find((l) => l.days >= 126) ?? lookbacks[0];
    lookbackDays = momHit?.days ?? 252;
    if (!momHit) {
      confidenceNotes.push('Defaulted dual momentum lookback to 252 trading days (12 months).');
    } else {
      confidenceNotes.push(`Extracted ${lookbackDays}-day momentum lookback.`);
    }
  } else {
    // relative_strength
    const rsLookbacks = lookbacks.filter(
      (l) => l.days >= 21 && l.days <= 252 && !/(sma|moving average|trend filter)/i.test(l.context)
    );
    const compositeCandidates = Array.from(new Set(rsLookbacks.map((l) => l.days)));
    if (compositeCandidates.length >= 2) {
      secondaryLookbackDays = [...compositeCandidates].sort((a, b) => a - b);
      lookbackDays = secondaryLookbackDays.includes(126)
        ? 126
        : secondaryLookbackDays[Math.floor(secondaryLookbackDays.length / 2)];
    } else {
      lookbackDays = compositeCandidates[0] ?? uniqueDays[0] ?? 126;
    }

    const smaHit = lookbacks.find((l) => /(sma|moving average|trend filter)/i.test(l.context));
    if (smaHit || /\bsma\b|\bmoving average\b|\btrend filter\b/i.test(fullText)) {
      useTrendFilter = true;
      smaFilterDays = smaHit?.days ?? 210;
    }
    confidenceNotes.push(`Configured relative strength with ${lookbackDays}d lookback${useTrendFilter ? ` and ${smaFilterDays}d SMA gate` : ''}.`);
  }

  // 3. Rebalance frequency
  const weeklyHits = countPattern(fullText, /\bweekly\b/gi);
  const quarterlyHits = countPattern(fullText, /\bquarterly\b/gi);
  const monthlyHits = countPattern(fullText, /\bmonthly\b|\bmonth[- ]end\b|\bend of (?:each |the )?month\b/gi);

  let rebalanceFrequency: RebalanceFrequency = 'monthly';
  if (weeklyHits > monthlyHits && weeklyHits >= quarterlyHits) {
    rebalanceFrequency = 'weekly';
  } else if (quarterlyHits > monthlyHits && quarterlyHits > weeklyHits) {
    rebalanceFrequency = 'quarterly';
  } else if (monthlyHits === 0 && weeklyHits === 0 && quarterlyHits === 0) {
    confidenceNotes.push('No explicit rebalance cadence found; defaulted to monthly.');
  }

  // 4. Top N selection
  let topN = 3;
  const topNMatch =
    /\btop\s+(\d+)\b/i.exec(fullText) ??
    /\b(\d+)\s+(?:top|highest|lowest)\s+(?:sectors?|stocks?|assets?|etfs?)\b/i.exec(fullText);
  if (topNMatch) {
    const parsedN = Number(topNMatch[1]);
    if (Number.isInteger(parsedN) && parsedN >= 1 && parsedN <= 10) {
      topN = parsedN;
    }
  }

  // 5. Weighting scheme
  let weighting: WeightingScheme = 'equal';
  if (/\binverse[- ]vol(?:atility)?\b|\brisk[- ]parity\b|\bvolatility[- ]weighted\b/i.test(fullText)) {
    weighting = 'inverse_vol';
  } else if (/\brank[- ]weighted\b/i.test(fullText)) {
    weighting = 'rank_weighted';
  }

  const entryThreshold = signalType === 'low_volatility' ? 0.3 : 0.0;

  const rules: StrategyRuleConfig = {
    signalType,
    lookbackDays,
    ...(secondaryLookbackDays ? { secondaryLookbackDays } : {}),
    ...(volLookbackDays !== undefined ? { volLookbackDays } : {}),
    ...(smaFilterDays !== undefined ? { smaFilterDays } : {}),
    ...(useTrendFilter !== undefined ? { useTrendFilter } : {}),
    entryThreshold,
    topN,
    ...(targetVol !== undefined ? { targetVol } : {}),
    rebalanceFrequency,
    weighting,
  };

  return { rules, confidenceNotes };
}

function buildThesisSummary(
  scored: ScoredSentence[],
  pages: PdfPageText[]
): string {
  const rankedForThesis = [...scored].sort((a, b) => {
    const aThesis =
      a.categoryScores.thesis * 2 + a.categoryScores.signal * 1.5 + a.totalScore * 0.5;
    const bThesis =
      b.categoryScores.thesis * 2 + b.categoryScores.signal * 1.5 + b.totalScore * 0.5;
    return bThesis - aThesis || a.order - b.order;
  });

  const chosen: string[] = [];
  for (const item of rankedForThesis) {
    if (!chosen.includes(item.text)) {
      chosen.push(item.text);
    }
    if (chosen.length >= 3) {
      break;
    }
  }

  if (chosen.length < 2) {
    for (const page of pages) {
      const fallbackSentences = splitPageIntoSentences(page.text);
      for (const s of fallbackSentences) {
        if (!chosen.includes(s)) {
          chosen.push(s);
        }
        if (chosen.length >= 2) {
          break;
        }
      }
      if (chosen.length >= 2) {
        break;
      }
    }
  }

  return chosen.join(' ');
}

function selectCitedSnippets(scored: ScoredSentence[]): CitedPdfSnippet[] {
  if (scored.length === 0) {
    return [];
  }

  const chosen: ScoredSentence[] = [];
  const chosenTexts = new Set<string>();
  const categories: SnippetCategory[] = [
    'thesis',
    'signal',
    'lookback',
    'rebalance',
    'risk',
    'universe',
  ];

  // Ensure coverage across matched categories
  for (const cat of categories) {
    const candidates = scored
      .filter((s) => s.matchedCategory === cat && !chosenTexts.has(s.text))
      .sort((a, b) => b.totalScore - a.totalScore || a.order - b.order);
    if (candidates.length > 0) {
      chosen.push(candidates[0]);
      chosenTexts.add(candidates[0].text);
    }
  }

  // Fill up to 8 snippets with remaining highest-scoring sentences
  const remaining = [...scored].sort(
    (a, b) => b.totalScore - a.totalScore || a.order - b.order
  );
  for (const candidate of remaining) {
    if (chosen.length >= 8) {
      break;
    }
    if (!chosenTexts.has(candidate.text)) {
      chosen.push(candidate);
      chosenTexts.add(candidate.text);
    }
  }

  chosen.sort((a, b) => a.page - b.page || a.order - b.order);

  return chosen.map((s, idx) => ({
    id: `snippet-${idx + 1}`,
    page: s.page,
    text: s.text,
    matchedCategory: s.matchedCategory,
    matchedKeywords: s.matchedKeywords,
  }));
}

export function decipherStrategyText(
  pages: PdfPageText[],
  fileName: string
): DecipheredPdfResult {
  const nonEmptyPages = pages.filter((p) => p.text.trim().length > 0);
  if (nonEmptyPages.length === 0) {
    throw new Error(EMPTY_PDF_ERROR);
  }

  const fullText = nonEmptyPages.map((p) => p.text).join('\n\n');
  const { title, authors } = extractTitleAndAuthors(nonEmptyPages[0].text, fileName);
  const scored = scoreSentences(nonEmptyPages);
  const citedSnippets = selectCitedSnippets(scored);
  const thesisSummary = buildThesisSummary(scored, nonEmptyPages);
  const { rules, confidenceNotes } = inferRulesFromText(fullText);
  const rawTextPreview = fullText.replace(/\s+/g, ' ').trim().slice(0, 1500);

  return {
    fileName,
    pageCount: pages.length,
    extractedTitle: title,
    extractedAuthors: authors,
    thesisSummary,
    citedSnippets,
    suggestedRules: rules,
    confidenceNotes,
    rawTextPreview,
  };
}

function sanitizeMermaidText(text: string): string {
  return text.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim();
}

export function buildMermaidDiagram(rules: StrategyRuleConfig, title: string): string {
  const safeTitle = sanitizeMermaidText(title || 'Custom PDF Strategy');
  const signalLabelMap: Record<SignalType, string> = {
    sma_trend: `Compute ${rules.lookbackDays}-Day SMA Trend Score`,
    relative_strength: rules.secondaryLookbackDays?.length
      ? `Compute Composite RS (${rules.secondaryLookbackDays.join('/')}d)`
      : `Compute ${rules.lookbackDays}-Day Relative Strength`,
    dual_momentum: `Compute ${rules.lookbackDays}-Day Trailing Return`,
    tsmom_vol_scaled: `Compute ${rules.lookbackDays}d Return & ${rules.volLookbackDays ?? 60}d Volatility`,
    low_volatility: `Compute ${rules.volLookbackDays ?? rules.lookbackDays}-Day Realized Volatility`,
  };

  const gateLabelMap: Record<SignalType, string> = {
    sma_trend: `Price > SMA(${rules.lookbackDays}) AND Score > ${rules.entryThreshold}`,
    relative_strength: rules.useTrendFilter
      ? `Rank Top ${rules.topN} & Pass SMA(${rules.smaFilterDays ?? 210}) Filter`
      : `Rank Top ${rules.topN} Assets`,
    dual_momentum: `Top ${rules.topN} Relative AND Return > ${rules.entryThreshold}`,
    tsmom_vol_scaled: `Scale by Target Vol ${((rules.targetVol ?? 0.15) * 100).toFixed(0)}%`,
    low_volatility: `Select Lowest-Vol Top ${rules.topN} (Cap <= ${rules.entryThreshold})`,
  };

  const weightLabelMap: Record<WeightingScheme, string> = {
    equal: 'Equal Weight Allocation',
    inverse_vol: 'Inverse-Volatility Weighting',
    rank_weighted: 'Rank-Weighted Allocation',
  };

  const lines = [
    'flowchart TD',
    `  A["${safeTitle}: Universe Prices"] --> B["${sanitizeMermaidText(signalLabelMap[rules.signalType])}"]`,
    `  B --> C{"${sanitizeMermaidText(gateLabelMap[rules.signalType])}"}`,
    `  C -->|"Pass"| D["${sanitizeMermaidText(weightLabelMap[rules.weighting])}"]`,
    `  C -->|"Fail"| E["Hold Cash Defensive Reserve"]`,
    `  D --> F["Rebalance ${sanitizeMermaidText(rules.rebalanceFrequency)}"]`,
    `  E --> F`,
  ];

  return lines.join('\n');
}

function slugifyId(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'custom-strategy';
}

export function decipheredToStrategyDefinition(
  result: DecipheredPdfResult,
  overrides?: Partial<StrategyRuleConfig> & { name?: string }
): StrategyDefinition {
  const { name: overrideName, ...ruleOverrides } = overrides ?? {};

  const mergedRules: StrategyRuleConfig = {
    ...result.suggestedRules,
    ...ruleOverrides,
  };

  const strategyName = overrideName?.trim() || result.extractedTitle || 'Custom PDF Strategy';
  const shortName =
    strategyName.length > 34 ? `${strategyName.slice(0, 31).trim()}...` : strategyName;
  const createdAt = new Date().toISOString();
  const uniqueSuffix = Date.now().toString(36);

  return {
    id: `pdf-${slugifyId(strategyName)}-${uniqueSuffix}`,
    name: strategyName,
    shortName,
    source: 'pdf-custom',
    authors: result.extractedAuthors.length > 0 ? result.extractedAuthors : ['Unknown Author'],
    paperTitle: result.extractedTitle,
    thesisSummary: result.thesisSummary,
    mermaidDiagram: buildMermaidDiagram(mergedRules, strategyName),
    rules: mergedRules,
    citedSnippets: result.citedSnippets,
    createdAt,
  };
}
