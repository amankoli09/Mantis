#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import console from 'node:console';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

export const DOCS_PAGES = [
  { slug: 'index', title: 'Quick Start', file: 'docs/site/quick-start.md' },
  {
    slug: 'how-scanning-works',
    title: 'How Scanning Works',
    file: 'docs/site/how-scanning-works.md',
  },
  { slug: 'safety-model', title: 'Safety Model', file: 'docs/site/safety-model.md' },
  { slug: 'configuration', title: 'Configuration', file: 'docs/generated/config-reference.md' },
  { slug: 'cli-reference', title: 'CLI Reference', file: 'docs/generated/cli-reference.md' },
  {
    slug: 'findings-and-rules',
    title: 'Findings and Rule Reference',
    file: 'docs/generated/findings-and-rules-reference.md',
  },
  { slug: 'troubleshooting', title: 'Troubleshooting', file: 'docs/site/troubleshooting.md' },
  { slug: 'faq', title: 'FAQ', file: 'docs/site/faq.md' },
  { slug: 'known-limitations', title: 'Known Limitations', file: 'docs/site/known-limitations.md' },
  { slug: 'compare', title: 'Compare — Mantis and Postman', file: 'docs/site/compare.md' },
];

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Minimal robust markdown-to-HTML parser with GFM table, fenced code block,
 * header anchor, alert block, inline code, and link support.
 */
export function markdownToHtml(md) {
  const lines = md.split('\n');
  const out = [];
  let inCodeBlock = false;
  let codeLang = '';
  let codeBuffer = [];
  let inTable = false;
  let inList = false;

  function closeList() {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  }

  function closeTable() {
    if (inTable) {
      out.push('</tbody></table></div>');
      inTable = false;
    }
  }

  function formatInline(text) {
    let res = escapeHtml(text);
    // Inline code: `code`
    res = res.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Bold: **text**
    res = res.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // Italic: *text* or _text_
    res = res.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    res = res.replace(/_([^_]+)_/g, '<em>$1</em>');
    // Links: [text](url)
    res = res.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, txt, url) => {
      // If link is a markdown file, map to .html
      let finalUrl = url;
      if (finalUrl.endsWith('.md')) {
        finalUrl = finalUrl.replace(/\.md$/, '.html');
      }
      const isExternal = finalUrl.startsWith('http://') || finalUrl.startsWith('https://');
      const targetAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${finalUrl}"${targetAttr}>${txt}</a>`;
    });
    return res;
  }

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // Code blocks
    if (trimmed.startsWith('```')) {
      closeList();
      closeTable();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLang = trimmed.slice(3).trim();
        codeBuffer = [];
      } else {
        inCodeBlock = false;
        out.push(
          `<div class="code-wrapper"><div class="code-header">${escapeHtml(codeLang || 'text')}</div><pre><code class="language-${escapeHtml(codeLang)}">${escapeHtml(codeBuffer.join('\n'))}</code></pre></div>`,
        );
      }
      continue;
    }

    if (inCodeBlock) {
      codeBuffer.push(rawLine);
      continue;
    }

    // Horizontal rule
    if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
      closeList();
      closeTable();
      out.push('<hr class="docs-divider" />');
      continue;
    }

    // Tables
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      closeList();
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());

      // Check if delimiter row
      const isDelimiter = cells.every((c) => /^:?-+:?$/.test(c));
      if (isDelimiter) {
        continue;
      }

      if (!inTable) {
        inTable = true;
        out.push('<div class="table-responsive"><table class="docs-table">');
        out.push('<thead><tr>');
        for (const cell of cells) {
          out.push(`<th>${formatInline(cell)}</th>`);
        }
        out.push('</tr></thead><tbody>');
      } else {
        out.push('<tr>');
        for (const cell of cells) {
          out.push(`<td>${formatInline(cell)}</td>`);
        }
        out.push('</tr>');
      }
      continue;
    } else {
      closeTable();
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const anchor = text
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-');
      out.push(
        `<h${level} id="${anchor}" class="docs-heading"><a href="#${anchor}" class="anchor-link" aria-hidden="true">#</a> ${formatInline(text)}</h${level}>`,
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      closeList();
      const bqContent = trimmed.replace(/^>\s*/, '');
      out.push(`<blockquote class="docs-callout">${formatInline(bqContent)}</blockquote>`);
      continue;
    }

    // Unordered lists
    const listMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (listMatch) {
      if (!inList) {
        inList = true;
        out.push('<ul class="docs-list">');
      }
      out.push(`<li>${formatInline(listMatch[1])}</li>`);
      continue;
    } else {
      closeList();
    }

    // Ordered lists
    const numListMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
    if (numListMatch) {
      out.push(
        `<div class="docs-ordered-item"><span class="step-num">${numListMatch[1]}.</span> ${formatInline(numListMatch[2])}</div>`,
      );
      continue;
    }

    // Blank line
    if (!trimmed) {
      continue;
    }

    // Normal paragraph
    out.push(`<p class="docs-p">${formatInline(trimmed)}</p>`);
  }

  closeList();
  closeTable();

  return out.join('\n');
}

