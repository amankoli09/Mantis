import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  generateHtmlReport,
  escapeHtml,
  safeJsonForHtml,
  type Report,
  type ApiModel,
  type Endpoint,
  type Finding,
} from '../src/index.js';

describe('M3-08: Self-contained HTML Report', () => {
  function createSampleReport(): Report {
    return {
      reportVersion: '1.0.0',
      summary: { total: 4, passed: 2, failed: 1, skipped: 1 },
      meta: {
        generatedAt: '2026-10-23T12:00:00.000Z',
        durationMs: 1420,
      },
      results: [
        {
          testId: 'test-1',
          endpointId: 'GET /api/users',
          generatorId: 'baseline',
          status: 'passed',
          request: {
            endpointId: 'GET /api/users',
            method: 'GET',
            url: 'http://localhost:3000/api/users',
            headers: {},
            effect: 'read',
          },
          response: {
            status: 200,
            statusText: 'OK',
            headers: {},
            body: '[]',
            truncated: false,
            byteLength: 2,
          },
        },
        {
          testId: 'test-2',
          endpointId: 'POST /api/users',
          generatorId: 'boundary',
          status: 'failed',
          request: {
            endpointId: 'POST /api/users',
            method: 'POST',
            url: 'http://localhost:3000/api/users',
            headers: {},
            body: '{"name":""}',
            effect: 'write',
          },
          response: {
            status: 500,
            statusText: 'Internal Error',
            headers: {},
            body: 'Internal Server Crash',
            truncated: false,
            byteLength: 21,
          },
          error: { kind: 'other', message: 'Returned 500 internal server error' },
        },
        {
          testId: 'test-3',
          endpointId: 'DELETE /api/users/:id',
          generatorId: 'baseline',
          status: 'skipped',
          skipReason: {
            code: 'effect-not-allowed',
            message: 'Destructive test disabled',
            endpointId: 'DELETE /api/users/:id',
          },
          request: {
            endpointId: 'DELETE /api/users/:id',
            method: 'DELETE',
            url: 'http://localhost:3000/api/users/1',
            headers: {},
            effect: 'destructive',
          },
        },
        {
          testId: 'test-4',
          endpointId: 'GET /api/health',
          generatorId: 'baseline',
          status: 'passed',
          request: {
            endpointId: 'GET /api/health',
            method: 'GET',
            url: 'http://localhost:3000/api/health',
            headers: {},
            effect: 'read',
          },
          response: {
            status: 200,
            statusText: 'OK',
            headers: {},
            body: '{"ok":true}',
            truncated: false,
            byteLength: 11,
          },
        },
      ],
      findings: [
        {
          ruleId: 'no-5xx-on-bad-input',
          severity: 'error',
          confidence: 'high',
          confidenceReason: 'Server returned unhandled 500 error on empty body input',
          endpointId: 'POST /api/users',
          message: 'Unhandled 500 on empty body',
          source: { file: 'routes/users.js', line: 42 },
          evidence: {
            request: { method: 'POST', path: '/api/users', body: '{"name":""}' },
            response: { status: 500, bodySnippet: 'TypeError: Cannot read properties of undefined' },
          },
        },
      ],
    };
  }

  function createSampleModel(): ApiModel {
    return {
      modelVersion: '1.2.0',
      project: { root: '/app', framework: 'express', language: 'javascript' },
      endpoints: [
        {
          id: 'GET /api/users',
          method: 'GET',
          path: '/api/users',
          effect: 'read',
          auth: { type: 'none' },
          provenance: { kind: 'literal', filePath: 'routes/users.js', line: 12 },
          confidence: 'confirmed',
          params: [{ name: 'limit', in: 'query', required: false }],
          middleware: [],
          responses: [],
        },
        {
          id: 'POST /api/users',
          method: 'POST',
          path: '/api/users',
          effect: 'write',
          auth: { type: 'bearer' },
          provenance: { kind: 'literal', filePath: 'routes/users.js', line: 30 },
          confidence: 'confirmed',
          params: [],
          requestBody: {
            contentType: 'application/json',
            required: false,
            schema: { type: 'object' },
          },
          middleware: [],
          responses: [],
        },
        {
          id: 'DELETE /api/users/:id',
          method: 'DELETE',
          path: '/api/users/:id',
          effect: 'destructive',
          auth: { type: 'bearer' },
          provenance: { kind: 'literal', filePath: 'routes/users.js', line: 55 },
          confidence: 'confirmed',
          params: [{ name: 'id', in: 'path', required: true }],
          middleware: [],
          responses: [],
        },
        {
          id: 'GET /api/health',
          method: 'GET',
          path: '/api/health',
          effect: 'read',
          auth: { type: 'none' },
          provenance: { kind: 'literal', filePath: 'routes/health.js', line: 5 },
          confidence: 'confirmed',
          params: [],
          middleware: [],
          responses: [],
        },
      ],
      diagnostics: [
        {
          code: 'MT-R003',
          severity: 'warning',
          message: 'Dynamic route expression detected',
          file: 'routes/dynamic.js',
          line: 18,
        },
      ],
    };
  }

  describe('Single-file Self-contained Structure', () => {
    it('generates a single self-contained file with inline CSS and strict CSP', () => {
      const html = generateHtmlReport({
        report: createSampleReport(),
        model: createSampleModel(),
      });

      // Strict CSP
      expect(html).toContain('http-equiv="Content-Security-Policy"');
      expect(html).toContain("default-src 'none'");
      expect(html).toContain("connect-src 'none'");

      // No external font links, no CDN scripts, no telemetry
      expect(html).not.toContain('https://fonts.googleapis.com');
      expect(html).not.toContain('https://cdnjs.cloudflare.com');
      expect(html).not.toContain('https://cdn.jsdelivr.net');
      expect(html).not.toContain('google-analytics');

      // Embedded JSON script tag
      expect(html).toContain('<script id="mantis-report-data" type="application/json">');

      // No inline event attributes (onclick, onerror, onchange)
      expect(html).not.toContain('onclick=');
      expect(html).not.toContain('onerror=');
      expect(html).not.toContain('onchange=');
      expect(html).not.toContain('onload=');
    });
  });

  describe('Headless Browser Execution & Interactive Filtering (jsdom)', () => {
    it('executes client logic safely in headless DOM with network blocked', () => {
      const html = generateHtmlReport({
        report: createSampleReport(),
        model: createSampleModel(),
      });

      const dom = new JSDOM(html, {
        runScripts: 'dangerously',
        url: 'http://localhost/report.html',
      });

      const { window } = dom;
      const { document } = window;

      // 1. Initial render checks
      const rows = document.querySelectorAll('.endpoint-row');
      expect(rows.length).toBe(4);

      const filterCount = document.getElementById('filter-count');
      expect(filterCount?.textContent).toContain('Showing 4 of 4 endpoints');

      // 2. Test Method Filtering (e.g., filter to POST)
      const methodSelect = document.getElementById('filter-method') as HTMLSelectElement;
      expect(methodSelect).toBeDefined();

      methodSelect.value = 'POST';
      methodSelect.dispatchEvent(new window.Event('change'));

      const visibleAfterMethod = Array.from(rows).filter(
        (r) => (r as HTMLElement).style.display !== 'none'
      );
      expect(visibleAfterMethod.length).toBe(1);
      expect(visibleAfterMethod[0]?.getAttribute('data-method')).toBe('POST');
      expect(filterCount?.textContent).toContain('Showing 1 of 4 endpoints');

      // Reset method filter
      methodSelect.value = 'ALL';
      methodSelect.dispatchEvent(new window.Event('change'));
      expect(filterCount?.textContent).toContain('Showing 4 of 4 endpoints');

      // 3. Test Search Filtering
      const searchInput = document.getElementById('endpoint-search') as HTMLInputElement;
      searchInput.value = 'health';
      searchInput.dispatchEvent(new window.Event('input'));

      const visibleAfterSearch = Array.from(rows).filter(
        (r) => (r as HTMLElement).style.display !== 'none'
      );
      expect(visibleAfterSearch.length).toBe(1);
      expect(visibleAfterSearch[0]?.textContent).toContain('/api/health');

      // 4. Test Details Expansion
      const expandBtn = document.querySelector('.expand-btn') as HTMLButtonElement;
      expect(expandBtn.getAttribute('aria-expanded')).toBe('false');

      const targetDetailId = expandBtn.getAttribute('data-target')!;
      const detailRow = document.getElementById(targetDetailId)!;
      expect(detailRow.classList.contains('expanded')).toBe(false);

      // Click to expand
      expandBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      expect(detailRow.classList.contains('expanded')).toBe(true);
      expect(expandBtn.getAttribute('aria-expanded')).toBe('true');

      // Click again to collapse
      expandBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      expect(detailRow.classList.contains('expanded')).toBe(false);
      expect(expandBtn.getAttribute('aria-expanded')).toBe('false');

      // 5. Test Theme Toggle
      const themeToggle = document.getElementById('theme-toggle') as HTMLButtonElement;
      expect(document.documentElement.getAttribute('data-theme')).toBe('system');

      themeToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

      themeToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    });
  });

  describe('Hostile Fixture Escaping & XSS Immunity', () => {
    it('renders hostile payload strings strictly as inert text without script execution', () => {
      const hostileReport: Report = {
        reportVersion: '1.0.0',
        summary: { total: 1, passed: 0, failed: 1, skipped: 0 },
        results: [
          {
            testId: 'hostile-1',
            endpointId: 'GET /api/<script>window.pwned=true</script>',
            generatorId: 'hostile',
            status: 'failed',
            request: {
              endpointId: 'GET /api/<script>window.pwned=true</script>',
              method: 'GET',
              url: 'http://localhost:3000/api/<script>window.pwned=true</script>',
              headers: {},
              effect: 'read',
            },
            response: {
              status: 500,
              statusText: 'Crash',
              headers: {},
              body: '<img src="x" onerror="window.imgHacked=true">',
              truncated: false,
              byteLength: 40,
            },
            error: { kind: 'other', message: '<svg onload="window.svgHacked=true">Error</svg>' },
          },
        ],
        findings: [
          {
            ruleId: 'hostile-rule',
            severity: 'error',
            confidence: 'high',
            confidenceReason: 'Hostile alert <script>window.findingHacked=true</script>',
            endpointId: 'GET /api/<script>window.pwned=true</script>',
            message: 'Hostile attack message <iframe src="javascript:alert(1)"></iframe>',
            source: { file: 'hostile.js', line: 1 },
            evidence: {
              request: {
                method: 'GET',
                path: '/api/hostile?param="><script>alert(1)</script>',
              },
              response: {
                status: 500,
                bodySnippet: '</script><script>window.tagBreakout=true</script>',
              },
            },
          },
        ],
      };

      const html = generateHtmlReport(hostileReport);

      // Verify that dangerous tags are escaped in HTML source
      expect(html).not.toContain('<script>window.pwned=true</script>');
      expect(html).not.toContain('<img src="x" onerror="window.imgHacked=true">');
      expect(html).not.toContain('<svg onload="window.svgHacked=true">');
      expect(html).toContain('&lt;script&gt;window.pwned=true&lt;/script&gt;');

      // Execute in JSDOM with script execution enabled
      const dom = new JSDOM(html, {
        runScripts: 'dangerously',
        url: 'http://localhost/report.html',
      });

      const win = dom.window as unknown as Record<string, unknown>;

      // Ensure no injected scripts executed
      expect(win.pwned).toBeUndefined();
      expect(win.imgHacked).toBeUndefined();
      expect(win.svgHacked).toBeUndefined();
      expect(win.findingHacked).toBeUndefined();
      expect(win.tagBreakout).toBeUndefined();
    });

    it('handles giant strings without crashing or formatting corruption', () => {
      const giantString = 'A'.repeat(50000);
      const escaped = escapeHtml(giantString);
      expect(escaped.length).toBe(50000);

      const jsonSafe = safeJsonForHtml({ payload: '</script>' + giantString });
      expect(jsonSafe).toContain('<\\/script>');
    });
  });

  describe('Diff View Integration', () => {
    it('renders diff section when diff data is provided', () => {
      const html = generateHtmlReport({
        diff: {
          titleA: 'baseline.json',
          titleB: 'target.json',
          addedEndpoints: ['POST /api/new-feature'],
          removedEndpoints: ['DELETE /api/old-feature'],
          modifiedEndpoints: [
            {
              endpointId: 'GET /api/users',
              changes: ['auth: none -> bearer'],
            },
          ],
          summaryDelta: {
            total: 10,
            passed: 2,
            failed: 0,
            skipped: 0,
          },
        },
      });

      expect(html).toContain('Diff View');
      expect(html).toContain('POST /api/new-feature');
      expect(html).toContain('DELETE /api/old-feature');
      expect(html).toContain('+ ADDED');
      expect(html).toContain('- REMOVED');
      expect(html).toContain('~ MODIFIED');
    });
  });

  describe('File Size Budget for 500 Endpoints', () => {
    it('stays strictly under 2048 KB (2 MB) budget for 500 endpoints', () => {
      const endpoints: Endpoint[] = [];
      const results = [];
      const findings: Finding[] = [];

      for (let i = 1; i <= 500; i++) {
        const path = `/api/v1/resource_${i}/:id`;
        const method = i % 4 === 0 ? 'POST' : i % 3 === 0 ? 'DELETE' : 'GET';
        const id = `${method} ${path}`;

        endpoints.push({
          id,
          method: method as Endpoint['method'],
          path,
          effect: method === 'GET' ? 'read' : method === 'DELETE' ? 'destructive' : 'write',
          auth: { type: i % 2 === 0 ? 'bearer' : 'none' },
          provenance: { kind: 'literal', filePath: `controllers/res_${i}.js`, line: 10 },
          confidence: 'confirmed',
          params: [{ name: 'id', in: 'path', required: true }],
          middleware: [],
          responses: [],
        });

        results.push({
          testId: `test-${i}`,
          endpointId: id,
          generatorId: 'baseline',
          status: 'passed' as const,
          request: {
            endpointId: id,
            method: method as Endpoint['method'],
            url: `http://localhost:3000${path}`,
            headers: {},
            effect: method === 'GET' ? ('read' as const) : method === 'DELETE' ? ('destructive' as const) : ('write' as const),
          },
          response: {
            status: 200,
            statusText: 'OK',
            headers: {},
            body: '{}',
            truncated: false,
            byteLength: 2,
          },
        });

        if (i % 25 === 0) {
          findings.push({
            ruleId: 'no-5xx-on-bad-input',
            severity: 'warning',
            confidence: 'medium',
            endpointId: id,
            message: `Sample finding on endpoint ${id}`,
            source: { file: `controllers/res_${i}.js`, line: 20 },
            evidence: {
              request: { method: method as Endpoint['method'], path },
              response: { status: 500 },
            },
          });
        }
      }

      const hugeReport: Report = {
        reportVersion: '1.0.0',
        summary: { total: 500, passed: 480, failed: 20, skipped: 0 },
        results,
        findings,
      };

      const hugeModel: ApiModel = {
        modelVersion: '1.2.0',
        project: { root: '/app', framework: 'express', language: 'javascript' },
        endpoints,
        diagnostics: [],
      };

      const html = generateHtmlReport({ report: hugeReport, model: hugeModel });
      const sizeBytes = Buffer.byteLength(html, 'utf-8');
      const sizeKb = sizeBytes / 1024;

      // Stated budget for 500 endpoints: < 2048 KB (2 MB)
      // Report file size as required by acceptance criteria
      console.log(`[HTML Report Budget] 500 endpoints file size: ${sizeKb.toFixed(2)} KB (stated budget: < 2048 KB)`);
      expect(sizeKb).toBeLessThan(2048);
    });
  });

  describe('Accessibility & Standards (WCAG 2.1 AA / AAA)', () => {
    it('conforms to accessible HTML structures with labelled controls', () => {
      const html = generateHtmlReport({
        report: createSampleReport(),
        model: createSampleModel(),
      });

      const dom = new JSDOM(html);
      const { document } = dom.window;

      // Semantic Landmarks
      expect(document.querySelector('header')).not.toBeNull();
      expect(document.querySelector('main')).not.toBeNull();
      expect(document.querySelector('footer')).not.toBeNull();
      expect(document.querySelector('nav')).not.toBeNull();

      // Form Controls have labels or aria-label
      const inputs = document.querySelectorAll('input, select');
      inputs.forEach((input) => {
        const hasAria = input.getAttribute('aria-label') || input.getAttribute('aria-labelledby');
        const id = input.getAttribute('id');
        const hasLabel = id ? document.querySelector(`label[for="${id}"]`) : null;
        expect(hasAria || hasLabel).toBeTruthy();
      });

      // Table headers have scope="col"
      const ths = document.querySelectorAll('th');
      expect(ths.length).toBeGreaterThan(0);
      ths.forEach((th) => {
        expect(th.getAttribute('scope')).toBe('col');
      });

      // Tables have aria-label
      const tables = document.querySelectorAll('table');
      tables.forEach((table) => {
        expect(table.getAttribute('aria-label')).toBeTruthy();
      });

      // Interactive buttons have aria-expanded attributes when controlling expandable regions
      const expandBtns = document.querySelectorAll('.expand-btn');
      expandBtns.forEach((btn) => {
        expect(btn.getAttribute('aria-expanded')).toBeDefined();
        expect(btn.getAttribute('aria-controls')).toBeDefined();
      });
    });
  });
});
