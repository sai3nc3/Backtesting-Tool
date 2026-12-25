import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SSRN_STRATEGIES } from '../../src/strategies/ssrnRegistry';
import {
  OVERVIEW_EQUITY_SVG,
  OVERVIEW_NOTE_FILENAME,
  OVERVIEW_NOTE_TITLE,
  STRATEGY_NOTE_META,
  buildOverviewMarkdown,
  buildStrategyMarkdown,
  generateObsidianVault,
  renderDrawdownSvg,
  renderEquitySvg,
} from '../generate-obsidian-vault';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-gen-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Obsidian SVG & Markdown Helpers', () => {
  it('renders standalone valid equity and drawdown SVGs with real path coordinates and zero scripts', () => {
    const dates = ['2022-01-31', '2022-06-30', '2022-12-30', '2023-06-30'];
    const eqSvg = renderEquitySvg({
      title: 'Equity <Test> & "Quotes"',
      subtitle: '100k Start | Monthly Rebalance',
      series: [
        {
          label: 'Strategy A',
          color: '#38bdf8',
          dates,
          values: [100000, 108500, 103200, 121400],
          metricsSummary: 'Final $121,400 | CAGR +13.8% | Sharpe 1.12',
        },
        {
          label: 'SPY Benchmark',
          color: '#94a3b8',
          dates,
          values: [100000, 95000, 92000, 109000],
          metricsSummary: 'Final $109,000 | CAGR +5.9% | Sharpe 0.54',
          dashed: true,
        },
      ],
      yBaseline: 100000,
      yBaselineLabel: '$100k Start',
    });

    expect(eqSvg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(eqSvg).toMatch(/viewBox="0 0 960 \d+"/);
    expect(eqSvg).toContain('width="960"');
    expect(eqSvg).toContain('fill="#0f172a"');
    expect(eqSvg).not.toMatch(/<script/i);
    expect(eqSvg).not.toMatch(/<link/i);
    expect(eqSvg).toContain('&lt;Test&gt; &amp; &quot;Quotes&quot;');
    expect(eqSvg).toMatch(/<path d="M \d+\.\d+ \d+\.\d+( L \d+\.\d+ \d+\.\d+)+"/);

    const ddSvg = renderDrawdownSvg({
      title: 'Drawdown Curve Test',
      subtitle: 'Peak-to-trough underwater chart',
      series: [
        {
          label: 'Strategy A',
          color: '#fb7185',
          dates,
          values: [0, -0.02, -0.145, -0.03],
          metricsSummary: 'MaxDD -14.50%',
          areaFill: true,
        },
      ],
      yBaseline: 0,
    });

    expect(ddSvg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(ddSvg).toContain('fill-opacity="0.14"');
    expect(ddSvg).toContain('-14.50%');
    expect(ddSvg).not.toMatch(/<script/i);
  });

  it('validates double-quoted Mermaid node labels on all SSRN strategies', () => {
    for (const strategy of SSRN_STRATEGIES) {
      expect(strategy.mermaidDiagram).toContain('flowchart');
      // Verify every node bracket or brace label is double-quoted
      const squareLabels = strategy.mermaidDiagram.match(/\[[^\]]+\]/g) ?? [];
      for (const lbl of squareLabels) {
        expect(lbl.startsWith('["') && lbl.endsWith('"]')).toBe(true);
      }
      const braceLabels = strategy.mermaidDiagram.match(/\{[^}]+\}/g) ?? [];
      for (const lbl of braceLabels) {
        expect(lbl.startsWith('{"') && lbl.endsWith('"}')).toBe(true);
      }
    }
  });
});