/**
 * Builds the complete HTML page with sidebar navigation, header, search bar, and responsive layout.
 */
export function renderDocsHtmlPage(currentPage, contentHtml) {
  const navItems = DOCS_PAGES.map((page) => {
    const isActive = page.slug === currentPage.slug;
    const pageUrl = page.slug === 'index' ? 'index.html' : `${page.slug}.html`;
    return `<li><a href="${pageUrl}" class="nav-item ${isActive ? 'active' : ''}">${escapeHtml(page.title)}</a></li>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(currentPage.title)} — Mantis Documentation</title>
  <meta name="description" content="Official documentation for Mantis, the evidence-backed API model extractor and runtime contract testing tool for Node.js and Express.">
  <link rel="icon" type="image/png" href="/assets/logos/mantislogo.png">
  <style>
    :root {
      --bg: #090a0f;
      --bg-surface: #12151f;
      --bg-card: #181d2c;
      --border: #22293e;
      --border-accent: #3b82f6;
      --text: #f1f5f9;
      --text-muted: #94a3b8;
      --text-dim: #64748b;
      --accent: #22c55e;
      --accent-glow: rgba(34, 197, 94, 0.15);
      --link: #60a5fa;
      --link-hover: #93c5fd;
      --code-bg: #0d111a;
      --code-border: #1e2536;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
      --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      background-color: var(--bg);
      color: var(--text);
      font-family: var(--font-sans);
      line-height: 1.65;
      font-size: 16px;
      display: flex;
      flex-direction: column;
      min-height: 100vh;
    }

    /* Top Navigation Header */
    .site-header {
      background: rgba(9, 10, 15, 0.85);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
      position: sticky;
      top: 0;
      z-index: 50;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 1.5rem;
      height: 64px;
    }

    .brand-group {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      text-decoration: none;
      color: var(--text);
      font-weight: 700;
      font-size: 1.15rem;
    }

    .brand-badge {
      background: var(--bg-card);
      border: 1px solid var(--border);
      color: var(--accent);
      font-size: 0.75rem;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 9999px;
      letter-spacing: 0.05em;
    }

    .header-links {
      display: flex;
      align-items: center;
      gap: 1.25rem;
    }

    .header-link {
      color: var(--text-muted);
      text-decoration: none;
      font-size: 0.9rem;
      font-weight: 500;
      transition: color 0.15s ease;
    }

    .header-link:hover {
      color: var(--text);
    }

    /* Main Docs Container */
    .docs-layout {
      display: flex;
      flex: 1;
      max-width: 1440px;
      width: 100%;
      margin: 0 auto;
    }

    /* Sidebar Navigation */
    .docs-sidebar {
      width: 280px;
      flex-shrink: 0;
      border-right: 1px solid var(--border);
      padding: 2rem 1rem;
      position: sticky;
      top: 64px;
      height: calc(100vh - 64px);
      overflow-y: auto;
    }

    .search-box {
      margin-bottom: 1.5rem;
    }

    .search-input {
      width: 100%;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.5rem 0.75rem;
      color: var(--text);
      font-size: 0.875rem;
      outline: none;
      transition: border-color 0.15s;
    }

    .search-input:focus {
      border-color: var(--border-accent);
    }

    .nav-section-title {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--text-dim);
      margin-bottom: 0.5rem;
      padding-left: 0.5rem;
    }

    .nav-list {
      list-style: none;
    }

    .nav-item {
      display: block;
      padding: 0.45rem 0.75rem;
      border-radius: 6px;
      color: var(--text-muted);
      text-decoration: none;
      font-size: 0.9rem;
      transition: all 0.15s ease;
      margin-bottom: 2px;
    }

    .nav-item:hover {
      background: var(--bg-surface);
      color: var(--text);
    }

    .nav-item.active {
      background: var(--accent-glow);
      color: var(--accent);
      font-weight: 600;
    }

    /* Content Area */
    .docs-content {
      flex: 1;
      padding: 2.5rem 3.5rem;
      max-width: 920px;
      overflow-wrap: break-word;
    }

    .docs-heading {
      color: var(--text);
      margin-top: 2.5rem;
      margin-bottom: 1rem;
      line-height: 1.3;
      position: relative;
    }

    h1.docs-heading { font-size: 2.25rem; margin-top: 0; border-bottom: 1px solid var(--border); padding-bottom: 0.75rem; }
    h2.docs-heading { font-size: 1.5rem; border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-top: 2rem; }
    h3.docs-heading { font-size: 1.2rem; margin-top: 1.5rem; }
    h4.docs-heading { font-size: 1.05rem; }

    .anchor-link {
      opacity: 0;
      text-decoration: none;
      color: var(--text-dim);
      margin-right: 4px;
      transition: opacity 0.15s;
    }

    .docs-heading:hover .anchor-link {
      opacity: 1;
    }

    .docs-p {
      margin-bottom: 1.25rem;
      color: #cbd5e1;
    }

    .docs-list {
      margin-bottom: 1.25rem;
      padding-left: 1.5rem;
      color: #cbd5e1;
    }

    .docs-list li {
      margin-bottom: 0.4rem;
    }

    .docs-ordered-item {
      margin-bottom: 0.5rem;
      color: #cbd5e1;
    }

    .step-num {
      font-weight: 700;
      color: var(--accent);
    }

    .docs-callout {
      background: var(--bg-surface);
      border-left: 4px solid var(--accent);
      padding: 1rem 1.25rem;
      border-radius: 0 8px 8px 0;
      margin: 1.5rem 0;
      color: #cbd5e1;
    }

    .docs-divider {
      border: 0;
      height: 1px;
      background: var(--border);
      margin: 2rem 0;
    }

    /* Tables */
    .table-responsive {
      overflow-x: auto;
      margin: 1.5rem 0;
      border: 1px solid var(--border);
      border-radius: 8px;
    }

    .docs-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.875rem;
    }

    .docs-table th, .docs-table td {
      padding: 0.75rem 1rem;
      border-bottom: 1px solid var(--border);
    }

    .docs-table th {
      background: var(--bg-surface);
      font-weight: 600;
      color: var(--text);
    }

    .docs-table tr:last-child td {
      border-bottom: none;
    }

    .docs-table tr:hover td {
      background: rgba(255, 255, 255, 0.02);
    }

    /* Code blocks */
    .code-wrapper {
      background: var(--code-bg);
      border: 1px solid var(--code-border);
      border-radius: 8px;
      margin: 1.25rem 0;
      overflow: hidden;
    }

    .code-header {
      background: #111622;
      padding: 4px 12px;
      font-size: 0.75rem;
      font-family: var(--font-mono);
      color: var(--text-dim);
      border-bottom: 1px solid var(--code-border);
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    pre {
      padding: 1rem;
      overflow-x: auto;
      font-family: var(--font-mono);
      font-size: 0.875rem;
      line-height: 1.5;
      color: #e2e8f0;
    }

    code {
      font-family: var(--font-mono);
      font-size: 0.875em;
    }

    p code, td code, li code {
      background: var(--bg-surface);
      border: 1px solid var(--border);
      padding: 2px 6px;
      border-radius: 4px;
      color: #93c5fd;
    }

    a {
      color: var(--link);
      text-decoration: none;
    }

    a:hover {
      text-decoration: underline;
      color: var(--link-hover);
    }

    /* Footer */
    .site-footer {
      border-top: 1px solid var(--border);
      padding: 2rem 1.5rem;
      text-align: center;
      font-size: 0.85rem;
      color: var(--text-dim);
      margin-top: auto;
    }

    @media (max-width: 900px) {
      .docs-layout { flex-direction: column; }
      .docs-sidebar {
        width: 100%;
        height: auto;
        position: relative;
        top: 0;
        border-right: none;
        border-bottom: 1px solid var(--border);
        padding: 1rem;
      }
      .docs-content { padding: 1.5rem 1rem; }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <a href="index.html" class="brand-group">
      <span>Mantis</span>
      <span class="brand-badge">Docs</span>
    </a>
    <div class="header-links">
      <a href="compare.html" class="header-link">Mantis vs Postman</a>
      <a href="https://github.com/amankoli1206/Mantis" target="_blank" rel="noopener noreferrer" class="header-link">GitHub</a>
    </div>
  </header>

  <div class="docs-layout">
    <aside class="docs-sidebar">
      <div class="search-box">
        <input type="text" id="filter-input" class="search-input" placeholder="Filter pages..." aria-label="Filter documentation pages" />
      </div>
      <nav aria-label="Documentation Navigation">
        <div class="nav-section-title">Documentation</div>
        <ul id="nav-list" class="nav-list">
          ${navItems}
        </ul>
      </nav>
    </aside>

    <main class="docs-content">
      ${contentHtml}
    </main>
  </div>

  <footer class="site-footer">
    <p>Mantis Core &copy; 2026. Released under the MIT License. Evidence-backed API Model & Safety-first Contract Testing.</p>
  </footer>

  <script>
    const filterInput = document.getElementById('filter-input');
    const navList = document.getElementById('nav-list');
    if (filterInput && navList) {
      filterInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        const items = navList.querySelectorAll('li');
        items.forEach((item) => {
          const text = item.textContent.toLowerCase();
          item.style.display = text.includes(query) ? '' : 'none';
        });
      });
    }
  </script>
</body>
</html>`;
}

/**
 * Builds all 10 pages and saves them to docs/dist/ (and frontend/public/docs/ if syncing).
 */
export function buildDocs(
  outDir = path.join(repoRoot, 'docs/dist'),
  { syncToFrontend = true } = {},
) {
  fs.mkdirSync(outDir, { recursive: true });

  // Copy assets if present
  const assetsSrc = path.join(repoRoot, 'frontend/public/assets/logos');
  const assetsDst = path.join(outDir, 'assets/logos');
  if (fs.existsSync(assetsSrc)) {
    fs.mkdirSync(assetsDst, { recursive: true });
    fs.copyFileSync(path.join(assetsSrc, 'mantislogo.png'), path.join(assetsDst, 'mantislogo.png'));
  }

  const generatedFiles = [];

  for (const page of DOCS_PAGES) {
    const srcPath = path.join(repoRoot, page.file);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Documentation source file not found: "${srcPath}" for page "${page.slug}"`);
    }

    const markdown = fs.readFileSync(srcPath, 'utf-8');
    const contentHtml = markdownToHtml(markdown);
    const fullHtml = renderDocsHtmlPage(page, contentHtml);

    const outFileName = page.slug === 'index' ? 'index.html' : `${page.slug}.html`;
    const outFilePath = path.join(outDir, outFileName);
    fs.writeFileSync(outFilePath, fullHtml, 'utf-8');
    generatedFiles.push({ fileName: outFileName, content: fullHtml });
  }

  // Synchronize to frontend/public/docs so Next.js static routing has current files
  if (syncToFrontend) {
    const frontendDocsDir = path.join(repoRoot, 'frontend/public/docs');
    fs.mkdirSync(frontendDocsDir, { recursive: true });
    for (const file of generatedFiles) {
      fs.writeFileSync(path.join(frontendDocsDir, file.fileName), file.content, 'utf-8');
    }
    const feAssetsDst = path.join(frontendDocsDir, 'assets/logos');
    if (fs.existsSync(assetsSrc)) {
      fs.mkdirSync(feAssetsDst, { recursive: true });
      fs.copyFileSync(
        path.join(assetsSrc, 'mantislogo.png'),
        path.join(feAssetsDst, 'mantislogo.png'),
      );
    }
  }

  // Also render standalone benchmark report if present
  const standalonePages = [
    { slug: 'benchmarks-ts', title: 'TypeScript Benchmarks', file: 'docs/benchmarks-ts.md' },
  ];
  for (const page of standalonePages) {
    const srcPath = path.join(repoRoot, page.file);
    if (fs.existsSync(srcPath)) {
      const markdown = fs.readFileSync(srcPath, 'utf-8');
      const contentHtml = markdownToHtml(markdown);
      const fullHtml = renderDocsHtmlPage(page, contentHtml);
      const outFileName = `${page.slug}.html`;
      fs.writeFileSync(path.join(outDir, outFileName), fullHtml, 'utf-8');
      if (syncToFrontend) {
        const frontendDocsDir = path.join(repoRoot, 'frontend/public/docs');
        fs.writeFileSync(path.join(frontendDocsDir, outFileName), fullHtml, 'utf-8');
      }
    }
  }

  console.log(`✓ Built ${DOCS_PAGES.length} documentation pages successfully into ${outDir}`);
}

// If executed directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildDocs();
}
