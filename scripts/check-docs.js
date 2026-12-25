#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import process from 'node:process';
import console from 'node:console';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  generateCliReference,
  generateConfigReference,
  generateFindingsAndRulesReference,
} from './generate-docs.js';
import { buildDocs, DOCS_PAGES } from './build-docs.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const cliPath = path.resolve(repoRoot, 'packages/cli/dist/index.js');
const generatedDir = path.resolve(repoRoot, 'docs/generated');
const distDir = path.resolve(repoRoot, 'docs/dist');

console.log(
  '[docs:check] Verifying documentation, generated references, links, and quick start commands...',
);

if (!fs.existsSync(cliPath)) {
  console.error(`Error: Compiled CLI not found at ${cliPath}. Run "pnpm build" first.`);
  process.exit(1);
}

function runMantis(args, cwd) {
  try {
    const output = execFileSync(process.execPath, [cliPath, ...args], {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    });
    return { status: 0, output };
  } catch (err) {
    const stdout = err.stdout?.toString() || '';
    const stderr = err.stderr?.toString() || '';
    return {
      status: err.status ?? 1,
      output: stdout + '\n' + stderr,
      error: err,
    };
  }
}

// ---------------------------------------------------------------------------
// 1. Freshness Check: Verify committed generated references are up-to-date
// ---------------------------------------------------------------------------
console.log('1. Checking freshness of committed generated reference documents:');

const referenceChecks = [
  {
    name: 'CLI Reference',
    file: path.join(generatedDir, 'cli-reference.md'),
    generate: generateCliReference,
  },
  {
    name: 'Configuration Reference',
    file: path.join(generatedDir, 'config-reference.md'),
    generate: generateConfigReference,
  },
  {
    name: 'Findings and Rule Reference',
    file: path.join(generatedDir, 'findings-and-rules-reference.md'),
    generate: generateFindingsAndRulesReference,
  },
];

for (const ref of referenceChecks) {
  if (!fs.existsSync(ref.file)) {
    console.error(
      `  ✗ Stale generated reference: file "${ref.file}" does not exist. Run "node scripts/generate-docs.js".`,
    );
    process.exit(1);
  }
  const committedContent = fs.readFileSync(ref.file, 'utf-8');
  const expectedContent = ref.generate();
  if (committedContent !== expectedContent) {
    console.error(
      `  ✗ Stale generated reference: "${ref.name}" in ${ref.file} has drifted from source of truth!`,
    );
    console.error(
      '    Please run "node scripts/generate-docs.js" and commit the updated references.',
    );
    process.exit(1);
  }
  console.log(`  ✓ ${ref.name} is up to date with codebase source of truth`);
}

// ---------------------------------------------------------------------------
// 2. Build Documentation Website
// ---------------------------------------------------------------------------
console.log('2. Building documentation site:');
try {
  buildDocs(distDir);
  console.log('  ✓ Documentation site built successfully');
} catch (err) {
  console.error('  ✗ Documentation site build failed:', err.message);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 3. Link & Anchor Validation Across Built HTML Pages
// ---------------------------------------------------------------------------
console.log('3. Validating internal links and anchor integrity in built documentation pages:');

const pageHeadingsMap = new Map();

// First pass: collect all heading IDs per page
for (const page of DOCS_PAGES) {
  const htmlFile = page.slug === 'index' ? 'index.html' : `${page.slug}.html`;
  const filePath = path.join(distDir, htmlFile);
  if (!fs.existsSync(filePath)) {
    console.error(`  ✗ Built page missing: ${filePath}`);
    process.exit(1);
  }
  const html = fs.readFileSync(filePath, 'utf-8');
  const ids = new Set();
  const idMatches = html.matchAll(/id="([^"]+)"/g);
  for (const m of idMatches) {
    ids.add(m[1]);
  }
  pageHeadingsMap.set(htmlFile, ids);
}

