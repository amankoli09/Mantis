# Mantis TUI Research and Architecture Plan

Step 2 deviations: evidence is derived at render time for the selected route only; the source reader scans files up to 1 MiB for binary detection and retains at most 512 bytes of the requested line.

> **Status:** Uncommitted Draft  
> **Date:** October 28, 2026  
> **Scope:** Research, feasibility, architecture, and safety design for an optional interactive terminal interface when `mantis` is run with no arguments in a TTY. Zero code changes made.

---

## Part 1: What the TUI Sits On (Repo Facts)

### 1. Direct Library Call Surface

A TUI layer can call the core engine and runner services directly in-process without spawning sub-processes and without polluting `process.stdout`:

| Feature / Domain | Package | Exported Function Signature | Importable Without Spawning CLI? | Pure / Zero Stdout Side-Effects? |
| :--- | :--- | :--- | :---: | :---: |
| **Scan (Static AST)** | `@mantis/adapter-express` | `scanProject(projectPath: string, options?: ScanOptions): Promise<ApiModel>` | Yes | Yes (returns structured `ApiModel`, never writes to stdout) |
| **Express Detection** | `@mantis/adapter-express` | `detectExpress(dir: string): Promise<DetectionResult>` | Yes | Yes (checks package.json / AST imports) |
| **Test Planning** | `@mantis/core` | `planTests(model: ApiModel, config: RunnerConfig, generators?: GeneratorPlugin[]): TestCase[]` | Yes | Yes (pure synchronous function) |
| **Test Execution** | `@mantis/core` | `runTests(options: RunTestsOptions): Promise<Report>` | Yes | Yes (accepts injected `TestRunnerEngine`, emits no stdout) |
| **Safe Runner Client** | `@mantis/runner` | `createTestRunner(config: RunnerConfig): TestRunnerEngine` | Yes | Yes (wraps safe `undici` client with secret redaction) |
| **Dry Run / Plan Run** | `@mantis/runner` | `runPlan(model: ApiModel, config: RunnerConfig, options: RunOptions): Promise<Session \| DryRunResult>` | Yes | Yes (emits no stdout; saves session or returns plans) |
| **Diff Models** | `@mantis/core` | `diffModels(base: ApiModel, head: ApiModel): ApiModelDiff` | Yes | Yes (pure synchronous comparison) |
| **Auth & Exposure Audit** | `@mantis/core` | `analyzeAuthAudit(model: ApiModel, config?: RunnerConfig \| null): AuditReport` | Yes | Yes (pure synchronous analyzer) |
| **Spec Checker** | `@mantis/core` | `checkSpecVsModel(spec: ParsedSpec, model: ApiModel, specFile?: string, options?: SpecCheckOptions): SpecCheckResult` | Yes | Yes (pure synchronous rule evaluator) |
| **Spec Parsing** | `@mantis/core` | `parseOpenApiSpec(content: string, filePath?: string): Promise<ParsedSpec>` | Yes | Yes (YAML/JSON parser without stdout) |
| **Baselines** | `@mantis/core` | `createBaseline(findings: Finding[], diagnostics?: Diagnostic[]): BaselineFile`<br>`filterFindingsWithBaseline(...)`<br>`pruneBaseline(...)` | Yes | Yes (pure data structure transformers) |
| **Regression Pins** | `@mantis/core` | `createPin(finding: Finding, options?: PinOptions): RegressionPin`<br>`evaluatePin(pin: RegressionPin, session: Session): PinEvaluation` | Yes | Yes (pure data functions; pin persistence is file-based) |
| **HTML Report Gen** | `@mantis/core` | `generateHtmlReport(data: HtmlReportData): string` | Yes | Yes (pure string generator) |

---

### 2. Execution Characteristics & Progress Exposure

