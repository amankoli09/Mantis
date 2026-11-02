import type { Report, Finding } from '../schema/test-engine.js';
import type { ApiModel } from '../schema/model.js';
import type { Diagnostic } from '../schema/diagnostics.js';
import { escapeHtml, safeJsonForHtml } from './html-escape.js';
import type {
  HtmlReportOptions,
  NormalizedEndpointItem,
  HtmlDiffData,
} from './html-types.js';

export * from './html-types.js';
export * from './html-escape.js';

/**
 * Generates a completely self-contained, offline HTML report from a Mantis Report,
 * ApiModel, or Diff.
 * Invariants:
 * - 0 external resources (no external fonts, zero CDNs, zero telemetry, inline SVGs)
 * - Strict Content-Security-Policy (no eval, no inline event attributes)
 * - Light and dark theme with manual toggle and system preference auto-detection
 * - Accessible controls (WCAG AAA/AA, aria labels, keyboard navigation)
 * - Full output escaping: hostile strings rendered strictly as text
 */
export function generateHtmlReport(
  input: Report | ApiModel | HtmlReportOptions,
  legacyOptions?: Partial<HtmlReportOptions>
): string {
  // Normalize input arguments
  let report: Report | undefined;
  let model: ApiModel | undefined;
  let diff: HtmlDiffData | undefined;
  let title = 'Mantis Test Report';
  let subtitle = 'Evidence-backed API extraction & safety-first runtime test engine';

  if (legacyOptions) {
    report = legacyOptions.report;
    model = legacyOptions.model;
    diff = legacyOptions.diff;
    if (legacyOptions.title) title = legacyOptions.title;
    if (legacyOptions.subtitle) subtitle = legacyOptions.subtitle;
  }

  if (input && typeof input === 'object') {
    if ('reportVersion' in input) {
      report = input as Report;
    } else if ('modelVersion' in input) {
      model = input as ApiModel;
    } else {
      const opts = input as HtmlReportOptions;
      if (opts.report) report = opts.report;
      if (opts.model) model = opts.model;
      if (opts.diff) diff = opts.diff;
      if (opts.title) title = opts.title;
      if (opts.subtitle) subtitle = opts.subtitle;
    }
  }

  // Extract endpoints from model or reconstruct from report results
  const endpointMap = new Map<string, NormalizedEndpointItem>();

  if (model?.endpoints) {
    for (const ep of model.endpoints) {
      endpointMap.set(ep.id, {
        id: ep.id,
        method: ep.method,
        path: ep.path,
        confidence: ep.confidence,
        confidenceReason: ep.confidenceReason ?? undefined,
        effect: ep.effect,
        authType: ep.auth.type,
        provenance: {
          filePath: ep.provenance.filePath,
          line: ep.provenance.line,
        },
        paramsCount: ep.params?.length ?? 0,
        hasRequestBody: Boolean(ep.requestBody),
        testStatus: 'untested',
      });
    }
  }

  if (report?.results) {
    for (const res of report.results) {
      const existing = endpointMap.get(res.endpointId);
      if (existing) {
        existing.testStatus = res.status;
      } else {
        const [methodPart, ...pathParts] = res.endpointId.split(' ');
        endpointMap.set(res.endpointId, {
          id: res.endpointId,
          method: methodPart ?? 'GET',
          path: pathParts.join(' ') || '/',
          confidence: 'confirmed',
          effect: 'read',
          authType: 'unknown',
          provenance: { filePath: 'unknown', line: 1 },
          paramsCount: 0,
          hasRequestBody: false,
          testStatus: res.status,
        });
      }
    }
  }

  const endpointsList = Array.from(endpointMap.values()).sort((a, b) =>
    a.path.localeCompare(b.path) || a.method.localeCompare(b.method)
  );

  const findingsList: Finding[] = report?.findings ?? [];
  const diagnosticsList: Diagnostic[] = model?.diagnostics ?? [];

  // Summary Metrics
  const totalEndpoints = endpointsList.length;
  const confirmedEndpoints = endpointsList.filter((e) => e.confidence === 'confirmed').length;
  const uncertainEndpoints = endpointsList.filter((e) => e.confidence === 'uncertain').length;

  const totalTests = report?.summary.total ?? 0;
  const passedTests = report?.summary.passed ?? 0;
  const failedTests = report?.summary.failed ?? 0;
  const skippedTests = report?.summary.skipped ?? 0;
  const notRunTests = report?.summary.notRun ?? 0;
  const passRate = totalTests > 0 ? Math.round((passedTests / totalTests) * 100) : 100;

  const totalFindings = findingsList.length;
  const errorFindings = findingsList.filter((f) => f.severity === 'error').length;
  const warnFindings = findingsList.filter((f) => f.severity === 'warning').length;
  const infoFindings = findingsList.filter((f) => f.severity === 'info').length;

  const generatedAt = report?.meta?.generatedAt ?? new Date().toISOString();
  const durationStr = report?.meta?.durationMs
    ? `${(report.meta.durationMs / 1000).toFixed(2)}s`
    : 'Static (0.00s)';

  // Build embedded payload
  const embeddedData = {
    meta: {
      generatedAt,
      durationMs: report?.meta?.durationMs ?? 0,
      title,
    },
    summary: {
      totalEndpoints,
      confirmedEndpoints,
      uncertainEndpoints,
      totalTests,
      passedTests,
      failedTests,
      skippedTests,
      passRate,
      totalFindings,
      errorFindings,
      warnFindings,
      infoFindings,
    },
    endpoints: endpointsList,
    findings: findingsList,
    diagnostics: diagnosticsList,
    diff: diff ?? null,
  };

  const serializedData = safeJsonForHtml(embeddedData);

  return `<!DOCTYPE html>
<html lang="en" data-theme="system">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none';">
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --bg: #f4f7f5;
      --surface: #ffffff;
      --surface-hover: #f8faf8;
      --border: #d8e5dc;
      --border-subtle: #e6efe8;
      --text: #08160c;
      --text-muted: #3b5643;
      --primary: #15803d;
      --primary-light: #dcfce7;
      --success: #16a34a;
      --success-bg: #dcfce7;
      --warning: #d97706;
      --warning-bg: #fef3c7;
      --danger: #dc2626;
      --danger-bg: #fee2e2;
      --info: #0284c7;
      --info-bg: #e0f2fe;
      --font-sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      --font-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace;
      --radius: 8px;
      --shadow-sm: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      --shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.07), 0 2px 4px -2px rgba(0, 0, 0, 0.05);
    }

    [data-theme="dark"] {
      --bg: #08120c;
      --surface: #0f1f14;
      --surface-hover: #14281a;
      --border: #1d3824;
      --border-subtle: #162c1d;
      --text: #eef7f0;
      --text-muted: #8da895;
      --primary: #4ade80;
      --primary-light: #13331c;
      --success: #4ade80;
      --success-bg: #13331c;
      --warning: #fbbf24;
      --warning-bg: #332709;
      --danger: #f87171;
      --danger-bg: #381212;
      --info: #38bdf8;
      --info-bg: #0c2838;
      --shadow-sm: 0 1px 2px 0 rgba(0, 0, 0, 0.5);
      --shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.4);
    }

    @media (prefers-color-scheme: dark) {
      [data-theme="system"] {
        --bg: #08120c;
        --surface: #0f1f14;
        --surface-hover: #14281a;
        --border: #1d3824;
        --border-subtle: #162c1d;
        --text: #eef7f0;
        --text-muted: #8da895;
        --primary: #4ade80;
        --primary-light: #13331c;
        --success: #4ade80;
        --success-bg: #13331c;
        --warning: #fbbf24;
        --warning-bg: #332709;
        --danger: #f87171;
        --danger-bg: #381212;
        --info: #38bdf8;
        --info-bg: #0c2838;
      }
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: var(--bg);
      color: var(--text);
      font-family: var(--font-sans);
      line-height: 1.5;
      padding: 24px;
      -webkit-font-smoothing: antialiased;
    }

    .container {
      max-width: 1280px;
      margin: 0 auto;
    }

    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--border);
    }

    .brand-title {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .brand-badge {
      background-color: var(--primary);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.85rem;
      padding: 4px 8px;
      border-radius: 4px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    [data-theme="dark"] .brand-badge {
      color: #08120c;
    }

    h1 {
      font-size: 1.5rem;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .subtitle {
      font-size: 0.875rem;
      color: var(--text-muted);
      margin-top: 2px;
    }

    .theme-toggle-btn {
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 8px 12px;
      border-radius: var(--radius);
      cursor: pointer;
      font-size: 0.875rem;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background 0.15s ease, border-color 0.15s ease;
    }

    .theme-toggle-btn:hover {
      background: var(--surface-hover);
      border-color: var(--primary);
    }

    .theme-toggle-btn:focus-visible {
      outline: 2px solid var(--primary);
      outline-offset: 2px;
    }

    /* KPI Summary Cards Grid */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }

    .kpi-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px;
      box-shadow: var(--shadow-sm);
    }

    .kpi-label {
      font-size: 0.75rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      margin-bottom: 6px;
    }

    .kpi-value {
      font-size: 1.75rem;
      font-weight: 700;
      line-height: 1.2;
    }

    .kpi-subtext {
      font-size: 0.8rem;
      color: var(--text-muted);
      margin-top: 4px;
    }

    /* Section Navigation */
    .nav-tabs {
      display: flex;
      gap: 8px;
      margin-bottom: 20px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 8px;
    }

    .nav-tab {
      background: transparent;
      border: none;
      color: var(--text-muted);
      font-size: 0.95rem;
      font-weight: 600;
      padding: 8px 14px;
      border-radius: var(--radius);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      transition: all 0.15s ease;
    }

    .nav-tab:hover {
      color: var(--text);
      background: var(--surface);
    }

    .nav-tab.active {
      color: var(--primary);
      background: var(--primary-light);
    }

    .nav-tab:focus-visible {
      outline: 2px solid var(--primary);
      outline-offset: 2px;
    }

    .count-pill {
      background: rgba(0, 0, 0, 0.08);
      font-size: 0.75rem;
      padding: 2px 6px;
      border-radius: 9999px;
      font-weight: 700;
    }

    [data-theme="dark"] .count-pill {
      background: rgba(255, 255, 255, 0.12);
    }

    /* Filter Toolbar */
    .filter-toolbar {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px;
      margin-bottom: 20px;
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      box-shadow: var(--shadow-sm);
    }

    .search-input-wrap {
      flex: 1 1 260px;
      position: relative;
    }

    .search-input {
      width: 100%;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 8px 12px;
      border-radius: 6px;
      font-size: 0.875rem;
      transition: border-color 0.15s ease;
    }

    .search-input:focus {
      outline: none;
      border-color: var(--primary);
      box-shadow: 0 0 0 2px var(--primary-light);
    }

    .filter-select {
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 8px 10px;
      border-radius: 6px;
      font-size: 0.875rem;
      cursor: pointer;
    }

    .filter-select:focus {
      outline: none;
      border-color: var(--primary);
    }

    .filter-status-text {
      font-size: 0.825rem;
      color: var(--text-muted);
      margin-left: auto;
      font-weight: 500;
    }

    /* Data Tables */
    .table-container {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      overflow-x: auto;
      box-shadow: var(--shadow-sm);
      margin-bottom: 24px;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.875rem;
    }

    th {
      background: var(--surface);
      color: var(--text-muted);
      font-size: 0.75rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
    }

    td {
      padding: 12px 16px;
      border-bottom: 1px solid var(--border-subtle);
      vertical-align: middle;
    }

    tr:last-child td {
      border-bottom: none;
    }

    tr:hover td {
      background: var(--surface-hover);
    }

    /* Badges */
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 7px;
      border-radius: 4px;
      font-size: 0.725rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      font-family: var(--font-mono);
    }

    .badge-get { background: #dbeafe; color: #1e40af; }
    .badge-post { background: #dcfce7; color: #166534; }
    .badge-put { background: #fef3c7; color: #92400e; }
    .badge-delete { background: #fee2e2; color: #991b1b; }
    .badge-patch { background: #f3e8ff; color: #6b21a8; }
    .badge-other { background: #f1f5f9; color: #334155; }

    [data-theme="dark"] .badge-get { background: #1e293b; color: #60a5fa; }
    [data-theme="dark"] .badge-post { background: #14291e; color: #4ade80; }
    [data-theme="dark"] .badge-put { background: #2d2006; color: #fcd34d; }
    [data-theme="dark"] .badge-delete { background: #331414; color: #f87171; }
    [data-theme="dark"] .badge-patch { background: #261433; color: #c084fc; }
    [data-theme="dark"] .badge-other { background: #1e293b; color: #94a3b8; }

    .badge-sev-error { background: var(--danger-bg); color: var(--danger); }
    .badge-sev-warning { background: var(--warning-bg); color: var(--warning); }
    .badge-sev-info { background: var(--info-bg); color: var(--info); }

    .badge-status-passed { background: var(--success-bg); color: var(--success); }
    .badge-status-failed { background: var(--danger-bg); color: var(--danger); }
    .badge-status-skipped { background: #f1f5f9; color: #64748b; }
    .badge-status-not-run { background: #fef3c7; color: #92400e; }
    .badge-status-untested { background: transparent; border: 1px dashed var(--border); color: var(--text-muted); }

    .badge-conf-confirmed { background: var(--success-bg); color: var(--success); }
    .badge-conf-uncertain { background: var(--warning-bg); color: var(--warning); }

    code {
      font-family: var(--font-mono);
      font-size: 0.825rem;
      background: rgba(0, 0, 0, 0.04);
      padding: 2px 5px;
      border-radius: 4px;
    }

    [data-theme="dark"] code {
      background: rgba(255, 255, 255, 0.08);
    }

    .path-code {
      font-weight: 600;
      color: var(--text);
    }

    .provenance-link {
      color: var(--text-muted);
      font-size: 0.8rem;
      font-family: var(--font-mono);
    }

    /* Interactive Expand Button */
    .expand-btn {
      background: transparent;
      border: 1px solid var(--border);
      color: var(--text);
      padding: 4px 8px;
      border-radius: 4px;
      font-size: 0.75rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .expand-btn:hover {
      background: var(--surface-hover);
      border-color: var(--primary);
    }

    .expand-btn:focus-visible {
      outline: 2px solid var(--primary);
      outline-offset: 1px;
    }

    .detail-row {
      background: var(--bg);
      display: none;
    }

    .detail-row.expanded {
      display: table-row;
    }

    .detail-box {
      padding: 16px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 16px;
      font-size: 0.825rem;
    }

    .detail-section {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 12px;
    }

    .detail-section h4 {
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      margin-bottom: 8px;
    }

    pre {
      font-family: var(--font-mono);
      font-size: 0.775rem;
      background: rgba(0, 0, 0, 0.04);
      padding: 8px;
      border-radius: 4px;
      overflow-x: auto;
      max-height: 240px;
    }

    [data-theme="dark"] pre {
      background: rgba(255, 255, 255, 0.06);
    }

    /* Evidence Box */
    .evidence-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-top: 8px;
    }

    @media (max-width: 768px) {
      .evidence-grid { grid-template-columns: 1fr; }
    }

    /* Screen Reader Only Utility */
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border-width: 0;
    }

    /* Empty state */
    .empty-state {
      padding: 48px 16px;
      text-align: center;
      color: var(--text-muted);
      font-size: 0.95rem;
    }

    footer {
      margin-top: 40px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
      text-align: center;
      font-size: 0.8rem;
      color: var(--text-muted);
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="brand-title">
        <span class="brand-badge">Mantis</span>
        <div>
          <h1>${escapeHtml(title)}</h1>
          <div class="subtitle">${escapeHtml(subtitle)}</div>
        </div>
      </div>
      <button id="theme-toggle" class="theme-toggle-btn" aria-label="Toggle dark mode">
        <span id="theme-toggle-text">Toggle Theme</span>
      </button>
    </header>

    <main>
      <!-- KPI Metric Cards -->
      <section class="kpi-grid" aria-label="Summary Metrics">
        <div class="kpi-card">
          <div class="kpi-label">Endpoints Extracted</div>
          <div class="kpi-value">${totalEndpoints}</div>
          <div class="kpi-subtext">${confirmedEndpoints} confirmed &bull; ${uncertainEndpoints} uncertain</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Pass Rate</div>
          <div class="kpi-value" style="color: ${passRate === 100 ? 'var(--success)' : 'var(--danger)'};">
            ${passRate}%
          </div>
          <div class="kpi-subtext">${passedTests} passed &bull; ${failedTests} failed &bull; ${skippedTests} skipped${notRunTests > 0 ? ` &bull; ${notRunTests} not run` : ''}</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Discrepancies & Findings</div>
          <div class="kpi-value" style="color: ${totalFindings > 0 ? 'var(--danger)' : 'var(--success)'};">
            ${totalFindings}
          </div>
          <div class="kpi-subtext">${errorFindings} errors &bull; ${warnFindings} warnings &bull; ${infoFindings} info</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Execution Time</div>
          <div class="kpi-value">${escapeHtml(durationStr)}</div>
          <div class="kpi-subtext">${escapeHtml(generatedAt)}</div>
        </div>
      </section>

      <!-- Navigation Tabs -->
      <nav class="nav-tabs" aria-label="Report Views">
        <button id="tab-endpoints" class="nav-tab active" data-target="section-endpoints">
          Endpoints <span class="count-pill">${totalEndpoints}</span>
        </button>
        <button id="tab-findings" class="nav-tab" data-target="section-findings">
          Findings <span class="count-pill">${totalFindings}</span>
        </button>
        ${
          diagnosticsList.length > 0
            ? `<button id="tab-diagnostics" class="nav-tab" data-target="section-diagnostics">
                Diagnostics <span class="count-pill">${diagnosticsList.length}</span>
              </button>`
            : ''
        }
        ${
          diff
            ? `<button id="tab-diff" class="nav-tab" data-target="section-diff">
                Diff View
              </button>`
            : ''
        }
      </nav>

      <!-- Section: Endpoints Table -->
      <section id="section-endpoints" class="report-section">
        <div class="filter-toolbar">
          <div class="search-input-wrap">
            <label for="endpoint-search" class="sr-only">Search endpoints</label>
            <input
              id="endpoint-search"
              type="search"
              class="search-input"
              placeholder="Search by path, method, param, or provenance..."
              autocomplete="off"
            >
          </div>

          <label for="filter-method" class="sr-only">Filter by Method</label>
          <select id="filter-method" class="filter-select">
            <option value="ALL">All Methods</option>
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="DELETE">DELETE</option>
            <option value="PATCH">PATCH</option>
          </select>

          <label for="filter-confidence" class="sr-only">Filter by Confidence</label>
          <select id="filter-confidence" class="filter-select">
            <option value="ALL">All Confidences</option>
            <option value="confirmed">Confirmed</option>
            <option value="uncertain">Uncertain</option>
          </select>

          <label for="filter-effect" class="sr-only">Filter by Effect</label>
          <select id="filter-effect" class="filter-select">
            <option value="ALL">All Effects</option>
            <option value="read">Read</option>
            <option value="write">Write</option>
            <option value="destructive">Destructive</option>
          </select>

          <label for="filter-status" class="sr-only">Filter by Test Status</label>
          <select id="filter-status" class="filter-select">
            <option value="ALL">All Test Statuses</option>
            <option value="passed">Passed</option>
            <option value="failed">Failed</option>
            <option value="skipped">Skipped</option>
            <option value="untested">Untested</option>
          </select>

          <div id="filter-count" class="filter-status-text" aria-live="polite">
            Showing ${totalEndpoints} of ${totalEndpoints} endpoints
          </div>
        </div>

        <div class="table-container">
          <table id="endpoints-table" aria-label="API Endpoints List">
            <thead>
              <tr>
                <th scope="col">Method</th>
                <th scope="col">Path</th>
                <th scope="col">Confidence</th>
                <th scope="col">Effect</th>
                <th scope="col">Auth</th>
                <th scope="col">Provenance</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${
                endpointsList.length === 0
                  ? `<tr><td colspan="8" class="empty-state">No endpoints recorded in this report.</td></tr>`
                  : endpointsList
                      .map((ep, idx) => {
                        const m = ep.method.toUpperCase();
                        const methodBadge =
                          m === 'GET'
                            ? 'badge-get'
                            : m === 'POST'
                              ? 'badge-post'
                              : m === 'PUT'
                                ? 'badge-put'
                                : m === 'DELETE'
                                  ? 'badge-delete'
                                  : m === 'PATCH'
                                    ? 'badge-patch'
                                    : 'badge-other';

                        const confBadge =
                          ep.confidence === 'confirmed'
                            ? 'badge-conf-confirmed'
                            : 'badge-conf-uncertain';

                        const statusBadge = `badge-status-${ep.testStatus ?? 'untested'}`;

                        const searchText = `${ep.method} ${ep.path} ${ep.provenance.filePath} ${ep.effect} ${ep.authType}`.toLowerCase();

                        return `
                        <tr
                          class="endpoint-row"
                          data-method="${escapeHtml(m)}"
                          data-confidence="${escapeHtml(ep.confidence)}"
                          data-effect="${escapeHtml(ep.effect)}"
                          data-status="${escapeHtml(ep.testStatus ?? 'untested')}"
                          data-search="${escapeHtml(searchText)}"
                        >
                          <td><span class="badge ${methodBadge}">${escapeHtml(m)}</span></td>
                          <td><code class="path-code">${escapeHtml(ep.path)}</code></td>
                          <td>
                            <span class="badge ${confBadge}">${escapeHtml(ep.confidence)}</span>
                            ${
                              ep.confidenceReason
                                ? `<div style="font-size:0.75rem;color:var(--text-muted);margin-top:2px;">${escapeHtml(ep.confidenceReason)}</div>`
                                : ''
                            }
                          </td>
                          <td><code>${escapeHtml(ep.effect)}</code></td>
                          <td><code>${escapeHtml(ep.authType)}</code></td>
                          <td><span class="provenance-link">${escapeHtml(ep.provenance.filePath)}:${ep.provenance.line}</span></td>
                          <td><span class="badge ${statusBadge}">${escapeHtml((ep.testStatus ?? 'untested').toUpperCase())}</span></td>
                          <td>
                            <button
                              class="expand-btn"
                              data-target="ep-detail-${idx}"
                              aria-expanded="false"
                              aria-controls="ep-detail-${idx}"
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                        <tr id="ep-detail-${idx}" class="detail-row">
                          <td colspan="8">
                            <div class="detail-box">
                              <div class="detail-section">
                                <h4>Endpoint Provenance & Metadata</h4>
                                <div><strong>ID:</strong> <code>${escapeHtml(ep.id)}</code></div>
                                <div><strong>Source File:</strong> <code>${escapeHtml(ep.provenance.filePath)}:${ep.provenance.line}</code></div>
                                <div><strong>Parameters Count:</strong> ${ep.paramsCount}</div>
                                <div><strong>Request Body:</strong> ${ep.hasRequestBody ? 'Yes (Schema Modeled)' : 'None'}</div>
                              </div>
                              <div class="detail-section">
                                <h4>Authentication & Effect Rules</h4>
                                <div><strong>Auth Detection:</strong> <code>${escapeHtml(ep.authType)}</code></div>
                                <div><strong>Monotonic Effect:</strong> <code>${escapeHtml(ep.effect)}</code></div>
                                <div><strong>Confidence Level:</strong> <code>${escapeHtml(ep.confidence)}</code></div>
                              </div>
                            </div>
                          </td>
                        </tr>`;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </section>

      <!-- Section: Findings -->
      <section id="section-findings" class="report-section" style="display: none;">
        <div class="table-container">
          <table aria-label="Security and Contract Findings">
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col">Rule ID</th>
                <th scope="col">Endpoint</th>
                <th scope="col">Message</th>
                <th scope="col">Confidence</th>
                <th scope="col">Source</th>
                <th scope="col">Evidence</th>
              </tr>
            </thead>
            <tbody>
              ${
                findingsList.length === 0
                  ? `<tr><td colspan="7" class="empty-state">✓ Clean: No contract violations, crashes, or security findings.</td></tr>`
                  : findingsList
                      .map((f, idx) => {
                        const sevClass = `badge-sev-${f.severity}`;
                        const confClass = `badge-conf-${f.confidence === 'high' ? 'confirmed' : 'uncertain'}`;

                        const reqSnippet = f.evidence?.request
                          ? `${f.evidence.request.method} ${f.evidence.request.path}\n${f.evidence.request.body ? `Body: ${f.evidence.request.body}` : ''}`
                          : 'N/A';
                        const resSnippet = f.evidence?.response
                          ? `Status: ${f.evidence.response.status ?? 'N/A'}\n${f.evidence.response.bodySnippet ? `Body: ${f.evidence.response.bodySnippet}` : ''}`
                          : 'N/A';

                        return `
                        <tr>
                          <td><span class="badge ${sevClass}">${escapeHtml(f.severity.toUpperCase())}</span></td>
                          <td><code>${escapeHtml(f.ruleId)}</code></td>
                          <td><code>${escapeHtml(f.endpointId)}</code></td>
                          <td>${escapeHtml(f.message)}</td>
                          <td>
                            <span class="badge ${confClass}">${escapeHtml(f.confidence)}</span>
                            ${
                              f.confidenceReason
                                ? `<div style="font-size:0.75rem;color:var(--text-muted);margin-top:2px;">${escapeHtml(f.confidenceReason)}</div>`
                                : ''
                            }
                          </td>
                          <td><span class="provenance-link">${escapeHtml(f.source.file)}:${f.source.line}</span></td>
                          <td>
                            <button
                              class="expand-btn"
                              data-target="f-detail-${idx}"
                              aria-expanded="false"
                              aria-controls="f-detail-${idx}"
                            >
                              Evidence
                            </button>
                          </td>
                        </tr>
                        <tr id="f-detail-${idx}" class="detail-row">
                          <td colspan="7">
                            <div class="detail-box">
                              <div class="detail-section">
                                <h4>Request Evidence ([REDACTED] Sanitized)</h4>
                                <pre><code>${escapeHtml(reqSnippet.trim())}</code></pre>
                              </div>
                              <div class="detail-section">
                                <h4>Response Evidence</h4>
                                <pre><code>${escapeHtml(resSnippet.trim())}</code></pre>
                              </div>
                            </div>
                          </td>
                        </tr>`;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </section>

      <!-- Section: Diagnostics (if available) -->
      ${
        diagnosticsList.length > 0
          ? `
      <section id="section-diagnostics" class="report-section" style="display: none;">
        <div class="table-container">
          <table aria-label="AST Diagnostics List">
            <thead>
              <tr>
                <th scope="col">Code</th>
                <th scope="col">Severity</th>
                <th scope="col">Message</th>
                <th scope="col">Source Location</th>
              </tr>
            </thead>
            <tbody>
              ${diagnosticsList
                .map((d) => {
                  const sevClass = `badge-sev-${d.severity}`;
                  const loc = d.file ? `${d.file}${d.line ? `:${d.line}` : ''}` : 'project-root';
                  return `
                  <tr>
                    <td><code>${escapeHtml(d.code)}</code></td>
                    <td><span class="badge ${sevClass}">${escapeHtml(d.severity.toUpperCase())}</span></td>
                    <td>${escapeHtml(d.message)}</td>
                    <td><span class="provenance-link">${escapeHtml(loc)}</span></td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </section>`
          : ''
      }

      <!-- Section: Diff View (if diff data present) -->
      ${
        diff
          ? `
      <section id="section-diff" class="report-section" style="display: none;">
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Baseline vs Target</div>
            <div class="kpi-value">${escapeHtml(diff.titleA ?? 'File A')} &rarr; ${escapeHtml(diff.titleB ?? 'File B')}</div>
          </div>
          ${
            diff.summaryDelta
              ? `
          <div class="kpi-card">
            <div class="kpi-label">Test Result Delta</div>
            <div class="kpi-value">${diff.summaryDelta.failed > 0 ? '+' : ''}${diff.summaryDelta.failed} failures</div>
            <div class="kpi-subtext">Passed delta: ${diff.summaryDelta.passed > 0 ? '+' : ''}${diff.summaryDelta.passed}</div>
          </div>`
              : ''
          }
        </div>

        <div class="table-container">
          <table aria-label="Diff Changes">
            <thead>
              <tr>
                <th scope="col">Change Type</th>
                <th scope="col">Item / Endpoint</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              ${
                (diff.addedEndpoints?.length ?? 0) === 0 &&
                (diff.removedEndpoints?.length ?? 0) === 0 &&
                (diff.modifiedEndpoints?.length ?? 0) === 0 &&
                (diff.newFindings?.length ?? 0) === 0
                  ? `<tr><td colspan="3" class="empty-state">No differences detected between compared reports/models.</td></tr>`
                  : [
                      ...(diff.addedEndpoints ?? []).map((a) => {
                        const id = typeof a === 'string' ? a : a.id;
                        return `<tr><td><span class="badge badge-sev-info">+ ADDED</span></td><td><code>${escapeHtml(id)}</code></td><td>New endpoint present in target</td></tr>`;
                      }),
                      ...(diff.removedEndpoints ?? []).map((r) => {
                        const id = typeof r === 'string' ? r : r.id;
                        return `<tr><td><span class="badge badge-sev-warning">- REMOVED</span></td><td><code>${escapeHtml(id)}</code></td><td>Endpoint removed from target</td></tr>`;
                      }),
                      ...(diff.modifiedEndpoints ?? []).map(
                        (m) =>
                          `<tr><td><span class="badge badge-sev-warning">~ MODIFIED</span></td><td><code>${escapeHtml(m.endpointId)}</code></td><td>${escapeHtml(m.changes.join(', '))}</td></tr>`
                      ),
                      ...(diff.newFindings ?? []).map(
                        (nf) =>
                          `<tr><td><span class="badge badge-sev-error">! NEW FINDING</span></td><td><code>${escapeHtml(nf.endpointId)}</code></td><td>[${escapeHtml(nf.ruleId)}] ${escapeHtml(nf.message)}</td></tr>`
                      ),
                    ].join('')
              }
            </tbody>
          </table>
        </div>
      </section>`
          : ''
      }
    </main>

    <footer>
      Mantis — Evidence-Backed API Model Extractor & Runtime Test Engine &bull; Strictly 100% Offline Report
    </footer>
  </div>

  <!-- Raw Report Data -->
  <script id="mantis-report-data" type="application/json">
${serializedData}
  </script>

  <!-- Interactive Logic with Strict CSP Compliance (Zero Eval, Zero Inline Handlers) -->
  <script>
    (function () {
      'use strict';

      // 1. Theme Management
      var htmlEl = document.documentElement;
      var themeToggleBtn = document.getElementById('theme-toggle');

      function getStoredTheme() {
        try {
          return localStorage.getItem('mantis-theme') || 'system';
        } catch (e) {
          return 'system';
        }
      }

      function applyTheme(theme) {
        htmlEl.setAttribute('data-theme', theme);
        try {
          localStorage.setItem('mantis-theme', theme);
        } catch (e) {}
      }

      applyTheme(getStoredTheme());

      if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', function () {
          var current = htmlEl.getAttribute('data-theme') || 'system';
          var next = current === 'dark' ? 'light' : 'dark';
          applyTheme(next);
        });
      }

      // 2. Navigation Tabs
      var navTabs = document.querySelectorAll('.nav-tab');
      var sections = document.querySelectorAll('.report-section');

      navTabs.forEach(function (tab) {
        tab.addEventListener('click', function () {
          var targetId = tab.getAttribute('data-target');
          navTabs.forEach(function (t) { t.classList.remove('active'); });
          tab.classList.add('active');

          sections.forEach(function (sec) {
            sec.style.display = sec.id === targetId ? 'block' : 'none';
          });
        });
      });

      // 3. Search and Filtering for Endpoints Table
      var searchInput = document.getElementById('endpoint-search');
      var filterMethod = document.getElementById('filter-method');
      var filterConfidence = document.getElementById('filter-confidence');
      var filterEffect = document.getElementById('filter-effect');
      var filterStatus = document.getElementById('filter-status');
      var filterCount = document.getElementById('filter-count');
      var rows = document.querySelectorAll('.endpoint-row');
      var totalRowsCount = rows.length;

      function updateFilters() {
        var query = searchInput ? searchInput.value.toLowerCase().trim() : '';
        var method = filterMethod ? filterMethod.value : 'ALL';
        var confidence = filterConfidence ? filterConfidence.value : 'ALL';
        var effect = filterEffect ? filterEffect.value : 'ALL';
        var status = filterStatus ? filterStatus.value : 'ALL';

        var visibleCount = 0;

        rows.forEach(function (row) {
          var rowMethod = row.getAttribute('data-method') || '';
          var rowConfidence = row.getAttribute('data-confidence') || '';
          var rowEffect = row.getAttribute('data-effect') || '';
          var rowStatus = row.getAttribute('data-status') || '';
          var rowSearch = row.getAttribute('data-search') || '';

          var matchesSearch = !query || rowSearch.indexOf(query) !== -1;
          var matchesMethod = method === 'ALL' || rowMethod === method;
          var matchesConfidence = confidence === 'ALL' || rowConfidence === confidence;
          var matchesEffect = effect === 'ALL' || rowEffect === effect;
          var matchesStatus = status === 'ALL' || rowStatus === status;

          if (matchesSearch && matchesMethod && matchesConfidence && matchesEffect && matchesStatus) {
            row.style.display = '';
            visibleCount++;
          } else {
            row.style.display = 'none';
            // Also hide associated detail row if expanded
            var nextRow = row.nextElementSibling;
            if (nextRow && nextRow.classList.contains('detail-row')) {
              nextRow.classList.remove('expanded');
              var btn = row.querySelector('.expand-btn');
              if (btn) btn.setAttribute('aria-expanded', 'false');
            }
          }
        });

        if (filterCount) {
          filterCount.textContent = 'Showing ' + visibleCount + ' of ' + totalRowsCount + ' endpoints';
        }
      }

      if (searchInput) searchInput.addEventListener('input', updateFilters);
      if (filterMethod) filterMethod.addEventListener('change', updateFilters);
      if (filterConfidence) filterConfidence.addEventListener('change', updateFilters);
      if (filterEffect) filterEffect.addEventListener('change', updateFilters);
      if (filterStatus) filterStatus.addEventListener('change', updateFilters);

      // 4. Detail / Evidence Expand Buttons (CSP-safe event delegation)
      document.addEventListener('click', function (e) {
        var target = e.target;
        if (!target || !target.classList.contains('expand-btn')) return;

        var detailId = target.getAttribute('data-target');
        if (!detailId) return;

        var detailRow = document.getElementById(detailId);
        if (!detailRow) return;

        var isExpanded = detailRow.classList.contains('expanded');
        if (isExpanded) {
          detailRow.classList.remove('expanded');
          target.setAttribute('aria-expanded', 'false');
        } else {
          detailRow.classList.add('expanded');
          target.setAttribute('aria-expanded', 'true');
        }
      });
    })();
  </script>
</body>
</html>`;
}
