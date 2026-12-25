import { beforeEach, describe, expect, it } from 'vitest';
import * as pdfjsLegacy from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  buildMermaidDiagram,
  decipherStrategyText,
  decipheredToStrategyDefinition,
  extractPagesFromPdfDocument,
  type PdfDocumentLike,
} from '../pdfThesisDecipherer';
import {
  CUSTOM_STRATEGIES_STORAGE_KEY,
  deleteCustomStrategy,
  exportStrategyJson,
  importStrategyJson,
  loadCustomStrategies,
  saveCustomStrategy,
} from '../ruleStorage';

/**
 * Builds a minimal valid binary %PDF-1.4 document in memory with optional text lines.
 */
function buildMinimalPdfBytes(lines: string[]): Uint8Array {
  const escapePdfString = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

  const textOps =
    lines.length === 0
      ? ''
      : [
          'BT',
          '/F1 12 Tf',
          '50 740 Td',
          ...lines.map((line, idx) =>
            idx === 0
              ? `(${escapePdfString(line)}) Tj`
              : `0 -18 Td (${escapePdfString(line)}) Tj`
          ),
          'ET',
        ].join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${textOps.length} >>\nstream\n${textOps}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}

describe('pdfThesisDecipherer', () => {
  it('deciphers a 10-month SMA trend strategy with title, authors, thesis, snippets, and Mermaid output', () => {
    const pages = [
      {
        page: 1,
        text: [
          'A Quantitative Approach to Tactical Asset Allocation',
          'Mebane T. Faber',
          'Abstract',
          'This paper presents a simple trend-following model using a 10-month simple moving average across global asset classes and equity sectors.',
          'We find that holding risky assets only when price is above the 10-month moving average improves risk-adjusted returns and sidesteps severe drawdowns.',
        ].join('\n'),
      },
      {
        page: 2,
        text: 'The portfolio is rebalanced monthly at month-end. Unallocated capital moves defensively into cash or T-bills to preserve capital.',
      },
    ];

    const result = decipherStrategyText(pages, 'faber-tactical.pdf');
    expect(result.extractedTitle).toBe('A Quantitative Approach to Tactical Asset Allocation');
    expect(result.extractedAuthors).toEqual(['Mebane T. Faber']);
    expect(result.suggestedRules.signalType).toBe('sma_trend');
    expect(result.suggestedRules.lookbackDays).toBe(210);
    expect(result.suggestedRules.rebalanceFrequency).toBe('monthly');
    expect(result.thesisSummary.length).toBeGreaterThan(40);
    expect(result.citedSnippets.length).toBeGreaterThanOrEqual(3);
    expect(result.citedSnippets.some((s) => s.page === 2)).toBe(true);
    expect(result.citedSnippets.every((s) => s.matchedKeywords.length > 0)).toBe(true);

    const def = decipheredToStrategyDefinition(result, {
      name: 'Custom Faber SMA (210d)',
      topN: 4,
    });
    expect(def.source).toBe('pdf-custom');
    expect(def.name).toBe('Custom Faber SMA (210d)');
    expect(def.rules.topN).toBe(4);
    expect(def.mermaidDiagram).toContain('flowchart TD');
    expect(def.mermaidDiagram).toContain('["');
    expect(def.mermaidDiagram).toContain('"]');

    const diagram = buildMermaidDiagram(def.rules, 'Test "Quoted" Title');
    expect(diagram).not.toContain('""');
    expect(diagram).toContain('["Test \'Quoted\' Title: Universe Prices"]');
  });

  it('deciphers Dual Momentum strategy rules (12-month lookback -> 252 days)', () => {
    const pages = [
      {
        page: 1,
        text: [
          'Risk Premia Harvesting Through Dual Momentum',
          'Gary Antonacci',
          'We show that combining relative momentum with absolute momentum over a 12-month lookback window outperforms buy-and-hold.',
          'The strategy selects the top 3 sectors monthly and rotates to Treasury bills when trailing 12-month excess return is negative.',
        ].join('\n'),
      },
    ];

    const result = decipherStrategyText(pages, 'dual-momentum.pdf');
    expect(result.extractedAuthors).toEqual(['Gary Antonacci']);
    expect(result.suggestedRules.signalType).toBe('dual_momentum');
    expect(result.suggestedRules.lookbackDays).toBe(252);
    expect(result.suggestedRules.rebalanceFrequency).toBe('monthly');
    expect(result.suggestedRules.topN).toBe(3);
  });

  it('deciphers Low-Volatility Effect strategy rules with quarterly rebalance', () => {
    const pages = [
      {
        page: 1,
        text: [
          'The Volatility Effect: Lower Risk Without Lower Return',
          'David C. Blitz and Pim van Vliet',
          'Our results show that portfolios of low-volatility stocks deliver higher Sharpe ratios and lower drawdowns than high-volatility equities.',
          'Portfolios are ranked by 252-day trailing volatility, selecting the top 2 lowest-volatility assets with quarterly rebalancing.',
        ].join('\n'),
      },
    ];

    const result = decipherStrategyText(pages, 'low-vol.pdf');
    expect(result.extractedAuthors).toEqual(['David C. Blitz', 'Pim van Vliet']);
    expect(result.suggestedRules.signalType).toBe('low_volatility');
    expect(result.suggestedRules.lookbackDays).toBe(252);
    expect(result.suggestedRules.volLookbackDays).toBe(252);
    expect(result.suggestedRules.rebalanceFrequency).toBe('quarterly');
    expect(result.suggestedRules.topN).toBe(2);
  });

  it('deciphers Relative Strength strategy with composite lookbacks and SMA trend gate', () => {
    const pages = [
      {
        page: 1,
        text: [
          'Relative Strength Strategies for Sector Investing',
          'Mebane T. Faber',
          'Cross-sectional relative strength using 3-month, 6-month, and 12-month trailing returns captures sector rotation persistence.',
          'Applying a 10-month SMA trend filter selects the top 3 GICS sector ETFs with monthly rebalancing.',
        ].join('\n'),
      },
    ];

    const result = decipherStrategyText(pages, 'relative-strength.pdf');
    expect(result.suggestedRules.signalType).toBe('relative_strength');
    expect(result.suggestedRules.secondaryLookbackDays).toEqual([63, 126, 252]);
    expect(result.suggestedRules.useTrendFilter).toBe(true);
    expect(result.suggestedRules.smaFilterDays).toBe(210);
    expect(result.suggestedRules.topN).toBe(3);
  });

  it('extracts and deciphers a real in-memory binary %PDF-1.4 document via pdfjs-dist legacy build', async () => {
    const pdfBytes = buildMinimalPdfBytes([
      'Time Series Momentum Across Equity Sectors',
      'Tobias J. Moskowitz and Yao Hua Ooi',
      'This paper studies time series momentum with a 12-month lookback and 60-day volatility scaling.',
      'Positions target 15% annualized volatility and rebalance monthly across top 3 sectors.',
    ]);

    const loadingTask = pdfjsLegacy.getDocument({
      data: pdfBytes,
      verbosity: 0,
    });
    const pdfDoc = await loadingTask.promise;
    const pages = await extractPagesFromPdfDocument(pdfDoc as unknown as PdfDocumentLike);
    await pdfDoc.destroy();

    expect(pages).toHaveLength(1);
    expect(pages[0].text).toContain('Time Series Momentum Across Equity Sectors');

    const deciphered = decipherStrategyText(pages, 'tsmom.pdf');
    expect(deciphered.pageCount).toBe(1);
    expect(deciphered.extractedTitle).toBe('Time Series Momentum Across Equity Sectors');
    expect(deciphered.extractedAuthors).toEqual(['Tobias J. Moskowitz', 'Yao Hua Ooi']);
    expect(deciphered.suggestedRules.signalType).toBe('tsmom_vol_scaled');
    expect(deciphered.suggestedRules.lookbackDays).toBe(252);
    expect(deciphered.suggestedRules.volLookbackDays).toBe(60);
    expect(deciphered.suggestedRules.targetVol).toBe(0.15);
    expect(deciphered.suggestedRules.rebalanceFrequency).toBe('monthly');
  });

  it('throws descriptive error for empty/scanned binary PDF with no selectable text', async () => {
    const emptyPdfBytes = buildMinimalPdfBytes([]);
    const loadingTask = pdfjsLegacy.getDocument({
      data: emptyPdfBytes,
      verbosity: 0,
    });
    const pdfDoc = await loadingTask.promise;
    const pages = await extractPagesFromPdfDocument(pdfDoc as unknown as PdfDocumentLike);
    await pdfDoc.destroy();

    expect(() => decipherStrategyText(pages, 'scanned.pdf')).toThrow(
      'No selectable text found in PDF (scanned/image-only PDFs are not supported offline).'
    );
  });
});