// Second pass: validate internal links and anchor references
let linkErrors = 0;
for (const page of DOCS_PAGES) {
  const htmlFile = page.slug === 'index' ? 'index.html' : `${page.slug}.html`;
  const filePath = path.join(distDir, htmlFile);
  const html = fs.readFileSync(filePath, 'utf-8');

  // Match href="something"
  const hrefMatches = html.matchAll(/href="([^"]+)"/g);
  for (const match of hrefMatches) {
    const href = match[1];

    // Skip external URLs, mailto, javascript
    if (
      href.startsWith('http://') ||
      href.startsWith('https://') ||
      href.startsWith('mailto:') ||
      href.startsWith('javascript:')
    ) {
      continue;
    }

    // The website homepage is outside the generated documentation pages.
    if (href === '/') {
      const homepage = path.join(repoRoot, 'frontend/src/app/page.tsx');

      if (!fs.existsSync(homepage)) {
        console.error(`  ✗ Broken homepage link on ${htmlFile}: frontend homepage not found`);
        linkErrors++;
      }

      continue;
    }

    // Asset file (e.g. /assets/logos/mantislogo.png or assets/...)
    if (href.startsWith('/assets/') || href.startsWith('assets/')) {
      const cleanHref = href.startsWith('/') ? href.slice(1) : href;
      const frontendAsset = path.join(repoRoot, 'frontend/public', cleanHref);
      const distAsset = path.join(distDir, cleanHref);
      if (!fs.existsSync(frontendAsset) && !fs.existsSync(distAsset)) {
        console.error(`  ✗ Broken asset link on ${htmlFile}: "${href}" not found`);
        linkErrors++;
      }
      continue;
    }

    // Anchor on same page: #anchor
    if (href.startsWith('#')) {
      const anchor = href.slice(1);
      const pageIds = pageHeadingsMap.get(htmlFile);
      if (!pageIds || !pageIds.has(anchor)) {
        console.error(`  ✗ Broken anchor on ${htmlFile}: href="${href}" not found on page`);
        linkErrors++;
      }
      continue;
    }

    // Relative page link: other-page.html or other-page.html#anchor
    const [targetPage, anchor] = href.split('#');
    if (!pageHeadingsMap.has(targetPage)) {
      console.error(
        `  ✗ Broken internal link on ${htmlFile}: target file "${targetPage}" does not exist in built docs`,
      );
      linkErrors++;
      continue;
    }

    if (anchor) {
      const targetIds = pageHeadingsMap.get(targetPage);
      if (!targetIds || !targetIds.has(anchor)) {
        console.error(
          `  ✗ Broken anchor link on ${htmlFile}: "${href}" (anchor #${anchor} missing in ${targetPage})`,
        );
        linkErrors++;
      }
    }
  }
}

if (linkErrors > 0) {
  console.error(
    `  ✗ Found ${linkErrors} broken internal links or anchors in built documentation pages.`,
  );
  process.exit(1);
}
console.log('  ✓ All internal documentation links and anchors are valid');

// Verify frontend/public/docs is synchronized with docs/dist
const frontendDocsDir = path.resolve(repoRoot, 'frontend/public/docs');
for (const page of DOCS_PAGES) {
  const htmlFile = page.slug === 'index' ? 'index.html' : `${page.slug}.html`;
  const distFile = path.join(distDir, htmlFile);
  const feFile = path.join(frontendDocsDir, htmlFile);
  if (!fs.existsSync(feFile)) {
    console.error(`  ✗ Deployed docs copy missing in frontend: ${feFile}`);
    process.exit(1);
  }
  const distContent = fs.readFileSync(distFile, 'utf-8');
  const feContent = fs.readFileSync(feFile, 'utf-8');
  if (distContent !== feContent) {
    console.error(`  ✗ Deployed docs drift: ${feFile} does not match ${distFile}. Run "node scripts/build-docs.js".`);
    process.exit(1);
  }
}
console.log('  ✓ Deployed frontend documentation copies are synchronized with docs/dist');

// ---------------------------------------------------------------------------
// 4. Validate Marketing Landing Page Documentation Link
// ---------------------------------------------------------------------------
console.log('4. Verifying landing page documentation links:');
const landingPagePath = path.resolve(repoRoot, 'frontend/src/app/page.tsx');
const landingPageContent = fs.readFileSync(landingPagePath, 'utf-8');

if (!landingPageContent.includes('/docs/')) {
  console.error('  ✗ Marketing landing page does not contain a link to /docs/');
  process.exit(1);
}
console.log('  ✓ Landing page contains valid link to documentation (/docs/)');

// ---------------------------------------------------------------------------
// 5. Verify Documented Commands (In-Repo & Stranger Workflow)
// ---------------------------------------------------------------------------
console.log('5. Testing documented in-repo commands:');

// Command: mantis scan ./fixtures/simple
console.log('  - Running: mantis scan ./fixtures/simple');
const repoScanResult = runMantis(['scan', './fixtures/simple'], repoRoot);
if (repoScanResult.status !== 0) {
  console.error('Failed: mantis scan ./fixtures/simple exited with code', repoScanResult.status);
  console.error(repoScanResult.output);
  process.exit(1);
}
if (!repoScanResult.output.includes('Endpoints') || !repoScanResult.output.includes('/health')) {
  console.error('Failed: unexpected output from scan command:\n', repoScanResult.output);
  process.exit(1);
}
console.log('    ✓ scan successful');

// Command: mantis test ./fixtures/simple --dry-run --base-url http://127.0.0.1:3000
console.log(
  '  - Running: mantis test ./fixtures/simple --dry-run --base-url http://127.0.0.1:3000',
);
const repoTestResult = runMantis(
  ['test', './fixtures/simple', '--dry-run', '--base-url', 'http://127.0.0.1:3000'],
  repoRoot,
);
if (repoTestResult.status !== 0) {
  console.error('Failed: mantis test --dry-run exited with code', repoTestResult.status);
  console.error(repoTestResult.output);
  process.exit(1);
}
if (
  !repoTestResult.output.includes('Dry-run mode') ||
  !repoTestResult.output.includes('0 network requests executed')
) {
  console.error('Failed: unexpected output from test dry-run:\n', repoTestResult.output);
  process.exit(1);
}
console.log('    ✓ test --dry-run successful');