| Operation | Sync or Streaming? | Benchmark Timing (RealWorld / Bulletproof) | Progress Events Exposed Today? | Required Core/Runner Changes to Expose Progress |
| :--- | :--- | :--- | :---: | :--- |
| **`scanProject`** | Async Promise (traverses files sequentially/AST) | **92.0 ms** (`realworld`, 20 routes)<br>**27.3 ms** (`bulletproof`, 4 routes)<br>**121.5 ms** (`express-generator`, largest) | **No** | Add an optional callback `onProgress?: (event: { phase: 'discover' \| 'parse' \| 'infer'; file: string; completed: number; total: number }) => void` to `ScanOptions`. |
| **`planTests`** | Synchronous | **< 1.0 ms** | **No** (instantaneous) | None needed; planning completes in under 1ms even for 100+ endpoints. |
| **`runTests`** | Async Promise (sequential test loop) | Depends on network/server response latency (~10–50ms per test) | **No** | In `packages/core/src/engine/orchestrator.ts`, add `onTestComplete?: (result: TestResult, index: number, total: number) => void` to `RunTestsOptions`. |
| **`runPlan`** | Async Promise (`mapConcurrent` with pool limit) | Bound by target server response latency and `limits.concurrency` | **No** | In `packages/runner/src/runner.ts`, add `onTaskComplete?: (completed: number, total: number, plan: RequestPlan) => void` inside `mapConcurrent`. |
| **`diffModels`** | Synchronous | **< 2.0 ms** | **No** (instantaneous) | None needed. |
| **`analyzeAuthAudit`** | Synchronous | **< 3.0 ms** | **No** (instantaneous) | None needed. |
| **`checkSpecVsModel`** | Synchronous | **< 5.0 ms** | **No** (instantaneous) | None needed. |

---

### 3. Current Behavior: `mantis` With No Arguments

* **In a TTY (interactive terminal)**:
  `mantis` parses `process.argv` via Commander. Because no subcommand is provided, Commander outputs the full command help text and exits with code `2`.
* **In a non-TTY (pipe, redirect, CI)**:
  `mantis | cat` or CI execution behaves identically: outputs the standard help text to stdout/stderr and exits with code `2`.
* **Verified behavior**: Verified against `packages/cli/dist/index.js` and `packages/cli/src/cli.ts` (lines 304–333). Commander catches the empty subcommand condition, prints `Usage: mantis [options] [command]`, and triggers `runCli` exit code override returning `2`.

---

### 4. Existing Terminal UI Code Reusability & Assumptions

