# Quick Start

Get up and running with Mantis in less than 2 minutes.

Mantis is an evidence-backed static API Model extractor and safety-first runtime test engine designed for Node.js and Express backends.

---

## 1. Installation

Mantis can be run directly via `npx` or installed locally in your project:

```bash
# Run directly without installation
npx mantis --help

# Or add as a development dependency in your project
npm install --save-dev mantis
# or with pnpm
pnpm add -D mantis
```

---

## 2. Initialize Starter Configuration

In your project root, generate a default `mantis.config.json` file:

```bash
mantis init
```

This creates a starter configuration file with safe defaults:

```json
{
  "baseUrl": "http://127.0.0.1:3000",
  "allowedEffects": ["read"],
  "skip": [],
  "pathParamSamples": {},
  "limits": {
    "timeoutMs": 5000,
    "maxResponseBytes": 1048576,
    "maxRequests": 50,
    "concurrency": 5,
    "retries": 0
  },
  "allowRemote": false,
  "followRedirects": false
}
```

---

## 3. Step 1: Scan Backend Source Code

Point Mantis at your backend codebase to statically extract an `ApiModel` with all routes, parameters, authentication requirements, and mutation effects:

```bash
mantis scan ./fixtures/simple
```

```bash
mantis scan .
```

To view verbose provenance locations and inferred types:

```bash
mantis scan . --verbose
```

To export an OpenAPI 3.0 specification:

```bash
mantis scan . --openapi --out openapi.json
```

---

## 4. Step 2: Safe Test Planning (Dry Run)

Generate an execution test plan without sending a single network request:

```bash
mantis test ./fixtures/simple --dry-run --base-url http://127.0.0.1:3000
```

```bash
mantis test . --dry-run --base-url http://127.0.0.1:3000
```

Notice:
- Safe mode strictly plans tests only for endpoints classified with mutation effect `read`.
- Endpoints with `unknown` effects, `uncertain` confidence, or missing path parameter samples are safely skipped.
- Exactly 0 network requests are executed.

---

## 5. Step 3: Run Contract Tests

Start your target Express application locally (e.g. at `http://127.0.0.1:3000`), then run runtime contract testing:

```bash
mantis test . --base-url http://127.0.0.1:3000
```

To generate an interactive, zero-dependency HTML report:

```bash
mantis test . --base-url http://127.0.0.1:3000 --html --out report.html
```

Or output machine-readable JSON for CI:

```bash
mantis test . --base-url http://127.0.0.1:3000 --json --out report.json
```

---

## 6. Next Steps

- Learn [How Scanning Works](how-scanning-works.html) through static AST analysis.
- Understand the [Safety Model](safety-model.html) and Host Guard defenses.
- Review the [Configuration Reference](configuration.html).
- Compare [Mantis vs Postman](compare.html).
