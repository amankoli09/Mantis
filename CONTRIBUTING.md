# Contributing to Mantis

Thank you for your interest in contributing to Mantis! Mantis is a security-adjacent, static-first API contract testing and vulnerability scanner for Node.js and Express.

Because Mantis is designed to find security vulnerabilities and contract drifts without risking customer infrastructure or introducing false-positive fatigue, we follow a rigorous, quality-focused development process.

---

## 🛠 Prerequisites

- **Node.js**: `v20.0.0` or higher (Node 20, 22, and 24 are actively supported and validated in CI).
- **Corepack / pnpm**: We use `pnpm` (v11 or v12) managed via `corepack`.
- **Git**: Basic Git workflow understanding.

### Installation

Clone the repository and install all workspace dependencies:

```bash
git clone https://github.com/amankoli1206/Mantis.git
cd Mantis
corepack enable
pnpm install --frozen-lockfile
```

---

## 🏗 Core Principles

### 1. Fixture-First Development
Before writing or modifying an AST extractor, oracle, or rule:
1. **Reproduce the behavior first** with a minimal Express fixture in `fixtures/` or an inline test case.
2. Verify how Mantis currently parses or evaluates the fixture.
3. Write your implementation changes until the fixture passes as expected.
4. Add or update golden validation tests to guard against regressions.

### 2. Design-First Changes
Safety and determinism are paramount in Mantis.
- If introducing a new rule, diagnostic code, or significant behavior change, explain the intended behavior and safety implications first.
- For architectural decisions or data model evolutions, propose an Architecture Decision Record (ADR) under `docs/decisions/`.

### 3. Proposing a New Check or Oracle Rule
When proposing a new response oracle or static diagnostic rule:
- **Motivating example**: Provide real-world code showing why the rule is necessary.
- **Expected findings**: State the exact rule ID, severity (`error`, `warning`, `info`), and evidence format.
- **False-positive considerations**: Analyze potential false positives and explain how the rule maintains high precision (or uses confidence thresholds / suppressions).
- **Automated tests**: Include positive tests (finding detected) and negative tests (clean code not flagged).

---

## 🧪 Verification Commands

Always run the full suite of local checks before submitting a pull request:

```bash
# 1. Check code quality & styling
pnpm lint

# 2. Typecheck across all workspace packages
pnpm typecheck

# 3. Build packages and frontend
pnpm build

# 4. Run full Vitest test suite
pnpm test

# 5. Check documentation freshness, links, and quickstart commands
pnpm docs:check

# 6. Verify packaging smoke test
pnpm pack:smoke

# 7. Check branding and secret leak prevention
pnpm check:branding
pnpm check:secrets
```

---

## 📬 Submitting a Pull Request

1. **Create a topic branch**: `git checkout -b feat/your-feature-name` or `fix/your-fix-name`.
2. **Keep PRs focused**: Avoid bundling unrelated refactorings or cosmetic changes with functional fixes.
3. **Never include secrets**: Double-check that no real API keys, tokens, or production URLs are in code, tests, or commit history.
4. **Fill out the Pull Request template**: Document the testing performed and evidence of verification.
5. **Update documentation**: If changing CLI flags, configuration schemas, or rules, regenerate docs with `pnpm docs:generate` and build with `pnpm docs:build`.
