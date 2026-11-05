# Safety Model & Threat Defenses

Mantis sends HTTP requests to running services to verify API contracts, auth enforcement, and parameter validation.

Because automated testing tools have the potential to trigger unintended mutations, contact sensitive servers, or leak credentials, **safety is the foundational invariant** of Mantis.

---

## 1. Core Safety Invariants

1. **Safe Mode by Default**:
   Only endpoints classified with mutation effect `read` are eligible to run by default. Mutation effects `write` and `destructive` require explicit user opt-in in `mantis.config.json` AND explicit CLI confirmation flags.
2. **Unknown is Never Safe**:
   Endpoints with mutation effect `unknown` or confidence `uncertain` are **never** executed, even if listed in `allowedEffects`.
3. **No Guessing**:
   If an endpoint has path parameters (e.g. `GET /users/:id`), Mantis requires an explicit sample value in `pathParamSamples`. Missing samples result in an immediate structured skip (`no-sample-for-path-param`).
4. **Host Guard**:
   Mantis refuses to connect to any non-local hostname unless `allowRemote: true` is explicitly configured. Non-canonical IP formats, user credentials, and bind-all addresses are rejected outright.
5. **Secret Redaction & Output Defense**:
   Configured secrets, authorization tokens, and credentials in request/response bodies and error messages are systematically replaced with `[REDACTED]`. Directory traversal via `--out` is strictly prevented.
6. **AST-Only Discovery**:
   Route discovery never imports, requires, or evaluates target application code. Target code is analyzed statically via Babel ASTs.

---

## 2. Host Guard Protection

By default, Mantis only allows testing against local loopback interfaces:
- `127.0.0.1` (or `127.x.x.x` in `127.0.0.0/8`)
- `[::1]` (IPv6 loopback)
- `localhost` or `*.localhost`

### Host Guard Threat Defenses

| Threat | Attack Scenario | Mantis Defense |
| :--- | :--- | :--- |
| **Accidental Production Probing** | Target configured with `https://api.production.com` without flag. | Refuses execution immediately with exit code 2 unless `--allow-remote` is specified. |
| **Obfuscated IP SSRF** | Attacker uses hex/octal/decimal IPs (e.g. `2130706433`, `0177.0.0.1`, `0.0.0.0`). | Strict parsing rejects non-canonical representations and bind-all interfaces (`0.0.0.0`). |
| **DNS Rebinding** | A hostname changes from a loopback to a remote address between lookups. | Safe-mode socket lookup validates every returned address as `127.0.0.0/8` or `::1` and connects only to those validated addresses. |
| **Cross-Host Redirects** | Local service returns `302 Found` redirecting to `https://evil.com`. | Disables redirects by default; same-host enforcement blocks cross-host credential leaks. |
| **Ambient Proxy Interception** | Compromised `HTTP_PROXY` or `HTTPS_PROXY` environment variables. | Dedicated undici client connects directly to loopback, bypassing ambient proxy settings. |

---

## 3. Endpoint Safety Decision Flow

Before issuing an HTTP request, every endpoint in the API Model is evaluated by the runner safety engine:

| Mutation Effect | Confidence | In `allowedEffects`? | In `skip` list? | Has Path Param Samples? | Decision | Structured Skip Code |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| `unknown` | *any* | *any* | *any* | *any* | **SKIP** | `disallowed-effect-unknown` |
| *any* | `uncertain` | *any* | *any* | *any* | **SKIP** | `uncertain-endpoint` |
| *any* | *any* | *any* | **YES** | *any* | **SKIP** | `explicitly-skipped` |
| `read` / `write` / `destructive` | `confirmed` | **NO** | NO | *any* | **SKIP** | `effect-not-allowed` |
| `read` / `write` / `destructive` | `confirmed` | **YES** | NO | **NO** | **SKIP** | `no-sample-for-path-param` |
| `read` / `write` / `destructive` | `confirmed` | **YES** | NO | **YES** | **RUN** | *(none)* |

---

## 4. Hostile Server Protections

Mantis guards against slow or malicious server responses:

- **Slowloris and Socket Hangs**: Every HTTP request is wrapped in an `AbortSignal.timeout(limits.timeoutMs)` (default: 5000ms).
- **Infinite Streaming Body Responses**: Response streams are bounded by `limits.maxResponseBytes` (default: 1 MB). The moment response length exceeds the limit, the connection is aborted and flagged `truncated: true`.
- **Concurrency Throttling**: In-flight requests are bounded by `p-limit` concurrency limits (default: 5 concurrent requests) to avoid exhausting local socket pools.
- **Secret Redaction**: Configured auth headers, env vars, and sensitive field tokens are scrubbed from reports, error messages, and disk recordings.