// Command: mantis scan ./fixtures/simple --openapi --out <temp-file>
console.log('  - Running: mantis scan ./fixtures/simple --openapi --out <temp-file>');
const openapiTempFile = path.join(
  os.tmpdir(),
  `mantis-openapi-check-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
);

try {
  const openapiResult = runMantis(
    ['scan', './fixtures/simple', '--openapi', '--out', openapiTempFile],
    repoRoot,
  );
  if (openapiResult.status !== 0) {
    console.error('Failed: mantis scan --openapi exited with code', openapiResult.status);
    console.error(openapiResult.output);
    process.exit(1);
  }

  if (!fs.existsSync(openapiTempFile)) {
    console.error('Failed: OpenAPI output file was not created at', openapiTempFile);
    process.exit(1);
  }

  let spec;
  try {
    const rawContent = fs.readFileSync(openapiTempFile, 'utf-8');
    spec = JSON.parse(rawContent);
  } catch (err) {
    console.error('Failed: could not parse generated OpenAPI file as JSON:', err.message);
    process.exit(1);
  }

  if (!spec || typeof spec !== 'object') {
    console.error('Failed: OpenAPI spec is not an object');
    process.exit(1);
  }

  if (typeof spec.openapi !== 'string' || !spec.openapi.startsWith('3.0')) {
    console.error(`Failed: expected OpenAPI 3.0 version string, got: ${spec.openapi}`);
    process.exit(1);
  }

  if (!spec.paths || !spec.paths['/health']) {
    console.error('Failed: OpenAPI spec does not contain expected "/health" path');
    process.exit(1);
  }

  console.log('    ✓ scan --openapi --out <temp-file> verified with OpenAPI 3.0 spec & /health path');
} finally {
  if (fs.existsSync(openapiTempFile)) {
    try {
      fs.unlinkSync(openapiTempFile);
    } catch {
      // ignore cleanup errors
    }
  }
}

// Command: stranger workflow in isolated temp directory
console.log('6. Testing fresh-machine stranger workflow in an isolated temp directory:');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mantis-docs-check-'));

try {
  // Command in temp dir: mantis init
  console.log('  - Running: mantis init (in isolated temp directory)');
  const initResult = runMantis(['init'], tmpDir);
  if (initResult.status !== 0) {
    console.error('Failed: mantis init in temp directory exited with code', initResult.status);
    console.error(initResult.output);
    process.exit(1);
  }
  const configPath = path.join(tmpDir, 'mantis.config.json');
  if (!fs.existsSync(configPath)) {
    console.error('Failed: mantis.config.json was not created by mantis init');
    process.exit(1);
  }
  const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  if (!config.baseUrl || !Array.isArray(config.allowedEffects)) {
    console.error('Failed: mantis.config.json missing required schema fields');
    process.exit(1);
  }
  console.log('    ✓ init created valid mantis.config.json');

  // Set up minimal Express application in temp directory
  fs.writeFileSync(
    path.join(tmpDir, 'package.json'),
    JSON.stringify(
      {
        name: 'sample-express-app',
        version: '1.0.0',
        dependencies: {
          express: '^4.18.2',
        },
      },
      null,
      2,
    ),
  );

  fs.writeFileSync(
    path.join(tmpDir, 'app.js'),
    `const express = require('express');
const app = express();
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/items', (req, res) => {
  res.json([{ id: 1, name: 'Item 1' }]);
});

app.post('/api/items', (req, res) => {
  const name = req.body.name;
  res.status(201).json({ id: 2, name });
});

module.exports = app;
`,
  );

  // Command in temp dir: mantis scan .
  console.log('  - Running: mantis scan . (in isolated temp directory)');
  const scanResult = runMantis(['scan', '.'], tmpDir);
  if (scanResult.status !== 0) {
    console.error('Failed: mantis scan . in temp directory exited with code', scanResult.status);
    console.error(scanResult.output);
    process.exit(1);
  }
  if (!scanResult.output.includes('/health') || !scanResult.output.includes('/api/items')) {
    console.error('Failed: scan output missing expected endpoints:\n', scanResult.output);
    process.exit(1);
  }
  console.log('    ✓ scan . successfully extracted endpoints with provenance');

  // Command in temp dir: mantis test . --dry-run --base-url http://127.0.0.1:3000
  console.log('  - Running: mantis test . --dry-run --base-url http://127.0.0.1:3000');
  const testResult = runMantis(
    ['test', '.', '--dry-run', '--base-url', 'http://127.0.0.1:3000'],
    tmpDir,
  );
  if (testResult.status !== 0) {
    console.error(
      'Failed: mantis test . --dry-run in temp directory exited with code',
      testResult.status,
    );
    console.error(testResult.output);
    process.exit(1);
  }
  if (!testResult.output.includes('0 network requests executed')) {
    console.error('Failed: test dry-run output unexpected:\n', testResult.output);
    process.exit(1);
  }
  console.log('    ✓ test . --dry-run successfully planned test cases with 0 network requests');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(
  '✓ All documentation commands, generated references, link checks, and builds verified successfully.',
);
process.exit(0);