describe('End-to-End Obsidian Vault Generation (Real Universe Dataset)', () => {
  it('runs all 30 real backtests and generates 6 Markdown files + 11 valid SVGs while preserving .obsidian/', () => {
    const tempVault = createTempDir();
    const obsidianSettingsDir = path.join(tempVault, '.obsidian');
    fs.mkdirSync(obsidianSettingsDir, { recursive: true });
    const sentinelPath = path.join(obsidianSettingsDir, 'app.json');
    fs.writeFileSync(sentinelPath, '{"vimMode":false}', 'utf8');

    const datasetPath = path.resolve(
      process.cwd(),
      'public/data/universe-dataset.json'
    );

    const summary = generateObsidianVault({
      datasetPath,
      outputDir: tempVault,
      initialCapital: 100_000,
      rebalanceFrequency: 'monthly',
      slippageBps: 10,
    });

    expect(summary.runCount).toBe(30);
    expect(summary.markdownFiles).toHaveLength(6);
    expect(summary.svgFiles).toHaveLength(11);

    // .obsidian/ preserved untouched
    expect(fs.readFileSync(sentinelPath, 'utf8')).toBe('{"vimMode":false}');

    // Check overview file & all 5 strategy files exist
    const overviewPath = path.join(tempVault, OVERVIEW_NOTE_FILENAME);
    expect(fs.existsSync(overviewPath)).toBe(true);

    const validNoteTitles = new Set<string>([
      OVERVIEW_NOTE_TITLE,
      ...Object.values(STRATEGY_NOTE_META).map((m) => m.noteTitle),
    ]);

    const overviewMd = fs.readFileSync(overviewPath, 'utf8');
    expect(overviewMd).toContain('---');
    expect(overviewMd).toContain('> [!abstract]');
    expect(overviewMd).toContain('> [!info]');
    expect(overviewMd).toContain(`![[assets/${OVERVIEW_EQUITY_SVG}]]`);
    expect(overviewMd).toContain('```mermaid');
    expect(overviewMd).not.toContain('NaN');
    expect(overviewMd).not.toContain('undefined');

    // Verify all SVG embeds & wikilinks in every Markdown file
    for (const mdFilePath of summary.markdownFiles) {
      const content = fs.readFileSync(mdFilePath, 'utf8');
      expect(content.length).toBeGreaterThan(500);
      expect(content).not.toContain('NaN');
      expect(content).not.toContain('undefined');

      // Validate local image embeds (![[assets/...]])
      const embedMatches = [...content.matchAll(/!\[\[([^\]]+)\]\]/g)];
      expect(embedMatches.length).toBeGreaterThanOrEqual(1);
      for (const match of embedMatches) {
        const relAsset = match[1];
        const absAsset = path.join(tempVault, relAsset);
        expect(fs.existsSync(absAsset)).toBe(true);
        const svgText = fs.readFileSync(absAsset, 'utf8');
        expect(svgText).toContain('xmlns="http://www.w3.org/2000/svg"');
        expect(svgText).toContain('viewBox=');
        expect(svgText).not.toMatch(/<script/i);
        expect(svgText).toMatch(/<path d="M /);
      }

      // Validate wikilinks ([[...]] excluding ![[...]])
      const wikiMatches = [...content.matchAll(/(?<!!)\[\[([^\]]+)\]\]/g)];
      expect(wikiMatches.length).toBeGreaterThanOrEqual(5);
      for (const match of wikiMatches) {
        expect(validNoteTitles.has(match[1])).toBe(true);
      }

      // Validate Mermaid blocks contain double-quoted node labels
      const mermaidMatch = content.match(/```mermaid\n([\s\S]*?)```/);
      expect(mermaidMatch).not.toBeNull();
      const mermaidBody = mermaidMatch![1];
      const squareLabels = mermaidBody.match(/\[[^\]]+\]/g) ?? [];
      for (const lbl of squareLabels) {
        expect(lbl.startsWith('["') && lbl.endsWith('"]')).toBe(true);
      }
    }

    // Also verify buildOverviewMarkdown & buildStrategyMarkdown exports are directly callable
    expect(typeof buildOverviewMarkdown).toBe('function');
    expect(typeof buildStrategyMarkdown).toBe('function');
  });
});
