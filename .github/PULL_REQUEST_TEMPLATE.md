## 📋 Description

Provide a clear and concise summary of the changes made and the motivation behind them.

Closes #<!-- Issue number if applicable -->

---

## 🔍 Validation Checklist

Please confirm that the following checks were performed prior to requesting review:

- [ ] **Tests & Validation**: All automated checks pass locally:
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm build`
  - `pnpm test`
- [ ] **Fixture-First Evidence**: If modifying AST extraction, diagnostic rules, or response oracles, added or updated minimal fixtures in `fixtures/` reproducing the behavior.
- [ ] **Design & Safety Implications**: Considered safety guards (Host Guard, DNS pinning, effect inference monotonicity, destructive test safeguards).
- [ ] **Documentation Updated**: If modifying CLI commands, configuration options, or rules:
  - Documentation updated or generated via `pnpm docs:generate` & `pnpm docs:build`.
  - Verified with `pnpm docs:check`.
- [ ] **No Secrets or PII**: Confirmed that no actual credentials, tokens, or customer data exist in code, tests, or fixtures.
- [ ] **No Unrelated Changes**: PR is focused solely on this task without accidental format noise or tangential changes.
- [ ] **Security-Sensitive Review**: Any changes impacting HTTP request dispatch or file system access have been reviewed for safety.
- [ ] **Generated Files Refreshed**: Committed generated files (e.g. references, schemas) match current source code.
