# Mantis CI/CD Integration Guide

Mantis is engineered for zero-friction integration with modern continuous integration pipelines. It provides deterministic exit codes, JSON and HTML reporting, and diff modes for pull request regression checking.

---

## 1. Exit Code Reference

Mantis CLI commands (`scan`, `test`, `report`, `diff`) return predictable UNIX exit codes:

| Exit Code | Meaning | Typical Causes |
| :---: | :--- | :--- |
| **`0`** | **Success / Clean** | All tests passed, no policy violations, or clean diff. |
| **`1`** | **Findings / Policy Violation** | Test assertions failed, security oracle violations detected, or regressions found during `mantis diff`. |
| **`2`** | **Configuration / Usage Error** | Missing configuration file, invalid CLI flags, unreadable files, or unreachable target URL. |
| **`3`** | **Internal Error** | Unhandled runtime exception or internal crash. |

---

## 2. GitHub Actions Integration

Mantis provides an official composite GitHub Action (`action.yml`) that runs static API analysis, ref diffing, and optional contract testing directly within your pull request lifecycle.

Results are reported across three native surfaces:
1. **Single in-place PR comment** marked with `<!-- mantis-report -->` (updated on subsequent pushes without comment noise).
2. **Inline GitHub workflow annotations** on source lines with risk flags (`::error` and `::warning`), capped at 10 to respect GitHub step annotation limits.
3. **GitHub Job Summary** (`$GITHUB_STEP_SUMMARY`) providing a persistent markdown breakdown in the GitHub Actions UI.

---

### 2.1 Security Best Practices: Use `pull_request`, Never `pull_request_target`

> [!CAUTION]
> **Security Warning: Do NOT use `pull_request_target` with Mantis or any static code analysis workflow.**
>
> The `pull_request_target` event runs in the context of the repository's base branch and possesses elevated repository read/write tokens and access to secrets. If untrusted code from a public fork PR is checked out under `pull_request_target`, malicious actors can exfiltrate repository secrets or compromise the build pipeline.
>
> Mantis workflows must always use the standard `pull_request` event:
> ```yaml
> on:
>   pull_request:
>     branches: [main]
> ```

---

### 2.2 Fork Pull Request Handling & Permissions

When a pull request originates from a fork, GitHub automatically restricts the default `GITHUB_TOKEN` to read-only permissions and omits repository secrets.

- **Automatic Fork Detection**: Mantis detects fork pull requests (`github.event.pull_request.head.repo.fork == true`) and skips write API calls to the PR comment endpoint.
- **Graceful Fallback**: The complete Markdown report is written to the GitHub Actions Job Summary (`$GITHUB_STEP_SUMMARY`) and inline annotations are emitted on lines modified in the PR without failing the workflow or leaking tokens.
- **Minimum Token Permissions**: For internal non-fork PRs to post/update comments, the workflow requires `contents: read` and `pull-requests: write`.

---

### 2.3 Ready-to-Copy Workflow Recipes

#### Recipe 1: API Diff Only on Pull Request

Runs static scanning and diffs the PR changes against the base branch, failing if breaking changes or security regressions are introduced:

```yaml
name: Mantis API Review
on:
  pull_request:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  api-diff:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout PR Branch
        uses: actions/checkout@v4
        with:
          fetch-depth: 0 # Required for base-ref git diff comparison

      - name: Run Mantis PR Review
        uses: amankoli09/Mantis@v0.1.0
        with:
          base-ref: ${{ github.base_ref }}
          fail-on: breaking
          comment: 'true'
          annotations: 'true'
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

---

#### Recipe 2: Scan + Contract Test Against Ephemeral Service

Starts your backend server in the workflow container and runs Mantis runtime contract tests alongside static PR diffing:

```yaml
name: Mantis API Diff & Contract Test
on:
  pull_request:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  api-review-and-test:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout PR Branch
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: 'npm'

      - name: Install Dependencies
        run: npm ci

      - name: Start Ephemeral Backend Server
        run: |
          npm start &
          npx --yes wait-on http://127.0.0.1:3000/health --timeout 30000

      - name: Run Mantis Action with Contract Testing
        uses: amankoli09/Mantis@v0.1.0
        with:
          base-ref: ${{ github.base_ref }}
          test-url: 'http://127.0.0.1:3000'
          fail-on: warning
          comment: 'true'
          annotations: 'true'
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