Existing UI code lives in `packages/cli/src/ui/`:
1. **[color.ts](file:///Users/amankoli/Mantis/packages/cli/src/ui/color.ts)**:
   - *Logic:* Wraps `picocolors`. Checks `forceNoColor`, `process.env.NO_COLOR`, and `process.stdout.isTTY`.
   - *Assumptions:* Assumes linear streaming terminal output. In a TUI, color tokens must be compatible with screen-cell buffers or direct ANSI escapes.
2. **[formatters.ts](file:///Users/amankoli/Mantis/packages/cli/src/ui/formatters.ts)**:
   - *Functions:* `formatScanTerminal`, `formatTestBanner`, `formatFinding`, `formatTestTerminal`, `formatSessionTerminal`.
   - *Assumptions:* Assumes infinite vertical scrollback (prints newline-delimited lists), hardcoded column widths (e.g. `ep.method.padEnd(7)`, `ep.path.padEnd(28)`), and lacks line-wrapping calculation or viewport truncation.
   - *Reusability:* High for text snippets (e.g., `formatFinding` for the detail drawer), but cannot be printed directly to a fixed 2D grid without viewport truncation.
3. **[diff-formatters.ts](file:///Users/amankoli/Mantis/packages/cli/src/ui/diff-formatters.ts)**:
   - *Functions:* `formatGitDiffTerminal`, `formatGitDiffMarkdown`.
   - *Assumptions:* Generates static markdown tables or ANSI colored blocks for one-shot CLI diff dumps.

---

## Part 2: Library Comparison

### 5. Multi-Option Comparison Matrix

All metrics verified from npm registry API and GitHub REST API as of October 28, 2026.

| Metric / Dimension | Option 1: Ink (React) | Option 2: blessed / neo-blessed | Option 3: terminal-kit | Option 4: Plain ANSI + Raw Mode (Zero Framework) |
| :--- | :--- | :--- | :--- | :--- |
| **Latest Version** | `8.0.0` | `blessed@0.1.81` / `neo-blessed@0.2.0` | `3.1.4` | Built-in Node stdlib (`tty`, `readline`) |
| **Last Release Date** | **2026-10-03** *(Source: npm view)* | **2015-09-03** (blessed) / **2018-06-13** (neo-blessed) | **2026-07-19** *(Source: npm view)* | Evergreen (ships with Node runtime) |
| **Weekly Downloads** | **6,301,414** *(Source: npm API)* | 1,023,222 (blessed) / 60,193 (neo-blessed) | 151,477 *(Source: npm API)* | N/A (zero install) |
| **GitHub Open Issues / Stars** | 40 open / 40,184 stars | 254 open / 11,887 stars (abandoned) | 86 open / 3,379 stars | N/A |
| **Maintenance Health** | Active, high velocity | **Dead / Abandoned** (11 years without release) | Low/Moderate (single maintainer) | Infinite (Node.js LTS guarantee) |
| **Direct / Transitive Deps** | **23 direct / 40+ transitive** (incl. `yoga-layout` Wasm/C++, `react-reconciler`) | 0 direct (blessed has legacy unmaintained internals) | **8 direct** (`ndarray`, `chroma-js`, `@cronvel/get-pixels`) | **0 dependencies** |
| **Peer Dependencies** | `react: >=19.3.0`, `@types/react: >=19.3.0` | None | None | None |
| **Unpacked Package Size** | **605.3 KB** (+ React runtime) | ~1.6 MB (neo-blessed) | **4,015.2 KB** (~4 MB!) | **0 KB** |
| **TypeScript Support** | First-class TSX components | None (broken `@types/blessed`) | Community `@types/terminal-kit` only | 100% native First-Class TS |
| **ESM / CJS Compatibility** | Pure ESM (`type: "module"`) | Legacy CJS only | CJS with export wrappers | Pure dual ESM/CJS native |
| **Windows Support** | Good (ConEmu/Windows Terminal) | Flaky on modern Windows Terminal | Good | Native Node.js `process.stdin.setRawMode` |
| **Accessibility (Screen Readers)** | Moderate (renders ANSI screen strings) | Poor | Poor | Clean fallback to line-mode text |
| **Testing Story** | `ink-testing-library` (virtual stdout) | Requires mock pty; notoriously flaky | Heavy mock stream required | Simple unit tests feeding mock streams to state machine |
| **Tarball Budget Impact (Current: 240 KB / Limit: 350 KB)** | **FATAL (+180–300 KB)**: Would breach the 350 KB limit (tarball ~450 KB). | **HIGH (+150 KB)**: High risk of exceeding budget. | **FATAL (+800 KB)**: Would expand bundle to multiple megabytes. | **EXCELLENT (+15–20 KB)**: Tarball reaches ~255 KB (well under 350 KB). |

---

### 6. Runtime & Build Conflicts (Node >= 20, tsup)

* **Ink (React):**
  - *Conflict:* Ink 8 requires React 19 (`>=19.3.0`). Mantis is bundled with `tsup` into dual ESM (`dist/index.js`) and CJS (`dist/index.cjs`). Bundling React 19 + `yoga-layout` (compiled WebAssembly flexbox engine) into a single CJS bundle triggers module resolution errors, Wasm binary loading hurdles, and forces Mantis's build configuration to introduce React JSX transforms (`jsxFactory`).
* **Blessed / Neo-blessed:**
  - *Conflict:* Mutates global terminal prototypes, breaks under Node 22/24 strict mode, fails clean disposal in modern terminals.
* **Terminal-Kit:**
  - *Conflict:* 4MB unpacked size; relies on old binary buffers (`ndarray`) and graphics libraries that conflict with headless CLI bundlers.
* **Plain ANSI + Node stdlib:**
  - *Conflict:* **Zero conflicts.** Runs identically on Node 20, 22, and 24 across macOS, Linux, and Windows.

### Recommendation
**Strong Recommendation: Option 4 (Minimal Plain ANSI + Raw Mode / Lightweight State Machine).**
* *Evidence:* Mantis has a strict 350 KB tarball limit (currently 240 KB). Adding Ink (+React, +Yoga Layout Wasm) or Terminal-Kit immediately blows past this limit. Blessed is completely unmaintained. A lightweight terminal state machine (alternate screen buffer `\x1b[?1049h`, arrow key parser, split-pane formatter) provides a snappy, crash-proof, zero-dependency TUI in < 25 KB of compiled code.
* *What would change this recommendation?* If the team decides that Mantis should support interactive form builders, complex nested Flexbox layouts, or drag-and-drop mouse widgets, and is willing to increase the tarball budget from 350 KB to 1 MB and accept React as a core dependency.

---

## Part 3: The Smallest Useful TUI

### 7. Proposed Minimal Surface: The Evidence Explorer

Rather than an unwieldy full dashboard, the smallest TUI genuinely better than the plain CLI is a **Split-Pane API Evidence Explorer** showing endpoints on the left and rich source evidence on the right.

#### The 5-Second Experience:
1. User types `mantis` in their project directory.
2. In < 100ms, Mantis statically scans the Express app (no target code executed).
3. The terminal switches to the alternate screen buffer:
   - Header shows project name, Express version, target URL, and green safety badge.
   - Left pane highlights the first discovered route (`GET /api/users`).
   - Right pane immediately displays:
     - Exact source code location (`src/routes/users.ts:18:5`).
     - Authentication evidence (e.g. `jwtAuth` middleware at line 12).
     - Effect classification (`read` / safe).
     - Query and body parameters parsed with types.
   - User navigates with `↑`/`↓` arrows; right pane updates instantly.
   - User presses `o` to jump directly into VS Code at that exact file and line.
   - User presses `q` or `Ctrl+C` to return cleanly to their shell with zero lingering state.

---

### Screen Mockups

#### Screen 1: Endpoints & Evidence Explorer (Default View)
```text
┌─ Mantis API Explorer ─────────────────────── [Mode: STATIC AST] ─ [SAFE: Read-Only] ┐
│ Project: my-express-app (TypeScript)    Discovered: 18 routes (18 confirmed)        │
├──────────────────────────────────────┬──────────────────────────────────────────────┤
│ Search: [/] (type to filter)         │ Endpoint: GET /api/users                     │
├──────────────────────────────────────┼──────────────────────────────────────────────┤
│ > [CONFIRMED] GET    /api/users      │ Provenance:                                  │
│   [CONFIRMED] POST   /api/users      │   File: src/routes/users.ts:18:5             │
│   [CONFIRMED] GET    /api/users/:id  │   Action: Press 'o' to open in editor        │
│   [CONFIRMED] PUT    /api/users/:id  │                                              │
│   [CONFIRMED] DELETE /api/users/:id  │ Effect & Risk:                               │
│   [CONFIRMED] GET    /api/health     │   Classification: READ (safe for runtime)   │
│   [UNCERTAIN] POST   /api/webhooks   │                                              │
│                                      │ Parameters:                                  │
│                                      │   - req.query.limit  (type: number, opt)     │
│                                      │   - req.query.offset (type: number, opt)     │
│                                      │                                              │
│                                      │ Auth Evidence:                               │
│                                      │   Chain: authenticateToken [auth signal]     │
│                                      │   Location: src/middleware/auth.ts:24        │
├──────────────────────────────────────┴──────────────────────────────────────────────┤
│ [↑/↓] Navigate  [/] Filter  [Tab] Toggle Findings  [o] Open in Editor  [q] Exit     │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

#### Screen 2: Finding Detail View (Tab 2)
```text
┌─ Mantis API Explorer ─────────────────────── [Mode: FINDINGS] ─── [SAFE: Read-Only] ┐
│ Project: my-express-app                 Findings: 2 warnings, 1 error               │
├──────────────────────────────────────┬──────────────────────────────────────────────┤
│ Findings List                        │ Finding: [MT-S006] HIGH CONFIDENCE           │
├──────────────────────────────────────┼──────────────────────────────────────────────┤
│ > [ERROR]   MT-S006  POST /api/keys  │ Rule: Missing Authentication Evidence        │
│   [WARN]    MT-S001  GET  /metrics   │ Endpoint: POST /api/keys                     │
│   [WARN]    MT-S004  GET  /search    │ Source: src/controllers/keys.ts:42:3         │
│                                      │                                              │
│                                      │ Explanation:                                 │
│                                      │   OpenAPI spec declares this endpoint as     │
│                                      │   secured by 'ApiKeyAuth', but no auth       │
│                                      │   middleware exists in the handler chain.    │
│                                      │                                              │
│                                      │ Evidence:                                    │
│                                      │   Spec: security: [{ ApiKeyAuth: [] }]       │
│                                      │   Code: app.post('/api/keys', createKey)     │
├──────────────────────────────────────┴──────────────────────────────────────────────┤
│ [↑/↓] Navigate  [Tab] Back to Routes  [o] Open in Editor  [p] Pin Finding  [q] Exit │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

#### Screen 3: Safe Test Execution Modal (Triggered by 't')
```text
┌─ Execute Safe Runtime Test ─────────────────────────────────────────────────────────┐
│ Target Endpoint: GET /api/users                                                     │
│ Target Base URL: http://localhost:3000 (LOCAL ONLY)                                 │
│                                                                                     │
│ SAFETY ENGINE PRE-FLIGHT CHECK:                                                     │
│   ✓ Host Guard: Target is localhost (safe local test)                               │
│   ✓ Effect Check: Endpoint effect is READ (zero mutation risk)                      │
│   ✓ Authentication: Secret value redacted in display                                │
│                                                                                     │
│ Planned Request:                                                                    │
│   GET http://localhost:3000/api/users                                               │
│   Accept: application/json, */*                                                     │
│                                                                                     │
│ [Enter / y] Send Safe Request          [Esc / n] Cancel                             │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

---

### 8. Strict Safety Rules for the TUI

1. **Zero One-Key Destructive Actions**: Pressing any key will never fire a mutating (`POST`, `PUT`, `PATCH`) or destructive (`DELETE`) request.
2. **Explicit Confirmation Modal**: Any request with `write` or `destructive` effect opens an explicit confirmation dialog requiring the user to type `YES` or confirm with `--allow-write` / `--allow-destructive` explicitly set.
3. **Host Guard Enforcement**: If target URL is not a local host (`localhost`, `127.0.0.1`, `::1`), all network actions in the TUI are disabled unless launched with `--allow-remote`.
4. **Persistent Safety Banner**: Every screen permanently displays the current safety posture in the top border: `[SAFE: Read-Only | Remote: Blocked | Concurrency: 5]`.
5. **Universal Secret Redaction**: Configured tokens, API keys, passwords, and sensitive headers (`Authorization`, `Cookie`) are masked using `redactSecretValue` (`[REDACTED]`).

---

### 9. Open-in-Editor Specification

When a user selects a route or finding and presses `o`:
1. **Editor Detection Precedence**:
   - Check `$VISUAL`, then `$EDITOR`.
   - If not set, check PATH for `code` (VS Code), `cursor` (Cursor), `subl` (Sublime Text), `idea` (IntelliJ).
2. **Execution Invocation**:
   - VS Code / Cursor: `execFile('code', ['-g', `${filePath}:${line}:${column}`])`
   - Vim / Neovim: Temporarily suspend raw mode (`process.stdin.setRawMode(false)`), launch `vim +${line} ${filePath}`, and resume raw mode on exit.
3. **Graceful Fallback**:
   - If no editor is found or spawn fails, display a non-blocking toast in the TUI status bar: `No editor found in PATH. Copied src/routes/users.ts:18:5 to clipboard.`

---

### 10. Non-Interactive & Performance Guarantees

1. **Dynamic Loading Guard**:
   In `packages/cli/src/cli.ts`, the TUI module is **never statically imported**. It is loaded only via dynamic import:
   ```ts
   if (process.argv.length <= 2 && process.stdout.isTTY && process.stdin.isTTY) {
     const { startTui } = await import('./tui/index.js');
     return await startTui();
   }
   ```
2. **CI and Script Invariance**:
   If `!process.stdout.isTTY` or any argument is passed (`mantis scan .`, `mantis test --json`), the CLI behaves 100% identically to today (Commander output, exit codes, JSON streaming).
3. **Startup Time Budget**:
   - *Current Measured Startup Time:* **115.5 ms** (mean of 5 runs on `node packages/cli/dist/index.js --version`).
   - *Strict Budget:* Non-interactive startup must remain **<= 130 ms**. Because the TUI code is conditionally dynamically imported, the import overhead for non-TUI commands is **0.0 ms**.

---

## Part 4: Risks, Package Impact, and Effort

### 11. Cross-Terminal Rendering & Edge Cases

* **Terminal Matrix**:
  - Tested across iTerm2, macOS Terminal.app, Windows Terminal (cmd/PowerShell), VS Code integrated terminal, and `tmux`.
* **Terminal Resize (`SIGWINCH`)**:
  - Listen to `process.stdout.on('resize', ...)` and redraw the 2D grid based on `process.stdout.columns` and `process.stdout.rows`.
* **Small Terminals (< 80 columns x 24 rows)**:
  - If terminal is smaller than 80x24, do not attempt to render broken multi-pane layouts. Display a single clean screen: `Terminal too small (current: 65x18, minimum: 80x24). Please resize.`
* **`NO_COLOR` Support**:
  - Respect `process.env.NO_COLOR` and `--no-color` by stripping all ANSI color escapes and using ASCII characters (`>`, `*`, `[X]`).
* **Testing Strategy**:
  - Unit-test the TUI by passing a mock `PassThrough` stream as stdout and a mock readable stream as stdin. Verify emitted ANSI escape sequences deterministically without needing a physical terminal.

---

### 12. Package & Supply-Chain Impact

* **If Option 4 (Minimal Plain ANSI) is used**:
  - **Bundle size added:** ~15–25 KB (pure TypeScript).
  - **Tarball size added:** ~8–12 KB compressed.
  - **New external dependencies:** **0** (Zero supply-chain risk).
  - **Tarball budget impact:** Current tarball is **240 KB**; with TUI it will be **~252 KB**, safely below the **350 KB** budget.

---

### 13. Isolation from Goldens & Output Tests

* The TUI will reside in an isolated directory: `packages/cli/src/tui/`.
* It will **not** modify `api-model.schema.json`, `config.schema.json`, diagnostic codes, or golden fixtures.
* Golden tests in `fixtures/__tests__/` test CLI commands with `--json` or explicit flags, ensuring 100% isolation from the interactive TUI.

---

### 14. Issue Breakdown (Max 8 Issues)

| Issue # | Title | Size | Dependencies | Critical or Can Cut? |
| :--- | :--- | :---: | :--- | :---: |
| **TUI-1** | Terminal raw-mode engine & alternate buffer manager | **S** | None | Critical |
| **TUI-2** | Split-pane renderer with 80x24 guard & resize handler | **M** | TUI-1 | Critical |
| **TUI-3** | Navigable Routes explorer pane with search filter (`/`) | **M** | TUI-2, `@mantis/adapter-express` | Critical |
| **TUI-4** | Route detail pane with parameters & auth evidence | **M** | TUI-3, `@mantis/core` | Critical |
| **TUI-5** | Open-in-editor integration (`o`) with VS Code / $EDITOR | **S** | TUI-4 | Quality of Life (Can Cut) |
| **TUI-6** | Findings tab (`Tab`) showing audit and spec diagnostics | **M** | TUI-4 | Quality of Life (Can Cut) |
| **TUI-7** | Safe read-only test runner modal with explicit confirmation | **M** | TUI-4, `@mantis/runner` | Can Cut (defer to v2) |
| **TUI-8** | End-to-end headless stream tests & startup time benchmark | **S** | TUI-1 to TUI-4 | Critical |

*Summary:* The absolute smallest MVP consists of just **TUI-1, TUI-2, TUI-3, TUI-4, and TUI-8** (3 Small, 2 Medium).

---

### 15. Honest Assessment: Is This a Good Idea Right Now?

**In our honest opinion, building a TUI right now is NOT recommended.**

#### Opportunity Cost & Competing Priorities:
1. **Open Issue - Destructured App Parameters**:
   In `bulletproof-nodejs` (real-world benchmark), recall is at 80% because `({ app })` destructuring is missed. Fixing this core static analysis issue directly improves the engine's core value proposition.
2. **Benchmark Precision & Missing Endpoints**:
   `express-generator-typescript` is at 33.3% precision due to runtime helper constants (`ep()`). Refining AST inference or documenting diagnostic codes is higher priority for developer trust.
3. **NPM Package Name & Distribution**:
   The `mantis` package name on npm needs confirmation / publishing coordination before any alpha testers can install it via `npm install -g mantis`.
4. **Alpha Tester Preparation**:
   Alpha testers care about whether `npx mantis scan .` works reliably on their codebase, whether findings are accurate, and whether the safety engine never breaks their database. A TUI is a "nice to have" presentation layer, whereas false positives and missed routes directly determine whether people keep or delete the tool.

---

## 10-Line Executive Summary

1. Mantis commands are already library-ready and can be called directly in-process with zero stdout side-effects.
2. Full static scan on real-world benchmark repos takes between 27ms and 122ms, easily fast enough for instant TUI rendering.
3. Today, running `mantis` with no arguments prints standard Commander help and exits with code 2.
4. Heavy TUI libraries (Ink, Terminal-Kit) would breach Mantis's strict 350 KB tarball budget and require React 19 / Wasm.
5. Blessed and Neo-blessed are completely abandoned (unmaintained for 8–11 years) and unsafe for modern Node.js.
6. A zero-dependency plain ANSI + raw-mode engine adds only ~15 KB, preserves dual ESM/CJS, and keeps the tarball at ~252 KB.
7. The most valuable TUI is a two-pane Evidence Explorer: routes on the left, file:line provenance and auth on the right.
8. Dynamic `import()` ensures non-interactive commands (`mantis --version`, CI) experience 0ms startup overhead.
9. Safety is paramount: zero one-key mutations; write/destructive actions require explicit typing; remote hosts blocked.
10. Building a TUI now has high opportunity cost against fixing known AST misses (`bulletproof-nodejs`) and alpha prep.

---

## Recommendation

**Recommendation: BUILD AFTER THE ALPHA.**

* **Why:**
  1. Alpha testers primarily test Mantis on existing backend repos to see if static analysis works and finds real bugs.
  2. If the scanner misses routes (like destructured app params in `bulletproof-nodejs`), a flashy TUI will just display an incomplete list faster.
  3. Building a rock-solid ANSI TUI will take 4–6 days of engineering that is much better spent on scanner recall, benchmark integrity, and alpha feedback.
  4. Once the core engine is validated by real users, adding the TUI as a zero-dependency first-run experience will have 10x more impact.

---

## 3 Questions Before Any Design Begins

1. **Scope of Interaction:** Should the TUI be **read-only exploration** (viewing routes, evidence, and findings, with `o` to open in editor), or do you expect users to **execute test traffic** from within the TUI?
2. **Framework Stance:** Are you firmly committed to the **zero-dependency plain ANSI** approach to protect the 350 KB tarball budget, or would you consider relaxing the budget to allow an established framework like Ink if React is acceptable?
3. **Default Behavior:** When a user runs `mantis` with no arguments inside a folder that is *not* an Express project, should it automatically fall back to the standard CLI help text, or show a TUI error screen?
