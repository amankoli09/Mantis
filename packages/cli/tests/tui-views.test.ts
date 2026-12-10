import { describe, it, expect } from 'vitest';
import { createInitialState } from '../src/tui/state.js';
import { viewHome } from '../src/tui/views/home.js';
import { viewExplorer } from '../src/tui/views/explorer.js';
import { stringWidth, stripAnsi } from '../src/tui/width.js';

describe('TUI Pure View Functions', () => {
  it('keeps the home menu visible at the minimum supported terminal size', () => {
    const text = viewHome(createInitialState(80, 24)).map(stripAnsi).join('\n');
    expect(text).toContain('Explore routes and evidence');
    expect(text).toContain('Run local read-only tests');
  });
  const sampleData = {
    projectName: 'sample-express-app',
    stack: 'Express 4.19 · TypeScript',
    folder: '/Users/test/projects/sample-express-app',
    routesCount: 18,
    confirmedCount: 16,
    uncertainCount: 2,
    readCount: 11,
    writeCount: 6,
    destructiveCount: 1,
    authFoundCount: 12,
    authMissingCount: 3,
    filesCount: 41,
    scanMs: 94,
    baseUrl: 'http://localhost:3000',
    lastSession: {
      date: '2026-10-31',
      findingsCount: 2,
      maxSeverity: 'warning',
    },
    diagnosticsCount: 0,
  };

  it('renders "Terminal too small" message when cols < 80 or rows < 24', () => {
    const state = createInitialState(79, 23);
    const lines = viewHome(state, { noColor: false });
    expect(lines.length).toBeGreaterThan(0);
    const text = lines.map(stripAnsi).join('\n');
    expect(text).toContain('Terminal too small');
    expect(text).toContain('79x23');
    expect(text).toContain('needs 80x24');
  });

  it('renders single-column layout without logo at 90x28 (80-99 cols)', () => {
    const state = { ...createInitialState(90, 28), data: sampleData };
    const lines = viewHome(state, { noColor: false });
    expect(lines.length).toBe(28);

    // Verify all lines do not exceed terminal width
    for (let i = 0; i < lines.length; i++) {
      expect(stringWidth(lines[i]!)).toBeLessThanOrEqual(90);
    }

    const fullText = lines.map(stripAnsi).join('\n');
    expect(fullText).toContain('Project');
    expect(fullText).toContain('Scan');
    expect(fullText).toContain('Safety');
    expect(fullText).toContain('Start');
    // Does not include ASCII logo
    expect(fullText).not.toContain('( O )');
  });

  it('renders the full-width layout at 100x28 and 120x30', () => {
    const state = { ...createInitialState(100, 28), data: sampleData };
    const lines = viewHome(state, { noColor: false });
    expect(lines.length).toBe(28);

    // Invariant: no line wider than 100
    for (let i = 0; i < lines.length; i++) {
      expect(stringWidth(lines[i]!)).toBeLessThanOrEqual(100);
    }

    const fullText = lines.map(stripAnsi).join('\n');
    // Contains header badge
    expect(fullText).toContain('SAFE · read-only · no requests sent');
    // Decorative mascot is intentionally omitted from the home screen.
    expect(fullText).not.toContain('( O )');
    // Contains wordmark tagline
    expect(fullText).toContain('Find the API risks hiding in your code');
    // Contains panels
    expect(fullText).toContain('Project');
    expect(fullText).toContain('Scan');
    expect(fullText).toContain('Safety');
    expect(fullText).toContain('Start');
    // Contains footer
    expect(fullText).toContain('choose');
    expect(fullText).toContain('open');
    expect(fullText).toContain('quit');
  });

  it('produces ZERO ANSI color codes when noColor is true', () => {
    const state = { ...createInitialState(100, 28), data: sampleData };
    const lines = viewHome(state, { noColor: true });
    for (const line of lines) {
      // Check that no color escapes (e.g. \x1b[31m, \x1b[32m, etc.) are present
      // eslint-disable-next-line no-control-regex
      expect(line).not.toMatch(/\x1b\[(3[0-7]|9[0-7]|4[0-7]|10[0-7])m/);
    }
  });

  it('renders placeholder Explorer screen with route count and Esc hint', () => {
    const state = {
      ...createInitialState(100, 28),
      screen: 'explorer' as const,
      data: sampleData,
    };
    const lines = viewExplorer(state, { noColor: false });
    expect(lines.length).toBe(28);

    const fullText = lines.map(stripAnsi).join('\n');
    expect(fullText).toContain('Routes explorer');
    expect(fullText).toContain('Esc back');
  });

  it.each([0, 1, 3])('pluralizes %i scanned files', (count) => {
    const state = { ...createInitialState(120, 30), data: { ...sampleData, filesCount: count, scanMs: 15 } };
    expect(viewHome(state).map(stripAnsi).join('\n')).toContain(`${count} ${count === 1 ? 'file' : 'files'} in 15 ms`);
  });

  it.each([0, 1, 3])('pluralizes %i findings', (count) => {
    const state = { ...createInitialState(120, 30), data: { ...sampleData, lastSession: { ...sampleData.lastSession, findingsCount: count } } };
    expect(viewHome(state).map(stripAnsi).join('\n')).toContain(`${count} ${count === 1 ? 'finding' : 'findings'}`);
  });

  it('does not render the decorative mascot at any supported width', () => {
    expect(viewHome(createInitialState(100, 30)).map(stripAnsi).join('\n')).not.toContain('( O )');
    expect(viewHome(createInitialState(120, 30)).map(stripAnsi).join('\n')).not.toContain('( O )');
  });

  it('separates wordmark and tagline and fills the selected menu row', () => {
    const lines = viewHome({ ...createInitialState(100, 30), data: sampleData });
    const tagline = lines.findIndex((line) => stripAnsi(line).includes('Find the API risks'));
    expect(stripAnsi(lines[tagline - 1]!).trim()).not.toContain('█');
    const selected = lines.find((line) => line.includes('Explore routes and evidence'))!;
    const highlighted = selected.split('\x1b[7m')[1]?.split('\x1b[27m')[0];
    expect(highlighted).toBeDefined();
    expect(stringWidth(highlighted!)).toBeGreaterThan(45);
  });
});