---

#### Recipe 3: Local Build Before Publication (Monorepo / In-Tree Action)

Uses the in-repository action directly before publishing the package to npm:

```yaml
name: Mantis In-Tree Action Check
on:
  pull_request:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  in-tree-review:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout Repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Setup Node.js & Corepack
        uses: actions/setup-node@v4
        with:
          node-version: 22

      - name: Enable Corepack & Install
        run: |
          corepack enable
          corepack pnpm install --frozen-lockfile

      - name: Build Mantis Packages Locally
        run: corepack pnpm run build

      - name: Run In-Tree Action
        uses: ./
        with:
          base-ref: ${{ github.base_ref }}
          path: '.'
          fail-on: security
          comment: 'true'
          annotations: 'true'
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

---

## 3. Action Input Reference

| Input | Description | Default |
| :--- | :--- | :--- |
| `path` | Path to target backend application directory | `.` |
| `base-ref` | Base Git reference to compare against | `${{ github.base_ref \|\| github.event.pull_request.base.ref \|\| 'main' }}` |
| `fail-on` | Failure threshold for exit code 1 (`breaking`, `security`, `reliability`, `error`, `warning`) | `""` |
| `comment` | Whether to post or update the single in-place PR comment | `true` |
| `annotations` | Whether to emit workflow inline annotations on modified route lines | `true` |
| `sarif` | Output filepath to generate SARIF v2.1.0 report (note: the action generates the SARIF file locally; upload to GitHub Code Scanning is performed via `github/codeql-action/upload-sarif`) | `""` |
| `test-url` | Target API base URL for runtime testing (e.g. `http://127.0.0.1:3000`) | `""` |
| `version` | Pinned version of Mantis CLI packages to run | `0.1.0` |
| `github-token` | GitHub token for PR comment API calls | `${{ github.token }}` |

### 3.1 SARIF 2.1.0 Export and GitHub Code Scanning

Mantis natively supports the OASIS SARIF 2.1.0 standard (`--sarif <file>`) across `mantis scan`, `mantis test`, and `mantis diff`.

#### Severity Level Mapping

Findings and diagnostics map deterministically between Mantis and SARIF severity levels:

| Mantis Severity | SARIF 2.1.0 Level | GitHub Code Scanning UI |
| :---: | :---: | :--- |
| `error` | `error` | High severity alert (red badge, blocks PR if configured in branch protection) |
| `warning` | `warning` | Medium severity alert (yellow badge) |
| `info` | `note` | Low / informational alert (blue badge) |

#### CLI Usage Examples

```bash
# Export static AST scan diagnostics
mantis scan . --sarif scan-results.sarif

# Export runtime contract test findings (supports dry-run and live tests)
mantis test . --base-url http://127.0.0.1:3000 --sarif test-results.sarif

# Export API surface diff risk flags (MT-D001 through MT-D005)
mantis diff main HEAD --sarif diff-results.sarif
```

#### Uploading Generated SARIF Reports to GitHub Code Scanning

Upload the generated SARIF artifact to GitHub Code Scanning using the official CodeQL action:

```yaml
name: Mantis Security Scan

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  contents: read
  security-events: write

jobs:
  mantis-scan:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 22

      - name: Install dependencies
        run: npm ci

      - name: Run Mantis Scan with SARIF Export
        run: |
          npx --yes --package @amankoli09/mantis@alpha -- mantis scan . --sarif mantis.sarif

      - name: Upload SARIF to GitHub Code Scanning
        if: always()
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: 'mantis.sarif'
          category: 'mantis-scan'
```

---

## 4. GitLab CI Recipe

```yaml
stages:
  - test

mantis_test:
  stage: test
  image: node:22
  before_script:
    - npm install -g @amankoli09/mantis@alpha
  script:
    - npm run start &
    - sleep 3
    - mantis test . --base-url http://127.0.0.1:3000 --html --out report.html
  artifacts:
    when: always
    paths:
      - report.html
```
