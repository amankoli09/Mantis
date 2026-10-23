# Baselines and Suppressions

When introducing Mantis to a legacy backend codebase, running a comprehensive static scan and runtime test suite can surface dozens of pre-existing issues: unhandled `5xx` errors on invalid inputs, missing authentication on legacy endpoints, or debug stack trace leaks.

If Mantis immediately fails your continuous integration (CI) pipeline on day one, teams are forced to either block critical releases or abandon automated contract testing.

Mantis solves this with **Baselines and Suppressions**: snapshot today's accepted findings so your team adopts Mantis in one command and CI fails strictly on new problems.

---

## The 5-Step Adoption Flow

Adopting Mantis on a legacy codebase requires only five straightforward steps:

### Step 1: Install Mantis and Initialize Configuration

Install Mantis in your backend repository and generate a starter configuration file:

```bash
pnpm add -D mantis
pnpm mantis init
```

This creates `mantis.config.json` with safe defaults (`read` effects permitted, local host guard active). Set your development or test server URL:

```json
{
  "$schema": "https://raw.githubusercontent.com/amankoli09/Mantis/main/packages/runner/config.schema.json",
  "baseUrl": "http://127.0.0.1:3000",
  "allowedEffects": ["read"]
}
```

### Step 2: Run Initial Scan and Test to Discover Existing State

Inspect your codebase AST and execute live oracles to discover the current state:

```bash
# 1. Static AST extraction
pnpm mantis scan .

# 2. Runtime oracle execution
pnpm mantis test . --base-url http://127.0.0.1:3000
```

If your legacy service has existing bugs or contract discrepancies, `mantis test` will report them and exit with code `1`.

### Step 3: Capture Today's Baseline in One Command

Snapshot the existing findings into a deterministic baseline file:

```bash
pnpm mantis baseline create --base-url http://127.0.0.1:3000
```

This analyzes the findings and AST diagnostics, computes stable fingerprints, and writes `.mantis/baseline.json`.

Running `mantis test` now passes with exit code `0`:

```bash
pnpm mantis test . --base-url http://127.0.0.1:3000
# Output:
# Executing test cases...
# Summary: 12 tests | ✓ 12 Passed | ✕ 0 Failed
# ℹ 4 finding(s) suppressed by baseline (run with --no-baseline to report all).
```

### Step 4: Commit Baseline and Enforce Zero Regressions in CI

Commit the generated baseline file to version control alongside your repository code:

```bash
git add .mantis/baseline.json mantis.config.json
git commit -m "chore: adopt Mantis baseline"
```

In your GitHub Actions or CI pipeline, run:

```yaml
- name: Run Mantis Contract Tests
  run: pnpm mantis test . --base-url http://127.0.0.1:3000
```

**CI Behavior**:
- **Existing baselined findings** do not fail the build.
- **Any new bug or regression** introduced in a pull request immediately fails CI with exit code `1`.

### Step 5: Maintain Baseline with Suppressions & Pruning

As your team remediates legacy technical debt:

#### 1. Prune Resolved Findings
When a baselined finding is fixed, `mantis test` automatically notifies you:
```
⚠ Stale baseline entries (1 fixed, remove from baseline):
    - [no-stack-trace-leak] GET /api/debug
  Run "mantis baseline prune" to update .mantis/baseline.json.
```

Run `mantis baseline prune` to clean `.mantis/baseline.json`:
```bash
pnpm mantis baseline prune --base-url http://127.0.0.1:3000
# Output:
# Pruned 1 stale finding(s) from .mantis/baseline.json (3 finding(s) retained).
```

#### 2. Intentional Exceptions (Suppressions in Config)
For deliberate architectural choices or temporary exemptions, declare suppressions in `mantis.config.json`:

```json
{
  "baseUrl": "http://127.0.0.1:3000",
  "suppressions": [
    {
      "rule": "no-5xx-on-bad-input",
      "endpoint": "POST /api/legacy/xml-import",
      "reason": "Legacy XML parser throws 500 on malformed input; migration planned for Q4",
      "expires": "2026-12-31"
    }
  ],
  "public": [
    {
      "endpoint": "GET /api/health",
      "reason": "Public load balancer probe intentionally requires no authentication"
    }
  ]
}
```

- **`reason` (Required)**: Every suppression must document a rationale. Omitting `reason` triggers an immediate configuration error.
- **`expires` (Optional ISO date)**: When the expiration date passes, Mantis fails loudly to prevent forgotten exemptions.
- **`public`**: Excludes intended-public endpoints from the `auth-enforced` security finding.

#### 3. Complete Audit Mode
To inspect all findings (including baselined issues), pass `--no-baseline`:

```bash
pnpm mantis test . --no-baseline
pnpm mantis scan . --no-baseline
```

---

## Fingerprint Stability Design

Mantis finding fingerprints are calculated via `computeFindingFingerprint` from:
1. `ruleId`: Invariant rule (e.g. `auth-enforced`, `no-stack-trace-leak`).
2. `endpointId`: HTTP route contract (e.g. `GET /api/users`).
3. `evidenceHash`: Normalized request/response hash.

### Key Invariants
- **Line Numbers Do Not Drift**: Line numbers and file paths are excluded from fingerprint computation. Adding 50 lines of code or comments above a handler keeps the fingerprint byte-identical.
- **Cross-Machine Stability**: Normalized paths prevent divergence across macOS, Linux, and CI environments.
- **Handler Renames & Moves**: Moving a handler to another file or renaming a function retains the same endpoint contract and evidence, preserving the baseline entry.
- **Deterministic Files**: Keys and entries in `.mantis/baseline.json` are sorted alphabetically, ensuring two consecutive runs produce byte-identical files with zero git churn.

For the full architectural specification, see [ADR 0010](decisions/0010-baseline-fingerprint-and-suppression-design.md).