function createMemoryStorage(): Storage {
  let store: Record<string, string> = {};
  return {
    get length() {
      return Object.keys(store).length;
    },
    clear() {
      store = {};
    },
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    key(index: number) {
      return Object.keys(store)[index] ?? null;
    },
    removeItem(key: string) {
      delete store[key];
    },
    setItem(key: string, value: string) {
      store[key] = String(value);
    },
  };
}

describe('ruleStorage', () => {
  beforeEach(() => {
    const memStorage = createMemoryStorage();
    Object.defineProperty(window, 'localStorage', {
      value: memStorage,
      configurable: true,
      writable: true,
    });
  });

  it('saves, loads, updates, deletes, exports, and imports custom strategies safely', () => {
    window.localStorage.clear();

    const deciphered = decipherStrategyText(
      [
        {
          page: 1,
          text: [
            'Adaptive Sector Trend Strategy',
            'Jane Doe',
            'We find that a 10-month simple moving average trend filter with monthly rebalancing reduces drawdowns.',
          ].join('\n'),
        },
      ],
      'adaptive.pdf'
    );
    const strategy = decipheredToStrategyDefinition(deciphered);

    const afterSave = saveCustomStrategy(strategy);
    expect(afterSave).toHaveLength(1);
    expect(loadCustomStrategies()).toHaveLength(1);

    // Upsert existing id
    const updatedStrategy = { ...strategy, name: 'Adaptive Sector Trend v2' };
    const afterUpdate = saveCustomStrategy(updatedStrategy);
    expect(afterUpdate).toHaveLength(1);
    expect(afterUpdate[0].name).toBe('Adaptive Sector Trend v2');

    // JSON export & import roundtrip
    const json = exportStrategyJson(updatedStrategy);
    const imported = importStrategyJson(json);
    expect(imported.id).toBe(updatedStrategy.id);
    expect(imported.rules).toEqual(updatedStrategy.rules);

    // Validation errors on invalid JSON / missing required rules fields
    expect(() => importStrategyJson('')).toThrow(/empty/i);
    expect(() => importStrategyJson('{bad')).toThrow(/Invalid strategy JSON/i);
    expect(() =>
      importStrategyJson(
        JSON.stringify({
          name: 'Broken',
          rules: {
            signalType: 'invalid_signal',
            lookbackDays: 210,
            entryThreshold: 0,
            topN: 3,
            rebalanceFrequency: 'monthly',
            weighting: 'equal',
          },
        })
      )
    ).toThrow(/signalType/i);

    const afterDelete = deleteCustomStrategy(updatedStrategy.id);
    expect(afterDelete).toHaveLength(0);
    expect(loadCustomStrategies()).toHaveLength(0);
  });

  it('handles corrupt localStorage JSON and QuotaExceededError gracefully without throwing', () => {
    window.localStorage.setItem(CUSTOM_STRATEGIES_STORAGE_KEY, '{corrupt-json[');
    expect(loadCustomStrategies()).toEqual([]);

    window.localStorage.setItem(
      CUSTOM_STRATEGIES_STORAGE_KEY,
      JSON.stringify([{ id: 'bad', rules: { signalType: 'bogus' } }])
    );
    expect(loadCustomStrategies()).toEqual([]);

    const originalSetItem = window.localStorage.setItem;
    window.localStorage.setItem = () => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    };

    try {
      const deciphered = decipherStrategyText(
        [
          {
            page: 1,
            text: 'Low Volatility Equity Strategy\nJohn Smith\nWe find low-volatility stocks outperform on a risk-adjusted basis with monthly rebalancing.',
          },
        ],
        'lowvol.pdf'
      );
      const strategy = decipheredToStrategyDefinition(deciphered);
      expect(() => saveCustomStrategy(strategy)).not.toThrow();
    } finally {
      window.localStorage.setItem = originalSetItem;
    }
  });
});
