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
  { slug: 'installation', title: 'Installation', file: 'docs/site/installation.md' },
  { slug: 'openapi', title: 'OpenAPI Workflows', file: 'docs/site/openapi.md' },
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
    return `<li><a href="${pageUrl}" ${isActive ? 'aria-current="page"' : ''} class="nav-item ${isActive ? 'active' : ''}">${escapeHtml(page.title)}</a></li>`;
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
:root{--bg:#fdfefc;--bg-surface:#edf0f7;--bg-card:#f9faff;--border:#dce1e9;--border-accent:#967de1;--text:#202526;--text-muted:#596773;--text-dim:#7b8592;--accent:#7951d7;--accent-glow:#eee8fc;--link:#6243aa;--link-hover:#382367;--code-bg:#f8faff;--code-border:#dce3ee;--font-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--font-sans:Arial,Helvetica,sans-serif}
*{box-sizing:border-box;margin:0;padding:0}html{scroll-behavior:smooth;scroll-padding-top:110px}body{background:var(--bg);color:var(--text);font-family:var(--font-sans);font-size:14px;line-height:1.85;min-height:100vh}a{color:var(--link);text-decoration:none}a:hover{color:var(--link-hover)}a:focus-visible,button:focus-visible{outline:2px solid #9780da;outline-offset:4px}::selection{background:#ddd4fa}.site-header{position:sticky;top:16px;z-index:50;display:flex;align-items:center;justify-content:space-between;gap:35px;width:fit-content;min-width:620px;max-width:94%;height:54px;padding:8px 13px 8px 22px;margin:20px auto 30px;border:1px solid #444;border-radius:40px;background:#202020;color:#fff;box-shadow:0 8px 15px #0002,inset 0 1px 2px #ffffff18}.brand-group{display:flex;align-items:center;gap:16px;color:white;text-decoration:none}.brand-group img{display:block;width:80px;height:30px;object-fit:contain;filter:invert(1)}.brand-badge{font:9px var(--font-sans);letter-spacing:1px;color:#c6cdbf;border-left:1px solid #4b4c46;padding-left:16px}.header-links{display:flex;align-items:center;gap:22px}.header-link{color:#dededb;font-size:11px;white-space:nowrap;transition:color .2s}.header-link:hover{color:white}.header-link:last-child{color:#222;background:white;border-radius:30px;padding:7px 15px}.docs-layout{display:flex;max-width:1440px;width:85%;margin:auto;border:1px solid var(--border);border-bottom:0;min-height:calc(100vh - 175px)}.docs-sidebar{width:250px;flex-shrink:0;border-right:1px solid var(--border);padding:30px 20px;position:sticky;top:90px;height:calc(100vh - 90px);overflow-y:auto;scrollbar-width:thin;scrollbar-color:#cbd3c0 transparent}.search-box{margin-bottom:30px}.search-input{width:100%;background:#f8faff;border:1px solid var(--border);border-radius:7px;padding:11px 12px;color:var(--text);font:11px var(--font-sans);outline:none;transition:border-color .2s,box-shadow .2s}.search-input::placeholder{color:#8e99a8}.search-input:focus{border-color:#9b86d6;box-shadow:0 0 0 3px #9b86d615}.nav-section-title{font-size:9px;font-weight:500;letter-spacing:1.6px;text-transform:uppercase;color:var(--text-dim);margin-bottom:14px;padding-left:10px}.nav-list{list-style:none}.nav-item{display:block;padding:10px 11px;border-radius:5px;color:var(--text-muted);font-size:11px;line-height:1.6;margin-bottom:4px;border:1px solid transparent;transition:background .2s,color .2s,translate .2s}.nav-item:hover{background:#f0ecfa;color:#51406f;translate:2px 0}.nav-item.active{background:var(--accent-glow);color:#5d4398;font-weight:500;border-color:#d9cff0}.sidebar-caption{padding:0 9px;font-size:9px;color:var(--text-dim)}.docs-content{flex:1;min-width:0;padding:45px 6% 75px;max-width:1040px}.docs-eyebrow{font-size:9px;letter-spacing:1.7px;color:var(--text-dim);text-transform:uppercase;margin-bottom:18px}.docs-heading{position:relative;line-height:1.25;font-weight:500;letter-spacing:-.6px;margin:38px 0 20px;color:var(--text)}h1.docs-heading{font-size:46px;letter-spacing:-1.8px;margin-top:0;margin-bottom:28px;border-bottom:1px solid var(--border);padding-bottom:25px}h2.docs-heading{font-size:25px;border-bottom:1px solid var(--border);padding-bottom:14px;margin-top:40px}h3.docs-heading{font-size:19px}h4.docs-heading{font-size:16px}.anchor-link{position:absolute;right:calc(100% + 10px);opacity:0;font-size:.65em;color:#899b73;top:.3em;transition:opacity .2s}.docs-heading:hover .anchor-link,.anchor-link:focus{opacity:1}.docs-p,.docs-list,.docs-ordered-item{color:#53616d;margin-bottom:19px}.docs-content>h1+.docs-p{font-size:16px;color:#657584;line-height:1.8}.docs-list{padding-left:22px}.docs-list li{margin-bottom:7px}.step-num{font-weight:500;color:var(--accent)}.docs-callout{background:#edf0fc;border:1px solid #dadff0;border-left:3px solid #a88bdc;padding:17px 20px;border-radius:0 7px 7px 0;margin:24px 0;color:#5b6583}.docs-divider{border:0;height:1px;background:var(--border);margin:32px 0}.table-responsive{overflow-x:auto;border:1px solid var(--border);border-radius:7px;margin:24px 0}.docs-table{width:100%;border-collapse:collapse;text-align:left;font-size:12px}.docs-table th,.docs-table td{padding:12px 16px;border-bottom:1px solid var(--border)}.docs-table th{background:#edf0fa;font-weight:500;color:#38485c}.docs-table td{color:#5d6b7a}.docs-table tr:last-child td{border-bottom:0}.docs-table tr:hover td{background:#f2f5fc}.code-wrapper{background:var(--code-bg);border:1px solid var(--code-border);border-radius:9px;margin:24px 0;overflow:hidden;box-shadow:0 6px 20px #31431e03}.code-header{display:flex;justify-content:space-between;align-items:center;background:#edf1fa;padding:9px 16px;font:9px var(--font-mono);color:#697c90;border-bottom:1px solid var(--code-border);text-transform:uppercase;letter-spacing:1px}.copy-code{background:transparent;border:1px solid #d3daeb;border-radius:20px;padding:4px 10px;font:9px var(--font-sans);color:#5b6590;cursor:pointer}.copy-code:hover{background:#e2dcf8}pre{padding:22px;overflow-x:auto;font:12px/1.9 var(--font-mono);color:#3c5268}code{font-family:var(--font-mono);font-size:.9em}pre code{font-size:inherit}p code,td code,li code,.docs-ordered-item code{background:#edf1fa;border:1px solid #dce3ef;padding:2px 5px;border-radius:4px;color:#5d4c9d;overflow-wrap:anywhere}.site-footer{width:85%;max-width:1440px;border:1px solid var(--border);padding:25px;margin:auto;text-align:center;font-size:9px;color:var(--text-dim)}.mobile-nav-toggle{display:none}strong{font-weight:600;color:#283644}
@media(max-width:1100px){.docs-layout,.site-footer{width:94%}.docs-sidebar{width:220px;padding:25px 14px}.docs-content{padding:40px 5%}h1.docs-heading{font-size:40px}}
@media(max-width:700px){.site-header{min-width:0;width:94%;margin-bottom:20px;gap:12px;padding:8px 12px 8px 16px;height:50px}.brand-group{gap:10px}.brand-group img{width:68px;height:25px}.brand-badge{font-size:8px;padding-left:10px}.header-links{gap:14px}.header-link{font-size:9px}.header-link:first-child{display:none}.header-link:last-child{padding:6px 12px}.docs-layout{flex-direction:column}.docs-sidebar{width:100%;height:auto;position:relative;top:0;padding:16px;border-right:0;border-bottom:1px solid var(--border)}.mobile-nav-toggle{display:flex;justify-content:space-between;width:100%;background:transparent;border:0;color:#5f4b8b;font:11px var(--font-sans);padding:4px;cursor:pointer}.sidebar-body{display:none;margin-top:18px}.docs-sidebar.open .sidebar-body{display:block}.sidebar-panels,.sidebar-caption{display:none}.search-box{margin-bottom:18px}.nav-list{display:grid;grid-template-columns:1fr 1fr;gap:3px}.nav-item{font-size:10px}.nav-section-title{font-size:8px}.docs-content{padding:30px 24px 50px}.docs-eyebrow{font-size:8px}h1.docs-heading{font-size:35px}h2.docs-heading{font-size:22px}.docs-p,.docs-list,.docs-ordered-item{font-size:12px}.docs-content>h1+.docs-p{font-size:14px}pre{font-size:11px;padding:17px}.anchor-link{right:calc(100% + 5px)}.docs-table{font-size:11px}.site-footer{font-size:8px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important}}

    /* Experimental design — shared typography, gradient and straight-edged navigation. */
    .site-header{top:0;width:100%;min-width:0;max-width:none;height:86px;margin:0;padding:0 38px;border:0;border-bottom:1px solid #d7dfea;border-radius:0;box-shadow:none;background:linear-gradient(105deg,#ffedcd,#eee2f5 40%,#d8e7ff 70%,#bce8ff);color:#202526}
    .brand-group{color:#202526}.brand-group img{filter:none;width:100px;height:37px}.brand-badge{color:#6e6289;border-color:#b7adc7;font-size:9px}.header-links{gap:28px}.header-link{color:#354653;font-size:12px}.header-link:hover{color:#7951d7}.header-link:last-child{background:#252c2c;color:white;border-radius:0;padding:12px 20px}
    .docs-layout{width:100%;max-width:none;min-height:calc(100vh - 150px);border:0}.docs-sidebar{width:275px;top:86px;height:calc(100vh - 86px);padding:32px 24px;background:#f6f8fc}.docs-content{max-width:1160px;padding:48px 6% 80px}.docs-content h1{font-weight:400;font-size:50px;letter-spacing:-2px}.docs-heading{font-weight:400}.docs-content h2{font-size:27px;letter-spacing:-.8px}.nav-item{font-size:12px;border-radius:3px}.nav-item.active{border-left:3px solid #ad95e6}.search-input{border-radius:3px;padding:12px;font-size:12px}.sidebar-caption{font:8px var(--font-mono);letter-spacing:.5px;padding:5px 0}.sidebar-panels{position:relative;isolation:isolate;overflow:hidden;height:100px;margin:30px 0 12px;background:linear-gradient(100deg,#ffdc9f,#c2b4f7 48%,#69bafa)}.sidebar-panels i{position:absolute;width:42%;height:90px;top:-35px;left:-10%;background:linear-gradient(120deg,#ffffffaa,#ffffff33);transform:skewY(21deg)}.sidebar-panels i:nth-child(2){left:30%;top:-20px}.sidebar-panels i:nth-child(3){left:70%;top:-5px}.code-wrapper{border-radius:4px;box-shadow:0 5px 18px #3b558006}.copy-code{border-radius:2px;background:#f7f8ff}.docs-callout{border-radius:0 3px 3px 0}.docs-table th{background:linear-gradient(100deg,#f6eee4,#efeafa 50%,#e9f2fc)}.site-footer{width:100%;max-width:none;background:linear-gradient(105deg,#ffedcd,#e9ddfa 46%,#d0eaff);border-inline:0;font-size:10px;padding:25px 38px;color:#56667a}
    @media(min-width:1700px){.docs-sidebar{width:300px}.docs-content{padding-left:7%}}
    @media(max-width:1100px){.docs-layout,.site-footer{width:100%}.docs-sidebar{width:235px;padding:24px 17px}.docs-content{padding:40px 5%}}
    @media(max-width:700px){.site-header{width:100%;margin:0;height:72px;padding:0 20px;gap:15px}.brand-group img{width:78px;height:29px}.header-links{gap:15px}.header-link{font-size:10px}.header-link:first-child{display:none}.header-link:last-child{padding:10px 13px}.brand-badge{font-size:8px}.docs-sidebar{width:100%;height:auto;top:0;padding:18px 20px}.docs-content{padding:32px 25px 55px}.docs-content h1{font-size:38px;letter-spacing:-1.5px}.docs-content h2{font-size:23px}.nav-item{font-size:11px}.sidebar-panels{display:none}.sidebar-caption{display:none}.site-footer{padding:24px 20px;font-size:9px}}
  </style>
</head>
<body>
  <header class="site-header">
    <a href="/" class="brand-group" aria-label="Mantis home">
      <img src="assets/logos/mantislogo.png" alt="Mantis" width="80" height="30" />
      <span class="brand-badge">Docs</span>
    </a>
    <div class="header-links">
      <a href="/" class="header-link">Back to Mantis ↗</a>
      <a href="compare.html" class="header-link">Mantis vs Postman</a>
      <a href="https://github.com/amankoli09/Mantis" target="_blank" rel="noopener noreferrer" class="header-link">GitHub</a>
    </div>
  </header>

  <div class="docs-layout">
    <aside class="docs-sidebar">
      <button class="mobile-nav-toggle" aria-expanded="false" aria-controls="sidebar-body">Documentation <span>⌄</span></button>
      <div class="sidebar-body" id="sidebar-body">
      <div class="search-box">
        <input type="text" id="filter-input" class="search-input" placeholder="Filter pages..." aria-label="Filter documentation pages" />
      </div>
      <nav aria-label="Documentation Navigation">
        <div class="nav-section-title">Documentation</div>
        <ul id="nav-list" class="nav-list">
          ${navItems}
        </ul>
      </nav>
      <div class="sidebar-panels" aria-hidden="true"><i></i><i></i><i></i></div>
      <p class="sidebar-caption">FROM SOURCE CODE TO CONFIDENCE</p>
      </div>
    </aside>

    <main class="docs-content">
      <div class="docs-eyebrow">Mantis / Documentation</div>
      ${contentHtml}
    </main>
  </div>

  <footer class="site-footer">
    <p>Mantis Core &copy; 2026. Released under the MIT License. Evidence-backed API Model & Safety-first Contract Testing.</p>
  </footer>

  <script>
    const toggle = document.querySelector('.mobile-nav-toggle');
    toggle?.addEventListener('click', () => {
      const open = document.querySelector('.docs-sidebar').classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    document.querySelectorAll('.code-wrapper').forEach(wrapper => {
      const button = document.createElement('button');
      button.className = 'copy-code';
      button.textContent = 'Copy';
      button.setAttribute('aria-label', 'Copy code block');
      button.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(wrapper.querySelector('pre').textContent);
          button.textContent = 'Copied ✓';
          setTimeout(() => { button.textContent = 'Copy'; }, 1800);
        } catch { button.textContent = 'Select to copy'; }
      });
      wrapper.querySelector('.code-header').append(button);
    });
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
